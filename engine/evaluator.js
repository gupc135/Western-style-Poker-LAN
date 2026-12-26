"use strict";

const crypto = require("crypto");

const SUITS = [
  { symbol: "♠", color: "black" },
  { symbol: "♥", color: "red" },
  { symbol: "♦", color: "red" },
  { symbol: "♣", color: "black" },
];

const RANKS = [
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

const HAND_CATEGORIES = [
  "高牌",
  "一对",
  "两对",
  "三条",
  "顺子",
  "同花",
  "葫芦",
  "四条",
  "同花顺",
  "皇家同花顺",
];

function secureRandomInt(maxExclusive) {
  return crypto.randomInt(0, maxExclusive);
}

function shuffle(arr, randInt = secureRandomInt) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createDeck(randInt = secureRandomInt) {
  const deck = [];
  for (const s of SUITS) {
    for (const r of RANKS) {
      deck.push({ suit: s.symbol, color: s.color, label: r.label, value: r.value });
    }
  }
  return shuffle(deck, randInt);
}

/* =========================================================
   完整 5 张 & 7 选 5 德州扑克牌型评估器（复用原 holdem.js 算法）
   ========================================================= */
function evaluate5(cards) {
  const values = [0, 0, 0, 0, 0];
  const counts = new Uint8Array(15);
  let isFlush = true;
  const suit = cards[0].suit;

  for (let i = 0; i < 5; i++) {
    const card = cards[i];
    values[i] = card.value;
    counts[card.value]++;
    if (card.suit !== suit) isFlush = false;
  }

  for (let i = 1; i < 5; i++) {
    const value = values[i];
    let j = i - 1;
    while (j >= 0 && values[j] < value) {
      values[j + 1] = values[j];
      j--;
    }
    values[j + 1] = value;
  }

  const groups = [];
  for (let value = 14; value >= 2; value--) {
    if (counts[value] > 0) groups.push([value, counts[value]]);
  }
  groups.sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  let isStraight = false;
  let straightHigh = 0;
  if (groups.length === 5) {
    if (values[0] - values[4] === 4) {
      isStraight = true;
      straightHigh = values[0];
    } else if (
      values[0] === 14 &&
      values[1] === 5 &&
      values[2] === 4 &&
      values[3] === 3 &&
      values[4] === 2
    ) {
      isStraight = true;
      straightHigh = 5;
    }
  }

  let category = 0;
  let score = 0;
  if (isStraight && isFlush) {
    category = straightHigh === 14 ? 9 : 8;
    score = category * 1e10 + straightHigh * 50625;
  } else if (groups[0][1] === 4) {
    category = 7;
    score = category * 1e10 + groups[0][0] * 50625 + groups[1][0] * 3375;
  } else if (groups[0][1] === 3 && groups[1][1] === 2) {
    category = 6;
    score = category * 1e10 + groups[0][0] * 50625 + groups[1][0] * 3375;
  } else if (isFlush) {
    category = 5;
    score =
      category * 1e10 +
      values[0] * 50625 +
      values[1] * 3375 +
      values[2] * 225 +
      values[3] * 15 +
      values[4];
  } else if (isStraight) {
    category = 4;
    score = category * 1e10 + straightHigh * 50625;
  } else if (groups[0][1] === 3) {
    category = 3;
    score =
      category * 1e10 +
      groups[0][0] * 50625 +
      groups[1][0] * 3375 +
      groups[2][0] * 225;
  } else if (groups[0][1] === 2 && groups[1][1] === 2) {
    category = 2;
    score =
      category * 1e10 +
      groups[0][0] * 50625 +
      groups[1][0] * 3375 +
      groups[2][0] * 225;
  } else if (groups[0][1] === 2) {
    category = 1;
    score =
      category * 1e10 +
      groups[0][0] * 50625 +
      groups[1][0] * 3375 +
      groups[2][0] * 225 +
      groups[3][0] * 15;
  } else {
    category = 0;
    score =
      values[0] * 50625 +
      values[1] * 3375 +
      values[2] * 225 +
      values[3] * 15 +
      values[4];
  }

  return {
    category,
    name: HAND_CATEGORIES[category],
    score,
  };
}

function evaluateBest(cards) {
  if (!cards || cards.length < 5) return null;
  if (cards.length === 5) return evaluate5(cards);
  let best = null;
  const combo = [0, 0, 0, 0, 0];
  const n = cards.length;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            combo[0] = cards[a];
            combo[1] = cards[b];
            combo[2] = cards[c];
            combo[3] = cards[d];
            combo[4] = cards[e];
            const ev = evaluate5(combo);
            if (!best || ev.score > best.score) best = ev;
          }
        }
      }
    }
  }
  return best;
}

function preflopStrength(cards) {
  if (!cards || cards.length < 2) return 0.3;
  const [c1, c2] = cards;
  const hi = Math.max(c1.value, c2.value);
  const lo = Math.min(c1.value, c2.value);
  const pair = hi === lo;
  const suited = c1.suit === c2.suit;
  const gap = hi - lo;

  if (pair) {
    return Math.min(0.99, 0.52 + (hi - 2) * 0.038);
  }
  let s = (hi + lo) / 28;
  if (hi === 14) s += 0.14;
  else if (hi === 13) s += 0.08;
  else if (hi === 12) s += 0.05;
  if (suited) s += 0.06;
  if (gap === 1) s += 0.05;
  else if (gap === 2) s += 0.025;
  else if (gap >= 5) s -= 0.06;
  return Math.max(0.08, Math.min(0.92, s));
}

function monteCarloEquity(cards, board, oppCount, iterations = 300) {
  const deck = [];
  for (const s of SUITS) {
    for (const r of RANKS) {
      deck.push({ suit: s.symbol, color: s.color, label: r.label, value: r.value });
    }
  }

  const used = new Set();
  for (const c of [...cards, ...board]) used.add(`${c.suit}${c.label}`);
  const remaining = deck.filter((c) => !used.has(`${c.suit}${c.label}`));
  const boardNeeded = Math.max(0, 5 - board.length);
  const opponents = Math.max(1, Math.min(7, Math.floor(oppCount) || 1));
  const runs = Math.max(1, Math.floor(iterations) || 300);
  let score = 0;

  const fixedHero = boardNeeded === 0 ? evaluateBest([...cards, ...board]) : null;
  const fastRand = (max) => Math.floor(Math.random() * max);

  for (let i = 0; i < runs; i++) {
    const runout = shuffle(remaining.slice(), fastRand);
    const fullBoard = boardNeeded > 0 ? [...board, ...runout.slice(0, boardNeeded)] : board;
    const hero = fixedHero || evaluateBest([...cards, ...fullBoard]);
    let lost = false;
    let tied = false;
    let cursor = boardNeeded;

    for (let opp = 0; opp < opponents; opp++) {
      const oppCards = runout.slice(cursor, cursor + 2);
      cursor += 2;
      const oppBest = evaluateBest([...oppCards, ...fullBoard]);
      if (oppBest.score > hero.score) {
        lost = true;
        break;
      }
      if (oppBest.score === hero.score) tied = true;
    }

    if (!lost) score += tied ? 0.5 : 1;
  }
  return score / runs;
}

module.exports = {
  SUITS,
  RANKS,
  HAND_CATEGORIES,
  shuffle,
  createDeck,
  evaluate5,
  evaluateBest,
  preflopStrength,
  monteCarloEquity,
};
