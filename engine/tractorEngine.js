"use strict";

const crypto = require("crypto");
const { EngineError } = require("./holdemEngine");

const TRACTOR_SUITS = [
  { symbol: "♠", color: "black", order: 4 },
  { symbol: "♥", color: "red", order: 3 },
  { symbol: "♣", color: "black", order: 2 },
  { symbol: "♦", color: "red", order: 1 },
];

const SIDE_SUIT_ORDER = {
  "♠": 4,
  "♥": 3,
  "♣": 2,
  "♦": 1,
};

const TRACTOR_RANKS = [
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

const RANK_LABELS = {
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

/**
 * 创建两副牌共 108 张的升级牌堆
 */
function createTractorDeck(randInt = secureRandomInt) {
  const deck = [];
  for (const deckNo of [1, 2]) {
    for (const s of TRACTOR_SUITS) {
      for (const r of TRACTOR_RANKS) {
        deck.push({
          id: `d${deckNo}_${s.symbol}${r.label}`,
          deck: deckNo,
          suit: s.symbol,
          color: s.color,
          label: r.label,
          value: r.value,
        });
      }
    }
    deck.push({
      id: `d${deckNo}_SJ`,
      deck: deckNo,
      suit: "🃏",
      color: "black",
      label: "小王",
      value: 16,
    });
    deck.push({
      id: `d${deckNo}_BJ`,
      deck: deckNo,
      suit: "👑",
      color: "red",
      label: "大王",
      value: 17,
    });
  }
  return shuffleCards(deck, randInt);
}

function getCardPoints(card) {
  if (!card) return 0;
  if (card.value === 5) return 5;
  if (card.value === 10 || card.value === 13) return 10;
  return 0;
}

function isTractorTrump(card, levelRank, trumpSuit) {
  if (!card) return false;
  if (card.value >= 16) return true; // SJ / BJ
  if (card.value === levelRank) return true; // 级牌
  if (trumpSuit && trumpSuit !== "NT" && card.suit === trumpSuit) return true;
  return false;
}

function getTractorCardGroup(card, levelRank, trumpSuit) {
  return isTractorTrump(card, levelRank, trumpSuit) ? "trump" : card.suit;
}

/**
 * 返回牌力整数层级（确保拖拉机严格连续 +1）
 * - 副牌（跳过 levelRank）：0..11
 * - 主牌（有主花色时）：主花色非级牌 100..111，副级牌 112，主级牌 113，小王 114，大王 115
 * - 主牌（无主 NT 时）：级牌 113，小王 114，大王 115（任意级牌对 + 小王对严格相邻）
 */
function getTractorCardPower(card, levelRank, trumpSuit) {
  if (!card) return -1;
  if (card.value === 17) return 115; // BJ
  if (card.value === 16) return 114; // SJ
  if (card.value === levelRank) {
    if (!trumpSuit || trumpSuit === "NT") return 113;
    return card.suit === trumpSuit ? 113 : 112;
  }
  // 普通点数 2..14 跳过 levelRank -> 0..11
  const idx = card.value < levelRank ? card.value - 2 : card.value - 3;
  if (trumpSuit && trumpSuit !== "NT" && card.suit === trumpSuit) {
    return 100 + idx;
  }
  return idx;
}

function sortTractorCards(cards, levelRank, trumpSuit) {
  return [...cards].sort((a, b) => {
    const aTrump = isTractorTrump(a, levelRank, trumpSuit);
    const bTrump = isTractorTrump(b, levelRank, trumpSuit);
    if (aTrump !== bTrump) return aTrump ? -1 : 1;
    if (aTrump) {
      const pDiff = getTractorCardPower(b, levelRank, trumpSuit) - getTractorCardPower(a, levelRank, trumpSuit);
      if (pDiff !== 0) return pDiff;
      const sDiff = (SIDE_SUIT_ORDER[b.suit] || 0) - (SIDE_SUIT_ORDER[a.suit] || 0);
      if (sDiff !== 0) return sDiff;
      return (a.deck || 0) - (b.deck || 0);
    }
    const sDiff = (SIDE_SUIT_ORDER[b.suit] || 0) - (SIDE_SUIT_ORDER[a.suit] || 0);
    if (sDiff !== 0) return sDiff;
    const pDiff = getTractorCardPower(b, levelRank, trumpSuit) - getTractorCardPower(a, levelRank, trumpSuit);
    if (pDiff !== 0) return pDiff;
    return (a.deck || 0) - (b.deck || 0);
  });
}

function extractExactPairs(cards) {
  const byKey = new Map();
  for (const c of cards) {
    const key = `${c.suit}_${c.value}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(c);
  }
  const pairs = [];
  for (const list of byKey.values()) {
    if (list.length >= 2) {
      pairs.push([list[0], list[1]]);
    }
  }
  return pairs;
}

function findTractorsInGroup(groupCards, pairCount, levelRank, trumpSuit) {
  if (pairCount < 2) return [];
  const pairs = extractExactPairs(groupCards);
  if (pairs.length < pairCount) return [];

  const byPower = new Map();
  for (const pair of pairs) {
    const p = getTractorCardPower(pair[0], levelRank, trumpSuit);
    if (!byPower.has(p)) byPower.set(p, []);
    byPower.get(p).push(pair);
  }

  const powersAsc = Array.from(byPower.keys()).sort((a, b) => a - b);
  const results = [];
  for (let i = 0; i <= powersAsc.length - pairCount; i++) {
    let consecutive = true;
    const runPowers = [];
    for (let j = 0; j < pairCount; j++) {
      const curr = powersAsc[i + j];
      if (j > 0 && curr !== powersAsc[i + j - 1] + 1) {
        consecutive = false;
        break;
      }
      runPowers.push(curr);
    }
    if (consecutive) {
      const cards = [];
      for (const pw of runPowers) {
        const p = byPower.get(pw)[0];
        cards.push(p[0], p[1]);
      }
      results.push({
        lowPower: runPowers[0],
        highPower: runPowers[runPowers.length - 1],
        cards,
      });
    }
  }
  return results;
}

/**
 * 识别升级出牌牌型（single / pair / tractor）
 */
function classifyTractorPlay(cards, levelRank, trumpSuit) {
  if (!Array.isArray(cards) || cards.length === 0) return null;

  const groups = new Set(cards.map((c) => getTractorCardGroup(c, levelRank, trumpSuit)));
  if (groups.size !== 1) return null;
  const group = Array.from(groups)[0];

  if (cards.length === 1) {
    return {
      type: "single",
      group,
      power: getTractorCardPower(cards[0], levelRank, trumpSuit),
      count: 1,
      pairCount: 0,
    };
  }

  if (cards.length === 2) {
    if (cards[0].suit === cards[1].suit && cards[0].value === cards[1].value) {
      return {
        type: "pair",
        group,
        power: getTractorCardPower(cards[0], levelRank, trumpSuit),
        count: 2,
        pairCount: 1,
      };
    }
    return null;
  }

  if (cards.length >= 4 && cards.length % 2 === 0) {
    const byKey = new Map();
    for (const c of cards) {
      const key = `${c.suit}_${c.value}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(c);
    }
    const powers = [];
    for (const list of byKey.values()) {
      if (list.length !== 2) return null;
      powers.push(getTractorCardPower(list[0], levelRank, trumpSuit));
    }
    powers.sort((a, b) => a - b);
    for (let i = 1; i < powers.length; i++) {
      if (powers[i] !== powers[i - 1] + 1) return null;
    }
    return {
      type: "tractor",
      group,
      power: powers[powers.length - 1],
      count: cards.length,
      pairCount: powers.length,
    };
  }

  return null;
}

/**
 * 严格校验跟牌合法性
 */
function validateTractorFollow(selectedCards, handCards, leadPlay, levelRank, trumpSuit) {
  if (!Array.isArray(selectedCards) || selectedCards.length === 0) {
    return { ok: false, reason: "请至少选择一张牌" };
  }
  const uniqueIds = new Set(selectedCards.map((c) => c.id));
  if (uniqueIds.size !== selectedCards.length) {
    return { ok: false, reason: "不能重复选择同一张牌" };
  }
  const handIds = new Set(handCards.map((c) => c.id));
  for (const c of selectedCards) {
    if (!handIds.has(c.id)) {
      return { ok: false, reason: `手牌中不存在卡牌 ${c.id}` };
    }
  }

  if (!leadPlay) {
    const play = classifyTractorPlay(selectedCards, levelRank, trumpSuit);
    if (!play) {
      return { ok: false, reason: "领出必须是单张、对子或相邻拖拉机" };
    }
    return { ok: true, play };
  }

  if (selectedCards.length !== leadPlay.count) {
    return { ok: false, reason: `必须跟出恰好 ${leadPlay.count} 张牌` };
  }

  const leadGroup = leadPlay.group;
  const handInGroup = handCards.filter((c) => getTractorCardGroup(c, levelRank, trumpSuit) === leadGroup);
  const selInGroup = selectedCards.filter((c) => getTractorCardGroup(c, levelRank, trumpSuit) === leadGroup);
  const requiredInGroup = Math.min(leadPlay.count, handInGroup.length);

  if (selInGroup.length < requiredInGroup) {
    const groupName = leadGroup === "trump" ? "主牌" : `${leadGroup} 副牌`;
    return { ok: false, reason: `手里还有 ${groupName}，必须先跟 ${requiredInGroup} 张` };
  }

  if (leadPlay.type === "pair" && handInGroup.length >= 2) {
    const handPairs = extractExactPairs(handInGroup);
    if (handPairs.length > 0) {
      const selPairs = extractExactPairs(selInGroup);
      if (selPairs.length === 0) {
        return { ok: false, reason: "同门有对子时必须跟对子" };
      }
    }
  }

  if (leadPlay.type === "tractor" && handInGroup.length >= leadPlay.count) {
    const availTractors = findTractorsInGroup(handInGroup, leadPlay.pairCount, levelRank, trumpSuit);
    if (availTractors.length > 0) {
      const selPlay = classifyTractorPlay(selInGroup, levelRank, trumpSuit);
      if (!selPlay || selPlay.type !== "tractor" || selPlay.pairCount !== leadPlay.pairCount) {
        return { ok: false, reason: "同门有拖拉机时必须跟拖拉机" };
      }
    } else {
      const availPairs = extractExactPairs(handInGroup);
      if (availPairs.length > 0) {
        const requiredPairs = Math.min(leadPlay.pairCount, availPairs.length);
        const selPairs = extractExactPairs(selInGroup);
        if (selPairs.length < requiredPairs) {
          return { ok: false, reason: `同门有对子必须跟满 ${requiredPairs} 对` };
        }
      }
    }
  }

  const play = classifyTractorPlay(selectedCards, levelRank, trumpSuit);
  return { ok: true, play };
}

function sortDiscardPriority(cards, levelRank, trumpSuit) {
  const counts = new Map();
  for (const c of cards) {
    const key = `${c.suit}_${c.value}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...cards].sort((a, b) => {
    const aTrump = isTractorTrump(a, levelRank, trumpSuit);
    const bTrump = isTractorTrump(b, levelRank, trumpSuit);
    if (aTrump !== bTrump) return aTrump ? 1 : -1;

    const aPair = (counts.get(`${a.suit}_${a.value}`) || 0) >= 2;
    const bPair = (counts.get(`${b.suit}_${b.value}`) || 0) >= 2;
    if (aPair !== bPair) return aPair ? 1 : -1;

    const aPts = getCardPoints(a);
    const bPts = getCardPoints(b);
    if (aPts !== bPts) return aPts - bPts;

    return getTractorCardPower(a, levelRank, trumpSuit) - getTractorCardPower(b, levelRank, trumpSuit);
  });
}

/**
 * 提示一个 100% 合法的出牌组合（返回 cardId 数组）
 */
function findTractorHint(handCards, leadPlay, levelRank, trumpSuit) {
  if (!Array.isArray(handCards) || handCards.length === 0) return [];

  if (!leadPlay) {
    const ordered = sortDiscardPriority(handCards, levelRank, trumpSuit);
    return [ordered[0].id];
  }

  const leadGroup = leadPlay.group;
  const handInGroup = handCards.filter((c) => getTractorCardGroup(c, levelRank, trumpSuit) === leadGroup);
  const picked = [];
  const usedIds = new Set();

  const addCards = (list) => {
    for (const c of list) {
      if (!usedIds.has(c.id)) {
        usedIds.add(c.id);
        picked.push(c);
      }
    }
  };

  if (handInGroup.length >= leadPlay.count) {
    if (leadPlay.type === "tractor") {
      const tractors = findTractorsInGroup(handInGroup, leadPlay.pairCount, levelRank, trumpSuit);
      if (tractors.length > 0) {
        tractors.sort((a, b) => a.highPower - b.highPower);
        return tractors[0].cards.map((c) => c.id);
      }
      const pairs = extractExactPairs(handInGroup).sort(
        (a, b) => getTractorCardPower(a[0], levelRank, trumpSuit) - getTractorCardPower(b[0], levelRank, trumpSuit)
      );
      for (const pair of pairs) {
        if (picked.length + 2 <= leadPlay.count) {
          addCards(pair);
        }
      }
      const rem = handInGroup
        .filter((c) => !usedIds.has(c.id))
        .sort((a, b) => getTractorCardPower(a, levelRank, trumpSuit) - getTractorCardPower(b, levelRank, trumpSuit));
      for (const c of rem) {
        if (picked.length >= leadPlay.count) break;
        addCards([c]);
      }
      return picked.map((c) => c.id);
    }

    if (leadPlay.type === "pair") {
      const pairs = extractExactPairs(handInGroup).sort(
        (a, b) => getTractorCardPower(a[0], levelRank, trumpSuit) - getTractorCardPower(b[0], levelRank, trumpSuit)
      );
      if (pairs.length > 0) {
        return pairs[0].map((c) => c.id);
      }
      const asc = [...handInGroup].sort(
        (a, b) => getTractorCardPower(a, levelRank, trumpSuit) - getTractorCardPower(b, levelRank, trumpSuit)
      );
      return [asc[0].id, asc[1].id];
    }

    // single
    const asc = [...handInGroup].sort(
      (a, b) => getTractorCardPower(a, levelRank, trumpSuit) - getTractorCardPower(b, levelRank, trumpSuit)
    );
    return [asc[0].id];
  }

  // 同门不足，全跟后再补垫最小废牌
  addCards(handInGroup);
  const rest = sortDiscardPriority(
    handCards.filter((c) => !usedIds.has(c.id)),
    levelRank,
    trumpSuit
  );
  for (const c of rest) {
    if (picked.length >= leadPlay.count) break;
    addCards([c]);
  }
  return picked.map((c) => c.id);
}

/**
 * 庄家自动埋底 8 张（优先保主、保对子、保大牌、少埋分）
 */
function chooseTractorBury(handCards, levelRank, trumpSuit) {
  if (!Array.isArray(handCards) || handCards.length <= 8) {
    return handCards.map((c) => c.id);
  }
  const bySuitCount = new Map();
  for (const c of handCards) {
    if (!isTractorTrump(c, levelRank, trumpSuit)) {
      bySuitCount.set(c.suit, (bySuitCount.get(c.suit) || 0) + 1);
    }
  }
  const pairCounts = new Map();
  for (const c of handCards) {
    const key = `${c.suit}_${c.value}`;
    pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
  }

  const scored = [...handCards].sort((a, b) => {
    const aTrump = isTractorTrump(a, levelRank, trumpSuit);
    const bTrump = isTractorTrump(b, levelRank, trumpSuit);
    if (aTrump !== bTrump) return aTrump ? 1 : -1;

    const aPair = (pairCounts.get(`${a.suit}_${a.value}`) || 0) >= 2;
    const bPair = (pairCounts.get(`${b.suit}_${b.value}`) || 0) >= 2;
    if (aPair !== bPair) return aPair ? 1 : -1;

    const aPts = getCardPoints(a);
    const bPts = getCardPoints(b);
    if (aPts !== bPts) return aPts - bPts;

    // 副牌短门优先绝门
    if (!aTrump && !bTrump) {
      const aLen = bySuitCount.get(a.suit) || 99;
      const bLen = bySuitCount.get(b.suit) || 99;
      if (aLen !== bLen) return aLen - bLen;
    }

    return getTractorCardPower(a, levelRank, trumpSuit) - getTractorCardPower(b, levelRank, trumpSuit);
  });

  return scored.slice(0, 8).map((c) => c.id);
}

/**
 * 升级 AI 决策器
 */
function decideTractorAI(state, aiPlayer, legal) {
  if (!legal || !legal.isMyTurn) {
    return { action: "pass_call", speech: "" };
  }

  if (state.phase === "calling") {
    const options = legal.callableSuits || [];
    if (options.length === 0) {
      return { action: "pass_call", speech: "不亮主。" };
    }
    // 优先选强度更高且手牌该花色最多的亮主方案
    let best = null;
    let bestScore = -1;
    for (const opt of options) {
      const suitCount =
        opt.suit === "NT"
          ? aiPlayer.cards.filter((c) => c.value >= 16 || c.value === state.levelRank).length + 4
          : aiPlayer.cards.filter((c) => c.suit === opt.suit).length;
      const sc = opt.strength * 5 + suitCount;
      if (sc > bestScore) {
        bestScore = sc;
        best = opt;
      }
    }
    if (best && (best.strength === 2 || bestScore >= 11)) {
      return {
        action: "call_trump",
        suit: best.suit,
        cardIds: best.cardIds,
        speech: best.suit === "NT" ? "双王无主！" : `我亮 ${best.suit} 主！`,
      };
    }
    return { action: "pass_call", speech: "先观望不亮。" };
  }

  if (state.phase === "burying") {
    const cardIds =
      legal.hintBuryIds && legal.hintBuryIds.length === 8
        ? legal.hintBuryIds
        : chooseTractorBury(aiPlayer.cards, state.levelRank, state.trumpSuit);
    return { action: "bury", cardIds, speech: "底牌扣好了。" };
  }

  if (state.phase === "playing") {
    if (legal.mustLead) {
      const { levelRank, trumpSuit } = state;
      const groups = ["♠", "♥", "♣", "♦", "trump"];
      // 优先甩出拖拉机或大对子控场，其次单张
      for (const g of groups) {
        const gCards = aiPlayer.cards.filter((c) => getTractorCardGroup(c, levelRank, trumpSuit) === g);
        const tractors = findTractorsInGroup(gCards, 2, levelRank, trumpSuit);
        if (tractors.length > 0 && g !== "trump") {
          return { action: "play", cardIds: tractors[0].cards.map((c) => c.id), speech: "拖拉机！" };
        }
      }
      for (const g of groups) {
        const gCards = aiPlayer.cards.filter((c) => getTractorCardGroup(c, levelRank, trumpSuit) === g);
        const pairs = extractExactPairs(gCards);
        if (pairs.length > 0) {
          pairs.sort((a, b) => getTractorCardPower(b[0], levelRank, trumpSuit) - getTractorCardPower(a[0], levelRank, trumpSuit));
          return { action: "play", cardIds: pairs[0].map((c) => c.id), speech: "" };
        }
      }
    }

    const hintIds =
      legal.hintCardIds && legal.hintCardIds.length > 0
        ? legal.hintCardIds
        : findTractorHint(aiPlayer.cards, state.trickLeadPlay, state.levelRank, state.trumpSuit);
    return { action: "play", cardIds: hintIds, speech: "" };
  }

  return { action: "pass_call", speech: "" };
}

class TractorEngine {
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
    if (!options || !Array.isArray(options.players) || options.players.length !== 4) {
      throw new EngineError("INVALID_PLAYERS", "升级 80 分需要恰好 4 名玩家才能开局");
    }

    this.baseBet = Math.max(1, Math.trunc(options.baseBet || 10));
    this.startingChips = Math.max(this.baseBet * 6, Math.trunc(options.startingChips || 1000));
    this.turnTimeoutSec = options.turnTimeoutSec || 0;
    this.deckFactory = options.deckFactory || (() => createTractorDeck());

    const sorted = [...options.players].sort((a, b) => a.seatIndex - b.seatIndex);
    this.state = {
      gameType: "tractor",
      handNo: 0,
      phase: "idle", // idle | calling | burying | playing | ended
      baseBet: this.baseBet,
      levelRank: 2,
      teamLevels: [2, 2],
      trumpSuit: "",
      bankerSeat: -1,
      nextBankerSeat: -1,
      bankerTeam: 0,
      callerSeat: -1,
      callStrength: 0,
      callTurns: 0,
      defenderPoints: 0,
      trickNo: 0,
      turnSeat: -1,
      trickLeadSeat: -1,
      trickLeadType: "",
      trickLeadGroup: "",
      trickLeadPlay: null,
      trickCards: [],
      lastTrick: null,
      kittyCards: [],
      kittyPoints: 0,
      kittyMultiplier: 1,
      winnerTeam: -1,
      levelGain: 0,
      revealAll: false,
      runout: false,
      message: "等待房主开始升级 80 分牌局",
      lastEvent: null,
      players: sorted.map((p) => ({
        playerId: p.playerId,
        seatIndex: p.seatIndex,
        nickname: p.nickname,
        avatar: p.avatar || "🤠",
        isAI: Boolean(p.isAI),
        aiProfile: p.aiProfile || null,
        chips: p.chips !== undefined ? Math.max(0, Math.trunc(p.chips)) : this.startingChips,
        team: p.seatIndex % 2, // 0&2 = team 0, 1&3 = team 1
        left: false,
        autoManaged: false,
        lastAction: "",
        actionText: "",
        currentTrickCards: [],
        cards: [],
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
    return (seatIndex + 1) % 4;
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
    return player;
  }

  /**
   * 4 人固定队伍：局中真人离场转为 AI 托管，保证牌局永不死锁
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

  startHand() {
    if (this.state.phase !== "idle" && this.state.phase !== "ended") {
      throw new EngineError("HAND_IN_PROGRESS", "当前牌局尚未结束");
    }

    for (const p of this.state.players) {
      if (p.isAI && p.chips < this.baseBet * 6) {
        p.chips += this.startingChips;
      }
      p.cards = [];
      p.lastAction = "";
      p.actionText = "";
      p.currentTrickCards = [];
      p.winner = false;
      p.wonAmount = 0;
      p.deltaChips = 0;
      p.bubble = "";
    }

    const deck = this.deckFactory();
    if (!Array.isArray(deck) || deck.length !== 108) {
      throw new EngineError("INVALID_DECK", "升级牌堆必须恰好为 108 张");
    }

    this.state.handNo += 1;
    if (this.state.handNo === 1) {
      this.state.bankerSeat = -1;
      this.state.bankerTeam = 0;
      this.state.levelRank = this.state.teamLevels[0];
    } else {
      this.state.bankerSeat = this.state.nextBankerSeat >= 0 ? this.state.nextBankerSeat : 0;
      this.state.bankerTeam = this.state.bankerSeat % 2;
      this.state.levelRank = this.state.teamLevels[this.state.bankerTeam];
    }

    this.state.trumpSuit = "";
    this.state.callerSeat = -1;
    this.state.callStrength = 0;
    this.state.callTurns = 0;
    this.state.defenderPoints = 0;
    this.state.trickNo = 0;
    this.state.trickLeadSeat = -1;
    this.state.trickLeadType = "";
    this.state.trickLeadGroup = "";
    this.state.trickLeadPlay = null;
    this.state.trickCards = [];
    this.state.lastTrick = null;
    this.state.kittyPoints = 0;
    this.state.kittyMultiplier = 1;
    this.state.winnerTeam = -1;
    this.state.levelGain = 0;
    this.state.revealAll = false;

    for (let i = 0; i < 25; i++) {
      for (const p of this.state.players) {
        p.cards.push(deck.pop());
      }
    }
    this.state.kittyCards = deck.splice(0, 8);

    for (const p of this.state.players) {
      p.cards = sortTractorCards(p.cards, this.state.levelRank, this.state.trumpSuit);
    }

    this.state.phase = "calling";
    this.state.turnSeat = this.state.bankerSeat >= 0 ? this.state.bankerSeat : 0;

    const first = this.getPlayerBySeat(this.state.turnSeat);
    this.state.message = `第 ${this.state.handNo} 局 · 打 ${RANK_LABELS[this.state.levelRank]} · 叫主阶段（${first.nickname} 先叫）`;
    this.state.handSpecialEvents = [];
    this.state.lastEvent = {
      type: "hand_started",
      gameType: "tractor",
      handNo: this.state.handNo,
      levelRank: this.state.levelRank,
      bankerSeat: this.state.bankerSeat,
    };

    return this.state;
  }

  _getCallableSuits(player) {
    const out = [];
    const lv = this.state.levelRank;
    const lvLabel = RANK_LABELS[lv] || String(lv);
    const minStrength = this.state.callStrength;

    for (const s of TRACTOR_SUITS) {
      const matches = player.cards.filter((c) => c.suit === s.symbol && c.value === lv);
      if (matches.length >= 1 && 1 > minStrength) {
        out.push({
          suit: s.symbol,
          cardIds: [matches[0].id],
          strength: 1,
          label: `亮${s.symbol}${lvLabel}`,
        });
      }
      if (matches.length >= 2 && 2 > minStrength) {
        out.push({
          suit: s.symbol,
          cardIds: [matches[0].id, matches[1].id],
          strength: 2,
          label: `双亮${s.symbol}${lvLabel}`,
        });
      }
    }

    const sjs = player.cards.filter((c) => c.value === 16);
    if (sjs.length >= 2 && 2 > minStrength) {
      out.push({
        suit: "NT",
        cardIds: [sjs[0].id, sjs[1].id],
        strength: 2,
        label: "双小王无主",
      });
    }
    const bjs = player.cards.filter((c) => c.value === 17);
    if (bjs.length >= 2 && 2 > minStrength) {
      out.push({
        suit: "NT",
        cardIds: [bjs[0].id, bjs[1].id],
        strength: 2,
        label: "双大王无主",
      });
    }

    return out;
  }

  _finishCalling() {
    if (!this.state.trumpSuit) {
      const firstSuitCard = this.state.kittyCards.find((c) => c.value <= 14);
      this.state.trumpSuit = firstSuitCard ? firstSuitCard.suit : "NT";
    }

    if (this.state.bankerSeat < 0) {
      this.state.bankerSeat = this.state.callerSeat >= 0 ? this.state.callerSeat : 0;
    }
    this.state.bankerTeam = this.state.bankerSeat % 2;

    const banker = this.getPlayerBySeat(this.state.bankerSeat);
    banker.cards.push(...this.state.kittyCards);
    this.state.kittyCards = [];

    for (const p of this.state.players) {
      p.cards = sortTractorCards(p.cards, this.state.levelRank, this.state.trumpSuit);
    }

    this.state.phase = "burying";
    this.state.turnSeat = this.state.bankerSeat;
    const trumpText = this.state.trumpSuit === "NT" ? "无主" : `${this.state.trumpSuit} 主`;
    this.state.message = `定主 ${trumpText} · 庄家 ${banker.nickname} 请埋 8 张底牌`;
    this.state.lastEvent = {
      type: "tractor_trump_set",
      trumpSuit: this.state.trumpSuit,
      bankerSeat: this.state.bankerSeat,
      bankerTeam: this.state.bankerTeam,
      callerSeat: this.state.callerSeat,
      callStrength: this.state.callStrength,
    };
  }

  getLegalActions(playerId) {
    const player = this.getPlayerById(playerId);
    const isMyTurn = Boolean(player && player.seatIndex === this.state.turnSeat);

    if (this.state.phase === "calling") {
      return {
        isMyTurn,
        phase: "calling",
        callableSuits: isMyTurn ? this._getCallableSuits(player) : [],
        canPassCall: isMyTurn,
      };
    }

    if (this.state.phase === "burying") {
      return {
        isMyTurn,
        phase: "burying",
        mustBuryCount: 8,
        hintBuryIds: isMyTurn
          ? chooseTractorBury(player.cards, this.state.levelRank, this.state.trumpSuit)
          : [],
      };
    }

    if (this.state.phase === "playing") {
      const mustLead = this.state.trickCards.length === 0;
      return {
        isMyTurn,
        phase: "playing",
        mustLead,
        requiredCount: mustLead ? 0 : this.state.trickLeadPlay.count,
        leadGroup: mustLead ? "" : this.state.trickLeadGroup,
        leadType: mustLead ? "" : this.state.trickLeadType,
        hintCardIds: isMyTurn
          ? findTractorHint(
              player.cards,
              mustLead ? null : this.state.trickLeadPlay,
              this.state.levelRank,
              this.state.trumpSuit
            )
          : [],
      };
    }

    return {
      isMyTurn: false,
      phase: this.state.phase,
    };
  }

  applyAction(playerId, action, payloadOrValue = null, speech = "", actionTextOverride = "") {
    const player = this.getPlayerById(playerId);
    if (!player) throw new EngineError("PLAYER_NOT_FOUND", "玩家不在牌桌中");
    if (player.seatIndex !== this.state.turnSeat) {
      throw new EngineError("NOT_YOUR_TURN", "尚未轮到你行动");
    }

    const act = String(action || "").toLowerCase();
    const obj = payloadOrValue !== null && typeof payloadOrValue === "object" ? payloadOrValue : {};

    if (this.state.phase === "calling") {
      if (act === "pass_call") {
        player.lastAction = "不亮";
        player.actionText = actionTextOverride || "不亮";
        if (speech) player.bubble = speech;
        this.state.callTurns += 1;
        this.state.lastEvent = {
          type: "tractor_pass_call",
          playerId: player.playerId,
          seatIndex: player.seatIndex,
        };
        if (this.state.callTurns >= 4) {
          this._finishCalling();
        } else {
          this.state.turnSeat = this._nextSeat(player.seatIndex);
          this.state.message = `${player.nickname} 不亮主`;
        }
        return this.state;
      }

      if (act === "call_trump") {
        const suit = String(obj.suit || "");
        const cardIds = Array.isArray(obj.cardIds) ? obj.cardIds : [];
        if (cardIds.length < 1 || cardIds.length > 2 || new Set(cardIds).size !== cardIds.length) {
          throw new EngineError("INVALID_CALL", "亮主牌数量必须为 1 或 2 张");
        }
        const handMap = new Map(player.cards.map((c) => [c.id, c]));
        const cards = cardIds.map((id) => handMap.get(id)).filter(Boolean);
        if (cards.length !== cardIds.length) {
          throw new EngineError("INVALID_CARDS", "手牌中不存在所选亮主牌");
        }

        let valid = false;
        let strength = 0;
        if (suit === "NT") {
          if (
            cards.length === 2 &&
            ((cards[0].value === 16 && cards[1].value === 16) ||
              (cards[0].value === 17 && cards[1].value === 17))
          ) {
            valid = true;
            strength = 2;
          }
        } else if (["♠", "♥", "♣", "♦"].includes(suit)) {
          if (cards.every((c) => c.suit === suit && c.value === this.state.levelRank)) {
            valid = true;
            strength = cards.length;
          }
        }

        if (!valid || strength <= this.state.callStrength) {
          throw new EngineError("INVALID_CALL", "亮主无效或强度未严格超过当前主牌");
        }

        this.state.trumpSuit = suit;
        this.state.callerSeat = player.seatIndex;
        this.state.callStrength = strength;
        this.state.callTurns += 1;

        const label = suit === "NT" ? "无主" : `${strength === 2 ? "双" : ""}${suit}主`;
        player.lastAction = `亮${label}`;
        player.actionText = actionTextOverride || player.lastAction;
        if (speech) player.bubble = speech;

        this.state.lastEvent = {
          type: "tractor_call_trump",
          playerId: player.playerId,
          seatIndex: player.seatIndex,
          suit,
          strength,
          cardIds,
        };

        if (strength === 2 || this.state.callTurns >= 4) {
          this._finishCalling();
        } else {
          this.state.turnSeat = this._nextSeat(player.seatIndex);
          this.state.message = `${player.nickname} 亮了 ${label}`;
        }
        return this.state;
      }

      throw new EngineError("INVALID_ACTION", "叫主阶段仅支持 call_trump 或 pass_call");
    }

    if (this.state.phase === "burying") {
      if (act !== "bury") {
        throw new EngineError("INVALID_ACTION", "埋底阶段仅支持 bury 动作");
      }
      if (player.seatIndex !== this.state.bankerSeat) {
        throw new EngineError("NOT_BANKER", "只有庄家可以埋底");
      }
      const cardIds = Array.isArray(obj.cardIds) ? obj.cardIds : Array.isArray(payloadOrValue) ? payloadOrValue : [];
      const uniqueIds = new Set(cardIds);
      if (cardIds.length !== 8 || uniqueIds.size !== 8) {
        throw new EngineError("INVALID_BURY", "必须选择恰好 8 张不重复的牌埋底");
      }
      const handMap = new Map(player.cards.map((c) => [c.id, c]));
      const buried = [];
      for (const id of cardIds) {
        const c = handMap.get(id);
        if (!c) throw new EngineError("INVALID_CARDS", `手牌中不存在卡牌 ${id}`);
        buried.push(c);
      }

      player.cards = sortTractorCards(
        player.cards.filter((c) => !uniqueIds.has(c.id)),
        this.state.levelRank,
        this.state.trumpSuit
      );
      this.state.kittyCards = buried;
      player.lastAction = "埋底完成";
      player.actionText = actionTextOverride || "埋底完成";
      if (speech) player.bubble = speech;

      this.state.phase = "playing";
      this.state.trickNo = 1;
      this.state.turnSeat = this.state.bankerSeat;
      this.state.trickLeadSeat = -1;
      this.state.trickLeadType = "";
      this.state.trickLeadGroup = "";
      this.state.trickLeadPlay = null;
      this.state.trickCards = [];
      this.state.message = `第 1 墩 · 庄家 ${player.nickname} 先出牌`;
      this.state.lastEvent = {
        type: "tractor_buried",
        bankerSeat: this.state.bankerSeat,
      };
      return this.state;
    }

    if (this.state.phase === "playing") {
      if (act !== "play") {
        throw new EngineError("INVALID_ACTION", "出牌阶段仅支持 play 动作");
      }
      const cardIds = Array.isArray(obj.cardIds) ? obj.cardIds : Array.isArray(payloadOrValue) ? payloadOrValue : [];
      const handMap = new Map(player.cards.map((c) => [c.id, c]));
      const selected = cardIds.map((id) => handMap.get(id)).filter(Boolean);
      if (selected.length !== cardIds.length) {
        throw new EngineError("INVALID_CARDS", "手牌中不存在所选卡牌");
      }

      const mustLead = this.state.trickCards.length === 0;
      const check = validateTractorFollow(
        selected,
        player.cards,
        mustLead ? null : this.state.trickLeadPlay,
        this.state.levelRank,
        this.state.trumpSuit
      );
      if (!check.ok) {
        throw new EngineError("INVALID_PLAY", check.reason || "非法出牌");
      }

      const sortedPlayed = sortTractorCards(selected, this.state.levelRank, this.state.trumpSuit);
      const selectedSet = new Set(cardIds);
      player.cards = player.cards.filter((c) => !selectedSet.has(c.id));

      if (mustLead) {
        for (const p of this.state.players) {
          p.currentTrickCards = [];
          p.actionText = "";
        }
        this.state.trickLeadSeat = player.seatIndex;
        this.state.trickLeadType = check.play.type;
        this.state.trickLeadGroup = check.play.group;
        this.state.trickLeadPlay = check.play;
      }

      const playTypeLabel = check.play ? check.play.type : "discard";
      this.state.trickCards.push({
        seatIndex: player.seatIndex,
        playerId: player.playerId,
        cards: sortedPlayed.map((c) => ({ ...c })),
        playType: playTypeLabel,
      });
      player.currentTrickCards = sortedPlayed.map((c) => ({ ...c }));
      player.lastAction =
        playTypeLabel === "tractor"
          ? "拖拉机"
          : playTypeLabel === "pair"
            ? "对子"
            : playTypeLabel === "single"
              ? "单张"
              : "垫牌";
      player.actionText = actionTextOverride || player.lastAction;
      if (speech) player.bubble = speech;

      this.state.lastEvent = {
        type: "tractor_play",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        trickNo: this.state.trickNo,
        playType: playTypeLabel,
      };

      if (this.state.trickCards.length < 4) {
        this.state.turnSeat = this._nextSeat(player.seatIndex);
        this.state.message = `第 ${this.state.trickNo} 墩 · ${player.nickname} 出牌`;
        return this.state;
      }

      this._resolveTrick();
      return this.state;
    }

    throw new EngineError("INVALID_PHASE", "当前阶段不能执行牌局动作");
  }

  _resolveTrick() {
    const { levelRank, trumpSuit, trickLeadPlay, trickCards, bankerTeam } = this.state;
    let bestEntry = trickCards[0];
    let bestPlay = classifyTractorPlay(bestEntry.cards, levelRank, trumpSuit);

    for (let i = 1; i < trickCards.length; i++) {
      const entry = trickCards[i];
      const cand = classifyTractorPlay(entry.cards, levelRank, trumpSuit);
      if (!cand || cand.type !== trickLeadPlay.type || cand.count !== trickLeadPlay.count) {
        continue;
      }
      if (cand.group === trickLeadPlay.group) {
        if (bestPlay.group === trickLeadPlay.group && cand.power > bestPlay.power) {
          bestEntry = entry;
          bestPlay = cand;
        }
      } else if (trickLeadPlay.group !== "trump" && cand.group === "trump") {
        // 副牌墩中被主牌杀（毙）
        if (bestPlay.group !== "trump" || cand.power > bestPlay.power) {
          bestEntry = entry;
          bestPlay = cand;
        }
      }
    }

    const trickPoints = trickCards.reduce(
      (sum, entry) => sum + entry.cards.reduce((s, c) => s + getCardPoints(c), 0),
      0
    );
    const winnerTeam = bestEntry.seatIndex % 2;
    const defendersWon = winnerTeam !== bankerTeam;
    if (defendersWon && trickPoints > 0) {
      this.state.defenderPoints += trickPoints;
    }

    this.state.lastTrick = {
      trickNo: this.state.trickNo,
      leadSeat: this.state.trickLeadSeat,
      leadType: this.state.trickLeadType,
      leadGroup: this.state.trickLeadGroup,
      winnerSeat: bestEntry.seatIndex,
      winnerTeam,
      points: trickPoints,
      cards: trickCards.map((e) => ({
        seatIndex: e.seatIndex,
        playerId: e.playerId,
        playType: e.playType,
        cards: e.cards.map((c) => ({ ...c })),
      })),
    };

    const winner = this.getPlayerBySeat(bestEntry.seatIndex);
    winner.actionText = trickPoints > 0 && defendersWon ? `赢墩 +${trickPoints}分` : "赢墩";

    const handFinished = this.state.players.every((p) => p.cards.length === 0);
    if (!handFinished) {
      this.state.trickNo += 1;
      this.state.trickCards = [];
      this.state.trickLeadSeat = -1;
      this.state.trickLeadType = "";
      this.state.trickLeadGroup = "";
      this.state.trickLeadPlay = null;
      this.state.turnSeat = winner.seatIndex;
      this.state.message = `第 ${this.state.lastTrick.trickNo} 墩 ${winner.nickname} 获胜${trickPoints > 0 && defendersWon ? `（闲家 +${trickPoints} 分）` : ""}，领出第 ${this.state.trickNo} 墩`;
      this.state.lastEvent = {
        type: "tractor_trick_ended",
        trickNo: this.state.lastTrick.trickNo,
        winnerSeat: winner.seatIndex,
        winnerTeam,
        points: trickPoints,
        defenderPoints: this.state.defenderPoints,
      };
      return;
    }

    this._finishHand(winner, defendersWon, trickLeadPlay);
  }

  _finishHand(lastTrickWinner, defendersWonLast, lastLeadPlay) {
    const kittyPoints = this.state.kittyCards.reduce((s, c) => s + getCardPoints(c), 0);
    this.state.kittyPoints = kittyPoints;

    if (defendersWonLast) {
      const mult =
        lastLeadPlay.type === "single"
          ? 2
          : lastLeadPlay.type === "pair"
            ? 4
            : Math.min(8, Math.pow(2, lastLeadPlay.pairCount));
      this.state.kittyMultiplier = mult;
      this.state.defenderPoints += kittyPoints * mult;
      if (kittyPoints > 0) {
        if (!Array.isArray(this.state.handSpecialEvents)) this.state.handSpecialEvents = [];
        for (const p of this.state.players) {
          if (p.team !== this.state.bankerTeam) {
            this.state.handSpecialEvents.push({
              type: "tractor_kou_di",
              playerId: p.playerId,
              seatIndex: p.seatIndex,
            });
          }
        }
      }
    } else {
      this.state.kittyMultiplier = 1;
    }

    const pts = this.state.defenderPoints;
    const bankerTeam = this.state.bankerTeam;
    let winnerTeam;
    let levelGain;
    let nextBankerSeat;

    if (pts < 80) {
      winnerTeam = bankerTeam;
      levelGain = pts === 0 ? 3 : pts < 40 ? 2 : 1;
      this.state.teamLevels[bankerTeam] = Math.min(14, this.state.teamLevels[bankerTeam] + levelGain);
      nextBankerSeat = (this.state.bankerSeat + 2) % 4;
    } else {
      winnerTeam = 1 - bankerTeam;
      levelGain = pts < 120 ? 0 : pts < 160 ? 1 : pts < 200 ? 2 : 3;
      this.state.teamLevels[winnerTeam] = Math.min(14, this.state.teamLevels[winnerTeam] + levelGain);
      nextBankerSeat = (this.state.bankerSeat + 1) % 4;
    }

    this.state.winnerTeam = winnerTeam;
    this.state.levelGain = levelGain;
    this.state.nextBankerSeat = nextBankerSeat;

    const rawUnit = this.baseBet * Math.max(1, levelGain + 1);
    const losers = this.state.players.filter((p) => p.team !== winnerTeam);
    const winners = this.state.players.filter((p) => p.team === winnerTeam);

    let totalPaid = 0;
    for (const l of losers) {
      const pay = Math.min(l.chips, rawUnit);
      l.chips -= pay;
      l.deltaChips = -pay;
      l.winner = false;
      l.wonAmount = 0;
      l.actionText = `-${pay}`;
      totalPaid += pay;
    }

    const half = Math.floor(totalPaid / 2);
    const rem = totalPaid - half * 2;
    winners.forEach((w, idx) => {
      const gain = half + (idx === 0 ? rem : 0);
      w.chips += gain;
      w.deltaChips = gain;
      w.winner = true;
      w.wonAmount = gain;
      w.actionText = `+${gain}`;
    });

    this.state.phase = "ended";
    this.state.turnSeat = -1;
    this.state.revealAll = true;

    const teamLabel = winnerTeam === bankerTeam ? "庄家队守庄成功" : "闲家队上台";
    this.state.message = `${teamLabel} · 闲家得分 ${pts}（底牌 ${kittyPoints} × ${this.state.kittyMultiplier}） · 升 ${levelGain} 级`;
    this.state.lastEvent = {
      type: "hand_ended",
      gameType: "tractor",
      winnerTeam,
      bankerTeam,
      defenderPoints: pts,
      kittyPoints,
      kittyMultiplier: this.state.kittyMultiplier,
      levelGain,
      teamLevels: [...this.state.teamLevels],
      lastTrickWinnerSeat: lastTrickWinner.seatIndex,
    };
  }

  _serializeCard(card) {
    return {
      ...card,
      isTrump: isTractorTrump(card, this.state.levelRank, this.state.trumpSuit),
    };
  }

  getViewForPlayer(viewerPlayerId) {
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
      teamLevels: [...this.state.teamLevels],
      trumpSuit: this.state.trumpSuit,
      bankerSeat: this.state.bankerSeat,
      bankerTeam: this.state.bankerTeam,
      callerSeat: this.state.callerSeat,
      callStrength: this.state.callStrength,
      defenderPoints: this.state.defenderPoints,
      trickNo: this.state.trickNo,
      turnSeat: this.state.turnSeat,
      trickLeadSeat: this.state.trickLeadSeat,
      trickLeadType: this.state.trickLeadType,
      trickLeadGroup: this.state.trickLeadGroup,
      trickCards: this.state.trickCards.map((entry) => ({
        seatIndex: entry.seatIndex,
        playerId: entry.playerId,
        playType: entry.playType,
        cards: entry.cards.map((c) => this._serializeCard(c)),
      })),
      lastTrick: this.state.lastTrick
        ? {
            ...this.state.lastTrick,
            cards: this.state.lastTrick.cards.map((e) => ({
              seatIndex: e.seatIndex,
              playerId: e.playerId,
              playType: e.playType,
              cards: e.cards.map((c) => this._serializeCard(c)),
            })),
          }
        : null,
      kittyCards: showKitty
        ? this.state.kittyCards.map((c) => this._serializeCard(c))
        : this.state.kittyCards.map(() => ({ hidden: true })),
      kittyPoints: this.state.kittyPoints,
      kittyMultiplier: this.state.kittyMultiplier,
      winnerTeam: this.state.winnerTeam,
      levelGain: this.state.levelGain,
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
          isHost: false,
          connected: true,
          chips: p.chips,
          team: p.team,
          isBanker: p.seatIndex === this.state.bankerSeat,
          cardCount: p.cards.length,
          lastAction: p.lastAction,
          actionText: p.actionText,
          currentTrickCards: p.currentTrickCards.map((c) => this._serializeCard(c)),
          winner: p.winner,
          wonAmount: p.wonAmount,
          deltaChips: p.deltaChips,
          bubble: p.bubble,
          cards: canSeeCards
            ? p.cards.map((c) => this._serializeCard(c))
            : p.cards.map(() => ({ hidden: true })),
        };
      }),
    };
  }
}

module.exports = {
  createTractorDeck,
  isTractorTrump,
  getTractorCardPower,
  classifyTractorPlay,
  validateTractorFollow,
  findTractorHint,
  chooseTractorBury,
  decideTractorAI,
  TractorEngine,
};
