"use strict";

const { createDeck, evaluateBest } = require("./evaluator");
const { resolveSidePots } = require("./sidepot");

class EngineError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function formatMoney(n) {
  return "$" + Math.max(0, Math.round(n)).toLocaleString("en-US");
}

class HoldemEngine {
  /**
   * @param {{
   *   smallBlind?: number,
   *   bigBlind?: number,
   *   startingChips?: number,
   *   players: Array<{ playerId: string, seatIndex: number, nickname: string, avatar?: string, isAI?: boolean, chips?: number, aiProfile?: object }>,
   *   deckFactory?: () => Array<object>
   * }} options
   */
  constructor(options) {
    if (!options || !Array.isArray(options.players) || options.players.length < 2) {
      throw new EngineError("INVALID_PLAYERS", "至少需要 2 名玩家才能创建牌局引擎");
    }
    if (options.players.length > 8) {
      throw new EngineError("TOO_MANY_PLAYERS", "单桌最多支持 8 名玩家");
    }

    this.smallBlind = options.smallBlind || 10;
    this.bigBlind = options.bigBlind || 20;
    this.startingChips = options.startingChips || 1000;
    this.turnTimeoutSec = options.turnTimeoutSec || 0;
    this.deckFactory = options.deckFactory || (() => createDeck());

    const sorted = [...options.players].sort((a, b) => a.seatIndex - b.seatIndex);
    this.state = {
      handNo: 0,
      phase: "idle", // idle | preflop | flop | turn | river | ended
      pot: 0,
      currentBet: 0,
      minRaise: this.bigBlind,
      dealerSeat: -1,
      sbSeat: -1,
      bbSeat: -1,
      turnSeat: -1,
      deck: [],
      board: [],
      revealAll: false,
      runout: false,
      message: "等待房主开始牌局",
      lastEvent: null,
      lastAggressorId: null,
      opponentStats: {},
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      players: sorted.map((p) => ({
        playerId: p.playerId,
        seatIndex: p.seatIndex,
        nickname: p.nickname,
        avatar: p.avatar || "🤠",
        isAI: Boolean(p.isAI),
        aiProfile: p.aiProfile || null,
        chips: p.chips !== undefined ? Math.max(0, Math.trunc(p.chips)) : this.startingChips,
        sittingOut: false,
        left: false,
        cards: [],
        bet: 0,
        totalBet: 0,
        folded: false,
        allIn: false,
        acted: false,
        raiseLocked: false,
        actionText: "",
        handName: "",
        winner: false,
        wonAmount: 0,
        bubble: "",
      })),
    };
  }

  getPlayerById(playerId) {
    return this.state.players.find((p) => p.playerId === playerId) || null;
  }

  getPlayerBySeat(seatIndex) {
    return this.state.players.find((p) => p.seatIndex === seatIndex) || null;
  }

  inHandPlayers() {
    return this.state.players.filter((p) => !p.sittingOut);
  }

  activePlayers() {
    return this.state.players.filter((p) => !p.sittingOut && !p.folded);
  }

  canAct(player) {
    return Boolean(player) && !player.sittingOut && !player.folded && !player.allIn && player.chips > 0;
  }

  nextSeatMatching(fromSeatIndex, pred) {
    const ordered = this.state.players;
    const n = ordered.length;
    let startPos = ordered.findIndex((p) => p.seatIndex === fromSeatIndex);
    if (startPos < 0) startPos = -1;

    for (let step = 1; step <= n; step++) {
      const idx = (startPos + step) % n;
      if (pred(ordered[idx])) return ordered[idx].seatIndex;
    }
    return -1;
  }

  commitChips(player, amount) {
    const actual = Math.min(player.chips, Math.max(0, Math.trunc(amount)));
    player.chips -= actual;
    player.bet += actual;
    player.totalBet += actual;
    this.state.pot += actual;
    if (player.chips === 0) {
      player.allIn = true;
    }
    return actual;
  }

