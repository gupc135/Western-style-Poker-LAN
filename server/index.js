"use strict";

const http = require("http");
const dgram = require("dgram");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { exec } = require("child_process");
const { WebSocketServer, WebSocket } = require("ws");
const config = require("./config");
const { getPublicCatalog } = require("./economyCatalog");
const { ProfileStore, ProfileError } = require("./profileStore");
const { ResumeStore, MAX_SLOT } = require("./resumeStore");
const teamRooms = require("./guandanRooms");
const { MIN_SEATS, MAX_SEATS, RoomError, RoomManager } = require("./roomManager");

const MAX_HTTP_BODY_BYTES = 32768;

function safeEqualCode(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function readJsonBody(req, limit = MAX_HTTP_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > limit) {
        reject(new ProfileError("BODY_TOO_LARGE", "请求体过大", 413));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new ProfileError("BAD_JSON", "请求必须是合法 JSON", 400));
      }
    });
    req.on("error", () => reject(new ProfileError("READ_ERROR", "读取请求失败", 400)));
  });
}

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Access-Code");
}

function sendHttpJson(res, status, data) {
  setCorsHeaders(res);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

function extractBearerToken(req) {
  const auth = String(req.headers.authorization || "");
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

function extractRequestAccessCode(req, reqUrl) {
  const headerCode = String(req.headers["x-access-code"] || "").trim();
  if (headerCode) return headerCode;
  if (reqUrl) {
    const q = reqUrl.searchParams.get("accessCode");
    if (q) return String(q).trim();
  }
  return "";
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg; codecs=opus",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
};

const VIRTUAL_IFACE_RE =
  /tailscale|wsl|hyper-v|vethernet|vmware|virtualbox|vbox|clash|mihomo|sing-box|wintun|wireguard|zerotier|loopback|docker/i;

function getLanInterfaces() {
  const interfaces = os.networkInterfaces();
  const list = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === "IPv4" && !info.internal) {
        const isVirtual = VIRTUAL_IFACE_RE.test(name) || info.address.startsWith("100.");
        list.push({ name, address: info.address, isVirtual });
      }
    }
  }
  // 真实物理网卡（WLAN / Wi-Fi / 以太网）排最前，虚拟网卡置后
  list.sort((a, b) => Number(a.isVirtual) - Number(b.isVirtual));
  return list;
}

function getLanIPv4Addresses() {
  return getLanInterfaces().map((item) => item.address);
}

function sendJson(ws, type, payload, reqId) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const msg = reqId !== undefined ? { type, payload, reqId } : { type, payload };
  ws.send(JSON.stringify(msg));
}

