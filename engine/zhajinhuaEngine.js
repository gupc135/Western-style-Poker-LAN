"use strict";

const crypto = require("crypto");
const { EngineError } = require("./holdemEngine");

const ZJH_SUITS = [
  { symbol: "♠", color: "black", order: 4 },
  { symbol: "♥", color: "red", order: 3 },
  { symbol: "♣", color: "black", order: 2 },
  { symbol: "♦", color: "red", order: 1 },
];

const SUIT_ORDER = {
  "♠": 4,
  "♥": 3,
  "♣": 2,
  "♦": 1,
};

const ZJH_RANKS = [
  { label: "2", value: 2 },
  { label: "3", value: 3 },
  { label: "4", value: 4 },
  { label: "5", value: 5 },
  { label: "6", value: 6 },
  { label: "7", value: 7 },
  { label: "8", value: 8 },
  { label: "9", value: 9 },
  { label: "10", value: 10 },
  { label: "J", value: 11 },
  { label: "Q", value: 12 },
  { label: "K", value: 13 },
  { label: "A", value: 14 },
];

function secureRandomInt(maxExclusive) {
  return crypto.randomInt(0, maxExclusive);
}

function shuffleCards(arr, randInt = secureRandomInt) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createZjhDeck(randInt = secureRandomInt) {
  const deck = [];
  for (const s of ZJH_SUITS) {
    for (const r of ZJH_RANKS) {
      deck.push({
        id: `${s.symbol}${r.label}`,
        suit: s.symbol,
        color: s.color,
        label: r.label,
        value: r.value,
      });
    }
  }
  return shuffleCards(deck, randInt);
}

function sortZjhCards(cards) {
  return [...cards].sort(
    (a, b) => b.value - a.value || (SUIT_ORDER[b.suit] || 0) - (SUIT_ORDER[a.suit] || 0)
  );
}

/**
 * 炸金花 3 张牌型评估
 * rank: 5=豹子, 4=同花顺, 3=金花, 2=顺子, 1=对子, 0=单张
 * is235: 三种不同花色的 2/3/5（仅对豹子反杀）
 * @param {Array<{ suit: string, value: number }>} cards
 * @returns {{ rank: number, name: string, tiebreakers: number[], is235: boolean }}
 */
function evaluateZjhHand(cards) {
  if (!Array.isArray(cards) || cards.length !== 3) {
    throw new EngineError("INVALID_CARDS", "炸金花手牌必须恰好为 3 张");
  }
  const sorted = sortZjhCards(cards);
  const [c0, c1, c2] = sorted;
  const v0 = c0.value;
  const v1 = c1.value;
  const v2 = c2.value;
  const s0 = SUIT_ORDER[c0.suit] || 0;
  const s1 = SUIT_ORDER[c1.suit] || 0;
  const s2 = SUIT_ORDER[c2.suit] || 0;

  const distinctSuits = new Set([c0.suit, c1.suit, c2.suit]).size;
  const isFlush = distinctSuits === 1;
  const isNormalStraight = v0 - v1 === 1 && v1 - v2 === 1;
  const isWheelStraight = v0 === 14 && v1 === 3 && v2 === 2;
  const isStraight = isNormalStraight || isWheelStraight;
  const is235 = distinctSuits === 3 && v0 === 5 && v1 === 3 && v2 === 2;

  // 豹子
  if (v0 === v1 && v1 === v2) {
    return {
      rank: 5,
      name: "豹子",
      tiebreakers: [v0, s0],
      is235: false,
    };
  }

  // 同花顺（A23 为最小顺子 [3,2,1]，AKQ 最大 [14,13,12]）
  if (isFlush && isStraight) {
    const tb = isWheelStraight ? [3, 2, 1, s1] : [v0, v1, v2, s0];
    return {
      rank: 4,
      name: "同花顺",
      tiebreakers: tb,
      is235: false,
    };
  }

  // 金花（同花）
  if (isFlush) {
    return {
      rank: 3,
      name: "金花",
      tiebreakers: [v0, v1, v2, s0],
      is235: false,
    };
  }

  // 顺子
  if (isStraight) {
    const tb = isWheelStraight ? [3, 2, 1, s1] : [v0, v1, v2, s0];
    return {
      rank: 2,
      name: "顺子",
      tiebreakers: tb,
      is235: false,
    };
  }

  // 对子
  if (v0 === v1) {
    return {
      rank: 1,
      name: "对子",
      tiebreakers: [v0, v2, Math.max(s0, s1)],
      is235: false,
    };
  }
  if (v1 === v2) {
    return {
      rank: 1,
      name: "对子",
      tiebreakers: [v1, v0, Math.max(s1, s2)],
      is235: false,
    };
  }

  // 单张
  return {
    rank: 0,
    name: is235 ? "235特殊牌" : "单张",
    tiebreakers: [v0, v1, v2, s0],
    is235,
  };
}

