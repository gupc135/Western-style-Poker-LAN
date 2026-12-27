"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const {
  INITIAL_CASH,
  MAX_ADMIN_GRANT,
  BAILOUT_THRESHOLD,
  OFFLINE_WIN_REWARD,
  OFFLINE_DAILY_REWARD_CAP,
  TAVERN_DIVIDEND_MAX_DAYS,
  TAVERN_VISIT_HOST_REWARD,
  TAVERN_VISIT_GUEST_REWARD,
  TAVERN_VISIT_DAILY_HOST_CAP,
  TAVERN_VISIT_DAILY_GUEST_CAP,
  TAVERN_VISIT_POPULARITY,
  TAVERN_HAND_POPULARITY,
  ROB_TARGETS,
  UPGRADES,
  TAVERN_LEVELS,
  TAVERN_DECOR_CATEGORIES,
  COSMETIC_CATEGORIES,
  ACHIEVEMENTS,
  getBeijingDateKey,
  getNextBeijingDateKey,
  diffBeijingDays,
  getRobGearSpec,
  getRobPreview,
  getStreakBountySpec,
  getStreakBountyAmount,
  getBailoutAmount,
  getTavernLevelSpec,
  findCosmetic,
  findTavernDecor,
  findInteraction,
  getTitleText,
  getAchievementMeta,
} = require("./economyCatalog");

const SCHEMA_VERSION = 2;
const USERNAME_RE = /^[a-zA-Z0-9_\u4e00-\u9fa5]{2,16}$/;
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_HISTORY_ITEMS = 40;
const MAX_SETTLED_HAND_IDS = 5000;
const MAX_PROCESSED_EVENT_IDS = 500;
const MAX_ADMIN_IDEMPOTENCY_IDS = 200;
const ADMIN_RATE_WINDOW_MS = 10 * 60 * 1000;
const ADMIN_MAX_FAILS = 5;
const SIX_LAN_GAMES = ["holdem", "doudizhu", "niuniu", "zhajinhua", "tuolaji", "tractor"];