function createLanServer(options = {}) {
  const port = options.port !== undefined ? options.port : config.DEFAULT_PORT;
  const host = options.host || config.DEFAULT_HOST;
  const staticRoot = options.staticRoot || config.STATIC_ROOT;
  const aiDelayMs =
    options.aiDelayMs !== undefined ? options.aiDelayMs : config.AI_ACTION_DELAY_MS;
  const runoutDelayMs =
    options.runoutDelayMs !== undefined ? options.runoutDelayMs : config.RUNOUT_STEP_DELAY_MS;
  const disconnectGraceMs =
    options.disconnectGraceMs !== undefined
      ? options.disconnectGraceMs
      : config.DISCONNECT_ACTION_GRACE_MS;
  const hostTransferGraceMs =
    options.hostTransferGraceMs !== undefined
      ? options.hostTransferGraceMs
      : config.HOST_OFFLINE_TRANSFER_GRACE_MS;
  const turnTimeoutUnitMs =
    options.turnTimeoutUnitMs !== undefined ? options.turnTimeoutUnitMs : 1000;
  const wsHeartbeatIntervalMs =
    options.wsHeartbeatIntervalMs !== undefined
      ? options.wsHeartbeatIntervalMs
      : config.WS_HEARTBEAT_INTERVAL_MS;
  const maxPayloadBytes =
    options.maxPayloadBytes !== undefined
      ? options.maxPayloadBytes
      : config.WS_MAX_PAYLOAD_BYTES;
  const rateLimitWindowMs =
    options.rateLimitWindowMs !== undefined
      ? options.rateLimitWindowMs
      : config.WS_RATE_LIMIT_WINDOW_MS;
  const rateLimitMaxMessages =
    options.rateLimitMaxMessages !== undefined
      ? options.rateLimitMaxMessages
      : config.WS_RATE_LIMIT_MAX_MESSAGES;
  const roomPruneIntervalMs =
    options.roomPruneIntervalMs !== undefined
      ? options.roomPruneIntervalMs
      : config.ROOM_PRUNE_INTERVAL_MS;
  const silent = Boolean(options.silent);

  function log(level, event, fields = {}) {
    if (silent) return;
    if (typeof options.logger === "function") {
      options.logger({ ts: new Date().toISOString(), level, event, ...fields });
      return;
    }
    const extra = Object.keys(fields).length > 0 ? ` ${JSON.stringify(fields)}` : "";
    const line = `[${new Date().toISOString()}] [${level.toUpperCase()}] ${event}${extra}`;
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  }

  const accessCode =
    options.accessCode !== undefined ? String(options.accessCode || "").trim() : config.SERVER_ACCESS_CODE;
  const adminGrantCode =
    options.adminGrantCode !== undefined ? String(options.adminGrantCode || "").trim() : config.ADMIN_GRANT_CODE;
  const maxRooms =
    options.maxRooms !== undefined ? Math.max(1, Number(options.maxRooms) || config.MAX_ROOMS) : config.MAX_ROOMS;
  const disableBeacon =
    options.enableBeacon !== undefined ? options.enableBeacon === false : config.DISABLE_BEACON;

  const profileStore = new ProfileStore({
    filePath: options.profileStorePath || config.PROFILE_STORE_PATH,
    adminGrantCode,
  });

  const resumes = new ResumeStore(profileStore);
  const party = require("./party");
  const roomManager = new RoomManager({
    partyEnabled: options.partyEnabled,
    emptyRoomTtlMs: options.emptyRoomTtlMs,
    idleRoomTtlMs: options.idleRoomTtlMs,
    emoteCooldownMs: options.emoteCooldownMs,
    maxRooms,
  });

  const saveRooms = teamRooms.checkpoints(roomManager, profileStore.filePath, log);
  // clientMeta: Map<ws, { roomCode, playerId, authToken, accountUsername, accessGranted, rateWindowStart, rateCount }>
  const clientMeta = new Map();
  const aiTimers = new Map();
  const turnTimers = new Map();
  const runoutTimers = new Map();
  const hostTransferTimers = new Map();
  const partyTimers = new Map();
  let stopping = false;

  let beaconTimer = null;
  let beaconSocket = null;
  let heartbeatTimer = null;
  let pruneTimer = null;

  function startUdpBeacon(boundPort, lanUrls) {
    if (disableBeacon || boundPort === 0 || lanUrls.length === 0) return;
    try {
      beaconSocket = dgram.createSocket("udp4");
      beaconSocket.bind(() => {
        try {
          beaconSocket.setBroadcast(true);
        } catch {}
      });
      const payload = Buffer.from(
        `WSP_LAN_HOST|${lanUrls[0]}|荒野小镖客 · PC 房主 (${os.hostname()})`,
        "utf8"
      );
      beaconTimer = setInterval(() => {
        if (!beaconSocket) return;
        beaconSocket.send(
          payload,
          0,
          payload.length,
          config.UDP_BEACON_PORT,
          "255.255.255.255",
          () => {}
        );
      }, config.UDP_BEACON_INTERVAL_MS);
      beaconTimer.unref && beaconTimer.unref();
    } catch {
      // 局域网广播失败不影响核心 HTTP/WS 服务
    }
  }

  function stopUdpBeacon() {
    if (beaconTimer) {
      clearInterval(beaconTimer);
      beaconTimer = null;
    }
    if (beaconSocket) {
      try {
        beaconSocket.close();
      } catch {}
      beaconSocket = null;
    }
  }

  function clearTimerFrom(map, roomCode) {
    const timer = map.get(roomCode);
    if (timer) {
      clearTimeout(timer);
      map.delete(roomCode);
    }
  }

  function clearGameplayTimers(roomCode) {
    clearTimerFrom(aiTimers, roomCode);
    clearTimerFrom(turnTimers, roomCode);
    clearTimerFrom(runoutTimers, roomCode);
  }

  function clearHostTransferTimer(roomCode) {
    clearTimerFrom(hostTransferTimers, roomCode);
  }

  function endParty(room, reason = "") {
    if (reason) party.finish(room, reason);
    clearAllRoomTimers(room.roomCode);
    roomManager.rooms.delete(room.roomCode);
    for (const [peer, member] of clientMeta) {
      if (member.roomCode !== room.roomCode) continue;
      member.roomCode = member.playerId = null;
      sendJson(peer, "party_ended", { id: room.party.id, history: room.party.history, reason });
    }
  }

  function schedulePartyExpiry(room) {
    const code = room.roomCode;
    clearTimerFrom(partyTimers, code);
    const waiting = party.waiting(room);
    if (stopping || !waiting.length) return;
    const deadline = Math.min(...waiting.map(p => p.holdUntil));
    const timer = setTimeout(() => {
      partyTimers.delete(code);
      if (roomManager.getRoom(code) !== room) return;
      if (roomManager.expirePartySeats(room)) {
        clearGameplayTimers(code);
        if (!roomManager.getRoom(code)) return clearAllRoomTimers(code);
        broadcastRoom(room);
      }
      schedulePartyExpiry(room);
    }, Math.max(1, deadline - Date.now() + 1));
    timer.unref();
    partyTimers.set(code, timer);
  }

  function clearAllRoomTimers(roomCode) {
    clearTimerFrom(partyTimers, roomCode);
    clearGameplayTimers(roomCode);
    clearHostTransferTimer(roomCode);
  }

  function broadcastRoom(room) {
    if (!room) return;
    if (!room.party && (teamRooms.paired(room.config.gameType) || room.checkpointOK != null)) room.checkpointOK = saveRooms();
    const serialized = roomManager.serializeRoom(room);
    for (const [ws, meta] of clientMeta.entries()) {
      if (meta.roomCode === room.roomCode) {
        sendJson(ws, "room_state", { room: serialized });
      }
    }
  }

  function broadcastGameState(room) {
    if (!room || !room.engine) return;
    if (!room.party && teamRooms.paired(room.config.gameType)) room.checkpointOK = saveRooms();
    for (const [ws, meta] of clientMeta.entries()) {
      if (meta.roomCode === room.roomCode && meta.playerId) {
        const view = roomManager.getGameView(room.roomCode, meta.playerId);
        if (view) {
          sendJson(ws, "game_state", view);
        }
      }
    }
  }

  function broadcastEmote(room, emote) {
    if (!room || !emote) return;
    for (const [ws, meta] of clientMeta.entries()) {
      if (meta.roomCode === room.roomCode) {
        sendJson(ws, "emote", emote);
      }
    }
  }

  function broadcastInteraction(room, fx) {
    if (!room || !fx) return;
    for (const [ws, meta] of clientMeta.entries()) {
      if (meta.roomCode === room.roomCode) {
        sendJson(ws, "interaction_fx", fx);
      }
    }
  }

  function releaseRoomLocks(room) {
    if (!room || !room.tableLockKeys || room.tableLockKeys.size === 0) return;
    for (const [playerId, lockKey] of room.tableLockKeys.entries()) {
      const human = room.players.get(playerId);
      const usernameKey = human && human.accountUsername;
      if (!usernameKey) continue;
      const res = profileStore.releaseTableChips(usernameKey, lockKey);
      if (res && res.profile) {
        broadcastProfileByUsername(usernameKey, res.profile);
      }
    }
    room.tableLockKeys.clear();
  }

  function releasePlayerLock(room, player) {
    if (!room || !player || !room.tableLockKeys) return;
    const lockKey = room.tableLockKeys.get(player.playerId);
    if (!lockKey) return;
    room.tableLockKeys.delete(player.playerId);
    if (!player.accountUsername) return;
    const res = profileStore.releaseTableChips(player.accountUsername, lockKey);
    if (res && res.profile) {
      broadcastProfileByUsername(player.accountUsername, res.profile);
    }
  }

  function scheduleHostTransferIfNeeded(room) {
    if (!room || room.party) return;
    const host = room.players.get(room.hostId);
    const canTransferNow =
      room.status === "lobby" || (room.engine && room.engine.state.phase === "ended");
    if (!canTransferNow || (host && host.connected)) {
      clearHostTransferTimer(room.roomCode);
      return;
    }

    const hasOtherOnline = Array.from(room.players.values()).some(
      (p) => p.connected && p.playerId !== room.hostId
    );
    if (!hasOtherOnline) {
      clearHostTransferTimer(room.roomCode);
      return;
    }

    if (hostTransferTimers.has(room.roomCode)) return;

    const roomCode = room.roomCode;
    const timer = setTimeout(() => {
      hostTransferTimers.delete(roomCode);
      const result = roomManager.transferHostIfOffline(roomCode);
      if (result) {
        log("info", "host_transferred", {
          roomCode,
          from: result.previousHostId,
          to: result.newHost.playerId,
        });
        broadcastRoom(result.room);
        if (result.room.status === "playing" && result.room.engine) {
          broadcastGameState(result.room);
        }
      }
    }, hostTransferGraceMs);
    timer.unref && timer.unref();
    hostTransferTimers.set(roomCode, timer);
  }

  function buildSpecialTagsForPlayer(room, ep) {
    const tags = [];
    const state = room.engine && room.engine.state;
    if (!state || !Array.isArray(state.handSpecialEvents)) return tags;
    for (const ev of state.handSpecialEvents) {
      if (ev && ev.playerId === ep.playerId && ev.type) {
        tags.push(ev.type);
      }
    }
    return tags;
  }

  function settleHandIfNeeded(room) {
    if (!room || !room.engine) return;
    if (room.party) {
      if (party.finish(room)) broadcastRoom(room);
      return;
    }
    const state = room.engine.state;
    if (state.phase !== "ended" || teamRooms.mahjongModes.includes(state.gameType) || teamRooms.bluffModes.includes(state.gameType)) return;
    const settlementId = room.currentHandUid || `${room.roomCode}:${room.config.gameType}:${state.handNo}`;
    if (!room.settledHandUids) room.settledHandUids = new Set();
    if (room.settledHandUids.has(settlementId)) return;

    const startChips = room.handStartChips || {};
    const walletMode = room.config.walletMode || "casual";
    const isPureHuman = state.players.filter((p) => !p.left && !p.sittingOut).every((p) => !p.isAI);

    const payloadPlayers = [];
    for (const ep of state.players) {
      const before =
        startChips[ep.playerId] !== undefined ? Number(startChips[ep.playerId]) : Number(ep.chips) || 0;
      const after = Number(ep.chips) || 0;
      const delta = Math.round(after - before);
      const won =
        delta > 0 ||
        (Array.isArray(state.winners) && state.winners.some((w) => w.playerId === ep.playerId)) ||
        Boolean(ep.winner);
      const human = ep.isAI ? null : room.players.get(ep.playerId);
      const lockKey = room.tableLockKeys ? room.tableLockKeys.get(ep.playerId) : null;
      payloadPlayers.push({
        playerId: ep.playerId,
        isAI: Boolean(ep.isAI),
        accountUsername: human && human.accountUsername ? human.accountUsername : null,
        lockKey: lockKey || null,
        beforeChips: before,
        afterChips: after,
        delta,
        won,
        specialTags: buildSpecialTagsForPlayer(room, ep),
      });
    }

    let settled;
    try {
      settled = profileStore.settleMultiplayerHand({
        settlementId,
        roomCode: room.roomCode,
        gameType: room.config.gameType,
        walletMode,
        isPureHuman,
        tavernOwner: room.tavernOwner || null,
        players: payloadPlayers,
      });
    } catch (err) {
      log("error", "hand_settlement_failed", {
        roomCode: room.roomCode,
        settlementId,
        message: err && err.message ? err.message : String(err),
      });
      return;
    }

    room.settledHandUids.add(settlementId);
    if (settled.duplicate) return;

    // 推送每位玩家最新档案与成就
    for (const ep of state.players) {
      if (ep.isAI) continue;
      const human = room.players.get(ep.playerId);
      if (!human || !human.accountUsername) continue;
      const info = settled.results[human.accountUsername];
      if (!info) continue;
      human.cosmetics = profileStore.getSeatCosmetics(human.accountUsername);
      for (const [ws, meta] of clientMeta.entries()) {
        if (meta.roomCode === room.roomCode && meta.playerId === human.playerId) {
          sendJson(ws, "profile_update", {
            profile: info.profile,
            gameDelta: info.delta,
            bountyCoins: info.bountyCoins,
            visitReward: info.visitReward,
            walletMode,
          });
          if (info.newlyUnlocked && info.newlyUnlocked.length > 0) {
            sendJson(ws, "achievement_unlocked", {
              achievements: info.newlyUnlocked,
              profile: info.profile,
            });
          }
        }
      }
    }

    // 更新酒馆公开快照与店主通知（如店主不在桌中也会在档案同步）
    if (settled.tavernOwnerUpdate) {
      room.tavernSnapshot = settled.tavernOwnerUpdate.publicTavern || room.tavernSnapshot;
      if (settled.tavernOwnerUpdate.ownerKey && settled.tavernOwnerUpdate.profile) {
        broadcastProfileByUsername(
          settled.tavernOwnerUpdate.ownerKey,
          settled.tavernOwnerUpdate.profile,
          settled.tavernOwnerUpdate.newlyUnlocked || []
        );
      }
      broadcastRoom(room);
    }
  }

  function broadcastProfileByUsername(usernameKey, profile, newlyUnlocked = []) {
    if (!usernameKey) return;
    const cosmetics = profileStore.getSeatCosmetics(usernameKey);
    for (const room of roomManager.rooms.values()) {
      let roomDirty = false;
      for (const p of room.players.values()) {
        if (p.accountUsername === usernameKey) {
          p.cosmetics = cosmetics;
          roomDirty = true;
        }
      }
      if (roomDirty) broadcastRoom(room);
    }
    for (const [ws, meta] of clientMeta.entries()) {
      if (meta.accountUsername === usernameKey) {
        sendJson(ws, "profile_update", { profile });
        if (newlyUnlocked && newlyUnlocked.length > 0) {
          sendJson(ws, "achievement_unlocked", { achievements: newlyUnlocked, profile });
        }
      }
    }
  }

  /**
   * 统一牌桌流转调度器：清理旧定时器 -> 计算并设置新定时器与 turnDeadlineTs -> 广播 game_state
   */
  function syncAndBroadcastTable(room) {
    if (!room || room.status !== "playing" || !room.engine) return;
    const roomCode = room.roomCode;
    clearGameplayTimers(roomCode);

    const state = room.engine.state;
    if (state.phase !== "ended" && party.waiting(room).length) {
      room.turnDeadlineTs = null;
      room._deadlinePhaseKey = null;
      broadcastGameState(room);
      return;
    }
    if (teamRooms.paused(room)) {
      room.turnDeadlineTs = null;
      room.checkpointOK = saveRooms();
      return;
    }

    if (state.phase === "ended") {
      room.turnDeadlineTs = null;
      room._deadlinePhaseKey = null;
      settleHandIfNeeded(room);
      scheduleHostTransferIfNeeded(room);
      broadcastGameState(room);
      return;
    }

    if (state.runout) {
      room.turnDeadlineTs = null;
      room._deadlinePhaseKey = null;
      const timer = setTimeout(() => {
        runoutTimers.delete(roomCode);
        const updated = roomManager.stepRunoutIfNeeded(roomCode);
        if (updated) {
          syncAndBroadcastTable(updated);
        }
      }, runoutDelayMs);
      runoutTimers.set(roomCode, timer);
      broadcastGameState(room);
      return;
    }

    // 同步阶段制游戏（斗牛：抢庄 / 下注同时决策；梦幻拖拉机：闲家同时下注）
    const isSimultaneous =
      room.config.gameType === "niuniu" ||
      (typeof room.engine.isSimultaneousPhase === "function" &&
        room.engine.isSimultaneousPhase());
    if (isSimultaneous) {
      const pendingAIs = roomManager.getPendingAIPlayers(room);
      const pendingHumans = roomManager.getPendingHumanPlayers(room);

      if (pendingAIs.length > 0) {
        const timer = setTimeout(() => {
          aiTimers.delete(roomCode);
          const updated = roomManager.stepAIIfNeeded(roomCode);
          if (updated) {
            syncAndBroadcastTable(updated);
          }
        }, aiDelayMs);
        aiTimers.set(roomCode, timer);
      }

      const offlinePending = pendingHumans.filter((p) => {
        const human = room.players.get(p.playerId);
        return !human || !human.connected;
      });
      const onlinePending = pendingHumans.filter((p) => {
        const human = room.players.get(p.playerId);
        return Boolean(human && human.connected);
      });
      const phaseKey = `${state.handNo}:${state.phase}`;
      const fullTimeoutMs =
        room.config.turnTimeoutSec > 0 ? room.config.turnTimeoutSec * turnTimeoutUnitMs : 0;

      if (offlinePending.length > 0) {
        const onlyIds = new Set(offlinePending.map((p) => p.playerId));
        if (onlinePending.length === 0) {
          room.turnDeadlineTs = Date.now() + disconnectGraceMs;
        } else if (fullTimeoutMs > 0) {
          if (room._deadlinePhaseKey !== phaseKey || !room.turnDeadlineTs || room.turnDeadlineTs <= Date.now()) {
            room._deadlinePhaseKey = phaseKey;
            room.turnDeadlineTs = Date.now() + fullTimeoutMs;
          }
        } else {
          room.turnDeadlineTs = null;
        }
        const timer = setTimeout(() => {
          turnTimers.delete(roomCode);
          const result = roomManager.autoActCurrentTurn(roomCode, "disconnect", onlyIds);
          if (result) {
            log("info", "auto_action", {
              roomCode,
              playerId: result.player.playerId,
              action: result.action,
              label: result.label,
              reason: "disconnect",
            });
            syncAndBroadcastTable(result.room);
          }
        }, disconnectGraceMs);
        turnTimers.set(roomCode, timer);
      } else if (onlinePending.length > 0 && fullTimeoutMs > 0) {
        let remainingMs = fullTimeoutMs;
        if (
          room._deadlinePhaseKey === phaseKey &&
          room.turnDeadlineTs &&
          room.turnDeadlineTs > Date.now()
        ) {
          remainingMs = Math.max(50, room.turnDeadlineTs - Date.now());
        } else {
          room._deadlinePhaseKey = phaseKey;
          room.turnDeadlineTs = Date.now() + fullTimeoutMs;
        }
        const timer = setTimeout(() => {
          turnTimers.delete(roomCode);
          const result = roomManager.autoActCurrentTurn(roomCode, "timeout");
          if (result) {
            log("info", "auto_action", {
              roomCode,
              playerId: result.player.playerId,
              action: result.action,
              label: result.label,
              reason: "timeout",
            });
            syncAndBroadcastTable(result.room);
          }
        }, remainingMs);
        turnTimers.set(roomCode, timer);
      } else {
        room.turnDeadlineTs = null;
        room._deadlinePhaseKey = null;
      }

      broadcastGameState(room);
      return;
    }

    // 回合制游戏（德州扑克 / 斗地主 / 炸金花 / 拖拉机标准&开牌 / 升级 80 分）
    room.turnDeadlineTs = null;
    room._deadlinePhaseKey = null;

    const turnPlayer = roomManager.getCurrentTurnPlayer(room);
    if (turnPlayer && turnPlayer.isAI) {
      const timer = setTimeout(() => {
        aiTimers.delete(roomCode);
        const updated = roomManager.stepAIIfNeeded(roomCode);
        if (updated) {
          syncAndBroadcastTable(updated);
        }
      }, aiDelayMs);
      aiTimers.set(roomCode, timer);
      broadcastGameState(room);
      return;
    }

    if (turnPlayer && !turnPlayer.isAI) {
      const human = room.players.get(turnPlayer.playerId);
      const isOnline = Boolean(human && human.connected);
      const reason = isOnline ? "timeout" : "disconnect";
      const timeoutMs = isOnline
        ? room.config.turnTimeoutSec > 0
          ? room.config.turnTimeoutSec * turnTimeoutUnitMs
          : 0
        : disconnectGraceMs;

      if (timeoutMs > 0) {
        room.turnDeadlineTs = Date.now() + timeoutMs;
        const timer = setTimeout(() => {
          turnTimers.delete(roomCode);
          const result = roomManager.autoActCurrentTurn(roomCode, reason);
          if (result) {
            log("info", "auto_action", {
              roomCode,
              playerId: result.player.playerId,
              action: result.action,
              label: result.label,
              reason,
            });
            syncAndBroadcastTable(result.room);
          }
        }, timeoutMs);
        turnTimers.set(roomCode, timer);
      }
    }

    broadcastGameState(room);
  }

  function handleLeaveOldRoom(meta) {
    if (!meta || !meta.roomCode || !meta.playerId) return;
    const oldCode = meta.roomCode;
    const oldPlayerId = meta.playerId;
    meta.roomCode = null;
    meta.playerId = null;

    const existingRoom = roomManager.getRoom(oldCode);
    const leavingPlayer = existingRoom && existingRoom.players.get(oldPlayerId);
    if (existingRoom && leavingPlayer) {
      // 如果局还在进行中且尚未结算，先以当前剩余筹码退还锁资金（避免丢失在桌钱）
      if (existingRoom.engine && existingRoom.engine.state.phase === "ended") {
        settleHandIfNeeded(existingRoom);
      }
      releasePlayerLock(existingRoom, leavingPlayer);
    }

    const oldRoom = roomManager.leaveRoom(oldCode, oldPlayerId);
    if (!oldRoom) {
      if (!existingRoom?.party && teamRooms.paired(existingRoom?.config.gameType)) saveRooms();
      clearAllRoomTimers(oldCode);
      return;
    }
    if (oldRoom.party) {
      clearGameplayTimers(oldCode);
      schedulePartyExpiry(oldRoom);
    }
    broadcastRoom(oldRoom);
    if (oldRoom.status === "playing" && oldRoom.engine) {
      syncAndBroadcastTable(oldRoom);
    } else {
      scheduleHostTransferIfNeeded(oldRoom);
    }
  }

  function kickDuplicateSocket(roomCode, playerId, currentWs) {
    for (const [ws, meta] of clientMeta.entries()) {
      if (ws !== currentWs && meta.roomCode === roomCode && meta.playerId === playerId) {
        meta.roomCode = null;
        meta.playerId = null;
        sendJson(ws, "error", {
          code: "SESSION_REPLACED",
          message: "你的座位已在其他标签页或设备重连",
        });
        ws.close(4001, "Session replaced");
      }
    }
  }

  const httpServer = http.createServer(async (req, res) => {
    setCorsHeaders(res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    let reqUrl;
    let pathname;
    try {
      reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      pathname = decodeURIComponent(reqUrl.pathname);
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad Request");
      return;
    }

    if (req.method === "GET" && pathname === "/api/health") {
      sendHttpJson(res, 200, {
        ok: true,
        service: "western-style-poker-lan",
        version: config.SERVER_VERSION,
        requiresAccessCode: Boolean(accessCode),
        maxRooms,
        limits: { minSeats: MIN_SEATS, maxSeats: MAX_SEATS },
        rooms: roomManager.getStats(),
      });
      return;
    }

    if (req.method === "GET" && pathname === "/api/economy/catalog") {
      sendHttpJson(res, 200, { ok: true, catalog: getPublicCatalog() });
      return;
    }

    // 所有 /api/* 除 health 与 catalog 外，若启用 SERVER_ACCESS_CODE 则统一校验进服口令
    if (pathname.startsWith("/api/") && accessCode) {
      const provided = extractRequestAccessCode(req, reqUrl);
      if (!safeEqualCode(provided, accessCode)) {
        sendHttpJson(res, 403, {
          ok: false,
          code: "ACCESS_CODE_REQUIRED",
          message: "需要正确的进服口令",
        });
        return;
      }
    }

    if (req.method === "GET" && pathname === "/api/rooms") {
      const token = extractBearerToken(req);
      const viewer = token && profileStore.getAccountSummaryByToken(token);
      res.setHeader("Cache-Control", "private, no-store");
      sendHttpJson(res, 200, { ok: true, rooms: roomManager.listRooms(viewer?.usernameKey),
        ...(roomManager.partyEnabled ? { partyVersion: 1, partyModes: party.modes } : {}) });
      return;
    }

    if (req.method === "GET" && pathname === "/api/leaderboard") {
      const sort = reqUrl.searchParams.get("sort") || "realProfit";
      const limit = Number(reqUrl.searchParams.get("limit")) || 20;
      sendHttpJson(res, 200, { ok: true, items: profileStore.getLeaderboard(sort, limit) });
      return;
    }

    if (req.method === "GET" && pathname.startsWith("/api/tavern/")) {
      const targetUser = pathname.slice("/api/tavern/".length).trim();
      const tavern = profileStore.getPublicTavern(targetUser);
      if (!tavern) {
        sendHttpJson(res, 404, { ok: false, code: "TAVERN_NOT_FOUND", message: "找不到该玩家的酒馆" });
        return;
      }
      sendHttpJson(res, 200, { ok: true, tavern });
      return;
    }

    if (pathname.startsWith("/api/auth/") || pathname.startsWith("/api/profile")) {
      try {
        const token = extractBearerToken(req);

        if (req.method === "POST" && pathname === "/api/auth/register") {
          const body = await readJsonBody(req);
          const result = profileStore.register(body);
          sendHttpJson(res, 201, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/auth/login") {
          const body = await readJsonBody(req);
          const result = profileStore.login(body);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/auth/logout") {
          profileStore.logout(token);
          sendHttpJson(res, 200, { ok: true });
          return;
        }
        if (req.method === "GET" && pathname === "/api/profile") {
          const profile = profileStore.getByToken(token);
          sendHttpJson(res, 200, { ok: true, profile });
          return;
        }
        if (req.method === "PATCH" && pathname === "/api/profile") {
          const body = await readJsonBody(req);
          const result = profileStore.updateProfile(token, body);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/rob") {
          const body = await readJsonBody(req);
          const result = profileStore.claimDailyRob(token, body.targetId || "general_store");
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile, result.newlyUnlocked);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/bank/deposit") {
          const body = await readJsonBody(req);
          const result = profileStore.bankDeposit(token, body.amount);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/bank/withdraw") {
          const body = await readJsonBody(req);
          const result = profileStore.bankWithdraw(token, body.amount);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/dividend" || req.method === "POST" && pathname === "/api/profile/tavern/dividend") {
          const result = profileStore.claimTavernDividend(token);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile, result.newlyUnlocked);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/tavern/rename") {
          const body = await readJsonBody(req);
          const result = profileStore.renameTavern(token, body.name);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/tavern/upgrade") {
          const result = profileStore.upgradeTavern(token);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile, result.newlyUnlocked);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/tavern/decor/buy") {
          const body = await readJsonBody(req);
          const result = profileStore.buyTavernDecor(token, body.category, body.itemId);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile, result.newlyUnlocked);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/tavern/decor/equip") {
          const body = await readJsonBody(req);
          const result = profileStore.equipTavernDecor(token, body.category, body.itemId);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/tavern/showcase") {
          const body = await readJsonBody(req);
          const result = profileStore.setTavernShowcase(token, body.achievementIds);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/bailout") {
          const result = profileStore.claimDailyBailout(token);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile, result.newlyUnlocked);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/upgrades/buy") {
          const body = await readJsonBody(req);
          const result = profileStore.buyUpgrade(token, body.upgradeId);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile, result.newlyUnlocked);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/cosmetics/buy") {
          const body = await readJsonBody(req);
          const result = profileStore.buyCosmetic(token, body.category, body.itemId);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile, result.newlyUnlocked);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/cosmetics/equip") {
          const body = await readJsonBody(req);
          const result = profileStore.equipCosmetic(token, body.category, body.itemId);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/admin-grant") {
          const body = await readJsonBody(req);
          const result = profileStore.adminGrant(token, body);
          broadcastProfileByUsername(
            result.targetProfile.username.toLowerCase(),
            result.targetProfile,
            result.newlyUnlocked
          );
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        const gameSave = pathname.match(/^\/api\/profile\/games\/([a-z]+)$/);
        if (gameSave && (req.method === "GET" || req.method === "POST")) {
          const mode = gameSave[1];
          res.setHeader("Cache-Control", "no-store");
          if (req.method === "GET") {
            sendHttpJson(res, 200, { ok: true, slot: resumes.read(token, mode) });
          } else {
            const body = await readJsonBody(req, MAX_SLOT + 1024);
            const saved = resumes.save(token, mode, body || {});
            sendHttpJson(res, 200, { ok: true, id: saved.id, syncedAt: saved.syncedAt });
          }
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/sync-offline") {
          const body = await readJsonBody(req);
          const result = profileStore.syncOfflineEvents(token, body.events || []);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile, result.newlyUnlocked);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }
        if (req.method === "POST" && pathname === "/api/profile/offline-result") {
          const body = await readJsonBody(req);
          const evId = body.eventId || `legacy_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
          const result = profileStore.syncOfflineEvents(token, [{ eventId: evId, ...body }]);
          broadcastProfileByUsername(result.profile.username.toLowerCase(), result.profile, result.newlyUnlocked);
          sendHttpJson(res, 200, { ok: true, ...result });
          return;
        }

        sendHttpJson(res, 404, { ok: false, code: "NOT_FOUND", message: "接口不存在" });
        return;
      } catch (err) {
        if (err instanceof ProfileError) {
          sendHttpJson(res, err.statusCode || 400, {
            ok: false,
            code: err.code,
            message: err.message,
          });
          return;
        }
        log("error", "http_api_error", { pathname, message: err && err.message ? err.message : String(err) });
        sendHttpJson(res, 500, { ok: false, code: "INTERNAL_ERROR", message: "服务端内部异常" });
        return;
      }
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }

    const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const resolved = path.resolve(staticRoot, relPath);

    // 防止路径穿越读取静态目录以外的文件
    if (resolved !== staticRoot && !resolved.startsWith(staticRoot + path.sep)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    fs.stat(resolved, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const ext = path.extname(resolved).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      const isMedia =
        ext === ".mp3" ||
        ext === ".ogg" ||
        ext === ".opus" ||
        ext === ".wav" ||
        ext === ".m4a" ||
        ext === ".png" ||
        ext === ".jpg" ||
        ext === ".jpeg" ||
        ext === ".webp" ||
        ext === ".woff2";
      res.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": isMedia ? "public, max-age=604800" : "no-cache",
      });

      if (req.method === "HEAD") {
        res.end();
        return;
      }
      const stream = fs.createReadStream(resolved);
      stream.on("error", () => {
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        }
        res.end("Internal Server Error");
      });
      stream.pipe(res);
    });
  });

  const wss = new WebSocketServer({
    server: httpServer,
    path: "/ws",
    maxPayload: maxPayloadBytes,
  });

  wss.on("connection", (ws) => {
    ws.isAlive = true;
    clientMeta.set(ws, {
      roomCode: null,
      playerId: null,
      authToken: null,
      accountUsername: null,
      accessGranted: !accessCode,
      rateWindowStart: Date.now(),
      rateCount: 0,
    });

    ws.on("pong", () => {
      ws.isAlive = true;
    });

    ws.on("error", (err) => {
      log("warn", "ws_socket_error", { message: err && err.message ? err.message : String(err) });
    });

    sendJson(ws, "connected", {
      ...(roomManager.partyEnabled ? { partyVersion: 1, partyModes: party.modes } : {}),
      serverVersion: config.SERVER_VERSION,
      teamGames: ["guandan", "bridge", ...teamRooms.mahjongModes, ...teamRooms.bluffModes],
      requiresAccessCode: Boolean(accessCode),
      maxRooms,
      limits: { minSeats: MIN_SEATS, maxSeats: MAX_SEATS },
    });

    ws.on("message", (raw) => {
      ws.isAlive = true;
      const meta = clientMeta.get(ws);
      if (!meta) return;

      const byteLen = Buffer.isBuffer(raw) ? raw.length : Buffer.byteLength(String(raw), "utf8");
      if (byteLen > maxPayloadBytes) {
        sendJson(ws, "error", {
          code: "PAYLOAD_TOO_LARGE",
          message: `单条消息大小不能超过 ${maxPayloadBytes} 字节`,
        });
        return;
      }

      const now = Date.now();
      if (now - meta.rateWindowStart >= rateLimitWindowMs) {
        meta.rateWindowStart = now;
        meta.rateCount = 0;
      }
      meta.rateCount += 1;
      if (meta.rateCount > rateLimitMaxMessages) {
        sendJson(ws, "error", {
          code: "RATE_LIMITED",
          message: "操作过于频繁，请稍后再试",
        });
        return;
      }

      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        sendJson(ws, "error", { code: "BAD_JSON", message: "消息必须是合法 JSON" });
        return;
      }

      const type = msg && typeof msg.type === "string" ? msg.type : "";
      const payload = msg && typeof msg.payload === "object" && msg.payload ? msg.payload : {};
      const reqId = msg ? msg.reqId : undefined;

      try {
        if (type === "ping") {
          sendJson(ws, "pong", { ts: payload.ts ?? null, serverTs: Date.now() }, reqId);
          return;
        }

        if (accessCode && !meta.accessGranted) {
          const candidate = String(payload.accessCode || "").trim();
          if (candidate && safeEqualCode(candidate, accessCode)) {
            meta.accessGranted = true;
          } else if (type !== "auth_profile") {
            throw new RoomError("ACCESS_CODE_REQUIRED", "请先输入正确的服务器进服口令");
          }
        }

        const current = roomManager.getRoom(meta.roomCode);
        if (current?.party) {
          if (["create_room", "join_room"].includes(type))
            throw new RoomError("PARTY_SEATED", "请先退出当前聚会");
          if (["send_interaction", "rebuy"].includes(type))
            throw new RoomError("PARTY_CASUAL", "聚会不使用金币，可发送免费表情");
          if (["toggle_ready", "update_room_config", "switch_game", "start_game", "next_hand",
               "return_to_lobby", "player_action", "end_party"].includes(type)) {
            if (payload.partyKey !== current.party.key)
              throw new RoomError("PARTY_STALE", "牌桌已更新，请重新确认");
            if (party.waiting(current).length)
              throw new RoomError("PARTY_PAUSED", "有玩家断线，请等待重连或保座结束");
          }
        }
        if (type === "end_party") {
          if (!current?.party || current.hostId !== meta.playerId)
            throw new RoomError("NOT_HOST", "只有聚会房主可以散场");
          if (current.engine && current.engine.state.phase !== "ended")
            throw new RoomError("GAME_IN_PROGRESS", "请先完成本局");
          settleHandIfNeeded(current);
          endParty(current);
          return;
        }

        if (type === "auth_profile") {
          const token = String(payload.authToken || "").trim();
          const summary = token ? profileStore.getAccountSummaryByToken(token) : null;
          if (!summary) {
            meta.authToken = null;
            meta.accountUsername = null;
            sendJson(ws, "action_ack", { ok: true, authenticated: false }, reqId);
            return;
          }
          meta.authToken = token;
          meta.accountUsername = summary.usernameKey;
          if (meta.roomCode && meta.playerId) {
            const room = roomManager.getRoom(meta.roomCode);
            const player = room && room.players.get(meta.playerId);
            if (player && teamRooms.paired(room.config.gameType) && (
                (player.accountUsername && player.accountUsername !== summary.usernameKey) ||
                [...room.players.values()].some(p => p !== player && p.accountUsername === summary.usernameKey))) {
              throw new RoomError("ACCOUNT_CHANGED", "请先离开原座位再切换账号");
            }
            if (player && !room.party) {
              player.accountUsername = summary.usernameKey;
              player.cosmetics = summary.cosmetics;
              broadcastRoom(room);
            }
          }
          sendJson(ws, "action_ack", { ok: true, authenticated: true, username: summary.username }, reqId);
          return;
        }

        if (type === "list_rooms") {
          const token = String(payload.authToken || meta.authToken || "").trim();
          const viewer = token && profileStore.getAccountSummaryByToken(token);
          sendJson(ws, "room_list", { rooms: roomManager.listRooms(viewer?.usernameKey) }, reqId);
          return;
        }

        if (type === "create_room") {
          handleLeaveOldRoom(meta);
          const token = String(payload.authToken || meta.authToken || "").trim();
          const accSummary = token ? profileStore.getAccountSummaryByToken(token) : null;
          if (accSummary) {
            meta.authToken = token;
            meta.accountUsername = accSummary.usernameKey;
          }
          const rawOwner = payload.tavernOwner
            ? String(payload.tavernOwner).trim().toLowerCase()
            : accSummary
              ? accSummary.usernameKey
              : null;
          const tavernSnapshot = !payload.party && rawOwner ? profileStore.getPublicTavern(rawOwner) : null;
          const createPayload = {
            ...payload,
            accountUsername: accSummary ? accSummary.usernameKey : null,
            cosmetics: accSummary ? accSummary.cosmetics : null,
            tavernOwner: tavernSnapshot ? rawOwner : null,
            tavernSnapshot,
          };
          const { room, player } = roomManager.createRoom(createPayload);
          meta.roomCode = room.roomCode;
          meta.playerId = player.playerId;

          log("info", "room_created", {
            roomCode: room.roomCode,
            hostId: player.playerId,
            gameType: room.config.gameType,
            ddzBidMode: room.config.ddzBidMode,
            walletMode: room.config.walletMode,
            maxSeats: room.config.maxSeats,
          });

          sendJson(
            ws,
            "room_joined",
            {
              roomCode: room.roomCode,
              playerId: player.playerId,
              seatIndex: player.seatIndex,
              reconnectToken: player.reconnectToken,
              reconnected: false,
              room: roomManager.serializeRoom(room),
            },
            reqId
          );
          return;
        }

        if (type === "join_room") {
          const targetCode = String(payload.roomCode || "").trim().toUpperCase();
          const isSameRoomReconnect =
            Boolean(payload.reconnectToken) && meta.roomCode === targetCode;
          if (!isSameRoomReconnect) {
            handleLeaveOldRoom(meta);
          }

          const token = String(payload.authToken || meta.authToken || "").trim();
          const accSummary = token ? profileStore.getAccountSummaryByToken(token) : null;
          if (accSummary) {
            meta.authToken = token;
            meta.accountUsername = accSummary.usernameKey;
          }

          const { room, player, reconnected } = roomManager.joinRoom({
            ...payload,
            accountUsername: accSummary ? accSummary.usernameKey : undefined,
            cosmetics: accSummary ? accSummary.cosmetics : undefined,
          });
          meta.roomCode = room.roomCode;
          meta.playerId = player.playerId;

          if (room.party) schedulePartyExpiry(room);
          if (reconnected) {
            kickDuplicateSocket(room.roomCode, player.playerId, ws);
            if (player.playerId === room.hostId) {
              clearHostTransferTimer(room.roomCode);
            }
          }

          sendJson(
            ws,
            "room_joined",
            {
              roomCode: room.roomCode,
              playerId: player.playerId,
              seatIndex: player.seatIndex,
              reconnectToken: player.reconnectToken,
              reconnected,
              room: roomManager.serializeRoom(room),
            },
            reqId
          );
          broadcastRoom(room);

          if (room.status === "playing" && room.engine) {
            const turnPlayer = roomManager.getCurrentTurnPlayer(room);
            const isPendingSimultaneous = roomManager
              .getPendingHumanPlayers(room)
              .some((p) => p.playerId === player.playerId);
            if (
              reconnected &&
              (room.party || (turnPlayer && turnPlayer.playerId === player.playerId) || isPendingSimultaneous ||
                (teamRooms.paired(room.config.gameType) && room.config.walletMode === "casual" && [...room.players.values()].filter(p => p.connected).length === 1))
            ) {
              // 重连正好轮到该玩家行动或待同步决策：取消断线托管倒计时，恢复常规倒计时
              syncAndBroadcastTable(room);
            } else {
              const view = roomManager.getGameView(room.roomCode, player.playerId);
              if (view) sendJson(ws, "game_state", view);
            }
          }
          return;
        }

        if (type === "leave_room") {
          handleLeaveOldRoom(meta);
          sendJson(ws, "action_ack", { ok: true }, reqId);
          return;
        }

        if (type === "update_room_config") {
          if (!meta.roomCode || !meta.playerId) {
            throw new RoomError("NOT_IN_ROOM", "请先创建或加入房间");
          }
          const prevRoom = roomManager.getRoom(meta.roomCode);
          const wasPlaying = Boolean(prevRoom && prevRoom.status === "playing");
          const prevWalletMode = prevRoom ? prevRoom.config.walletMode : "casual";
          const room = roomManager.updateRoomConfig(meta.roomCode, meta.playerId, payload);
          if (wasPlaying && room.status === "lobby") {
            clearAllRoomTimers(room.roomCode);
            releaseRoomLocks(room);
          }
          sendJson(ws, "action_ack", { ok: true }, reqId);
          broadcastRoom(room);
          if (prevWalletMode !== room.config.walletMode) {
            for (const [cws, cmeta] of clientMeta.entries()) {
              if (cmeta.roomCode === room.roomCode) {
                sendJson(cws, "wallet_mode_changed", { walletMode: room.config.walletMode });
              }
            }
          }
          return;
        }

        if (type === "switch_game") {
          if (!meta.roomCode || !meta.playerId) {
            throw new RoomError("NOT_IN_ROOM", "请先创建或加入房间");
          }
          const prevRoom = roomManager.getRoom(meta.roomCode);
          const wasPlaying = Boolean(prevRoom && prevRoom.status === "playing");
          const patch = { gameType: payload.gameType };
          if (payload.ddzBidMode !== undefined) {
            patch.ddzBidMode = payload.ddzBidMode;
          }
          if (payload.tuolajiMode !== undefined) {
            patch.tuolajiMode = payload.tuolajiMode;
          }
          const room = roomManager.updateRoomConfig(meta.roomCode, meta.playerId, patch);
          if (wasPlaying && room.status === "lobby") {
            clearAllRoomTimers(room.roomCode);
          }
          sendJson(ws, "action_ack", { ok: true }, reqId);
          broadcastRoom(room);
          return;
        }

        if (type === "return_to_lobby") {
          if (!meta.roomCode || !meta.playerId) {
            throw new RoomError("NOT_IN_ROOM", "请先创建或加入房间");
          }
          const room = roomManager.returnToLobby(meta.roomCode, meta.playerId);
          clearAllRoomTimers(room.roomCode);
          releaseRoomLocks(room);
          sendJson(ws, "action_ack", { ok: true }, reqId);
          broadcastRoom(room);
          return;
        }

        if (type === "toggle_ready") {
          if (!meta.roomCode || !meta.playerId) {
            throw new RoomError("NOT_IN_ROOM", "请先创建或加入房间");
          }
          const room = roomManager.toggleReady(meta.roomCode, meta.playerId, payload.ready);
          sendJson(ws, "action_ack", { ok: true }, reqId);
          broadcastRoom(room);
          return;
        }

        if (type === "send_emote") {
          if (!meta.roomCode || !meta.playerId) {
            throw new RoomError("NOT_IN_ROOM", "请先创建或加入房间");
          }
          const { room, emote } = roomManager.handleEmote(meta.roomCode, meta.playerId, payload);
          sendJson(ws, "action_ack", { ok: true }, reqId);
          broadcastEmote(room, emote);
          return;
        }

        if (type === "send_interaction") {
          if (!meta.roomCode || !meta.playerId) {
            throw new RoomError("NOT_IN_ROOM", "请先创建或加入房间");
          }
          const room = roomManager.getRoom(meta.roomCode);
          if (!room) throw new RoomError("ROOM_NOT_FOUND", "房间不存在");
          const token = String(payload.authToken || meta.authToken || "").trim();
          if (!token) throw new RoomError("AUTH_REQUIRED", "使用互动道具需先登录云账号");
          const res = profileStore.spendInteraction(token, payload.interactionId);
          const sender = room.players.get(meta.playerId);
          const fx = {
            id: crypto.randomUUID(),
            interactionId: res.item.id,
            icon: res.item.icon,
            name: res.item.name,
            text: res.item.text,
            fromPlayerId: meta.playerId,
            fromNickname: sender ? sender.nickname : "玩家",
            toSeat: payload.toSeat !== undefined ? Number(payload.toSeat) : -1,
            ts: Date.now(),
          };
          broadcastProfileByUsername(res.profile.username.toLowerCase(), res.profile);
          sendJson(ws, "action_ack", { ok: true }, reqId);
          broadcastInteraction(room, fx);
          return;
        }

        if (type === "start_game") {
          if (!meta.roomCode || !meta.playerId) {
            throw new RoomError("NOT_IN_ROOM", "请先创建或加入房间");
          }
          const targetRoom = roomManager.getRoom(meta.roomCode);
          const lockedNow = [];
          try {
            if (targetRoom && targetRoom.config.walletMode === "real") {
              for (const p of targetRoom.players.values()) {
                if (!p.accountUsername) {
                  throw new RoomError("AUTH_REQUIRED_FOR_GOLD_ROOM", `玩家「${p.nickname}」未登录云账号，无法开金币房`);
                }
                const cash = profileStore.getCoinsByUsername(p.accountUsername);
                const buyIn = Math.max(0, Math.min(targetRoom.config.startingChips, Math.round(cash || 0)));
                const minNeeded = targetRoom.config.gameType === "holdem" ? targetRoom.config.bigBlind : targetRoom.config.baseBet;
                if (buyIn < minNeeded) {
                  throw new RoomError("INSUFFICIENT_WALLET_COINS", `玩家「${p.nickname}」随身现金不足 $${minNeeded}，请从银行取款或切换娱乐房`);
                }
                const lockKey = `${targetRoom.roomCode}:${p.playerId}`;
                const lockRes = profileStore.lockTableChips(p.accountUsername, lockKey, buyIn, targetRoom.roomCode);
                targetRoom.tableLockKeys.set(p.playerId, lockKey);
                lockedNow.push({ username: p.accountUsername, playerId: p.playerId, lockKey, profile: lockRes.profile });
              }
            }
            const room = roomManager.startGame(meta.roomCode, meta.playerId, {
              getWalletCoins: (usernameKey) => {
                const human = Array.from(targetRoom.players.values()).find((hp) => hp.accountUsername === usernameKey);
                if (human && targetRoom.tableLockKeys.has(human.playerId)) {
                  const lockKey = targetRoom.tableLockKeys.get(human.playerId);
                  const acc = profileStore.getPublicProfile(usernameKey);
                  return acc && acc.tableLocks && acc.tableLocks[lockKey] ? acc.tableLocks[lockKey].amount : 0;
                }
                return profileStore.getCoinsByUsername(usernameKey);
              },
            });
            for (const entry of lockedNow) {
              broadcastProfileByUsername(entry.username, entry.profile);
            }
            clearHostTransferTimer(room.roomCode);
            sendJson(ws, "action_ack", { ok: true }, reqId);
            broadcastRoom(room);
            syncAndBroadcastTable(room);
            return;
          } catch (startErr) {
            // 任意环节失败立即回滚所有刚锁定的筹码
            for (const entry of lockedNow) {
              targetRoom.tableLockKeys.delete(entry.playerId);
              const refund = profileStore.releaseTableChips(entry.username, entry.lockKey);
              if (refund && refund.profile) broadcastProfileByUsername(entry.username, refund.profile);
            }
            throw startErr;
          }
        }

        if (type === "player_action") {
          if (!meta.roomCode || !meta.playerId) {
            throw new RoomError("NOT_IN_ROOM", "请先创建或加入房间");
          }
          const room = roomManager.submitAction(meta.roomCode, meta.playerId, payload);
          sendJson(ws, "action_ack", { ok: true }, reqId);
          const actLower = String(payload.action || "").toLowerCase();
          const isNonTurnLook =
            actLower === "look" &&
            (room.config.gameType === "zhajinhua" ||
              (room.config.gameType === "tuolaji" && room.config.tuolajiMode === "classic"));
          if (isNonTurnLook) {
            broadcastGameState(room);
          } else {
            syncAndBroadcastTable(room);
          }
          return;
        }

        if (type === "next_hand") {
          if (!meta.roomCode || !meta.playerId) {
            throw new RoomError("NOT_IN_ROOM", "请先创建或加入房间");
          }
          const room = roomManager.startNextHand(meta.roomCode, meta.playerId);
          if (room.party) broadcastRoom(room);
          clearHostTransferTimer(room.roomCode);
          sendJson(ws, "action_ack", { ok: true }, reqId);
          syncAndBroadcastTable(room);
          return;
        }

        if (type === "rebuy") {
          if (!meta.roomCode || !meta.playerId) {
            throw new RoomError("NOT_IN_ROOM", "请先创建或加入房间");
          }
          const existingRoom = roomManager.getRoom(meta.roomCode);
          let targetRebuy = null;
          if (existingRoom && existingRoom.config.walletMode === "real") {
            if (!existingRoom.engine || existingRoom.engine.state.phase !== "ended") {
              throw new RoomError("REBUY_ONLY_BETWEEN_HANDS", "金币房仅允许在局间补码");
            }
            const human = existingRoom.players.get(meta.playerId);
            if (!human || !human.accountUsername) {
              throw new RoomError("AUTH_REQUIRED_FOR_GOLD_ROOM", "未登录账号无法在金币房补码");
            }
            const lockKey = existingRoom.tableLockKeys.get(meta.playerId) || `${existingRoom.roomCode}:${meta.playerId}`;
            const currentInTable = Math.max(0, Math.round(Number(human.chips) || 0));
            const desiredAdd = Math.max(0, existingRoom.config.startingChips - currentInTable);
            const cash = profileStore.getCoinsByUsername(human.accountUsername) || 0;
            const actualAdd = Math.min(desiredAdd, Math.max(0, Math.round(cash)));
            if (actualAdd <= 0) {
              throw new RoomError("INSUFFICIENT_CASH", "随身现金不足以补码（可从银行取款）");
            }
            const rebuyRes = profileStore.rebuyTableChips(human.accountUsername, lockKey, actualAdd, existingRoom.roomCode);
            existingRoom.tableLockKeys.set(meta.playerId, lockKey);
            targetRebuy = rebuyRes.totalLocked;
            broadcastProfileByUsername(human.accountUsername, rebuyRes.profile);
          }
          const room = roomManager.rebuy(meta.roomCode, meta.playerId, targetRebuy);
          sendJson(ws, "action_ack", { ok: true }, reqId);
          broadcastRoom(room);
          broadcastGameState(room);
          return;
        }

        throw new RoomError("UNKNOWN_TYPE", `未知消息类型: ${type}`);
      } catch (err) {
        if (err instanceof RoomError) {
          sendJson(ws, "error", { code: err.code, message: err.message }, reqId);
        } else {
          log("error", "ws_handler_error", {
            type,
            message: err && err.message ? err.message : String(err),
          });
          sendJson(ws, "error", { code: "INTERNAL_ERROR", message: "服务端内部异常" }, reqId);
        }
      }
    });

    ws.on("close", () => {
      const meta = clientMeta.get(ws);
      clientMeta.delete(ws);
      if (!stopping && meta && meta.roomCode && meta.playerId) {
        const room = roomManager.markDisconnected(meta.roomCode, meta.playerId);
        if (!room) return;
        broadcastRoom(room);
        if (room.party) {
          syncAndBroadcastTable(room);
          schedulePartyExpiry(room);
          return;
        }
        if (teamRooms.paused(room)) {
          clearAllRoomTimers(room.roomCode);
          return;
        }

        if (room.status === "playing" && room.engine) {
          const turnPlayer = roomManager.getCurrentTurnPlayer(room);
          const isPendingSimultaneous = roomManager
            .getPendingHumanPlayers(room)
            .some((p) => p.playerId === meta.playerId);
          if (
            (turnPlayer && turnPlayer.playerId === meta.playerId) ||
            isPendingSimultaneous
          ) {
            // 当前行动玩家掉线：立即切换为断线宽限倒计时，防死锁
            syncAndBroadcastTable(room);
          } else if (room.engine.state.phase === "ended" && meta.playerId === room.hostId) {
            scheduleHostTransferIfNeeded(room);
          }
        } else if (room.status === "lobby" && meta.playerId === room.hostId) {
          scheduleHostTransferIfNeeded(room);
        }
      }
    });
  });

  function startMaintenanceIntervals() {
    if (wsHeartbeatIntervalMs > 0) {
      heartbeatTimer = setInterval(() => {
        for (const ws of wss.clients) {
          if (ws.isAlive === false) {
            log("info", "ws_heartbeat_terminate");
            ws.terminate();
            continue;
          }
          ws.isAlive = false;
          try {
            ws.ping();
          } catch {}
        }
      }, wsHeartbeatIntervalMs);
      heartbeatTimer.unref && heartbeatTimer.unref();
    }

    if (roomPruneIntervalMs > 0) {
      pruneTimer = setInterval(() => {
        const now = Date.now();
        for (const [code, room] of roomManager.rooms.entries()) {
          if (roomManager.expired(room, now)) {
            if (room.party) endParty(room, "房间长时间无操作");
            else releaseRoomLocks(room);
          }
        }
        const pruned = roomManager.pruneIdleRooms(now);
        if (pruned.length) saveRooms();
        for (const code of pruned) {
          clearAllRoomTimers(code);
          log("info", "room_pruned", { roomCode: code });
        }
      }, roomPruneIntervalMs);
      pruneTimer.unref && pruneTimer.unref();
    }
  }

  function stopMaintenanceIntervals() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (pruneTimer) {
      clearInterval(pruneTimer);
      pruneTimer = null;
    }
  }

  function start() {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        httpServer.removeListener("listening", onListening);
        reject(err);
      };
      const onListening = () => {
        httpServer.removeListener("error", onError);
        startMaintenanceIntervals();
        const address = httpServer.address();
        const lanInterfaces = getLanInterfaces().map((item) => ({
          ...item,
          url: `http://${item.address}:${address.port}`,
        }));
        const lanUrls = lanInterfaces.map((item) => item.url);
        const preferredUrls = lanInterfaces.filter((i) => !i.isVirtual).map((i) => i.url);
        if (options.port !== 0) {
          startUdpBeacon(address.port, preferredUrls.length > 0 ? preferredUrls : lanUrls);
        }
        resolve({
          port: address.port,
          host: address.address,
          lanUrls,
          lanInterfaces,
        });
      };
      httpServer.once("error", onError);
      httpServer.once("listening", onListening);
      httpServer.listen(port, host);
    });
  }

  function stop() {
    stopping = true;
    stopUdpBeacon();
    stopMaintenanceIntervals();
    for (const room of roomManager.rooms.values()) {
      releaseRoomLocks(room);
    }
    for (const map of [aiTimers, turnTimers, runoutTimers, hostTransferTimers, partyTimers]) {
      for (const timer of map.values()) {
        clearTimeout(timer);
      }
      map.clear();
    }
    return new Promise((resolve) => {
      for (const ws of wss.clients) {
        ws.terminate();
      }
      wss.close(() => {
        httpServer.close(() => resolve());
      });
    });
  }

  return { httpServer, wss, roomManager, profileStore, start, stop };
}

