"use strict";

const crypto = require("crypto");
const { EngineError } = require("./holdemEngine");

const NIUNIU_SUITS = [
  { symbol: "♠", color: "black", power: 4 },
  { symbol: "♥", color: "red", power: 3 },
  { symbol: "♣", color: "black", power: 2 },
  { symbol: "♦", color: "red", power: 1 },
];

const SUIT_POWER = {
  "♠": 4,
  "♥": 3,
  "♣": 2,
  "♦": 1,
};

const NIUNIU_RANKS = [
  { label: "A", value: 1 },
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
];

const BULL_NAMES = [
  "无牛",
  "牛一",
  "牛二",
  "牛三",
  "牛四",
  "牛五",
  "牛六",
  "牛七",
  "牛八",
  "牛九",
  "牛牛",
];

const VALID_ROB_MULTS = new Set([0, 1, 2, 3]);
const VALID_BET_MULTS = new Set([1, 2, 3, 5]);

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

function createNiuNiuDeck(randInt = secureRandomInt) {
  const deck = [];
  for (const s of NIUNIU_SUITS) {
    for (const r of NIUNIU_RANKS) {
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

function cardBullPoint(card) {
  return Math.min(10, card.value);
}

function compareSingleCard(a, b) {
  if (a.value !== b.value) return a.value - b.value;
  return (SUIT_POWER[a.suit] || 0) - (SUIT_POWER[b.suit] || 0);
}

function findMaxCard(cards5) {
  let best = cards5[0];
  for (let i = 1; i < cards5.length; i++) {
    if (compareSingleCard(cards5[i], best) > 0) {
      best = cards5[i];
    }
  }
  return { ...best };
}

/**
 * 斗牛 5 张牌型评估器
 * 优先级：五小牛(13, x5) > 炸弹牛(12, x4) > 五花牛(11, x5) > 牛牛(10, x3) > 牛九..牛七(x2) > 牛六..牛一(x1) > 无牛(0, x1)
 */
function evaluateNiuNiu(cards5) {
  if (!Array.isArray(cards5) || cards5.length !== 5) {
    throw new EngineError("INVALID_CARDS", "斗牛评估必须提供恰好 5 张牌");
  }

  const copy = cards5.map((c) => ({ ...c }));
  const maxCard = findMaxCard(copy);
  const descSorted = [...copy].sort((a, b) => compareSingleCard(b, a));

  // 1. 五小牛：5 张牌点数均 < 5 且点数总和 <= 10
  const rawSum = copy.reduce((sum, c) => sum + c.value, 0);
  if (copy.every((c) => c.value < 5) && rawSum <= 10) {
    return {
      rank: 13,
      mult: 5,
      name: "五小牛",
      orderedCards: descSorted,
      bullGroup: [0, 1, 2, 3, 4],
      maxCard,
    };
  }

  // 2. 炸弹牛：存在 4 张相同点数
  const freq = new Map();
  for (const c of copy) {
    freq.set(c.value, (freq.get(c.value) || 0) + 1);
  }
  for (const [val, cnt] of freq.entries()) {
    if (cnt === 4) {
      const quads = copy
        .filter((c) => c.value === val)
        .sort((a, b) => compareSingleCard(b, a));
      const kicker = copy.filter((c) => c.value !== val);
      return {
        rank: 12,
        mult: 4,
        name: "炸弹牛",
        orderedCards: [...quads, ...kicker],
        bullGroup: [0, 1, 2, 3],
        maxCard,
      };
    }
  }

  // 3. 五花牛：5 张牌均为 J/Q/K (value >= 11)
  if (copy.every((c) => c.value >= 11)) {
    return {
      rank: 11,
      mult: 5,
      name: "五花牛",
      orderedCards: descSorted,
      bullGroup: [0, 1, 2, 3, 4],
      maxCard,
    };
  }

  // 4. 常规有牛（穷举 10 组三张组合，取最大牛数）
  const pts = copy.map(cardBullPoint);
  let best = null;

  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 4; j++) {
      for (let k = j + 1; k < 5; k++) {
        if ((pts[i] + pts[j] + pts[k]) % 10 !== 0) continue;
        const restIdx = [];
        for (let idx = 0; idx < 5; idx++) {
          if (idx !== i && idx !== j && idx !== k) restIdx.push(idx);
        }
        const rem = (pts[restIdx[0]] + pts[restIdx[1]]) % 10;
        const rank = rem === 0 ? 10 : rem;
        const mult = rank === 10 ? 3 : rank >= 7 ? 2 : 1;
        if (!best || rank > best.rank) {
          best = {
            rank,
            mult,
            name: BULL_NAMES[rank],
            orderedCards: [
              copy[i],
              copy[j],
              copy[k],
              copy[restIdx[0]],
              copy[restIdx[1]],
            ],
            bullGroup: [0, 1, 2],
            maxCard,
          };
        }
      }
    }
  }

  if (best) return best;

  // 5. 无牛
  return {
    rank: 0,
    mult: 1,
    name: "无牛",
    orderedCards: copy,
    bullGroup: [],
    maxCard,
  };
}

/**
 * 比较两手斗牛评估结果：先比 rank，再比最大牌点数(K=13最大, A=1最小)，最后比最大牌花色(♠>♥>♣>♦)
 */
function compareNiuNiu(a, b) {
  if (a.rank !== b.rank) return a.rank - b.rank;
  if (a.maxCard.value !== b.maxCard.value) return a.maxCard.value - b.maxCard.value;
  return (SUIT_POWER[a.maxCard.suit] || 0) - (SUIT_POWER[b.maxCard.suit] || 0);
}

/**
 * 斗牛 AI 决策（严格仅根据前 4 张明牌评估，绝不偷看第 5 张暗牌）
 */
function decideNiuNiuAI(state, aiPlayer) {
  const visible4 = (aiPlayer.cards || []).slice(0, 4);
  const pts = visible4.map(cardBullPoint);
  const values = visible4.map((c) => c.value);

  const freq = new Map();
  for (const v of values) freq.set(v, (freq.get(v) || 0) + 1);
  const maxSame = Math.max(0, ...freq.values());

  let strength = 0.25;

  // 四小牌冲击五小牛 / 四张同点已成炸弹牛
  const sum4 = values.reduce((s, v) => s + v, 0);
  if (maxSame === 4 || (visible4.length === 4 && values.every((v) => v < 5) && sum4 <= 6)) {
    strength = 0.95;
  } else if (visible4.length === 4 && values.every((v) => v >= 11)) {
    // 四张花牌冲击五花牛或稳牛牛
    strength = 0.86;
  } else {
    // 检查前 4 张中是否存在 3 张凑 10（已保底有牛！）
    let bestGuaranteedRem = -1;
    if (pts.length === 4) {
      for (let skip = 0; skip < 4; skip++) {
        const triSum = pts.reduce((s, p, idx) => (idx === skip ? s : s + p), 0);
        if (triSum % 10 === 0) {
          const fourth = pts[skip];
          if (fourth > bestGuaranteedRem) bestGuaranteedRem = fourth;
        }
      }
    }

    if (bestGuaranteedRem >= 0) {
      // 保底有牛，剩余第 4 张越接近 10/8/9 越有爆发力
      strength = 0.62 + (bestGuaranteedRem === 10 ? 0.18 : bestGuaranteedRem >= 7 ? 0.12 : 0.05);
    } else if (maxSame === 3) {
      strength = 0.64;
    } else {
      // 检查是否有任意 2 张凑 10（第 5 张摸到 10/J/Q/K 即可成牛）
      let hasPair10 = false;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          if ((pts[i] + pts[j]) % 10 === 0) hasPair10 = true;
        }
      }
      const maxVal = values.length > 0 ? Math.max(...values) : 1;
      strength = hasPair10 ? 0.46 + maxVal / 120 : 0.2 + maxVal / 60;
    }
  }

  const aggr = aiPlayer.aiProfile && typeof aiPlayer.aiProfile.aggr === "number"
    ? aiPlayer.aiProfile.aggr
    : 0.5;
  const adjusted = strength + (aggr - 0.5) * 0.14 + (Math.random() - 0.5) * 0.08;

  if (state.phase === "robbing") {
    let mult = 0;
    if (adjusted >= 0.78) mult = 3;
    else if (adjusted >= 0.62) mult = 2;
    else if (adjusted >= 0.47) mult = 1;

    const speech =
      mult === 3
        ? "前四张太稳了，3倍抢庄！"
        : mult === 2
          ? "势头不错，2倍抢庄！"
          : mult === 1
            ? "试着抢一下庄。"
            : "这把不抢，稳一手。";
    return { action: "rob", mult, speech };
  }

  if (state.phase === "betting") {
    let mult = 1;
    if (adjusted >= 0.8) mult = 5;
    else if (adjusted >= 0.64) mult = 3;
    else if (adjusted >= 0.48) mult = 2;

    const speech =
      mult === 5
        ? "五倍压上，开牌见分晓！"
        : mult === 3
          ? "三倍跟进！"
          : mult === 2
            ? "两倍下注。"
            : "一倍探探风声。";
    return { action: "bet", mult, speech };
  }

  return { action: "bet", mult: 1, speech: "" };
}

