/**
 * 拖拉机（炸金花变体 · 梦幻赖子 / 标准3张）纯前端 ESM 核心引擎（v2.3）
 *
 * 严格遵循跨端 JSON 契约（与 Node.js / Android Kotlin 100% 对齐）：
 * - classic 模式（3张实牌）：顺子 > 同花；rank 5豹子/4同花顺/3顺子/2同花/1对子/0单张；
 *   A23 为最小顺子 [3,2,1]；任意 {2,3,5}（含同花与杂花）均 is235=true 且反杀豹子。
 * - dream 模式（2张实牌 + 1张虚构赖子 + 庄家逐一开牌）：
 *   严格 235 规则：仅实牌 {2,5}（同花或杂花）标记 is235=true；2+3 与 3+5 均 is235=false（按顺子/同花顺算）。
 *   枚举剩余 50 张候选牌（不启用 235 覆盖）选取最强赖子 wildCard，并将两张实牌花色权重追加至 tieSuits 决胜。
 *   阶段：idle -> betting（闲家并发下注 1/2/3/5 倍）-> opening（庄家开存活闲家）-> ended。
 *   严守零和筹码守恒。
 */

const TUOLAJI_SUITS = [
  { symbol: "♠", color: "black", power: 4 },
  { symbol: "♥", color: "red", power: 3 },
  { symbol: "♣", color: "black", power: 2 },
  { symbol: "♦", color: "red", power: 1 },
];

export const TUOLAJI_SUIT_POWER = {
  "♠": 4,
  "♥": 3,
  "♣": 2,
  "♦": 1,
};

