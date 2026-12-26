// Each account on each server has its own independent, versioned practice slots.
export const modes = ["holdem", "blackjack", "domino", "knife", "doudizhu", "niuniu", "zhajinhua", "tuolaji", "tractor", "guandan", "bridge"];
const phases = {
  idle: "准备入座", preflop: "翻牌前", flop: "翻牌", turn: "转牌", river: "河牌", betting: "下注",
  auction: "叫牌", returning: "还贡",
  player: "玩家操作", bidding: "叫地主", robbing: "抢庄", calling: "叫主", burying: "扣底",
  opening: "开牌", playing: "出牌", ended: "已结算", roundOver: "已结算", ready: "待挑战",
  running: "挑战中", paused: "暂停", finished: "本轮结束",
};
export function newId() {
  return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}
function describe(mode, s) {
  if (mode === "knife") return "第 " + s.level + " 关 · " + s.hits + " / " + s.goal + " · " + s.score + " 分";
  if (mode === "bridge") return "第 " + s.handNo + " 副 · " + phases[s.phase] + " · 南北 " + s.tricks[0] + " 墩";
  if (mode === "guandan") return "第 " + s.handNo + " 局 · " + phases[s.phase] + " · 手牌 " + s.players[0].cards.length + " 张";
  if (mode === "domino") return "第 " + s.handNo + " 局 · " + s.scores.join(" ∶ ") + " · " + (s.phase === "ended" ? "已结算" : "对局中");
  const chips = s.bankroll ?? s.players?.[0]?.chips;
  return [s.handNo && "第 " + s.handNo + " 局", phases[s.phase] || "进行中",
    Number.isFinite(chips) && "筹码 $" + chips.toLocaleString()].filter(Boolean).join(" · ");
}