/**
 * 炸金花牌型比较：>0 表示 a 胜，<0 表示 b 胜，0 表示完全平局
 * 规则：不同花色 235 反杀豹子
 */
function compareZjhHands(a, b) {
  if (a.rank === 5 && b.is235) return -1;
  if (b.rank === 5 && a.is235) return 1;
  if (a.rank !== b.rank) return a.rank - b.rank;
  const len = Math.max(a.tiebreakers.length, b.tiebreakers.length);
  for (let i = 0; i < len; i++) {
    const diff = (a.tiebreakers[i] || 0) - (b.tiebreakers[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * 炸金花 AI 决策器（保证 look 最多执行一次，绝不死循环）
 */
function decideZjhAI(state, aiPlayer, legal, rand = Math.random) {
  if (!legal || !legal.isMyTurn) {
    return { action: "fold", speech: "" };
  }

  const r = rand();

  // 闷牌阶段：有一定概率直接看牌（hasLooked 翻转后不会再看）
  if (!aiPlayer.hasLooked && legal.canLook) {
    const lookProb = state.roundNo === 1 ? 0.35 : state.roundNo === 2 ? 0.65 : 0.85;
    if (r < lookProb || state.currentStake >= state.baseBet * 4) {
      return { action: "look", speech: "我看一眼牌。" };
    }
    // 闷牌跟注/偶尔小加注/轮次较深时闷比
    if (legal.canCompare && state.roundNo >= 4 && r > 0.78) {
      const targetSeat = legal.compareTargets[Math.floor(rand() * legal.compareTargets.length)];
      return { action: "compare", targetSeat, speech: "闷着跟你比一手！" };
    }
    if (legal.canRaise && state.roundNo <= 2 && r > 0.85) {
      return {
        action: "raise",
        stake: legal.raiseOptions[0].stake,
        speech: "闷牌加一注！",
      };
    }
    if (legal.canCall) {
      return { action: "call", speech: "继续闷跟。" };
    }
  }

  // 已看牌（或无法看牌）
  const ev = evaluateZjhHand(aiPlayer.cards);
  const rank = ev.rank;
  const highVal = ev.tiebreakers[0] || 0;
  const stakeRatio = state.currentStake / Math.max(1, state.baseBet);
  const affordability = aiPlayer.chips / Math.max(1, legal.callCost || 1);

  // 豹子 / 同花顺 / 金花：强牌积极加注或跟注，深轮次比牌收割
  if (rank >= 3) {
    if (legal.canRaise && stakeRatio < (rank >= 4 ? 10 : 6) && r < 0.55) {
      const pickIdx = rank >= 4 && legal.raiseOptions.length > 1 ? 1 : 0;
      return {
        action: "raise",
        stake: legal.raiseOptions[pickIdx].stake,
        speech: rank === 5 ? "这把气势拉满！" : "加注，敢跟吗？",
      };
    }
    if (legal.canCompare && state.roundNo >= 4 && r > 0.65) {
      const targetSeat = legal.compareTargets[Math.floor(rand() * legal.compareTargets.length)];
      return { action: "compare", targetSeat, speech: "来开牌见真章！" };
    }
    if (legal.canCall) return { action: "call", speech: "稳稳跟上。" };
  }

  // 顺子 / 对子：中等牌力跟注与适时比牌
  if (rank === 2 || (rank === 1 && highVal >= 9)) {
    if (legal.canCompare && (state.roundNo >= 3 || stakeRatio >= 4) && r < 0.45) {
      const targetSeat = legal.compareTargets[Math.floor(rand() * legal.compareTargets.length)];
      return { action: "compare", targetSeat, speech: "比牌看看谁大！" };
    }
    if (legal.canRaise && stakeRatio <= 2 && r > 0.8) {
      return {
        action: "raise",
        stake: legal.raiseOptions[0].stake,
        speech: "抬一手注码。",
      };
    }
    if (legal.canCall && (stakeRatio <= 6 || affordability >= 2)) {
      return { action: "call", speech: "跟注看看。" };
    }
    if (legal.canCompare) {
      const targetSeat = legal.compareTargets[0];
      return { action: "compare", targetSeat, speech: "拼一把比牌！" };
    }
    return { action: "fold", speech: "太大了，弃牌。" };
  }

  // 小对子
  if (rank === 1) {
    if (legal.canCompare && state.roundNo >= 2 && r < 0.4) {
      const targetSeat = legal.compareTargets[Math.floor(rand() * legal.compareTargets.length)];
      return { action: "compare", targetSeat, speech: "开一手比牌。" };
    }
    if (legal.canCall && stakeRatio <= 3 && r < 0.72) {
      return { action: "call", speech: "先跟一手。" };
    }
    return { action: "fold", speech: "不划算，弃了。" };
  }

  // 散牌：高牌 K/A 偶尔偷跟或比牌，否则果断弃牌
  if (highVal >= 13 && stakeRatio <= 2 && r < 0.45 && legal.canCall) {
    return { action: "call", speech: "搏一手高牌。" };
  }
  if (ev.is235 && legal.canCompare && state.roundNo >= 2 && r < 0.5) {
    const targetSeat = legal.compareTargets[0];
    return { action: "compare", targetSeat, speech: "235 专治各种不服！" };
  }
  if (legal.canCompare && highVal >= 14 && stakeRatio <= 2 && r < 0.35) {
    const targetSeat = legal.compareTargets[0];
    return { action: "compare", targetSeat, speech: "A 高开牌一搏。" };
  }

  if (legal.canFold) return { action: "fold", speech: "牌太小，弃牌。" };
  return { action: "call", speech: "" };
}

class ZhajinhuaEngine {
  /**
   * @param {{
   *   baseBet?: number,
   *   startingChips?: number,
   *   turnTimeoutSec?: number,
   *   maxRounds?: number,
   *   players: Array<{ playerId: string, seatIndex: number, nickname: string, avatar?: string, isAI?: boolean, chips?: number, aiProfile?: object }>,
   *   deckFactory?: () => Array<object>
   * }} options
   */
  constructor(options) {
    if (!options || !Array.isArray(options.players) || options.players.length < 2 || options.players.length > 8) {
      throw new EngineError("INVALID_PLAYERS", "炸金花需要 2~8 名玩家才能开局");
    }

    this.baseBet = Math.max(1, Math.trunc(options.baseBet || 10));
    this.maxStake = this.baseBet * 10;
    this.maxRounds = Math.max(3, Math.trunc(options.maxRounds || 15));
    this.startingChips = Math.max(this.baseBet * 5, Math.trunc(options.startingChips || 1000));
    this.turnTimeoutSec = options.turnTimeoutSec || 0;
    this.deckFactory = options.deckFactory || (() => createZjhDeck());

    const sorted = [...options.players].sort((a, b) => a.seatIndex - b.seatIndex);
    this.state = {
      gameType: "zhajinhua",
      handNo: 0,
      phase: "idle", // idle | betting | ended
      baseBet: this.baseBet,
      currentStake: this.baseBet,
      maxStake: this.maxStake,
      pot: 0,
      roundNo: 0,
      maxRounds: this.maxRounds,
      dealerSeat: -1,
      turnSeat: -1,
      revealAll: false,
      runout: false,
      lastCompare: null,
      actedSeatsThisRound: new Set(),
      message: "等待房主开始炸金花牌局",
      lastEvent: null,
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
        totalBet: 0,
        hasLooked: false,
        folded: false,
        eliminated: false,
        allIn: false,
        actionText: "",
        lastAction: "",
        cards: [],
        handEval: null,
        winner: false,
        wonAmount: 0,
        deltaChips: 0,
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

  _activePlayers() {
    return this.state.players.filter((p) => !p.sittingOut && !p.folded && !p.eliminated);
  }

  _bettingPlayers() {
    return this._activePlayers().filter((p) => !p.allIn);
  }

  _nextSeatMatching(fromSeat, predicate) {
    const players = this.state.players;
    const n = players.length;
    const startIdx = players.findIndex((p) => p.seatIndex === fromSeat);
    for (let step = 1; step <= n; step++) {
      const idx = ((startIdx < 0 ? -1 : startIdx) + step) % n;
      if (predicate(players[idx])) return players[idx].seatIndex;
    }
    return -1;
  }

  _nextDealerSeat() {
    const eligible = (p) => !p.sittingOut && !p.left && p.chips > 0;
    if (this.state.dealerSeat < 0) {
      const first = this.state.players.find(eligible);
      return first ? first.seatIndex : this.state.players[0].seatIndex;
    }
    const next = this._nextSeatMatching(this.state.dealerSeat, eligible);
    return next >= 0 ? next : this.state.players[0].seatIndex;
  }

  rebuyPlayer(playerId, amount = this.startingChips) {
    const player = this.getPlayerById(playerId);
    if (!player) throw new EngineError("PLAYER_NOT_FOUND", "玩家不在牌桌中");
    if (this.state.phase !== "idle" && this.state.phase !== "ended") {
      throw new EngineError("HAND_IN_PROGRESS", "本局结束后方可补码");
    }
    if (player.chips >= this.baseBet * 5) {
      throw new EngineError("CHIPS_SUFFICIENT", "当前筹码仍充足，无需补码");
    }
    const addAmount = Math.max(this.baseBet * 10, Math.trunc(amount));
    player.chips += addAmount;
    player.sittingOut = false;
    return player;
  }

  markPlayerLeft(playerId) {
    const player = this.getPlayerById(playerId);
    if (!player) return this.state;

    player.left = true;
    player.sittingOut = true;

    if (this.state.phase === "betting" && !player.folded && !player.eliminated) {
      player.folded = true;
      player.actionText = "离桌弃牌";
      player.lastAction = "离桌弃牌";
      this.state.lastEvent = {
        type: "zjh_fold",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        actionText: "离桌弃牌",
      };

      const survivors = this._activePlayers();
      if (survivors.length <= 1) {
        this._finishHand("last_standing");
        return this.state;
      }

      if (this.state.turnSeat === player.seatIndex) {
        this._advanceTurnAfterAction(player.seatIndex);
      } else {
        this._checkRoundOrShowdown();
      }
    }

    return this.state;
  }

  startHand() {
    if (this.state.phase !== "idle" && this.state.phase !== "ended") {
      throw new EngineError("HAND_IN_PROGRESS", "当前牌局尚未结束");
    }

    for (const p of this.state.players) {
      if (p.isAI && p.chips < this.baseBet * 5 && !p.left) {
        p.chips += this.startingChips;
      }
      p.sittingOut = p.left || p.chips <= 0;
    }

    const active = this.state.players.filter((p) => !p.sittingOut);
    if (active.length < 2) {
      throw new EngineError("NOT_ENOUGH_PLAYERS", "至少需要 2 名持有筹码的玩家，请先补码");
    }

    const deck = this.deckFactory();
    if (!Array.isArray(deck) || deck.length < active.length * 3) {
      throw new EngineError("INVALID_DECK", "炸金花牌堆不足");
    }

    this.state.handNo += 1;
    this.state.dealerSeat = this._nextDealerSeat();
    this.state.currentStake = this.baseBet;
    this.state.pot = 0;
    this.state.roundNo = 1;
    this.state.revealAll = false;
    this.state.lastCompare = null;
    this.state.handSpecialEvents = [];
    this.state.actedSeatsThisRound = new Set();

    for (const p of this.state.players) {
      p.cards = [];
      p.handEval = null;
      p.totalBet = 0;
      p.hasLooked = false;
      p.folded = false;
      p.eliminated = false;
      p.allIn = false;
      p.actionText = "";
      p.lastAction = "";
      p.winner = false;
      p.wonAmount = 0;
      p.deltaChips = 0;
      p.bubble = "";
    }

    for (let round = 0; round < 3; round++) {
      for (const p of active) {
        p.cards.push(deck.pop());
      }
    }

    for (const p of active) {
      p.cards = sortZjhCards(p.cards);
      p.handEval = evaluateZjhHand(p.cards);
      const ante = Math.min(p.chips, this.baseBet);
      p.chips -= ante;
      p.totalBet += ante;
      this.state.pot += ante;
      if (p.chips === 0) {
        p.allIn = true;
        p.actionText = `全下底注 ${ante}`;
      } else {
        p.actionText = `底注 ${ante}`;
      }
    }

    this.state.phase = "betting";
    this.state.lastEvent = {
      type: "hand_started",
      gameType: "zhajinhua",
      handNo: this.state.handNo,
      dealerSeat: this.state.dealerSeat,
      pot: this.state.pot,
    };

    const canBet = this._bettingPlayers();
    if (canBet.length <= 1) {
      this._finishHand("showdown");
      return this.state;
    }

    this.state.turnSeat = this._nextSeatMatching(
      this.state.dealerSeat,
      (p) => !p.sittingOut && !p.folded && !p.eliminated && !p.allIn
    );
    const firstP = this.getPlayerBySeat(this.state.turnSeat);
    this.state.message = `第 ${this.state.handNo} 局 · 第 1 轮（${firstP.nickname} 先行动，底注 ${this.baseBet}）`;
    return this.state;
  }

  _buildRaiseOptions(player) {
    const mult = player.hasLooked ? 2 : 1;
    const candidates = [
      this.state.currentStake + this.baseBet,
      this.state.currentStake + this.baseBet * 2,
      this.state.maxStake,
    ];
    const seen = new Set();
    const opts = [];
    for (const stake of candidates) {
      if (stake <= this.state.currentStake || stake > this.state.maxStake || seen.has(stake)) {
        continue;
      }
      seen.add(stake);
      const cost = stake * mult;
      if (player.chips >= cost) {
        opts.push({
          stake,
          cost,
          label: `加注至 ${stake}（实付 ${cost}）`,
        });
      }
    }
    return opts;
  }

  getLegalActions(playerId) {
    const empty = {
      isMyTurn: false,
      phase: this.state.phase,
      canLook: false,
      canCall: false,
      callCost: 0,
      canRaise: false,
      raiseOptions: [],
      canCompare: false,
      compareCost: 0,
      compareTargets: [],
      canFold: false,
    };

    if (this.state.phase !== "betting") return empty;
    const player = this.getPlayerById(playerId);
    if (!player || player.sittingOut || player.folded || player.eliminated) {
      return empty;
    }

    const canLook = !player.hasLooked && player.cards.length === 3;
    if (player.allIn || player.seatIndex !== this.state.turnSeat) {
      return { ...empty, canLook };
    }

    const active = this._activePlayers();
    const mult = player.hasLooked ? 2 : 1;
    const callCost = this.state.currentStake * mult;
    const compareCost = this.state.currentStake * (player.hasLooked ? 4 : 2);
    const raiseOptions = this._buildRaiseOptions(player);
    const compareAllowed = this.state.roundNo >= 2 || active.length === 2;
    const compareTargets = compareAllowed
      ? active.filter((p) => p.seatIndex !== player.seatIndex).map((p) => p.seatIndex)
      : [];

    return {
      isMyTurn: true,
      phase: "betting",
      canLook,
      canCall: player.chips > 0,
      callCost: Math.min(player.chips, callCost),
      canRaise: raiseOptions.length > 0,
      raiseOptions,
      canCompare: compareTargets.length > 0 && player.chips > 0,
      compareCost: Math.min(player.chips, compareCost),
      compareTargets,
      canFold: true,
    };
  }

  _pay(player, amount) {
    const actual = Math.max(0, Math.min(player.chips, Math.trunc(amount)));
    player.chips -= actual;
    player.totalBet += actual;
    this.state.pot += actual;
    if (player.chips === 0) {
      player.allIn = true;
    }
    return actual;
  }

  _checkRoundOrShowdown() {
    const active = this._activePlayers();
    if (active.length <= 1) {
      this._finishHand("last_standing");
      return true;
    }
    const betters = this._bettingPlayers();
    if (betters.length <= 1) {
      this._finishHand("showdown");
      return true;
    }
    const allActed = betters.every((p) => this.state.actedSeatsThisRound.has(p.seatIndex));
    if (allActed) {
      this.state.roundNo += 1;
      this.state.actedSeatsThisRound.clear();
      if (this.state.roundNo > this.state.maxRounds) {
        this._finishHand("max_rounds");
        return true;
      }
    }
    return false;
  }

  _advanceTurnAfterAction(lastActorSeat) {
    if (this._checkRoundOrShowdown()) return;
    const nextSeat = this._nextSeatMatching(
      lastActorSeat,
      (p) => !p.sittingOut && !p.folded && !p.eliminated && !p.allIn
    );
    if (nextSeat < 0) {
      this._finishHand("showdown");
      return;
    }
    this.state.turnSeat = nextSeat;
    const nextP = this.getPlayerBySeat(nextSeat);
    this.state.message = `第 ${this.state.roundNo} 轮 · 轮到 ${nextP.nickname}（单注 ${this.state.currentStake}）`;
  }

  applyAction(playerId, action, payloadOrValue = null, speech = "", actionTextOverride = "") {
    if (this.state.phase !== "betting") {
      throw new EngineError("INVALID_PHASE", "当前阶段不能执行炸金花动作");
    }
    const player = this.getPlayerById(playerId);
    if (!player) throw new EngineError("PLAYER_NOT_FOUND", "玩家不在牌桌中");
    if (player.sittingOut || player.folded || player.eliminated) {
      throw new EngineError("INVALID_STATE", "当前状态无法行动");
    }

    const act = String(action || "").toLowerCase();
    const obj = payloadOrValue !== null && typeof payloadOrValue === "object" ? payloadOrValue : {};

    if (act === "look") {
      if (player.hasLooked) {
        throw new EngineError("ALREADY_LOOKED", "你已经看过牌了");
      }
      player.hasLooked = true;
      player.lastAction = "看牌";
      player.actionText = actionTextOverride || "看牌";
      if (speech) player.bubble = speech;
      this.state.lastEvent = {
        type: "zjh_look",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        actionText: player.actionText,
      };
      this.state.message = `${player.nickname} 查看了手牌`;
      return this.state;
    }

    if (player.seatIndex !== this.state.turnSeat) {
      throw new EngineError("NOT_YOUR_TURN", "尚未轮到你行动");
    }
    if (player.allIn) {
      throw new EngineError("PLAYER_ALL_IN", "你已全下");
    }

    if (act === "call") {
      const mult = player.hasLooked ? 2 : 1;
      const desiredCost = this.state.currentStake * mult;
      const paid = this._pay(player, desiredCost);
      player.lastAction = player.allIn ? `全下 ${paid}` : `${player.hasLooked ? "明跟" : "闷跟"} ${paid}`;
      player.actionText = actionTextOverride || player.lastAction;
      if (speech) player.bubble = speech;
      this.state.actedSeatsThisRound.add(player.seatIndex);
      this.state.lastEvent = {
        type: "zjh_call",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        amount: paid,
        allIn: player.allIn,
        pot: this.state.pot,
        actionText: player.actionText,
      };
      this._advanceTurnAfterAction(player.seatIndex);
      return this.state;
    }

    if (act === "raise") {
      const rawStake = obj.stake !== undefined ? obj.stake : payloadOrValue;
      const stake = Number(rawStake);
      if (
        !Number.isInteger(stake) ||
        stake <= this.state.currentStake ||
        stake > this.state.maxStake
      ) {
        throw new EngineError("INVALID_STAKE", `加注单注必须满足 ${this.state.currentStake} < stake <= ${this.state.maxStake}`);
      }
      const mult = player.hasLooked ? 2 : 1;
      const cost = stake * mult;
      if (player.chips < cost) {
        throw new EngineError("INSUFFICIENT_CHIPS", `筹码不足，加注至 ${stake} 需支付 ${cost}`);
      }
      this.state.currentStake = stake;
      const paid = this._pay(player, cost);
      player.lastAction = player.allIn ? `全下加注 ${paid}` : `加注至 ${stake}`;
      player.actionText = actionTextOverride || player.lastAction;
      if (speech) player.bubble = speech;
      this.state.actedSeatsThisRound.add(player.seatIndex);
      this.state.lastEvent = {
        type: "zjh_raise",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        stake,
        amount: paid,
        pot: this.state.pot,
        actionText: player.actionText,
      };
      this._advanceTurnAfterAction(player.seatIndex);
      return this.state;
    }

    if (act === "compare") {
      const active = this._activePlayers();
      if (this.state.roundNo < 2 && active.length > 2) {
        throw new EngineError("COMPARE_NOT_ALLOWED", "第 2 轮起或仅剩 2 人时方可比牌");
      }
      const rawTarget = obj.targetSeat !== undefined ? obj.targetSeat : payloadOrValue;
      const targetSeat = Number(rawTarget);
      const target = this.getPlayerBySeat(targetSeat);
      if (
        !target ||
        target.seatIndex === player.seatIndex ||
        target.sittingOut ||
        target.folded ||
        target.eliminated
      ) {
        throw new EngineError("INVALID_TARGET", "无效的比牌目标");
      }
      const compareCost = this.state.currentStake * (player.hasLooked ? 4 : 2);
      const paid = this._pay(player, compareCost);
      const cmp = compareZjhHands(player.handEval, target.handEval);
      const challengerWon = cmp > 0;
      const winner = challengerWon ? player : target;
      const loser = challengerWon ? target : player;
      const is235Kill =
        (player.handEval && player.handEval.is235 && target.handEval && target.handEval.rank === 5 && challengerWon) ||
        (target.handEval && target.handEval.is235 && player.handEval && player.handEval.rank === 5 && !challengerWon);
      if (is235Kill) {
        if (!Array.isArray(this.state.handSpecialEvents)) this.state.handSpecialEvents = [];
        this.state.handSpecialEvents.push({
          type: "235_kill",
          playerId: winner.playerId,
          seatIndex: winner.seatIndex,
        });
      }
      loser.eliminated = true;
      loser.actionText = `比牌负于 ${winner.nickname}`;
      loser.lastAction = "比牌淘汰";
      player.lastAction = challengerWon ? `比牌胜 ${target.nickname}` : `比牌负 ${target.nickname}`;
      player.actionText = actionTextOverride || player.lastAction;
      if (speech) player.bubble = speech;

      this.state.lastCompare = {
        challengerSeat: player.seatIndex,
        targetSeat: target.seatIndex,
        winnerSeat: winner.seatIndex,
        loserSeat: loser.seatIndex,
      };
      this.state.actedSeatsThisRound.add(player.seatIndex);
      this.state.lastEvent = {
        type: "zjh_compare",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        targetSeat: target.seatIndex,
        winnerSeat: winner.seatIndex,
        loserSeat: loser.seatIndex,
        amount: paid,
        pot: this.state.pot,
      };

      this._advanceTurnAfterAction(player.seatIndex);
      return this.state;
    }

    if (act === "fold") {
      player.folded = true;
      player.lastAction = "弃牌";
      player.actionText = actionTextOverride || "弃牌";
      if (speech) player.bubble = speech;
      this.state.lastEvent = {
        type: "zjh_fold",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        actionText: player.actionText,
      };
      this._advanceTurnAfterAction(player.seatIndex);
      return this.state;
    }

    throw new EngineError("INVALID_ACTION", `不支持的炸金花动作: ${action}`);
  }

  _distributeSidePots(contenders) {
    const levels = Array.from(
      new Set(this.state.players.map((p) => p.totalBet).filter((b) => b > 0))
    ).sort((a, b) => a - b);

    const payouts = new Map();
    let prev = 0;
    for (const level of levels) {
      const slice = level - prev;
      prev = level;
      const contributors = this.state.players.filter((p) => p.totalBet >= level);
      const layerPot = slice * contributors.length;
      if (layerPot <= 0) continue;

      let eligible = contenders.filter((p) => p.totalBet >= level);
      if (eligible.length === 0) {
        eligible = contenders.slice();
      }

      // 寻找本层最大牌型（可能有完全平局）
      let winners = [eligible[0]];
      for (let i = 1; i < eligible.length; i++) {
        const cand = eligible[i];
        const cmp = compareZjhHands(cand.handEval, winners[0].handEval);
        if (cmp > 0) {
          winners = [cand];
        } else if (cmp === 0) {
          winners.push(cand);
        }
      }

      const each = Math.floor(layerPot / winners.length);
      let rem = layerPot - each * winners.length;
      if (rem > 0 && winners.length > 1) {
        const maxSeats = Math.max(8, this.state.players.length);
        winners.sort((a, b) => {
          const da = (a.seatIndex - this.state.dealerSeat - 1 + maxSeats * 2) % maxSeats;
          const db = (b.seatIndex - this.state.dealerSeat - 1 + maxSeats * 2) % maxSeats;
          return da - db;
        });
      }
      for (const w of winners) {
        const add = each + (rem > 0 ? 1 : 0);
        if (rem > 0) rem -= 1;
        payouts.set(w.playerId, (payouts.get(w.playerId) || 0) + add);
      }
      if (winners.some((w) => w.handEval && w.handEval.is235) && eligible.some((p) => p.handEval && p.handEval.rank === 5)) {
        if (!Array.isArray(this.state.handSpecialEvents)) this.state.handSpecialEvents = [];
        for (const w of winners) {
          if (w.handEval && w.handEval.is235) {
            this.state.handSpecialEvents.push({
              type: "235_kill",
              playerId: w.playerId,
              seatIndex: w.seatIndex,
            });
          }
        }
      }
    }
    return payouts;
  }

  _finishHand(reason) {
    const contenders = this._activePlayers();
    const payouts = new Map();

    if (contenders.length === 1) {
      payouts.set(contenders[0].playerId, this.state.pot);
    } else if (contenders.length > 1) {
      const sp = this._distributeSidePots(contenders);
      for (const [id, amt] of sp.entries()) payouts.set(id, amt);
    } else {
      // 极端保护：无幸存者则退还各自投入
      for (const p of this.state.players) {
        if (p.totalBet > 0) payouts.set(p.playerId, p.totalBet);
      }
    }

    const wonList = [];
    for (const p of this.state.players) {
      const won = payouts.get(p.playerId) || 0;
      p.chips += won;
      p.wonAmount = won;
      p.deltaChips = won - p.totalBet;
      p.winner = won > 0 && p.deltaChips >= 0 && contenders.includes(p);
      if (won > 0) {
        p.actionText = p.deltaChips >= 0 ? `+${p.deltaChips} (${p.handEval ? p.handEval.name : "赢"})` : `回收 ${won}`;
        wonList.push({ playerId: p.playerId, seatIndex: p.seatIndex, amount: won });
      } else if (p.totalBet > 0) {
        p.actionText = `-${p.totalBet}`;
      }
    }

    this.state.pot = 0;
    this.state.phase = "ended";
    this.state.turnSeat = -1;
    this.state.revealAll = true;

    const topWinner = contenders.length > 0
      ? contenders.reduce((best, p) => (p.wonAmount > best.wonAmount ? p : best), contenders[0])
      : null;

    const reasonLabel =
      reason === "max_rounds"
        ? `达到 ${this.state.maxRounds} 轮强制开牌`
        : reason === "showdown"
          ? "全下比牌结算"
          : "其余玩家退出";

    this.state.message = topWinner
      ? `${reasonLabel} · ${topWinner.nickname} 赢下底池（${topWinner.handEval ? topWinner.handEval.name : ""}）`
      : `${reasonLabel} · 牌局结束`;

    this.state.lastEvent = {
      type: "hand_ended",
      gameType: "zhajinhua",
      reason,
      winners: wonList,
      lastCompare: this.state.lastCompare,
    };
  }

  getViewForPlayer(viewerPlayerId) {
    const viewer = this.getPlayerById(viewerPlayerId);
    const legalActions = this.getLegalActions(viewerPlayerId);

    return {
      gameType: "zhajinhua",
      handNo: this.state.handNo,
      phase: this.state.phase,
      baseBet: this.state.baseBet,
      currentStake: this.state.currentStake,
      maxStake: this.state.maxStake,
      pot: this.state.pot,
      roundNo: this.state.roundNo,
      maxRounds: this.state.maxRounds,
      dealerSeat: this.state.dealerSeat,
      turnSeat: this.state.turnSeat,
      revealAll: this.state.revealAll,
      runout: false,
      message: this.state.message,
      lastEvent: this.state.lastEvent,
      lastCompare: this.state.lastCompare ? { ...this.state.lastCompare } : null,
      turnDeadlineTs: null,
      turnTimeoutSec: this.turnTimeoutSec,
      myPlayerId: viewer ? viewer.playerId : null,
      mySeatIndex: viewer ? viewer.seatIndex : -1,
      legalActions,
      seats: this.state.players.map((p) => {
        // 即使本人，未看牌前也隐藏手牌
        const canSeeCards =
          (p.playerId === viewerPlayerId && p.hasLooked) || this.state.revealAll;
        return {
          seatIndex: p.seatIndex,
          playerId: p.playerId,
          nickname: p.nickname,
          avatar: p.avatar,
          isAI: p.isAI,
          isHost: false,
          connected: true,
          chips: p.chips,
          sittingOut: p.sittingOut,
          totalBet: p.totalBet,
          hasLooked: p.hasLooked,
          folded: p.folded,
          eliminated: p.eliminated,
          allIn: p.allIn,
          actionText: p.actionText,
          handName: canSeeCards && p.handEval ? p.handEval.name : "",
          handRank: canSeeCards && p.handEval ? p.handEval.rank : -1,
          winner: p.winner,
          wonAmount: p.wonAmount,
          deltaChips: p.deltaChips,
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
  createZjhDeck,
  sortZjhCards,
  evaluateZjhHand,
  compareZjhHands,
  decideZjhAI,
  ZhajinhuaEngine,
};