const TUOLAJI_RANKS = [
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

export const TUOLAJI_RANK_NAMES = {
  5: "豹子",
  4: "同花顺",
  3: "顺子",
  2: "同花",
  1: "对子",
  0: "单张",
};

const VALID_DREAM_BET_MULTS = new Set([1, 2, 3, 5]);
const ALL_52_CARDS = [];
for (const s of TUOLAJI_SUITS) {
  for (const r of TUOLAJI_RANKS) {
    ALL_52_CARDS.push({
      id: `${s.symbol}${r.label}`,
      suit: s.symbol,
      color: s.color,
      label: r.label,
      value: r.value,
    });
  }
}

export const DREAM_NATIVE_WILDS = [
  { id: "BIG_JOKER", suit: "JOKER", color: "red", label: "大王", value: 17, isNativeWild: true },
  { id: "SMALL_JOKER", suit: "JOKER", color: "black", label: "小王", value: 16, isNativeWild: true },
  { id: "WHITE_CARD", suit: "WILD", color: "white", label: "白牌", value: 15, isNativeWild: true },
];

export function isNativeWildCard(card) {
  if (!card) return false;
  return Boolean(
    card.isNativeWild ||
      card.id === "BIG_JOKER" ||
      card.id === "SMALL_JOKER" ||
      card.id === "WHITE_CARD" ||
      card.suit === "JOKER" ||
      card.suit === "WILD"
  );
}

function randomInt(maxExclusive) {
  if (maxExclusive <= 1) return 0;
  if (
    typeof globalThis !== "undefined" &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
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

export function createTuolajiDeck(randInt = randomInt) {
  const deck = ALL_52_CARDS.map((c) => ({ ...c }));
  return shuffleCards(deck, randInt);
}

export function createDreamTuolajiDeck(randInt = randomInt) {
  const deck = [
    ...ALL_52_CARDS.map((c) => ({ ...c })),
    ...DREAM_NATIVE_WILDS.map((c) => ({ ...c })),
  ];
  return shuffleCards(deck, randInt);
}

function suitPowerOf(card) {
  return TUOLAJI_SUIT_POWER[card && card.suit] || 0;
}

function compareCardDesc(a, b) {
  if (b.value !== a.value) return b.value - a.value;
  return suitPowerOf(b) - suitPowerOf(a);
}

function isStraight3(sortedAscValues) {
  const [a, b, c] = sortedAscValues;
  if (a === 2 && b === 3 && c === 14) {
    return { straight: true, tieValues: [3, 2, 1], isA23: true };
  }
  if (b === a + 1 && c === b + 1) {
    return { straight: true, tieValues: [c, b, a], isA23: false };
  }
  return { straight: false, tieValues: [], isA23: false };
}

function compareNormalEvaluations(a, b) {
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

/**
 * 标准 3 张牌型评估器（classic 模式）
 * 顺序：豹子(5) > 同花顺(4) > 顺子(3) > 同花(2) > 对子(1) > 单张(0)
 * 规则：顺子 > 同花；A23 为最小顺子 [3,2,1]；任意 {2,3,5}（同花或杂花）均 is235=true 且吃豹子。
 */
export function evaluateTuolajiHand(cards3) {
  if (!Array.isArray(cards3) || cards3.length !== 3) {
    throw new Error("标准 3 张评估必须提供恰好 3 张牌");
  }
  const sortedDesc = cards3.map((c) => ({ ...c })).sort(compareCardDesc);
  const valsAsc = sortedDesc.map((c) => c.value).sort((a, b) => a - b);
  const isFlush =
    sortedDesc[0].suit === sortedDesc[1].suit &&
    sortedDesc[1].suit === sortedDesc[2].suit;
  const st = isStraight3(valsAsc);
  const isTriple = valsAsc[0] === valsAsc[1] && valsAsc[1] === valsAsc[2];
  const isPair =
    !isTriple && (valsAsc[0] === valsAsc[1] || valsAsc[1] === valsAsc[2]);
  const is235 = valsAsc[0] === 2 && valsAsc[1] === 3 && valsAsc[2] === 5;

  if (isTriple) {
    return {
      rank: 5,
      name: "豹子",
      is235: false,
      tieValues: [valsAsc[0]],
      tieSuits: sortedDesc.map(suitPowerOf),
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
      rank: 4,
      name: "同花顺",
      is235: false,
      tieValues: st.tieValues,
      tieSuits: ordered.map(suitPowerOf),
      orderedCards: ordered,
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
      tieValues: st.tieValues,
      tieSuits: ordered.map(suitPowerOf),
      orderedCards: ordered,
    };
  }

  if (isFlush) {
    return {
      rank: 2,
      name: is235 ? "同花(235)" : "同花",
      is235,
      tieValues: sortedDesc.map((c) => c.value),
      tieSuits: sortedDesc.map(suitPowerOf),
      orderedCards: sortedDesc,
    };
  }

  if (isPair) {
    const pairRank = valsAsc[0] === valsAsc[1] ? valsAsc[0] : valsAsc[2];
    const kickerRank = valsAsc[0] === valsAsc[1] ? valsAsc[2] : valsAsc[0];
    const pairCards = sortedDesc
      .filter((c) => c.value === pairRank)
      .sort((a, b) => suitPowerOf(b) - suitPowerOf(a));
    const kickerCard = sortedDesc.find((c) => c.value === kickerRank);
    const ordered = [...pairCards, kickerCard];
    return {
      rank: 1,
      name: "对子",
      is235: false,
      tieValues: [pairRank, kickerRank],
      tieSuits: [
        suitPowerOf(pairCards[0]),
        suitPowerOf(pairCards[1]),
        suitPowerOf(kickerCard),
      ],
      orderedCards: ordered,
    };
  }

  return {
    rank: 0,
    name: is235 ? "单张(235)" : "单张",
    is235,
    tieValues: sortedDesc.map((c) => c.value),
    tieSuits: sortedDesc.map(suitPowerOf),
    orderedCards: sortedDesc,
  };
}

/**
 * 梦幻赖子 2 张实牌评估器（dream 模式）
 * - 严格 235 规则：仅实牌 {2,5}（同花或杂花）标记 is235=true；2+3 与 3+5 均为 false。
 * - 枚举其余 50 张牌（不启用 235 覆盖）选出最优虚构赖子 wildCard。
 * - 将两张实牌花色权重追加到 tieSuits 末尾用于平手决胜。
 */
export function evaluateDreamHand(cards2) {
  if (!Array.isArray(cards2) || cards2.length !== 2) {
    throw new Error("梦幻赖子评估必须提供恰好 2 张实牌");
  }
  const realDesc = cards2.map((c) => ({ ...c })).sort(compareCardDesc);
  const realSuits = realDesc.map(suitPowerOf);
  const realWilds = realDesc.filter(isNativeWildCard);
  const normals = realDesc.filter((c) => !isNativeWildCard(c));

  // 情况 2：两张真牌均为原生赖子（大小王/白牌）+ 1 虚构赖子 -> 最大豹子 AAA
  if (realWilds.length === 2) {
    const subA1 = { suit: "♠", color: "black", label: "A", value: 14, isWild: true };
    const subA2 = { suit: "♥", color: "red", label: "A", value: 14, isWild: true };
    const subA3 = { suit: "♣", color: "black", label: "A", value: 14, isWild: true };
    const bestEval = evaluateTuolajiHand([subA1, subA2, subA3]);
    return {
      rank: bestEval.rank,
      name: "豹子",
      is235: false,
      tieValues: [...bestEval.tieValues],
      tieSuits: [...bestEval.tieSuits, ...realSuits],
      orderedCards: bestEval.orderedCards.map((c) => ({ ...c })),
      realCards: realDesc,
      wildCard: { ...subA1 },
    };
  }

  // 情况 1：1 张原生赖子 + 1 张普通牌 + 1 虚构赖子 -> 直接凑成该普通牌点数的豹子
  if (realWilds.length === 1) {
    const normal = normals[0];
    const unusedSuits = TUOLAJI_SUITS.filter((s) => s.symbol !== normal.suit);
    const sub1 = {
      suit: unusedSuits[0].symbol,
      color: unusedSuits[0].color,
      label: normal.label,
      value: normal.value,
      isWild: true,
    };
    const sub2 = {
      suit: unusedSuits[1].symbol,
      color: unusedSuits[1].color,
      label: normal.label,
      value: normal.value,
      isWild: true,
    };
    const bestEval = evaluateTuolajiHand([normal, sub1, sub2]);
    return {
      rank: bestEval.rank,
      name: "豹子",
      is235: false,
      tieValues: [...bestEval.tieValues],
      tieSuits: [...bestEval.tieSuits, ...realSuits],
      orderedCards: bestEval.orderedCards.map((c) => ({ ...c })),
      realCards: realDesc,
      wildCard: { ...sub1 },
    };
  }

  // 情况 0：0 张原生赖子（原逻辑不变，严格仅 {2, 5} 触发 is235）
  const valsAsc = [realDesc[0].value, realDesc[1].value].sort((a, b) => a - b);
  const is235 = valsAsc[0] === 2 && valsAsc[1] === 5;

  const usedKeys = new Set(realDesc.map((c) => `${c.suit}_${c.value}`));
  let bestEval = null;
  let bestCand = null;

  for (const cand of ALL_52_CARDS) {
    const key = `${cand.suit}_${cand.value}`;
    if (usedKeys.has(key)) continue;
    const wildCand = {
      suit: cand.suit,
      color: cand.color,
      label: cand.label,
      value: cand.value,
      isWild: true,
    };
    const ev = evaluateTuolajiHand([realDesc[0], realDesc[1], wildCand]);
    if (!bestEval || compareNormalEvaluations(ev, bestEval) > 0) {
      bestEval = ev;
      bestCand = wildCand;
    }
  }

  const baseName = TUOLAJI_RANK_NAMES[bestEval.rank] || bestEval.name;

  return {
    rank: bestEval.rank,
    name: is235 ? `${baseName}(25)` : baseName,
    is235,
    tieValues: [...bestEval.tieValues],
    tieSuits: [...bestEval.tieSuits, ...realSuits],
    orderedCards: bestEval.orderedCards.map((c) => ({ ...c })),
    realCards: realDesc,
    wildCard: {
      suit: bestCand.suit,
      color: bestCand.color,
      label: bestCand.label,
      value: bestCand.value,
      isWild: true,
    },
  };
}

function normalizeEval(input, mode = "classic") {
  if (Array.isArray(input)) {
    if (input.length === 2 || mode === "dream") {
      return evaluateDreamHand(input.slice(0, 2));
    }
    return evaluateTuolajiHand(input);
  }
  if (input && typeof input.rank === "number") return input;
  throw new Error("无效的拖拉机手牌参数");
}

/**
 * 比较两手拖拉机牌力：>0 表示 a 胜，<0 表示 b 胜，0 表示完全相同
 */
export function compareTuolajiHands(aInput, bInput, mode = "classic") {
  const a = normalizeEval(aInput, mode);
  const b = normalizeEval(bInput, mode);

  if (a.is235 && b.rank === 5) return 1;
  if (b.is235 && a.rank === 5) return -1;

  return compareNormalEvaluations(a, b);
}

function handStrengthScore(ev) {
  if (!ev) return 0.1;
  if (ev.rank === 5) return 0.99;
  if (ev.rank === 4) return 0.9 + ((ev.tieValues[0] || 3) / 14) * 0.08;
  if (ev.rank === 3) return 0.72 + ((ev.tieValues[0] || 3) / 14) * 0.12;
  if (ev.rank === 2) return 0.56 + ((ev.tieValues[0] || 5) / 14) * 0.12;
  if (ev.rank === 1) return 0.34 + ((ev.tieValues[0] || 2) / 14) * 0.18;
  if (ev.is235) return 0.28;
  return 0.08 + ((ev.tieValues[0] || 2) / 14) * 0.18;
}

/**
 * 拖拉机 AI 决策（同时支持 dream 与 classic 两种模式）
 */
export function decideTuolajiAI(state, aiPlayer, legal) {
  if (!legal || !legal.isMyTurn) return { action: "fold", speech: "" };

  const rng = Math.random();
  if (state.tuolajiMode === "dream") {
    if (state.phase === "betting" && legal.canBet) {
      const ev = evaluateDreamHand(aiPlayer.cards);
      const strength = handStrengthScore(ev);
      let mult = 1;
      let speech = "先下一倍探探路。";
      if (strength >= 0.88) {
        mult = rng < 0.65 ? 5 : 3;
        speech = ev.rank === 5 ? "豹子在手，五倍拉满！" : "好牌，重注！";
      } else if (strength >= 0.68) {
        mult = rng < 0.45 ? 3 : 2;
        speech = "牌面不错，加倍！";
      } else if (ev.is235) {
        mult = rng < 0.5 ? 3 : 2;
        speech = "25 专杀豹子，压一手！";
      } else if (strength >= 0.45) {
        mult = rng < 0.4 ? 2 : 1;
        speech = mult === 2 ? "两倍跟进。" : "稳一手一倍。";
      } else {
        mult = rng < 0.18 ? 2 : 1;
        speech = "一倍看庄家开牌。";
      }
      return { action: "bet", mult, speech };
    }

    if (state.phase === "opening" && legal.canOpen) {
      const targets = Array.isArray(legal.openTargets) ? legal.openTargets : [];
      if (targets.length === 0) return { action: "fold", speech: "" };
      const ev = evaluateDreamHand(aiPlayer.cards);
      if (ev.rank === 5 && targets.length >= 2 && rng < 0.45) {
        return { action: "open_all", speech: "豹子在手，通开全场！" };
      }
      const strength = handStrengthScore(ev);
      const sorted = [...targets].sort((a, b) =>
        strength >= 0.6 ? b.betMult - a.betMult : a.betMult - b.betMult
      );
      const pick = rng < 0.72 ? sorted[0] : targets[Math.floor(rng * targets.length)];
      return {
        action: "open",
        targetSeat: pick.seatIndex,
        speech: ev.rank === 5 ? "庄家豹子，直接开你！" : `开 ${pick.nickname}！`,
      };
    }
    return { action: "fold", speech: "" };
  }

  // classic 模式（与炸金花节奏一致）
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

  const ev = evaluateTuolajiHand(aiPlayer.cards);
  const strength = handStrengthScore(ev);
  const maxStake = state.baseBet * 10;
  const pressure = Math.min(1, state.currentStake / Math.max(1, maxStake));

  if (strength >= 0.7) {
    if (
      legal.canRaise &&
      legal.raiseOptions.length > 0 &&
      pressure < 0.75 &&
      rng < 0.58
    ) {
      const pick =
        legal.raiseOptions[rng < 0.25 && legal.raiseOptions.length > 1 ? 1 : 0];
      return {
        action: "raise",
        stake: pick,
        speech: ev.rank === 5 ? "豹子来了，敢跟吗？" : "加注！",
      };
    }
    if (
      legal.canCompare &&
      legal.compareTargets.length > 0 &&
      state.roundNo >= 4 &&
      rng < 0.45
    ) {
      const target =
        legal.compareTargets[Math.floor(Math.random() * legal.compareTargets.length)];
      return { action: "compare", targetSeat: target.seatIndex, speech: "跟你比一把！" };
    }
    if (legal.canCall) {
      return { action: "call", speech: "跟注！" };
    }
  }

  if (strength >= 0.36) {
    if (
      legal.canCompare &&
      legal.compareTargets.length > 0 &&
      (state.roundNo >= 3 || pressure >= 0.4) &&
      rng < 0.35
    ) {
      const target =
        legal.compareTargets[Math.floor(Math.random() * legal.compareTargets.length)];
      return { action: "compare", targetSeat: target.seatIndex, speech: "开牌见真章！" };
    }
    if (legal.canCall && (pressure < 0.65 || rng < 0.65)) {
      return { action: "call", speech: "跟一手。" };
    }
    if (legal.canCompare && legal.compareTargets.length > 0) {
      return {
        action: "compare",
        targetSeat: legal.compareTargets[0].seatIndex,
        speech: "拼一把！",
      };
    }
    return { action: "fold", speech: "太贵了，弃牌。" };
  }

  if (
    ev.is235 &&
    legal.canCompare &&
    legal.compareTargets.length > 0 &&
    state.roundNo >= 2 &&
    rng < 0.48
  ) {
    return {
      action: "compare",
      targetSeat: legal.compareTargets[0].seatIndex,
      speech: "235 抓豹子试试！",
    };
  }
  if (pressure <= 0.25 && state.roundNo <= 2 && rng < 0.38 && legal.canCall) {
    return { action: "call", speech: "陪你走一轮。" };
  }
  if (
    legal.canCompare &&
    legal.compareTargets.length > 0 &&
    rng < 0.16 &&
    aiPlayer.chips >= (legal.compareCost || 0)
  ) {
    return {
      action: "compare",
      targetSeat: legal.compareTargets[0].seatIndex,
      speech: "抓你诈唬！",
    };
  }
  return { action: "fold", speech: "牌小，先撤。" };
}

const OFFLINE_TUOLAJI_OPPONENTS = [
  { playerId: "ai_1", nickname: "幻影 · 小雪", avatar: "🦊" },
  { playerId: "ai_2", nickname: "镖客 · 阿烈", avatar: "🤠" },
  { playerId: "ai_3", nickname: "掌柜 · 老周", avatar: "🧮" },
  { playerId: "ai_4", nickname: "铁娘 · 红缨", avatar: "🪭" },
  { playerId: "ai_5", nickname: "酒仙 · 老陈", avatar: "🥃" },
];

export class OfflineTuolajiEngine {
  constructor(options = {}) {
    this.baseBet = Math.max(1, Math.trunc(options.baseBet || 10));
    this.startingChips = Math.max(
      this.baseBet * 20,
      Math.trunc(options.startingChips || 1000)
    );
    this.maxRounds = Math.max(3, Math.trunc(options.maxRounds || 15));
    const reqMode = String(options.tuolajiMode || options.mode || "dream").toLowerCase();
    this.tuolajiMode = reqMode === "classic" ? "classic" : "dream";
    const reqCount = Number(options.seatCount) || 5;
    this.seatCount = Math.max(4, Math.min(6, Math.trunc(reqCount)));
    this._customDeckFactory = options.deckFactory || null;
    this.deckFactory =
      this._customDeckFactory ||
      (() => (this.tuolajiMode === "dream" ? createDreamTuolajiDeck() : createTuolajiDeck()));
    this.humanPlayerId = options.humanPlayerId || "you";
    this.humanNickname = options.humanNickname || "你";
    this.humanAvatar = options.humanAvatar || "🤠";
    this.reset();
  }

  setMode(nextMode) {
    const mode = String(nextMode || "").toLowerCase() === "classic" ? "classic" : "dream";
    this.tuolajiMode = mode;
    this.reset();
    return this.getView();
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
      ...OFFLINE_TUOLAJI_OPPONENTS.slice(0, this.seatCount - 1).map((o, idx) => ({
        ...o,
        seatIndex: idx + 1,
        isAI: true,
      })),
    ];

    this.state = {
      gameType: "tuolaji",
      tuolajiMode: this.tuolajiMode,
      handNo: 0,
      phase: "idle",
      baseBet: this.baseBet,
      maxRounds: this.maxRounds,
      currentStake: this.baseBet,
      pot: 0,
      roundNo: 0,
      dealerSeat: -1,
      bankerSeat: -1,
      nextBankerSeat: 0,
      turnSeat: -1,
      roundStarterSeat: -1,
      actedThisRound: new Set(),
      deck: [],
      endReason: "",
      lastDuel: null,
      lastCompare: null,
      revealAll: false,
      winnerSeat: -1,
      message:
        this.tuolajiMode === "dream"
          ? `拖拉机 · 梦幻赖子（${this.seatCount}人桌）· 点击「开始牌局」发牌`
          : `拖拉机 · 标准3张（${this.seatCount}人桌）· 点击「开始牌局」发牌`,
      lastEvent: null,
      players: players.map((p) => ({
        ...p,
        connected: true,
        chips: this.startingChips,
        sittingOut: false,
        status: "idle", // idle | active | folded | eliminated
        isBanker: false,
        betMult: 0,
        defeated: false,
        revealed: false,
        hasLooked: false,
        cards: [],
        wildCard: null,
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

  _nextSeat(fromSeat) {
    const seats = this.state.players.map((p) => p.seatIndex);
    const idx = seats.indexOf(fromSeat);
    if (idx < 0) return seats.length > 0 ? seats[0] : -1;
    return seats[(idx + 1) % seats.length];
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

  _refreshDreamEval(player) {
    if (!player || !Array.isArray(player.cards) || player.cards.length !== 2) {
      player.wildCard = null;
      player.handRank = 0;
      player.handName = "";
      player.is235 = false;
      return null;
    }
    const ev = evaluateDreamHand(player.cards);
    player.wildCard = ev.wildCard ? { ...ev.wildCard } : null;
    player.handRank = ev.rank;
    player.handName = ev.name;
    player.is235 = ev.is235;
    return ev;
  }

  _aliveDreamTargets() {
    return this.state.players.filter(
      (p) => p.seatIndex !== this.state.bankerSeat && !p.defeated
    );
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
    // 仅在开局前自动补码，确保单局内严格零和筹码守恒
    for (const p of this.state.players) {
      if (p.chips < this.baseBet * 5) {
        p.chips += this.startingChips;
      }
    }

    const deck = this._customDeckFactory
      ? this._customDeckFactory()
      : this.tuolajiMode === "dream"
        ? createDreamTuolajiDeck()
        : createTuolajiDeck();
    this.state.handNo += 1;
    this.state.deck = deck;
    this.state.endReason = "";
    this.state.lastDuel = null;
    this.state.lastCompare = null;
    this.state.revealAll = false;
    this.state.winnerSeat = -1;
    this.state.actedThisRound = new Set();
    this.state.pot = 0;

    if (this.tuolajiMode === "dream") {
      const bankerSeat =
        this.getPlayerBySeat(this.state.nextBankerSeat)
          ? this.state.nextBankerSeat
          : this.state.players[0].seatIndex;
      this.state.bankerSeat = bankerSeat;
      this.state.dealerSeat = bankerSeat;
      this.state.phase = "betting";
      this.state.turnSeat = -1;
      this.state.roundNo = 1;
      this.state.currentStake = this.baseBet;

      for (const p of this.state.players) {
        p.cards = [deck.pop(), deck.pop()];
        p.status = "active";
        p.isBanker = p.seatIndex === bankerSeat;
        p.betMult = 0;
        p.defeated = false;
        p.revealed = false;
        p.hasLooked = true;
        p.totalPutIn = 0;
        p.lastAction = "";
        p.actionText = p.isBanker ? "坐庄" : "待下注";
        p.winner = false;
        p.wonAmount = 0;
        p.deltaChips = 0;
        p.bubble = "";
        this._refreshDreamEval(p);
      }

      const banker = this.getPlayerBySeat(bankerSeat);
      this.state.message = `第 ${this.state.handNo} 局 · 梦幻赖子 · ${banker ? banker.nickname : ""} 坐庄，请闲家下注`;
      this.state.lastEvent = {
        type: "hand_started",
        gameType: "tuolaji",
        tuolajiMode: "dream",
        handNo: this.state.handNo,
        bankerSeat,
        deckCount: this.state.deck.length,
      };
      return this.getView();
    }

    // classic 模式
    const dealerSeat =
      this.state.players[(this.state.handNo - 1) % this.state.players.length].seatIndex;
    this.state.dealerSeat = dealerSeat;
    this.state.bankerSeat = -1;
    this.state.phase = "betting";
    this.state.currentStake = this.baseBet;
    this.state.roundNo = 1;

    for (const p of this.state.players) {
      p.cards = [deck.pop(), deck.pop(), deck.pop()];
      p.wildCard = null;
      p.status = "active";
      p.isBanker = false;
      p.betMult = 0;
      p.defeated = false;
      p.revealed = false;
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

    const firstSeat = this._nextActiveSeat(dealerSeat);
    this.state.turnSeat = firstSeat;
    this.state.roundStarterSeat = firstSeat;
    const starter = this.getPlayerBySeat(firstSeat);
    this.state.message = `第 ${this.state.handNo} 局 · 标准3张 · 底注 $${this.baseBet} · ${starter ? starter.nickname : ""} 先行动`;
    this.state.lastEvent = {
      type: "hand_started",
      gameType: "tuolaji",
      tuolajiMode: "classic",
      handNo: this.state.handNo,
      pot: this.state.pot,
    };
    return this.getView();
  }

  getLegalActions(playerId = this.humanPlayerId) {
    const empty = {
      isMyTurn: false,
      phase: this.state.phase,
      isBanker: false,
      canBet: false,
      betOptions: [1, 2, 3, 5],
      canOpen: false,
      canOpenAll: false,
      openTargets: [],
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
    if (!player) return empty;

    if (this.tuolajiMode === "dream") {
      const isBanker = player.seatIndex === this.state.bankerSeat;
      if (this.state.phase === "betting") {
        const canBet = !isBanker && player.betMult <= 0;
        return {
          ...empty,
          isMyTurn: canBet,
          isBanker,
          canBet,
          betOptions: [1, 2, 3, 5],
        };
      }
      if (this.state.phase === "opening") {
        const targets = isBanker
          ? this._aliveDreamTargets().map((t) => ({
              seatIndex: t.seatIndex,
              playerId: t.playerId,
              nickname: t.nickname,
              avatar: t.avatar,
              betMult: t.betMult,
            }))
          : [];
        const canOpen = isBanker && targets.length > 0;
        const canOpenAll = isBanker && targets.length >= 2;
        return {
          ...empty,
          isMyTurn: canOpen,
          isBanker,
          canOpen,
          canOpenAll,
          openTargets: targets,
        };
      }
      return { ...empty, isBanker };
    }

    // classic 模式
    if (this.state.phase !== "betting" || player.status !== "active") {
      return empty;
    }
    const canLook = !player.hasLooked;
    const isMyTurn = player.seatIndex === this.state.turnSeat;
    if (!isMyTurn) {
      return { ...empty, canLook };
    }

    const callCost = player.hasLooked
      ? this.state.currentStake * 2
      : this.state.currentStake;
    const compareCost = callCost;
    const raiseOptions = this._buildRaiseOptions(player);
    const opps = this._activePlayers().filter(
      (p) => p.seatIndex !== player.seatIndex
    );
    const allowCompareByRound = this.state.roundNo >= 2 || player.chips < callCost;
    const compareTargets =
      allowCompareByRound && opps.length > 0
        ? opps.map((o) => ({
            seatIndex: o.seatIndex,
            playerId: o.playerId,
            nickname: o.nickname,
            avatar: o.avatar,
          }))
        : [];

    return {
      ...empty,
      isMyTurn: true,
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
      this._finishClassicHand(active[0] || this.state.players[0], "last_standing");
      return;
    }

    this.state.actedThisRound.add(actedSeat);
    const nextSeat = this._nextActiveSeat(actedSeat);
    if (nextSeat < 0) {
      this._finishClassicShowdown();
      return;
    }

    const allActed = active.every((p) => this.state.actedThisRound.has(p.seatIndex));
    if (allActed) {
      this.state.roundNo += 1;
      this.state.actedThisRound.clear();
      this.state.roundStarterSeat = nextSeat;
      if (this.state.roundNo > this.state.maxRounds) {
        this._finishClassicShowdown();
        return;
      }
    }

    this.state.turnSeat = nextSeat;
  }

  _finishClassicShowdown() {
    const active = this._activePlayers();
    if (active.length === 0) return;
    if (active.length === 1) {
      this._finishClassicHand(active[0], "last_standing");
      return;
    }

    let bestPlayer = active[0];
    let bestEval = evaluateTuolajiHand(bestPlayer.cards);
    for (let i = 1; i < active.length; i++) {
      const p = active[i];
      const ev = evaluateTuolajiHand(p.cards);
      if (compareTuolajiHands(ev, bestEval, "classic") > 0) {
        bestPlayer = p;
        bestEval = ev;
      }
    }
    this._finishClassicHand(bestPlayer, "max_rounds_showdown");
  }

  _finishClassicHand(winner, reason) {
    const pot = this.state.pot;
    for (const p of this.state.players) {
      const ev = evaluateTuolajiHand(p.cards);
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
    this.state.endReason = reason;

    const reasonText =
      reason === "max_rounds_showdown" ? `达到 ${this.state.maxRounds} 轮自动开牌，` : "";
    this.state.message = `${reasonText}${winner.nickname} 以「${winner.handName}」独得底池 $${pot}！`;

    this.state.lastEvent = {
      type: "hand_ended",
      gameType: "tuolaji",
      tuolajiMode: "classic",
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

  _finishDreamHand(endReason, nextBankerSeat) {
    this.state.phase = "ended";
    this.state.turnSeat = -1;
    this.state.revealAll = true;
    this.state.endReason = endReason;
    this.state.nextBankerSeat = nextBankerSeat;

    let topPlayer = this.state.players[0];
    for (const p of this.state.players) {
      this._refreshDreamEval(p);
      p.winner = p.deltaChips > 0;
      p.wonAmount = p.deltaChips > 0 ? p.deltaChips : 0;
      if (p.deltaChips > topPlayer.deltaChips) topPlayer = p;
    }
    this.state.winnerSeat = topPlayer ? topPlayer.seatIndex : -1;

    const nextB = this.getPlayerBySeat(nextBankerSeat);
    const reasonMap = {
      all_cleared: "庄家清场通杀！",
      banker_busted: "庄家破产下庄！",
      deck_exhausted: "牌堆余牌不足，本局结束！",
    };
    const rText = reasonMap[endReason] || "本局结束";
    this.state.message = `${rText} 下一局由 ${nextB ? nextB.nickname : "下位玩家"} 坐庄`;
  }

  applyAction(playerId, action, payload = null, speech = "") {
    const player = this.getPlayerById(playerId);
    if (!player) throw new Error("玩家不在牌桌中");
    const act = String(action || "").toLowerCase();

    if (this.tuolajiMode === "dream") {
      if (act === "bet") {
        if (this.state.phase !== "betting") throw new Error("当前不在下注阶段");
        if (player.seatIndex === this.state.bankerSeat) throw new Error("庄家无需下注");
        if (player.betMult > 0) throw new Error("本局已完成下注");
        const rawMult =
          payload !== null && typeof payload === "object" ? payload.mult : payload;
        const mult = Math.trunc(Number(rawMult));
        if (!VALID_DREAM_BET_MULTS.has(mult)) {
          throw new Error("下注倍数仅支持 1 / 2 / 3 / 5");
        }
        player.betMult = mult;
        player.lastAction = `下注 ${mult}倍`;
        player.actionText = `×${mult}`;
        if (speech) player.bubble = speech;

        this.state.lastEvent = {
          type: "tlj_bet",
          playerId: player.playerId,
          seatIndex: player.seatIndex,
          mult,
        };

        const nonBankers = this.state.players.filter(
          (p) => p.seatIndex !== this.state.bankerSeat
        );
        const allBet = nonBankers.every((p) => p.betMult > 0);
        if (allBet) {
          this.state.phase = "opening";
          this.state.turnSeat = this.state.bankerSeat;
          const banker = this.getPlayerBySeat(this.state.bankerSeat);
          this.state.message = `全员下注完成 · 请庄家 ${banker ? banker.nickname : ""} 选择闲家开牌`;
        } else {
          this.state.message = `${player.nickname} 下注 ${mult} 倍`;
        }
        return this.getView();
      }

      if (act === "open") {
        if (this.state.phase !== "opening") throw new Error("当前不在开牌阶段");
        if (player.seatIndex !== this.state.bankerSeat) {
          throw new Error("仅庄家可以开牌");
        }
        const rawSeat =
          payload !== null && typeof payload === "object"
            ? payload.targetSeat
            : payload;
        const target = this.getPlayerBySeat(Number(rawSeat));
        if (!target || target.seatIndex === player.seatIndex || target.defeated) {
          throw new Error("请选择有效的存活闲家开牌");
        }

        const bankerEval = evaluateDreamHand(player.cards);
        const targetEval = evaluateDreamHand(target.cards);
        const cmp = compareTuolajiHands(bankerEval, targetEval, "dream");
        const bankerWon = cmp >= 0;
        const triggered235 =
          (bankerEval.is235 && targetEval.rank === 5) ||
          (targetEval.is235 && bankerEval.rank === 5);

        const stake = this.baseBet * Math.max(1, target.betMult);
        const bankerCardsSnap = player.cards.map((c) => ({ ...c }));
        const targetCardsSnap = target.cards.map((c) => ({ ...c }));
        const bankerWildSnap = bankerEval.wildCard ? { ...bankerEval.wildCard } : null;
        const targetWildSnap = targetEval.wildCard ? { ...targetEval.wildCard } : null;

        let amount = 0;
        let redealt = false;
        let endReason = "";

        if (bankerWon) {
          amount = Math.min(target.chips, stake);
          target.chips -= amount;
          player.chips += amount;
          target.deltaChips -= amount;
          player.deltaChips += amount;
          target.defeated = true;
          target.revealed = true;
          target.actionText = `输 -$${amount}`;
          player.lastAction = "开牌胜";
          player.actionText = `赢 +$${amount}`;
        } else {
          amount = Math.min(player.chips, stake);
          player.chips -= amount;
          target.chips += amount;
          player.deltaChips -= amount;
          target.deltaChips += amount;
          target.defeated = false;
          target.actionText = `赢 +$${amount}`;
          player.lastAction = "开牌负";
          player.actionText = `输 -$${amount}`;
        }

        if (speech) player.bubble = speech;

        if (bankerWon) {
          if (this._aliveDreamTargets().length === 0) {
            endReason = "all_cleared";
            this._finishDreamHand(
              "all_cleared",
              this._nextSeat(this.state.bankerSeat)
            );
          } else {
            this.state.message = triggered235
              ? `⚡ 25 反杀豹子！庄家赢 ${target.nickname} $${amount}`
              : `庄家 ${player.nickname} 以「${bankerEval.name}」击败 ${target.nickname}，赢 $${amount}`;
          }
        } else {
          if (player.chips <= 0) {
            endReason = "banker_busted";
            this._finishDreamHand("banker_busted", target.seatIndex);
          } else if (this.state.deck.length < 4) {
            endReason = "deck_exhausted";
            this._finishDreamHand(
              "deck_exhausted",
              this._nextSeat(this.state.bankerSeat)
            );
          } else {
            player.cards = [this.state.deck.pop(), this.state.deck.pop()];
            target.cards = [this.state.deck.pop(), this.state.deck.pop()];
            target.revealed = false;
            this._refreshDreamEval(player);
            this._refreshDreamEval(target);
            redealt = true;
            this.state.message = triggered235
              ? `⚡ 25 反杀豹子！${target.nickname} 赢 $${amount} · 双方重发 2 张`
              : `${target.nickname} 以「${targetEval.name}」击败庄家，赢 $${amount} · 双方重发 2 张`;
          }
        }

        this.state.lastDuel = {
          bankerSeat: player.seatIndex,
          targetSeat: target.seatIndex,
          bankerNickname: player.nickname,
          targetNickname: target.nickname,
          bankerWon,
          amount,
          triggered235,
          redealt,
          bankerHandName: bankerEval.name,
          targetHandName: targetEval.name,
          bankerCards: bankerCardsSnap,
          targetCards: targetCardsSnap,
          bankerWild: bankerWildSnap,
          targetWild: targetWildSnap,
        };

        this.state.lastEvent = {
          type: "tlj_open",
          gameType: "tuolaji",
          tuolajiMode: "dream",
          bankerSeat: player.seatIndex,
          targetSeat: target.seatIndex,
          bankerWon,
          amount,
          triggered235,
          redealt,
          endReason,
          deckCount: this.state.deck.length,
        };
        return this.getView();
      }

      if (act === "open_all") {
        if (this.state.phase !== "opening") throw new Error("当前不在开牌阶段");
        if (player.seatIndex !== this.state.bankerSeat) {
          throw new Error("仅庄家可以通开全场");
        }
        const alive = this._aliveDreamTargets();
        if (alive.length === 0) throw new Error("没有可开牌的存活闲家");

        // 按庄家顺时针座次排序
        const seatsOrdered = this.state.players.map((p) => p.seatIndex);
        const bankerPos = seatsOrdered.indexOf(player.seatIndex);
        const targets = [...alive].sort((a, b) => {
          const da = (seatsOrdered.indexOf(a.seatIndex) - bankerPos + seatsOrdered.length) % seatsOrdered.length;
          const db = (seatsOrdered.indexOf(b.seatIndex) - bankerPos + seatsOrdered.length) % seatsOrdered.length;
          return da - db;
        });

        const bankerEval = evaluateDreamHand(player.cards);
        const bankerCardsSnap = player.cards.map((c) => ({ ...c }));
        const bankerWildSnap = bankerEval.wildCard ? { ...bankerEval.wildCard } : null;

        const defeatedList = [];
        const survivorList = [];
        let any235 = false;

        for (const t of targets) {
          const tEval = evaluateDreamHand(t.cards);
          const cmp = compareTuolajiHands(bankerEval, tEval, "dream");
          if (
            (bankerEval.is235 && tEval.rank === 5) ||
            (tEval.is235 && bankerEval.rank === 5)
          ) {
            any235 = true;
          }
          if (cmp >= 0) defeatedList.push({ player: t, eval: tEval });
          else survivorList.push({ player: t, eval: tEval });
        }

        // 先收后付、顺时针封顶赔付，严守零和筹码守恒
        let netDelta = 0;
        for (const item of defeatedList) {
          const t = item.player;
          const stake = this.baseBet * Math.max(1, t.betMult);
          const amt = Math.min(t.chips, stake);
          t.chips -= amt;
          player.chips += amt;
          t.deltaChips -= amt;
          player.deltaChips += amt;
          netDelta += amt;
          t.defeated = true;
          t.revealed = true;
          t.actionText = `输 -$${amt}`;
        }

        for (const item of survivorList) {
          const t = item.player;
          const stake = this.baseBet * Math.max(1, t.betMult);
          const amt = Math.min(player.chips, stake);
          player.chips -= amt;
          t.chips += amt;
          player.deltaChips -= amt;
          t.deltaChips += amt;
          netDelta -= amt;
          t.defeated = false;
          t.revealed = true;
          t.actionText = `赢 +$${amt}`;
        }

        const wonCount = defeatedList.length;
        const lostCount = survivorList.length;
        player.lastAction = "通开全场";
        player.actionText =
          netDelta >= 0 ? `通开 +$${netDelta}` : `通开 -$${Math.abs(netDelta)}`;
        if (speech) player.bubble = speech;

        let redealt = false;
        let endReason = "";
        const needed = 2 * (1 + survivorList.length);

        if (lostCount === 0) {
          endReason = "all_cleared";
          this._finishDreamHand("all_cleared", this._nextSeat(this.state.bankerSeat));
        } else if (player.chips <= 0) {
          endReason = "banker_busted";
          this._finishDreamHand("banker_busted", survivorList[0].player.seatIndex);
        } else if (this.state.deck.length < needed) {
          endReason = "deck_exhausted";
          this._finishDreamHand("deck_exhausted", this._nextSeat(this.state.bankerSeat));
        } else {
          player.cards = [this.state.deck.pop(), this.state.deck.pop()];
          this._refreshDreamEval(player);
          for (const item of survivorList) {
            const t = item.player;
            t.cards = [this.state.deck.pop(), this.state.deck.pop()];
            t.revealed = false;
            this._refreshDreamEval(t);
          }
          redealt = true;
          const signStr = netDelta >= 0 ? `+$${netDelta}` : `-$${Math.abs(netDelta)}`;
          this.state.message = `${any235 ? "⚡ 25反杀 · " : ""}庄家通开 ${targets.length} 家：胜${wonCount}负${lostCount}（${signStr}）· 存活方重发 2 张`;
        }

        this.state.lastDuel = {
          isOpenAll: true,
          bankerSeat: player.seatIndex,
          targetSeat: -1,
          bankerNickname: player.nickname,
          targetNickname: "全场闲家",
          bankerWon: lostCount === 0,
          netDelta,
          wonCount,
          lostCount,
          totalTargets: targets.length,
          amount: Math.abs(netDelta),
          triggered235: any235,
          redealt,
          bankerHandName: bankerEval.name,
          targetHandName: `胜${wonCount}负${lostCount}`,
          bankerCards: bankerCardsSnap,
          targetCards: [],
          bankerWild: bankerWildSnap,
          targetWild: null,
        };

        this.state.lastEvent = {
          type: "tlj_open",
          gameType: "tuolaji",
          tuolajiMode: "dream",
          isOpenAll: true,
          bankerSeat: player.seatIndex,
          targetSeat: -1,
          bankerWon: lostCount === 0,
          netDelta,
          wonCount,
          lostCount,
          totalTargets: targets.length,
          amount: Math.abs(netDelta),
          triggered235: any235,
          redealt,
          endReason,
          deckCount: this.state.deck.length,
        };
        return this.getView();
      }

      throw new Error(`梦幻赖子模式不支持动作: ${action}`);
    }

    // classic 模式动作
    if (this.state.phase !== "betting") throw new Error("当前不在下注阶段");
    if (player.status !== "active") throw new Error("你已离开本局");

    if (act === "look") {
      if (player.hasLooked) throw new Error("你已经看过牌了");
      player.hasLooked = true;
      const ev = evaluateTuolajiHand(player.cards);
      player.handRank = ev.rank;
      player.handName = ev.name;
      player.is235 = ev.is235;
      player.lastAction = "看牌";
      player.actionText = "已看";
      if (speech) player.bubble = speech;
      this.state.lastEvent = {
        type: "tlj_look",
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
        type: "tlj_fold",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
      };
      this.state.message = `${player.nickname} 弃牌`;
      this._advanceTurn(player.seatIndex);
      return this.getView();
    }

    if (act === "call") {
      const unitCost = player.hasLooked
        ? this.state.currentStake * 2
        : this.state.currentStake;
      const paid = this._payIntoPot(player, unitCost);
      player.lastAction = player.hasLooked ? "明跟" : "闷跟";
      player.actionText = `${player.lastAction} $${paid}`;
      if (speech) player.bubble = speech;
      this.state.lastEvent = {
        type: "tlj_call",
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
        type: "tlj_raise",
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
      if (
        !target ||
        target.seatIndex === player.seatIndex ||
        target.status !== "active"
      ) {
        throw new Error("请选择有效的在局比牌对手");
      }
      const callCost = player.hasLooked
        ? this.state.currentStake * 2
        : this.state.currentStake;
      if (this.state.roundNo < 2 && player.chips >= callCost) {
        throw new Error("第 2 轮起方可主动比牌");
      }
      const paid = this._payIntoPot(player, callCost);
      const fromEval = evaluateTuolajiHand(player.cards);
      const toEval = evaluateTuolajiHand(target.cards);
      const cmp = compareTuolajiHands(fromEval, toEval, "classic");
      const fromWins = cmp > 0;
      const winner = fromWins ? player : target;
      const loser = fromWins ? target : player;
      loser.status = "eliminated";
      loser.actionText = "已淘汰";
      player.lastAction = "比牌";
      if (speech) player.bubble = speech;

      const special235 =
        (fromEval.is235 && toEval.rank === 5) ||
        (toEval.is235 && fromEval.rank === 5);
      const hitLeopard = fromEval.rank === 5 || toEval.rank === 5;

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
        type: "tlj_compare",
        fromSeat: player.seatIndex,
        toSeat: target.seatIndex,
        winnerSeat: winner.seatIndex,
        loserSeat: loser.seatIndex,
        amount: paid,
        special235,
        hitLeopard,
      };

      this.state.message = special235
        ? `⚡ 235 反杀豹子！${winner.nickname} 淘汰 ${loser.nickname}`
        : `${player.nickname} 与 ${target.nickname} 比牌 · ${winner.nickname} 胜出！`;

      this._advanceTurn(player.seatIndex);
      return this.getView();
    }

    throw new Error(`不支持的动作: ${action}`);
  }

  getPendingAIPlayers() {
    if (this.tuolajiMode === "dream" && this.state.phase === "betting") {
      return this.state.players.filter(
        (p) => p.isAI && p.seatIndex !== this.state.bankerSeat && p.betMult <= 0
      );
    }
    return [];
  }

  isAITurn() {
    if (this.tuolajiMode === "dream") {
      if (this.state.phase === "betting") {
        return this.getPendingAIPlayers().length > 0;
      }
      if (this.state.phase === "opening") {
        const b = this.getPlayerBySeat(this.state.bankerSeat);
        return Boolean(b && b.isAI && this._aliveDreamTargets().length > 0);
      }
      return false;
    }
    if (this.state.phase !== "betting") return false;
    const p = this.getPlayerBySeat(this.state.turnSeat);
    return Boolean(p && p.isAI && p.status === "active");
  }

  stepOneAI() {
    if (this.tuolajiMode === "dream" && this.state.phase === "betting") {
      const pending = this.getPendingAIPlayers();
      if (pending.length === 0) return null;
      const ai = pending[0];
      const legal = this.getLegalActions(ai.playerId);
      const dec = decideTuolajiAI(this.state, ai, legal);
      return this.applyAction(ai.playerId, dec.action, { mult: dec.mult }, dec.speech);
    }
    return this.stepAI();
  }

  stepAI() {
    if (this.tuolajiMode === "dream" && this.state.phase === "betting") {
      return this.stepOneAI();
    }
    if (this.tuolajiMode === "dream" && this.state.phase === "opening") {
      const banker = this.getPlayerBySeat(this.state.bankerSeat);
      if (!banker || !banker.isAI) return null;
      const legal = this.getLegalActions(banker.playerId);
      if (!legal.canOpen) return null;
      const dec = decideTuolajiAI(this.state, banker, legal);
      return this.applyAction(
        banker.playerId,
        dec.action,
        { targetSeat: dec.targetSeat },
        dec.speech
      );
    }
    if (!this.isAITurn()) return null;
    const ai = this.getPlayerBySeat(this.state.turnSeat);
    const legal = this.getLegalActions(ai.playerId);
    const dec = decideTuolajiAI(this.state, ai, legal);
    const payload =
      dec.action === "raise"
        ? { stake: dec.stake }
        : dec.action === "compare"
          ? { targetSeat: dec.targetSeat }
          : null;
    return this.applyAction(ai.playerId, dec.action, payload, dec.speech);
  }

  getView(viewerPlayerId = this.humanPlayerId) {
    const viewer = this.getPlayerById(viewerPlayerId);
    const legalActions = this.getLegalActions(viewerPlayerId);

    return {
      gameType: "tuolaji",
      tuolajiMode: this.tuolajiMode,
      handNo: this.state.handNo,
      phase: this.state.phase,
      baseBet: this.state.baseBet,
      currentStake: this.state.currentStake,
      pot: this.state.pot,
      roundNo: this.state.roundNo,
      maxRounds: this.state.maxRounds,
      turnSeat: this.state.turnSeat,
      dealerSeat: this.state.dealerSeat,
      bankerSeat: this.state.bankerSeat,
      nextBankerSeat: this.state.nextBankerSeat,
      deckCount: this.state.deck.length,
      endReason: this.state.endReason,
      winnerSeat: this.state.winnerSeat,
      lastDuel: this.state.lastDuel
        ? {
            ...this.state.lastDuel,
            bankerCards: (this.state.lastDuel.bankerCards || []).map((c) => ({ ...c })),
            targetCards: (this.state.lastDuel.targetCards || []).map((c) => ({ ...c })),
            bankerWild: this.state.lastDuel.bankerWild
              ? { ...this.state.lastDuel.bankerWild }
              : null,
            targetWild: this.state.lastDuel.targetWild
              ? { ...this.state.lastDuel.targetWild }
              : null,
          }
        : null,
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
        const canSeeCards =
          this.tuolajiMode === "dream"
            ? this.state.revealAll || isMe || p.revealed
            : this.state.revealAll || (isMe && p.hasLooked);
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
          isBanker: p.isBanker,
          betMult: p.betMult,
          defeated: p.defeated,
          revealed: p.revealed,
          hasLooked: p.hasLooked,
          handRank: canSeeCards ? p.handRank : 0,
          handName: canSeeCards ? p.handName : "",
          is235: canSeeCards ? p.is235 : false,
          wildCard:
            this.tuolajiMode === "dream" && canSeeCards && p.wildCard
              ? { ...p.wildCard }
              : null,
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

export default OfflineTuolajiEngine;