class ProfileError extends Error {
  constructor(code, message, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

class ProfileStoreCorruptError extends Error {
  constructor(message) {
    super(message);
    this.code = "PROFILE_STORE_CORRUPT";
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== "string" || !stored.includes(":")) return false;
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function safeEqualStrings(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function sanitizeNickname(raw, fallback = "牛仔") {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 16);
  return cleaned || fallback;
}

function sanitizeTavernName(raw, fallback = "无名木棚") {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 18);
  return cleaned || fallback;
}

function sanitizeAvatar(raw, fallback = "🤠") {
  const str = String(raw ?? "").trim();
  if (!str) return fallback;
  return Array.from(str).slice(0, 2).join("");
}

function cloneJson(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function sumLockedChips(tableLocks) {
  if (!tableLocks || typeof tableLocks !== "object") return 0;
  let total = 0;
  for (const entry of Object.values(tableLocks)) {
    total += Math.max(0, Math.round(Number(entry && entry.amount) || 0));
  }
  return total;
}

function getTotalWealth(acc) {
  return Math.max(0, Math.round(Number(acc.cash) || 0)) +
    Math.max(0, Math.round(Number(acc.bank) || 0)) +
    sumLockedChips(acc.tableLocks);
}

function getNetEarnedWealth(acc) {
  const adminTotal = Math.max(0, Math.round(Number(acc.stats && acc.stats.adminGrantedTotal) || 0));
  return Math.max(0, getTotalWealth(acc) - adminTotal);
}

function migrateAndEnsureAccount(raw, usernameKey) {
  // 向下兼容 v1 存档：coins -> cash；upgrades.saloon_dividend -> tavern.level
  const hasV2Cash = raw && raw.cash !== undefined;
  const legacyCoins = Math.max(0, Math.round(Number(raw && raw.coins) || 0));
  const cash = hasV2Cash ? Math.max(0, Math.round(Number(raw.cash) || 0)) : legacyCoins;
  const bank = Math.max(0, Math.round(Number(raw && raw.bank) || 0));
  const tableLocks = raw && raw.tableLocks && typeof raw.tableLocks === "object" ? cloneJson(raw.tableLocks) : {};

  const legacyDividendLv = Math.max(0, Math.min(4, Math.trunc(Number(raw?.upgrades?.saloon_dividend) || 0)));
  const upgrades = {
    rob_gear: Math.max(0, Math.min(4, Math.trunc(Number(raw?.upgrades?.rob_gear) || 0))),
    streak_bounty: Math.max(0, Math.min(4, Math.trunc(Number(raw?.upgrades?.streak_bounty) || 0))),
    bailout_insurance: Math.max(0, Math.min(4, Math.trunc(Number(raw?.upgrades?.bailout_insurance) || 0))),
  };

  const owned = {
    tableTheme: Array.isArray(raw?.cosmetics?.owned?.tableTheme)
      ? Array.from(new Set(["classic_green", ...raw.cosmetics.owned.tableTheme]))
      : ["classic_green"],
    cardBack: Array.isArray(raw?.cosmetics?.owned?.cardBack)
      ? Array.from(new Set(["classic_red", ...raw.cosmetics.owned.cardBack]))
      : ["classic_red"],
    avatarFrame: Array.isArray(raw?.cosmetics?.owned?.avatarFrame)
      ? Array.from(new Set(["none", ...raw.cosmetics.owned.avatarFrame]))
      : ["none"],
    title: Array.isArray(raw?.cosmetics?.owned?.title)
      ? Array.from(new Set(["none", ...raw.cosmetics.owned.title]))
      : ["none"],
  };
  const equipped = {
    tableTheme: owned.tableTheme.includes(raw?.cosmetics?.equipped?.tableTheme)
      ? raw.cosmetics.equipped.tableTheme
      : "classic_green",
    cardBack: owned.cardBack.includes(raw?.cosmetics?.equipped?.cardBack)
      ? raw.cosmetics.equipped.cardBack
      : "classic_red",
    avatarFrame: owned.avatarFrame.includes(raw?.cosmetics?.equipped?.avatarFrame)
      ? raw.cosmetics.equipped.avatarFrame
      : "none",
    title: owned.title.includes(raw?.cosmetics?.equipped?.title)
      ? raw.cosmetics.equipped.title
      : "none",
  };

  const rawTavern = raw && raw.tavern && typeof raw.tavern === "object" ? raw.tavern : {};
  const tavernLevel = Math.max(
    1,
    Math.min(
      TAVERN_LEVELS.length,
      Math.trunc(Number(rawTavern.level) || (legacyDividendLv > 0 ? Math.min(5, legacyDividendLv + 1) : 1))
    )
  );
  const decorOwned = {
    signboard: Array.isArray(rawTavern?.decorOwned?.signboard)
      ? Array.from(new Set(["wood_basic", ...rawTavern.decorOwned.signboard]))
      : ["wood_basic"],
    felt: Array.isArray(rawTavern?.decorOwned?.felt)
      ? Array.from(new Set(["classic_green", ...rawTavern.decorOwned.felt]))
      : ["classic_green"],
    wall: Array.isArray(rawTavern?.decorOwned?.wall)
      ? Array.from(new Set(["empty_plank", ...rawTavern.decorOwned.wall]))
      : ["empty_plank"],
  };
  const decorEquipped = {
    signboard: decorOwned.signboard.includes(rawTavern?.decorEquipped?.signboard)
      ? rawTavern.decorEquipped.signboard
      : "wood_basic",
    felt: decorOwned.felt.includes(rawTavern?.decorEquipped?.felt)
      ? rawTavern.decorEquipped.felt
      : "classic_green",
    wall: decorOwned.wall.includes(rawTavern?.decorEquipped?.wall)
      ? rawTavern.decorEquipped.wall
      : "empty_plank",
  };

  const nickname = sanitizeNickname(raw?.nickname, raw?.username || usernameKey);
  const achievements = Array.isArray(raw?.achievements) ? Array.from(new Set(raw.achievements)) : [];
  const rawShowcase = Array.isArray(rawTavern.showcase) ? rawTavern.showcase : [];
  const maxSlots = getTavernLevelSpec(tavernLevel).showcaseSlots;
  const showcase = rawShowcase.filter((id) => achievements.includes(id)).slice(0, maxSlots);

  const oldStats = raw && raw.stats && typeof raw.stats === "object" ? raw.stats : {};
  const legacyReal = oldStats.real && typeof oldStats.real === "object" ? oldStats.real : {};
  const legacyCasual = oldStats.casual && typeof oldStats.casual === "object" ? oldStats.casual : {};
  const legacyOffline = oldStats.offline && typeof oldStats.offline === "object" ? oldStats.offline : {};

  return {
    usernameKey,
    username: raw.username || usernameKey,
    passwordHash: raw.passwordHash,
    // Server-only marker for seeded demo profiles. Never accepted from a client.
    ...(raw.excludeFromLeaderboard === true ? { excludeFromLeaderboard: true } : {}),
    nickname,
    avatar: sanitizeAvatar(raw.avatar, "🤠"),
    cash,
    bank,
    tableLocks,
    createdAt: raw.createdAt || Date.now(),
    updatedAt: raw.updatedAt || Date.now(),
    lastRobDate: raw.lastRobDate || "",
    lastBailoutDate: raw.lastBailoutDate || "",
    upgrades,
    cosmetics: { owned, equipped },
    tavern: {
      name: sanitizeTavernName(rawTavern.name, `${nickname}的木棚`),
      level: tavernLevel,
      popularity: Math.max(0, Math.trunc(Number(rawTavern.popularity) || 0)),
      lastDividendDate: rawTavern.lastDividendDate || raw.lastDividendDate || "",
      decorOwned,
      decorEquipped,
      showcase,
      totalVisits: Math.max(0, Math.trunc(Number(rawTavern.totalVisits) || 0)),
      uniqueVisitors: Array.isArray(rawTavern.uniqueVisitors)
        ? Array.from(new Set(rawTavern.uniqueVisitors))
        : [],
      visitedMap: rawTavern.visitedMap && typeof rawTavern.visitedMap === "object"
        ? { ...rawTavern.visitedMap }
        : {},
    },
    dailyTrackers: {
      bountyDate: raw?.dailyTrackers?.bountyDate || "",
      bountyEarned: Math.max(0, Math.round(Number(raw?.dailyTrackers?.bountyEarned) || 0)),
      offlineDate: raw?.dailyTrackers?.offlineDate || "",
      offlineEarned: Math.max(0, Math.round(Number(raw?.dailyTrackers?.offlineEarned) || 0)),
      hostVisitDate: raw?.dailyTrackers?.hostVisitDate || "",
      hostVisitCount: Math.max(0, Math.trunc(Number(raw?.dailyTrackers?.hostVisitCount) || 0)),
      guestVisitDate: raw?.dailyTrackers?.guestVisitDate || "",
      guestVisitCount: Math.max(0, Math.trunc(Number(raw?.dailyTrackers?.guestVisitCount) || 0)),
    },
    achievements,
    stats: {
      robCount: Math.max(0, Math.trunc(Number(oldStats.robCount) || 0)),
      shopPurchases: Math.max(0, Math.trunc(Number(oldStats.shopPurchases) || 0)),
      adminGrantedTotal: Math.max(0, Math.round(Number(oldStats.adminGrantedTotal) || 0)),
      peakNetWealth: Math.max(
        Math.round(Number(oldStats.peakNetWealth) || 0),
        Math.round(Number(oldStats.peakCoins) || 0),
        cash + bank + sumLockedChips(tableLocks)
      ),
      needsComeback: Boolean(oldStats.needsComeback),
      comebackWins: Math.max(0, Math.trunc(Number(oldStats.comebackWins) || 0)),
      real: {
        totalGames: Math.max(0, Math.trunc(Number(legacyReal.totalGames ?? oldStats.totalGames) || 0)),
        wins: Math.max(0, Math.trunc(Number(legacyReal.wins ?? oldStats.wins) || 0)),
        losses: Math.max(0, Math.trunc(Number(legacyReal.losses ?? oldStats.losses) || 0)),
        currentStreak: Math.max(0, Math.trunc(Number(legacyReal.currentStreak ?? oldStats.currentStreak) || 0)),
        bestStreak: Math.max(0, Math.trunc(Number(legacyReal.bestStreak ?? oldStats.bestStreak) || 0)),
        netProfit: Math.round(Number(legacyReal.netProfit ?? oldStats.netProfit) || 0),
        pureHumanGames: Math.max(0, Math.trunc(Number(legacyReal.pureHumanGames) || 0)),
        pureHumanNetProfit: Math.round(Number(legacyReal.pureHumanNetProfit) || 0),
        aiGames: Math.max(0, Math.trunc(Number(legacyReal.aiGames) || 0)),
        aiNetProfit: Math.round(Number(legacyReal.aiNetProfit) || 0),
        ddzWins: Math.max(0, Math.trunc(Number(legacyReal.ddzWins ?? oldStats.ddzWins) || 0)),
        killLeopardCount: Math.max(0, Math.trunc(Number(legacyReal.killLeopardCount ?? oldStats.killLeopardCount) || 0)),
        openAllWins: Math.max(0, Math.trunc(Number(legacyReal.openAllWins ?? oldStats.openAllWins) || 0)),
        niuniuHighWins: Math.max(0, Math.trunc(Number(legacyReal.niuniuHighWins ?? oldStats.niuniuHighWins) || 0)),
        holdemBigPots: Math.max(0, Math.trunc(Number(legacyReal.holdemBigPots ?? oldStats.holdemBigPots) || 0)),
        tractorKouDi: Math.max(0, Math.trunc(Number(legacyReal.tractorKouDi) || 0)),
        royalFlushes: Math.max(0, Math.trunc(Number(legacyReal.royalFlushes) || 0)),
        byGame: legacyReal.byGame && typeof legacyReal.byGame === "object"
          ? cloneJson(legacyReal.byGame)
          : oldStats.byGame && typeof oldStats.byGame === "object"
            ? cloneJson(oldStats.byGame)
            : {},
      },
      casual: {
        totalGames: Math.max(0, Math.trunc(Number(legacyCasual.totalGames) || 0)),
        wins: Math.max(0, Math.trunc(Number(legacyCasual.wins) || 0)),
        byGame: legacyCasual.byGame && typeof legacyCasual.byGame === "object" ? cloneJson(legacyCasual.byGame) : {},
      },
      offline: {
        totalGames: Math.max(0, Math.trunc(Number(legacyOffline.totalGames) || 0)),
        wins: Math.max(0, Math.trunc(Number(legacyOffline.wins) || 0)),
        blackjackNaturals: Math.max(
          0,
          Math.trunc(Number(legacyOffline.blackjackNaturals ?? oldStats.blackjackNaturals) || 0)
        ),
        byGame: legacyOffline.byGame && typeof legacyOffline.byGame === "object" ? cloneJson(legacyOffline.byGame) : {},
      },
    },
    processedEventIds: Array.isArray(raw.processedEventIds)
      ? raw.processedEventIds.slice(-MAX_PROCESSED_EVENT_IDS)
      : [],
    history: Array.isArray(raw.history) ? raw.history.slice(0, MAX_HISTORY_ITEMS) : [],
  };
}

class ProfileStore {
  constructor(options = {}) {
    this.filePath = options.filePath || path.resolve(__dirname, "..", "data", "profiles.json");
    this.adminGrantCode = String(options.adminGrantCode || "").trim();
    this.randomFn = typeof options.randomFn === "function" ? options.randomFn : Math.random;
    this.accounts = new Map();
    this.sessions = new Map();
    this.settledHandIds = new Set();
    this.adminIdempotency = new Map();
    this.adminFailAttempts = new Map(); // key -> number[] timestamps
    this._load();
    this._recoverTableLocksOnBoot();
  }

  _load() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const mainExists = fs.existsSync(this.filePath);
    const bakPath = `${this.filePath}.bak`;
    const bakExists = fs.existsSync(bakPath);
    if (!mainExists && !bakExists) return;

    const candidates = [];
    if (mainExists) candidates.push({ path: this.filePath, label: "main" });
    if (bakExists) candidates.push({ path: bakPath, label: "backup" });

    let loaded = null;
    for (const c of candidates) {
      try {
        const raw = fs.readFileSync(c.path, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.accounts && typeof parsed.accounts === "object") {
          loaded = parsed;
          this.loadedFromBackup = c.label === "backup";
          break;
        }
      } catch {
        // 尝试下一个候选备份
      }
    }

    if (!loaded) {
      throw new ProfileStoreCorruptError(
        `存档主文件与备份均已损坏，拒绝覆盖为空档！请手动检查 ${this.filePath}`
      );
    }

    for (const [key, val] of Object.entries(loaded.accounts)) {
      if (val && typeof val === "object") {
        this.accounts.set(key, migrateAndEnsureAccount(val, key));
      }
    }

    const now = Date.now();
    if (loaded.sessions && typeof loaded.sessions === "object") {
      for (const [tok, info] of Object.entries(loaded.sessions)) {
        if (info && info.usernameKey && this.accounts.has(info.usernameKey) && (!info.expiresAt || info.expiresAt > now)) {
          this.sessions.set(tok, {
            usernameKey: info.usernameKey,
            expiresAt: info.expiresAt || now + TOKEN_TTL_MS,
          });
        }
      }
    }

    if (Array.isArray(loaded.settledHandIds)) {
      for (const id of loaded.settledHandIds.slice(-MAX_SETTLED_HAND_IDS)) {
        this.settledHandIds.add(String(id));
      }
    }

    if (loaded.adminIdempotency && typeof loaded.adminIdempotency === "object") {
      for (const [k, v] of Object.entries(loaded.adminIdempotency)) {
        this.adminIdempotency.set(k, v);
      }
    }
  }

  _recoverTableLocksOnBoot() {
    let changed = false;
    const now = Date.now();
    for (const acc of this.accounts.values()) {
      const locked = sumLockedChips(acc.tableLocks);
      if (locked > 0) {
        acc.cash += locked;
        acc.tableLocks = {};
        acc.updatedAt = now;
        this._pushHistory(acc, "lock_recover", locked, "服务重启自动退还在桌筹码", now);
        changed = true;
      }
    }
    if (changed) {
      this._save();
    }
  }

  _save() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const now = Date.now();
    for (const [tok, info] of this.sessions.entries()) {
      if (info.expiresAt <= now || !this.accounts.has(info.usernameKey)) {
        this.sessions.delete(tok);
      }
    }
    const settledArr = Array.from(this.settledHandIds).slice(-MAX_SETTLED_HAND_IDS);
    this.settledHandIds = new Set(settledArr);

    const idemEntries = Array.from(this.adminIdempotency.entries()).slice(-MAX_ADMIN_IDEMPOTENCY_IDS);
    this.adminIdempotency = new Map(idemEntries);

    const payload = JSON.stringify(
      {
        version: SCHEMA_VERSION,
        savedAt: now,
        accounts: Object.fromEntries(this.accounts.entries()),
        sessions: Object.fromEntries(this.sessions.entries()),
        settledHandIds: settledArr,
        adminIdempotency: Object.fromEntries(idemEntries),
      },
      null,
      2
    );

    const tmpPath = `${this.filePath}.tmp`;
    const bakPath = `${this.filePath}.bak`;
    fs.writeFileSync(tmpPath, payload, "utf8");
    if (fs.existsSync(this.filePath)) {
      try {
        fs.copyFileSync(this.filePath, bakPath);
      } catch {}
    }
    fs.renameSync(tmpPath, this.filePath);
  }

  _pushHistory(acc, type, delta, label, now = Date.now()) {
    acc.history.unshift({
      ts: now,
      type,
      delta: Math.round(Number(delta) || 0),
      balance: acc.cash,
      bank: acc.bank,
      locked: sumLockedChips(acc.tableLocks),
      label: String(label || "").slice(0, 80),
    });
    if (acc.history.length > MAX_HISTORY_ITEMS) {
      acc.history.length = MAX_HISTORY_ITEMS;
    }
  }

  _createSession(usernameKey, now = Date.now()) {
    const token = crypto.randomBytes(32).toString("hex");
    this.sessions.set(token, { usernameKey, expiresAt: now + TOKEN_TTL_MS });
    return token;
  }

  _requireAccountByToken(token, now = Date.now()) {
    if (!token || typeof token !== "string") {
      throw new ProfileError("AUTH_REQUIRED", "请先登录云账号", 401);
    }
    const clean = token.trim();
    const sess = this.sessions.get(clean);
    if (!sess || sess.expiresAt <= now) {
      if (sess) this.sessions.delete(clean);
      throw new ProfileError("AUTH_EXPIRED", "登录已过期，请重新登录", 401);
    }
    const acc = this.accounts.get(sess.usernameKey);
    if (!acc) {
      this.sessions.delete(clean);
      throw new ProfileError("AUTH_EXPIRED", "账号不存在，请重新登录", 401);
    }
    return acc;
  }

  _resetTrackerIfNewDay(acc, today) {
    const t = acc.dailyTrackers;
    if (t.bountyDate !== today) {
      t.bountyDate = today;
      t.bountyEarned = 0;
    }
    if (t.offlineDate !== today) {
      t.offlineDate = today;
      t.offlineEarned = 0;
    }
    if (t.hostVisitDate !== today) {
      t.hostVisitDate = today;
      t.hostVisitCount = 0;
    }
    if (t.guestVisitDate !== today) {
      t.guestVisitDate = today;
      t.guestVisitCount = 0;
    }
  }

  _evaluateAchievements(acc, now = Date.now(), { allowWealth = true } = {}) {
    const owned = new Set(acc.achievements);
    const unlocked = [];

    const check = (id, cond) => {
      if (!cond || owned.has(id)) return;
      const meta = getAchievementMeta(id);
      if (!meta) return;
      owned.add(id);
      acc.achievements.push(id);
      if (meta.rewardCoins > 0) {
        acc.cash += meta.rewardCoins;
        this._pushHistory(acc, "achievement", meta.rewardCoins, `成就「${meta.name}」奖励`, now);
      }
      if (meta.unlockTitle && !acc.cosmetics.owned.title.includes(meta.unlockTitle)) {
        acc.cosmetics.owned.title.push(meta.unlockTitle);
      }
      unlocked.push({
        id: meta.id,
        icon: meta.icon,
        name: meta.name,
        desc: meta.desc,
        rarity: meta.rarity,
        hidden: Boolean(meta.hidden),
        rewardCoins: meta.rewardCoins,
        unlockTitle: meta.unlockTitle,
        unlockTitleText: meta.unlockTitle ? getTitleText(meta.unlockTitle) : "",
      });
    };

    const maxUpgradeLevel = Math.max(
      acc.upgrades.rob_gear,
      acc.upgrades.streak_bounty,
      acc.upgrades.bailout_insurance
    );
    const real = acc.stats.real;
    const allSixWon = SIX_LAN_GAMES.every((g) => Number(real.byGame?.[g]?.wins || 0) >= 1);

    for (let pass = 0; pass < 2; pass++) {
      const netEarned = getNetEarnedWealth(acc);
      if (allowWealth && netEarned > acc.stats.peakNetWealth) {
        acc.stats.peakNetWealth = netEarned;
      }

      check("first_rob", acc.stats.robCount >= 1);
      check("rob_5", acc.stats.robCount >= 5);
      check("first_win", real.wins >= 1);
      check("games_20", real.totalGames >= 20);
      check("games_100", real.totalGames >= 100);
      check("win_streak_3", real.bestStreak >= 3);
      check("win_streak_5", real.bestStreak >= 5);
      if (allowWealth) {
        check("coins_5k", netEarned >= 5000);
        check("coins_20k", netEarned >= 20000);
        check("coins_100k", netEarned >= 100000);
      }
      check("first_shop", acc.stats.shopPurchases >= 1);
      check("upgrade_max", maxUpgradeLevel >= 4);
      check("kill_leopard_235", real.killLeopardCount >= 1);
      check("tlj_open_all", real.openAllWins >= 1);
      check("ddz_3_wins", real.ddzWins >= 3);
      check("niuniu_high", real.niuniuHighWins >= 1);
      check("bj_natural", acc.stats.offline.blackjackNaturals >= 1);
      check("holdem_big_pot", real.holdemBigPots >= 1);
      check("tractor_kou_di", real.tractorKouDi >= 1);
      check("comeback_king", acc.stats.comebackWins >= 3);
      check("royal_flush", real.royalFlushes >= 1);
      check("all_rounder", allSixWon);
      check("full_house_tavern", acc.tavern.level >= 3 && acc.tavern.uniqueVisitors.length >= 5);
    }

    return unlocked;
  }

  _calcPendingDividendDays(acc, today) {
    if (!acc.tavern.lastDividendDate) return 1;
    const diff = diffBeijingDays(acc.tavern.lastDividendDate, today);
    return Math.max(0, Math.min(TAVERN_DIVIDEND_MAX_DAYS, diff));
  }

  getPublicTavern(username) {
    const key = String(username || "").trim().toLowerCase();
    const acc = this.accounts.get(key);
    if (!acc) return null;
    const lvSpec = getTavernLevelSpec(acc.tavern.level);
    const signboard = findTavernDecor("signboard", acc.tavern.decorEquipped.signboard);
    const felt = findTavernDecor("felt", acc.tavern.decorEquipped.felt);
    const wall = findTavernDecor("wall", acc.tavern.decorEquipped.wall);
    const showcase = (acc.tavern.showcase || [])
      .slice(0, lvSpec.showcaseSlots)
      .map((id) => getAchievementMeta(id))
      .filter(Boolean)
      .map((a) => ({ id: a.id, icon: a.icon, name: a.name, rarity: a.rarity }));

    // 严格脱敏：绝不暴露余额、银行存款、在桌筹码、密码或账号凭证
    return {
      ownerUsername: acc.username,
      ownerNickname: acc.nickname,
      ownerAvatar: acc.avatar,
      ownerFrame: acc.cosmetics.equipped.avatarFrame || "none",
      ownerTitleText: getTitleText(acc.cosmetics.equipped.title),
      name: acc.tavern.name,
      level: acc.tavern.level,
      levelName: lvSpec.name,
      levelIcon: lvSpec.icon,
      popularity: acc.tavern.popularity,
      totalVisits: acc.tavern.totalVisits,
      uniqueVisitorCount: acc.tavern.uniqueVisitors.length,
      showcaseSlots: lvSpec.showcaseSlots,
      showcase,
      decor: {
        signboard: signboard ? { id: signboard.id, name: signboard.name, swatch: signboard.swatch, rarity: signboard.rarity } : null,
        felt: felt ? { id: felt.id, name: felt.name, swatch: felt.swatch, rarity: felt.rarity } : null,
        wall: wall ? { id: wall.id, name: wall.name, swatch: wall.swatch, rarity: wall.rarity } : null,
      },
    };
  }

  serializeProfile(acc, now = Date.now()) {
    const today = getBeijingDateKey(now);
    const locked = sumLockedChips(acc.tableLocks);
    const totalWealth = acc.cash + acc.bank + locked;
    const lvSpec = getTavernLevelSpec(acc.tavern.level);
    const pendingDividendDays = this._calcPendingDividendDays(acc, today);
    const pendingDividendAmount = pendingDividendDays * lvSpec.dailyDividend;
    const bailoutAmount = getBailoutAmount(acc.upgrades.bailout_insurance);
    const bountySpec = getStreakBountySpec(acc.upgrades.streak_bounty);
    const bountyUsed = acc.dailyTrackers.bountyDate === today ? acc.dailyTrackers.bountyEarned : 0;
    const offlineUsed = acc.dailyTrackers.offlineDate === today ? acc.dailyTrackers.offlineEarned : 0;

    return {
      schemaVersion: SCHEMA_VERSION,
      username: acc.username,
      nickname: acc.nickname,
      avatar: acc.avatar,
      coins: acc.cash, // 兼容字段：等同随身可用现金
      cash: acc.cash,
      bank: acc.bank,
      lockedChips: locked,
      totalWealth,
      netEarnedWealth: getNetEarnedWealth(acc),
      tableLocks: cloneJson(acc.tableLocks),
      createdAt: acc.createdAt,
      updatedAt: acc.updatedAt,
      upgrades: { ...acc.upgrades },
      cosmetics: {
        owned: cloneJson(acc.cosmetics.owned),
        equipped: { ...acc.cosmetics.equipped },
        equippedTitleText: getTitleText(acc.cosmetics.equipped.title),
      },
      tavern: {
        name: acc.tavern.name,
        level: acc.tavern.level,
        levelName: lvSpec.name,
        levelIcon: lvSpec.icon,
        dailyDividend: lvSpec.dailyDividend,
        pendingDividendDays,
        pendingDividendAmount,
        popularity: acc.tavern.popularity,
        totalVisits: acc.tavern.totalVisits,
        uniqueVisitorCount: acc.tavern.uniqueVisitors.length,
        showcaseSlots: lvSpec.showcaseSlots,
        showcase: [...acc.tavern.showcase],
        decorOwned: cloneJson(acc.tavern.decorOwned),
        decorEquipped: { ...acc.tavern.decorEquipped },
      },
      achievements: [...acc.achievements],
      stats: {
        ...acc.stats,
        real: { ...acc.stats.real, byGame: cloneJson(acc.stats.real.byGame) },
        casual: { ...acc.stats.casual, byGame: cloneJson(acc.stats.casual.byGame) },
        offline: { ...acc.stats.offline, byGame: cloneJson(acc.stats.offline.byGame) },
        // 兼容旧前端摘要读取（仅取正式金币局数据）
        totalGames: acc.stats.real.totalGames,
        wins: acc.stats.real.wins,
        losses: acc.stats.real.losses,
        currentStreak: acc.stats.real.currentStreak,
        bestStreak: acc.stats.real.bestStreak,
        netProfit: acc.stats.real.netProfit,
        peakCoins: acc.stats.peakNetWealth,
      },
      dailyStatus: {
        today,
        nextResetDate: getNextBeijingDateKey(now),
        canRob: acc.lastRobDate !== today,
        lastRobDate: acc.lastRobDate,
        robPreviews: {
          general_store: getRobPreview("general_store", acc.upgrades.rob_gear),
          armored_train: getRobPreview("armored_train", acc.upgrades.rob_gear),
          system_bank: getRobPreview("system_bank", acc.upgrades.rob_gear),
        },
        canDividend: pendingDividendDays > 0,
        dividendDays: pendingDividendDays,
        dividendAmount: pendingDividendAmount,
        canBailout: totalWealth < BAILOUT_THRESHOLD && acc.lastBailoutDate !== today,
        bailoutAmount,
        bailoutThreshold: BAILOUT_THRESHOLD,
        bountyDailyUsed: bountyUsed,
        bountyDailyCap: bountySpec.dailyCap,
        offlineDailyUsed: offlineUsed,
        offlineDailyCap: OFFLINE_DAILY_REWARD_CAP,
      },
      history: acc.history.slice(0, 20),
    };
  }

  getSeatCosmetics(username) {
    const key = String(username || "").trim().toLowerCase();
    const acc = this.accounts.get(key);
    if (!acc) return { avatarFrame: "none", title: "none", titleText: "" };
    return {
      avatarFrame: acc.cosmetics.equipped.avatarFrame || "none",
      title: acc.cosmetics.equipped.title || "none",
      titleText: getTitleText(acc.cosmetics.equipped.title),
    };
  }

  getCoinsByUsername(username) {
    const key = String(username || "").trim().toLowerCase();
    const acc = this.accounts.get(key);
    return acc ? acc.cash : null;
  }

  getAccountSummaryByToken(token, now = Date.now()) {
    try {
      const acc = this._requireAccountByToken(token, now);
      return {
        usernameKey: acc.usernameKey,
        username: acc.username,
        nickname: acc.nickname,
        avatar: acc.avatar,
        coins: acc.cash,
        cash: acc.cash,
        bank: acc.bank,
        cosmetics: this.getSeatCosmetics(acc.usernameKey),
      };
    } catch {
      return null;
    }
  }

  getByToken(token, now = Date.now()) {
    return this.serializeProfile(this._requireAccountByToken(token, now), now);
  }

  getPublicProfile(username, now = Date.now()) {
    const acc = this.accounts.get(String(username || "").trim().toLowerCase());
    return acc ? this.serializeProfile(acc, now) : null;
  }

  // ==================== 账号鉴权 ====================
  register({ username, password, nickname, avatar }, now = Date.now()) {
    const cleanUser = String(username || "").trim();
    if (!USERNAME_RE.test(cleanUser)) {
      throw new ProfileError("INVALID_USERNAME", "账号需为 2~16 位中英文、数字或下划线");
    }
    const cleanPass = String(password || "");
    if (cleanPass.length < 4 || cleanPass.length > 32) {
      throw new ProfileError("INVALID_PASSWORD", "密码长度需为 4~32 位");
    }
    const key = cleanUser.toLowerCase();
    if (this.accounts.has(key)) {
      throw new ProfileError("USERNAME_EXISTS", "该账号已被注册，请直接登录或换个名字", 409);
    }

    const displayNick = sanitizeNickname(nickname, cleanUser);
    const acc = migrateAndEnsureAccount(
      {
        username: cleanUser,
        passwordHash: hashPassword(cleanPass),
        nickname: displayNick,
        avatar: sanitizeAvatar(avatar, "🤠"),
        cash: INITIAL_CASH,
        bank: 0,
        createdAt: now,
        updatedAt: now,
        tavern: {
          name: `${displayNick}的木棚`,
          level: 1,
          popularity: 0,
          lastDividendDate: "",
        },
      },
      key
    );
    this._pushHistory(acc, "init", INITIAL_CASH, "新玩家酒馆启动金", now);
    this.accounts.set(key, acc);
    const token = this._createSession(key, now);
    this._save();
    return { token, profile: this.serializeProfile(acc, now) };
  }

  login({ username, password }, now = Date.now()) {
    const key = String(username || "").trim().toLowerCase();
    const acc = this.accounts.get(key);
    if (!acc || !verifyPassword(password, acc.passwordHash)) {
      throw new ProfileError("INVALID_CREDENTIALS", "账号或密码不正确", 401);
    }
    const token = this._createSession(key, now);
    acc.updatedAt = now;
    this._save();
    return { token, profile: this.serializeProfile(acc, now) };
  }

  logout(token) {
    if (token && this.sessions.delete(String(token).trim())) {
      this._save();
    }
    return { ok: true };
  }

  updateProfile(token, { nickname, avatar }, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    if (nickname !== undefined) acc.nickname = sanitizeNickname(nickname, acc.nickname);
    if (avatar !== undefined) acc.avatar = sanitizeAvatar(avatar, acc.avatar);
    acc.updatedAt = now;
    this._save();
    return { profile: this.serializeProfile(acc, now) };
  }

  // ==================== 银行存取与在桌筹码托管 ====================
  bankDeposit(token, amount, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    const amt = Math.trunc(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new ProfileError("INVALID_AMOUNT", "存入金额必须为正整数");
    }
    if (acc.cash < amt) {
      throw new ProfileError("INSUFFICIENT_CASH", `随身现金不足（当前 $${acc.cash.toLocaleString("en-US")}）`);
    }
    acc.cash -= amt;
    acc.bank += amt;
    acc.updatedAt = now;
    this._pushHistory(acc, "bank_deposit", -amt, `存入银行 $${amt.toLocaleString("en-US")}`, now);
    this._save();
    return { amount: amt, profile: this.serializeProfile(acc, now) };
  }

  bankWithdraw(token, amount, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    const amt = Math.trunc(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new ProfileError("INVALID_AMOUNT", "取出金额必须为正整数");
    }
    if (acc.bank < amt) {
      throw new ProfileError("INSUFFICIENT_BANK", `银行存款不足（当前 $${acc.bank.toLocaleString("en-US")}）`);
    }
    acc.bank -= amt;
    acc.cash += amt;
    acc.updatedAt = now;
    this._pushHistory(acc, "bank_withdraw", amt, `从银行取出 $${amt.toLocaleString("en-US")}`, now);
    this._save();
    return { amount: amt, profile: this.serializeProfile(acc, now) };
  }

  lockTableChips(username, lockKey, amount, roomCode = "", now = Date.now()) {
    const key = String(username || "").trim().toLowerCase();
    const acc = this.accounts.get(key);
    if (!acc) throw new ProfileError("ACCOUNT_NOT_FOUND", "找不到云账号", 404);
    const amt = Math.round(Number(amount) || 0);
    if (amt <= 0) throw new ProfileError("INVALID_AMOUNT", "上桌买入金额必须大于 0");
    if (acc.tableLocks[lockKey]) {
      return { locked: acc.tableLocks[lockKey].amount, profile: this.serializeProfile(acc, now) };
    }
    if (acc.cash < amt) {
      throw new ProfileError(
        "INSUFFICIENT_CASH",
        `玩家「${acc.nickname}」随身现金不足（需 $${amt}，当前 $${acc.cash}；请从银行取款或调整买入）`
      );
    }
    acc.cash -= amt;
    acc.tableLocks[lockKey] = { amount: amt, roomCode, lockedAt: now };
    acc.updatedAt = now;
    this._pushHistory(acc, "table_lock", -amt, `带入金币房 ${roomCode}`, now);
    this._save();
    return { locked: amt, profile: this.serializeProfile(acc, now) };
  }

  rebuyTableChips(username, lockKey, addAmount, roomCode = "", now = Date.now()) {
    const key = String(username || "").trim().toLowerCase();
    const acc = this.accounts.get(key);
    if (!acc) throw new ProfileError("ACCOUNT_NOT_FOUND", "找不到云账号", 404);
    const add = Math.round(Number(addAmount) || 0);
    if (add <= 0) throw new ProfileError("INVALID_AMOUNT", "补码金额必须大于 0");
    if (acc.cash < add) {
      throw new ProfileError("INSUFFICIENT_CASH", `随身现金不足以补码 $${add}（当前 $${acc.cash}）`);
    }
    acc.cash -= add;
    const prev = acc.tableLocks[lockKey] ? Number(acc.tableLocks[lockKey].amount) || 0 : 0;
    acc.tableLocks[lockKey] = {
      amount: prev + add,
      roomCode: roomCode || (acc.tableLocks[lockKey] && acc.tableLocks[lockKey].roomCode) || "",
      lockedAt: now,
    };
    acc.updatedAt = now;
    this._pushHistory(acc, "table_rebuy", -add, `牌桌补码 ${roomCode}`, now);
    this._save();
    return { totalLocked: acc.tableLocks[lockKey].amount, profile: this.serializeProfile(acc, now) };
  }

  releaseTableChips(username, lockKey, now = Date.now()) {
    const key = String(username || "").trim().toLowerCase();
    const acc = this.accounts.get(key);
    if (!acc) return null;
    const entry = acc.tableLocks[lockKey];
    if (!entry) return null;
    const refund = Math.max(0, Math.round(Number(entry.amount) || 0));
    delete acc.tableLocks[lockKey];
    if (refund > 0) {
      acc.cash += refund;
      this._pushHistory(acc, "table_unlock", refund, `离桌退回筹码 ${entry.roomCode || ""}`.trim(), now);
    }
    acc.updatedAt = now;
    this._save();
    return { refunded: refund, profile: this.serializeProfile(acc, now) };
  }

  // ==================== 每日抢劫（3 选 1）与救济 ====================
  claimDailyRob(token, targetId = "general_store", now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    const today = getBeijingDateKey(now);
    if (acc.lastRobDate === today) {
      throw new ProfileError("ROB_ALREADY_CLAIMED", `今日抢劫次数已用完，明天（${getNextBeijingDateKey(now)}）再来！`, 409);
    }
    const target = ROB_TARGETS[targetId] || ROB_TARGETS.general_store;
    const gear = getRobGearSpec(acc.upgrades.rob_gear);

    const roll = this.randomFn();
    let accChance = 0;
    let pickedTier = target.tiers[0];
    for (const tier of target.tiers) {
      accChance += tier.chance;
      if (roll <= accChance) {
        pickedTier = tier;
        break;
      }
    }

    const baseAmount = pickedTier.amount + gear.bonus;
    const isCrit = gear.critChance > 0 && this.randomFn() < gear.critChance;
    const amount = Math.round(baseAmount * (isCrit ? gear.critMult : 1));

    acc.lastRobDate = today;
    acc.cash += amount;
    acc.stats.robCount += 1;
    acc.updatedAt = now;
    this._pushHistory(
      acc,
      "rob",
      amount,
      `抢劫${target.name}（${pickedTier.label}${isCrit ? "·暴击×1.5" : ""}）`,
      now
    );
    const newlyUnlocked = this._evaluateAchievements(acc, now);
    this._save();
    return {
      targetId: target.id,
      targetName: target.name,
      tierLabel: pickedTier.label,
      amount,
      isCrit,
      profile: this.serializeProfile(acc, now),
      newlyUnlocked,
    };
  }

  claimDailyBailout(token, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    const totalWealth = getTotalWealth(acc);
    if (totalWealth >= BAILOUT_THRESHOLD) {
      throw new ProfileError(
        "NOT_ELIGIBLE",
        `总资产（现金+银行+在桌）低于 $${BAILOUT_THRESHOLD} 时才能申请破产救济（当前 $${totalWealth}）`
      );
    }
    const today = getBeijingDateKey(now);
    if (acc.lastBailoutDate === today) {
      throw new ProfileError("BAILOUT_ALREADY_CLAIMED", "今日破产救济已使用，明天再来吧！", 409);
    }
    const amount = getBailoutAmount(acc.upgrades.bailout_insurance);
    acc.lastBailoutDate = today;
    acc.cash += amount;
    acc.stats.needsComeback = true;
    acc.stats.comebackWins = 0;
    acc.updatedAt = now;
    this._pushHistory(acc, "bailout", amount, "破产救济金", now);
    const newlyUnlocked = this._evaluateAchievements(acc, now);
    this._save();
    return { amount, profile: this.serializeProfile(acc, now), newlyUnlocked };
  }

  // ==================== 成长升级与个人外观 ====================
  buyUpgrade(token, upgradeId, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    const meta = UPGRADES[upgradeId];
    if (!meta) throw new ProfileError("INVALID_UPGRADE", "未知的升级项目");
    const curLv = acc.upgrades[upgradeId] || 0;
    if (curLv >= meta.levels.length) throw new ProfileError("ALREADY_MAX_LEVEL", "该升级已达满级", 409);
    const next = meta.levels[curLv];
    if (acc.cash < next.cost) {
      throw new ProfileError("INSUFFICIENT_COINS", `随身现金不足，需要 $${next.cost.toLocaleString("en-US")}（如在银行请先取款）`);
    }
    acc.cash -= next.cost;
    acc.upgrades[upgradeId] = next.level;
    acc.stats.shopPurchases += 1;
    acc.updatedAt = now;
    this._pushHistory(acc, "upgrade", -next.cost, `升级「${meta.name}」Lv.${next.level}`, now);
    const newlyUnlocked = this._evaluateAchievements(acc, now);
    this._save();
    return { upgradeId, newLevel: next.level, profile: this.serializeProfile(acc, now), newlyUnlocked };
  }

  buyCosmetic(token, category, itemId, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    if (!COSMETIC_CATEGORIES.includes(category)) throw new ProfileError("INVALID_CATEGORY", "未知外观分类");
    const item = findCosmetic(category, itemId);
    if (!item) throw new ProfileError("INVALID_ITEM", "未知外观道具");
    if (item.unlockOnly) throw new ProfileError("UNLOCK_ONLY", "该称号仅能通过成就解锁");
    if (acc.cosmetics.owned[category].includes(itemId)) throw new ProfileError("ALREADY_OWNED", "已拥有该外观", 409);
    if (acc.cash < item.price) {
      throw new ProfileError("INSUFFICIENT_COINS", `随身现金不足，需要 $${item.price.toLocaleString("en-US")}`);
    }
    acc.cash -= item.price;
    acc.cosmetics.owned[category].push(itemId);
    acc.cosmetics.equipped[category] = itemId;
    acc.stats.shopPurchases += 1;
    acc.updatedAt = now;
    this._pushHistory(acc, "shop", -item.price, `购买外观「${item.name}」`, now);
    const newlyUnlocked = this._evaluateAchievements(acc, now);
    this._save();
    return { category, itemId, profile: this.serializeProfile(acc, now), newlyUnlocked };
  }

  equipCosmetic(token, category, itemId, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    if (!COSMETIC_CATEGORIES.includes(category)) throw new ProfileError("INVALID_CATEGORY", "未知外观分类");
    const item = findCosmetic(category, itemId);
    if (!item) throw new ProfileError("INVALID_ITEM", "未知外观道具");
    if (!acc.cosmetics.owned[category].includes(itemId)) throw new ProfileError("NOT_OWNED", "尚未拥有该外观", 403);
    acc.cosmetics.equipped[category] = itemId;
    acc.updatedAt = now;
    this._save();
    return { category, itemId, profile: this.serializeProfile(acc, now) };
  }

  // ==================== 个人酒馆系统 ====================
  renameTavern(token, name, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    acc.tavern.name = sanitizeTavernName(name, acc.tavern.name);
    acc.updatedAt = now;
    this._save();
    return { profile: this.serializeProfile(acc, now), publicTavern: this.getPublicTavern(acc.usernameKey) };
  }

  upgradeTavern(token, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    if (acc.tavern.level >= TAVERN_LEVELS.length) {
      throw new ProfileError("ALREADY_MAX_LEVEL", "酒馆已达传奇满级", 409);
    }
    const next = TAVERN_LEVELS[acc.tavern.level];
    if (acc.tavern.popularity < next.minPopularity) {
      throw new ProfileError("POPULARITY_REQUIRED", `升级至「${next.name}」需要人气达到 ${next.minPopularity}（当前 ${acc.tavern.popularity}）`);
    }
    if (acc.cash < next.cost) {
      throw new ProfileError("INSUFFICIENT_COINS", `随身现金不足，需要 $${next.cost.toLocaleString("en-US")}`);
    }
    acc.cash -= next.cost;
    acc.tavern.level = next.level;
    acc.stats.shopPurchases += 1;
    acc.updatedAt = now;
    this._pushHistory(acc, "tavern_upgrade", -next.cost, `升级酒馆至「${next.name}」`, now);
    const newlyUnlocked = this._evaluateAchievements(acc, now);
    this._save();
    return {
      newLevel: next.level,
      profile: this.serializeProfile(acc, now),
      publicTavern: this.getPublicTavern(acc.usernameKey),
      newlyUnlocked,
    };
  }

  claimTavernDividend(token, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    const today = getBeijingDateKey(now);
    const days = this._calcPendingDividendDays(acc, today);
    if (days <= 0) {
      throw new ProfileError("DIVIDEND_ALREADY_CLAIMED", "今日酒馆分红已领取，最多可累计 3 天！", 409);
    }
    const lvSpec = getTavernLevelSpec(acc.tavern.level);
    const amount = days * lvSpec.dailyDividend;
    acc.tavern.lastDividendDate = today;
    acc.cash += amount;
    acc.updatedAt = now;
    this._pushHistory(acc, "dividend", amount, `酒馆分红（累计 ${days} 天）`, now);
    const newlyUnlocked = this._evaluateAchievements(acc, now);
    this._save();
    return { days, amount, profile: this.serializeProfile(acc, now), newlyUnlocked };
  }

  buyTavernDecor(token, category, itemId, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    if (!TAVERN_DECOR_CATEGORIES.includes(category)) throw new ProfileError("INVALID_CATEGORY", "未知酒馆装修分类");
    const item = findTavernDecor(category, itemId);
    if (!item) throw new ProfileError("INVALID_ITEM", "未知酒馆装修物品");
    if (acc.tavern.decorOwned[category].includes(itemId)) throw new ProfileError("ALREADY_OWNED", "已拥有该装修", 409);
    if (acc.cash < item.price) {
      throw new ProfileError("INSUFFICIENT_COINS", `随身现金不足，需要 $${item.price.toLocaleString("en-US")}`);
    }
    acc.cash -= item.price;
    acc.tavern.decorOwned[category].push(itemId);
    acc.tavern.decorEquipped[category] = itemId;
    acc.stats.shopPurchases += 1;
    acc.updatedAt = now;
    this._pushHistory(acc, "tavern_decor", -item.price, `购入酒馆装修「${item.name}」`, now);
    const newlyUnlocked = this._evaluateAchievements(acc, now);
    this._save();
    return {
      category,
      itemId,
      profile: this.serializeProfile(acc, now),
      publicTavern: this.getPublicTavern(acc.usernameKey),
      newlyUnlocked,
    };
  }

  equipTavernDecor(token, category, itemId, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    if (!TAVERN_DECOR_CATEGORIES.includes(category)) throw new ProfileError("INVALID_CATEGORY", "未知酒馆装修分类");
    const item = findTavernDecor(category, itemId);
    if (!item) throw new ProfileError("INVALID_ITEM", "未知酒馆装修物品");
    if (!acc.tavern.decorOwned[category].includes(itemId)) throw new ProfileError("NOT_OWNED", "尚未拥有该装修", 403);
    acc.tavern.decorEquipped[category] = itemId;
    acc.updatedAt = now;
    this._save();
    return {
      category,
      itemId,
      profile: this.serializeProfile(acc, now),
      publicTavern: this.getPublicTavern(acc.usernameKey),
    };
  }

  setTavernShowcase(token, achievementIds, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    const lvSpec = getTavernLevelSpec(acc.tavern.level);
    const list = Array.isArray(achievementIds) ? achievementIds : [];
    const valid = Array.from(new Set(list.map(String)))
      .filter((id) => acc.achievements.includes(id))
      .slice(0, lvSpec.showcaseSlots);
    acc.tavern.showcase = valid;
    acc.updatedAt = now;
    this._save();
    return {
      showcase: valid,
      profile: this.serializeProfile(acc, now),
      publicTavern: this.getPublicTavern(acc.usernameKey),
    };
  }

  spendInteraction(token, interactionId, now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    const item = findInteraction(interactionId);
    if (!item) throw new ProfileError("INVALID_INTERACTION", "未知的互动道具");
    if (acc.cash < item.cost) {
      throw new ProfileError("INSUFFICIENT_COINS", `随身现金不足，${item.name}需要 $${item.cost}`);
    }
    acc.cash -= item.cost;
    acc.updatedAt = now;
    this._pushHistory(acc, "interaction", -item.cost, `互动道具「${item.name}」`, now);
    this._save();
    return { item, profile: this.serializeProfile(acc, now) };
  }

  // ==================== 管理员口令发金币（未配置禁用 + 限流 + 去重） ====================
  adminGrant(token, { adminCode, amount, targetUsername, idempotencyKey }, now = Date.now()) {
    const actor = this._requireAccountByToken(token, now);
    if (!this.adminGrantCode) {
      throw new ProfileError("ADMIN_GRANT_DISABLED", "服务器未配置管理员口令，该功能已禁用", 403);
    }

    const rateKey = actor.usernameKey;
    const recentFails = (this.adminFailAttempts.get(rateKey) || []).filter((ts) => now - ts < ADMIN_RATE_WINDOW_MS);
    if (recentFails.length >= ADMIN_MAX_FAILS) {
      throw new ProfileError("RATE_LIMITED", "管理员口令失败次数过多，请 10 分钟后再试", 429);
    }

    if (!safeEqualStrings(adminCode, this.adminGrantCode)) {
      recentFails.push(now);
      this.adminFailAttempts.set(rateKey, recentFails);
      throw new ProfileError("INVALID_ADMIN_CODE", "管理员口令错误", 403);
    }
    this.adminFailAttempts.delete(rateKey);

    const idemKey = idempotencyKey ? `${actor.usernameKey}:${String(idempotencyKey).slice(0, 64)}` : "";
    if (idemKey && this.adminIdempotency.has(idemKey)) {
      const prev = this.adminIdempotency.get(idemKey);
      const target = this.accounts.get(prev.targetKey);
      return {
        duplicate: true,
        amount: prev.amount,
        targetUsername: target ? target.username : prev.targetKey,
        isSelf: prev.targetKey === actor.usernameKey,
        profile: this.serializeProfile(actor, now),
        targetProfile: target ? this.serializeProfile(target, now) : this.serializeProfile(actor, now),
        newlyUnlocked: [],
      };
    }

    const amt = Math.trunc(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0 || amt > MAX_ADMIN_GRANT) {
      throw new ProfileError("INVALID_AMOUNT", `发放金额需在 1 ~ ${MAX_ADMIN_GRANT.toLocaleString("en-US")} 之间`);
    }
    const targetKey = targetUsername ? String(targetUsername).trim().toLowerCase() : actor.usernameKey;
    const target = this.accounts.get(targetKey);
    if (!target) {
      throw new ProfileError("TARGET_NOT_FOUND", `找不到目标账号「${targetUsername}」`, 404);
    }

    // 管理员赠款单列：不计入净盈利榜，不直接解锁财富或竞技成就
    target.cash += amt;
    target.stats.adminGrantedTotal += amt;
    target.updatedAt = now;
    this._pushHistory(
      target,
      "admin_grant",
      amt,
      target.usernameKey === actor.usernameKey ? "管理员口令赠款（单列）" : `管理员(${actor.username})赠款`,
      now
    );
    if (idemKey) {
      this.adminIdempotency.set(idemKey, { targetKey, amount: amt, ts: now });
    }
    this._save();

    return {
      duplicate: false,
      amount: amt,
      targetUsername: target.username,
      isSelf: target.usernameKey === actor.usernameKey,
      profile: this.serializeProfile(actor, now),
      targetProfile: this.serializeProfile(target, now),
      newlyUnlocked: [],
    };
  }

  // ==================== 原子幂等的多玩家联机手牌结算 ====================
  settleMultiplayerHand(
    {
      settlementId,
      roomCode = "",
      gameType = "holdem",
      walletMode = "casual",
      isPureHuman = false,
      tavernOwner = null,
      players = [],
    },
    now = Date.now()
  ) {
    if (!settlementId) throw new ProfileError("MISSING_SETTLEMENT_ID", "缺少唯一结算标识");
    if (this.settledHandIds.has(settlementId)) {
      return { duplicate: true, results: {}, tavernOwnerUpdate: null };
    }

    // 纯真人局扣除系统独立奖励后严格校验零和
    if (isPureHuman) {
      const sumDelta = players.reduce((s, p) => s + Math.round(Number(p.delta) || 0), 0);
      if (sumDelta !== 0) {
        throw new ProfileError("ZERO_SUM_VIOLATION", `纯真人局净额不守恒（合计 ${sumDelta}），已拒绝落盘并回滚`);
      }
    }

    const today = getBeijingDateKey(now);
    const gType = String(gameType || "holdem").toLowerCase();
    const isReal = walletMode === "real";

    // 在克隆快照上执行全员改动，确保「全部成功或全部回滚」
    const staged = new Map();
    const getStaged = (usernameKey) => {
      const k = String(usernameKey || "").trim().toLowerCase();
      if (!k || !this.accounts.has(k)) return null;
      if (!staged.has(k)) staged.set(k, cloneJson(this.accounts.get(k)));
      return staged.get(k);
    };

    const metaResults = {};

    for (const p of players) {
      if (!p || !p.accountUsername) continue;
      const key = String(p.accountUsername).trim().toLowerCase();
      const acc = getStaged(key);
      if (!acc) continue;
      this._resetTrackerIfNewDay(acc, today);

      const delta = Math.round(Number(p.delta) || 0);
      const won = Boolean(p.won);
      const tags = new Set(Array.isArray(p.specialTags) ? p.specialTags : []);
      let bountyCoins = 0;

      if (isReal) {
        // 同步牌桌锁定余额（实际盈亏仅变更 tableLocks，离桌时统一退回 cash，防双算）
        if (p.lockKey && acc.tableLocks[p.lockKey]) {
          acc.tableLocks[p.lockKey].amount = Math.max(0, Math.round(Number(p.afterChips) || 0));
        }

        const r = acc.stats.real;
        r.totalGames += 1;
        if (!r.byGame[gType]) r.byGame[gType] = { games: 0, wins: 0, netProfit: 0 };
        r.byGame[gType].games += 1;
        r.byGame[gType].netProfit += delta;
        r.netProfit += delta;

        if (isPureHuman) {
          r.pureHumanGames += 1;
          r.pureHumanNetProfit += delta;
        } else {
          r.aiGames += 1;
          r.aiNetProfit += delta;
        }

        if (won) {
          r.wins += 1;
          r.byGame[gType].wins += 1;
          r.currentStreak += 1;
          if (r.currentStreak > r.bestStreak) r.bestStreak = r.currentStreak;
          if (gType === "doudizhu") r.ddzWins += 1;
          if (acc.stats.needsComeback) acc.stats.comebackWins += 1;

          // 连胜赏金（设每日封顶，直接入随身现金并独立记录）
          const spec = getStreakBountySpec(acc.upgrades.streak_bounty);
          if (spec.level > 0 && r.currentStreak >= 2) {
            const rawBounty = getStreakBountyAmount(spec.level, r.currentStreak);
            const remainCap = Math.max(0, spec.dailyCap - acc.dailyTrackers.bountyEarned);
            bountyCoins = Math.min(rawBounty, remainCap);
            if (bountyCoins > 0) {
              acc.cash += bountyCoins;
              acc.dailyTrackers.bountyEarned += bountyCoins;
              this._pushHistory(acc, "bounty", bountyCoins, `连胜 ×${r.currentStreak} 系统赏金`, now);
            }
          }
        } else if (delta < 0) {
          r.losses += 1;
          r.currentStreak = 0;
        }

        if (tags.has("235_kill")) r.killLeopardCount += 1;
        if (tags.has("open_all_win")) r.openAllWins += 1;
        if (tags.has("niuniu_high")) r.niuniuHighWins += 1;
        if (tags.has("royal_flush")) r.royalFlushes += 1;
        if (tags.has("tractor_kou_di")) r.tractorKouDi += 1;
        if (gType === "holdem" && delta >= 500) r.holdemBigPots += 1;

        this._pushHistory(
          acc,
          "game_real",
          delta,
          `金币房 ${roomCode} · ${gType}（在桌净额）`,
          now
        );
      } else {
        // 娱乐房严格隔离：仅记娱乐战绩，不动钱、不发连胜赏金、不计入正式盈利榜
        const c = acc.stats.casual;
        c.totalGames += 1;
        if (!c.byGame[gType]) c.byGame[gType] = { games: 0, wins: 0 };
        c.byGame[gType].games += 1;
        if (won) {
          c.wins += 1;
          c.byGame[gType].wins += 1;
        }
      }

      acc.updatedAt = now;
      metaResults[key] = {
        usernameKey: key,
        delta: isReal ? delta : 0,
        bountyCoins,
        visitReward: 0,
        newlyUnlocked: [],
      };
    }

    // 个人酒馆有效到访与人气结算（AI、自访、同日重进不重复计）
    let tavernOwnerUpdate = null;
    const ownerKey = tavernOwner ? String(tavernOwner).trim().toLowerCase() : "";
    if (ownerKey && this.accounts.has(ownerKey)) {
      const ownerAcc = getStaged(ownerKey);
      this._resetTrackerIfNewDay(ownerAcc, today);
      let ownerPopDelta = TAVERN_HAND_POPULARITY;
      let ownerRewardCoins = 0;

      for (const p of players) {
        if (!p || !p.accountUsername) continue;
        const guestKey = String(p.accountUsername).trim().toLowerCase();
        if (!guestKey || guestKey === ownerKey) continue;
        const guestAcc = getStaged(guestKey);
        if (!guestAcc) continue;
        this._resetTrackerIfNewDay(guestAcc, today);

        const visitKey = guestKey;
        const lastVisitDate = ownerAcc.tavern.visitedMap[visitKey];
        if (lastVisitDate !== today) {
          ownerAcc.tavern.visitedMap[visitKey] = today;
          ownerAcc.tavern.totalVisits += 1;
          if (!ownerAcc.tavern.uniqueVisitors.includes(visitKey)) {
            ownerAcc.tavern.uniqueVisitors.push(visitKey);
          }
          ownerPopDelta += TAVERN_VISIT_POPULARITY;

          if (ownerAcc.dailyTrackers.hostVisitCount < TAVERN_VISIT_DAILY_HOST_CAP) {
            ownerAcc.dailyTrackers.hostVisitCount += 1;
            ownerRewardCoins += TAVERN_VISIT_HOST_REWARD;
          }

          if (guestAcc.dailyTrackers.guestVisitCount < TAVERN_VISIT_DAILY_GUEST_CAP) {
            guestAcc.dailyTrackers.guestVisitCount += 1;
            guestAcc.cash += TAVERN_VISIT_GUEST_REWARD;
            this._pushHistory(
              guestAcc,
              "tavern_visit",
              TAVERN_VISIT_GUEST_REWARD,
              `做客「${ownerAcc.tavern.name}」系统迎客礼`,
              now
            );
            if (metaResults[guestKey]) {
              metaResults[guestKey].visitReward = TAVERN_VISIT_GUEST_REWARD;
            }
          }
        }
      }

      ownerAcc.tavern.popularity += ownerPopDelta;
      if (ownerRewardCoins > 0) {
        ownerAcc.cash += ownerRewardCoins;
        this._pushHistory(
          ownerAcc,
          "tavern_host",
          ownerRewardCoins,
          `酒馆人气接待奖励 (+${ownerPopDelta} 人气)`,
          now
        );
      }
      ownerAcc.updatedAt = now;
      tavernOwnerUpdate = {
        ownerKey,
        popularityDelta: ownerPopDelta,
        rewardCoins: ownerRewardCoins,
      };
    }

    // 统一判定成就（仅金币房和系统酒馆触发正式奖励）
    for (const [key, acc] of staged.entries()) {
      const unlocked = isReal || (tavernOwnerUpdate && tavernOwnerUpdate.ownerKey === key)
        ? this._evaluateAchievements(acc, now, { allowWealth: true })
        : [];
      if (metaResults[key]) metaResults[key].newlyUnlocked = unlocked;
      else if (tavernOwnerUpdate && tavernOwnerUpdate.ownerKey === key) {
        tavernOwnerUpdate.newlyUnlocked = unlocked;
      }
    }

    // 原子提交并持久化
    for (const [key, acc] of staged.entries()) {
      this.accounts.set(key, acc);
    }
    this.settledHandIds.add(settlementId);
    this._save();

    const finalResults = {};
    for (const [key, info] of Object.entries(metaResults)) {
      finalResults[key] = {
        ...info,
        profile: this.serializeProfile(this.accounts.get(key), now),
      };
    }
    if (tavernOwnerUpdate) {
      tavernOwnerUpdate.publicTavern = this.getPublicTavern(ownerKey);
      tavernOwnerUpdate.profile = this.serializeProfile(this.accounts.get(ownerKey), now);
    }

    return { duplicate: false, results: finalResults, tavernOwnerUpdate };
  }

  // ==================== 单机离线进度批量同步（去重 + 日上限，不信任客户端大额自报） ====================
  syncOfflineEvents(token, events = [], now = Date.now()) {
    const acc = this._requireAccountByToken(token, now);
    const today = getBeijingDateKey(now);
    this._resetTrackerIfNewDay(acc, today);

    const list = Array.isArray(events) ? events.slice(0, 50) : [];
    const ackedIds = [];
    let rewardTotal = 0;

    for (const ev of list) {
      if (!ev || !ev.eventId) continue;
      const eid = String(ev.eventId).slice(0, 80);
      if (acc.processedEventIds.includes(eid)) {
        ackedIds.push(eid);
        continue;
      }
      acc.processedEventIds.push(eid);
      if (acc.processedEventIds.length > MAX_PROCESSED_EVENT_IDS) {
        acc.processedEventIds.shift();
      }
      ackedIds.push(eid);

      const gType = String(ev.gameType || "holdem").toLowerCase();
      const won = Boolean(ev.won);
      const off = acc.stats.offline;
      off.totalGames += 1;
      if (!off.byGame[gType]) off.byGame[gType] = { games: 0, wins: 0 };
      off.byGame[gType].games += 1;
      if (won) {
        off.wins += 1;
        off.byGame[gType].wins += 1;
        const remain = Math.max(0, OFFLINE_DAILY_REWARD_CAP - acc.dailyTrackers.offlineEarned);
        const add = Math.min(OFFLINE_WIN_REWARD, remain);
        if (add > 0) {
          acc.cash += add;
          acc.dailyTrackers.offlineEarned += add;
          rewardTotal += add;
          this._pushHistory(acc, "offline_reward", add, `单机练习补助 · ${gType}`, now);
        }
      }
      const tags = Array.isArray(ev.tags) ? ev.tags : [];
      if (gType === "blackjack" && won && tags.includes("blackjack_natural")) {
        off.blackjackNaturals += 1;
      }
    }

    acc.updatedAt = now;
    const newlyUnlocked = this._evaluateAchievements(acc, now, { allowWealth: true });
    this._save();
    return {
      ackedIds,
      rewardTotal,
      profile: this.serializeProfile(acc, now),
      newlyUnlocked,
    };
  }

  // ==================== 排行榜（分离纯真人竞技榜 / 含 AI 金币榜 / 财富榜 / 酒馆人气榜） ====================
  getLeaderboard(sort = "realProfit", limit = 20) {
    const cap = Math.max(1, Math.min(50, Math.trunc(Number(limit) || 20)));
    const mode = ["realProfit", "aiProfit", "coins", "tavern", "wins"].includes(sort)
      ? sort
      : "realProfit";

    const items = Array.from(this.accounts.values()).filter(acc => !acc.excludeFromLeaderboard).map((acc) => {
      const lvSpec = getTavernLevelSpec(acc.tavern.level);
      return {
        username: acc.username,
        nickname: acc.nickname,
        avatar: acc.avatar,
        avatarFrame: acc.cosmetics.equipped.avatarFrame || "none",
        titleText: getTitleText(acc.cosmetics.equipped.title),
        coins: getTotalWealth(acc),
        netEarnedWealth: getNetEarnedWealth(acc),
        wins: acc.stats.real.wins,
        totalGames: acc.stats.real.totalGames,
        bestStreak: acc.stats.real.bestStreak,
        realProfit: acc.stats.real.pureHumanNetProfit,
        pureHumanGames: acc.stats.real.pureHumanGames,
        aiProfit: acc.stats.real.aiNetProfit,
        aiGames: acc.stats.real.aiGames,
        tavernName: acc.tavern.name,
        tavernLevel: acc.tavern.level,
        tavernLevelName: lvSpec.name,
        tavernPopularity: acc.tavern.popularity,
        achievementCount: acc.achievements.length,
      };
    });

    items.sort((a, b) => {
      if (mode === "tavern") return b.tavernPopularity - a.tavernPopularity || b.tavernLevel - a.tavernLevel;
      if (mode === "realProfit") return b.realProfit - a.realProfit || b.pureHumanGames - a.pureHumanGames;
      if (mode === "aiProfit") return b.aiProfit - a.aiProfit || b.aiGames - a.aiGames;
      if (mode === "wins") return b.wins - a.wins || b.netEarnedWealth - a.netEarnedWealth;
      return b.netEarnedWealth - a.netEarnedWealth || b.coins - a.coins;
    });

    return items.slice(0, cap).map((entry, idx) => ({ rank: idx + 1, ...entry }));
  }
}

module.exports = {
  SCHEMA_VERSION,
  ProfileStore,
  ProfileError,
  ProfileStoreCorruptError,
};
