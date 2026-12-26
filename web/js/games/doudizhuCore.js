/**
 * 欢乐斗地主纯前端 ESM 核心引擎（v2.2）
 *
 * 与服务端 engine/doudizhuEngine.js 保持 100% 一致的卡牌 ID、14 种合法牌型、
 * 压制判定、智能提示、智能 AI 与 getView() 输出结构，使 doudizhuView.js 可以用同一套状态渲染单机与联机。
 */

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

export const DDZ_TYPE_NAMES = {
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

export function createDdzDeck(randInt = randomInt) {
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

export function sortDdzCards(cards) {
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
 * 完整 54 张斗地主 14 种牌型识别
 */
export function classifyDdzPlay(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return null;
  const n = cards.length;
  const freq = new Map();
  for (const c of cards) {
    if (!c || typeof c.value !== "number") return null;
    freq.set(c.value, (freq.get(c.value) || 0) + 1);
  }

  const ranksAsc = Array.from(freq.keys()).sort((a, b) => a - b);
  const countGroups = Array.from(freq.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  if (n === 1) {
    return makePlay("single", ranksAsc[0], 1, 1);
  }

  if (n === 2) {
    if (freq.has(16) && freq.has(17)) {
      return makePlay("rocket", 17, 1, 2);
    }
    if (freq.size === 1) {
      return makePlay("pair", ranksAsc[0], 1, 2);
    }
    return null;
  }

  if (n === 3) {
    if (freq.size === 1) {
      return makePlay("triple", ranksAsc[0], 1, 3);
    }
    return null;
  }

  if (n === 4) {
    if (freq.size === 1) {
      return makePlay("bomb", ranksAsc[0], 1, 4);
    }
    if (countGroups[0][1] === 3 && countGroups[1][1] === 1) {
      return makePlay("triple_one", countGroups[0][0], 1, 4);
    }
    return null;
  }

  if (n === 5) {
    if (countGroups[0][1] === 3 && countGroups[1][1] === 2) {
      return makePlay("triple_two", countGroups[0][0], 1, 5);
    }
    if (freq.size === 5 && isConsecutiveRanks(ranksAsc)) {
      return makePlay("straight", ranksAsc[ranksAsc.length - 1], 5, 5);
    }
    return null;
  }

  if (n >= 5 && n <= 12 && freq.size === n && isConsecutiveRanks(ranksAsc)) {
    return makePlay("straight", ranksAsc[ranksAsc.length - 1], n, n);
  }

  if (
    n >= 6 &&
    n % 2 === 0 &&
    freq.size === n / 2 &&
    countGroups.every(([, cnt]) => cnt === 2) &&
    isConsecutiveRanks(ranksAsc)
  ) {
    return makePlay("pair_straight", ranksAsc[ranksAsc.length - 1], n / 2, n);
  }

  if (
    n >= 6 &&
    n % 3 === 0 &&
    freq.size === n / 3 &&
    countGroups.every(([, cnt]) => cnt === 3) &&
    isConsecutiveRanks(ranksAsc)
  ) {
    return makePlay("airplane", ranksAsc[ranksAsc.length - 1], n / 3, n);
  }

  if (n === 6 && countGroups[0][1] === 4) {
    return makePlay("four_two_single", countGroups[0][0], 1, 6);
  }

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

export function canBeatDdzPlay(play, prevPlay) {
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
 * 列出所有可合法压制的候选提示（按推荐顺序，供玩家多次点击「提示」循环切换）
 */
export function findAllDdzHints(handCards, prevPlay) {
  if (!Array.isArray(handCards) || handCards.length === 0) return [];
  const sorted = sortDdzCards(handCards);
  const byRank = groupCardsByRank(sorted);
  const ranksAsc = Array.from(byRank.keys()).sort((a, b) => a - b);
  const results = [];
  const seen = new Set();

  const pushIds = (cards) => {
    if (!cards || cards.length === 0) return;
    const ids = cards.map((c) => c.id);
    const key = ids.slice().sort().join(",");
    if (!seen.has(key)) {
      seen.add(key);
      results.push(ids);
    }
  };

  if (!prevPlay) {
    if (classifyDdzPlay(sorted)) {
      pushIds(sorted);
    }
    const lead = chooseDdzLeadCards(sorted, 10);
    if (lead) pushIds(lead);
    for (const r of ranksAsc) {
      const list = byRank.get(r);
      pushIds([list[0]]);
      if (list.length >= 2) pushIds(list.slice(0, 2));
      if (list.length >= 3) pushIds(list.slice(0, 3));
      if (results.length >= 8) break;
    }
    return results;
  }

  if (prevPlay.type === "rocket") return [];

  const targetType = prevPlay.type;
  const targetRank = prevPlay.mainRank;
  const targetLen = prevPlay.length;

  if (targetType === "single") {
    for (const allowBomb of [false, true]) {
      for (const r of ranksAsc) {
        if (r <= targetRank) continue;
        const list = byRank.get(r);
        if (!allowBomb && list.length === 4) continue;
        pushIds([list[0]]);
      }
    }
  } else if (targetType === "pair") {
    for (const allowBomb of [false, true]) {
      for (const r of ranksAsc) {
        if (r <= targetRank) continue;
        const list = byRank.get(r);
        if (list.length < 2) continue;
        if (!allowBomb && list.length === 4) continue;
        pushIds([list[0], list[1]]);
      }
    }
  } else if (targetType === "triple") {
    for (const allowBomb of [false, true]) {
      for (const r of ranksAsc) {
        if (r <= targetRank) continue;
        const list = byRank.get(r);
        if (list.length < 3) continue;
        if (!allowBomb && list.length === 4) continue;
        pushIds([list[0], list[1], list[2]]);
      }
    }
  } else if (targetType === "triple_one" && sorted.length >= 4) {
    for (const allowBomb of [false, true]) {
      for (const r of ranksAsc) {
        if (r <= targetRank) continue;
        const list = byRank.get(r);
        if (list.length < 3) continue;
        if (!allowBomb && list.length === 4) continue;
        const base = list.slice(0, 3);
        const wing = pickSmallestSingles(sorted, new Set(base.map((c) => c.id)), 1);
        if (wing && canBeatDdzPlay(classifyDdzPlay([...base, ...wing]), prevPlay)) {
          pushIds([...base, ...wing]);
        }
      }
    }
  } else if (targetType === "triple_two" && sorted.length >= 5) {
    for (const allowBomb of [false, true]) {
      for (const r of ranksAsc) {
        if (r <= targetRank) continue;
        const list = byRank.get(r);
        if (list.length < 3) continue;
        if (!allowBomb && list.length === 4) continue;
        const base = list.slice(0, 3);
        const wing = pickSmallestPairs(sorted, new Set(base.map((c) => c.id)), 1);
        if (wing && canBeatDdzPlay(classifyDdzPlay([...base, ...wing]), prevPlay)) {
          pushIds([...base, ...wing]);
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
      if (ok && canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) pushIds(cand);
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
      if (ok && canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) pushIds(cand);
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
      if (ok && canBeatDdzPlay(classifyDdzPlay(cand), prevPlay)) pushIds(cand);
    }
  } else if (targetType === "airplane_single" && sorted.length >= targetLen * 4) {
    const k = targetLen;
    for (let start = targetRank - k + 2; start <= 14 - k + 1; start++) {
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
      const wings = pickSmallestSingles(sorted, new Set(base.map((c) => c.id)), k);
      if (wings && canBeatDdzPlay(classifyDdzPlay([...base, ...wings]), prevPlay)) {
        pushIds([...base, ...wings]);
      }
    }
  } else if (targetType === "airplane_pair" && sorted.length >= targetLen * 5) {
    const k = targetLen;
    for (let start = targetRank - k + 2; start <= 14 - k + 1; start++) {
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
      const wings = pickSmallestPairs(sorted, new Set(base.map((c) => c.id)), k);
      if (wings && canBeatDdzPlay(classifyDdzPlay([...base, ...wings]), prevPlay)) {
        pushIds([...base, ...wings]);
      }
    }
  } else if (targetType === "four_two_single" && sorted.length >= 6) {
    for (const r of ranksAsc) {
      if (r <= targetRank) continue;
      const list = byRank.get(r);
      if (list.length !== 4) continue;
      const base = list.slice(0, 4);
      const wings = pickSmallestSingles(sorted, new Set(base.map((c) => c.id)), 2);
      if (wings && canBeatDdzPlay(classifyDdzPlay([...base, ...wings]), prevPlay)) {
        pushIds([...base, ...wings]);
      }
    }
  } else if (targetType === "four_two_pair" && sorted.length >= 8) {
    for (const r of ranksAsc) {
      if (r <= targetRank) continue;
      const list = byRank.get(r);
      if (list.length !== 4) continue;
      const base = list.slice(0, 4);
      const wings = pickSmallestPairs(sorted, new Set(base.map((c) => c.id)), 2);
      if (wings && canBeatDdzPlay(classifyDdzPlay([...base, ...wings]), prevPlay)) {
        pushIds([...base, ...wings]);
      }
    }
  } else if (targetType === "bomb") {
    for (const r of ranksAsc) {
      if (r > targetRank && byRank.get(r).length === 4) {
        pushIds(byRank.get(r).slice(0, 4));
      }
    }
  }

  if (targetType !== "bomb") {
    for (const r of ranksAsc) {
      if (byRank.get(r).length === 4) {
        pushIds(byRank.get(r).slice(0, 4));
      }
    }
  }

  const rocket = findRocketCards(sorted);
  if (rocket) pushIds(rocket);

  return results;
}

export function findDdzHint(handCards, prevPlay) {
  if (!Array.isArray(handCards) || handCards.length === 0) return null;
  if (!prevPlay) {
    const sorted = sortDdzCards(handCards);
    if (classifyDdzPlay(sorted)) return sorted.map((c) => c.id);
    const byRank = groupCardsByRank(sorted);
    const ranksAsc = Array.from(byRank.keys()).sort((a, b) => a - b);
    return [byRank.get(ranksAsc[0])[0].id];
  }
  const all = findAllDdzHints(handCards, prevPlay);
  return all.length > 0 ? all[0] : null;
}

function chooseDdzLeadCards(handCards, enemyMinCards) {
  const sorted = sortDdzCards(handCards);
  if (classifyDdzPlay(sorted)) {
    return sorted;
  }

  const byRank = groupCardsByRank(sorted);
  const ranksAsc = Array.from(byRank.keys()).sort((a, b) => a - b);
  const bombRanks = new Set(ranksAsc.filter((r) => byRank.get(r).length === 4));
  const hasRocket = byRank.has(16) && byRank.has(17);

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
  if (bestPairRun) return bestPairRun;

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

  for (const r of ranksAsc) {
    const list = byRank.get(r);
    if (list.length === 2 && r <= 13) return list.slice();
  }

  for (const r of ranksAsc) {
    const list = byRank.get(r);
    if (list.length === 1 && !(hasRocket && (r === 16 || r === 17))) {
      return [list[0]];
    }
  }

  for (const r of ranksAsc) {
    if (!bombRanks.has(r)) {
      const list = byRank.get(r);
      return list.length === 2 ? list.slice() : [list[0]];
    }
  }

  const bomb = findSmallestBombCards(sorted, 0);
  if (bomb) return bomb;
  const rocket = findRocketCards(sorted);
  if (rocket) return rocket;
  return [sorted[sorted.length - 1]];
}

export function decideDdzAI(state, aiPlayer, legal) {
  if (!legal || !legal.isMyTurn) {
    return { action: "pass", speech: "" };
  }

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
      if (state.bidSubPhase === "rob") {
        const threshold = 7.5 + (Number(state.robCount) || 0) * 1.8;
        const doRob = score >= threshold;
        return {
          action: "bid",
          bid: doRob ? 1 : 0,
          speech: doRob ? "这牌得抢，我抢地主！" : "让给你吧，不抢。",
        };
      }
      const doCall = score >= 5.5;
      return {
        action: "bid",
        bid: doCall ? 1 : 0,
        speech: doCall ? "我叫地主！" : "牌太散，不叫。",
      };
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

  const enemies = state.players.filter((p) => {
    if (p.seatIndex === aiPlayer.seatIndex) return false;
    if (aiPlayer.seatIndex === state.landlordSeat) return true;
    return p.seatIndex === state.landlordSeat;
  });
  const enemyMinCards =
    enemies.length > 0 ? Math.min(...enemies.map((e) => e.cards.length)) : 17;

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

  if (hintIds.length === aiPlayer.cards.length) {
    return { action: "play", cardIds: hintIds, speech: "走牌赢下这局！" };
  }

  const isTeammateLast =
    aiPlayer.seatIndex !== state.landlordSeat &&
    state.lastPlaySeat >= 0 &&
    state.lastPlaySeat !== state.landlordSeat &&
    state.lastPlaySeat !== aiPlayer.seatIndex;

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

const OFFLINE_DDZ_OPPONENTS = [
  { playerId: "ai_1", seatIndex: 1, nickname: "茶博士 · 老陈", avatar: "🍵", isAI: true },
  { playerId: "ai_2", seatIndex: 2, nickname: "雀神 · 红玉", avatar: "🏮", isAI: true },
];

export class OfflineDoudizhuEngine {
  constructor(options = {}) {
    this.baseBet = Math.max(1, Math.trunc(options.baseBet || 10));
    this.startingChips = Math.max(this.baseBet * 10, Math.trunc(options.startingChips || 1000));
    this.ddzBidMode = options.ddzBidMode === "score" ? "score" : "rob";
    this.deckFactory = options.deckFactory || (() => createDdzDeck());
    this.humanPlayerId = options.humanPlayerId || "you";
    this.humanNickname = options.humanNickname || "你";
    this.humanAvatar = options.humanAvatar || "🤠";
    this.reset();
  }

  setBidMode(mode) {
    const normalized = mode === "score" ? "score" : "rob";
    this.ddzBidMode = normalized;
    if (this.state && (this.state.phase === "idle" || this.state.phase === "ended")) {
      this.state.ddzBidMode = normalized;
      this.state.bidSubPhase = normalized === "rob" ? "call" : "score";
      this.state.callerSeat = -1;
      this.state.robCount = 0;
      this.state.robQueue = [];
      this.state.callerRobDecided = false;
      this.state.passedCallSeats = [];
      if (this.state.phase === "idle") {
        this.state.message =
          normalized === "rob"
            ? "点击「开始牌局」开启抢地主模式"
            : "点击「开始牌局」开启叫分制斗地主";
      }
    }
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
      ...OFFLINE_DDZ_OPPONENTS,
    ];

    this.state = {
      gameType: "doudizhu",
      handNo: 0,
      phase: "idle",
      baseBet: this.baseBet,
      ddzBidMode: this.ddzBidMode,
      bidSubPhase: this.ddzBidMode === "rob" ? "call" : "score",
      callerSeat: -1,
      robCount: 0,
      robQueue: [],
      callerRobDecided: false,
      passedCallSeats: [],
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
      message:
        this.ddzBidMode === "rob"
          ? "点击「开始牌局」开启抢地主模式"
          : "点击「开始牌局」开启叫分制斗地主",
      lastEvent: null,
      players: players.map((p) => ({
        playerId: p.playerId,
        seatIndex: p.seatIndex,
        nickname: p.nickname,
        avatar: p.avatar,
        isAI: Boolean(p.isAI),
        chips: this.startingChips,
        sittingOut: false,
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

  _dealCards(redealCount) {
    const deck = this.deckFactory();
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
    this.state.ddzBidMode = this.ddzBidMode;
    this.state.bidSubPhase = this.ddzBidMode === "rob" ? "call" : "score";
    this.state.callerSeat = -1;
    this.state.robCount = 0;
    this.state.robQueue = [];
    this.state.callerRobDecided = false;
    this.state.passedCallSeats = [];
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
    this.state.revealAll = false;
    this.state.turnSeat = this.state.firstBidSeat;
  }

  startHand() {
    for (const p of this.state.players) {
      if (p.chips < this.baseBet * 6) {
        p.chips += this.startingChips;
      }
    }
    this.state.handNo += 1;
    this.state.firstBidSeat = this.state.players[(this.state.handNo - 1) % 3].seatIndex;
    this._dealCards(0);
    const first = this.getPlayerBySeat(this.state.firstBidSeat);
    this.state.message =
      this.state.ddzBidMode === "rob"
        ? `第 ${this.state.handNo} 局 · 抢地主模式（${first.nickname} 先叫地主）`
        : `第 ${this.state.handNo} 局 · 叫分抢地主（${first.nickname} 先叫）`;
    this.state.lastEvent = {
      type: "hand_started",
      gameType: "doudizhu",
      handNo: this.state.handNo,
      firstBidSeat: this.state.firstBidSeat,
      ddzBidMode: this.state.ddzBidMode,
    };
    return this.getView();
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
          : this.state.ddzBidMode === "rob"
            ? this.state.robCount > 0
              ? `地主 (抢×${this.state.robCount})`
              : "地主"
            : `地主 (${this.state.bidScore}分)`
        : "农民";
    }

    this.state.phase = "playing";
    this.state.turnSeat = landlordSeat;
    this.state.lastPlay = null;
    this.state.lastPlaySeat = -1;
    this.state.message =
      this.state.ddzBidMode === "rob"
        ? `${landlord.nickname} 成为地主（×${this.state.multiplier}倍），请先出牌`
        : `${landlord.nickname} 成为地主（${this.state.bidScore} 分），请先出牌`;
    this.state.lastEvent = {
      type: "ddz_landlord_appointed",
      landlordSeat,
      playerId: landlord.playerId,
      bidScore: this.state.bidScore,
      robCount: this.state.robCount,
      multiplier: this.state.multiplier,
      ddzBidMode: this.state.ddzBidMode,
      forced,
      kittyCards: this.state.kittyCards.map((c) => ({ ...c })),
    };
  }

  getLegalActions(playerId = this.humanPlayerId) {
    const empty = {
      isMyTurn: false,
      phase: this.state.phase,
      ddzBidMode: this.state.ddzBidMode,
      bidSubPhase: this.state.bidSubPhase,
      callerSeat: this.state.callerSeat,
      robCount: this.state.robCount,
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
    if (!player || player.seatIndex !== this.state.turnSeat) return empty;

    if (this.state.phase === "bidding") {
      if (this.state.ddzBidMode === "rob") {
        const isCall = this.state.bidSubPhase === "call";
        const isRob = this.state.bidSubPhase === "rob";
        return {
          isMyTurn: true,
          phase: "bidding",
          ddzBidMode: "rob",
          bidSubPhase: this.state.bidSubPhase,
          callerSeat: this.state.callerSeat,
          robCount: this.state.robCount,
          canCallLandlord: isCall,
          canRobLandlord: isRob,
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
        ddzBidMode: "score",
        bidSubPhase: "score",
        callerSeat: -1,
        robCount: 0,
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
        ddzBidMode: this.state.ddzBidMode,
        bidSubPhase: this.state.bidSubPhase,
        callerSeat: this.state.callerSeat,
        robCount: this.state.robCount,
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

  _advanceRobTurn(player, doAccept, speech) {
    if (this.state.bidSubPhase === "call") {
      player.bid = doAccept ? 1 : 0;
      player.lastAction = doAccept ? "叫地主" : "不叫";
      player.actionText = player.lastAction;
      if (speech) player.bubble = speech;
      this.state.bidTurns += 1;

      if (doAccept) {
        this.state.callerSeat = player.seatIndex;
        this.state.highestBidder = player.seatIndex;
        this.state.bidScore = 1;
        this.state.bidSubPhase = "rob";
        this.state.robCount = 0;
        this.state.callerRobDecided = false;

        const passedSet = new Set(this.state.passedCallSeats);
        const s1 = this._nextSeat(player.seatIndex);
        const s2 = this._nextSeat(s1);
        this.state.robQueue = [s1, s2].filter((s) => s !== player.seatIndex && !passedSet.has(s));

        this.state.lastEvent = {
          type: "ddz_bid",
          playerId: player.playerId,
          seatIndex: player.seatIndex,
          bid: 1,
          bidScore: this.state.bidScore,
          bidSubPhase: "call",
          robCount: this.state.robCount,
          multiplier: this.state.multiplier,
          actionText: player.actionText,
        };

        if (this.state.robQueue.length === 0) {
          this._appointLandlord(player.seatIndex, false);
          return this.getView();
        }
        this.state.turnSeat = this.state.robQueue.shift();
        const nextP = this.getPlayerBySeat(this.state.turnSeat);
        this.state.message = `${player.nickname} 叫地主！等待 ${nextP.nickname} 抢地主`;
        return this.getView();
      }

      // 不叫
      if (!this.state.passedCallSeats.includes(player.seatIndex)) {
        this.state.passedCallSeats.push(player.seatIndex);
      }
      this.state.lastEvent = {
        type: "ddz_bid",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        bid: 0,
        bidScore: this.state.bidScore,
        bidSubPhase: "call",
        robCount: this.state.robCount,
        multiplier: this.state.multiplier,
        actionText: player.actionText,
      };

      if (this.state.bidTurns >= 3) {
        if (this.state.redealCount < 3) {
          this._dealCards(this.state.redealCount + 1);
          const first = this.getPlayerBySeat(this.state.firstBidSeat);
          this.state.message = `三人均不叫，第 ${this.state.redealCount} 次重新发牌（${first.nickname} 先叫）`;
          this.state.lastEvent = {
            type: "ddz_redeal",
            redealCount: this.state.redealCount,
            firstBidSeat: this.state.firstBidSeat,
            ddzBidMode: "rob",
          };
          return this.getView();
        }
        this.state.bidScore = 1;
        this._appointLandlord(this.state.firstBidSeat, true);
        return this.getView();
      }

      this.state.turnSeat = this._nextSeat(player.seatIndex);
      this.state.message = `${player.nickname} 不叫`;
      return this.getView();
    }

    // bidSubPhase === "rob"
    const isCallerFinalTurn =
      player.seatIndex === this.state.callerSeat && this.state.robCount > 0 && !this.state.callerRobDecided;

    player.bid = doAccept ? 2 : 0;
    player.lastAction = doAccept ? "抢地主" : "不抢";
    player.actionText = doAccept ? "抢地主 ×2" : "不抢";
    if (speech) player.bubble = speech;

    if (doAccept) {
      this.state.robCount += 1;
      this.state.multiplier *= 2;
      this.state.highestBidder = player.seatIndex;
    }

    this.state.lastEvent = {
      type: "ddz_bid",
      playerId: player.playerId,
      seatIndex: player.seatIndex,
      bid: doAccept ? 3 : 0,
      bidScore: this.state.bidScore,
      bidSubPhase: "rob",
      robCount: this.state.robCount,
      multiplier: this.state.multiplier,
      actionText: player.actionText,
    };

    if (isCallerFinalTurn) {
      this.state.callerRobDecided = true;
      this._appointLandlord(this.state.highestBidder, false);
      return this.getView();
    }

    if (this.state.robQueue.length > 0) {
      this.state.turnSeat = this.state.robQueue.shift();
      const nextP = this.getPlayerBySeat(this.state.turnSeat);
      this.state.message = `${player.nickname} ${player.lastAction} · 轮到 ${nextP.nickname}`;
      return this.getView();
    }

    if (this.state.robCount > 0 && !this.state.callerRobDecided) {
      this.state.turnSeat = this.state.callerSeat;
      const caller = this.getPlayerBySeat(this.state.callerSeat);
      this.state.message = `${player.nickname} ${player.lastAction} · 轮到 ${caller.nickname} 反抢地主`;
      return this.getView();
    }

    this._appointLandlord(this.state.highestBidder, false);
    return this.getView();
  }

  applyAction(playerId, action, payloadOrValue = null, speech = "") {
    const player = this.getPlayerById(playerId);
    if (!player) throw new Error("玩家不在牌桌中");
    if (this.state.phase !== "bidding" && this.state.phase !== "playing") {
      throw new Error("当前阶段不能执行牌局动作");
    }
    if (player.seatIndex !== this.state.turnSeat) {
      throw new Error("尚未轮到你行动");
    }

    const act = String(action || "").toLowerCase();

    if (this.state.phase === "bidding") {
      if (this.state.ddzBidMode === "rob") {
        let doAccept = false;
        if (act === "call" || act === "rob") {
          doAccept = true;
        } else if (act === "pass") {
          doAccept = false;
        } else if (act === "bid") {
          const rawBid =
            payloadOrValue !== null && typeof payloadOrValue === "object"
              ? payloadOrValue.bid
              : payloadOrValue;
          const num = Number(rawBid);
          if (num !== 0 && num !== 1) {
            throw new Error(`抢地主模式非法操作值: ${rawBid}`);
          }
          doAccept = num === 1;
        } else {
          throw new Error("叫/抢地主阶段仅支持叫地主、抢地主或不叫/不抢");
        }
        return this._advanceRobTurn(player, doAccept, speech);
      }

      if (act !== "bid" && act !== "pass") throw new Error("叫分阶段仅支持叫分");
      const rawBid =
        act === "pass"
          ? 0
          : payloadOrValue !== null && typeof payloadOrValue === "object"
            ? payloadOrValue.bid
            : payloadOrValue;
      const bid = Number(rawBid);
      if (!Number.isInteger(bid) || (bid !== 0 && (bid < 1 || bid > 3 || bid <= this.state.bidScore))) {
        throw new Error(`非法叫分: ${rawBid}`);
      }

      player.bid = bid;
      player.lastAction = bid === 0 ? "不叫" : `叫 ${bid} 分`;
      player.actionText = player.lastAction;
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
        bidSubPhase: "score",
        robCount: 0,
        multiplier: this.state.multiplier,
        actionText: player.actionText,
      };

      if (bid === 3) {
        this._appointLandlord(player.seatIndex, false);
        return this.getView();
      }

      if (this.state.bidTurns >= 3) {
        if (this.state.highestBidder >= 0) {
          this._appointLandlord(this.state.highestBidder, false);
          return this.getView();
        }
        if (this.state.redealCount < 3) {
          this._dealCards(this.state.redealCount + 1);
          const first = this.getPlayerBySeat(this.state.firstBidSeat);
          this.state.message = `三人均不叫，第 ${this.state.redealCount} 次重新发牌（${first.nickname} 先叫）`;
          this.state.lastEvent = {
            type: "ddz_redeal",
            redealCount: this.state.redealCount,
            firstBidSeat: this.state.firstBidSeat,
            ddzBidMode: "score",
          };
          return this.getView();
        }
        this.state.bidScore = 1;
        this._appointLandlord(this.state.firstBidSeat, true);
        return this.getView();
      }

      this.state.turnSeat = this._nextSeat(player.seatIndex);
      this.state.message = `${player.nickname} ${player.actionText}`;
      return this.getView();
    }

    if (act === "pass") {
      if (this.state.lastPlay === null || this.state.lastPlaySeat === player.seatIndex) {
        throw new Error("本轮由你先出牌，不能不出");
      }
      player.lastAction = "不出";
      player.actionText = "不出";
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
      return this.getView();
    }

    if (act === "play") {
      const cardIds = Array.isArray(payloadOrValue)
        ? payloadOrValue
        : payloadOrValue && Array.isArray(payloadOrValue.cardIds)
          ? payloadOrValue.cardIds
          : null;
      if (!Array.isArray(cardIds) || cardIds.length === 0) {
        throw new Error("请至少选择一张牌出牌");
      }
      const uniqueIds = new Set(cardIds);
      const handMap = new Map(player.cards.map((c) => [c.id, c]));
      const selectedCards = [];
      for (const id of uniqueIds) {
        const card = handMap.get(id);
        if (!card) throw new Error("手牌中不存在所选卡牌");
        selectedCards.push(card);
      }

      const sortedSelected = sortDdzCards(selectedCards);
      const classified = classifyDdzPlay(sortedSelected);
      if (!classified) throw new Error("不合法的出牌牌型");

      const mustLead =
        this.state.lastPlay === null || this.state.lastPlaySeat === player.seatIndex;
      if (!mustLead && !canBeatDdzPlay(classified, this.state.lastPlay)) {
        throw new Error("所选牌型无法压过上家");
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
      player.actionText = classified.typeName;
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
        return this.getView();
      }

      this.state.turnSeat = this._nextSeat(player.seatIndex);
      this.state.message = `${player.nickname} 打出 ${classified.typeName}`;
      return this.getView();
    }

    throw new Error(`不支持的动作: ${action}`);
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

  isAITurn() {
    if (this.state.phase !== "bidding" && this.state.phase !== "playing") return false;
    const p = this.getPlayerBySeat(this.state.turnSeat);
    return Boolean(p && p.isAI);
  }

  stepAI() {
    if (!this.isAITurn()) return null;
    const ai = this.getPlayerBySeat(this.state.turnSeat);
    const legal = this.getLegalActions(ai.playerId);
    const decision = decideDdzAI(this.state, ai, legal);
    const payload =
      decision.action === "bid"
        ? { bid: decision.bid }
        : decision.action === "play"
          ? { cardIds: decision.cardIds }
          : null;
    return this.applyAction(ai.playerId, decision.action, payload, decision.speech);
  }

  getView(viewerPlayerId = this.humanPlayerId) {
    const viewer = this.getPlayerById(viewerPlayerId);
    const legalActions = this.getLegalActions(viewerPlayerId);
    const showKitty = this.state.landlordSeat >= 0 || this.state.revealAll;

    return {
      gameType: "doudizhu",
      handNo: this.state.handNo,
      phase: this.state.phase,
      baseBet: this.state.baseBet,
      ddzBidMode: this.state.ddzBidMode,
      bidSubPhase: this.state.bidSubPhase,
      callerSeat: this.state.callerSeat,
      robCount: this.state.robCount,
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
      turnTimeoutSec: 0,
      message: this.state.message,
      lastEvent: this.state.lastEvent,
      myPlayerId: viewer ? viewer.playerId : null,
      mySeatIndex: viewer ? viewer.seatIndex : -1,
      hostId: this.humanPlayerId,
      legalActions,
      seats: this.state.players.map((p) => {
        const canSeeCards = p.playerId === viewerPlayerId || this.state.revealAll;
        return {
          seatIndex: p.seatIndex,
          playerId: p.playerId,
          nickname: p.nickname,
          avatar: p.avatar,
          isAI: p.isAI,
          connected: true,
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

export default OfflineDoudizhuEngine;
