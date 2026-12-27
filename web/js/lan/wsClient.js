/* =========================================================
   Western-style Poker LAN — WebSocket Client v2.0 (ESM)
   特性：
   - 断线自动指数退避重连（1s / 2s / 4s / 8s）
   - 应用层 ping / pong 心跳与超时假死检测 + 服务端时钟偏差校准
   - localStorage 持久化会话凭证（4 小时 TTL），刷新/关页可一键重连
   ========================================================= */

const STORAGE_KEY = "wsp_lan_session_v2";
const LEGACY_STORAGE_KEY = "wsp_lan_session_v1";
export const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 小时

const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];
const MAX_AUTO_RETRIES = 12;
// With immediate failures, 1 + 2 + 4 + 22 × 8 s still covers a three-minute hold.
const PARTY_AUTO_RETRIES = 25;
const HEARTBEAT_INTERVAL_MS = 15000;
const PONG_TIMEOUT_MS = 8000;
const CONNECT_TIMEOUT_MS = 6000;

export function normalizeWsUrl(rawInput) {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) {
    const bridgeUrl = globalThis.window?.AndroidLanBridge?.getDefaultServerUrl?.();
    if (bridgeUrl?.trim()) return normalizeWsUrl(bridgeUrl);
    if (
      typeof window !== "undefined" &&
      (window.location.protocol === "http:" || window.location.protocol === "https:")
    ) {
      const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
      return `${wsProto}//${window.location.host}/ws`;
    }
    // file:// 或 Android 本地 asset 默认连本机内置房主服务（模式 2）
    return "ws://127.0.0.1:3000/ws";
  }

  let urlStr = trimmed;
  if (!/^(ws|wss|http|https):\/\//i.test(urlStr)) {
    urlStr = `ws://${urlStr}`;
  }
  urlStr = urlStr.replace(/^http:\/\//i, "ws://").replace(/^https:\/\//i, "wss://");

  try {
    const parsed = new URL(urlStr);
    if (parsed.hostname === "47.95.31.200" && ["", "80", "443", "3000"].includes(parsed.port)) {
      parsed.protocol = "wss:";
      parsed.port = "";
    }
    if (!parsed.pathname || parsed.pathname === "/") {
      parsed.pathname = "/ws";
    }
    return parsed.toString();
  } catch {
    return urlStr;
  }
}

export function wsUrlToHttpBase(wsUrl) {
  const normalized = normalizeWsUrl(wsUrl);
  try {
    const parsed = new URL(normalized);
    const proto = parsed.protocol === "wss:" ? "https:" : "http:";
    return `${proto}//${parsed.host}`;
  } catch {
    return "";
  }
}

export function loadSession() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    const now = Date.now();
    if (parsed.expiresAt && now > Number(parsed.expiresAt)) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(data, ttlMs = SESSION_TTL_MS) {
  if (typeof window === "undefined") return;
  try {
    // 顺手清理旧版 sessionStorage 残留
    window.sessionStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // 忽略隐私模式异常
  }

  try {
    if (!data) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      const now = Date.now();
      const record = {
        ...data,
        savedAt: now,
        expiresAt: now + ttlMs,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    }
  } catch {
    // 忽略隐私模式或配额异常
  }
}

export class LanWsClient {
  constructor(options = {}) {
    this.ws = null;
    this.url = normalizeWsUrl("");
    this.listeners = new Map();
    this.pingTimer = null;
    this.pongTimeoutTimer = null;
    this.reconnectTimer = null;
    this.reqSeq = 0;
    this.manualClose = false;
    this.autoReconnect = options.autoReconnect !== false;
    this.retryInitial = Boolean(options.retryInitial);
    this.opening = null;
    this.retryAttempt = 0;
    this.hasConnectedOnce = false;
    this.lastActivityAt = 0;
    this.rttMs = null;
    this.serverClockOffsetMs = 0; // serverTs - Date.now()
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.off(event, fn);
  }

  off(event, fn) {
    const set = this.listeners.get(event);
    if (set) set.delete(fn);
  }