  rebuyPlayer(playerId, amount = this.startingChips) {
    const player = this.getPlayerById(playerId);
    if (!player) throw new EngineError("PLAYER_NOT_FOUND", "玩家不在牌桌中");
    if (this.state.phase !== "idle" && this.state.phase !== "ended") {
      throw new EngineError("HAND_IN_PROGRESS", "本局结束后方可补码");
    }
    if (player.chips >= this.bigBlind) {
      throw new EngineError("CHIPS_SUFFICIENT", "当前筹码仍充足，无需补码");
    }
    const addAmount = Math.max(this.bigBlind * 5, Math.trunc(amount));
    player.chips += addAmount;
    player.sittingOut = false;
    return player;
  }

  markPlayerLeft(playerId) {
    const player = this.getPlayerById(playerId);
    if (!player) return this.state;

    player.left = true;
    player.sittingOut = true;
    player.folded = true;
    player.acted = true;
    player.actionText = "已离桌";

    if (!["preflop", "flop", "turn", "river"].includes(this.state.phase)) {
      return this.state;
    }

    this.state.lastEvent = {
      type: "player_left",
      playerId: player.playerId,
      seatIndex: player.seatIndex,
      actionText: "已离桌",
    };

    const alive = this.activePlayers();
    if (alive.length === 1) {
      this.finishByFold(alive[0]);
      return this.state;
    }
    if (alive.length === 0) {
      this.state.runout = false;
      this.state.turnSeat = -1;
      this.state.phase = "ended";
      this.state.message = "所有玩家均已离桌，本局结束";
      return this.state;
    }

    if (this.state.runout) {
      return this.state;
    }

    if (this.isBettingRoundDone()) {
      this.advanceStreet();
      return this.state;
    }

    if (this.state.turnSeat === player.seatIndex) {
      const nextTurn = this.nextSeatMatching(player.seatIndex, (p) => this.canAct(p));
      if (nextTurn < 0) {
        this.advanceStreet();
      } else {
        this.state.turnSeat = nextTurn;
      }
    }

    return this.state;
  }

