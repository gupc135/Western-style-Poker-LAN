/**
 * 明牌抢庄斗牛纯前端 ESM 核心引擎（v2.2）
 *
 * 与服务端 engine/niuniuEngine.js 保持 100% 一致的 52 张牌评估规则
 * （五小牛 > 炸弹牛 > 五花牛 > 牛牛 > 牛九..牛一 > 无牛；同级比最大单牌 K>Q>...>A 再比花色 ♠>♥>♣>♦）、
 * 前 4 张明牌 AI 策略与 getView() 输出结构，供 niuniuView.js 复用渲染单机与联机。
 */

const NIUNIU_SUITS = [
  { symbol: "♠", color: "black", power: 4 },
  { symbol: "♥", color: "red", power: 3 },
  { symbol: "♣", color: "black", power: 2 },
  { symbol: "♦", color: "red", power: 1 },
];

export const SUIT_POWER = {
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

export const BULL_NAMES = [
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

export function createNiuNiuDeck(randInt = randomInt) {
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
export function evaluateNiuNiu(cards5) {
  if (!Array.isArray(cards5) || cards5.length !== 5) {
    throw new Error("斗牛评估必须提供恰好 5 张牌");
  }

  const copy = cards5.map((c) => ({ ...c }));
  const maxCard = findMaxCard(copy);
  const descSorted = [...copy].sort((a, b) => compareSingleCard(b, a));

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

  return {
    rank: 0,
    mult: 1,
    name: "无牛",
    orderedCards: copy,
    bullGroup: [],
    maxCard,
  };
}

export function compareNiuNiu(a, b) {
  if (a.rank !== b.rank) return a.rank - b.rank;
  if (a.maxCard.value !== b.maxCard.value) return a.maxCard.value - b.maxCard.value;
  return (SUIT_POWER[a.maxCard.suit] || 0) - (SUIT_POWER[b.maxCard.suit] || 0);
}

/**
 * 斗牛智能 AI 决策（严格仅根据前 4 张明牌评估）
 */
export function decideNiuNiuAI(state, aiPlayer) {
  const visible4 = (aiPlayer.cards || []).slice(0, 4);
  const pts = visible4.map(cardBullPoint);
  const values = visible4.map((c) => c.value);

  const freq = new Map();
  for (const v of values) freq.set(v, (freq.get(v) || 0) + 1);
  const maxSame = Math.max(0, ...freq.values());

  let strength = 0.25;
  const sum4 = values.reduce((s, v) => s + v, 0);
  if (maxSame === 4 || (visible4.length === 4 && values.every((v) => v < 5) && sum4 <= 6)) {
    strength = 0.95;
  } else if (visible4.length === 4 && values.every((v) => v >= 11)) {
    strength = 0.86;
  } else {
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
      strength = 0.62 + (bestGuaranteedRem === 10 ? 0.18 : bestGuaranteedRem >= 7 ? 0.12 : 0.05);
    } else if (maxSame === 3) {
      strength = 0.64;
    } else {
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

const OFFLINE_NN_AI_ROSTER = [
  { nickname: "金算盘 · 沈万", avatar: "🧮", aggr: 0.42 },
  { nickname: "镖头 · 铁牛", avatar: "🐂", aggr: 0.72 },
  { nickname: "花魁 · 翠翠", avatar: "🏮", aggr: 0.55 },
  { nickname: "茶庄掌柜", avatar: "🍵", aggr: 0.36 },
  { nickname: "关西豪侠", avatar: "🐉", aggr: 0.78 },
];

export class OfflineNiuNiuEngine {
  constructor(options = {}) {
    this.baseBet = Math.max(1, Math.trunc(options.baseBet || 10));
    this.startingChips = Math.max(this.baseBet * 10, Math.trunc(options.startingChips || 1000));
    this.seatCount = Math.max(4, Math.min(6, Math.trunc(options.seatCount || 5)));
    this.deckFactory = options.deckFactory || (() => createNiuNiuDeck());
    this.humanPlayerId = options.humanPlayerId || "you";
    this.humanNickname = options.humanNickname || "你";
    this.humanAvatar = options.humanAvatar || "🤠";
    this.reset();
  }

  setSeatCount(n) {
    const next = Math.max(4, Math.min(6, Math.trunc(Number(n) || 5)));
    if (this.state && this.state.phase !== "idle" && this.state.phase !== "ended") {
      return this.seatCount;
    }
    this.seatCount = next;
    const savedHumanChips =
      this.state && this.state.players && this.state.players[0]
        ? this.state.players[0].chips
        : this.startingChips;
    this.reset(savedHumanChips);
    return this.seatCount;
  }

  reset(humanChips = this.startingChips) {
    const players = [
      {
        playerId: this.humanPlayerId,
        seatIndex: 0,
        nickname: this.humanNickname,
        avatar: this.humanAvatar,
        isAI: false,
        aiProfile: null,
        chips: Math.max(this.baseBet * 10, Math.trunc(humanChips)),
      },
    ];

    for (let i = 1; i < this.seatCount; i++) {
      const prof = OFFLINE_NN_AI_ROSTER[(i - 1) % OFFLINE_NN_AI_ROSTER.length];
      players.push({
        playerId: `ai_${i}`,
        seatIndex: i,
        nickname: prof.nickname,
        avatar: prof.avatar,
        isAI: true,
        aiProfile: { aggr: prof.aggr },
        chips: this.startingChips,
      });
    }

    this.state = {
      gameType: "niuniu",
      handNo: 0,
      phase: "idle",
      baseBet: this.baseBet,
      bankerSeat: -1,
      bankerMult: 1,
      turnSeat: -1,
      revealAll: false,
      runout: false,
      message: `明牌抢庄斗牛（${this.seatCount}人桌）· 点击「开始牌局」发牌`,
      lastEvent: null,
      players: players.map((p) => ({
        playerId: p.playerId,
        seatIndex: p.seatIndex,
        nickname: p.nickname,
        avatar: p.avatar,
        isAI: p.isAI,
        aiProfile: p.aiProfile,
        chips: p.chips,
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

  startHand() {
    for (const p of this.state.players) {
      if (p.chips < this.baseBet * 5) {
        p.chips += this.startingChips;
      }
      p.sittingOut = false;
    }

    const deck = this.deckFactory();
    this.state.handNo += 1;
    this.state.phase = "robbing";
    this.state.bankerSeat = -1;
    this.state.bankerMult = 1;
    this.state.turnSeat = -1;
    this.state.revealAll = false;
    this.state.runout = false;

    for (const p of this.state.players) {
      p.inCurrentHand = true;
      p.cards = [];
      p.robMult = -1;
      p.betMult = 0;
      p.hasActed = false;
      p.actionText = "";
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
      for (const p of this.state.players) {
        p.cards.push(deck.pop());
      }
    }

    this.state.message = `第 ${this.state.handNo} 局 · 明牌抢庄（前4张已亮）`;
    this.state.lastEvent = {
      type: "hand_started",
      gameType: "niuniu",
      handNo: this.state.handNo,
    };

    return this.getView();
  }

  getLegalActions(playerId = this.humanPlayerId) {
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

  stepOneAI() {
    const pending = this.getPendingAIPlayers();
    if (pending.length === 0) return null;
    const ai = pending[0];
    const dec = decideNiuNiuAI(this.state, ai);
    return this.applyAction(ai.playerId, dec.action, dec.mult, dec.speech);
  }

  applyAction(playerId, action, payloadOrMult = null, speech = "") {
    const player = this.getPlayerById(playerId);
    if (!player || !player.inCurrentHand) throw new Error("玩家本局未上桌");

    const act = String(action || "").toLowerCase();
    const rawMult =
      payloadOrMult !== null && typeof payloadOrMult === "object"
        ? payloadOrMult.mult
        : payloadOrMult;
    const mult = Number(rawMult);

    if (this.state.phase === "robbing") {
      if (act !== "rob") throw new Error("抢庄阶段仅支持 rob");
      if (player.robMult >= 0) throw new Error("已完成抢庄");
      if (!Number.isInteger(mult) || !VALID_ROB_MULTS.has(mult)) {
        throw new Error("抢庄倍数必须是 0/1/2/3");
      }

      player.robMult = mult;
      player.hasActed = true;
      player.actionText = mult === 0 ? "不抢" : `抢庄 x${mult}`;
      if (speech) player.bubble = speech;

      this.state.lastEvent = {
        type: "niuniu_rob",
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        mult,
        actionText: player.actionText,
      };

      if (this._inHandPlayers().every((p) => p.robMult >= 0)) {
        this._resolveBanker();
      }
      return this.getView();
    }

    if (this.state.phase === "betting") {
      if (act !== "bet") throw new Error("下注阶段仅支持 bet");
      if (player.seatIndex === this.state.bankerSeat) throw new Error("庄家无需下注");
      if (player.betMult > 0) throw new Error("已完成下注");
      if (!Number.isInteger(mult) || !VALID_BET_MULTS.has(mult)) {
        throw new Error("下注倍数必须是 1/2/3/5");
      }

      player.betMult = mult;
      player.hasActed = true;
      player.actionText = `下注 x${mult}`;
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
      return this.getView();
    }

    throw new Error("当前阶段不能操作");
  }

  _resolveBanker() {
    const participants = this._inHandPlayers();
    const maxRob = Math.max(...participants.map((p) => p.robMult));
    const candidates = participants.filter((p) => p.robMult === maxRob);
    const chosen = candidates[randomInt(candidates.length)];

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
        p.actionText = "";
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

  getView(viewerPlayerId = this.humanPlayerId) {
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
      turnTimeoutSec: 0,
      message: this.state.message,
      lastEvent: this.state.lastEvent,
      myPlayerId: viewer ? viewer.playerId : null,
      mySeatIndex: viewer ? viewer.seatIndex : -1,
      hostId: this.humanPlayerId,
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
          connected: true,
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

export default OfflineNiuNiuEngine;
