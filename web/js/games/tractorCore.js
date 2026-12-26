/**
 * 拖拉机（双升 / 升级 4人2v2）纯前端 ESM 核心引擎（v2.3）
 *
 * 与服务端 Node.js / Android Kotlin 端保持 100% 一致的 108 张牌 ID（d1_♠A / d2_♠A / d1_BJ / d2_SJ）、
 * 跳过级牌连续权值、副级牌对+主级牌对+小王对+大王对拖拉机链、严格跟牌与毙牌/超毙、
 * 末墩抠底倍数（2/4/min(8,2^k)）、80分升级与零和筹码结算。
 */

const TRC_SUITS = [
  { symbol: "♠", color: "black", order: 4 },
  { symbol: "♥", color: "red", order: 3 },
  { symbol: "♣", color: "black", order: 2 },
  { symbol: "♦", color: "red", order: 1 },
];

const SUIT_ORDER = {
  "👑": 6,
  "🃏": 5,
  "♠": 4,
  "♥": 3,
  "♣": 2,
  "♦": 1,
};

const TRC_RANKS = [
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

export const TRC_LEVEL_LABELS = {
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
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

export function createTractorDeck(randInt = randomInt) {
  const deck = [];
  for (const deckNo of [1, 2]) {
    for (const s of TRC_SUITS) {
      for (const r of TRC_RANKS) {
        deck.push({
          id: `d${deckNo}_${s.symbol}${r.label}`,
          deckNo,
          suit: s.symbol,
          color: s.color,
          label: r.label,
          value: r.value,
          isJoker: false,
        });
      }
    }
    deck.push({
      id: `d${deckNo}_SJ`,
      deckNo,
      suit: "🃏",
      color: "black",
      label: "小王",
      value: 16,
      isJoker: true,
    });
    deck.push({
      id: `d${deckNo}_BJ`,
      deckNo,
      suit: "👑",
      color: "red",
      label: "大王",
      value: 17,
      isJoker: true,
    });
  }
  return shuffleCards(deck, randInt);
}

export function getTractorCardPoints(card) {
  if (!card) return 0;
  if (card.value === 5) return 5;
  if (card.value === 10 || card.value === 13) return 10;
  return 0;
}

function isNoTrump(trumpSuit) {
  return !trumpSuit || trumpSuit === "NT";
}

export function isTractorTrump(card, levelRank, trumpSuit) {
  if (!card) return false;
  if (card.isJoker || card.value === 16 || card.value === 17) return true;
  if (card.value === levelRank) return true;
  if (!isNoTrump(trumpSuit) && card.suit === trumpSuit) return true;
  return false;
}

function getCardGroup(card, levelRank, trumpSuit) {
  return isTractorTrump(card, levelRank, trumpSuit) ? "TRUMP" : card.suit;
}

/**
 * 连续权值表（跳过 levelRank，使拖拉机连对可严格用相邻整数 power+1 判定）：
 * - 副牌：1..12（跳过 levelRank）
 * - 自然主花色牌：101..112（跳过 levelRank）
 * - 副级牌：113
 * - 主级牌（有主时）：114；小王：115（无主时 114）；大王：116（无主时 115）
 *   从而「主A对 -> 副级牌对 -> 主级牌对 -> 小王对 -> 大王对」完全连续！
 */
export function getTractorCardPower(card, levelRank, trumpSuit) {
  if (!card) return 0;
  const nt = isNoTrump(trumpSuit);
  if (card.value === 17) return nt ? 115 : 116;
  if (card.value === 16) return nt ? 114 : 115;
  if (card.value === levelRank) {
    if (!nt && card.suit === trumpSuit) return 114;
    return 113;
  }

  // 非王非级牌：2..14 跳过 levelRank 后映射到 1..12
  const idx = card.value < levelRank ? card.value - 1 : card.value - 2;
  if (!nt && card.suit === trumpSuit) {
    return 100 + idx;
  }
  return idx;
}

export function sortTractorCards(cards, levelRank = 2, trumpSuit = null) {
  return [...cards].sort((a, b) => {
    const ta = isTractorTrump(a, levelRank, trumpSuit) ? 1 : 0;
    const tb = isTractorTrump(b, levelRank, trumpSuit) ? 1 : 0;
    if (ta !== tb) return tb - ta;
    if (ta === 0 && a.suit !== b.suit) {
      return (SUIT_ORDER[b.suit] || 0) - (SUIT_ORDER[a.suit] || 0);
    }
    const pa = getTractorCardPower(a, levelRank, trumpSuit);
    const pb = getTractorCardPower(b, levelRank, trumpSuit);
    if (pa !== pb) return pb - pa;
    if (a.suit !== b.suit) return (SUIT_ORDER[b.suit] || 0) - (SUIT_ORDER[a.suit] || 0);
    return (a.deckNo || 1) - (b.deckNo || 1);
  });
}

function pairKey(card) {
  return `${card.suit}|${card.value}`;
}

function extractExactPairs(cards, levelRank, trumpSuit) {
  const byKey = new Map();
  for (const c of cards) {
    const k = pairKey(c);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(c);
  }
  const pairs = [];
  for (const [key, list] of byKey.entries()) {
    if (list.length >= 2) {
      pairs.push({
        key,
        cards: [list[0], list[1]],
        power: getTractorCardPower(list[0], levelRank, trumpSuit),
        suit: list[0].suit,
        value: list[0].value,
      });
    }
  }
  pairs.sort((a, b) => a.power - b.power || (SUIT_ORDER[a.suit] || 0) - (SUIT_ORDER[b.suit] || 0));
  return pairs;
}

function findLongestConsecutiveChain(pairs, needLen) {
  if (pairs.length < needLen || needLen < 2) return null;
  // 按 power 去重（每阶保留一对即可，因为拖拉机需严格递增不同阶）
  const byPower = new Map();
  for (const p of pairs) {
    if (!byPower.has(p.power)) byPower.set(p.power, p);
  }
  const powers = Array.from(byPower.keys()).sort((a, b) => a - b);
  let run = [];
  let best = null;
  for (let i = 0; i < powers.length; i++) {
    if (i === 0 || powers[i] === powers[i - 1] + 1) {
      run.push(byPower.get(powers[i]));
    } else {
      run = [byPower.get(powers[i])];
    }
    if (run.length >= needLen) {
      const slice = run.slice(run.length - needLen);
      if (!best || slice[slice.length - 1].power > best[best.length - 1].power) {
        best = slice;
      }
    }
  }
  return best;
}

function findTractorOfLength(cards, needPairs, levelRank, trumpSuit) {
  const pairs = extractExactPairs(cards, levelRank, trumpSuit);
  return findLongestConsecutiveChain(pairs, needPairs);
}

/**
 * 识别拖拉机合法首出牌型：单张(single)、对子(pair)、拖拉机连对(tractor)
 */
export function classifyTractorPlay(cards, levelRank = 2, trumpSuit = null) {
  if (!Array.isArray(cards) || cards.length === 0) return null;
  const n = cards.length;
  const firstGroup = getCardGroup(cards[0], levelRank, trumpSuit);
  for (let i = 1; i < n; i++) {
    if (getCardGroup(cards[i], levelRank, trumpSuit) !== firstGroup) {
      return null;
    }
  }
  const isTrump = firstGroup === "TRUMP";

  if (n === 1) {
    const p = getTractorCardPower(cards[0], levelRank, trumpSuit);
    return {
      type: "single",
      suitGroup: firstGroup,
      isTrump,
      count: 1,
      pairCount: 0,
      topPower: p,
      powers: [p],
    };
  }

  if (n === 2) {
    if (pairKey(cards[0]) !== pairKey(cards[1])) return null;
    const p = getTractorCardPower(cards[0], levelRank, trumpSuit);
    return {
      type: "pair",
      suitGroup: firstGroup,
      isTrump,
      count: 2,
      pairCount: 1,
      topPower: p,
      powers: [p],
    };
  }

  if (n >= 4 && n % 2 === 0) {
    const byKey = new Map();
    for (const c of cards) {
      const k = pairKey(c);
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(c);
    }
    const pairPowers = [];
    for (const list of byKey.values()) {
      if (list.length !== 2) return null;
      pairPowers.push(getTractorCardPower(list[0], levelRank, trumpSuit));
    }
    pairPowers.sort((a, b) => a - b);
    // 严格相邻且不重复（例如 副级牌对+主级牌对+小王对+大王对）
    for (let i = 1; i < pairPowers.length; i++) {
      if (pairPowers[i] !== pairPowers[i - 1] + 1) return null;
    }
    return {
      type: "tractor",
      suitGroup: firstGroup,
      isTrump,
      count: n,
      pairCount: n / 2,
      topPower: pairPowers[pairPowers.length - 1],
      powers: pairPowers,
    };
  }

  return null;
}

/**
 * 严格跟牌规则校验
 * 返回 { valid: boolean, reason: string }
 */
export function validateTractorFollow(selectedCards, handCards, leadPlay, levelRank = 2, trumpSuit = null) {
  if (!Array.isArray(selectedCards) || selectedCards.length === 0) {
    return { valid: false, reason: "请选择要出的牌" };
  }
  if (!leadPlay) {
    const cls = classifyTractorPlay(selectedCards, levelRank, trumpSuit);
    return cls
      ? { valid: true, reason: "" }
      : { valid: false, reason: "首出仅支持同门单张、对子或连对拖拉机" };
  }

  if (selectedCards.length !== leadPlay.count) {
    return { valid: false, reason: `必须出 ${leadPlay.count} 张牌` };
  }

  const handMap = new Map((handCards || []).map((c) => [c.id, c]));
  const seen = new Set();
  for (const c of selectedCards) {
    if (!c || !handMap.has(c.id) || seen.has(c.id)) {
      return { valid: false, reason: "所选卡牌不在手牌中或有重复" };
    }
    seen.add(c.id);
  }

  const leadGroup = leadPlay.suitGroup;
  const handInGroup = (handCards || []).filter((c) => getCardGroup(c, levelRank, trumpSuit) === leadGroup);
  const selInGroup = selectedCards.filter((c) => getCardGroup(c, levelRank, trumpSuit) === leadGroup);
  const mustGroupCount = Math.min(leadPlay.count, handInGroup.length);

  if (selInGroup.length < mustGroupCount) {
    const groupLabel = leadGroup === "TRUMP" ? "主牌" : `${leadGroup}花色`;
    return { valid: false, reason: `必须先跟 ${mustGroupCount} 张${groupLabel}` };
  }

  if (leadPlay.type === "pair" && mustGroupCount >= 2) {
    const handPairs = extractExactPairs(handInGroup, levelRank, trumpSuit);
    const selPairs = extractExactPairs(selInGroup, levelRank, trumpSuit);
    if (handPairs.length > 0 && selPairs.length < 1) {
      return { valid: false, reason: "同门有对子时必须先跟对子" };
    }
  }

  if (leadPlay.type === "tractor") {
    const needPairs = leadPlay.pairCount;
    const handPairs = extractExactPairs(handInGroup, levelRank, trumpSuit);
    const selPairs = extractExactPairs(selInGroup, levelRank, trumpSuit);
    const maxUsablePairs = Math.min(needPairs, Math.floor(mustGroupCount / 2), handPairs.length);

    if (maxUsablePairs > 0 && selPairs.length < maxUsablePairs) {
      return { valid: false, reason: `同门有对子时必须至少跟 ${maxUsablePairs} 对` };
    }
    if (mustGroupCount === leadPlay.count) {
      const handTractor = findTractorOfLength(handInGroup, needPairs, levelRank, trumpSuit);
      if (handTractor) {
        const selCls = classifyTractorPlay(selInGroup, levelRank, trumpSuit);
        if (!selCls || selCls.type !== "tractor" || selCls.pairCount !== needPairs) {
          return { valid: false, reason: `同门有 ${needPairs} 连拖拉机时必须跟拖拉机` };
        }
      }
    }
  }

  return { valid: true, reason: "" };
}

function compareTrickEntry(candCards, bestEntry, leadPlay, levelRank, trumpSuit) {
  const candCls = classifyTractorPlay(candCards, levelRank, trumpSuit);
  if (!candCls) return false;
  if (candCls.type !== leadPlay.type || candCls.count !== leadPlay.count) return false;

  const isLeadGroup = candCls.suitGroup === leadPlay.suitGroup;
  const isTrump = candCls.isTrump;
  if (!isLeadGroup && !isTrump) return false;

  const bestCls = bestEntry.play;
  if (bestCls.isTrump) {
    return isTrump && candCls.topPower > bestCls.topPower;
  }
  if (isTrump) return true; // 毙牌
  return isLeadGroup && candCls.topPower > bestCls.topPower;
}

function resolveTrickWinner(trickEntries, leadPlay, levelRank, trumpSuit) {
  let best = trickEntries[0];
  for (let i = 1; i < trickEntries.length; i++) {
    const entry = trickEntries[i];
    if (compareTrickEntry(entry.cards, best, leadPlay, levelRank, trumpSuit)) {
      best = entry;
    }
  }
  return best;
}

function pickLowestCards(cards, count, levelRank, trumpSuit, avoidPoints = true) {
  const sorted = [...cards].sort((a, b) => {
    const pa = avoidPoints ? getTractorCardPoints(a) : 0;
    const pb = avoidPoints ? getTractorCardPoints(b) : 0;
    if (pa !== pb) return pa - pb;
    return getTractorCardPower(a, levelRank, trumpSuit) - getTractorCardPower(b, levelRank, trumpSuit);
  });
  return sorted.slice(0, count);
}

/**
 * 智能提示出牌（返回卡牌 ID 数组）
 */
export function findTractorHint(handCards, leadPlay, levelRank = 2, trumpSuit = null) {
  if (!Array.isArray(handCards) || handCards.length === 0) return [];
  const sorted = sortTractorCards(handCards, levelRank, trumpSuit);

  if (!leadPlay) {
    // 优先找副牌拖拉机，其次副牌对子，再找低分非主单张
    const nonTrump = sorted.filter((c) => !isTractorTrump(c, levelRank, trumpSuit));
    const pool = nonTrump.length > 0 ? nonTrump : sorted;
    const groups = new Map();
    for (const c of pool) {
      const g = getCardGroup(c, levelRank, trumpSuit);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(c);
    }
    for (const list of groups.values()) {
      const tr = findTractorOfLength(list, 2, levelRank, trumpSuit);
      if (tr) return [...tr[0].cards, ...tr[1].cards].map((c) => c.id);
    }
    for (const list of groups.values()) {
      const pairs = extractExactPairs(list, levelRank, trumpSuit);
      if (pairs.length > 0) return pairs[0].cards.map((c) => c.id);
    }
    const low = pickLowestCards(pool, 1, levelRank, trumpSuit, true);
    return low.map((c) => c.id);
  }

  const leadGroup = leadPlay.suitGroup;
  const handInGroup = sorted.filter((c) => getCardGroup(c, levelRank, trumpSuit) === leadGroup);
  const picked = [];

  if (handInGroup.length >= leadPlay.count) {
    if (leadPlay.type === "single") {
      const win = [...handInGroup]
        .sort((a, b) => getTractorCardPower(a, levelRank, trumpSuit) - getTractorCardPower(b, levelRank, trumpSuit))
        .find((c) => getTractorCardPower(c, levelRank, trumpSuit) > leadPlay.topPower);
      return [win ? win.id : pickLowestCards(handInGroup, 1, levelRank, trumpSuit, false)[0].id];
    }
    if (leadPlay.type === "pair") {
      const pairs = extractExactPairs(handInGroup, levelRank, trumpSuit);
      if (pairs.length > 0) {
        const winPair = pairs.find((p) => p.power > leadPlay.topPower) || pairs[0];
        return winPair.cards.map((c) => c.id);
      }
      return pickLowestCards(handInGroup, 2, levelRank, trumpSuit, true).map((c) => c.id);
    }
    if (leadPlay.type === "tractor") {
      const tr = findTractorOfLength(handInGroup, leadPlay.pairCount, levelRank, trumpSuit);
      if (tr) {
        return tr.flatMap((p) => p.cards).map((c) => c.id);
      }
      const pairs = extractExactPairs(handInGroup, levelRank, trumpSuit);
      const chosenIds = new Set();
      for (const p of pairs) {
        if (picked.length + 2 > leadPlay.count) break;
        for (const c of p.cards) {
          picked.push(c);
          chosenIds.add(c.id);
        }
      }
      const rest = pickLowestCards(
        handInGroup.filter((c) => !chosenIds.has(c.id)),
        leadPlay.count - picked.length,
        levelRank,
        trumpSuit,
        true
      );
      return [...picked, ...rest].map((c) => c.id);
    }
  }

  // 同门不足：先全部打完同门，剩余垫最低副牌（如是单张/对子缺门优先可尝试用主牌兜底）
  const usedIds = new Set();
  for (const c of handInGroup) {
    picked.push(c);
    usedIds.add(c.id);
  }
  const remain = leadPlay.count - picked.length;
  const others = sorted.filter((c) => !usedIds.has(c.id));
  const nonTrumpOthers = others.filter((c) => !isTractorTrump(c, levelRank, trumpSuit));
  const dumpPool = nonTrumpOthers.length >= remain ? nonTrumpOthers : others;
  const dumps = pickLowestCards(dumpPool, remain, levelRank, trumpSuit, true);
  return [...picked, ...dumps].map((c) => c.id);
}

/**
 * 庄家智能埋底 8 张牌：尽量避开主牌、对子与分牌，优先埋孤张低副牌
 */
export function chooseTractorBury(cards33, levelRank = 2, trumpSuit = null, count = 8) {
  if (!Array.isArray(cards33) || cards33.length <= count) {
    return (cards33 || []).map((c) => c.id);
  }
  const keyCounts = new Map();
  const suitCounts = new Map();
  for (const c of cards33) {
    const k = pairKey(c);
    keyCounts.set(k, (keyCounts.get(k) || 0) + 1);
    if (!isTractorTrump(c, levelRank, trumpSuit)) {
      suitCounts.set(c.suit, (suitCounts.get(c.suit) || 0) + 1);
    }
  }

  const scored = cards33.map((c) => {
    const isT = isTractorTrump(c, levelRank, trumpSuit);
    const pts = getTractorCardPoints(c);
    const isPair = (keyCounts.get(pairKey(c)) || 0) >= 2;
    const suitLen = isT ? 99 : suitCounts.get(c.suit) || 1;
    const power = getTractorCardPower(c, levelRank, trumpSuit);
    // 分数越低越适合埋底
    let buryCost = power;
    if (isT) buryCost += 200;
    if (isPair) buryCost += 80;
    if (pts > 0) buryCost += pts * 12;
    buryCost += suitLen * 6;
    return { card: c, buryCost };
  });

  scored.sort((a, b) => a.buryCost - b.buryCost);
  return scored.slice(0, count).map((x) => x.card.id);
}

/**
 * 拖拉机智能 AI 决策
 */
export function decideTractorAI(state, aiPlayer, legal) {
  if (!legal || !legal.isMyTurn) return { action: "pass", speech: "" };

  if (state.phase === "calling") {
    const callable = legal.callableSuits || [];
    if (callable.length > 0) {
      // 选自己手牌里张数最多的可亮花色
      let bestSuit = callable[0];
      let bestCnt = -1;
      for (const s of callable) {
        const cnt = aiPlayer.cards.filter((c) => c.suit === s).length;
        if (cnt > bestCnt) {
          bestCnt = cnt;
          bestSuit = s;
        }
      }
      if (bestCnt >= 5 || Math.random() < 0.65) {
        return { action: "call", suit: bestSuit, speech: `亮主 ${bestSuit}！` };
      }
    }
    return { action: "pass", speech: "不亮。" };
  }

  if (state.phase === "burying") {
    const buryIds = chooseTractorBury(aiPlayer.cards, state.levelRank, state.trumpSuit, 8);
    return { action: "bury", cardIds: buryIds, speech: "埋好底牌了。" };
  }

  // playing
  const hintIds = findTractorHint(aiPlayer.cards, state.leadPlay, state.levelRank, state.trumpSuit);
  if (hintIds.length > 0) {
    return { action: "play", cardIds: hintIds, speech: "" };
  }
  return {
    action: "play",
    cardIds: aiPlayer.cards.slice(0, state.leadPlay ? state.leadPlay.count : 1).map((c) => c.id),
    speech: "",
  };
}

const OFFLINE_TRC_PLAYERS = [
  { playerId: "ai_1", seatIndex: 1, nickname: "东家 · 柳青", avatar: "🎋", isAI: true },
  { playerId: "ai_2", seatIndex: 2, nickname: "对家 · 老周", avatar: "🍵", isAI: true },
  { playerId: "ai_3", seatIndex: 3, nickname: "西家 · 阿福", avatar: "🏮", isAI: true },
];

export class OfflineTractorEngine {
  constructor(options = {}) {
    this.baseBet = Math.max(1, Math.trunc(options.baseBet || 10));
    this.startingChips = Math.max(this.baseBet * 20, Math.trunc(options.startingChips || 1000));
    this.deckFactory = options.deckFactory || (() => createTractorDeck());
    this.humanPlayerId = options.humanPlayerId || "you";
    this.humanNickname = options.humanNickname || "你";
    this.humanAvatar = options.humanAvatar || "🤠";
    this.reset();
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
      ...OFFLINE_TRC_PLAYERS,
    ];

    this.state = {
      gameType: "tractor",
      handNo: 0,
      phase: "idle", // idle | calling | burying | playing | ended
      baseBet: this.baseBet,
      teamLevels: [2, 2],
      levelRank: 2,
      trumpSuit: null, // null | "♠" | "♥" | "♣" | "♦" | "NT"
      callerSeat: -1,
      callTurns: 0,
      bankerSeat: 0,
      bankerTeam: 0,
      defenderTeam: 1,
      defenderPoints: 0,
      kittyCards: [],
      kittyPoints: 0,
      kittyMultiplier: 1,
      trickNo: 0,
      currentTrick: [],
      lastTrick: null,
      leadPlay: null,
      turnSeat: -1,
      winnerTeam: -1,
      levelGain: 0,
      revealAll: false,
      message: "点击「开始牌局」开启拖拉机（双升）",
      lastEvent: null,
      players: players.map((p) => ({
        ...p,
        team: p.seatIndex % 2, // 0 & 2 -> team 0; 1 & 3 -> team 1
        connected: true,
        chips: this.startingChips,
        cards: [],
        actionText: "",
        bubble: "",
        winner: false,
        wonAmount: 0,
        deltaChips: 0,
      })),
    };
  }

  getPlayerById(playerId) {
    return this.state.players.find((p) => p.playerId === playerId) || null;
  }

  getPlayerBySeat(seatIndex) {
    return this.state.players.find((p) => p.seatIndex === seatIndex) || null;
  }

  _nextSeat(seatIndex) {
    return (seatIndex + 1) % 4;
  }

  _callableSuitsFor(player) {
    if (!player) return [];
    const seen = new Set();
    const out = [];
    for (const c of player.cards) {
      if (!c.isJoker && c.value === this.state.levelRank && !seen.has(c.suit)) {
        seen.add(c.suit);
        out.push(c.suit);
      }
    }
    return out;
  }

  startHand() {
    for (const p of this.state.players) {
      if (p.chips < this.baseBet * 4) {
        p.chips += this.startingChips;
      }
    }

    const deck = this.deckFactory();
    this.state.handNo += 1;
    this.state.bankerTeam = this.state.bankerSeat % 2;
    this.state.defenderTeam = 1 - this.state.bankerTeam;
    this.state.levelRank = this.state.teamLevels[this.state.bankerTeam] || 2;
    this.state.trumpSuit = null;
    this.state.callerSeat = -1;
    this.state.callTurns = 0;
    this.state.defenderPoints = 0;
    this.state.kittyPoints = 0;
    this.state.kittyMultiplier = 1;
    this.state.trickNo = 0;
    this.state.currentTrick = [];
    this.state.lastTrick = null;
    this.state.leadPlay = null;
    this.state.winnerTeam = -1;
    this.state.levelGain = 0;
    this.state.revealAll = false;

    for (const p of this.state.players) {
      p.cards = [];
      p.actionText = "";
      p.bubble = "";
      p.winner = false;
      p.wonAmount = 0;
      p.deltaChips = 0;
    }

    // 4 人各发 25 张，留 8 张底牌
    for (let i = 0; i < 25; i++) {
      for (const p of this.state.players) {
        p.cards.push(deck.pop());
      }
    }
    this.state.kittyCards = deck.slice(0, 8);

    for (const p of this.state.players) {
      p.cards = sortTractorCards(p.cards, this.state.levelRank, null);
    }

    this.state.phase = "calling";
    this.state.turnSeat = this.state.bankerSeat;
    const starter = this.getPlayerBySeat(this.state.turnSeat);
    this.state.message = `第 ${this.state.handNo} 局 · 打 ${TRC_LEVEL_LABELS[this.state.levelRank] || this.state.levelRank} · 等待 ${starter.nickname} 亮主`;
    this.state.lastEvent = {
      type: "hand_started",
      gameType: "tractor",
      handNo: this.state.handNo,
      levelRank: this.state.levelRank,
    };
    return this.getView();
  }

  _enterBuryPhase(trumpSuit, callerSeat) {
    this.state.trumpSuit = trumpSuit;
    this.state.callerSeat = callerSeat;
    if (this.state.handNo === 1 && callerSeat >= 0) {
      this.state.bankerSeat = callerSeat;
      this.state.bankerTeam = callerSeat % 2;
      this.state.defenderTeam = 1 - this.state.bankerTeam;
    }

    const banker = this.getPlayerBySeat(this.state.bankerSeat);
    banker.cards = sortTractorCards(
      [...banker.cards, ...this.state.kittyCards],
      this.state.levelRank,
      this.state.trumpSuit
    );
    this.state.kittyCards = [];

    for (const p of this.state.players) {
      if (p.seatIndex !== banker.seatIndex) {
        p.cards = sortTractorCards(p.cards, this.state.levelRank, this.state.trumpSuit);
      }
    }

    this.state.phase = "burying";
    this.state.turnSeat = banker.seatIndex;
    const suitLabel = isNoTrump(this.state.trumpSuit) ? "无主" : `主 ${this.state.trumpSuit}`;
    this.state.message = `${suitLabel} · 等待庄家 ${banker.nickname} 埋底（选 8 张）`;
    this.state.lastEvent = {
      type: "tractor_trump_called",
      trumpSuit: this.state.trumpSuit,
      callerSeat,
      bankerSeat: banker.seatIndex,
    };
  }

  getLegalActions(playerId = this.humanPlayerId) {
    const empty = {
      isMyTurn: false,
      phase: this.state.phase,
      callableSuits: [],
      canCall: false,
      canPassCall: false,
      mustBuryCount: 0,
      canBury: false,
      canPlay: false,
      hintCardIds: [],
      suggestedBuryIds: [],
    };
    const player = this.getPlayerById(playerId);
    if (!player || player.seatIndex !== this.state.turnSeat) return empty;

    if (this.state.phase === "calling") {
      const callableSuits = this._callableSuitsFor(player);
      return {
        ...empty,
        isMyTurn: true,
        phase: "calling",
        callableSuits,
        canCall: callableSuits.length > 0,
        canPassCall: true,
      };
    }

    if (this.state.phase === "burying") {
      const suggested = chooseTractorBury(player.cards, this.state.levelRank, this.state.trumpSuit, 8);
      return {
        ...empty,
        isMyTurn: true,
        phase: "burying",
        mustBuryCount: 8,
        canBury: true,
        suggestedBuryIds: suggested,
      };
    }

    if (this.state.phase === "playing") {
      const hint = findTractorHint(player.cards, this.state.leadPlay, this.state.levelRank, this.state.trumpSuit);
      return {
        ...empty,
        isMyTurn: true,
        phase: "playing",
        canPlay: true,
        hintCardIds: hint,
      };
    }

    return empty;
  }

  _finishHand(lastTrickWinnerSeat, lastTrickPlay) {
    const lastWinnerTeam = lastTrickWinnerSeat % 2;
    const kittyPts = this.state.kittyCards.reduce((sum, c) => sum + getTractorCardPoints(c), 0);
    this.state.kittyPoints = kittyPts;

    let kittyMult = 1;
    if (lastWinnerTeam === this.state.defenderTeam) {
      if (lastTrickPlay.type === "single") kittyMult = 2;
      else if (lastTrickPlay.type === "pair") kittyMult = 4;
      else kittyMult = Math.min(8, Math.pow(2, lastTrickPlay.pairCount || 2));
      this.state.defenderPoints += kittyPts * kittyMult;
    }
    this.state.kittyMultiplier = kittyMult;

    const defenderWon = this.state.defenderPoints >= 80;
    const winnerTeam = defenderWon ? this.state.defenderTeam : this.state.bankerTeam;
    let levelGain = 0;
    if (defenderWon) {
      levelGain = Math.floor((this.state.defenderPoints - 80) / 40);
    } else if (this.state.defenderPoints === 0) {
      levelGain = 3;
    } else if (this.state.defenderPoints < 40) {
      levelGain = 2;
    } else {
      levelGain = 1;
    }

    this.state.winnerTeam = winnerTeam;
    this.state.levelGain = levelGain;

    // 升级（2..14 循环）
    const curLevel = this.state.teamLevels[winnerTeam] || 2;
    let nextLevel = curLevel + levelGain;
    if (nextLevel > 14) nextLevel = 2 + ((nextLevel - 2) % 13);
    this.state.teamLevels[winnerTeam] = nextLevel;

    // 零和筹码结算：庄家赢取 levelGain 倍，闲家赢取 max(1, levelGain + 1) 倍
    const units = defenderWon ? Math.max(1, levelGain + 1) : Math.max(1, levelGain);
    const winners = this.state.players.filter((p) => p.team === winnerTeam);
    const losers = this.state.players.filter((p) => p.team !== winnerTeam);
    const perLoserLoss = Math.min(
      ...losers.map((p) => Math.min(p.chips, this.baseBet * units))
    );
    const totalPool = perLoserLoss * losers.length;
    const perWinnerGain = Math.floor(totalPool / winners.length);

    for (const p of losers) {
      p.chips -= perLoserLoss;
      p.deltaChips = -perLoserLoss;
      p.winner = false;
      p.wonAmount = 0;
      p.actionText = `-${perLoserLoss}`;
    }
    for (const p of winners) {
      p.chips += perWinnerGain;
      p.deltaChips = perWinnerGain;
      p.winner = true;
      p.wonAmount = perWinnerGain;
      p.actionText = `+${perWinnerGain}`;
    }

    // 下局庄家：若闲家上台，则换由对方阵营坐庄；若庄家保庄，则轮给对家
    if (defenderWon) {
      this.state.bankerSeat = this._nextSeat(this.state.bankerSeat);
    } else {
      this.state.bankerSeat = (this.state.bankerSeat + 2) % 4;
    }

    this.state.phase = "ended";
    this.state.turnSeat = -1;
    this.state.revealAll = true;
    const sideText = winnerTeam === 0 ? "南北队（你 & 对家）获胜！" : "东西队获胜！";
    const kittyText =
      lastWinnerTeam === this.state.defenderTeam && kittyPts > 0
        ? ` · 抠底 ${kittyPts}×${kittyMult}`
        : "";
    this.state.message = `${sideText} 闲家抓分 ${this.state.defenderPoints}${kittyText} · 升 ${levelGain} 级`;

    this.state.lastEvent = {
      type: "hand_ended",
      gameType: "tractor",
      winnerTeam,
      defenderPoints: this.state.defenderPoints,
      kittyPoints: this.state.kittyPoints,
      kittyMultiplier: this.state.kittyMultiplier,
      levelGain,
      teamLevels: [...this.state.teamLevels],
      winners: winners.map((p) => ({ playerId: p.playerId, seatIndex: p.seatIndex, amount: p.wonAmount })),
    };
  }

  applyAction(playerId, action, payload = null, speech = "") {
    const player = this.getPlayerById(playerId);
    if (!player) throw new Error("玩家不在牌桌中");
    if (player.seatIndex !== this.state.turnSeat) {
      throw new Error("尚未轮到你行动");
    }

    const act = String(action || "").toLowerCase();

    if (this.state.phase === "calling") {
      if (act === "call") {
        const suit = payload && typeof payload === "object" ? payload.suit : payload;
        const callable = this._callableSuitsFor(player);
        if (!callable.includes(suit)) {
          throw new Error(`你没有该花色级牌，不能亮 ${suit}`);
        }
        player.actionText = `亮 ${suit}`;
        if (speech) player.bubble = speech;
        this._enterBuryPhase(suit, player.seatIndex);
        return this.getView();
      }
      if (act === "pass") {
        player.actionText = "不亮";
        if (speech) player.bubble = speech;
        this.state.callTurns += 1;
        this.state.lastEvent = {
          type: "tractor_call_pass",
          seatIndex: player.seatIndex,
        };
        if (this.state.callTurns >= 4) {
          // 无人亮主：翻第一张底牌花色为主，若为王则无主
          const topKitty = this.state.kittyCards[0];
          const autoSuit = topKitty && !topKitty.isJoker ? topKitty.suit : "NT";
          this._enterBuryPhase(autoSuit, -1);
          return this.getView();
        }
        this.state.turnSeat = this._nextSeat(player.seatIndex);
        const nextP = this.getPlayerBySeat(this.state.turnSeat);
        this.state.message = `${player.nickname} 不亮主 · 等待 ${nextP.nickname}`;
        return this.getView();
      }
      throw new Error("亮主阶段仅支持亮主或不亮");
    }

    if (this.state.phase === "burying") {
      if (act !== "bury") throw new Error("埋底阶段请提交 8 张底牌");
      const cardIds = Array.isArray(payload)
        ? payload
        : payload && Array.isArray(payload.cardIds)
          ? payload.cardIds
          : null;
      if (!cardIds || cardIds.length !== 8) {
        throw new Error("必须恰好埋入 8 张底牌");
      }
      const uniqueIds = new Set(cardIds);
      if (uniqueIds.size !== 8) throw new Error("底牌不能包含重复卡牌");
      const handMap = new Map(player.cards.map((c) => [c.id, c]));
      const buried = [];
      for (const id of uniqueIds) {
        const c = handMap.get(id);
        if (!c) throw new Error("手牌中不存在该卡牌");
        buried.push(c);
      }
      this.state.kittyCards = buried;
      player.cards = sortTractorCards(
        player.cards.filter((c) => !uniqueIds.has(c.id)),
        this.state.levelRank,
        this.state.trumpSuit
      );
      this.state.phase = "playing";
      this.state.trickNo = 1;
      this.state.currentTrick = [];
      this.state.leadPlay = null;
      this.state.turnSeat = this.state.bankerSeat;
      if (speech) player.bubble = speech;
      this.state.message = `埋底完成 · 第 1 墩由庄家 ${player.nickname} 先出`;
      this.state.lastEvent = {
        type: "tractor_buried",
        bankerSeat: player.seatIndex,
      };
      return this.getView();
    }

    if (this.state.phase === "playing") {
      if (act !== "play") throw new Error("出牌阶段请出牌");
      const cardIds = Array.isArray(payload)
        ? payload
        : payload && Array.isArray(payload.cardIds)
          ? payload.cardIds
          : null;
      if (!cardIds || cardIds.length === 0) throw new Error("请选择要出的牌");
      const uniqueIds = new Set(cardIds);
      const handMap = new Map(player.cards.map((c) => [c.id, c]));
      const selected = [];
      for (const id of uniqueIds) {
        const c = handMap.get(id);
        if (!c) throw new Error("手牌中不存在所选卡牌");
        selected.push(c);
      }
      const sortedSel = sortTractorCards(selected, this.state.levelRank, this.state.trumpSuit);

      const isLead = this.state.currentTrick.length === 0;
      let playCls = null;
      if (isLead) {
        playCls = classifyTractorPlay(sortedSel, this.state.levelRank, this.state.trumpSuit);
        if (!playCls) {
          throw new Error("首出仅支持同门单张、对子或连对拖拉机");
        }
        this.state.leadPlay = playCls;
      } else {
        const check = validateTractorFollow(
          sortedSel,
          player.cards,
          this.state.leadPlay,
          this.state.levelRank,
          this.state.trumpSuit
        );
        if (!check.valid) throw new Error(check.reason || "不符合跟牌规则");
        playCls = classifyTractorPlay(sortedSel, this.state.levelRank, this.state.trumpSuit);
      }

      player.cards = player.cards.filter((c) => !uniqueIds.has(c.id));
      const didRuff = Boolean(!isLead && !this.state.leadPlay.isTrump && playCls && playCls.isTrump);
      player.actionText = didRuff ? "毙牌!" : isLead ? "先出" : "跟牌";
      if (speech) player.bubble = speech;

      this.state.currentTrick.push({
        seatIndex: player.seatIndex,
        playerId: player.playerId,
        nickname: player.nickname,
        cards: sortedSel.map((c) => ({ ...c })),
        play: playCls,
        isRuff: didRuff,
      });

      this.state.lastEvent = {
        type: "tractor_play",
        seatIndex: player.seatIndex,
        didRuff,
        trickNo: this.state.trickNo,
      };

      if (this.state.currentTrick.length < 4) {
        this.state.turnSeat = this._nextSeat(player.seatIndex);
        const nextP = this.getPlayerBySeat(this.state.turnSeat);
        this.state.message = `${player.nickname} 出牌 · 轮到 ${nextP.nickname}`;
        return this.getView();
      }

      // 一墩结束，判定赢家与记分
      const winnerEntry = resolveTrickWinner(
        this.state.currentTrick,
        this.state.leadPlay,
        this.state.levelRank,
        this.state.trumpSuit
      );
      const trickPts = this.state.currentTrick.reduce(
        (sum, entry) => sum + entry.cards.reduce((s2, c) => s2 + getTractorCardPoints(c), 0),
        0
      );
      const winnerTeam = winnerEntry.seatIndex % 2;
      if (winnerTeam === this.state.defenderTeam && trickPts > 0) {
        this.state.defenderPoints += trickPts;
      }

      this.state.lastTrick = {
        trickNo: this.state.trickNo,
        winnerSeat: winnerEntry.seatIndex,
        winnerNickname: winnerEntry.nickname,
        points: trickPts,
        entries: this.state.currentTrick.map((e) => ({
          seatIndex: e.seatIndex,
          nickname: e.nickname,
          cards: e.cards.map((c) => ({ ...c })),
        })),
      };

      const done = this.state.players.every((p) => p.cards.length === 0);
      const lastLeadPlay = this.state.leadPlay;
      this.state.currentTrick = [];
      this.state.leadPlay = null;

      if (done) {
        this._finishHand(winnerEntry.seatIndex, lastLeadPlay);
        return this.getView();
      }

      this.state.trickNo += 1;
      this.state.turnSeat = winnerEntry.seatIndex;
      this.state.message = `${winnerEntry.nickname} 赢下第 ${this.state.trickNo - 1} 墩${trickPts > 0 ? `（+${trickPts}分）` : ""}`;
      return this.getView();
    }

    throw new Error("当前阶段不支持该操作");
  }

  isAITurn() {
    if (
      this.state.phase !== "calling" &&
      this.state.phase !== "burying" &&
      this.state.phase !== "playing"
    ) {
      return false;
    }
    const p = this.getPlayerBySeat(this.state.turnSeat);
    return Boolean(p && p.isAI);
  }

  stepAI() {
    if (!this.isAITurn()) return null;
    const ai = this.getPlayerBySeat(this.state.turnSeat);
    const legal = this.getLegalActions(ai.playerId);
    const decision = decideTractorAI(this.state, ai, legal);
    const payload =
      decision.action === "call"
        ? { suit: decision.suit }
        : decision.action === "bury" || decision.action === "play"
          ? { cardIds: decision.cardIds }
          : null;
    return this.applyAction(ai.playerId, decision.action, payload, decision.speech);
  }

  getView(viewerPlayerId = this.humanPlayerId) {
    const viewer = this.getPlayerById(viewerPlayerId);
    const legalActions = this.getLegalActions(viewerPlayerId);
    const showKitty =
      this.state.revealAll ||
      (this.state.phase === "burying" && viewer && viewer.seatIndex === this.state.bankerSeat);

    return {
      gameType: "tractor",
      handNo: this.state.handNo,
      phase: this.state.phase,
      baseBet: this.state.baseBet,
      levelRank: this.state.levelRank,
      levelLabel: TRC_LEVEL_LABELS[this.state.levelRank] || String(this.state.levelRank),
      trumpSuit: this.state.trumpSuit,
      teamLevels: [...this.state.teamLevels],
      bankerSeat: this.state.bankerSeat,
      bankerTeam: this.state.bankerTeam,
      defenderTeam: this.state.defenderTeam,
      defenderPoints: this.state.defenderPoints,
      kittyCount: this.state.kittyCards.length,
      kittyCards: showKitty
        ? this.state.kittyCards.map((c) => ({ ...c }))
        : this.state.kittyCards.map(() => ({ hidden: true })),
      kittyPoints: this.state.revealAll ? this.state.kittyPoints : 0,
      kittyMultiplier: this.state.kittyMultiplier,
      trickNo: this.state.trickNo,
      currentTrick: this.state.currentTrick.map((e) => ({
        seatIndex: e.seatIndex,
        playerId: e.playerId,
        nickname: e.nickname,
        isRuff: e.isRuff,
        cards: e.cards.map((c) => ({ ...c })),
      })),
      lastTrick: this.state.lastTrick
        ? {
            ...this.state.lastTrick,
            entries: this.state.lastTrick.entries.map((e) => ({
              seatIndex: e.seatIndex,
              nickname: e.nickname,
              cards: e.cards.map((c) => ({ ...c })),
            })),
          }
        : null,
      leadPlay: this.state.leadPlay ? { ...this.state.leadPlay } : null,
      turnSeat: this.state.turnSeat,
      winnerTeam: this.state.winnerTeam,
      levelGain: this.state.levelGain,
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
        const canSeeCards = isMe || this.state.revealAll;
        const isPartner = Boolean(viewer && p.seatIndex !== viewer.seatIndex && p.team === viewer.team);
        return {
          seatIndex: p.seatIndex,
          playerId: p.playerId,
          nickname: p.nickname,
          avatar: p.avatar,
          team: p.team,
          isAI: p.isAI,
          isHost: p.playerId === this.humanPlayerId,
          isBanker: p.seatIndex === this.state.bankerSeat,
          isPartner,
          connected: p.connected,
          chips: p.chips,
          cardCount: p.cards.length,
          actionText: p.actionText,
          bubble: p.bubble,
          winner: p.winner,
          wonAmount: p.wonAmount,
          deltaChips: p.deltaChips,
          cards: canSeeCards
            ? p.cards.map((c) => ({ ...c }))
            : p.cards.map(() => ({ hidden: true })),
        };
      }),
    };
  }
}

export default OfflineTractorEngine;