  startHand() {
    if (this.state.phase !== "idle" && this.state.phase !== "ended") {
      throw new EngineError("HAND_IN_PROGRESS", "当前牌局尚未结束");
    }

    // AI 输光筹码自动补码继续陪玩；已主动离桌的玩家保持 sittingOut
    for (const p of this.state.players) {
      if (p.isAI && !p.left && p.chips < this.bigBlind) {
        p.chips += this.startingChips;
      }
      p.sittingOut = Boolean(p.left) || p.chips <= 0;
    }

    const eligible = this.state.players.filter((p) => !p.sittingOut);
    if (eligible.length < 2) {
      throw new EngineError("NOT_ENOUGH_PLAYERS", "至少需要 2 名持有筹码的玩家才能发牌");
    }

    // 庄家位顺时针轮转
    if (this.state.handNo === 0 || this.state.dealerSeat < 0) {
      this.state.dealerSeat = eligible[0].seatIndex;
    } else {
      this.state.dealerSeat = this.nextSeatMatching(
        this.state.dealerSeat,
        (p) => !p.sittingOut
      );
    }

    this.state.handNo += 1;
    this.state.deck = this.deckFactory();
    this.state.board = [];
    this.state.pot = 0;
    this.state.revealAll = false;
    this.state.handSpecialEvents = [];
    this.state.runout = false;
    this.state.minRaise = this.bigBlind;
    this.state.turnSeat = -1;
    this.state.lastAggressorId = null;

    if (!this.state.opponentStats) this.state.opponentStats = {};
    for (const p of eligible) {
      const st = this.state.opponentStats[p.playerId] || {
        hands: 0,
        allIns: 0,
        preflopAllIns: 0,
        overbets: 0,
      };
      st.hands += 1;
      this.state.opponentStats[p.playerId] = st;
    }

    for (const p of this.state.players) {
      p.cards = [];
      p.bet = 0;
      p.totalBet = 0;
      p.folded = p.sittingOut;
      p.allIn = false;
      p.acted = false;
      p.raiseLocked = false;
      p.actionText = p.left ? "已离桌" : p.sittingOut ? "观战/筹码耗尽" : "";
      p.handName = "";
      p.winner = false;
      p.wonAmount = 0;
      p.bubble = "";
    }

    // 2 人单挑（Heads-Up）特例：庄家 = 小盲，对手 = 大盲；3~8 人常规顺时针分配大小盲
    const isHeadsUp = eligible.length === 2;
    const sbSeat = isHeadsUp
      ? this.state.dealerSeat
      : this.nextSeatMatching(this.state.dealerSeat, (p) => !p.sittingOut);
    const bbSeat = this.nextSeatMatching(sbSeat, (p) => !p.sittingOut);

    this.state.sbSeat = sbSeat;
    this.state.bbSeat = bbSeat;

    const sbPlayer = this.getPlayerBySeat(sbSeat);
    const bbPlayer = this.getPlayerBySeat(bbSeat);

    const sbPaid = this.commitChips(sbPlayer, this.smallBlind);
    sbPlayer.actionText = sbPlayer.allIn ? `全下小盲 ${formatMoney(sbPaid)}` : `小盲 ${formatMoney(sbPaid)}`;

    const bbPaid = this.commitChips(bbPlayer, this.bigBlind);
    bbPlayer.actionText = bbPlayer.allIn ? `全下大盲 ${formatMoney(bbPaid)}` : `大盲 ${formatMoney(bbPaid)}`;

    // 短大盲场景仍保持标准大盲跟注门槛，无人跟注的顶层超额筹码由 sidepot 自动退还
    this.state.currentBet = Math.max(this.bigBlind, sbPaid, bbPaid);

    // 顺时针两轮发底牌（每人 2 张）
    const dealOrder = [];
    let cursor = this.state.dealerSeat;
    for (let i = 0; i < eligible.length; i++) {
      cursor = this.nextSeatMatching(cursor, (p) => !p.sittingOut);
      dealOrder.push(this.getPlayerBySeat(cursor));
    }
    for (let round = 0; round < 2; round++) {
      for (const p of dealOrder) {
        p.cards.push(this.state.deck.pop());
      }
    }

    this.state.phase = "preflop";
    this.state.lastEvent = {
      type: "hand_started",
      handNo: this.state.handNo,
      dealerSeat: this.state.dealerSeat,
      sbSeat,
      bbSeat,
      isHeadsUp,
    };

    // 翻牌前首位行动者：2 人局由庄家(小盲)先动；3~8 人局由大盲下一位(UTG)先动
    const actors = this.activePlayers().filter((p) => this.canAct(p));
    const noFurtherBetting =
      actors.length === 0 ||
      (actors.length === 1 &&
        actors[0].bet >=
          Math.max(
            0,
            ...this.activePlayers()
              .filter((p) => p.playerId !== actors[0].playerId)
              .map((p) => p.bet)
          ));
    if (noFurtherBetting) {
      // 大小盲阶段已直接触发全下跑马，进入逐街跑马模式
      this.enterRunout();
      return this.state;
    }

    if (isHeadsUp) {
      this.state.turnSeat = this.canAct(sbPlayer)
        ? sbSeat
        : this.nextSeatMatching(sbSeat, (p) => this.canAct(p));
    } else {
      this.state.turnSeat = this.nextSeatMatching(bbSeat, (p) => this.canAct(p));
    }
    this.state.message = `第 ${this.state.handNo} 局 · 翻牌前下注`;
    return this.state;
  }

  getLegalActions(playerId) {
    const empty = {
      isMyTurn: false,
      canFold: false,
      canCheck: false,
      canCall: false,
      callAmount: 0,
      canRaise: false,
      minRaiseTo: 0,
      maxRaiseTo: 0,
      canAllIn: false,
    };

    if (!["preflop", "flop", "turn", "river"].includes(this.state.phase)) {
      return empty;
    }
    const player = this.getPlayerById(playerId);
    if (!player || player.seatIndex !== this.state.turnSeat || !this.canAct(player)) {
      return empty;
    }

    const toCall = Math.max(0, this.state.currentBet - player.bet);
    const maxTotal = player.bet + player.chips;
    const minRaiseTo = Math.min(maxTotal, this.state.currentBet + this.state.minRaise);

    const canCheck = toCall === 0;
    const canCall = toCall > 0;
    // 短全下未重开加注权时（raiseLocked），玩家不能主动加注或超额全下，只能跟注或弃牌
    const canRaise = !player.raiseLocked && player.chips > toCall && maxTotal > this.state.currentBet;
    const canAllIn = player.chips > 0 && (!player.raiseLocked || player.chips <= toCall);

    return {
      isMyTurn: true,
      canFold: true,
      canCheck,
      canCall,
      callAmount: Math.min(player.chips, toCall),
      canRaise,
      minRaiseTo: canRaise ? minRaiseTo : 0,
      maxRaiseTo: canRaise ? maxTotal : 0,
      canAllIn,
    };
  }