function openInBrowser(url) {
  const cmd =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

function checkExistingHealth(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        try {
          const json = JSON.parse(body);
          resolve(Boolean(json && json.service === "western-style-poker-lan"));
        } catch {
          resolve(false);
        }
      });
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function printBanner(port, lanInterfaces, alreadyRunning = false) {
  console.log("==================================================");
  console.log(
    alreadyRunning
      ? `  荒野小镖客 LAN Server v${config.SERVER_VERSION} 已在后台运行中`
      : `  荒野小镖客 LAN Server v${config.SERVER_VERSION} 已启动`
  );
  console.log(`  本机访问: http://127.0.0.1:${port}`);
  if (lanInterfaces.length > 0) {
    lanInterfaces.forEach((item) => {
      const tag = item.isVirtual ? "虚拟网卡" : "推荐/真实局域网";
      console.log(`  [${item.name} · ${tag}] ${item.url}`);
    });
  } else {
    console.log("  未检测到局域网 IPv4 地址，请检查 Wi-Fi / 热点连接");
  }
  console.log(`  健康检查: http://127.0.0.1:${port}/api/health`);
  console.log(`  房间列表: http://127.0.0.1:${port}/api/rooms`);
  console.log("  支持玩法: 德州扑克 / 斗地主(叫抢&叫分) / 明牌斗牛 / 炸金花 / 拖拉机(标准&梦幻) / 升级80分 · 保留 21 点");
  console.log("  支持人数: 2~8 人（斗地主固定3人 / 升级固定4人，可选空位补 AI）");
  console.log("  提示: 保持此窗口开启即可局域网联机，关闭窗口即停止服务");
  console.log("==================================================");
}

