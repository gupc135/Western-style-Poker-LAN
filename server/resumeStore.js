"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { ProfileError } = require("./profileStore");

const Mahjong = require("../web/js/games/mahjongCore");
const Bluff = require("../web/js/games/bluffCore");
const MODES = new Set([...Bluff.modes,...Mahjong.modes, "blackjack", "holdem", "doudizhu", "niuniu", "zhajinhua", "tuolaji", "tractor", "domino", "knife", "guandan", "bridge", "gambler"]);
const Gambler = require("../web/js/games/gamblerCore");
const MAX_SLOT = 96 * 1024;
function invalid() {
  throw new ProfileError("INVALID_SAVE", "牌局存档格式有误");
}

function checkData(value, depth = 0) {
  if (depth > 24) invalid();
  if (value === null || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) invalid();
    return;
  }
  if (typeof value === "string") {
    if (value.length > 4096 || /[<>"\u0000]/.test(value)) invalid();
    return;
  }
  if (!value || typeof value !== "object") invalid();
  for (const [key, child] of Object.entries(value)) {
    if (["__proto__", "constructor", "prototype"].includes(key) || /[<>"\u0000]/.test(key)) invalid();
    checkData(child, depth + 1);
  }
}

// Only the authenticated account can address a slot. Practice state never enters the wallet.
class ResumeStore {
  constructor(profiles) {
    this.profiles = profiles;
  }

  file(token, mode) {
    const user = this.profiles.getByToken(token).username.toLowerCase();
    if (!MODES.has(mode)) invalid();
    const key = Buffer.from(user).toString("hex");
    return path.join(this.profiles.filePath + ".games", key, mode + ".json");
  }

  read(token, mode) {
    const file = this.file(token, mode);
    if (!fs.existsSync(file)) return null;
    const slot = JSON.parse(fs.readFileSync(file, "utf8"));
    if (slot.v !== 1 || slot.mode !== mode || !slot.id) invalid();
    return slot;
  }

  // Single Node server. Read, compare and rename without yielding to another request.
  save(token, mode, { base, slot } = {}) {
    const current = this.read(token, mode);
    if (!slot || slot.v !== 1 || slot.mode !== mode || !/^[a-z0-9-]{12,80}$/.test(slot.id) ||
        typeof slot.id !== "string" || !Number.isSafeInteger(slot.at) || slot.at < 0 ||
        slot.at > 8640000000000000 || typeof slot.info !== "string" || slot.info.length > 96 ||
        typeof slot.state?.phase !== "string") invalid();
    const data = { v: 1, mode, id: slot.id, at: slot.at, info: slot.info, state: slot.state };
    checkData(data);
    if (Bluff.modes.includes(mode)) {
      try { Bluff.restore(data.state,mode); } catch { invalid(); }
    }
    if (Mahjong.modes.includes(mode)) {
      try { Mahjong.restore(data.state,mode); } catch { invalid(); }
    }
    if (mode === "gambler") {
      try { Gambler.restore(data.state); } catch { invalid(); }
    }
    if (Buffer.byteLength(JSON.stringify(data)) > MAX_SLOT) invalid();
    if (current?.id === data.id) return current;
    if ((current?.id || null) !== base) {
      throw new ProfileError("SAVE_CONFLICT", "另一台设备已更新这个玩法，请选择要继续的进度", 409);
    }
    data.syncedAt = Date.now();
    const file = this.file(token, mode);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(file + ".tmp", file);
    return data;
  }
}

module.exports = { ResumeStore, MAX_SLOT };