  isBettingRoundDone() {
    const alive = this.activePlayers();
    if (alive.length <= 1) return true;
    const actors = alive.filter((p) => this.canAct(p));
    if (actors.length === 0) return true;
    return actors.every((p) => p.acted && p.bet === this.state.currentBet);
  }

  applyAction(playerId, action, raiseTo = 0, speech = "", actionTextOverride = "") {
    if (!["preflop", "flop", "turn", "river"].includes(this.state.phase) || this.state.runout) {
      throw new EngineError("INVALID_PHASE", "当前阶段不能执行牌局动作");
    }

    const player = this.getPlayerById(playerId);
    if (!player) throw new EngineError("PLAYER_NOT_FOUND", "玩家不在牌桌中");
    if (player.seatIndex !== this.state.turnSeat) {
      throw new EngineError("NOT_YOUR_TURN", "尚未轮到你行动");
    }

    const legal = this.getLegalActions(playerId);
    const normalizedAction = String(action || "").toLowerCase();
    const toCall = Math.max(0, this.state.currentBet - player.bet);
    const prevBet = player.bet;
    const prevCurrentBet = this.state.currentBet;
    const prevPot = this.state.pot;

    if (normalizedAction === "fold") {
      player.folded = true;
      player.acted = true;
      player.actionText = "弃牌";
    } else if (normalizedAction === "check") {
      if (!legal.canCheck) {
        throw new EngineError("CANNOT_CHECK", `当前需要跟注 ${formatMoney(toCall)}，不能过牌`);
      }
      player.acted = true;
      player.actionText = "过牌";
    } else if (normalizedAction === "call") {
      if (!legal.canCall) {
        throw new EngineError("CANNOT_CALL", "当前无人加注，请直接过牌");
      }
      const paid = this.commitChips(player, toCall);
      player.acted = true;
      player.actionText = player.allIn
        ? `全下 ${formatMoney(player.bet)}`
        : `跟注 ${formatMoney(paid)}`;
    } else if (normalizedAction === "raise") {
      if (!legal.canRaise) {
        throw new EngineError("CANNOT_RAISE", "当前不能加注（可能处于短全下加注权锁定或筹码不足）");
      }
      const targetInput = Number(raiseTo);
      if (!Number.isFinite(targetInput)) {
        throw new EngineError("INVALID_RAISE_AMOUNT", "加注金额无效");
      }
      const maxTotal = player.bet + player.chips;
      const target = Math.min(maxTotal, Math.trunc(targetInput));
      if (target < legal.minRaiseTo && target < maxTotal) {
        throw new EngineError(
          "RAISE_TOO_SMALL",
          `加注目标至少为 ${formatMoney(legal.minRaiseTo)}`
        );
      }

      const added = target - player.bet;
      const raiseDiff = target - this.state.currentBet;
      this.commitChips(player, added);

      const fullRaise = raiseDiff >= this.state.minRaise;
      if (fullRaise) {
        this.state.minRaise = raiseDiff;
      }
      this.state.currentBet = Math.max(this.state.currentBet, player.bet);

      for (const other of this.state.players) {
        if (other.playerId !== player.playerId && !other.sittingOut && !other.folded && !other.allIn) {
          if (fullRaise) other.raiseLocked = false;
          else if (other.acted) other.raiseLocked = true;
          other.acted = false;
        }
      }

      player.acted = true;
      player.actionText = player.allIn
        ? `全下 ${formatMoney(player.bet)}`
        : `加注到 ${formatMoney(player.bet)}`;
    } else if (normalizedAction === "allin") {
      if (!legal.canAllIn) {
        throw new EngineError("CANNOT_ALLIN", "当前不能全下");
      }
      const added = player.chips;
      const target = player.bet + added;
      const raiseDiff = target - this.state.currentBet;
      this.commitChips(player, added);

      if (target > this.state.currentBet) {
        const fullRaise = raiseDiff >= this.state.minRaise;
        if (fullRaise) {
          this.state.minRaise = raiseDiff;
        }
        this.state.currentBet = target;
        for (const other of this.state.players) {
          if (other.playerId !== player.playerId && !other.sittingOut && !other.folded && !other.allIn) {
            if (fullRaise) other.raiseLocked = false;
            else if (other.acted) other.raiseLocked = true;
            other.acted = false;
          }
        }
      }

      player.acted = true;
      player.actionText = `全下 ${formatMoney(player.bet)}`;
    } else {
      throw new EngineError("INVALID_ACTION", `不支持的动作: ${action}`);
    }

    if (actionTextOverride) {
      player.actionText = actionTextOverride;
    }
    if (speech) {
      player.bubble = speech;
    }

    // 追踪激进与全下画像，供 AI 实时识别全下狂魔并针对性抓鸡
    if (player.bet > prevCurrentBet) {
      this.state.lastAggressorId = player.playerId;
      const addedChips = Math.max(0, player.bet - prevBet);
      if (!this.state.opponentStats) this.state.opponentStats = {};
      const stat = this.state.opponentStats[player.playerId] || {
        hands: Math.max(1, this.state.handNo),
        allIns: 0,
        preflopAllIns: 0,
        overbets: 0,
      };
      if (player.allIn && addedChips > Math.max(toCall, this.bigBlind * 3)) {
        stat.allIns += 1;
        if (this.state.phase === "preflop") stat.preflopAllIns += 1;
      }
      if (addedChips > Math.max(this.bigBlind * 5, prevPot * 1.8)) {
        stat.overbets += 1;
      }
      this.state.opponentStats[player.playerId] = stat;
    }

    this.state.lastEvent = {
      type: "player_action",
      playerId: player.playerId,
      seatIndex: player.seatIndex,
      action: normalizedAction,
      bet: player.bet,
      chips: player.chips,
      actionText: player.actionText,
    };

    const alive = this.activePlayers();
    if (alive.length <= 1) {
      this.finishByFold(alive[0]);
      return this.state;
    }

    if (this.isBettingRoundDone()) {
      this.advanceStreet();
      return this.state;
    }

    this.state.turnSeat = this.nextSeatMatching(player.seatIndex, (p) => this.canAct(p));
    return this.state;
  }