function safeTree(value, depth = 0) {
  if (depth > 24) return false;
  if (typeof value === "string") return value.length <= 4096 && !/[<>"\u0000]/.test(value);
  if (typeof value === "number") return Number.isFinite(value);
  if (!value || typeof value !== "object") return true;
  return Object.entries(value).every(([key, v]) => !["__proto__", "constructor", "prototype"].includes(key)
    && !/[<>"\u0000]/.test(key) && safeTree(v, depth + 1));
}

export function validSlot(slot, mode) {
  if (!slot || slot.mode !== mode || slot.v !== 1 || !modes.includes(mode) ||
      typeof slot.id !== "string" || !/^[a-z0-9-]{12,80}$/.test(slot.id) ||
      typeof slot.info !== "string" || !Number.isSafeInteger(slot.at) || !safeTree(slot)) return false;
  const s = slot.state;
  if (!s || !Object.hasOwn(phases, s.phase)) return false;
  if (mode === "blackjack") return ["player", "betting", "roundOver"].includes(s.phase) && !s.isBusy &&
    Array.isArray(s.shoe) && Array.isArray(s.betChips) && Array.isArray(s.playerHands) && Array.isArray(s.dealerCards) &&
    Number.isFinite(s.bankroll) && (s.phase !== "player" || !!s.playerHands[s.activeHandIndex]);
  if (mode === "domino") {
    const { hand, bot, pile, line, scores } = s;
    if (![hand, bot, pile, line, scores].every(Array.isArray) || scores.length !== 2 || !scores.every(Number.isFinite)) return false;
    const tiles = [...hand, ...bot, ...pile, ...line];
    return ["playing", "ended"].includes(s.phase) && tiles.length === 28 && [0, 1].includes(s.turn) &&
      tiles.every(t => Array.isArray(t) && t.length === 2 && t.every(n => Number.isInteger(n) && n >= 0 && n <= 6)) &&
      new Set(tiles.map(([a,b]) => Math.min(a,b) * 7 + Math.max(a,b))).size === 28;
  }
  if (mode === "knife") return ["ready", "paused", "finished"].includes(s.phase) &&
    [s.level, s.goal, s.score, s.hits, s.remaining, s.lives, s.target].every(Number.isFinite)
    && s.target >= 0 && s.target < 5 && s.remaining > 0 && s.level >= 1;
  if (!Array.isArray(s.players) || s.players.length < 3 || s.players.length > 6 ||
      !s.players.every(p => Array.isArray(p?.cards) && Number.isFinite(p.chips))) return false;
  if (mode === "guandan" || mode === "bridge") {
    const gd = mode === "guandan", n = gd ? 108 : 52;
    if (s.players.length !== 4 || !s.players.every((p,i) => p.seatIndex === i && p.playerId === (i ? "ai"+i : "you")) ||
        !Array.isArray(s.played) || ![gd ? "returning" : "auction","playing","ended"].includes(s.phase) ||
        (s.phase !== "ended" && !s.players[s.turnSeat]?.cards.length)) return false;
    const cards = s.played.concat(s.players.flatMap(p => p.cards));
    if (cards.length !== n || new Set(cards.map(c => c?.id)).size !== n || !cards.every(c => {
      const i = c?.id % 54;
      return Number.isInteger(c?.id) && c.id >= 0 && c.id < n &&
        c.s === Math.floor(i/13) && c.r === (i>=52 ? i-36 : i%13+2);
    })) return false;
    if (gd) return s.gameType === mode && s.moves?.length === 4 && [s.out,s.passed,s.exchanges,s.teamLevels].every(Array.isArray) &&
      s.teamLevels.length === 2 && s.level >= 2 && s.level <= 14 &&
      (s.phase !== "returning" || s.exchanges.some(e => !e.done && e.to === s.turnSeat));
    return s.gameType === mode && [s.trick,s.lastTrick,s.tricks,s.auction,s.vulnerable,s.totals].every(Array.isArray) &&
      s.tricks.length === 2 && s.trick.length < 4 && s.trick.length === s.played.length % 4 &&
      s.players.every(p => p.cards.length + Math.floor(s.played.length/4) + Number(s.trick.some(t => t.seat===p.seatIndex)) === 13);
  }
  if (mode === "holdem") return !s.busy && Array.isArray(s.deck) && Array.isArray(s.board) &&
    s.players[0].isHuman && s.seatCount === s.players.length &&
    (["idle", "ended"].includes(s.phase) || (["preflop","flop","turn","river"].includes(s.phase) && !!s.players[s.turnIndex]));
  return s.gameType === mode && s.players[0].playerId === "you" &&
    (!["zhajinhua", "tuolaji"].includes(mode) || Array.isArray(s.actedThisRound));
}

// Persist the last acknowledged cloud ID beside each local record. Device clocks are
// for display only. A stale writer cannot overwrite another device's newer record.
export class SaveSlots {
  constructor(client, storage, notify = () => {}) {
    this.client = client;
    this.storage = storage;
    this.notify = notify;
    this.writing = new Map();
    this.timers = new Map();
  }

  owner() {
    return this.client.isLoggedIn()
      ? this.client.getApiBase() + "/" + this.client.getProfile().username.toLowerCase() : "guest";
  }
  key(mode) { return "wsp_game_v1:" + this.owner() + ":" + mode; }
  read(mode) {
    const raw = this.storage.getItem(this.key(mode));
    if (!raw) return null;
    const record = JSON.parse(raw);
    if (!validSlot(record.slot, mode)) throw new Error("本机存档无法读取");
    return record;
  }
  write(mode, record) {
    this.storage.setItem(this.key(mode), JSON.stringify(record));
  }
  checkpoint(mode, state, base) {
    const copy = JSON.parse(JSON.stringify(state, (key, value) => value instanceof Set ? [...value] : value));
    const slot = { v: 1, mode, state: copy, id: newId(), at: Date.now(), info: describe(mode, copy) };
    if (!validSlot(slot, mode)) throw new Error("牌局未就绪");
    const dirty = this.client.isLoggedIn();
    this.write(mode, { base, slot, dirty });
    this.notify(mode, dirty ? "本机已存 · 待同步" : "本机已存");
    if (dirty) this.schedule(mode);
    return slot;
  }
  schedule(mode) {
    const key = this.key(mode);
    if (this.timers.has(key)) return;
    this.timers.set(key, setTimeout(() => {
      this.timers.delete(key);
      if (key === this.key(mode)) this.flush(mode);
    }, 1300));
  }
  async flush(mode, leaving = false) {
    if (!this.client.isLoggedIn()) return;
    const key = this.key(mode);
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
    if (this.writing.has(key)) return this.writing.get(key);
    let item;
    try { item = this.read(mode); } catch { return; }
    if (!item?.dirty || item.conflict) return;
    const promise = this.upload(key, mode, item, leaving);
    this.writing.set(key, promise);
    try { await promise; } finally { this.writing.delete(key); }
  }
  async upload(key, mode, { slot, base }, leaving) {
    try {
      const ack = await this.client.gameSave(mode, { slot, base }, leaving);
      if (key !== this.key(mode) || ack.id !== slot.id) return;
      const now = this.read(mode);
      if (!now || now.base !== base) return;
      now.base = slot.id;
      now.dirty = now.slot.id !== slot.id;
      this.write(mode, now);
      if (now.dirty) this.schedule(mode);
      this.notify(mode, now.dirty ? "本机已存 · 待同步" : "已同步云端");
    } catch (e) {
      if (key !== this.key(mode)) return;
      if (e.code === "SAVE_CONFLICT") {
        const now = this.read(mode);
        if (now && now.base === base) this.write(mode, { ...now, conflict: true });
        this.notify(mode, "云端有新进度 · 下次选择");
      } else this.notify(mode, "本机已存 · 待联网同步");
    }
  }
  async options(mode) {
    const key = this.key(mode);
    if (this.writing.has(key)) await this.writing.get(key);
    let cloud = null, offline = false, broken = false;
    if (this.client.isLoggedIn()) {
      try {
        const response = await this.client.gameSave(mode);
        cloud = response.slot;
        if (cloud && !validSlot(cloud, mode)) throw new Error("不支持的云档");
      } catch { offline = true; cloud = null; }
    }
    if (this.key(mode) !== key) return null;
    let local;
    try { local = this.read(mode); } catch { broken = true; }
    const base = offline ? local?.base || null : cloud?.id || null;
    if (cloud && (!local || !local.dirty || local.slot.id === cloud.id)) {
      return { key, base, primary: cloud, source: "云端" };
    }
    const conflict = cloud && local?.dirty && local.base !== cloud.id;
    return { key, base, primary: local?.slot, source: "本机", other: conflict ? cloud : null, offline, broken };
  }
}