if (require.main === module) {
  const shouldOpen = process.argv.includes("--open");
  const targetPort = config.DEFAULT_PORT;
  const server = createLanServer({ port: targetPort });

  server
    .start()
    .then(({ port, lanInterfaces }) => {
      printBanner(port, lanInterfaces, false);
      if (shouldOpen) {
        openInBrowser(`http://127.0.0.1:${port}`);
      }
    })
    .catch(async (err) => {
      if (err && err.code === "EADDRINUSE") {
        const isOurs = await checkExistingHealth(targetPort);
        if (isOurs) {
          const lanInterfaces = getLanInterfaces().map((item) => ({
            ...item,
            url: `http://${item.address}:${targetPort}`,
          }));
          printBanner(targetPort, lanInterfaces, true);
          if (shouldOpen) {
            openInBrowser(`http://127.0.0.1:${targetPort}`);
          }
          process.exit(0);
        }
        console.error(
          `[ERROR] 端口 ${targetPort} 已被其他程序占用，可设置环境变量 PORT=3001 后重试。`
        );
      } else {
        console.error("[ERROR] 启动局域网服务失败:", err && err.message ? err.message : err);
      }
      process.exit(1);
    });
}

module.exports = { createLanServer, getLanInterfaces, getLanIPv4Addresses };