  dealBoard(count) {
    this.state.deck.pop(); // 烧牌
    for (let i = 0; i < count; i++) {
      this.state.board.push(this.state.deck.pop());
    }
  }

  resetStreetBets() {
    for (const p of this.state.players) {
      p.bet = 0;
      p.acted = false;
      p.raiseLocked = false;
      if (!p.sittingOut && !p.folded && !p.allIn) {
        p.actionText = "";
      }
    }
    this.state.currentBet = 0;
    this.state.minRaise = this.bigBlind;
    this.state.lastAggressorId = null;
  }

  updateRevealedHandNames() {
    if (!this.state.revealAll || this.state.board.length < 3) return;
    for (const p of this.activePlayers()) {
      if (p.cards.length + this.state.board.length >= 5) {
        const ev = evaluateBest([...p.cards, ...this.state.board]);
        p.handName = ev ? ev.name : "";
      }
    }
  }

  enterRunout() {
    this.state.revealAll = true;
    this.state.runout = true;
    this.state.turnSeat = -1;
    this.updateRevealedHandNames();
    this.state.message = `第 ${this.state.handNo} 局 · 全下亮牌！准备跑马`;
    this.state.lastEvent = {
      type: "runout_started",
      phase: this.state.phase,
      boardCount: this.state.board.length,
    };
  }

