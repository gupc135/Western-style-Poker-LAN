/**
 * 炸金花（赢三张）纯前端 ESM 核心引擎（v2.3）
 *
 * 与服务端 Node.js / Android Kotlin 端保持 100% 一致的牌型评估、235 特殊规则、
 * A23 最小顺子、花色决胜（♠4>♥3>♣2>♦1）、零和筹码守恒与 getView() 结构。
 */

const ZJH_SUITS = [
  { symbol: "♠", color: "black", power: 4 },
  { symbol: "♥", color: "red", power: 3 },
  { symbol: "♣", color: "black", power: 2 },
  { symbol: "♦", color: "red", power: 1 },
];

export const ZJH_SUIT_POWER = {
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

export const ZJH_RANK_NAMES = {
  6: "豹子",
  5: "顺金",
  4: "金花",
  3: "顺子",
  2: "对子",
  1: "散牌",
};

function randomInt(maxExclusive) {
  if (maxExclusive <= 1) return 0;
  if (typeof globalThis !== "undefined" && globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] % maxExclusive;
  }
  return Math.floor(Math.random() * maxExclusive);
}

function shuffleCards(arr, randInt = randomInt) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createZjhDeck(randInt = randomInt) {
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

function suitPowerOf(card) {
  return ZJH_SUIT_POWER[card && card.suit] || 0;
}

function compareCardDesc(a, b) {
  if (b.value !== a.value) return b.value - a.value;
  return suitPowerOf(b) - suitPowerOf(a);
}

function isStraight3(sortedAscValues) {
  const [a, b, c] = sortedAscValues;
  if (a === 2 && b === 3 && c === 14) {
    return { straight: true, high: 3, isA23: true };
  }
  if (b === a + 1 && c === b + 1) {
    return { straight: true, high: c, isA23: false };
  }
  return { straight: false, high: 0, isA23: false };
}

/**
 * 炸金花 3 张牌型评估器
 * 级别：豹子(6) > 顺金(5) > 金花(4) > 顺子(3) > 对子(2) > 散牌(1)
 * 特殊：非同花 2-3-5 标记 is235=true（仅吃豹子）
 * 顺子：A-2-3 为最小顺子（high=3 < 4-3-2）
 * 花色决胜：♠4 > ♥3 > ♣2 > ♦1
 */
export function evaluateZjhHand(cards3) {
  if (!Array.isArray(cards3) || cards3.length !== 3) {
    throw new Error("炸金花评估必须提供恰好 3 张牌");
  }
  const sortedDesc = cards3.map((c) => ({ ...c })).sort(compareCardDesc);
  const valsAsc = sortedDesc.map((c) => c.value).sort((a, b) => a - b);
  const isFlush = sortedDesc[0].suit === sortedDesc[1].suit && sortedDesc[1].suit === sortedDesc[2].suit;
  const st = isStraight3(valsAsc);
  const isTriple = valsAsc[0] === valsAsc[1] && valsAsc[1] === valsAsc[2];
  const isPair = !isTriple && (valsAsc[0] === valsAsc[1] || valsAsc[1] === valsAsc[2]);
  const is235 = !isFlush && valsAsc[0] === 2 && valsAsc[1] === 3 && valsAsc[2] === 5;

  if (isTriple) {
    const suitOrder = sortedDesc.map(suitPowerOf);
    return {
      rank: 6,
      name: "豹子",
      is235: false,
      tieValues: [valsAsc[0]],
      tieSuits: suitOrder,
      orderedCards: sortedDesc,
    };
  }

  if (isFlush && st.straight) {
    const ordered = st.isA23
      ? [
          sortedDesc.find((c) => c.value === 3),
          sortedDesc.find((c) => c.value === 2),
          sortedDesc.find((c) => c.value === 14),
        ]
      : sortedDesc;
    return {
      rank: 5,
      name: "顺金",
      is235: false,
      tieValues: [st.high],
      tieSuits: ordered.map(suitPowerOf),
      orderedCards: ordered,
    };
  }

  if (isFlush) {
    return {
      rank: 4,
      name: "金花",
      is235: false,
      tieValues: sortedDesc.map((c) => c.value),
      tieSuits: sortedDesc.map(suitPowerOf),
      orderedCards: sortedDesc,
    };
  }

  if (st.straight) {
    const ordered = st.isA23
      ? [
          sortedDesc.find((c) => c.value === 3),
          sortedDesc.find((c) => c.value === 2),
          sortedDesc.find((c) => c.value === 14),
        ]
      : sortedDesc;
    return {
      rank: 3,
      name: "顺子",
      is235: false,
      tieValues: [st.high],
      tieSuits: ordered.map(suitPowerOf),
      orderedCards: ordered,
    };
  }

  if (isPair) {
    const pairRank = valsAsc[0] === valsAsc[1] ? valsAsc[0] : valsAsc[2];
    const kickerRank = valsAsc[0] === valsAsc[1] ? valsAsc[2] : valsAsc[0];
    const pairCards = sortedDesc.filter((c) => c.value === pairRank).sort((a, b) => suitPowerOf(b) - suitPowerOf(a));
    const kickerCard = sortedDesc.find((c) => c.value === kickerRank);
    const ordered = [...pairCards, kickerCard];
    return {
      rank: 2,
      name: "对子",
      is235: false,
      tieValues: [pairRank, kickerRank],
      tieSuits: [suitPowerOf(pairCards[0]), suitPowerOf(pairCards[1]), suitPowerOf(kickerCard)],
      orderedCards: ordered,
    };
  }

  return {
    rank: 1,
    name: is235 ? "散牌(235)" : "散牌",
    is235,
    tieValues: sortedDesc.map((c) => c.value),
    tieSuits: sortedDesc.map(suitPowerOf),
    orderedCards: sortedDesc,
  };
}

function normalizeEval(handOrCards) {
  if (Array.isArray(handOrCards)) return evaluateZjhHand(handOrCards);
  if (handOrCards && typeof handOrCards.rank === "number") return handOrCards;
  throw new Error("无效的炸金花手牌参数");
}

/**
 * 比较两手炸金花牌力：>0 表示 a 胜，<0 表示 b 胜，0 表示完全相同
 */
export function compareZjhHands(aInput, bInput) {
  const a = normalizeEval(aInput);
  const b = normalizeEval(bInput);

  if (a.is235 && b.rank === 6) return 1;
  if (b.is235 && a.rank === 6) return -1;

  if (a.rank !== b.rank) return a.rank - b.rank;

  const valLen = Math.max(a.tieValues.length, b.tieValues.length);
  for (let i = 0; i < valLen; i++) {
    const diff = (a.tieValues[i] || 0) - (b.tieValues[i] || 0);
    if (diff !== 0) return diff;
  }

  const suitLen = Math.max(a.tieSuits.length, b.tieSuits.length);
  for (let i = 0; i < suitLen; i++) {
    const diff = (a.tieSuits[i] || 0) - (b.tieSuits[i] || 0);
    if (diff !== 0) return diff;
  }

  return 0;
}

function handStrengthScore(ev) {
  if (ev.rank === 6) return 0.99;
  if (ev.rank === 5) return 0.92 + ev.tieValues[0] / 250;
  if (ev.rank === 4) return 0.78 + ev.tieValues[0] / 120;
  if (ev.rank === 3) return 0.68 + ev.tieValues[0] / 140;
  if (ev.rank === 2) return 0.44 + (ev.tieValues[0] / 14) * 0.22;
  if (ev.is235) return 0.22;
  return 0.08 + ((ev.tieValues[0] || 2) / 14) * 0.2;
}

/**
 * 炸金花智能 AI 决策
 */
export function decideZjhAI(state, aiPlayer, legal) {
  if (!legal || !legal.isMyTurn) return { action: "fold", speech: "" };

  const rng = Math.random();
  // 未看牌时有概率先闷一两轮，或者看牌后再决策
  if (!aiPlayer.hasLooked) {
    const lookProb = state.roundNo <= 1 ? 0.35 : state.roundNo === 2 ? 0.58 : 0.78;
    if (legal.canLook && rng < lookProb) {
      return { action: "look", speech: "让我瞧瞧牌。" };
    }
    if (legal.canCall && (state.roundNo <= 2 || rng < 0.72)) {
      return { action: "call", speech: state.roundNo <= 1 ? "先闷一手！" : "继续闷跟。" };
    }
    if (legal.canLook) {
      return { action: "look", speech: "看牌再说！" };
    }
  }

  const ev = evaluateZjhHand(aiPlayer.cards);
  const strength = handStrengthScore(ev);
  const maxStake = state.baseBet * 10;
  const pressure = Math.min(1, state.currentStake / Math.max(1, maxStake));

  // 强牌：加注或跟注，后期积极比牌收池
  if (strength >= 0.76) {
    if (legal.canRaise && legal.raiseOptions.length > 0 && pressure < 0.75 && rng < 0.6) {
      const pick = legal.raiseOptions[rng < 0.25 && legal.raiseOptions.length > 1 ? 1 : 0];
      return {
        action: "raise",
        stake: pick,
        speech: ev.rank === 6 ? "豹子来了，敢跟吗？" : "加注！",
      };
    }
    if (legal.canCompare && legal.compareTargets.length > 0 && state.roundNo >= 4 && rng < 0.45) {
      const target = legal.compareTargets[Math.floor(Math.random() * legal.compareTargets.length)];
      return { action: "compare", targetSeat: target.seatIndex, speech: "跟你比一把！" };
    }
    if (legal.canCall) {
      return { action: "call", speech: "跟注！" };
    }
  }

  // 中等牌力：对子或高牌面
  if (strength >= 0.44) {
    if (legal.canCompare && legal.compareTargets.length > 0 && (state.roundNo >= 3 || pressure >= 0.4) && rng < 0.35) {
      const target = legal.compareTargets[Math.floor(Math.random() * legal.compareTargets.length)];
      return { action: "compare", targetSeat: target.seatIndex, speech: "开牌见真章！" };
    }
    if (legal.canCall && (pressure < 0.65 || rng < 0.65)) {
      return { action: "call", speech: "跟一手。" };
    }
    if (legal.canCompare && legal.compareTargets.length > 0) {
      const target = legal.compareTargets[0];
      return { action: "compare", targetSeat: target.seatIndex, speech: "拼一把！" };
    }
    return { action: "fold", speech: "太贵了，弃牌。" };
  }

  // 弱牌：偶尔诈唬或低轮次试探，高压力直接弃牌
  if (ev.is235 && legal.canCompare && legal.compareTargets.length > 0 && state.roundNo >= 2 && rng < 0.45) {
    const target = legal.compareTargets[0];
    return { action: "compare", targetSeat: target.seatIndex, speech: "试试运气比一把！" };
  }
  if (pressure <= 0.25 && state.roundNo <= 2 && rng < 0.38 && legal.canCall) {
    return { action: "call", speech: "陪你走一轮。" };
  }
  if (legal.canCompare && legal.compareTargets.length > 0 && rng < 0.16 && aiPlayer.chips >= (legal.compareCost || 0)) {
    const target = legal.compareTargets[0];
    return { action: "compare", targetSeat: target.seatIndex, speech: "抓你诈唬！" };
  }
  return { action: "fold", speech: "牌小，先撤。" };
}

const OFFLINE_ZJH_OPPONENTS = [
  { playerId: "ai_1", nickname: "孤狼 · 阿杰", avatar: "🐺" },
  { playerId: "ai_2", nickname: "金钗 · 玲珑", avatar: "🪭" },
  { playerId: "ai_3", nickname: "酒保 · 老汤姆", avatar: "🥃" },
  { playerId: "ai_4", nickname: "老炮 · 铁锤", avatar: "🤠" },
  { playerId: "ai_5", nickname: "算盘 · 钱掌柜", avatar: "🧮" },
];

export class OfflineZhajinhuaEngine {
  constructor(options = {}) {
    this.baseBet = Math.max(1, Math.trunc(options.baseBet || 10));
    this.startingChips = Math.max(this.baseBet * 20, Math.trunc(options.startingChips || 1000));
    this.maxRounds = Math.max(3, Math.trunc(options.maxRounds || 15));
    const requested = Number(options.seatCount) || 5;
    this.seatCount = Math.max(4, Math.min(6, Math.trunc(requested)));
    this.deckFactory = options.deckFactory || (() => createZjhDeck());
    this.humanPlayerId = options.humanPlayerId || "you";
    this.humanNickname = options.humanNickname || "你";
    this.humanAvatar = options.humanAvatar || "🤠";
    this.reset();
  }

  setSeatCount(nextCount) {
    const n = Math.max(4, Math.min(6, Math.trunc(Number(nextCount) || 5)));
    this.seatCount = n;
    this.reset();
    return this.getView();
  }

  reset() {
    const players = [
      {
        playerId: this.humanPlayerId,
        seatIndex: 0,
        nickname: this.humanNickname,
        avatar: this.humanAvatar,
        isAI: false,
      },
      ...OFFLINE_ZJH_OPPONENTS.slice(0, this.seatCount - 1).map((o, idx) => ({
        ...o,
        seatIndex: idx + 1,
        isAI: true,
      })),
    ];

    this.state = {
      gameType: "zhajinhua",
      handNo: 0,
      phase: "idle",
      baseBet: this.baseBet,
      maxRounds: this.maxRounds,
      currentStake: this.baseBet,
      pot: 0,
      roundNo: 0,
      dealerSeat: -1,
      turnSeat: -1,
      roundStarterSeat: -1,
      actedThisRound: new Set(),
      lastCompare: null,
      revealAll: false,
      winnerSeat: -1,
      message: "点击「开始牌局」开启炸金花",
      lastEvent: null,
      players: players.map((p) => ({
        ...p,
        connected: true,
        chips: this.startingChips,
        sittingOut: false,
        status: "idle", // idle | active | folded | eliminated
        hasLooked: false,
        cards: [],
        handRank: 0,
        handName: "",
        is235: false,
        totalPutIn: 0,
        lastAction: "",
        actionText: "",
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
    return this.state.players.filter((p) => p.status === "active");
  }

  _nextActiveSeat(fromSeat) {
    const seats = this.state.players.map((p) => p.seatIndex);
    const idx = seats.indexOf(fromSeat);
    if (idx < 0) {
      const first = this._activePlayers()[0];
      return first ? first.seatIndex : -1;
    }
    for (let step = 1; step <= seats.length; step++) {
      const candSeat = seats[(idx + step) % seats.length];
      const p = this.getPlayerBySeat(candSeat);
      if (p && p.status === "active") return candSeat;
    }
    return -1;
  }

  _buildRaiseOptions(player) {
    if (!player || player.status !== "active") return [];
    const cur = this.state.currentStake;
    const cap = this.baseBet * 10;
    const rawSteps = [
      cur + this.baseBet,
      cur + this.baseBet * 2,
      cur * 2,
      cur + this.baseBet * 5,
    ];
    const seen = new Set();
    const out = [];
    for (const st of rawSteps) {
      const v = Math.min(cap, Math.trunc(st));
      if (v <= cur || seen.has(v)) continue;
      const cost = player.hasLooked ? v * 2 : v;
      if (player.chips >= cost) {
        seen.add(v);
        out.push(v);
      }
    }
    return out.sort((a, b) => a - b).slice(0, 4);
  }

  startHand() {
    for (const p of this.state.players) {
      if (p.chips < this.baseBet * 4) {
        p.chips += this.startingChips;
      }
    }

    const deck = this.deckFactory();
    this.state.handNo += 1;
    this.state.dealerSeat = this.state.players[(this.state.handNo - 1) % this.state.players.length].seatIndex;
    this.state.phase = "betting";
    this.state.currentStake = this.baseBet;
    this.state.pot = 0;
    this.state.roundNo = 1;
    this.state.lastCompare = null;
    this.state.revealAll = false;
    this.state.winnerSeat = -1;
    this.state.actedThisRound = new Set();

    for (const p of this.state.players) {
      p.cards = [deck.pop(), deck.pop(), deck.pop()];
      p.status = "active";
      p.hasLooked = false;
      p.handRank = 0;
      p.handName = "";
      p.is235 = false;
      p.totalPutIn = 0;
      p.lastAction = "";
      p.actionText = "闷牌";
      p.winner = false;
      p.wonAmount = 0;
      p.deltaChips = 0;
      p.bubble = "";

      const ante = Math.min(p.chips, this.baseBet);
      p.chips -= ante;
      p.totalPutIn += ante;
      this.state.pot += ante;
    }

    const firstSeat = this._nextActiveSeat(this.state.dealerSeat);
    this.state.turnSeat = firstSeat;
    this.state.roundStarterSeat = firstSeat;
    const starter = this.getPlayerBySeat(firstSeat);
    this.state.message = `第 ${this.state.handNo} 局 · 底注 $${this.baseBet} · ${starter ? starter.nickname : ""} 先行动`;
    this.state.lastEvent = {
      type: "hand_started",
      gameType: "zhajinhua",
      handNo: this.state.handNo,
      pot: this.state.pot,
    };
    return this.getView();
  }

  getLegalActions(playerId = this.humanPlayerId) {
    const empty = {
      isMyTurn: false,
      phase: this.state.phase,
      canLook: false,
      canCall: false,
      canRaise: false,
      canCompare: false,
      canFold: false,
      callCost: 0,
      compareCost: 0,
      raiseOptions: [],
      compareTargets: [],
    };
    const player = this.getPlayerById(playerId);
    if (!player || this.state.phase !== "betting" || player.status !== "active") {
      return empty;
    }

    const canLook = !player.hasLooked;
    const isMyTurn = player.seatIndex === this.state.turnSeat;
    if (!isMyTurn) {
      return { ...empty, canLook };
    }

    const callCost = player.hasLooked ? this.state.currentStake * 2 : this.state.currentStake;
    const compareCost = callCost;
    const raiseOptions = this._buildRaiseOptions(player);
    const opps = this._activePlayers().filter((p) => p.seatIndex !== player.seatIndex);
    const allowCompareByRound = this.state.roundNo >= 2 || player.chips < callCost;
    const compareTargets =
      allowCompareByRound && opps.length > 0
        ? opps.map((o) => ({ seatIndex: o.seatIndex, playerId: o.playerId, nickname: o.nickname, avatar: o.avatar }))
        : [];

    return {
      isMyTurn: true,
      phase: "betting",
      canLook,
      canCall: true,
      canRaise: raiseOptions.length > 0,
      canCompare: compareTargets.length > 0,
      canFold: true,
      callCost: Math.min(player.chips, callCost),
      compareCost: Math.min(player.chips, compareCost),
      raiseOptions,
      compareTargets,
    };
  }

  _payIntoPot(player, amount) {
    const paid = Math.max(0, Math.min(player.chips, Math.trunc(amount)));
    player.chips -= paid;
    player.totalPutIn += paid;
    this.state.pot += paid;
    return paid;
  }

  _advanceTurn(actedSeat) {
    const active = this._activePlayers();
    if (active.length <= 1) {
      this._finishHand(active[0] || this.state.players[0], "last_standing");
      return;
    }

    this.state.actedThisRound.add(actedSeat);
    const nextSeat = this._nextActiveSeat(actedSeat);
    if (nextSeat < 0) {
      this._finishShowdown();
      return;
    }

    // 所有当前存活玩家本轮均已行动完毕 -> 进入下一轮
    const allActed = active.every((p) => this.state.actedThisRound.has(p.seatIndex));
    if (allActed) {
      this.state.roundNo += 1;
      this.state.actedThisRound.clear();
      this.state.roundStarterSeat = nextSeat;
      if (this.state.roundNo > this.state.maxRounds) {
        this._finishShowdown();
        return;
      }
    }

    this.state.turnSeat = nextSeat;
  }

  _finishShowdown() {
    const active = this._activePlayers();
    if (active.length === 0) return;
    if (active.length === 1) {
      this._finishHand(active[0], "last_standing");
      return;
    }

    let bestPlayer = active[0];
    let bestEval = evaluateZjhHand(bestPlayer.cards);
    for (let i = 1; i < active.length; i++) {
      const p = active[i];
      const ev = evaluateZjhHand(p.cards);
      if (compareZjhHands(ev, bestEval) > 0) {
        bestPlayer = p;
        bestEval = ev;
      }
    }
    this._finishHand(bestPlayer, "max_rounds_showdown");
  }

  _finishHand(winner, reason) {
    const pot = this.state.pot;
    for (const p of this.state.players) {
      const ev = evaluateZjhHand(p.cards);
      p.cards = ev.orderedCards;
      p.handRank = ev.rank;
      p.handName = ev.name;
      p.is235 = ev.is235;
      p.winner = p.seatIndex === winner.seatIndex;
      p.wonAmount = p.winner ? pot : 0;
      if (p.winner) {
        p.chips += pot;
      }
      p.deltaChips = p.wonAmount - p.totalPutIn;
      if (p.winner) {
        p.actionText = `赢 +$${pot}`;
      } else if (p.status === "folded") {
        p.actionText = "弃牌";
      } else if (p.status === "eliminated") {
        p.actionText = "已淘汰";
      }
    }

    this.state.pot = 0;
    this.state.phase = "ended";
    this.state.turnSeat = -1;
    this.state.revealAll = true;
    this.state.winnerSeat = winner.seatIndex;

    const reasonText =
      reason === "max_rounds_showdown" ? `达到 ${this.state.maxRounds} 轮自动开牌，` : "";
    this.state.message = `${reasonText}${winner.nickname} 以「${winner.handName}」独得底池 $${pot}！`;

    this.state.lastEvent = {
      type: "hand_ended",
      gameType: "zhajinhua",
      reason,
      winnerSeat: winner.seatIndex,
      winnerPlayerId: winner.playerId,
      winnerHandName: winner.handName,
      winnerHandRank: winner.handRank,
      winnerIs235: winner.is235,
      pot,
      winners: [{ playerId: winner.playerId, seatIndex: winner.seatIndex, amount: pot }],
    };
  }

  applyAction(playerId, action, payload = null, speech = "") {
    const player = this.getPlayerById(playerId);
    if (!player) throw new Error("玩家不在牌桌中");
    if (this.state.phase !== "betting") throw new Error("当前不在下注阶段");
    if (player.status !== "active") throw new Error("你已离开本局");

    const act = String(action || "").toLowerCase();

    // 看牌不消耗行动回合，且只要未看牌随时可看
    if (act === "look") {
      if (player.hasLooked) throw new Error("你已经看过牌了");
      player.hasLooked = true;
      const ev = evaluateZjhHand(player.cards);
      player.handRank = ev.rank;
      player.handName = ev.name;
      player.is235 = ev.is235;
      player.lastAction = "看牌";
      player.actionText = "已看";
      if (speech) player.bubble = speech;
      this.state.lastEvent = {
        type: "zjh_look",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
      };
      this.state.message = `${player.nickname} 选择看牌`;
      return this.getView();
    }

    if (player.seatIndex !== this.state.turnSeat) {
      throw new Error("尚未轮到你行动");
    }

    if (act === "fold") {
      player.status = "folded";
      player.lastAction = "弃牌";
      player.actionText = "弃牌";
      if (speech) player.bubble = speech;
      this.state.lastEvent = {
        type: "zjh_fold",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
      };
      this.state.message = `${player.nickname} 弃牌`;
      this._advanceTurn(player.seatIndex);
      return this.getView();
    }

    if (act === "call") {
      const unitCost = player.hasLooked ? this.state.currentStake * 2 : this.state.currentStake;
      const paid = this._payIntoPot(player, unitCost);
      player.lastAction = player.hasLooked ? "明跟" : "闷跟";
      player.actionText = `${player.lastAction} $${paid}`;
      if (speech) player.bubble = speech;
      this.state.lastEvent = {
        type: "zjh_call",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        amount: paid,
        hasLooked: player.hasLooked,
      };
      this.state.message = `${player.nickname} ${player.actionText}`;
      this._advanceTurn(player.seatIndex);
      return this.getView();
    }

    if (act === "raise") {
      const rawStake =
        payload !== null && typeof payload === "object" ? payload.stake : payload;
      const stake = Math.trunc(Number(rawStake));
      if (!Number.isFinite(stake) || stake <= this.state.currentStake) {
        throw new Error(`加注单注必须高于当前 $${this.state.currentStake}`);
      }
      const cap = this.baseBet * 10;
      const clampedStake = Math.min(cap, stake);
      const unitCost = player.hasLooked ? clampedStake * 2 : clampedStake;
      if (player.chips < unitCost) {
        throw new Error("筹码不足以执行该加注额");
      }
      this.state.currentStake = clampedStake;
      const paid = this._payIntoPot(player, unitCost);
      player.lastAction = "加注";
      player.actionText = `加注 $${paid}`;
      if (speech) player.bubble = speech;
      this.state.lastEvent = {
        type: "zjh_raise",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        stake: clampedStake,
        amount: paid,
      };
      this.state.message = `${player.nickname} 加注至闷注 $${clampedStake}（投入 $${paid}）`;
      this._advanceTurn(player.seatIndex);
      return this.getView();
    }

    if (act === "compare") {
      const targetSeat = Number(
        payload !== null && typeof payload === "object" ? payload.targetSeat : payload
      );
      const target = this.getPlayerBySeat(targetSeat);
      if (!target || target.seatIndex === player.seatIndex || target.status !== "active") {
        throw new Error("请选择有效的在局比牌对手");
      }
      const callCost = player.hasLooked ? this.state.currentStake * 2 : this.state.currentStake;
      if (this.state.roundNo < 2 && player.chips >= callCost) {
        throw new Error("第 2 轮起方可主动比牌");
      }
      const paid = this._payIntoPot(player, callCost);
      const fromEval = evaluateZjhHand(player.cards);
      const toEval = evaluateZjhHand(target.cards);
      const cmp = compareZjhHands(fromEval, toEval);
      const fromWins = cmp > 0; // 平局发起方负
      const winner = fromWins ? player : target;
      const loser = fromWins ? target : player;
      loser.status = "eliminated";
      loser.actionText = "已淘汰";
      player.lastAction = "比牌";
      if (speech) player.bubble = speech;

      const special235 =
        (fromEval.is235 && toEval.rank === 6) || (toEval.is235 && fromEval.rank === 6);
      const hitLeopard = fromEval.rank === 6 || toEval.rank === 6;

      this.state.lastCompare = {
        fromSeat: player.seatIndex,
        toSeat: target.seatIndex,
        winnerSeat: winner.seatIndex,
        loserSeat: loser.seatIndex,
        fromNickname: player.nickname,
        toNickname: target.nickname,
        winnerNickname: winner.nickname,
        loserNickname: loser.nickname,
        special235,
        hitLeopard,
      };

      this.state.lastEvent = {
        type: "zjh_compare",
        fromSeat: player.seatIndex,
        toSeat: target.seatIndex,
        winnerSeat: winner.seatIndex,
        loserSeat: loser.seatIndex,
        amount: paid,
        special235,
        hitLeopard,
      };

      this.state.message = special235
        ? `⚡ 235 逆袭吃豹子！${winner.nickname} 淘汰 ${loser.nickname}`
        : `${player.nickname} 与 ${target.nickname} 比牌 · ${winner.nickname} 胜出！`;

      this._advanceTurn(player.seatIndex);
      return this.getView();
    }

    throw new Error(`不支持的动作: ${action}`);
  }

  isAITurn() {
    if (this.state.phase !== "betting") return false;
    const p = this.getPlayerBySeat(this.state.turnSeat);
    return Boolean(p && p.isAI && p.status === "active");
  }

  stepAI() {
    if (!this.isAITurn()) return null;
    const ai = this.getPlayerBySeat(this.state.turnSeat);
    const legal = this.getLegalActions(ai.playerId);
    const decision = decideZjhAI(this.state, ai, legal);
    const payload =
      decision.action === "raise"
        ? { stake: decision.stake }
        : decision.action === "compare"
          ? { targetSeat: decision.targetSeat }
          : null;
    return this.applyAction(ai.playerId, decision.action, payload, decision.speech);
  }

  getView(viewerPlayerId = this.humanPlayerId) {
    const viewer = this.getPlayerById(viewerPlayerId);
    const legalActions = this.getLegalActions(viewerPlayerId);

    return {
      gameType: "zhajinhua",
      handNo: this.state.handNo,
      phase: this.state.phase,
      baseBet: this.state.baseBet,
      currentStake: this.state.currentStake,
      pot: this.state.pot,
      roundNo: this.state.roundNo,
      maxRounds: this.state.maxRounds,
      turnSeat: this.state.turnSeat,
      dealerSeat: this.state.dealerSeat,
      winnerSeat: this.state.winnerSeat,
      lastCompare: this.state.lastCompare ? { ...this.state.lastCompare } : null,
      revealAll: this.state.revealAll,
      turnDeadlineTs: null,
      turnTimeoutSec: 0,
      message: this.state.message,
      lastEvent: this.state.lastEvent,
      myPlayerId: viewer ? viewer.playerId : null,
      mySeatIndex: viewer ? viewer.seatIndex : -1,
      hostId: this.humanPlayerId,
      legalActions,
      seats: this.state.players.map((p) => {
        const isMe = p.playerId === viewerPlayerId;
        const canSeeCards = this.state.revealAll || (isMe && p.hasLooked);
        return {
          seatIndex: p.seatIndex,
          playerId: p.playerId,
          nickname: p.nickname,
          avatar: p.avatar,
          isAI: p.isAI,
          isHost: p.playerId === this.humanPlayerId,
          connected: p.connected,
          chips: p.chips,
          sittingOut: p.sittingOut,
          status: p.status,
          hasLooked: p.hasLooked,
          handRank: canSeeCards ? p.handRank : 0,
          handName: canSeeCards ? p.handName : "",
          is235: canSeeCards ? p.is235 : false,
          totalPutIn: p.totalPutIn,
          lastAction: p.lastAction,
          actionText: p.actionText,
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

export default OfflineZhajinhuaEngine;
