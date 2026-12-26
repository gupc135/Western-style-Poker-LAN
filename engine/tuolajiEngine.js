"use strict";

const crypto = require("crypto");
const { EngineError } = require("./holdemEngine");

const TUOLAJI_SUITS = [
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

const BET_MULT_OPTIONS = [1, 2, 3, 5];
const VALID_BET_MULTS = new Set(BET_MULT_OPTIONS);
const VALID_TUOLAJI_MODES = new Set(["dream", "classic"]);

// 预构建标准 52 张牌模板（供梦幻模式穷举万能牌用）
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

// 梦幻拖拉机专用 3 张原生赖子牌（大王、小王、白牌 -> 合计 55 张牌堆）
const DREAM_NATIVE_WILDS = [
  { id: "BIG_JOKER", suit: "JOKER", color: "red", label: "大王", value: 17, isNativeWild: true },
  { id: "SMALL_JOKER", suit: "JOKER", color: "black", label: "小王", value: 16, isNativeWild: true },
  { id: "WHITE_CARD", suit: "WILD", color: "white", label: "白牌", value: 15, isNativeWild: true },
];

function isNativeWildCard(card) {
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

function createTuolajiDeck(randInt = secureRandomInt) {
  const deck = ALL_52_CARDS.map((c) => ({ ...c }));
  return shuffleCards(deck, randInt);
}

function createDreamTuolajiDeck(randInt = secureRandomInt) {
  const deck = [
    ...ALL_52_CARDS.map((c) => ({ ...c })),
    ...DREAM_NATIVE_WILDS.map((c) => ({ ...c })),
  ];
  return shuffleCards(deck, randInt);
}

function sortTuolajiCards(cards) {
  return [...cards].sort(
    (a, b) => b.value - a.value || (SUIT_ORDER[b.suit] || 0) - (SUIT_ORDER[a.suit] || 0)
  );
}

function compareTuolajiHandsNormal(a, b) {
  if (a.rank !== b.rank) return a.rank - b.rank;
  const len = Math.max(a.tiebreakers.length, b.tiebreakers.length);
  for (let i = 0; i < len; i++) {
    const diff = (a.tiebreakers[i] || 0) - (b.tiebreakers[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * 标准拖拉机 3 张牌型评估（注意：顺子 > 同花！）
 * rank: 5=豹子, 4=同花顺, 3=顺子, 2=同花, 1=对子, 0=单张
 * is235: 只要 3 张牌点数为 {2, 3, 5}，无论是否同花均为 true（反杀豹子）
 * @param {Array<{ suit: string, value: number }>} cards
 * @returns {{ rank: number, name: string, tiebreakers: number[], is235: boolean }}
 */
function evaluateTuolajiHand(cards) {
  if (!Array.isArray(cards) || cards.length !== 3) {
    throw new EngineError("INVALID_CARDS", "拖拉机手牌必须恰好为 3 张");
  }
  const sorted = sortTuolajiCards(cards);
  const [c0, c1, c2] = sorted;
  const v0 = c0.value;
  const v1 = c1.value;
  const v2 = c2.value;
  const s0 = SUIT_ORDER[c0.suit] || 0;
  const s1 = SUIT_ORDER[c1.suit] || 0;
  const s2 = SUIT_ORDER[c2.suit] || 0;

  const isFlush = c0.suit === c1.suit && c1.suit === c2.suit;
  const isNormalStraight = v0 - v1 === 1 && v1 - v2 === 1;
  const isWheelStraight = v0 === 14 && v1 === 3 && v2 === 2;
  const isStraight = isNormalStraight || isWheelStraight;
  // 无论同花与否，点数 {2, 3, 5} 均为 235 特殊牌（反杀豹子）
  const is235 = v0 === 5 && v1 === 3 && v2 === 2;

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

  // 顺子（拖拉机规则：顺子 > 同花）
  if (isStraight) {
    const tb = isWheelStraight ? [3, 2, 1, s1] : [v0, v1, v2, s0];
    return {
      rank: 3,
      name: "顺子",
      tiebreakers: tb,
      is235: false,
    };
  }

  // 同花（含同花 235，保留 is235=true 反杀豹子）
  if (isFlush) {
    return {
      rank: 2,
      name: is235 ? "同花235" : "同花",
      tiebreakers: [v0, v1, v2, s0],
      is235,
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
 * 拖拉机牌型比较：>0 表示 a 胜，<0 表示 b 胜，0 表示平局
 * 若恰好一方为豹子(rank===5)且另一方 is235===true，则 235 胜！
 */
function compareTuolajiHands(a, b) {
  if (a.rank === 5 && b.is235) return -1;
  if (b.rank === 5 && a.is235) return 1;
  return compareTuolajiHandsNormal(a, b);
}

/**
 * 梦幻拖拉机 2 张真牌 + 1 张虚拟万能牌评估
 * 严格 235 规则：仅当 2 张真牌点数恰好为 {2, 5}（同花或非同花均可）时 is235 = true！
 * 2+3 与 3+5 必须按普通顺子/同花顺评估（is235 = false）。
 * 选万能牌时按普通牌力（不启用 235 反杀规则）穷举余下 50 张牌择优。
 * 并在 tiebreakers 末尾追加两张真牌的花色权重 (highSuit, lowSuit) 确保无未决平局。
 */
function evaluateDreamHand(twoCards) {
  if (!Array.isArray(twoCards) || twoCards.length !== 2) {
    throw new EngineError("INVALID_CARDS", "梦幻拖拉机手牌必须恰好为 2 张");
  }
  const sorted = sortTuolajiCards(twoCards);
  const [c0, c1] = sorted;
  const highSuit = SUIT_ORDER[c0.suit] || 0;
  const lowSuit = SUIT_ORDER[c1.suit] || 0;
  const realWilds = sorted.filter(isNativeWildCard);
  const normals = sorted.filter((c) => !isNativeWildCard(c));

  // 情况 2：2 张原生赖子（大小王/白牌）+ 1 虚构赖子 -> 最大豹子 AAA
  if (realWilds.length === 2) {
    const subA1 = { id: "♠A", suit: "♠", color: "black", label: "A", value: 14, isWild: true };
    const subA2 = { id: "♥A", suit: "♥", color: "red", label: "A", value: 14, isWild: true };
    const subA3 = { id: "♣A", suit: "♣", color: "black", label: "A", value: 14, isWild: true };
    const bestEval = evaluateTuolajiHand([subA1, subA2, subA3]);
    return {
      rank: bestEval.rank,
      name: "豹子",
      tiebreakers: [...bestEval.tiebreakers, highSuit, lowSuit],
      is235: false,
      wildCard: { ...subA1 },
    };
  }

  // 情况 1：1 张原生赖子 + 1 张普通牌 + 1 虚构赖子 -> 直接构成该普通牌点数的豹子
  if (realWilds.length === 1) {
    const normal = normals[0];
    const unusedSuits = TUOLAJI_SUITS.filter((s) => s.symbol !== normal.suit);
    const sub1 = {
      id: `${unusedSuits[0].symbol}${normal.label}`,
      suit: unusedSuits[0].symbol,
      color: unusedSuits[0].color,
      label: normal.label,
      value: normal.value,
      isWild: true,
    };
    const sub2 = {
      id: `${unusedSuits[1].symbol}${normal.label}`,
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
      tiebreakers: [...bestEval.tiebreakers, highSuit, lowSuit],
      is235: false,
      wildCard: { ...sub1 },
    };
  }

  // 情况 0：0 张原生赖子（原逻辑不变，严格 235 规则：只有 {2, 5} 触发 is235）
  const id0 = c0.id || `${c0.suit}${c0.label}`;
  const id1 = c1.id || `${c1.suit}${c1.label}`;
  const isStrict25 = c0.value === 5 && c1.value === 2;

  let bestEval = null;
  let bestWild = null;

  for (let i = 0; i < ALL_52_CARDS.length; i++) {
    const cand = ALL_52_CARDS[i];
    if (cand.id === id0 || cand.id === id1) continue;
    const ev = evaluateTuolajiHand([c0, c1, cand]);
    if (!bestEval || compareTuolajiHandsNormal(ev, bestEval) > 0) {
      bestEval = ev;
      bestWild = cand;
    }
  }

  return {
    rank: bestEval.rank,
    name: isStrict25 ? `${bestEval.name}(25)` : bestEval.name,
    tiebreakers: [...bestEval.tiebreakers, highSuit, lowSuit],
    is235: isStrict25,
    wildCard: {
      id: bestWild.id,
      suit: bestWild.suit,
      color: bestWild.color,
      label: bestWild.label,
      value: bestWild.value,
      isWild: true,
    },
  };
}

/**
 * 拖拉机 AI 决策器（兼容 classic 与 dream 两种模式）
 */
function decideTuolajiAI(state, aiPlayer, legal, rand = Math.random) {
  if (!legal || !legal.isMyTurn) {
    return { action: "fold", speech: "" };
  }

  const r = rand();

  // 梦幻模式
  if (state.tuolajiMode === "dream") {
    if (state.phase === "betting" && legal.canBet) {
      const ev = aiPlayer.handEval || evaluateDreamHand(aiPlayer.cards);
      let mult = 1;
      let speech = "先下一倍探探路。";
      if (ev.rank >= 4 || ev.is235) {
        mult = r < 0.65 ? 5 : 3;
        speech = ev.is235 ? "手里藏着 25，押满！" : "天牌在手，干票大的！";
      } else if (ev.rank === 3) {
        mult = r < 0.55 ? 3 : r < 0.85 ? 2 : 5;
        speech = "顺子好牌，跟三倍！";
      } else if (ev.rank === 2) {
        mult = r < 0.6 ? 2 : 3;
        speech = "同花在手，稳押一手。";
      } else if (ev.rank === 1 && (ev.tiebreakers[0] || 0) >= 10) {
        mult = r < 0.6 ? 2 : 1;
        speech = "大对子，小压两倍。";
      } else if (r > 0.82) {
        mult = 2;
        speech = "偷鸡押个两倍！";
      }
      return { action: "bet", mult, speech };
    }

    if (state.phase === "opening" && legal.canOpen) {
      const targets = legal.openTargets || [];
      const ev = aiPlayer.handEval || evaluateDreamHand(aiPlayer.cards);
      if (ev.rank === 5 && targets.length >= 2 && r < 0.45) {
        return { action: "open_all", speech: "豹子在手，通开全场！" };
      }
      const targetPlayers = targets
        .map((seat) => state.players.find((p) => p.seatIndex === seat))
        .filter(Boolean);
      let chosen = targetPlayers[0];
      if (targetPlayers.length > 1) {
        if (ev.rank >= 3 || ev.is235) {
          // 强牌优先开高倍大鱼
          targetPlayers.sort((a, b) => b.betMult - a.betMult);
          chosen = r < 0.7 ? targetPlayers[0] : targetPlayers[Math.floor(r * targetPlayers.length)];
        } else {
          // 弱/中牌优先开低倍控损
          targetPlayers.sort((a, b) => a.betMult - b.betMult);
          chosen = r < 0.7 ? targetPlayers[0] : targetPlayers[Math.floor(r * targetPlayers.length)];
        }
      }
      const targetSeat = chosen ? chosen.seatIndex : targets[0];
      return {
        action: "open",
        targetSeat,
        speech: ev.rank >= 4 ? "来吧，开牌通杀！" : "亮牌碰一碰！",
      };
    }

    return { action: "bet", mult: 1, speech: "" };
  }

  // 标准拖拉机模式（顺子 rank=3 > 同花 rank=2）
  if (!aiPlayer.hasLooked && legal.canLook) {
    const lookProb = state.roundNo === 1 ? 0.35 : state.roundNo === 2 ? 0.65 : 0.85;
    if (r < lookProb || state.currentStake >= state.baseBet * 4) {
      return { action: "look", speech: "我看一眼牌。" };
    }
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

  const ev = aiPlayer.handEval || evaluateTuolajiHand(aiPlayer.cards);
  const rank = ev.rank;
  const highVal = ev.tiebreakers[0] || 0;
  const stakeRatio = state.currentStake / Math.max(1, state.baseBet);
  const affordability = aiPlayer.chips / Math.max(1, legal.callCost || 1);

  // 豹子 / 同花顺 / 顺子（注意顺子 > 同花！）
  if (rank >= 3) {
    if (legal.canRaise && stakeRatio < (rank >= 4 ? 10 : 6) && r < 0.55) {
      const pickIdx = rank >= 4 && legal.raiseOptions.length > 1 ? 1 : 0;
      return {
        action: "raise",
        stake: legal.raiseOptions[pickIdx].stake,
        speech: rank === 5 ? "这把气势拉满！" : "顺子以上，加注！",
      };
    }
    if (legal.canCompare && state.roundNo >= 4 && r > 0.65) {
      const targetSeat = legal.compareTargets[Math.floor(rand() * legal.compareTargets.length)];
      return { action: "compare", targetSeat, speech: "来开牌见真章！" };
    }
    if (legal.canCall) return { action: "call", speech: "稳稳跟上。" };
  }

  // 同花 / 大对子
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
      return { action: "compare", targetSeat: legal.compareTargets[0], speech: "拼一把比牌！" };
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

  // 散牌 & 235
  if (highVal >= 13 && stakeRatio <= 2 && r < 0.45 && legal.canCall) {
    return { action: "call", speech: "搏一手高牌。" };
  }
  if (ev.is235 && legal.canCompare && state.roundNo >= 2 && r < 0.5) {
    return { action: "compare", targetSeat: legal.compareTargets[0], speech: "235 专治豹子！" };
  }
  if (legal.canCompare && highVal >= 14 && stakeRatio <= 2 && r < 0.35) {
    return { action: "compare", targetSeat: legal.compareTargets[0], speech: "A 高开牌一搏。" };
  }

  if (legal.canFold) return { action: "fold", speech: "牌太小，弃牌。" };
  return { action: "call", speech: "" };
}

class TuolajiEngine {
  /**
   * @param {{
   *   tuolajiMode?: "dream" | "classic",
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
      throw new EngineError("INVALID_PLAYERS", "拖拉机需要 2~8 名玩家才能开局");
    }

    const rawMode = String(options.tuolajiMode || "dream").trim().toLowerCase();
    if (!VALID_TUOLAJI_MODES.has(rawMode)) {
      throw new EngineError("INVALID_MODE", `不支持的拖拉机模式: ${options.tuolajiMode}`);
    }

    this.tuolajiMode = rawMode;
    this.baseBet = Math.max(1, Math.trunc(options.baseBet || 10));
    this.maxStake = this.baseBet * 10;
    this.maxRounds = Math.max(3, Math.trunc(options.maxRounds || 15));
    this.startingChips = Math.max(this.baseBet * 5, Math.trunc(options.startingChips || 1000));
    this.turnTimeoutSec = options.turnTimeoutSec || 0;
    this.deckFactory =
      options.deckFactory ||
      (() => (this.tuolajiMode === "dream" ? createDreamTuolajiDeck() : createTuolajiDeck()));

    const sorted = [...options.players].sort((a, b) => a.seatIndex - b.seatIndex);

    if (this.tuolajiMode === "dream") {
      this.state = {
        gameType: "tuolaji",
        tuolajiMode: "dream",
        handNo: 0,
        phase: "idle", // idle | betting | opening | ended
        baseBet: this.baseBet,
        bankerSeat: -1,
        nextBankerSeat: -1,
        turnSeat: -1,
        revealAll: false,
        runout: false,
        deck: [],
        duelCount: 0,
        endReason: "",
        lastDuel: null,
        message: "等待房主开始梦幻拖拉机牌局",
        lastEvent: null,
        players: sorted.map((p) => ({
          playerId: p.playerId,
          seatIndex: p.seatIndex,
          nickname: p.nickname,
          avatar: p.avatar || "🤠",
          isAI: Boolean(p.isAI),
          aiProfile: p.aiProfile || null,
          autoManaged: false,
          chips: p.chips !== undefined ? Math.max(0, Math.trunc(p.chips)) : this.startingChips,
          sittingOut: false,
          left: false,
          isBanker: false,
          betMult: 0,
          defeated: false,
          winsCount: 0,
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
    } else {
      this.state = {
        gameType: "tuolaji",
        tuolajiMode: "classic",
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
        message: "等待房主开始标准拖拉机牌局",
        lastEvent: null,
        players: sorted.map((p) => ({
          playerId: p.playerId,
          seatIndex: p.seatIndex,
          nickname: p.nickname,
          avatar: p.avatar || "🤠",
          isAI: Boolean(p.isAI),
          aiProfile: p.aiProfile || null,
          autoManaged: false,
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
  }

  isSimultaneousPhase() {
    return this.tuolajiMode === "dream" && this.state.phase === "betting";
  }

  getPlayerById(playerId) {
    return this.state.players.find((p) => p.playerId === playerId) || null;
  }

  getPlayerBySeat(seatIndex) {
    return this.state.players.find((p) => p.seatIndex === seatIndex) || null;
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

  // ==================== 同步阶段辅助（仅 dream betting） ====================

  _dreamAliveTargets() {
    return this.state.players.filter(
      (p) => !p.sittingOut && !p.left && !p.defeated && p.seatIndex !== this.state.bankerSeat
    );
  }

  getPendingAIPlayers() {
    if (!this.isSimultaneousPhase()) return [];
    return this._dreamAliveTargets().filter((p) => p.isAI && p.betMult <= 0);
  }

  getPendingHumanPlayers() {
    if (!this.isSimultaneousPhase()) return [];
    return this._dreamAliveTargets().filter((p) => !p.isAI && p.betMult <= 0);
  }

  autoActPendingHumans(reason = "timeout", onlyPlayerIds = null) {
    if (!this.isSimultaneousPhase()) return [];
    const filterSet = onlyPlayerIds instanceof Set ? onlyPlayerIds : null;
    const pending = this.getPendingHumanPlayers().filter(
      (p) => !filterSet || filterSet.has(p.playerId)
    );
    const label = reason === "disconnect" ? "断线 x1" : "超时 x1";
    const acted = [];
    for (const p of pending) {
      if (!this.isSimultaneousPhase()) break;
      if (p.betMult <= 0 && !p.defeated && p.seatIndex !== this.state.bankerSeat) {
        this.applyAction(p.playerId, "bet", { mult: 1 }, "", label);
        acted.push({ player: p, action: "bet", mult: 1, label });
      }
    }
    return acted;
  }

  // ==================== 梦幻模式内部辅助 ====================

  _pickInitialDreamBankerSeat() {
    const eligible = (p) => !p.sittingOut && !p.left && p.chips > 0;
    if (this.state.nextBankerSeat >= 0) {
      const target = this.getPlayerBySeat(this.state.nextBankerSeat);
      if (target && eligible(target)) return target.seatIndex;
      const next = this._nextSeatMatching(this.state.nextBankerSeat, eligible);
      if (next >= 0) return next;
    }
    const seat0 = this.getPlayerBySeat(0);
    if (seat0 && eligible(seat0)) return 0;
    const first = this.state.players.find(eligible);
    return first ? first.seatIndex : this.state.players[0].seatIndex;
  }

  _nextActiveSeatForBanker(fromSeat) {
    const next = this._nextSeatMatching(fromSeat, (p) => !p.left && p.chips > 0);
    if (next >= 0) return next;
    const fallback = this._nextSeatMatching(fromSeat, (p) => !p.left);
    return fallback >= 0 ? fallback : this.state.players[0].seatIndex;
  }

  _finishDreamHand(endReason) {
    this.state.endReason = endReason;
    this.state.nextBankerSeat = this._nextActiveSeatForBanker(this.state.bankerSeat);
    this.state.phase = "ended";
    this.state.revealAll = true;
    this.state.turnSeat = -1;

    const winners = [];
    for (const p of this.state.players) {
      p.winner = p.deltaChips > 0;
      if (p.winner) {
        winners.push({ playerId: p.playerId, seatIndex: p.seatIndex, amount: p.deltaChips });
      }
    }

    const reasonLabel =
      endReason === "all_cleared"
        ? "庄家通杀全场"
        : endReason === "banker_busted"
          ? "庄家筹码赔光"
          : "牌堆余牌不足";

    this.state.message = `第 ${this.state.handNo} 局结束 · ${reasonLabel}`;
    this.state.lastEvent = {
      type: "hand_ended",
      gameType: "tuolaji",
      tuolajiMode: "dream",
      reason: endReason,
      endReason,
      nextBankerSeat: this.state.nextBankerSeat,
      winners,
      lastDuel: this.state.lastDuel ? { ...this.state.lastDuel } : null,
    };
  }

  _startDreamHand() {
    for (const p of this.state.players) {
      if (p.isAI && !p.left && p.chips < this.baseBet * 5) {
        p.chips += this.startingChips;
      }
      p.sittingOut = Boolean(p.left) || p.chips <= 0;
    }

    const active = this.state.players.filter((p) => !p.sittingOut);
    if (active.length < 2) {
      throw new EngineError("NOT_ENOUGH_PLAYERS", "至少需要 2 名持有筹码的玩家，请先补码");
    }

    const deck = this.deckFactory();
    if (!Array.isArray(deck) || deck.length < active.length * 2) {
      throw new EngineError("INVALID_DECK", "梦幻拖拉机牌堆不足");
    }

    this.state.handNo += 1;
    this.state.bankerSeat = this._pickInitialDreamBankerSeat();
    this.state.nextBankerSeat = -1;
    this.state.deck = deck;
    this.state.duelCount = 0;
    this.state.endReason = "";
    this.state.lastDuel = null;
    this.state.handSpecialEvents = [];
    this.state.revealAll = false;
    this.state.turnSeat = -1;

    for (const p of this.state.players) {
      p.cards = [];
      p.handEval = null;
      p.isBanker = p.seatIndex === this.state.bankerSeat;
      p.betMult = 0;
      p.defeated = false;
      p.winsCount = 0;
      p.actionText = p.isBanker ? "坐庄等待" : "";
      p.lastAction = "";
      p.winner = false;
      p.wonAmount = 0;
      p.deltaChips = 0;
      p.bubble = "";
    }

    for (let round = 0; round < 2; round++) {
      for (const p of active) {
        p.cards.push(deck.pop());
      }
    }

    for (const p of active) {
      p.cards = sortTuolajiCards(p.cards);
      p.handEval = evaluateDreamHand(p.cards);
    }

    this.state.phase = "betting";
    const banker = this.getPlayerBySeat(this.state.bankerSeat);
    this.state.message = `第 ${this.state.handNo} 局 · 梦幻拖拉机 · ${banker.nickname} 坐庄，闲家请下注倍数`;
    this.state.lastEvent = {
      type: "hand_started",
      gameType: "tuolaji",
      tuolajiMode: "dream",
      handNo: this.state.handNo,
      bankerSeat: this.state.bankerSeat,
      deckRemaining: this.state.deck.length,
    };
    return this.state;
  }

  _applyDreamAction(player, act, obj, payloadOrValue, speech, actionTextOverride) {
    if (this.state.phase === "betting") {
      if (act !== "bet") {
        throw new EngineError("INVALID_ACTION", "下注阶段仅可执行 bet 动作");
      }
      if (player.sittingOut || player.left || player.defeated || player.seatIndex === this.state.bankerSeat) {
        throw new EngineError("INVALID_STATE", "当前身份无需或无法下注");
      }
      if (player.betMult > 0) {
        throw new EngineError("ALREADY_BET", "你已经下过注了");
      }
      const rawMult = obj.mult !== undefined ? obj.mult : payloadOrValue;
      const mult = Number(rawMult);
      if (!VALID_BET_MULTS.has(mult)) {
        throw new EngineError("INVALID_BET_MULT", "下注倍数必须为 1、2、3 或 5");
      }
      player.betMult = mult;
      player.lastAction = `下注 x${mult}`;
      player.actionText = actionTextOverride || player.lastAction;
      if (speech) player.bubble = speech;

      this.state.lastEvent = {
        type: "tuolaji_bet",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        mult,
        actionText: player.actionText,
      };

      const remaining = this._dreamAliveTargets().filter((p) => p.betMult <= 0);
      if (remaining.length === 0) {
        this.state.phase = "opening";
        this.state.turnSeat = this.state.bankerSeat;
        const banker = this.getPlayerBySeat(this.state.bankerSeat);
        this.state.message = `全员下注完毕 · 轮到庄家 ${banker.nickname} 选人开牌`;
      }
      return this.state;
    }

    if (this.state.phase === "opening") {
      if (act === "open_all") {
        if (player.seatIndex !== this.state.bankerSeat) {
          throw new EngineError("NOT_YOUR_TURN", "只有庄家可以执行通开全场");
        }
        const alive = this._dreamAliveTargets();
        if (alive.length === 0) {
          throw new EngineError("INVALID_TARGET", "没有可开牌的存活闲家");
        }

        const seatsOrdered = this.state.players.map((p) => p.seatIndex);
        const bankerPos = seatsOrdered.indexOf(player.seatIndex);
        const targets = [...alive].sort((a, b) => {
          const da = (seatsOrdered.indexOf(a.seatIndex) - bankerPos + seatsOrdered.length) % seatsOrdered.length;
          const db = (seatsOrdered.indexOf(b.seatIndex) - bankerPos + seatsOrdered.length) % seatsOrdered.length;
          return da - db;
        });

        const banker = player;
        const bankerEval = banker.handEval;
        const bankerHandName = bankerEval.name;
        const bankerCards = banker.cards.map((c) => ({ ...c }));
        const bankerWild = { ...bankerEval.wildCard };

        const defeatedList = [];
        const survivorList = [];
        let any235 = false;

        for (const t of targets) {
          const tEval = t.handEval;
          const bKilledBy25 = bankerEval.rank === 5 && tEval.is235;
          const tKilledBy25 = tEval.rank === 5 && bankerEval.is235;
          if (bKilledBy25 || tKilledBy25) {
            any235 = true;
            if (!Array.isArray(this.state.handSpecialEvents)) this.state.handSpecialEvents = [];
            const killer = bKilledBy25 ? t : banker;
            this.state.handSpecialEvents.push({
              type: "235_kill",
              playerId: killer.playerId,
              seatIndex: killer.seatIndex,
            });
          }
          const cmp = compareTuolajiHands(bankerEval, tEval);
          if (cmp >= 0) defeatedList.push(t);
          else survivorList.push(t);
        }

        this.state.duelCount += 1;
        let netDelta = 0;

        // 先收后付、顺时针封顶赔付，严守零和筹码守恒
        for (const t of defeatedList) {
          const stake = this.baseBet * Math.max(1, t.betMult);
          const amt = Math.min(t.chips, stake);
          t.chips -= amt;
          banker.chips += amt;
          t.deltaChips -= amt;
          banker.deltaChips += amt;
          banker.wonAmount += amt;
          banker.winsCount += 1;
          netDelta += amt;
          t.defeated = true;
          t.lastAction = `被通杀 -${amt}`;
          t.actionText = `被通杀 -${amt}`;
        }

        for (const t of survivorList) {
          const stake = this.baseBet * Math.max(1, t.betMult);
          const amt = Math.min(banker.chips, stake);
          banker.chips -= amt;
          t.chips += amt;
          banker.deltaChips -= amt;
          t.deltaChips += amt;
          t.wonAmount += amt;
          netDelta -= amt;
          t.lastAction = `反杀庄家 +${amt}`;
          t.actionText = `反杀庄家 +${amt}`;
        }

        const wonCount = defeatedList.length;
        const lostCount = survivorList.length;
        if (lostCount === 0 && wonCount >= 1) {
          if (!Array.isArray(this.state.handSpecialEvents)) this.state.handSpecialEvents = [];
          this.state.handSpecialEvents.push({
            type: "open_all_win",
            playerId: banker.playerId,
            seatIndex: banker.seatIndex,
            wonCount,
          });
        }
        banker.lastAction = `通开全场 胜${wonCount}负${lostCount}`;
        banker.actionText =
          actionTextOverride ||
          (netDelta >= 0 ? `通开 +${netDelta}` : `通开 -${Math.abs(netDelta)}`);
        if (speech) banker.bubble = speech;

        let redealt = false;
        let endedReason = "";
        const needed = 2 * (1 + survivorList.length);
        if (lostCount === 0) {
          endedReason = "all_cleared";
        } else if (banker.chips <= 0) {
          endedReason = "banker_busted";
        } else if (this.state.deck.length < needed) {
          endedReason = "deck_exhausted";
        } else {
          banker.cards = sortTuolajiCards([this.state.deck.pop(), this.state.deck.pop()]);
          banker.handEval = evaluateDreamHand(banker.cards);
          for (const t of survivorList) {
            t.cards = sortTuolajiCards([this.state.deck.pop(), this.state.deck.pop()]);
            t.handEval = evaluateDreamHand(t.cards);
          }
          redealt = true;
        }

        this.state.lastDuel = {
          isOpenAll: true,
          bankerSeat: banker.seatIndex,
          targetSeat: -1,
          bankerWon: lostCount === 0,
          netDelta,
          wonCount,
          lostCount,
          totalTargets: targets.length,
          amount: Math.abs(netDelta),
          triggered235: any235,
          redealt,
          bankerHandName,
          targetHandName: `胜${wonCount}负${lostCount}`,
          bankerCards,
          targetCards: [],
          bankerWild,
          targetWild: null,
        };

        if (endedReason) {
          this._finishDreamHand(endedReason);
          return this.state;
        }

        this.state.turnSeat = banker.seatIndex;
        this.state.lastEvent = {
          type: "tuolaji_open",
          ...this.state.lastDuel,
          deckRemaining: this.state.deck.length,
        };
        const signStr = netDelta >= 0 ? `+${netDelta}` : `-${Math.abs(netDelta)}`;
        this.state.message = `${any235 ? "（25 反杀！）" : ""}${banker.nickname} 通开 ${targets.length} 家：胜${wonCount}负${lostCount}（${signStr}），存活方已补发新牌`;
        return this.state;
      }

      if (act !== "open") {
        throw new EngineError("INVALID_ACTION", "开牌阶段仅可执行 open 或 open_all 动作");
      }
      if (player.seatIndex !== this.state.bankerSeat) {
        throw new EngineError("NOT_YOUR_TURN", "只有庄家可以执行开牌");
      }
      const rawTarget = obj.targetSeat !== undefined ? obj.targetSeat : payloadOrValue;
      const targetSeat = Number(rawTarget);
      const target = this.getPlayerBySeat(targetSeat);
      if (
        !target ||
        target.seatIndex === player.seatIndex ||
        target.sittingOut ||
        target.left ||
        target.defeated
      ) {
        throw new EngineError("INVALID_TARGET", "无效的开牌目标");
      }

      const banker = player;
      const bankerEval = banker.handEval;
      const targetEval = target.handEval;
      const triggered235 =
        (bankerEval.rank === 5 && targetEval.is235) ||
        (targetEval.rank === 5 && bankerEval.is235);
      const cmp = compareTuolajiHands(bankerEval, targetEval);
      const bankerWon = cmp >= 0;
      if (triggered235) {
        if (!Array.isArray(this.state.handSpecialEvents)) this.state.handSpecialEvents = [];
        const killer = bankerWon ? banker : target;
        this.state.handSpecialEvents.push({
          type: "235_kill",
          playerId: killer.playerId,
          seatIndex: killer.seatIndex,
        });
      }

      // 记录决斗前快照（防止补牌后丢失当次对决牌面）
      const bankerHandName = bankerEval.name;
      const targetHandName = targetEval.name;
      const bankerCards = banker.cards.map((c) => ({ ...c }));
      const targetCards = target.cards.map((c) => ({ ...c }));
      const bankerWild = { ...bankerEval.wildCard };
      const targetWild = { ...targetEval.wildCard };

      const stake = this.baseBet * target.betMult;
      let amount = 0;
      let redealt = false;
      this.state.duelCount += 1;

      if (bankerWon) {
        amount = Math.min(target.chips, stake);
        target.chips -= amount;
        banker.chips += amount;
        target.deltaChips -= amount;
        banker.deltaChips += amount;
        banker.wonAmount += amount;
        banker.winsCount += 1;
        target.defeated = true;
        target.lastAction = `被通杀 -${amount}`;
        target.actionText = `被通杀 -${amount}`;
        banker.lastAction = `开牌胜 ${target.nickname} +${amount}`;
        banker.actionText = actionTextOverride || banker.lastAction;
      } else {
        amount = Math.min(banker.chips, stake);
        banker.chips -= amount;
        target.chips += amount;
        banker.deltaChips -= amount;
        target.deltaChips += amount;
        target.wonAmount += amount;
        target.lastAction = `反杀庄家 +${amount}`;
        target.actionText = `反杀庄家 +${amount}`;
        banker.lastAction = `开牌负 ${target.nickname} -${amount}`;
        banker.actionText = actionTextOverride || banker.lastAction;
      }

      if (speech) banker.bubble = speech;

      // 先判定结束条件或补牌
      let endedReason = "";
      if (bankerWon) {
        if (this._dreamAliveTargets().length === 0) {
          endedReason = "all_cleared";
        }
      } else {
        if (banker.chips <= 0) {
          endedReason = "banker_busted";
        } else if (this.state.deck.length < 4) {
          endedReason = "deck_exhausted";
        } else {
          // 闲家胜且未结束：双方各补发 2 张全新真牌并重算万能牌
          banker.cards = sortTuolajiCards([this.state.deck.pop(), this.state.deck.pop()]);
          banker.handEval = evaluateDreamHand(banker.cards);
          target.cards = sortTuolajiCards([this.state.deck.pop(), this.state.deck.pop()]);
          target.handEval = evaluateDreamHand(target.cards);
          redealt = true;
        }
      }

      this.state.lastDuel = {
        bankerSeat: banker.seatIndex,
        targetSeat: target.seatIndex,
        bankerWon,
        amount,
        triggered235,
        redealt,
        bankerHandName,
        targetHandName,
        bankerCards,
        targetCards,
        bankerWild,
        targetWild,
      };

      if (endedReason) {
        this._finishDreamHand(endedReason);
        return this.state;
      }

      this.state.turnSeat = banker.seatIndex;
      this.state.lastEvent = {
        type: "tuolaji_open",
        ...this.state.lastDuel,
        deckRemaining: this.state.deck.length,
      };
      const tag235 = triggered235 ? "（25 反杀豹子！）" : "";
      this.state.message = bankerWon
        ? `${banker.nickname} 击败 ${target.nickname} +${amount}${tag235}，请继续选人开牌`
        : `${target.nickname} 反杀庄家 +${amount}${tag235}，双方已补发新牌`;
      return this.state;
    }

    throw new EngineError("INVALID_PHASE", "当前阶段不能执行梦幻拖拉机动作");
  }

  // ==================== 标准拖拉机模式内部辅助 ====================

  _activePlayers() {
    return this.state.players.filter((p) => !p.sittingOut && !p.folded && !p.eliminated);
  }

  _bettingPlayers() {
    return this._activePlayers().filter((p) => !p.allIn);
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

  _startClassicHand() {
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
      throw new EngineError("INVALID_DECK", "标准拖拉机牌堆不足");
    }

    this.state.handNo += 1;
    this.state.dealerSeat = this._nextDealerSeat();
    this.state.currentStake = this.baseBet;
    this.state.pot = 0;
    this.state.roundNo = 1;
    this.state.revealAll = false;
    this.state.lastCompare = null;
    this.state.actedSeatsThisRound = new Set();
    this.state.handSpecialEvents = [];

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
      p.cards = sortTuolajiCards(p.cards);
      p.handEval = evaluateTuolajiHand(p.cards);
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
      gameType: "tuolaji",
      tuolajiMode: "classic",
      handNo: this.state.handNo,
      dealerSeat: this.state.dealerSeat,
      pot: this.state.pot,
    };

    const canBet = this._bettingPlayers();
    if (canBet.length <= 1) {
      this._finishClassicHand("showdown");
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
      this._finishClassicHand("last_standing");
      return true;
    }
    const betters = this._bettingPlayers();
    if (betters.length <= 1) {
      this._finishClassicHand("showdown");
      return true;
    }
    const allActed = betters.every((p) => this.state.actedSeatsThisRound.has(p.seatIndex));
    if (allActed) {
      this.state.roundNo += 1;
      this.state.actedSeatsThisRound.clear();
      if (this.state.roundNo > this.state.maxRounds) {
        this._finishClassicHand("max_rounds");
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
      this._finishClassicHand("showdown");
      return;
    }
    this.state.turnSeat = nextSeat;
    const nextP = this.getPlayerBySeat(nextSeat);
    this.state.message = `第 ${this.state.roundNo} 轮 · 轮到 ${nextP.nickname}（单注 ${this.state.currentStake}）`;
  }

  _applyClassicAction(player, act, obj, payloadOrValue, speech, actionTextOverride) {
    if (this.state.phase !== "betting") {
      throw new EngineError("INVALID_PHASE", "当前阶段不能执行拖拉机动作");
    }
    if (player.sittingOut || player.folded || player.eliminated) {
      throw new EngineError("INVALID_STATE", "当前状态无法行动");
    }

    if (act === "look") {
      if (player.hasLooked) {
        throw new EngineError("ALREADY_LOOKED", "你已经看过牌了");
      }
      player.hasLooked = true;
      player.lastAction = "看牌";
      player.actionText = actionTextOverride || "看牌";
      if (speech) player.bubble = speech;
      this.state.lastEvent = {
        type: "tuolaji_look",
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
      throw new EngineError("INVALID_STATE", "当前状态无法行动");
    }

    if (act === "call") {
      const mult = player.hasLooked ? 2 : 1;
      const desiredCost = this.state.currentStake * mult;
      const paid = this._pay(player, desiredCost);
      player.lastAction = player.allIn
        ? `全下 ${paid}`
        : `${player.hasLooked ? "明跟" : "闷跟"} ${paid}`;
      player.actionText = actionTextOverride || player.lastAction;
      if (speech) player.bubble = speech;
      this.state.actedSeatsThisRound.add(player.seatIndex);
      this.state.lastEvent = {
        type: "tuolaji_call",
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
        throw new EngineError(
          "INVALID_STAKE",
          `加注单注必须满足 ${this.state.currentStake} < stake <= ${this.state.maxStake}`
        );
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
        type: "tuolaji_raise",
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
      const cmp = compareTuolajiHands(player.handEval, target.handEval);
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
      player.lastAction = challengerWon
        ? `比牌胜 ${target.nickname}`
        : `比牌负 ${target.nickname}`;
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
        type: "tuolaji_compare",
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
        type: "tuolaji_fold",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        actionText: player.actionText,
      };
      this._advanceTurnAfterAction(player.seatIndex);
      return this.state;
    }

    throw new EngineError("INVALID_ACTION", `不支持的拖拉机动作: ${act}`);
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

      let winners = [eligible[0]];
      for (let i = 1; i < eligible.length; i++) {
        const cand = eligible[i];
        const cmp = compareTuolajiHands(cand.handEval, winners[0].handEval);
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

  _finishClassicHand(reason) {
    const contenders = this._activePlayers();
    const payouts = new Map();

    if (contenders.length === 1) {
      payouts.set(contenders[0].playerId, this.state.pot);
    } else if (contenders.length > 1) {
      const sp = this._distributeSidePots(contenders);
      for (const [id, amt] of sp.entries()) payouts.set(id, amt);
    } else {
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
        p.actionText =
          p.deltaChips >= 0
            ? `+${p.deltaChips} (${p.handEval ? p.handEval.name : "赢"})`
            : `回收 ${won}`;
        wonList.push({ playerId: p.playerId, seatIndex: p.seatIndex, amount: won });
      } else if (p.totalBet > 0) {
        p.actionText = `-${p.totalBet}`;
      }
    }

    this.state.pot = 0;
    this.state.phase = "ended";
    this.state.turnSeat = -1;
    this.state.revealAll = true;

    const topWinner =
      contenders.length > 0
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
      gameType: "tuolaji",
      tuolajiMode: "classic",
      reason,
      winners: wonList,
      lastCompare: this.state.lastCompare,
    };
  }

  // ==================== 公共接口 ====================

  startHand() {
    if (this.state.phase !== "idle" && this.state.phase !== "ended") {
      throw new EngineError("HAND_IN_PROGRESS", "当前牌局尚未结束");
    }
    return this.tuolajiMode === "dream" ? this._startDreamHand() : this._startClassicHand();
  }

  markPlayerLeft(playerId) {
    const player = this.getPlayerById(playerId);
    if (!player) return this.state;

    if (this.tuolajiMode === "dream") {
      player.left = true;
      if (this.state.phase === "idle" || this.state.phase === "ended") {
        player.sittingOut = true;
        return this.state;
      }

      if (player.seatIndex === this.state.bankerSeat) {
        // 庄家离桌：转为 AI 代管直至本局结束
        player.isAI = true;
        player.autoManaged = true;
        player.actionText = player.actionText || "离桌由 AI 代管";
        this.state.lastEvent = {
          type: "tuolaji_banker_ai_takeover",
          playerId: player.playerId,
          seatIndex: player.seatIndex,
        };
        return this.state;
      }

      // 闲家离桌：直接标记击败出局
      player.sittingOut = true;
      player.defeated = true;
      player.actionText = "离桌出局";
      player.lastAction = "离桌出局";
      this.state.lastEvent = {
        type: "tuolaji_leave",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        actionText: "离桌出局",
      };

      const alive = this._dreamAliveTargets();
      if (alive.length === 0) {
        this._finishDreamHand("all_cleared");
        return this.state;
      }
      if (this.state.phase === "betting" && alive.every((p) => p.betMult > 0)) {
        this.state.phase = "opening";
        this.state.turnSeat = this.state.bankerSeat;
        const banker = this.getPlayerBySeat(this.state.bankerSeat);
        this.state.message = `全员下注完毕 · 轮到庄家 ${banker.nickname} 选人开牌`;
      }
      return this.state;
    }

    // 标准拖拉机离桌：弃牌并推进回合
    player.left = true;
    player.sittingOut = true;
    if (this.state.phase === "betting" && !player.folded && !player.eliminated) {
      player.folded = true;
      player.actionText = "离桌弃牌";
      player.lastAction = "离桌弃牌";
      this.state.lastEvent = {
        type: "tuolaji_fold",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        actionText: "离桌弃牌",
      };

      const survivors = this._activePlayers();
      if (survivors.length <= 1) {
        this._finishClassicHand("last_standing");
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

  getLegalActions(playerId) {
    const player = this.getPlayerById(playerId);

    if (this.tuolajiMode === "dream") {
      const isBanker = Boolean(player && player.seatIndex === this.state.bankerSeat);
      const base = {
        isMyTurn: false,
        phase: this.state.phase,
        tuolajiMode: "dream",
        isBanker,
        canBet: false,
        betOptions: [...BET_MULT_OPTIONS],
        canOpen: false,
        canOpenAll: false,
        openTargets: [],
      };
      if (!player) return base;

      if (this.state.phase === "betting") {
        const canBet =
          !isBanker &&
          !player.sittingOut &&
          !player.left &&
          !player.defeated &&
          player.betMult <= 0;
        return {
          ...base,
          isMyTurn: canBet,
          canBet,
        };
      }

      if (this.state.phase === "opening") {
        const openTargets = isBanker
          ? this._dreamAliveTargets().map((p) => p.seatIndex)
          : [];
        const canOpen = isBanker && openTargets.length > 0;
        const canOpenAll = isBanker && openTargets.length >= 2;
        return {
          ...base,
          isMyTurn: canOpen,
          canOpen,
          canOpenAll,
          openTargets,
        };
      }

      return base;
    }

    // 标准拖拉机
    const empty = {
      isMyTurn: false,
      phase: this.state.phase,
      tuolajiMode: "classic",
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
      tuolajiMode: "classic",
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

  applyAction(playerId, action, payloadOrValue = null, speech = "", actionTextOverride = "") {
    const player = this.getPlayerById(playerId);
    if (!player) throw new EngineError("PLAYER_NOT_FOUND", "玩家不在牌桌中");
    const act = String(action || "").toLowerCase();
    const obj = payloadOrValue !== null && typeof payloadOrValue === "object" ? payloadOrValue : {};

    if (this.tuolajiMode === "dream") {
      return this._applyDreamAction(player, act, obj, payloadOrValue, speech, actionTextOverride);
    }
    return this._applyClassicAction(player, act, obj, payloadOrValue, speech, actionTextOverride);
  }

  getViewForPlayer(viewerPlayerId) {
    const viewer = this.getPlayerById(viewerPlayerId);
    const legalActions = this.getLegalActions(viewerPlayerId);

    if (this.tuolajiMode === "dream") {
      return {
        gameType: "tuolaji",
        tuolajiMode: "dream",
        handNo: this.state.handNo,
        phase: this.state.phase,
        baseBet: this.state.baseBet,
        bankerSeat: this.state.bankerSeat,
        nextBankerSeat: this.state.nextBankerSeat,
        deckRemaining: this.state.deck.length,
        duelCount: this.state.duelCount,
        endReason: this.state.endReason,
        lastDuel: this.state.lastDuel ? { ...this.state.lastDuel } : null,
        revealAll: this.state.revealAll,
        runout: false,
        message: this.state.message,
        lastEvent: this.state.lastEvent,
        turnSeat: this.state.turnSeat,
        turnDeadlineTs: null,
        turnTimeoutSec: this.turnTimeoutSec,
        myPlayerId: viewer ? viewer.playerId : null,
        mySeatIndex: viewer ? viewer.seatIndex : -1,
        legalActions,
        seats: this.state.players.map((p) => {
          // 对手存活且未全摊牌时隐藏手牌、牌型与万能牌
          const canSeeCards =
            p.playerId === viewerPlayerId || this.state.revealAll || p.defeated;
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
            isBanker: p.isBanker,
            betMult: p.betMult,
            defeated: p.defeated,
            winsCount: p.winsCount,
            actionText: p.actionText,
            handName: canSeeCards && p.handEval ? p.handEval.name : "",
            handRank: canSeeCards && p.handEval ? p.handEval.rank : -1,
            is235: Boolean(canSeeCards && p.handEval && p.handEval.is235),
            wildCard:
              canSeeCards && p.handEval && p.handEval.wildCard
                ? { ...p.handEval.wildCard }
                : null,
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

    return {
      gameType: "tuolaji",
      tuolajiMode: "classic",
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
          is235: Boolean(canSeeCards && p.handEval && p.handEval.is235),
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
  BET_MULT_OPTIONS,
  VALID_TUOLAJI_MODES,
  DREAM_NATIVE_WILDS,
  isNativeWildCard,
  createTuolajiDeck,
  createDreamTuolajiDeck,
  sortTuolajiCards,
  evaluateTuolajiHand,
  evaluateDreamHand,
  compareTuolajiHands,
  compareTuolajiHandsNormal,
  decideTuolajiAI,
  TuolajiEngine,
};