  stepRunout() {
    if (!this.state.runout || this.state.phase === "ended" || this.state.phase === "idle") {
      return this.state;
    }

    const alive = this.activePlayers();
    if (alive.length <= 1) {
      this.state.runout = false;
      if (alive.length === 1) {
        this.finishByFold(alive[0]);
      } else {
        this.state.turnSeat = -1;
        this.state.phase = "ended";
      }
      return this.state;
    }

    if (this.state.phase === "preflop") {
      this.state.phase = "flop";
      this.dealBoard(3);
      this.updateRevealedHandNames();
      this.state.message = `第 ${this.state.handNo} 局 · 全下跑马 · 翻牌圈 FLOP`;
      this.state.lastEvent = {
        type: "runout_street",
        phase: "flop",
        boardCount: this.state.board.length,
      };
      return this.state;
    }

    if (this.state.phase === "flop") {
      this.state.phase = "turn";
      this.dealBoard(1);
      this.updateRevealedHandNames();
      this.state.message = `第 ${this.state.handNo} 局 · 全下跑马 · 转牌圈 TURN`;
      this.state.lastEvent = {
        type: "runout_street",
        phase: "turn",
        boardCount: this.state.board.length,
      };
      return this.state;
    }

    if (this.state.phase === "turn") {
      this.state.phase = "river";
      this.dealBoard(1);
      this.updateRevealedHandNames();
      this.state.message = `第 ${this.state.handNo} 局 · 全下跑马 · 河牌圈 RIVER`;
      this.state.lastEvent = {
        type: "runout_street",
        phase: "river",
        boardCount: this.state.board.length,
      };
      return this.state;
    }

    // phase === "river" (board.length === 5) -> 摊牌结算
    this.state.runout = false;
    this.runShowdown();
    return this.state;
  }

  runOutToShowdown() {
    this.state.revealAll = true;
    this.state.runout = false;
    this.state.turnSeat = -1;
    while (this.state.board.length < 5) {
      if (this.state.phase === "preflop") {
        this.state.phase = "flop";
        this.dealBoard(3);
      } else if (this.state.phase === "flop") {
        this.state.phase = "turn";
        this.dealBoard(1);
      } else if (this.state.phase === "turn") {
        this.state.phase = "river";
        this.dealBoard(1);
      } else {
        break;
      }
    }
    this.runShowdown();
  }

  advanceStreet() {
    this.resetStreetBets();

    const alive = this.activePlayers();
    if (alive.length <= 1) {
      this.finishByFold(alive[0]);
      return;
    }

    if (this.state.phase === "river") {
      this.runShowdown();
      return;
    }

    const actors = alive.filter((p) => this.canAct(p));
    if (actors.length <= 1 && this.state.board.length < 5) {
      this.enterRunout();
      return;
    }

    if (this.state.phase === "preflop") {
      this.state.phase = "flop";
      this.dealBoard(3);
    } else if (this.state.phase === "flop") {
      this.state.phase = "turn";
      this.dealBoard(1);
    } else if (this.state.phase === "turn") {
      this.state.phase = "river";
      this.dealBoard(1);
    }

    // 翻牌后首位行动者：2 人局由大盲先动（等同于庄家顺时针下一位）；3~8 人局由庄家顺时针首位可行动者先动
    this.state.turnSeat = this.nextSeatMatching(this.state.dealerSeat, (p) => this.canAct(p));
    const names = { flop: "翻牌圈 FLOP", turn: "转牌圈 TURN", river: "河牌圈 RIVER" };
    this.state.message = `第 ${this.state.handNo} 局 · ${names[this.state.phase] || ""}`;
  }

  finishByFold(winner) {
    const won = this.state.pot;
    winner.chips += won;
    winner.winner = true;
    winner.wonAmount = won;
    winner.actionText = `赢得 ${formatMoney(won)}`;
    this.state.pot = 0;
    this.state.turnSeat = -1;
    this.state.runout = false;
    this.state.phase = "ended";
    this.state.message = `其余玩家均已弃牌，${winner.nickname} 独揽底池 ${formatMoney(won)}！`;
    this.state.lastEvent = {
      type: "hand_ended",
      reason: "fold",
      winners: [{ playerId: winner.playerId, seatIndex: winner.seatIndex, amount: won }],
    };
  }

