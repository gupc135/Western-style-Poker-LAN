/* =========================================================
   荒野小镖客 — 云存档、三段式钱包、个人酒馆与断网同步队列客户端 (ESM v2.4)
   安全与同步契约：
   1. 云档案令牌仅发送给可信云服 origin（连 127.0.0.1 或其他局域网房主绝不外传）
   2. 按账号隔离离线待同步事件队列（eventId 去重，断网恢复自动重试）
   3. 游客资产独立本地存储，不自动导入云端
   ========================================================= */

const STORAGE_AUTH_KEY = "wsp_cloud_auth_v2";
const STORAGE_SERVER_KEY = "wsp_cloud_server_url_v1";
const STORAGE_ACCESS_CODE_KEY = "wsp_access_code_v1";
const STORAGE_LOCAL_GUEST_KEY = "wsp_guest_economy_v1";
const STORAGE_PREFS_KEY = "wsp_display_prefs_v1";
const STORAGE_QUEUE_PREFIX = "wsp_offline_queue_v2:";
const DEFAULT_CLOUD_URL = "https://47.95.31.200";

function getBeijingDateKey(nowMs = Date.now()) {
  const bjMs = Number(nowMs) + 8 * 60 * 60 * 1000;
  const d = new Date(bjMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function normalizeOrigin(raw, upgradeLegacy = true) {
  let s = String(raw || "").trim().replace(/\/+$/, "");
  if (!s) return "";
  if (!/^(https?|wss?):\/\//i.test(s)) s = `http://${s}`;
  s = s.replace(/^ws:\/\//i, "http://").replace(/^wss:\/\//i, "https://");
  try {
    const u = new URL(s);
    if (upgradeLegacy && u.hostname === "47.95.31.200" && (!u.port || u.port === "3000")) return DEFAULT_CLOUD_URL;
    return `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
}

function loadJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    if (value === null || value === undefined) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function makeEventId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ev_${crypto.randomUUID()}`;
  }
  return `ev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function cachedSession(origin) {
  const cached = loadJson(STORAGE_AUTH_KEY, null);
  // Earlier WebView sessions were not tied to a host. Require a fresh login on a custom host.
  const sameOrigin = cached?.origin === origin ||
    (!cached?.origin && (origin === DEFAULT_CLOUD_URL || origin === window.location.origin));
  return sameOrigin && cached ? cached : {};
}

export function cachedSlotClient(base) {
  const origin = normalizeOrigin(base);
  if (!origin) throw new Error("缺少云服地址");
  const { token, profile } = cachedSession(origin);
  if (token && profile && !profile.username) throw new Error("无法确认档案归属");
  const loggedIn = Boolean(token && profile);
  const username = profile?.username;
  return { isLoggedIn: () => loggedIn, getApiBase: () => origin, getProfile: () => ({ username }) };
}

class ProfileClientImpl {
  constructor() {
    this.listeners = new Set();
    this.trustedCloudOrigin = this._resolveInitialCloudOrigin();
    const cached = cachedSession(this.trustedCloudOrigin);
    this.profile = cached.profile || null;
    this.token = cached.token || "";
    this.syncFlight = null;
    this.catalog = null;
    this.requiresAccessCode = false;
    this.accessCode = "";
    this.syncStatus = "synced"; // synced | pending | failed
    this.lastSyncError = "";
    this.activeTavernFelt = "";
    this.prefs = loadJson(STORAGE_PREFS_KEY, {
      overrideTavernFelt: false,
      disableInteractionFx: false,
      muteInteractionSfx: false,
    });
    try {
      this.accessCode = window.localStorage.getItem(this._accessKey()) || "";
    } catch {}
    this.guestState = loadJson(STORAGE_LOCAL_GUEST_KEY, { coins: 1000, lastRobDate: "" });
    if (!globalThis.document?.getElementById?.("native-shelf")) {
      this._setupOnlineRetry();
      this.applyCosmeticsToDom();
    }
  }

  _resolveInitialCloudOrigin() {
    if (typeof window === "undefined") return DEFAULT_CLOUD_URL;
    if (window.AndroidLanBridge && typeof window.AndroidLanBridge.getCloudServerUrl === "function") {
      const fromBridge = normalizeOrigin(window.AndroidLanBridge.getCloudServerUrl());
      if (fromBridge) return fromBridge;
    }
    try {
      const saved = window.localStorage.getItem(STORAGE_SERVER_KEY);
      const norm = normalizeOrigin(saved);
      if (norm) return norm;
    } catch {}
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
      const host = window.location.hostname;
      if (host && host !== "127.0.0.1" && host !== "localhost") {
        return window.location.origin;
      }
      return window.location.origin;
    }
    return DEFAULT_CLOUD_URL;
  }

  _setupOnlineRetry() {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
    window.addEventListener("online", () => {
      if (this.isLoggedIn() && this.getPendingQueue().length > 0) {
        this.flushOfflineQueue();
      }
    });
  }

  getApiBase() {
    return this.trustedCloudOrigin || DEFAULT_CLOUD_URL;
  }

  setCloudServerUrl(url) {
    const norm = normalizeOrigin(url);
    if (!norm) return "";
    if (norm === this.trustedCloudOrigin) return norm;
    this.trustedCloudOrigin = norm;
    this.profile = null;
    this.token = "";
    this.catalog = null;
    this.activeTavernFelt = "";
    this.accessCode = "";
    this.lastSyncError = "";
    this.requiresAccessCode = false;
    this._persistAuth();
    try { this.accessCode = window.localStorage.getItem(this._accessKey()) || ""; } catch {}
    try {
      window.localStorage.setItem(STORAGE_SERVER_KEY, norm);
    } catch {}
    this._emit();
    return norm;
  }

  isTrustedCloudTarget(targetUrl) {
    const targetOrigin = normalizeOrigin(targetUrl, false);
    if (!targetOrigin) return false;
    return targetOrigin === normalizeOrigin(this.getApiBase());
  }

  /**
   * 安全令牌获取器：仅当目标地址属于可信云服 origin 时才返回云端 authToken
   * 连接 127.0.0.1 手机房主或其他局域网 IP 房主时返回空字符串，防令牌泄露
   */
  getTokenForTarget(targetUrl) {
    if (!this.isLoggedIn()) return "";
    return this.isTrustedCloudTarget(targetUrl) ? this.token : "";
  }

  _accessKey() {
    return STORAGE_ACCESS_CODE_KEY + ":" + this.getApiBase();
  }

  getAccessCode() {
    return this.accessCode || "";
  }

  setAccessCode(code) {
    this.accessCode = String(code || "").trim();
    try {
      if (this.accessCode) window.localStorage.setItem(this._accessKey(), this.accessCode);
      else window.localStorage.removeItem(this._accessKey());
    } catch {}
    this._emit();
  }

  getPrefs() {
    return { ...this.prefs };
  }

  updatePrefs(patch = {}) {
    this.prefs = { ...this.prefs, ...patch };
    saveJson(STORAGE_PREFS_KEY, this.prefs);
    this._emit();
  }

  setActiveTavernFelt(feltId) {
    this.activeTavernFelt = feltId || "";
    this.applyCosmeticsToDom();
  }

  isLoggedIn() {
    return Boolean(this.token && this.profile);
  }

  getToken() {
    return this.token || "";
  }

  getProfile() {
    return this.profile;
  }

  getCatalog() {
    return this.catalog;
  }

  getCash() {
    if (this.isLoggedIn()) return Math.max(0, Math.round(Number(this.profile.cash ?? this.profile.coins) || 0));
    return Math.max(0, Math.round(Number(this.guestState.coins) || 0));
  }

  getBank() {
    if (this.isLoggedIn()) return Math.max(0, Math.round(Number(this.profile.bank) || 0));
    return 0;
  }

  getLockedChips() {
    if (this.isLoggedIn()) return Math.max(0, Math.round(Number(this.profile.lockedChips) || 0));
    return 0;
  }

  getCoins() {
    return this.getCash();
  }

  canGuestRobToday() {
    return this.guestState.lastRobDate !== getBeijingDateKey();
  }

  getEquippedCosmetics() {
    if (this.profile && this.profile.cosmetics && this.profile.cosmetics.equipped) {
      return {
        ...this.profile.cosmetics.equipped,
        titleText: this.profile.cosmetics.equippedTitleText || "",
      };
    }
    return {
      tableTheme: "classic_green",
      cardBack: "classic_red",
      avatarFrame: "none",
      title: "none",
      titleText: "",
    };
  }

  applyCosmeticsToDom() {
    if (typeof document === "undefined" || !document.documentElement) return;
    const eq = this.getEquippedCosmetics();
    // 公共酒馆桌布优先展示（除非用户开启了个人覆盖）
    const felt = !this.prefs.overrideTavernFelt && this.activeTavernFelt
      ? this.activeTavernFelt
      : eq.tableTheme || "classic_green";
    document.documentElement.dataset.tableTheme = felt;
    document.documentElement.dataset.cardBack = eq.cardBack || "classic_red";
  }

  _queueKey() {
    const user = this.profile && this.profile.username ? this.profile.username.toLowerCase() : "guest";
    const key = `${STORAGE_QUEUE_PREFIX}${this.getApiBase()}:${user}`;
    // Adopt a legacy queue only on its original default server or same-origin website.
    if (this.getApiBase() === DEFAULT_CLOUD_URL || this.getApiBase() === window.location.origin) {
      const legacy = STORAGE_QUEUE_PREFIX + user;
      const events = loadJson(legacy, null);
      if (Array.isArray(events) && events.length && loadJson(key, null) === null) {
        saveJson(key, events);
        if (loadJson(key, null)?.length === events.length) saveJson(legacy, null);
      }
    }
    return key;
  }

  getPendingQueue() {
    if (!this.isLoggedIn()) return [];
    const arr = loadJson(this._queueKey(), []);
    return Array.isArray(arr) ? arr : [];
  }

  _savePendingQueue(list) {
    if (!this.isLoggedIn()) return;
    saveJson(this._queueKey(), list);
    this.syncStatus = list.length > 0 ? "pending" : "synced";
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit() {
    this.applyCosmeticsToDom();
    const pendingCount = this.getPendingQueue().length;
    const snap = {
      loggedIn: this.isLoggedIn(),
      profile: this.profile,
      coins: this.getCash(),
      cash: this.getCash(),
      bank: this.getBank(),
      lockedChips: this.getLockedChips(),
      catalog: this.catalog,
      requiresAccessCode: this.requiresAccessCode,
      syncStatus: pendingCount > 0 ? (this.lastSyncError ? "failed" : "pending") : "synced",
      pendingCount,
      lastSyncError: this.lastSyncError,
    };
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch (err) {
        console.error("[ProfileClient] listener error:", err);
      }
    }
  }

  _persistAuth() {
    if (this.token && this.profile) {
      saveJson(STORAGE_AUTH_KEY, { origin: this.getApiBase(), token: this.token, profile: this.profile });
    } else {
      saveJson(STORAGE_AUTH_KEY, null);
    }
  }

  async _request(path, { method = "GET", body = null, useAuth = true, signal, keepalive = false } = {}) {
    const base = this.getApiBase();
    const session = this.token;
    const headers = {};
    if (this.accessCode) headers["X-Access-Code"] = this.accessCode;
    if (useAuth && this.token) headers["Authorization"] = `Bearer ${this.token}`;
    if (body !== null) headers["Content-Type"] = "application/json";

    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      signal,
      keepalive,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try {
      json = await res.json();
    } catch {}
    if (base !== this.getApiBase() || session !== this.token) {
      throw new Error("账号或服务器已切换，请重试");
    }
    if (!res.ok || (json && json.ok === false)) {
      const err = new Error((json && json.message) || `请求失败（HTTP ${res.status}）`);
      err.code = (json && json.code) || `HTTP_${res.status}`;
      err.status = res.status;
      throw err;
    }
    // A late HTTP read must not overwrite a newer WS balance in the same session.
    if (useAuth && json?.profile && this.profile) {
      if (json.profile.username !== this.profile.username) throw new Error("档案账号不匹配");
      if (json.profile.updatedAt < this.profile.updatedAt) json.profile = this.profile;
    }
    return json;
  }

  async gameSave(mode, change = null, leaving = false) {
    if (!this.isLoggedIn()) throw new Error("登录后可同步牌局");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), change ? 9000 : 2800);
    try {
      return await this._request("/api/profile/games/" + mode, {
        method: change ? "POST" : "GET", body: change, signal: controller.signal,
        keepalive: leaving && Boolean(change) && new Blob([JSON.stringify(change)]).size < 62000,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async bootstrap() {
    try {
      const health = await this._request("/api/health", { useAuth: false });
      if (health && health.ok) {
        this.requiresAccessCode = Boolean(health.requiresAccessCode);
      }
    } catch {}
    try {
      const catRes = await this._request("/api/economy/catalog", { useAuth: false });
      if (catRes && catRes.catalog) {
        this.catalog = catRes.catalog;
      }
    } catch {}
    if (this.token) {
      try {
        const res = await this._request("/api/profile");
        if (res && res.profile) {
          this.profile = res.profile;
          this._persistAuth();
        }
        await this.flushOfflineQueue();
      } catch (err) {
        if (err.code === "AUTH_EXPIRED" || err.code === "AUTH_REQUIRED") {
          this.token = "";
          this.profile = null;
          this._persistAuth();
        }
      }
    }
    this._emit();
  }

  async register({ username, password, nickname, avatar }) {
    const res = await this._request("/api/auth/register", {
      method: "POST",
      body: { username, password, nickname, avatar },
      useAuth: false,
    });
    this.token = res.token;
    this.profile = res.profile;
    this.lastSyncError = "";
    this._persistAuth();
    this._emit();
    return res;
  }

  async login({ username, password }) {
    const res = await this._request("/api/auth/login", {
      method: "POST",
      body: { username, password },
      useAuth: false,
    });
    this.token = res.token;
    this.profile = res.profile;
    this.lastSyncError = "";
    this._persistAuth();
    this._emit();
    await this.flushOfflineQueue();
    return res;
  }

  async logout() {
    const token = this.token;
    if (token) {
      try {
        await this._request("/api/auth/logout", { method: "POST" });
      } catch {}
    }
    if (token !== this.token) return;
    this.token = "";
    this.profile = null;
    this.lastSyncError = "";
    this.activeTavernFelt = "";
    this._persistAuth();
    this._emit();
  }

  async refreshProfile() {
    if (!this.token) return null;
    const res = await this._request("/api/profile");
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    return this.profile;
  }

  async updateProfile({ nickname, avatar }) {
    const res = await this._request("/api/profile", {
      method: "PATCH",
      body: { nickname, avatar },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    return res;
  }

  // ==================== 银行存取 ====================
  async bankDeposit(amount) {
    const res = await this._request("/api/profile/bank/deposit", {
      method: "POST",
      body: { amount: Number(amount) },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    return res;
  }

  async bankWithdraw(amount) {
    const res = await this._request("/api/profile/bank/withdraw", {
      method: "POST",
      body: { amount: Number(amount) },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    return res;
  }

  // ==================== 每日抢劫（3 选 1）与救济 ====================
  async claimDailyRob(targetId = "general_store") {
    if (this.isLoggedIn()) {
      const res = await this._request("/api/profile/rob", {
        method: "POST",
        body: { targetId },
      });
      this.profile = res.profile;
      this._persistAuth();
      this._emit();
      this._notifyAchievements(res.newlyUnlocked);
      return { ...res, isGuest: false };
    }
    const today = getBeijingDateKey();
    if (this.guestState.lastRobDate === today) {
      const err = new Error("今日抢劫次数已用完（每天限 1 次，登录云账号可解锁三选一与酒馆养成）");
      err.code = "ROB_ALREADY_CLAIMED";
      throw err;
    }
    this.guestState.lastRobDate = today;
    this.guestState.coins = (Number(this.guestState.coins) || 0) + 1000;
    saveJson(STORAGE_LOCAL_GUEST_KEY, this.guestState);
    this._emit();
    return {
      targetId: "general_store",
      targetName: "稳健杂货铺",
      tierLabel: "稳定得手",
      amount: 1000,
      isCrit: false,
      isGuest: true,
      newlyUnlocked: [],
    };
  }

  async claimDailyDividend() {
    const res = await this._request("/api/profile/tavern/dividend", { method: "POST" });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    this._notifyAchievements(res.newlyUnlocked);
    return res;
  }

  async claimDailyBailout() {
    const res = await this._request("/api/profile/bailout", { method: "POST" });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    this._notifyAchievements(res.newlyUnlocked);
    return res;
  }

  // ==================== 个人酒馆 API ====================
  async renameTavern(name) {
    const res = await this._request("/api/profile/tavern/rename", {
      method: "POST",
      body: { name },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    return res;
  }

  async upgradeTavern() {
    const res = await this._request("/api/profile/tavern/upgrade", { method: "POST" });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    this._notifyAchievements(res.newlyUnlocked);
    return res;
  }

  async buyTavernDecor(category, itemId) {
    const res = await this._request("/api/profile/tavern/decor/buy", {
      method: "POST",
      body: { category, itemId },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    this._notifyAchievements(res.newlyUnlocked);
    return res;
  }

  async equipTavernDecor(category, itemId) {
    const res = await this._request("/api/profile/tavern/decor/equip", {
      method: "POST",
      body: { category, itemId },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    return res;
  }

  async setTavernShowcase(achievementIds) {
    const res = await this._request("/api/profile/tavern/showcase", {
      method: "POST",
      body: { achievementIds },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    return res;
  }

  async getPublicTavern(username) {
    const res = await this._request(`/api/tavern/${encodeURIComponent(username)}`, { useAuth: false });
    return res.tavern;
  }

  // ==================== 成长升级 / 外观 / 管理 ====================
  async buyUpgrade(upgradeId) {
    const res = await this._request("/api/profile/upgrades/buy", {
      method: "POST",
      body: { upgradeId },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    this._notifyAchievements(res.newlyUnlocked);
    return res;
  }

  async buyCosmetic(category, itemId) {
    const res = await this._request("/api/profile/cosmetics/buy", {
      method: "POST",
      body: { category, itemId },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    this._notifyAchievements(res.newlyUnlocked);
    return res;
  }

  async equipCosmetic(category, itemId) {
    const res = await this._request("/api/profile/cosmetics/equip", {
      method: "POST",
      body: { category, itemId },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    return res;
  }

  async adminGrant({ adminCode, amount, targetUsername, idempotencyKey }) {
    const res = await this._request("/api/profile/admin-grant", {
      method: "POST",
      body: {
        adminCode,
        amount: Number(amount),
        targetUsername: targetUsername || undefined,
        idempotencyKey: idempotencyKey || makeEventId(),
      },
    });
    this.profile = res.profile;
    this._persistAuth();
    this._emit();
    return res;
  }

  async getLeaderboard(sort = "realProfit") {
    const res = await this._request(`/api/leaderboard?sort=${encodeURIComponent(sort)}&limit=20`, {
      useAuth: false,
    });
    return res.items || [];
  }

  applyServerProfilePush(profile, meta = {}) {
    if (!this.isLoggedIn() || profile?.username !== this.profile.username ||
        profile.updatedAt < this.profile.updatedAt) return;
    this.profile = profile;
    this._persistAuth();
    this._emit();
    if (meta.bountyCoins > 0 && window.CasinoShell) {
      window.CasinoShell.toast(`🔥 连胜赏金 +$${meta.bountyCoins}`, 2800);
    }
    if (meta.visitReward > 0 && window.CasinoShell) {
      window.CasinoShell.toast(`🍺 做客酒馆系统迎客礼 +$${meta.visitReward}`, 3200);
    }
  }

  notifyUnlockedAchievements(achievements) {
    this._notifyAchievements(achievements);
  }

  _notifyAchievements(list) {
    if (!Array.isArray(list) || list.length === 0) return;
    if (typeof this.onAchievementUnlocked === "function") {
      this.onAchievementUnlocked(list);
    } else if (window.CasinoShell) {
      const first = list[0];
      window.CasinoShell.toast(`🏆 解锁成就「${first.name}」+$${first.rewardCoins}`, 3600);
    }
  }

  // ==================== 断网可恢复的离线战绩队列 ====================
  async reportOfflineHandResult({ gameType, delta = 0, won = false, tags = [] } = {}) {
    const cleanDelta = Math.round(Number(delta) || 0);
    if (!this.isLoggedIn()) {
      this.guestState.coins = Math.max(0, (Number(this.guestState.coins) || 0) + cleanDelta);
      saveJson(STORAGE_LOCAL_GUEST_KEY, this.guestState);
      this._emit();
      return null;
    }

    const queue = this.getPendingQueue();
    queue.push({
      eventId: makeEventId(),
      gameType,
      won: Boolean(won),
      tags: Array.isArray(tags) ? tags : [],
      ts: Date.now(),
    });
    this._savePendingQueue(queue);
    this._emit();
    return this.flushOfflineQueue();
  }

  flushOfflineQueue() {
    if (!this.isLoggedIn()) return Promise.resolve(null);
    const token = this.token;
    if (this.syncFlight?.token === token) return this.syncFlight.promise;
    const flight = { token };
    this.syncFlight = flight;
    flight.promise = this._drainQueue(token).finally(() => {
      if (this.syncFlight === flight) this.syncFlight = null;
    });
    return flight.promise;
  }

  async _drainQueue(token) {
    let result = null;
    try {
      while (token === this.token && this.isLoggedIn()) {
        const batch = this.getPendingQueue().slice(0, 50);
        if (!batch.length) break;
        const res = await this._request("/api/profile/sync-offline", {
          method: "POST", body: { events: batch },
        });
        if (token !== this.token || !this.isLoggedIn()) return null;
        const acked = new Set(res.ackedIds || []);
        if (!batch.some(e => acked.has(e.eventId))) throw new Error("服务器未确认战绩，请稍后重试");
        // Read again after the request so we keep any hands played in the meantime.
        this._savePendingQueue(this.getPendingQueue().filter(e => !acked.has(e.eventId)));
        if (this.getPendingQueue().some(e => acked.has(e.eventId))) throw new Error("战绩缓存写入失败");
        if (res.profile?.username === this.profile.username && !(res.profile.updatedAt < this.profile.updatedAt)) {
          this.profile = res.profile;
          this._persistAuth();
        }
        if (res.rewardTotal > 0) window.CasinoShell?.toast(`单机练习补助 +$${res.rewardTotal}`, 2400);
        this._notifyAchievements(res.newlyUnlocked);
        result = res;
      }
      this.syncStatus = "synced";
      this.lastSyncError = "";
      this._emit();
      return result;
    } catch (err) {
      if (token !== this.token) return null;
      this.syncStatus = "failed";
      this.lastSyncError = err.message || "网络异常，等待恢复后重试";
      this._emit();
      return null;
    }
  }
}

export const ProfileClient = new ProfileClientImpl();
if (typeof window !== "undefined") {
  window.ProfileClient = ProfileClient;
}
