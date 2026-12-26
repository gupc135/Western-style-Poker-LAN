"use strict";

const crypto = require("crypto");
const { EngineError } = require("./holdemEngine");

const DDZ_SUITS = [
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

const DDZ_RANKS = [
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
  { label: "2", value: 15 },
];

const DDZ_TYPE_NAMES = {
  rocket: "王炸",
  bomb: "炸弹",
  single: "单张",
  pair: "对子",
  triple: "三张",
  triple_one: "三带一",
  triple_two: "三带二",
  straight: "顺子",
  pair_straight: "连对",
  airplane: "飞机",
  airplane_single: "飞机带单",
  airplane_pair: "飞机带对",
  four_two_single: "四带二单",
  four_two_pair: "四带二对",
};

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

function createDdzDeck(randInt = secureRandomInt) {
  const deck = [];
  for (const s of DDZ_SUITS) {
    for (const r of DDZ_RANKS) {
      deck.push({
        id: `${s.symbol}${r.label}`,
        suit: s.symbol,
        color: s.color,
        label: r.label,
        value: r.value,
      });
    }
  }
  deck.push({ id: "SJ", suit: "🃏", color: "black", label: "小王", value: 16 });
  deck.push({ id: "BJ", suit: "👑", color: "red", label: "大王", value: 17 });
  return shuffleCards(deck, randInt);
}

function sortDdzCards(cards) {
  return [...cards].sort(
    (a, b) => b.value - a.value || (SUIT_ORDER[b.suit] || 0) - (SUIT_ORDER[a.suit] || 0)
  );
}

function isConsecutiveRanks(sortedAscRanks) {
  if (sortedAscRanks.length < 2) return false;
  if (sortedAscRanks[sortedAscRanks.length - 1] > 14) return false;
  for (let i = 1; i < sortedAscRanks.length; i++) {
    if (sortedAscRanks[i] !== sortedAscRanks[i - 1] + 1) return false;
  }
  return true;
}

function makePlay(type, mainRank, length, count) {
  return {
    type,
    typeName: DDZ_TYPE_NAMES[type],
    mainRank,
    length,
    count,
  };
}

/**
 * 完整斗地主出牌牌型识别（14 种合法牌型）
 * @param {Array<{ value: number }>} cards
 * @returns {{ type: string, typeName: string, mainRank: number, length: number, count: number } | null}
 */
function classifyDdzPlay(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return null;
  const n = cards.length;
  const freq = new Map();
  for (const c of cards) {
    if (!c || typeof c.value !== "number") return null;
    freq.set(c.value, (freq.get(c.value) || 0) + 1);
  }

  const ranksAsc = Array.from(freq.keys()).sort((a, b) => a - b);
  const countGroups = Array.from(freq.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  // 1 张：单张
  if (n === 1) {
    return makePlay("single", ranksAsc[0], 1, 1);
  }

  // 2 张：王炸 或 对子
  if (n === 2) {
    if (freq.has(16) && freq.has(17)) {
      return makePlay("rocket", 17, 1, 2);
    }
    if (freq.size === 1) {
      return makePlay("pair", ranksAsc[0], 1, 2);
    }
    return null;
  }

  // 3 张：三张
  if (n === 3) {
    if (freq.size === 1) {
      return makePlay("triple", ranksAsc[0], 1, 3);
    }
    return null;
  }

  // 4 张：炸弹 或 三带一
  if (n === 4) {
    if (freq.size === 1) {
      return makePlay("bomb", ranksAsc[0], 1, 4);
    }
    if (countGroups[0][1] === 3 && countGroups[1][1] === 1) {
      return makePlay("triple_one", countGroups[0][0], 1, 4);
    }
    return null;
  }

  // 5 张：三带二 或 5 张顺子
  if (n === 5) {
    if (countGroups[0][1] === 3 && countGroups[1][1] === 2) {
      return makePlay("triple_two", countGroups[0][0], 1, 5);
    }
    if (freq.size === 5 && isConsecutiveRanks(ranksAsc)) {
      return makePlay("straight", ranksAsc[ranksAsc.length - 1], 5, 5);
    }
    return null;
  }

  // 顺子（>=5 张连续单张，最大不超过 A=14）
  if (n >= 5 && n <= 12 && freq.size === n && isConsecutiveRanks(ranksAsc)) {
    return makePlay("straight", ranksAsc[ranksAsc.length - 1], n, n);
  }

  // 连对（>=3 对连续对子，最大不超过 A=14）
  if (
    n >= 6 &&
    n % 2 === 0 &&
    freq.size === n / 2 &&
    countGroups.every(([, cnt]) => cnt === 2) &&
    isConsecutiveRanks(ranksAsc)
  ) {
    return makePlay("pair_straight", ranksAsc[ranksAsc.length - 1], n / 2, n);
  }

  // 纯飞机（>=2 组连续三张，最大不超过 A=14）
  if (
    n >= 6 &&
    n % 3 === 0 &&
    freq.size === n / 3 &&
    countGroups.every(([, cnt]) => cnt === 3) &&
    isConsecutiveRanks(ranksAsc)
  ) {
    return makePlay("airplane", ranksAsc[ranksAsc.length - 1], n / 3, n);
  }

  // 四带二单（6 张：4 张同点数 + 2 张任意牌）
  if (n === 6 && countGroups[0][1] === 4) {
    return makePlay("four_two_single", countGroups[0][0], 1, 6);
  }

  // 飞机带单（总张数 4k, k>=2：存在 k 个连续点数（<=14）均至少 3 张）
  if (n >= 8 && n % 4 === 0) {
    const k = n / 4;
    const tripleCandidates = ranksAsc.filter((r) => r <= 14 && freq.get(r) >= 3);
    if (tripleCandidates.length >= k) {
      let bestMainRank = -1;
      for (let i = 0; i <= tripleCandidates.length - k; i++) {
        const slice = tripleCandidates.slice(i, i + k);
        if (isConsecutiveRanks(slice)) {
          bestMainRank = slice[slice.length - 1];
        }
      }
      if (bestMainRank > 0) {
        return makePlay("airplane_single", bestMainRank, k, n);
      }
    }
  }

  // 飞机带对（总张数 5k, k>=2：存在 k 个连续点数（<=14）均至少 3 张，且扣除这 3k 张后其余各点数张数全为偶数）
  if (n >= 10 && n % 5 === 0) {
    const k = n / 5;
    const tripleCandidates = ranksAsc.filter((r) => r <= 14 && freq.get(r) >= 3);
    if (tripleCandidates.length >= k) {
      let bestMainRank = -1;
      for (let i = 0; i <= tripleCandidates.length - k; i++) {
        const slice = tripleCandidates.slice(i, i + k);
        if (!isConsecutiveRanks(slice)) continue;
        const used = new Set(slice);
        let allPairs = true;
        for (const [rank, cnt] of freq.entries()) {
          const rem = used.has(rank) ? cnt - 3 : cnt;
          if (rem < 0 || rem % 2 !== 0) {
            allPairs = false;
            break;
          }
        }
        if (allPairs) {
          bestMainRank = slice[slice.length - 1];
        }
      }
      if (bestMainRank > 0) {
        return makePlay("airplane_pair", bestMainRank, k, n);
      }
    }
  }

  // 四带二对（8 张：4 张同点数 + 2 个对子）
  if (n === 8) {
    const quadRanks = ranksAsc.filter((r) => freq.get(r) === 4).sort((a, b) => b - a);
    for (const q of quadRanks) {
      let valid = true;
      for (const [rank, cnt] of freq.entries()) {
        const rem = rank === q ? cnt - 4 : cnt;
        if (rem < 0 || rem % 2 !== 0) {
          valid = false;
          break;
        }
      }
      if (valid) {
        return makePlay("four_two_pair", q, 1, 8);
      }
    }
  }

  return null;
}

/**
 * 判断 play 是否可以压过 prevPlay
 */
function canBeatDdzPlay(play, prevPlay) {
  if (!play) return false;
  if (!prevPlay) return true;
  if (play.type === "rocket") return true;
  if (prevPlay.type === "rocket") return false;
  if (play.type === "bomb") {
    if (prevPlay.type !== "bomb") return true;
    return play.mainRank > prevPlay.mainRank;
  }
  if (prevPlay.type === "bomb") return false;
  return (
    play.type === prevPlay.type &&
    play.count === prevPlay.count &&
    play.length === prevPlay.length &&
    play.mainRank > prevPlay.mainRank
  );
}

function groupCardsByRank(handCards) {
  const byRank = new Map();
  for (const card of handCards) {
    if (!byRank.has(card.value)) byRank.set(card.value, []);
    byRank.get(card.value).push(card);
  }
  return byRank;
}

function pickSmallestSingles(handCards, excludedIds, countNeeded) {
  const byRank = groupCardsByRank(handCards.filter((c) => !excludedIds.has(c.id)));
  const ranksAsc = Array.from(byRank.keys()).sort((a, b) => a - b);
  const picked = [];
  // 优先选单张，再拆对子/三张，最后才拆炸弹
  for (const maxGroupSize of [1, 2, 3, 4]) {
    for (const r of ranksAsc) {
      const list = byRank.get(r);
      if (!list || list.length > maxGroupSize) continue;
      for (const card of list) {
        if (picked.length >= countNeeded) break;
        if (!picked.some((p) => p.id === card.id)) {
          picked.push(card);
        }
      }
      if (picked.length >= countNeeded) break;
    }
    if (picked.length >= countNeeded) break;
  }
  return picked.length === countNeeded ? picked : null;
}

function pickSmallestPairs(handCards, excludedIds, pairsNeeded) {
  const byRank = groupCardsByRank(handCards.filter((c) => !excludedIds.has(c.id)));
  const ranksAsc = Array.from(byRank.keys()).sort((a, b) => a - b);
  const picked = [];
  let pairsFound = 0;

  // 优先选纯对子，其次拆三张，最后拆炸弹
  for (const exactSize of [2, 3, 4]) {
    for (const r of ranksAsc) {
      const list = byRank.get(r);
      if (!list || list.length !== exactSize) continue;
      const availablePairs = Math.floor(list.length / 2);
      for (let p = 0; p < availablePairs && pairsFound < pairsNeeded; p++) {
        picked.push(list[p * 2], list[p * 2 + 1]);
        pairsFound += 1;
      }
      if (pairsFound >= pairsNeeded) break;
    }
    if (pairsFound >= pairsNeeded) break;
  }

  return pairsFound === pairsNeeded ? picked : null;
}

function findRocketCards(handCards) {
  const sj = handCards.find((c) => c.value === 16);
  const bj = handCards.find((c) => c.value === 17);
  if (sj && bj) return [bj, sj];
  return null;
}

function findSmallestBombCards(handCards, minRankExclusive = 0) {
  const byRank = groupCardsByRank(handCards);
  const ranksAsc = Array.from(byRank.keys()).sort((a, b) => a - b);
  for (const r of ranksAsc) {
    if (r > minRankExclusive && byRank.get(r).length === 4) {
      return byRank.get(r).slice(0, 4);
    }
  }
  return null;
}

/**
 * 提示最小合法压制出牌（返回 cardIds 数组，无法压制返回 null）
 * @param {Array<object>} handCards
 * @param {object | null} prevPlay
 * @returns {string[] | null}
 */
function findDdzHint(handCards, prevPlay) {
  if (!Array.isArray(handCards) || handCards.length === 0) return null;

  const sorted = sortDdzCards(handCards);
  const byRank = groupCardsByRank(sorted);
  const ranksAsc = Array.from(byRank.keys()).sort((a, b) => a - b);

  // 先手出牌：若整手牌是一次合法牌型直接走完，否则出最小单张
  if (!prevPlay) {
    if (classifyDdzPlay(sorted)) {
      return sorted.map((c) => c.id);
    }
    const smallestRank = ranksAsc[0];
    return [byRank.get(smallestRank)[0].id];
  }

  if (prevPlay.type === "rocket") return null;

  const targetType = prevPlay.type;
  const targetRank = prevPlay.mainRank;
  const targetLen = prevPlay.length;

  // 1. 尝试同牌型压制（优先不拆炸弹）
  if (targetType === "single") {
    for (const allowBomb of [false, true]) {
      for (const r of ranksAsc) {
        if (r <= targetRank) continue;
        const list = byRank.get(r);
        if (!allowBomb && list.length === 4) continue;
        return [list[0].id];
      }
    }
  } else if (targetType === "pair") {
    for (const allowBomb of [false, true]) {
      for (const r of ranksAsc) {
        if (r <= targetRank) continue;
        const list = byRank.get(r);
        if (list.length < 2) continue;
        if (!allowBomb && list.length === 4) continue;
        return [list[0].id, list[1].id];
      }
    }
  } else if (targetType === "triple") {
    for (const allowBomb of [false, true]) {
      for (const r of ranksAsc) {
        if (r <= targetRank) continue;
        const list = byRank.get(r);
        if (list.length < 3) continue;
        if (!allowBomb && list.length === 4) continue;
        return [list[0].id, list[1].id, list[2].id];
      }
    }
  } else if (targetType === "triple_one") {
    if (sorted.length >= 4) {
      for (const allowBomb of [false, true]) {
        for (const r of ranksAsc) {
          if (r <= targetRank) continue;
          const list = byRank.get(r);
          if (list.length < 3) continue;
          if (!allowBomb && list.length === 4) continue;
          const base = list.slice(0, 3);
          const excluded = new Set(base.map((c) => c.id));
          const wing = pickSmallestSingles(sorted, excluded, 1);
          if (wing) {
            const cand = [...base, ...wing];
            if (canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) {
              return cand.map((c) => c.id);
            }
          }
        }
      }
    }
  } else if (targetType === "triple_two") {
    if (sorted.length >= 5) {
      for (const allowBomb of [false, true]) {
        for (const r of ranksAsc) {
          if (r <= targetRank) continue;
          const list = byRank.get(r);
          if (list.length < 3) continue;
          if (!allowBomb && list.length === 4) continue;
          const base = list.slice(0, 3);
          const excluded = new Set(base.map((c) => c.id));
          const wing = pickSmallestPairs(sorted, excluded, 1);
          if (wing) {
            const cand = [...base, ...wing];
            if (canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) {
              return cand.map((c) => c.id);
            }
          }
        }
      }
    }
  } else if (targetType === "straight") {
    const startMin = targetRank - targetLen + 2;
    const startMax = 14 - targetLen + 1;
    for (let start = startMin; start <= startMax; start++) {
      let ok = true;
      const cand = [];
      for (let r = start; r < start + targetLen; r++) {
        const list = byRank.get(r);
        if (!list || list.length < 1) {
          ok = false;
          break;
        }
        cand.push(list[0]);
      }
      if (ok && canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) {
        return cand.map((c) => c.id);
      }
    }
  } else if (targetType === "pair_straight") {
    const startMin = targetRank - targetLen + 2;
    const startMax = 14 - targetLen + 1;
    for (let start = startMin; start <= startMax; start++) {
      let ok = true;
      const cand = [];
      for (let r = start; r < start + targetLen; r++) {
        const list = byRank.get(r);
        if (!list || list.length < 2) {
          ok = false;
          break;
        }
        cand.push(list[0], list[1]);
      }
      if (ok && canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) {
        return cand.map((c) => c.id);
      }
    }
  } else if (targetType === "airplane") {
    const startMin = targetRank - targetLen + 2;
    const startMax = 14 - targetLen + 1;
    for (let start = startMin; start <= startMax; start++) {
      let ok = true;
      const cand = [];
      for (let r = start; r < start + targetLen; r++) {
        const list = byRank.get(r);
        if (!list || list.length < 3) {
          ok = false;
          break;
        }
        cand.push(list[0], list[1], list[2]);
      }
      if (ok && canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) {
        return cand.map((c) => c.id);
      }
    }
  } else if (targetType === "airplane_single") {
    const k = targetLen;
    if (sorted.length >= k * 4) {
      const startMin = targetRank - k + 2;
      const startMax = 14 - k + 1;
      for (let start = startMin; start <= startMax; start++) {
        let ok = true;
        const base = [];
        for (let r = start; r < start + k; r++) {
          const list = byRank.get(r);
          if (!list || list.length < 3) {
            ok = false;
            break;
          }
          base.push(list[0], list[1], list[2]);
        }
        if (!ok) continue;
        const excluded = new Set(base.map((c) => c.id));
        const wings = pickSmallestSingles(sorted, excluded, k);
        if (wings) {
          const cand = [...base, ...wings];
          if (canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) {
            return cand.map((c) => c.id);
          }
        }
      }
    }
  } else if (targetType === "airplane_pair") {
    const k = targetLen;
    if (sorted.length >= k * 5) {
      const startMin = targetRank - k + 2;
      const startMax = 14 - k + 1;
      for (let start = startMin; start <= startMax; start++) {
        let ok = true;
        const base = [];
        for (let r = start; r < start + k; r++) {
          const list = byRank.get(r);
          if (!list || list.length < 3) {
            ok = false;
            break;
          }
          base.push(list[0], list[1], list[2]);
        }
        if (!ok) continue;
        const excluded = new Set(base.map((c) => c.id));
        const wings = pickSmallestPairs(sorted, excluded, k);
        if (wings) {
          const cand = [...base, ...wings];
          if (canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) {
            return cand.map((c) => c.id);
          }
        }
      }
    }
  } else if (targetType === "four_two_single") {
    if (sorted.length >= 6) {
      for (const r of ranksAsc) {
        if (r <= targetRank) continue;
        const list = byRank.get(r);
        if (list.length !== 4) continue;
        const base = list.slice(0, 4);
        const excluded = new Set(base.map((c) => c.id));
        const wings = pickSmallestSingles(sorted, excluded, 2);
        if (wings) {
          const cand = [...base, ...wings];
          if (canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) {
            return cand.map((c) => c.id);
          }
        }
      }
    }
  } else if (targetType === "four_two_pair") {
    if (sorted.length >= 8) {
      for (const r of ranksAsc) {
        if (r <= targetRank) continue;
        const list = byRank.get(r);
        if (list.length !== 4) continue;
        const base = list.slice(0, 4);
        const excluded = new Set(base.map((c) => c.id));
        const wings = pickSmallestPairs(sorted, excluded, 2);
        if (wings) {
          const cand = [...base, ...wings];
          if (canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) {
            return cand.map((c) => c.id);
          }
        }
      }
    }
  } else if (targetType === "bomb") {
    const biggerBomb = findSmallestBombCards(sorted, targetRank);
    if (biggerBomb) return biggerBomb.map((c) => c.id);
  }

  // 2. 非炸弹可用任意炸弹压制
  if (targetType !== "bomb") {
    const bomb = findSmallestBombCards(sorted, 0);
    if (bomb) return bomb.map((c) => c.id);
  }

  // 3. 最后尝试王炸
  const rocket = findRocketCards(sorted);
  if (rocket) return rocket.map((c) => c.id);

  return null;
}

/**
 * 斗地主智能先手选牌（尽量先走顺子/连对/飞机/三带，留大牌控场）
 */
function chooseDdzLeadCards(handCards, enemyMinCards) {
  const sorted = sortDdzCards(handCards);
  if (classifyDdzPlay(sorted)) {
    return sorted;
  }

  const byRank = groupCardsByRank(sorted);
  const ranksAsc = Array.from(byRank.keys()).sort((a, b) => a - b);

  // 标记炸弹与王炸保留，不随意拆开先手
  const bombRanks = new Set(ranksAsc.filter((r) => byRank.get(r).length === 4));
  const hasRocket = byRank.has(16) && byRank.has(17);

  // 1. 查找最长的可用顺子（>=5，不拆炸弹，起点不超过 10）
  let bestStraight = null;
  let run = [];
  for (let r = 3; r <= 14; r++) {
    const list = byRank.get(r);
    if (list && list.length >= 1 && !bombRanks.has(r)) {
      run.push(list[0]);
      if (run.length >= 5 && (!bestStraight || run.length > bestStraight.length)) {
        bestStraight = run.slice();
      }
    } else {
      run = [];
    }
  }
  if (bestStraight && bestStraight[0].value <= 10) {
    return bestStraight;
  }

  // 2. 查找连对（>=3 对）
  let bestPairRun = null;
  let pRun = [];
  for (let r = 3; r <= 14; r++) {
    const list = byRank.get(r);
    if (list && list.length >= 2 && !bombRanks.has(r)) {
      pRun.push(list[0], list[1]);
      if (pRun.length >= 6 && (!bestPairRun || pRun.length > bestPairRun.length)) {
        bestPairRun = pRun.slice();
      }
    } else {
      pRun = [];
    }
  }
  if (bestPairRun) {
    return bestPairRun;
  }

  // 3. 查找飞机（>=2 组连续三张）
  for (let r = 3; r <= 13; r++) {
    const l1 = byRank.get(r);
    const l2 = byRank.get(r + 1);
    if (l1 && l1.length === 3 && l2 && l2.length === 3) {
      const base = [...l1, ...l2];
      const excluded = new Set(base.map((c) => c.id));
      const wingSingles = pickSmallestSingles(sorted, excluded, 2);
      if (wingSingles && wingSingles.every((c) => c.value <= 12 && !bombRanks.has(c.value))) {
        const cand = [...base, ...wingSingles];
        if (classifyDdzPlay(cand)) return cand;
      }
      const wingPairs = pickSmallestPairs(sorted, excluded, 2);
      if (wingPairs && wingPairs.every((c) => c.value <= 12 && !bombRanks.has(c.value))) {
        const cand = [...base, ...wingPairs];
        if (classifyDdzPlay(cand)) return cand;
      }
      return base;
    }
  }

  // 4. 查找最小三张（优先带小单或小对）
  for (const r of ranksAsc) {
    const list = byRank.get(r);
    if (list.length === 3 && r <= 13) {
      const excluded = new Set(list.map((c) => c.id));
      const single = pickSmallestSingles(sorted, excluded, 1);
      if (single && single[0].value <= 12 && !bombRanks.has(single[0].value)) {
        return [...list, ...single];
      }
      const pair = pickSmallestPairs(sorted, excluded, 1);
      if (pair && pair[0].value <= 12 && !bombRanks.has(pair[0].value)) {
        return [...list, ...pair];
      }
      return list.slice();
    }
  }

  // 5. 若对手只剩 1 张牌，尽量先出对子或最大非炸单张防对手偷鸡
  if (enemyMinCards <= 1) {
    for (const r of ranksAsc) {
      const list = byRank.get(r);
      if (list.length === 2) return list.slice();
    }
    for (let i = ranksAsc.length - 1; i >= 0; i--) {
      const r = ranksAsc[i];
      if (bombRanks.has(r)) continue;
      if (hasRocket && (r === 16 || r === 17)) continue;
      return [byRank.get(r)[0]];
    }
  }

  // 6. 常规最小纯对子
  for (const r of ranksAsc) {
    const list = byRank.get(r);
    if (list.length === 2 && r <= 13) {
      return list.slice();
    }
  }

  // 7. 常规最小纯单张（不拆炸弹/王炸）
  for (const r of ranksAsc) {
    const list = byRank.get(r);
    if (list.length === 1 && !(hasRocket && (r === 16 || r === 17))) {
      return [list[0]];
    }
  }

  // 8. 次优：任意非炸弹牌
  for (const r of ranksAsc) {
    if (!bombRanks.has(r)) {
      const list = byRank.get(r);
      return list.length === 2 ? list.slice() : [list[0]];
    }
  }

  // 9. 只剩炸弹或王炸：直接打最小炸弹/王炸
  const bomb = findSmallestBombCards(sorted, 0);
  if (bomb) return bomb;
  const rocket = findRocketCards(sorted);
  if (rocket) return rocket;
  return [sorted[sorted.length - 1]];
}

/**
 * 斗地主 AI 决策器（叫分 + 队友意识 + 炸弹保留 + 顺子/三带先手）
 */
function decideDdzAI(state, aiPlayer, legal) {
  if (!legal || !legal.isMyTurn) {
    return { action: "pass", speech: "" };
  }

  // 叫分 / 叫抢地主阶段
  if (state.phase === "bidding") {
    const byRank = groupCardsByRank(aiPlayer.cards);
    let score = 0;
    const hasSJ = byRank.has(16);
    const hasBJ = byRank.has(17);
    if (hasBJ) score += 4;
    if (hasSJ) score += 3;
    if (hasSJ && hasBJ) score += 3;
    score += (byRank.get(15)?.length || 0) * 2;
    score += (byRank.get(14)?.length || 0) * 0.7;
    score += (byRank.get(13)?.length || 0) * 0.4;
    for (const [, list] of byRank.entries()) {
      if (list.length === 4) score += 4;
    }

    if (state.ddzBidMode === "rob") {
      const subPhase = state.bidSubPhase || "call";
      if (subPhase === "call") {
        const chosenBid = score >= 5.5 ? 1 : 0;
        const speech = chosenBid === 1 ? "这牌不错，叫地主！" : "牌太散，不叫。";
        return { action: "bid", bid: chosenBid, speech };
      }
      const threshold = 7.5 + (state.robCount || 0) * 1.8;
      const chosenBid = score >= threshold ? 1 : 0;
      const speech = chosenBid === 1 ? "这手牌必须抢地主！" : "让给你，不抢。";
      return { action: "bid", bid: chosenBid, speech };
    }

    let desired = 0;
    if (score >= 10) desired = 3;
    else if (score >= 7) desired = 2;
    else if (score >= 4.5) desired = 1;

    let chosenBid = 0;
    if (desired > state.bidScore && legal.validBids.includes(desired)) {
      chosenBid = desired;
    } else if (desired > state.bidScore) {
      const validHigher = legal.validBids.filter((b) => b > state.bidScore && b <= desired);
      if (validHigher.length > 0) chosenBid = validHigher[validHigher.length - 1];
    }

    const speech =
      chosenBid === 3
        ? "这手牌稳了，叫三分！"
        : chosenBid === 2
          ? "牌不错，叫两分。"
          : chosenBid === 1
            ? "试探一下，叫一分。"
            : "牌太散，不叫。";

    return { action: "bid", bid: chosenBid, speech };
  }

  // 出牌阶段
  const enemies = state.players.filter((p) => {
    if (p.seatIndex === aiPlayer.seatIndex) return false;
    if (aiPlayer.seatIndex === state.landlordSeat) return true;
    return p.seatIndex === state.landlordSeat;
  });
  const enemyMinCards =
    enemies.length > 0 ? Math.min(...enemies.map((e) => e.cards.length)) : 17;

  // 先手领出
  if (legal.mustPlay) {
    const chosenCards = chooseDdzLeadCards(aiPlayer.cards, enemyMinCards);
    const play = classifyDdzPlay(chosenCards);
    const speech =
      chosenCards.length === aiPlayer.cards.length
        ? "最后一手，收工！"
        : play && (play.type === "bomb" || play.type === "rocket")
          ? "接招吧！"
          : "";
    return { action: "play", cardIds: chosenCards.map((c) => c.id), speech };
  }

  // 跟牌压制
  const hintIds = findDdzHint(aiPlayer.cards, state.lastPlay);
  if (!hintIds || hintIds.length === 0) {
    return { action: "pass", speech: "要不起。" };
  }

  const cardMap = new Map(aiPlayer.cards.map((c) => [c.id, c]));
  const hintCards = hintIds.map((id) => cardMap.get(id)).filter(Boolean);
  const hintPlay = classifyDdzPlay(hintCards);
  if (!hintPlay) {
    return { action: "pass", speech: "" };
  }

  // 若能直接出完获胜，无条件出牌
  if (hintIds.length === aiPlayer.cards.length) {
    return { action: "play", cardIds: hintIds, speech: "走牌赢下这局！" };
  }

  const isTeammateLast =
    aiPlayer.seatIndex !== state.landlordSeat &&
    state.lastPlaySeat >= 0 &&
    state.lastPlaySeat !== state.landlordSeat &&
    state.lastPlaySeat !== aiPlayer.seatIndex;

  // 队友出的牌：不乱炸队友，也不压队友 >= Q 的高牌（除非地主只剩 <= 2 张需要抢控）
  if (isTeammateLast) {
    const teammate = state.players.find((p) => p.seatIndex === state.lastPlaySeat);
    const teammateCards = teammate ? teammate.cards.length : 10;
    if (hintPlay.type === "bomb" || hintPlay.type === "rocket") {
      return { action: "pass", speech: "队友牌好，过。" };
    }
    if (teammateCards <= 3) {
      return { action: "pass", speech: "让队友走。" };
    }
    if (enemyMinCards > 2) {
      if (state.lastPlay && state.lastPlay.mainRank >= 12) {
        return { action: "pass", speech: "队友大牌，不出。" };
      }
      if (hintPlay.mainRank >= 14) {
        return { action: "pass", speech: "留着大牌防地主。" };
      }
    }
  }

  // 面对对手：早期不随意用炸弹/王炸压小牌
  if (hintPlay.type === "bomb" || hintPlay.type === "rocket") {
    const worthBombing =
      enemyMinCards <= 5 ||
      aiPlayer.cards.length <= 6 ||
      (state.lastPlay &&
        (state.lastPlay.type === "bomb" ||
          state.lastPlay.count >= 5 ||
          state.lastPlay.mainRank >= 15));
    if (!worthBombing) {
      return { action: "pass", speech: "先忍一手。" };
    }
    return {
      action: "play",
      cardIds: hintIds,
      speech: hintPlay.type === "rocket" ? "王炸！翻倍！" : "炸弹！",
    };
  }

  return { action: "play", cardIds: hintIds, speech: "" };
}

class DoudizhuEngine {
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
    if (!options || !Array.isArray(options.players) || options.players.length !== 3) {
      throw new EngineError("INVALID_PLAYERS", "斗地主需要恰好 3 名玩家才能开局");
    }

    this.baseBet = Math.max(1, Math.trunc(options.baseBet || 10));
    this.startingChips = Math.max(this.baseBet * 6, Math.trunc(options.startingChips || 1000));
    this.turnTimeoutSec = options.turnTimeoutSec || 0;
    this.ddzBidMode = options.ddzBidMode === "rob" ? "rob" : "score";
    this.deckFactory = options.deckFactory || (() => createDdzDeck());

    const sorted = [...options.players].sort((a, b) => a.seatIndex - b.seatIndex);
    this.state = {
      gameType: "doudizhu",
      ddzBidMode: this.ddzBidMode,
      bidSubPhase: this.ddzBidMode === "rob" ? "call" : "score", // score | call | rob
      callerSeat: -1,
      robCount: 0,
      robQueue: [],
      callerRobDecided: false,
      passedCallSeats: new Set(),
      handNo: 0,
      phase: "idle", // idle | bidding | playing | ended
      baseBet: this.baseBet,
      bidScore: 0,
      highestBidder: -1,
      bidTurns: 0,
      redealCount: 0,
      firstBidSeat: -1,
      multiplier: 1,
      bombCount: 0,
      turnSeat: -1,
      landlordSeat: -1,
      lastPlaySeat: -1,
      lastPlay: null,
      kittyCards: [],
      winnerSide: "",
      isSpring: false,
      revealAll: false,
      runout: false,
      message: "等待房主开始斗地主牌局",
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
        autoManaged: false,
        role: "",
        bid: -1,
        cards: [],
        lastPlayedCards: [],
        lastAction: "",
        actionText: "",
        playCount: 0,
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

  _nextSeat(seatIndex) {
    const idx = this.state.players.findIndex((p) => p.seatIndex === seatIndex);
    if (idx < 0) return this.state.players[0].seatIndex;
    return this.state.players[(idx + 1) % 3].seatIndex;
  }

  rebuyPlayer(playerId, amount = this.startingChips) {
    const player = this.getPlayerById(playerId);
    if (!player) throw new EngineError("PLAYER_NOT_FOUND", "玩家不在牌桌中");
    if (this.state.phase !== "idle" && this.state.phase !== "ended") {
      throw new EngineError("HAND_IN_PROGRESS", "本局结束后方可补码");
    }
    if (player.chips >= this.baseBet * 6) {
      throw new EngineError("CHIPS_SUFFICIENT", "当前筹码仍充足，无需补码");
    }
    const addAmount = Math.max(this.baseBet * 10, Math.trunc(amount));
    player.chips += addAmount;
    player.sittingOut = false;
    return player;
  }

  /**
   * 斗地主 3 人局中若有真人主动离场，无缝转为 AI 托管完成牌局，绝不死锁
   */
  markPlayerLeft(playerId) {
    const player = this.getPlayerById(playerId);
    if (!player) return this.state;

    player.left = true;
    player.autoManaged = true;
    player.isAI = true;
    player.actionText = "AI托管";
    player.lastAction = "AI托管";

    this.state.lastEvent = {
      type: "player_left",
      playerId: player.playerId,
      seatIndex: player.seatIndex,
      actionText: "AI托管",
    };

    return this.state;
  }

  _dealCards(redealCount) {
    const deck = this.deckFactory();
    if (!Array.isArray(deck) || deck.length !== 54) {
      throw new EngineError("INVALID_DECK", "斗地主牌堆必须恰好为 54 张");
    }

    for (const p of this.state.players) {
      p.cards = [];
      p.role = "";
      p.bid = -1;
      p.lastPlayedCards = [];
      p.lastAction = "";
      p.actionText = "";
      p.playCount = 0;
      p.winner = false;
      p.wonAmount = 0;
      p.deltaChips = 0;
      p.bubble = "";
    }

    for (let i = 0; i < 17; i++) {
      for (const p of this.state.players) {
        p.cards.push(deck.pop());
      }
    }
    for (const p of this.state.players) {
      p.cards = sortDdzCards(p.cards);
    }
    this.state.kittyCards = sortDdzCards([deck.pop(), deck.pop(), deck.pop()]);

    this.state.phase = "bidding";
    this.state.bidSubPhase = this.ddzBidMode === "rob" ? "call" : "score";
    this.state.callerSeat = -1;
    this.state.robCount = 0;
    this.state.robQueue = [];
    this.state.callerRobDecided = false;
    this.state.passedCallSeats = new Set();
    this.state.bidScore = 0;
    this.state.highestBidder = -1;
    this.state.bidTurns = 0;
    this.state.redealCount = redealCount;
    this.state.multiplier = 1;
    this.state.bombCount = 0;
    this.state.landlordSeat = -1;
    this.state.lastPlay = null;
    this.state.lastPlaySeat = -1;
    this.state.winnerSide = "";
    this.state.isSpring = false;
    this.state.handSpecialEvents = [];
    this.state.revealAll = false;
    this.state.turnSeat = this.state.firstBidSeat;
  }

  startHand() {
    if (this.state.phase !== "idle" && this.state.phase !== "ended") {
      throw new EngineError("HAND_IN_PROGRESS", "当前牌局尚未结束");
    }

    for (const p of this.state.players) {
      if (p.isAI && p.chips < this.baseBet * 6) {
        p.chips += this.startingChips;
      }
      p.sittingOut = p.chips <= 0;
    }

    const active = this.state.players.filter((p) => !p.sittingOut);
    if (active.length !== 3) {
      throw new EngineError("NOT_ENOUGH_PLAYERS", "斗地主需要 3 名持有筹码的玩家，请先补码");
    }

    this.state.handNo += 1;
    this.state.firstBidSeat = this.state.players[(this.state.handNo - 1) % 3].seatIndex;
    this._dealCards(0);

    const firstPlayer = this.getPlayerBySeat(this.state.firstBidSeat);
    const modeLabel = this.ddzBidMode === "rob" ? "叫抢地主" : "叫分抢地主";
    this.state.message = `第 ${this.state.handNo} 局 · ${modeLabel}（${firstPlayer.nickname} 先叫）`;
    this.state.lastEvent = {
      type: "hand_started",
      gameType: "doudizhu",
      handNo: this.state.handNo,
      firstBidSeat: this.state.firstBidSeat,
    };

    return this.state;
  }

  _appointLandlord(landlordSeat, forced = false) {
    this.state.landlordSeat = landlordSeat;
    const landlord = this.getPlayerBySeat(landlordSeat);
    landlord.cards = sortDdzCards([...landlord.cards, ...this.state.kittyCards]);

    for (const p of this.state.players) {
      const isLandlord = p.seatIndex === landlordSeat;
      p.role = isLandlord ? "landlord" : "peasant";
      p.lastPlayedCards = [];
      p.lastAction = "";
      p.actionText = isLandlord
        ? forced
          ? "保底地主 (1分)"
          : this.ddzBidMode === "rob"
            ? `地主 (x${this.state.multiplier})`
            : `地主 (${this.state.bidScore}分)`
        : "农民";
    }

    this.state.phase = "playing";
    this.state.turnSeat = landlordSeat;
    this.state.lastPlay = null;
    this.state.lastPlaySeat = -1;
    this.state.message =
      this.ddzBidMode === "rob"
        ? `${landlord.nickname} 成为地主（x${this.state.multiplier}），请先出牌`
        : `${landlord.nickname} 成为地主（${this.state.bidScore} 分），请先出牌`;
    this.state.lastEvent = {
      type: "ddz_landlord_appointed",
      landlordSeat,
      playerId: landlord.playerId,
      bidScore: this.state.bidScore,
      forced,
      kittyCards: this.state.kittyCards.map((c) => ({ ...c })),
    };
  }

  getLegalActions(playerId) {
    const empty = {
      isMyTurn: false,
      phase: this.state.phase,
      ddzBidMode: this.ddzBidMode,
      bidSubPhase: this.state.bidSubPhase,
      canCallLandlord: false,
      canRobLandlord: false,
      canPassBid: false,
      validBids: [],
      canPlay: false,
      canPass: false,
      mustPlay: false,
      hintCardIds: [],
    };

    const player = this.getPlayerById(playerId);
    if (!player || player.seatIndex !== this.state.turnSeat) {
      return empty;
    }

    if (this.state.phase === "bidding") {
      if (this.ddzBidMode === "rob") {
        const isCall = this.state.bidSubPhase === "call";
        return {
          isMyTurn: true,
          phase: "bidding",
          ddzBidMode: this.ddzBidMode,
          bidSubPhase: this.state.bidSubPhase,
          canCallLandlord: isCall,
          canRobLandlord: !isCall,
          canPassBid: true,
          validBids: [0, 1],
          canPlay: false,
          canPass: false,
          mustPlay: false,
          hintCardIds: [],
        };
      }
      const validBids = [0];
      for (let b = 1; b <= 3; b++) {
        if (b > this.state.bidScore) validBids.push(b);
      }
      return {
        isMyTurn: true,
        phase: "bidding",
        ddzBidMode: this.ddzBidMode,
        bidSubPhase: "score",
        canCallLandlord: false,
        canRobLandlord: false,
        canPassBid: true,
        validBids,
        canPlay: false,
        canPass: false,
        mustPlay: false,
        hintCardIds: [],
      };
    }

    if (this.state.phase === "playing") {
      const mustPlay =
        this.state.lastPlay === null || this.state.lastPlaySeat === player.seatIndex;
      const hint = findDdzHint(player.cards, mustPlay ? null : this.state.lastPlay);
      return {
        isMyTurn: true,
        phase: "playing",
        ddzBidMode: this.ddzBidMode,
        bidSubPhase: this.state.bidSubPhase,
        canCallLandlord: false,
        canRobLandlord: false,
        canPassBid: false,
        validBids: [],
        canPlay: Boolean(hint && hint.length > 0),
        canPass: !mustPlay,
        mustPlay,
        hintCardIds: hint || [],
      };
    }

    return empty;
  }

  applyAction(playerId, action, payloadOrValue = null, speech = "", actionTextOverride = "") {
    const player = this.getPlayerById(playerId);
    if (!player) throw new EngineError("PLAYER_NOT_FOUND", "玩家不在牌桌中");
    if (this.state.phase !== "bidding" && this.state.phase !== "playing") {
      throw new EngineError("INVALID_PHASE", "当前阶段不能执行牌局动作");
    }
    if (player.seatIndex !== this.state.turnSeat) {
      throw new EngineError("NOT_YOUR_TURN", "尚未轮到你行动");
    }

    const normalizedAction = String(action || "").toLowerCase();

    if (this.state.phase === "bidding") {
      if (this.ddzBidMode === "rob") {
        let bid;
        if (normalizedAction === "call") {
          if (this.state.bidSubPhase !== "call") {
            throw new EngineError("INVALID_ACTION", "当前阶段不能叫地主");
          }
          bid = 1;
        } else if (normalizedAction === "rob") {
          if (this.state.bidSubPhase !== "rob") {
            throw new EngineError("INVALID_ACTION", "当前阶段不能抢地主");
          }
          bid = 1;
        } else if (normalizedAction === "pass_bid") {
          bid = 0;
        } else if (normalizedAction === "bid") {
          const rawBid =
            payloadOrValue !== null && typeof payloadOrValue === "object"
              ? payloadOrValue.bid
              : payloadOrValue;
          bid = Number(rawBid);
        } else {
          throw new EngineError("INVALID_ACTION", "叫抢阶段仅支持 bid/call/rob/pass_bid 动作");
        }

        if (!Number.isInteger(bid) || (bid !== 0 && bid !== 1)) {
          throw new EngineError("INVALID_BID", `叫抢模式非法值: ${bid}`);
        }

        if (this.state.bidSubPhase === "call") {
          player.bid = bid;
          player.lastAction = bid === 1 ? "叫地主" : "不叫";
          player.actionText = actionTextOverride || player.lastAction;
          if (speech) player.bubble = speech;

          this.state.bidTurns += 1;

          this.state.lastEvent = {
            type: "ddz_bid",
            ddzBidMode: "rob",
            bidSubPhase: "call",
            playerId: player.playerId,
            seatIndex: player.seatIndex,
            bid,
            bidScore: bid === 1 ? 1 : this.state.bidScore,
            multiplier: this.state.multiplier,
            robCount: this.state.robCount,
            actionText: player.actionText,
          };

          if (bid === 0) {
            this.state.passedCallSeats.add(player.seatIndex);
            if (this.state.bidTurns >= 3) {
              if (this.state.redealCount < 3) {
                this._dealCards(this.state.redealCount + 1);
                const first = this.getPlayerBySeat(this.state.firstBidSeat);
                this.state.message = `三人均不叫，第 ${this.state.redealCount} 次重新发牌（${first.nickname} 先叫）`;
                this.state.lastEvent = {
                  type: "ddz_redeal",
                  redealCount: this.state.redealCount,
                  firstBidSeat: this.state.firstBidSeat,
                };
                return this.state;
              }
              this.state.bidScore = 1;
              this._appointLandlord(this.state.firstBidSeat, true);
              return this.state;
            }
            this.state.turnSeat = this._nextSeat(player.seatIndex);
            this.state.message = `${player.nickname} ${player.actionText}`;
            return this.state;
          }

          // bid === 1: 叫地主
          this.state.callerSeat = player.seatIndex;
          this.state.highestBidder = player.seatIndex;
          this.state.bidScore = 1;
          this.state.multiplier = 1;
          const n1 = this._nextSeat(player.seatIndex);
          const n2 = this._nextSeat(n1);
          this.state.robQueue = [n1, n2].filter((s) => !this.state.passedCallSeats.has(s));

          if (this.state.robQueue.length === 0) {
            this._appointLandlord(player.seatIndex, false);
            return this.state;
          }

          this.state.bidSubPhase = "rob";
          this.state.turnSeat = this.state.robQueue[0];
          const nextP = this.getPlayerBySeat(this.state.turnSeat);
          this.state.message = `${player.nickname} 叫地主，等待 ${nextP.nickname} 决定是否抢地主`;
          return this.state;
        }

        // bidSubPhase === "rob"
        player.bid = bid;
        if (bid === 1) {
          this.state.highestBidder = player.seatIndex;
          this.state.robCount += 1;
          this.state.multiplier *= 2;
          player.lastAction = "抢地主!";
        } else {
          player.lastAction = "不抢";
        }
        player.actionText = actionTextOverride || player.lastAction;
        if (speech) player.bubble = speech;

        if (player.seatIndex === this.state.callerSeat) {
          this.state.callerRobDecided = true;
        }

        this.state.lastEvent = {
          type: "ddz_bid",
          ddzBidMode: "rob",
          bidSubPhase: "rob",
          playerId: player.playerId,
          seatIndex: player.seatIndex,
          bid,
          bidScore: this.state.bidScore,
          multiplier: this.state.multiplier,
          robCount: this.state.robCount,
          actionText: player.actionText,
        };

        this.state.robQueue.shift();
        if (this.state.robQueue.length === 0) {
          if (this.state.robCount > 0 && !this.state.callerRobDecided) {
            this.state.robQueue.push(this.state.callerSeat);
            this.state.turnSeat = this.state.callerSeat;
            const caller = this.getPlayerBySeat(this.state.callerSeat);
            this.state.message = `${player.nickname} ${player.actionText}，轮到 ${caller.nickname} 决定是否反抢`;
            return this.state;
          }
          this._appointLandlord(this.state.highestBidder, false);
          return this.state;
        }

        this.state.turnSeat = this.state.robQueue[0];
        this.state.message = `${player.nickname} ${player.actionText}`;
        return this.state;
      }

      if (normalizedAction !== "bid" && normalizedAction !== "pass_bid") {
        throw new EngineError("INVALID_ACTION", "叫分阶段仅支持 bid 动作");
      }
      const rawBid =
        normalizedAction === "pass_bid"
          ? 0
          : payloadOrValue !== null && typeof payloadOrValue === "object"
            ? payloadOrValue.bid
            : payloadOrValue;
      const bid = Number(rawBid);
      if (!Number.isInteger(bid) || (bid !== 0 && (bid < 1 || bid > 3 || bid <= this.state.bidScore))) {
        throw new EngineError("INVALID_BID", `非法叫分: ${rawBid}`);
      }

      player.bid = bid;
      player.lastAction = bid === 0 ? "不叫" : `叫 ${bid} 分`;
      player.actionText = actionTextOverride || player.lastAction;
      if (speech) player.bubble = speech;

      this.state.bidTurns += 1;
      if (bid > this.state.bidScore) {
        this.state.bidScore = bid;
        this.state.highestBidder = player.seatIndex;
      }

      this.state.lastEvent = {
        type: "ddz_bid",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        bid,
        bidScore: this.state.bidScore,
        actionText: player.actionText,
      };

      if (bid === 3) {
        this._appointLandlord(player.seatIndex, false);
        return this.state;
      }

      if (this.state.bidTurns >= 3) {
        if (this.state.highestBidder >= 0) {
          this._appointLandlord(this.state.highestBidder, false);
          return this.state;
        }
        // 全员不叫：最多重发 3 次，第 3 次重发后强制由先叫位以 1 分坐庄地主
        if (this.state.redealCount < 3) {
          this._dealCards(this.state.redealCount + 1);
          const first = this.getPlayerBySeat(this.state.firstBidSeat);
          this.state.message = `三人均不叫，第 ${this.state.redealCount} 次重新发牌（${first.nickname} 先叫）`;
          this.state.lastEvent = {
            type: "ddz_redeal",
            redealCount: this.state.redealCount,
            firstBidSeat: this.state.firstBidSeat,
          };
          return this.state;
        }
        this.state.bidScore = 1;
        this._appointLandlord(this.state.firstBidSeat, true);
        return this.state;
      }

      this.state.turnSeat = this._nextSeat(player.seatIndex);
      this.state.message = `${player.nickname} ${player.actionText}`;
      return this.state;
    }

    // playing phase
    if (normalizedAction === "pass") {
      if (this.state.lastPlay === null || this.state.lastPlaySeat === player.seatIndex) {
        throw new EngineError("MUST_PLAY", "本轮由你先出牌，不能不出");
      }

      player.lastAction = "不出";
      player.actionText = actionTextOverride || "不出";
      player.lastPlayedCards = [];
      if (speech) player.bubble = speech;

      this.state.lastEvent = {
        type: "ddz_pass",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        actionText: player.actionText,
      };

      const nextSeat = this._nextSeat(player.seatIndex);
      this.state.turnSeat = nextSeat;
      if (nextSeat === this.state.lastPlaySeat) {
        this.state.lastPlay = null;
        this.state.lastPlaySeat = -1;
        for (const p of this.state.players) {
          p.lastPlayedCards = [];
        }
        const leader = this.getPlayerBySeat(nextSeat);
        this.state.message = `${leader.nickname} 获得新一轮出牌权`;
      } else {
        this.state.message = `${player.nickname} 不出`;
      }
      return this.state;
    }

    if (normalizedAction === "play") {
      const cardIds = Array.isArray(payloadOrValue)
        ? payloadOrValue
        : payloadOrValue && Array.isArray(payloadOrValue.cardIds)
          ? payloadOrValue.cardIds
          : null;

      if (!Array.isArray(cardIds) || cardIds.length === 0) {
        throw new EngineError("INVALID_CARDS", "请至少选择一张牌出牌");
      }

      const uniqueIds = new Set(cardIds);
      if (uniqueIds.size !== cardIds.length) {
        throw new EngineError("INVALID_CARDS", "出牌列表包含重复卡牌");
      }

      const handMap = new Map(player.cards.map((c) => [c.id, c]));
      const selectedCards = [];
      for (const id of cardIds) {
        const card = handMap.get(id);
        if (!card) {
          throw new EngineError("INVALID_CARDS", `手牌中不存在卡牌 ${id}`);
        }
        selectedCards.push(card);
      }

      const sortedSelected = sortDdzCards(selectedCards);
      const classified = classifyDdzPlay(sortedSelected);
      if (!classified) {
        throw new EngineError("INVALID_PLAY", "不合法的斗地主出牌牌型");
      }

      const mustLead =
        this.state.lastPlay === null || this.state.lastPlaySeat === player.seatIndex;
      if (!mustLead && !canBeatDdzPlay(classified, this.state.lastPlay)) {
        throw new EngineError("CANNOT_BEAT", "所出牌型无法压过上家");
      }

      if (mustLead) {
        for (const p of this.state.players) {
          p.lastPlayedCards = [];
          p.lastAction = "";
          p.actionText = "";
        }
      }

      player.cards = player.cards.filter((c) => !uniqueIds.has(c.id));
      const fullPlay = {
        ...classified,
        cards: sortedSelected.map((c) => ({ ...c })),
        seatIndex: player.seatIndex,
        playerId: player.playerId,
      };
      this.state.lastPlay = fullPlay;
      this.state.lastPlaySeat = player.seatIndex;
      player.lastPlayedCards = sortedSelected.map((c) => ({ ...c }));
      player.lastAction = classified.typeName;
      player.actionText = actionTextOverride || classified.typeName;
      player.playCount += 1;
      if (speech) player.bubble = speech;

      if (classified.type === "bomb" || classified.type === "rocket") {
        this.state.bombCount += 1;
        this.state.multiplier *= 2;
      }

      this.state.lastEvent = {
        type: "ddz_play",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        play: fullPlay,
        multiplier: this.state.multiplier,
        bombCount: this.state.bombCount,
      };

      if (player.cards.length === 0) {
        this._finishHand(player);
        return this.state;
      }

      this.state.turnSeat = this._nextSeat(player.seatIndex);
      this.state.message = `${player.nickname} 打出 ${classified.typeName}`;
      return this.state;
    }

    throw new EngineError("INVALID_ACTION", `不支持的斗地主动作: ${action}`);
  }

  _finishHand(winner) {
    const landlord = this.getPlayerBySeat(this.state.landlordSeat);
    const peasants = this.state.players.filter((p) => p.seatIndex !== this.state.landlordSeat);
    const landlordWon = winner.seatIndex === this.state.landlordSeat;

    const spring = landlordWon && peasants.every((p) => p.playCount === 0);
    const antiSpring = !landlordWon && landlord.playCount <= 1;
    if (spring || antiSpring) {
      this.state.isSpring = true;
      this.state.multiplier *= 2;
      if (!Array.isArray(this.state.handSpecialEvents)) this.state.handSpecialEvents = [];
      const winList = landlordWon ? [landlord] : peasants;
      for (const wp of winList) {
        this.state.handSpecialEvents.push({
          type: "ddz_spring",
          playerId: wp.playerId,
          seatIndex: wp.seatIndex,
        });
      }
    }

    const unitDelta = this.baseBet * Math.max(1, this.state.bidScore) * this.state.multiplier;

    if (landlordWon) {
      let totalGain = 0;
      for (const peasant of peasants) {
        const loss = Math.min(peasant.chips, unitDelta);
        peasant.chips -= loss;
        peasant.deltaChips = -loss;
        peasant.winner = false;
        peasant.wonAmount = 0;
        peasant.actionText = `-${loss}`;
        totalGain += loss;
      }
      landlord.chips += totalGain;
      landlord.deltaChips = totalGain;
      landlord.winner = true;
      landlord.wonAmount = totalGain;
      landlord.actionText = `+${totalGain}`;
      this.state.winnerSide = "landlord";
    } else {
      const landlordLoss = Math.min(landlord.chips, unitDelta * 2);
      landlord.chips -= landlordLoss;
      landlord.deltaChips = -landlordLoss;
      landlord.winner = false;
      landlord.wonAmount = 0;
      landlord.actionText = `-${landlordLoss}`;

      const half = Math.floor(landlordLoss / 2);
      const rem = landlordLoss - half * 2;
      for (const peasant of peasants) {
        const gain = peasant.playerId === winner.playerId ? half + rem : half;
        peasant.chips += gain;
        peasant.deltaChips = gain;
        peasant.winner = true;
        peasant.wonAmount = gain;
        peasant.actionText = `+${gain}`;
      }
      this.state.winnerSide = "peasant";
    }

    this.state.phase = "ended";
    this.state.turnSeat = -1;
    this.state.revealAll = true;

    const springTag = spring ? "（春天 x2！）" : antiSpring ? "（反春天 x2！）" : "";
    const sideText = landlordWon
      ? `地主 ${landlord.nickname} 获胜`
      : `农民阵营获胜（${winner.nickname} 率先走牌）`;
    this.state.message = `${sideText}${springTag} · 总倍数 x${this.state.multiplier}`;

    this.state.lastEvent = {
      type: "hand_ended",
      gameType: "doudizhu",
      winnerSide: this.state.winnerSide,
      winnerSeat: winner.seatIndex,
      isSpring: this.state.isSpring,
      multiplier: this.state.multiplier,
      bombCount: this.state.bombCount,
      bidScore: this.state.bidScore,
      winners: this.state.players
        .filter((p) => p.winner)
        .map((p) => ({
          playerId: p.playerId,
          seatIndex: p.seatIndex,
          amount: p.wonAmount,
        })),
    };
  }

  getViewForPlayer(viewerPlayerId) {
    const viewer = this.getPlayerById(viewerPlayerId);
    const legalActions = this.getLegalActions(viewerPlayerId);
    const showKitty = this.state.landlordSeat >= 0 || this.state.revealAll;

    return {
      gameType: "doudizhu",
      ddzBidMode: this.ddzBidMode,
      bidSubPhase: this.state.bidSubPhase,
      callerSeat: this.state.callerSeat,
      robCount: this.state.robCount,
      handNo: this.state.handNo,
      phase: this.state.phase,
      baseBet: this.state.baseBet,
      bidScore: this.state.bidScore,
      multiplier: this.state.multiplier,
      turnSeat: this.state.turnSeat,
      landlordSeat: this.state.landlordSeat,
      lastPlaySeat: this.state.lastPlaySeat,
      lastPlay: this.state.lastPlay
        ? {
            ...this.state.lastPlay,
            cards: this.state.lastPlay.cards.map((c) => ({ ...c })),
          }
        : null,
      kittyCards: showKitty
        ? this.state.kittyCards.map((c) => ({ ...c }))
        : this.state.kittyCards.map(() => ({ hidden: true })),
      winnerSide: this.state.winnerSide,
      isSpring: this.state.isSpring,
      bombCount: this.state.bombCount,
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
        const canSeeCards = p.playerId === viewerPlayerId || this.state.revealAll;
        return {
          seatIndex: p.seatIndex,
          playerId: p.playerId,
          nickname: p.nickname,
          avatar: p.avatar,
          isAI: p.isAI,
          chips: p.chips,
          sittingOut: p.sittingOut,
          role: p.role,
          isLandlord: p.seatIndex === this.state.landlordSeat,
          bid: p.bid,
          playCount: p.playCount,
          cardCount: p.cards.length,
          lastAction: p.lastAction,
          actionText: p.actionText,
          lastPlayedCards: p.lastPlayedCards.map((c) => ({ ...c })),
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
  DDZ_TYPE_NAMES,
  createDdzDeck,
  sortDdzCards,
  classifyDdzPlay,
  canBeatDdzPlay,
  findDdzHint,
  decideDdzAI,
  DoudizhuEngine,
};