  runShowdown() {
    this.state.revealAll = true;
    this.state.runout = false;
    this.state.turnSeat = -1;

    const alive = this.activePlayers();
    const evalMap = new Map();
    for (const p of alive) {
      const ev = evaluateBest([...p.cards, ...this.state.board]);
      evalMap.set(p.playerId, ev);
      p.handName = ev ? ev.name : "";
    }

    // 含本手曾下注但中途主动离桌的玩家（sittingOut=true, folded=true, totalBet>0），确保底池守恒
    const potParticipants = this.state.players.filter((p) => !p.sittingOut || p.totalBet > 0);
    const { payouts, tiers } = resolveSidePots(
      potParticipants,
      evalMap,
      this.state.dealerSeat,
      this.state.pot
    );

    const summary = [];
    const winners = [];
    for (const [playerId, amount] of payouts.entries()) {
      const p = this.getPlayerById(playerId);
      p.chips += amount;
      p.winner = true;
      p.wonAmount = amount;
      p.actionText = `赢得 ${formatMoney(amount)}`;
      summary.push(`${p.nickname}（${p.handName}）+${formatMoney(amount)}`);
      winners.push({ playerId, seatIndex: p.seatIndex, amount, handName: p.handName });
      if (p.handName === "皇家同花顺") {
        if (!Array.isArray(this.state.handSpecialEvents)) this.state.handSpecialEvents = [];
        this.state.handSpecialEvents.push({
          type: "royal_flush",
          playerId,
          seatIndex: p.seatIndex,
        });
      }
    }

    this.state.pot = 0;
    this.state.phase = "ended";
    this.state.message = `摊牌结算：${summary.join(" · ")}`;
    this.state.lastEvent = {
      type: "hand_ended",
      reason: "showdown",
      winners,
      tiers,
    };
  }

  /**
   * 按观察者视角生成脱敏状态：绝不泄漏其他玩家未摊牌底牌
   */
  getViewForPlayer(viewerPlayerId) {
    const viewer = this.getPlayerById(viewerPlayerId);
    const legalActions = this.getLegalActions(viewerPlayerId);

    let viewerHandName = "";
    if (viewer && !viewer.sittingOut) {
      if (viewer.folded) {
        viewerHandName = "已弃牌";
      } else if (viewer.cards.length + this.state.board.length >= 5) {
        const ev = evaluateBest([...viewer.cards, ...this.state.board]);
        viewerHandName = ev ? ev.name : "";
      } else if (viewer.cards.length === 2) {
        viewerHandName = viewer.cards[0].value === viewer.cards[1].value ? "口袋对子" : "起手底牌";
      }
    }

    return {
      gameType: "holdem",
      handNo: this.state.handNo,
      phase: this.state.phase,
      pot: this.state.pot,
      currentBet: this.state.currentBet,
      minRaise: this.state.minRaise,
      smallBlind: this.state.smallBlind,
      bigBlind: this.state.bigBlind,
      dealerSeat: this.state.dealerSeat,
      sbSeat: this.state.sbSeat,
      bbSeat: this.state.bbSeat,
      turnSeat: this.state.turnSeat,
      board: this.state.board.map((c) => ({ ...c })),
      revealAll: this.state.revealAll,
      runout: this.state.runout,
      turnDeadlineTs: null,
      turnTimeoutSec: this.turnTimeoutSec,
      message: this.state.message,
      lastEvent: this.state.lastEvent,
      myPlayerId: viewer ? viewer.playerId : null,
      mySeatIndex: viewer ? viewer.seatIndex : -1,
      myHandName: viewerHandName,
      legalActions,
      seats: this.state.players.map((p) => {
        const canSeeCards =
          p.playerId === viewerPlayerId || (this.state.revealAll && !p.folded);
        return {
          seatIndex: p.seatIndex,
          playerId: p.playerId,
          nickname: p.nickname,
          avatar: p.avatar,
          isAI: p.isAI,
          chips: p.chips,
          sittingOut: p.sittingOut,
          bet: p.bet,
          totalBet: p.totalBet,
          folded: p.folded,
          allIn: p.allIn,
          actionText: p.actionText,
          handName: canSeeCards ? p.handName : "",
          winner: p.winner,
          wonAmount: p.wonAmount,
          bubble: p.bubble,
          cards: canSeeCards
            ? p.cards.map((c) => ({ ...c }))
            : p.cards.map(() => ({ hidden: true })),
        };
      }),
    };
  }
}

module.exports = {
  EngineError,
  HoldemEngine,
};