  emit(event, detail) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(detail);
      } catch (err) {
        console.error("[LanWsClient] listener error:", err);
      }
    }
  }

  isOpen() {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  getServerNow() {
    return Date.now() + this.serverClockOffsetMs;
  }

  setAutoReconnect(enabled) {
    this.autoReconnect = Boolean(enabled);
    if (!this.autoReconnect) {
      this.clearReconnectTimer();
    }
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  scheduleReconnect(reason = "closed") {
    if (this.manualClose || !this.autoReconnect) return;
    if (this.retryAttempt >= (this.partyKey ? PARTY_AUTO_RETRIES : MAX_AUTO_RETRIES)) {
      this.emit("status", {
        state: "disconnected",
        url: this.url,
        manual: false,
        exhausted: true,
        reason,
      });
      return;
    }

    const delayMs =
      RETRY_DELAYS_MS[Math.min(this.retryAttempt, RETRY_DELAYS_MS.length - 1)];
    const attempt = this.retryAttempt + 1;
    this.retryAttempt = attempt;

    this.clearReconnectTimer();
    this.emit("status", {
      state: "reconnecting",
      url: this.url,
      attempt,
      delayMs,
      reason,
    });
    this.emit("reconnecting", { attempt, delayMs, url: this.url, reason });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.manualClose || !this.autoReconnect) return;
      this._openSocket(this.url, true).catch(() => {
        // 失败后会由 onclose / 超时回调继续下一轮指数退避
      });
    }, delayMs);
  }

  connect(customUrl) {
    const targetUrl = normalizeWsUrl(customUrl || this.url);
    if (this.url === targetUrl && this.opening) return this.opening;
    if (this.ws && this.url === targetUrl && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    this.clearReconnectTimer();
    this.retryAttempt = 0;
    if (this.url !== targetUrl) this.hasConnectedOnce = false;
    this.url = targetUrl;
    this.manualClose = false;
    return this._openSocket(targetUrl, false);
  }

  _closeSocketSilently() {
    this.stopHeartbeat();
    this.cancelOpening?.();
    this.cancelOpening = null;
    this.opening = null;
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.onmessage = null;
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }

  _openSocket(targetUrl, isReconnectAttempt) {
    this._closeSocketSilently();

    const pending = new Promise((resolve, reject) => {
      let settled = false;
      let socket;
      try {
        socket = new WebSocket(targetUrl);
      } catch (err) {
        reject(err);
        if (isReconnectAttempt) this.scheduleReconnect("construct_error");
        return;
      }

      this.ws = socket;
      this.emit("status", {
        state: isReconnectAttempt ? "reconnecting" : "connecting",
        url: targetUrl,
        attempt: this.retryAttempt,
      });

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            socket.close();
          } catch {}
          reject(new Error("连接超时，请检查网络或服务器地址"));
        }
      }, CONNECT_TIMEOUT_MS);
      this.cancelOpening = () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error("连接已切换"));
        }
      };

      socket.onopen = () => {
        clearTimeout(timer);
        if (this.ws !== socket) return;
        const wasReconnect = isReconnectAttempt || this.hasConnectedOnce;
        this.hasConnectedOnce = true;
        this.retryAttempt = 0;
        this.lastActivityAt = Date.now();
        this.startHeartbeat();
        this.emit("status", {
          state: "connected",
          url: targetUrl,
          reconnected: wasReconnect,
        });
        if (wasReconnect && isReconnectAttempt) {
          this.emit("reconnected_socket", { url: targetUrl });
        }
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      socket.onmessage = (evt) => {
        this.lastActivityAt = Date.now();
        this.clearPongTimeout();

        let msg;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }
        if (!msg || !msg.type) return;

        if (msg.type === "pong") {
          const payload = msg.payload || {};
          const now = Date.now();
          if (typeof payload.ts === "number") {
            this.rttMs = Math.max(0, now - payload.ts);
          }
          if (typeof payload.serverTs === "number") {
            const halfRtt = this.rttMs ? Math.round(this.rttMs / 2) : 0;
            this.serverClockOffsetMs = payload.serverTs + halfRtt - now;
          }
        }

        // 若被其他设备顶号，停止自动重连避免互相踢下线
        if (msg.type === "error" && msg.payload && msg.payload.code === "SESSION_REPLACED") {
          this.manualClose = true;
          this.clearReconnectTimer();
        }

        this.emit("message", msg);
        this.emit(msg.type, msg.payload || {});
      };

      socket.onerror = () => {
        if (!settled) {
          clearTimeout(timer);
          settled = true;
          reject(new Error("服务器连接失败，请检查网络或地址"));
        }
      };

      socket.onclose = (evt) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error("连接已关闭"));
        }
        this.stopHeartbeat();
        if (this.ws === socket) {
          this.ws = null;
        }

        const sessionReplaced = evt && evt.code === 4001;
        if (sessionReplaced) {
          this.manualClose = true;
        }

        this.emit("status", {
          state: "disconnected",
          url: targetUrl,
          manual: this.manualClose,
          code: evt ? evt.code : 0,
        });

        if (!this.manualClose && this.autoReconnect && (this.retryInitial || this.hasConnectedOnce || isReconnectAttempt)) {
          this.scheduleReconnect(`close_${evt ? evt.code : 0}`);
        }
      };
    });
    this.opening = pending;
    const done = () => {
      if (this.opening === pending) {
        this.cancelOpening = null;
        this.opening = null;
      }
    };
    pending.then(done, done);
    return pending;
  }

  disconnect() {
    this.manualClose = true;
    this.clearReconnectTimer();
    this.retryAttempt = 0;
    this._closeSocketSilently();
    this.emit("status", { state: "disconnected", url: this.url, manual: true, code: 1000 });
  }

  clearPongTimeout() {
    if (this.pongTimeoutTimer) {
      clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
  }

  startHeartbeat() {
    this.stopHeartbeat();
    this.pingTimer = setInterval(() => {
      if (!this.isOpen()) return;
      try {
        this.send("ping", { ts: Date.now() });
      } catch {
        return;
      }

      this.clearPongTimeout();
      const sentAt = Date.now();
      this.pongTimeoutTimer = setTimeout(() => {
        this.pongTimeoutTimer = null;
        if (!this.isOpen()) return;
        // 期间未收到任何消息/pong，判定链路假死，主动断开触发自动退避重连
        if (this.lastActivityAt < sentAt) {
          try {
            this.ws.close(4000, "Heartbeat timeout");
          } catch {}
        }
      }, PONG_TIMEOUT_MS);
    }, HEARTBEAT_INTERVAL_MS);
  }

  stopHeartbeat() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.clearPongTimeout();
  }

  send(type, payload = {}) {
    if (!this.isOpen()) {
      throw new Error("尚未连接到服务器");
    }
    if (type === "join_room") payload = { ...payload, partyVersion: 1 };
    if (this.partyKey && type !== "join_room" && type !== "ping") payload = { ...payload, partyKey: this.partyKey };
    const reqId = `c_${++this.reqSeq}`;
    this.ws.send(JSON.stringify({ type, payload, reqId }));
    return reqId;
  }
}

export const LanNetUtil = {
  normalizeWsUrl,
  wsUrlToHttpBase,
  loadSession,
  saveSession,
  SESSION_TTL_MS,
};

export default LanWsClient;