class NiuNiuEngine {
  /**
   * @param {{
   *   baseBet?: number,
   *   startingChips?: number,
   *   turnTimeoutSec?: number,
   *   players: Array<{ playerId: string, seatIndex: number, nickname: string, avatar?: string, isAI?: boolean, chips?: number, aiProfile?: object }>,
   *   deckFactory?: () => Array<object>
   * }} options
   */
  constructor(options) {
    if (!options || !Array.isArray(options.players) || options.players.length < 2) {
      throw new EngineError("INVALID_PLAYERS", "至少需要 2 名玩家才能开始斗牛");
    }
    if (options.players.length > 8) {
      throw new EngineError("TOO_MANY_PLAYERS", "斗牛单桌最多支持 8 名玩家");
    }

    this.baseBet = Math.max(1, Math.trunc(options.baseBet || 10));
    this.startingChips = Math.max(this.baseBet * 5, Math.trunc(options.startingChips || 1000));
    this.turnTimeoutSec = options.turnTimeoutSec || 0;
    this.deckFactory = options.deckFactory || (() => createNiuNiuDeck());

    const sorted = [...options.players].sort((a, b) => a.seatIndex - b.seatIndex);
    this.state = {
      gameType: "niuniu",
      handNo: 0,
      phase: "idle", // idle | robbing | betting | ended
      baseBet: this.baseBet,
      bankerSeat: -1,
      bankerMult: 1,
      turnSeat: -1,
      revealAll: false,
      runout: false,
      message: "等待房主开始斗牛牌局",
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
        inCurrentHand: false,
        cards: [],
        robMult: -1,
        betMult: 0,
        hasActed: false,
        actionText: "",
        handEval: null,
        handRank: 0,
        handName: "",
        handMult: 1,
        bullGroup: [],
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

  _inHandPlayers() {
    return this.state.players.filter((p) => p.inCurrentHand);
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

  getPendingAIPlayers() {
    if (this.state.phase === "robbing") {
      return this._inHandPlayers().filter((p) => p.isAI && p.robMult < 0);
    }
    if (this.state.phase === "betting") {
      return this._inHandPlayers().filter(
        (p) => p.isAI && p.seatIndex !== this.state.bankerSeat && p.betMult <= 0
      );
    }
    return [];
  }

  getPendingHumanPlayers() {
    if (this.state.phase === "robbing") {
      return this._inHandPlayers().filter((p) => !p.isAI && !p.left && p.robMult < 0);
    }
    if (this.state.phase === "betting") {
      return this._inHandPlayers().filter(
        (p) => !p.isAI && !p.left && p.seatIndex !== this.state.bankerSeat && p.betMult <= 0
      );
    }
    return [];
  }

  autoActPendingHumans(reason = "timeout", onlyPlayerIds = null) {
    const acted = [];
    const filterSet = onlyPlayerIds instanceof Set ? onlyPlayerIds : null;

    if (this.state.phase === "robbing") {
      const pending = this.getPendingHumanPlayers().filter(
        (p) => !filterSet || filterSet.has(p.playerId)
      );
      const label = reason === "disconnect" ? "断线不抢" : "超时不抢";
      for (const p of pending) {
        if (this.state.phase !== "robbing") break;
        if (p.robMult < 0) {
          this.applyAction(p.playerId, "rob", 0, "", label);
          acted.push({ player: p, action: "rob", mult: 0, label });
        }
      }
      return acted;
    }

    if (this.state.phase === "betting") {
      const pending = this.getPendingHumanPlayers().filter(
        (p) => !filterSet || filterSet.has(p.playerId)
      );
      const label = reason === "disconnect" ? "断线 x1" : "超时 x1";
      for (const p of pending) {
        if (this.state.phase !== "betting") break;
        if (p.seatIndex !== this.state.bankerSeat && p.betMult <= 0) {
          this.applyAction(p.playerId, "bet", 1, "", label);
          acted.push({ player: p, action: "bet", mult: 1, label });
        }
      }
      return acted;
    }

    return acted;
  }

  markPlayerLeft(playerId) {
    const player = this.getPlayerById(playerId);
    if (!player) return this.state;

    player.left = true;

    if (this.state.phase === "robbing" && player.inCurrentHand && player.robMult < 0) {
      this.applyAction(playerId, "rob", 0, "", "离桌不抢");
    } else if (
      this.state.phase === "betting" &&
      player.inCurrentHand &&
      player.seatIndex !== this.state.bankerSeat &&
      player.betMult <= 0
    ) {
      this.applyAction(playerId, "bet", 1, "", "离桌 x1");
    }

    player.sittingOut = true;
    if (!player.actionText) {
      player.actionText = "已离桌";
    }

    this.state.lastEvent = {
      type: "player_left",
      playerId: player.playerId,
      seatIndex: player.seatIndex,
      actionText: player.actionText,
    };

    return this.state;
  }

  startHand() {
    if (this.state.phase !== "idle" && this.state.phase !== "ended") {
      throw new EngineError("HAND_IN_PROGRESS", "当前牌局尚未结束");
    }

    for (const p of this.state.players) {
      if (p.isAI && !p.left && p.chips < this.baseBet * 5) {
        p.chips += this.startingChips;
      }
      p.sittingOut = Boolean(p.left) || p.chips <= 0;
    }

    const eligible = this.state.players.filter((p) => !p.sittingOut);
    if (eligible.length < 2) {
      throw new EngineError("NOT_ENOUGH_PLAYERS", "至少需要 2 名持有筹码的玩家才能发牌");
    }

    const deck = this.deckFactory();
    if (!Array.isArray(deck) || deck.length < eligible.length * 5) {
      throw new EngineError("INVALID_DECK", "斗牛牌堆数量不足");
    }

    this.state.handNo += 1;
    this.state.phase = "robbing";
    this.state.bankerSeat = -1;
    this.state.bankerMult = 1;
    this.state.turnSeat = -1;
    this.state.revealAll = false;
    this.state.runout = false;
    this.state.handSpecialEvents = [];

    for (const p of this.state.players) {
      p.inCurrentHand = !p.sittingOut;
      p.cards = [];
      p.robMult = -1;
      p.betMult = 0;
      p.hasActed = false;
      p.actionText = p.left ? "已离桌" : p.sittingOut ? "观战/筹码耗尽" : "";
      p.handEval = null;
      p.handRank = 0;
      p.handName = "";
      p.handMult = 1;
      p.bullGroup = [];
      p.winner = false;
      p.wonAmount = 0;
      p.deltaChips = 0;
      p.bubble = "";
    }

    for (let r = 0; r < 5; r++) {
      for (const p of eligible) {
        p.cards.push(deck.pop());
      }
    }

    this.state.message = `第 ${this.state.handNo} 局 · 明牌抢庄（前4张已亮）`;
    this.state.lastEvent = {
      type: "hand_started",
      gameType: "niuniu",
      handNo: this.state.handNo,
    };

    return this.state;
  }

  getLegalActions(playerId) {
    const player = this.getPlayerById(playerId);
    const isBanker = Boolean(player && player.seatIndex === this.state.bankerSeat);
    const active = Boolean(player && player.inCurrentHand && !player.left);
    const canRob = this.state.phase === "robbing" && active && player.robMult < 0;
    const canBet = this.state.phase === "betting" && active && !isBanker && player.betMult <= 0;

    return {
      isMyTurn: canRob || canBet,
      phase: this.state.phase,
      canRob,
      robOptions: [0, 1, 2, 3],
      canBet,
      betOptions: [1, 2, 3, 5],
      isBanker,
    };
  }

  applyAction(playerId, action, payloadOrMult = null, speech = "", actionTextOverride = "") {
    const player = this.getPlayerById(playerId);
    if (!player) throw new EngineError("PLAYER_NOT_FOUND", "玩家不在牌桌中");
    if (!player.inCurrentHand) {
      throw new EngineError("PLAYER_SITTING_OUT", "你本局未上桌");
    }

    const normalizedAction = String(action || "").toLowerCase();
    const rawMult =
      payloadOrMult !== null && typeof payloadOrMult === "object"
        ? payloadOrMult.mult
        : payloadOrMult;
    const mult = Number(rawMult);

    if (this.state.phase === "robbing") {
      if (normalizedAction !== "rob") {
        throw new EngineError("INVALID_ACTION", "抢庄阶段仅支持 rob 动作");
      }
      if (player.robMult >= 0) {
        throw new EngineError("ALREADY_ACTED", "你已完成抢庄选择");
      }
      if (!Number.isInteger(mult) || !VALID_ROB_MULTS.has(mult)) {
        throw new EngineError("INVALID_ROB_MULT", "抢庄倍数必须是 0、1、2 或 3");
      }

      player.robMult = mult;
      player.hasActed = true;
      player.actionText = actionTextOverride || (mult === 0 ? "不抢" : `抢庄 x${mult}`);
      if (speech) player.bubble = speech;

      this.state.lastEvent = {
        type: "niuniu_rob",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        mult,
        actionText: player.actionText,
      };

      const participants = this._inHandPlayers();
      if (participants.every((p) => p.robMult >= 0)) {
        this._resolveBanker();
      }
      return this.state;
    }

    if (this.state.phase === "betting") {
      if (normalizedAction !== "bet") {
        throw new EngineError("INVALID_ACTION", "下注阶段仅支持 bet 动作");
      }
      if (player.seatIndex === this.state.bankerSeat) {
        throw new EngineError("BANKER_CANNOT_BET", "庄家无需下注");
      }
      if (player.betMult > 0) {
        throw new EngineError("ALREADY_ACTED", "你已完成下注");
      }
      if (!Number.isInteger(mult) || !VALID_BET_MULTS.has(mult)) {
        throw new EngineError("INVALID_BET_MULT", "闲家下注倍数必须是 1、2、3 或 5");
      }

      player.betMult = mult;
      player.hasActed = true;
      player.actionText = actionTextOverride || `下注 x${mult}`;
      if (speech) player.bubble = speech;

      this.state.lastEvent = {
        type: "niuniu_bet",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        mult,
        actionText: player.actionText,
      };

      const nonBankers = this._inHandPlayers().filter(
        (p) => p.seatIndex !== this.state.bankerSeat
      );
      if (nonBankers.every((p) => p.betMult > 0)) {
        this._settleHand();
      }
      return this.state;
    }

    throw new EngineError("INVALID_PHASE", "当前阶段不能执行牌局动作");
  }

  _resolveBanker() {
    const participants = this._inHandPlayers();
    const maxRob = Math.max(...participants.map((p) => p.robMult));
    let candidates = participants.filter((p) => p.robMult === maxRob);

    // 若最高抢庄倍数的候选中存在未离桌玩家，优先从中随机选庄
    const activeCandidates = candidates.filter((p) => !p.left);
    if (activeCandidates.length > 0) {
      candidates = activeCandidates;
    }

    const chosen = candidates[secureRandomInt(candidates.length)];
    this.state.bankerSeat = chosen.seatIndex;
    this.state.bankerMult = maxRob === 0 ? 1 : maxRob;
    this.state.phase = "betting";

    for (const p of participants) {
      if (p.seatIndex === this.state.bankerSeat) {
        p.hasActed = true;
        p.actionText = `庄家 x${this.state.bankerMult}`;
      } else {
        p.hasActed = false;
        p.betMult = 0;
        p.actionText = p.left ? "离桌 x1" : "";
      }
    }

    this.state.message = `${chosen.nickname} 成为庄家（x${this.state.bankerMult}），闲家请选择下注倍数`;
    this.state.lastEvent = {
      type: "niuniu_banker_chosen",
      bankerSeat: chosen.seatIndex,
      bankerPlayerId: chosen.playerId,
      bankerMult: this.state.bankerMult,
      candidates: candidates.map((c) => c.seatIndex),
    };

    // 若有闲家在抢庄阶段就已离桌，立即为其自动下 1 倍防卡顿
    const leftNonBankers = participants.filter(
      (p) => p.left && p.seatIndex !== this.state.bankerSeat && p.betMult <= 0
    );
    for (const p of leftNonBankers) {
      if (this.state.phase !== "betting") break;
      this.applyAction(p.playerId, "bet", 1, "", "离桌 x1");
    }
  }

  _settleHand() {
    const participants = this._inHandPlayers();
    for (const p of participants) {
      const ev = evaluateNiuNiu(p.cards);
      p.cards = ev.orderedCards;
      p.handEval = ev;
      p.handRank = ev.rank;
      p.handName = ev.name;
      p.handMult = ev.mult;
      p.bullGroup = ev.bullGroup.slice();
    }

    const banker = this.getPlayerBySeat(this.state.bankerSeat);
    const nonBankers = participants.filter((p) => p.seatIndex !== this.state.bankerSeat);

    let bankerNet = 0;
    const winningNonBankers = [];

    // 第一轮：庄家先收取输牌闲家的筹码（闲家最多输光自己现有筹码）
    for (const p of nonBankers) {
      const cmp = compareNiuNiu(p.handEval, banker.handEval);
      if (cmp < 0) {
        const rawDelta = this.baseBet * this.state.bankerMult * p.betMult * banker.handEval.mult;
        const loss = Math.min(p.chips, rawDelta);
        p.chips -= loss;
        p.deltaChips = -loss;
        p.winner = false;
        p.wonAmount = 0;
        banker.chips += loss;
        bankerNet += loss;
      } else if (cmp > 0) {
        const owed = this.baseBet * this.state.bankerMult * p.betMult * p.handEval.mult;
        winningNonBankers.push({ player: p, owed });
      } else {
        p.deltaChips = 0;
        p.winner = false;
        p.wonAmount = 0;
      }
    }

    // 第二轮：庄家赔付赢牌闲家（总赔付上限为庄家当前筹码，不足则按比例分配且精确守恒）
    const totalOwed = winningNonBankers.reduce((sum, item) => sum + item.owed, 0);
    if (totalOwed > 0) {
      const payouts = new Map();
      if (totalOwed <= banker.chips) {
        for (const item of winningNonBankers) {
          payouts.set(item.player.playerId, item.owed);
        }
      } else {
        const available = banker.chips;
        let distributed = 0;
        for (const item of winningNonBankers) {
          const share = Math.floor((available * item.owed) / totalOwed);
          payouts.set(item.player.playerId, share);
          distributed += share;
        }
        let remainder = available - distributed;
        // 剩余 1 筹码零头按座位序补齐给未满额的赢家
        const orderedWinners = [...winningNonBankers].sort(
          (a, b) => a.player.seatIndex - b.player.seatIndex
        );
        for (const item of orderedWinners) {
          if (remainder <= 0) break;
          const cur = payouts.get(item.player.playerId) || 0;
          if (cur < item.owed) {
            payouts.set(item.player.playerId, cur + 1);
            remainder -= 1;
          }
        }
      }

      for (const item of winningNonBankers) {
        const paid = payouts.get(item.player.playerId) || 0;
        item.player.chips += paid;
        item.player.deltaChips = paid;
        item.player.winner = paid > 0;
        item.player.wonAmount = paid;
        banker.chips -= paid;
        bankerNet -= paid;
      }
    }

    banker.deltaChips = bankerNet;
    banker.winner = bankerNet > 0;
    banker.wonAmount = Math.max(0, bankerNet);
    if (!Array.isArray(this.state.handSpecialEvents)) this.state.handSpecialEvents = [];
    for (const p of participants) {
      if (p.deltaChips > 0 && p.handRank >= 10) {
        this.state.handSpecialEvents.push({
          type: "niuniu_high",
          playerId: p.playerId,
          seatIndex: p.seatIndex,
        });
      }
    }

    for (const p of participants) {
      if (p.deltaChips > 0) {
        p.actionText = `${p.handName} +${p.deltaChips}`;
      } else if (p.deltaChips < 0) {
        p.actionText = `${p.handName} ${p.deltaChips}`;
      } else {
        p.actionText = `${p.handName} ±0`;
      }
    }

    this.state.phase = "ended";
    this.state.revealAll = true;
    this.state.turnSeat = -1;

    const bankerSign = bankerNet > 0 ? `+${bankerNet}` : `${bankerNet}`;
    this.state.message = `摊牌结算 · 庄家 ${banker.nickname}（${banker.handName}）${bankerSign}`;
    this.state.lastEvent = {
      type: "hand_ended",
      gameType: "niuniu",
      bankerSeat: banker.seatIndex,
      bankerNet,
      winners: participants
        .filter((p) => p.winner)
        .map((p) => ({
          playerId: p.playerId,
          seatIndex: p.seatIndex,
          amount: p.wonAmount,
          handName: p.handName,
        })),
    };
  }

  getViewForPlayer(viewerPlayerId) {
    const viewer = this.getPlayerById(viewerPlayerId);
    const legalActions = this.getLegalActions(viewerPlayerId);

    return {
      gameType: "niuniu",
      handNo: this.state.handNo,
      phase: this.state.phase,
      baseBet: this.state.baseBet,
      bankerSeat: this.state.bankerSeat,
      bankerMult: this.state.bankerMult,
      turnSeat: -1,
      revealAll: this.state.revealAll,
      runout: false,
      turnDeadlineTs: null,
      turnTimeoutSec: this.turnTimeoutSec,
      message: this.state.message,
      lastEvent: this.state.lastEvent,
      myPlayerId: viewer ? viewer.playerId : null,
      mySeatIndex: viewer ? viewer.seatIndex : -1,
      legalActions,
      seats: this.state.players.map((p) => {
        let cards;
        if (this.state.revealAll) {
          cards = p.cards.map((c) => ({ ...c }));
        } else if (p.playerId === viewerPlayerId && p.cards.length === 5) {
          cards = [
            ...p.cards.slice(0, 4).map((c) => ({ ...c })),
            { hidden: true },
          ];
        } else {
          cards = p.cards.map(() => ({ hidden: true }));
        }

        return {
          seatIndex: p.seatIndex,
          playerId: p.playerId,
          nickname: p.nickname,
          avatar: p.avatar,
          isAI: p.isAI,
          chips: p.chips,
          sittingOut: p.sittingOut,
          isBanker: p.seatIndex === this.state.bankerSeat,
          robMult: p.robMult,
          betMult: p.betMult,
          hasActed: p.hasActed,
          actionText: p.actionText,
          handRank: this.state.revealAll ? p.handRank : 0,
          handName: this.state.revealAll ? p.handName : "",
          handMult: this.state.revealAll ? p.handMult : 1,
          bullGroup: this.state.revealAll ? p.bullGroup.slice() : [],
          winner: p.winner,
          wonAmount: p.wonAmount,
          deltaChips: p.deltaChips,
          bubble: p.bubble,
          cards,
        };
      }),
    };
  }
}

module.exports = {
  SUIT_POWER,
  BULL_NAMES,
  createNiuNiuDeck,
  evaluateNiuNiu,
  compareNiuNiu,
  decideNiuNiuAI,
  NiuNiuEngine,
};
