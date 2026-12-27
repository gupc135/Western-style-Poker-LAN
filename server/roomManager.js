"use strict";

const crypto = require("crypto");
const party = require("./party");
const { HoldemEngine, EngineError } = require("../engine/holdemEngine");
const { DoudizhuEngine, decideDdzAI } = require("../engine/doudizhuEngine");
const { NiuNiuEngine, decideNiuNiuAI } = require("../engine/niuniuEngine");
const { ZhajinhuaEngine, decideZjhAI } = require("../engine/zhajinhuaEngine");
const { TuolajiEngine, decideTuolajiAI } = require("../engine/tuolajiEngine");
const { TractorEngine, decideTractorAI } = require("../engine/tractorEngine");
const { GuandanEngine, RuleError, suggest: suggestGuandan } = require("../web/js/games/guandanCore");
const { BridgeRoom } = require("./bridgeRoom");
const { ScriptRoom, isMahjong, isBluff, bluffModes, modes: mahjongModes } = require("./mahjongRoom");
const isThreeSeat = type => type === "doudizhu" || type === "mahstar";
const isFourSeat = type => type === "tractor" || (paired(type) && type!=="mahstar");
const { paired, persistent, retentionMs } = require("./guandanRooms");
const { AI_PROFILES, decideAIAction } = require("../engine/ai");
const {
  MIN_SEATS,
  MAX_SEATS,
  DEFAULT_TURN_TIMEOUT_SEC,
  MIN_TURN_TIMEOUT_SEC,
  MAX_TURN_TIMEOUT_SEC,
  EMOTE_COOLDOWN_MS,
  EMOTE_MAX_EMOJI_CHARS,
  EMOTE_MAX_TEXT_CHARS,
  EMPTY_ROOM_TTL_MS,
  IDLE_ROOM_TTL_MS,
  MAX_ROOMS,
} = require("./config");

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const VALID_GAME_TYPES = new Set(["holdem", "doudizhu", "niuniu", "zhajinhua", "tuolaji", "tractor", "guandan", "bridge", ...mahjongModes,...bluffModes]);
const VALID_DDZ_BID_MODES = new Set(["rob", "score"]);
const VALID_TUOLAJI_MODES = new Set(["dream", "classic"]);
const VALID_WALLET_MODES = new Set(["real", "casual"]);

const AI_ROSTER = AI_PROFILES;

class RoomError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function checkPartyConfig(payload, config) {
  if (!party.modes.includes(config.gameType)) throw new RoomError("PARTY_MODE", "聚会仅支持吹牛B纸牌、骰子和斗地主");
  if (config.walletMode !== "casual" || String(payload.walletMode || "casual").trim().toLowerCase() !== "casual")
    throw new RoomError("PARTY_CASUAL", "聚会只计桌分，不能使用金币");
}

function checkPartyReady(room, starting = false) {
  if (!room.party) return;
  if (party.waiting(room).length) throw new RoomError("PARTY_PAUSED", "有人断线，正在保座");
  if (starting && room.party.history.length >= party.maxHands)
    throw new RoomError("PARTY_FULL", "战报已满，请结束聚会后另开一场");
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function normalizeTurnTimeoutSec(value, fallback = DEFAULT_TURN_TIMEOUT_SEC) {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  const t = Math.trunc(n);
  if (t <= 0) return 0;
  return Math.max(MIN_TURN_TIMEOUT_SEC, Math.min(MAX_TURN_TIMEOUT_SEC, t));
}

function sanitizeNickname(raw, fallback = "牛仔") {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 16);
  return cleaned || fallback;
}

function sanitizeAvatar(raw, fallback = "🤠") {
  const str = String(raw ?? "").trim();
  if (!str) return fallback;
  return Array.from(str).slice(0, 2).join("");
}

function truncateChars(raw, maxChars, collapseSpaces = false) {
  let str = String(raw ?? "").trim();
  if (collapseSpaces) {
    str = str.replace(/\s+/g, " ");
  }
  return Array.from(str).slice(0, maxChars).join("");
}

function getAIProfileForSeat(seatIndex) {
  const idx = ((seatIndex % AI_ROSTER.length) + AI_ROSTER.length) % AI_ROSTER.length;
  return AI_ROSTER[idx];
}

function generateId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

function generateToken() {
  return crypto.randomBytes(16).toString("hex");
}

function generateRoomCode(existingCodes) {
  for (let attempt = 0; attempt < 64; attempt++) {
    let code = "";
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!existingCodes.has(code)) return code;
  }
  throw new RoomError("ROOM_CODE_EXHAUSTED", "无法分配房间号，请稍后重试");
}

class RoomManager {
  constructor(options = {}) {
    this.rooms = new Map();
    this.partyEnabled = options.partyEnabled ?? (process.env.PARTY_ENABLED !== "0");
    this.emptyRoomTtlMs =
      options.emptyRoomTtlMs !== undefined ? options.emptyRoomTtlMs : EMPTY_ROOM_TTL_MS;
    this.idleRoomTtlMs =
      options.idleRoomTtlMs !== undefined ? options.idleRoomTtlMs : IDLE_ROOM_TTL_MS;
    this.emoteCooldownMs =
      options.emoteCooldownMs !== undefined ? options.emoteCooldownMs : EMOTE_COOLDOWN_MS;
    this.maxRooms =
      options.maxRooms !== undefined ? Math.max(1, Number(options.maxRooms) || MAX_ROOMS) : MAX_ROOMS;
  }

  getStats() {
    let onlinePlayers = 0;
    for (const room of this.rooms.values()) {
      for (const p of room.players.values()) {
        if (p.connected) onlinePlayers += 1;
      }
    }
    return {
      roomCount: this.rooms.size,
      onlinePlayers,
    };
  }

  getRoom(roomCode) {
    if (!roomCode) return null;
    return this.rooms.get(String(roomCode).trim().toUpperCase()) || null;
  }

  listRooms(viewer = null) {
    const items = [];
    for (const room of this.rooms.values()) {
      if (room.party) continue; // 聚会仅凭房号加入
      const host = room.players.get(room.hostId);
      let totalSeated;
      if (room.status === "playing" && room.engine) {
        totalSeated = room.engine.state.players.filter((p) => !p.left).length;
      } else {
        const aiNeeded = room.config.fillWithAI
          ? Math.min(room.config.aiCount, Math.max(0, room.config.maxSeats - room.players.size))
          : 0;
        totalSeated = room.players.size + aiNeeded;
      }

      items.push({
        roomCode: room.roomCode,
        resumeSeat: !!viewer && paired(room.config.gameType) &&
          [...room.players.values()].some(p => !p.connected && p.accountUsername === viewer),
        hostNickname: host ? host.nickname : "房主",
        status: room.status,
        gameType: room.config.gameType,
        walletMode: room.config.walletMode || "casual",
        baseBet: room.config.baseBet,
        humanCount: room.players.size,
        totalSeated,
        maxSeats: room.config.maxSeats,
        smallBlind: room.config.smallBlind,
        bigBlind: room.config.bigBlind,
        fillWithAI: room.config.fillWithAI,
        _createdAt: room.createdAt,
      });
    }

    items.sort((a, b) => {
      if (a.status !== b.status) return a.status === "lobby" ? -1 : 1;
      return b._createdAt - a._createdAt;
    });

    return items.map(({ _createdAt, ...summary }) => summary);
  }

  normalizeConfig(input = {}, base = null, minRequiredSeats = MIN_SEATS) {
    const prev = base || {
      gameType: "holdem",
      ddzBidMode: "rob",
      tuolajiMode: "dream",
      walletMode: "casual",
      maxSeats: 6,
      smallBlind: 10,
      bigBlind: 20,
      baseBet: 10,
      startingChips: 1000,
      fillWithAI: false,
      aiCount: 0,
      turnTimeoutSec: DEFAULT_TURN_TIMEOUT_SEC,
    };

    const prevGameType = prev.gameType || "holdem";
    const gameType =
      input.gameType !== undefined && input.gameType !== null && input.gameType !== ""
        ? String(input.gameType).trim().toLowerCase()
        : prevGameType;
    if (!VALID_GAME_TYPES.has(gameType)) {
      throw new RoomError("INVALID_GAME_TYPE", `不支持的游戏类型: ${input.gameType}`);
    }

    const rawBidMode =
      input.ddzBidMode !== undefined && input.ddzBidMode !== null && input.ddzBidMode !== ""
        ? String(input.ddzBidMode).trim().toLowerCase()
        : "";
    const ddzBidMode = VALID_DDZ_BID_MODES.has(rawBidMode)
      ? rawBidMode
      : VALID_DDZ_BID_MODES.has(prev.ddzBidMode)
        ? prev.ddzBidMode
        : "rob";

    const rawTuolajiMode =
      input.tuolajiMode !== undefined && input.tuolajiMode !== null && input.tuolajiMode !== ""
        ? String(input.tuolajiMode).trim().toLowerCase()
        : "";
    const tuolajiMode = VALID_TUOLAJI_MODES.has(rawTuolajiMode)
      ? rawTuolajiMode
      : VALID_TUOLAJI_MODES.has(prev.tuolajiMode)
        ? prev.tuolajiMode
        : "dream";

    const rawWalletMode =
      input.walletMode !== undefined && input.walletMode !== null && input.walletMode !== ""
        ? String(input.walletMode).trim().toLowerCase()
        : "";
    if (gameType === "bridge" && rawWalletMode === "real") {
      throw new RoomError("BRIDGE_POINTS_ONLY", "桥牌按定约计分，请选择娱乐房");
    }
    if (isBluff(gameType) && rawWalletMode === "real") {
      throw new RoomError("BLUFF_POINTS_ONLY", "吹牛B只计桌分，请选择娱乐房");
    }
    if (isMahjong(gameType) && rawWalletMode === "real") {
      throw new RoomError("MAHJONG_POINTS_ONLY", "麻将按本桌积分结算，请选择娱乐房");
    }
    const walletMode = gameType === "bridge" || isMahjong(gameType) || isBluff(gameType) ? "casual" : VALID_WALLET_MODES.has(rawWalletMode)
      ? rawWalletMode
      : VALID_WALLET_MODES.has(prev.walletMode)
        ? prev.walletMode
        : "casual";

    const baseBet = clampInt(
      input.baseBet,
      1,
      10000,
      prev.baseBet !== undefined ? prev.baseBet : 10
    );
    const smallBlind = clampInt(input.smallBlind, 1, 10000, prev.smallBlind);
    const bigBlind = clampInt(
      input.bigBlind,
      smallBlind,
      smallBlind * 50,
      Math.max(smallBlind, prev.bigBlind)
    );
    const minStarting =
      gameType === "holdem"
        ? bigBlind * 2
        : isThreeSeat(gameType) || isFourSeat(gameType)
          ? baseBet * 6
          : baseBet * 5;
    const startingChips = clampInt(
      input.startingChips,
      minStarting,
      1000000,
      Math.max(minStarting, prev.startingChips)
    );
    const turnTimeoutSec = normalizeTurnTimeoutSec(
      input.turnTimeoutSec,
      prev.turnTimeoutSec !== undefined ? prev.turnTimeoutSec : DEFAULT_TURN_TIMEOUT_SEC
    );

    let maxSeats;
    let fillWithAI;
    let aiCount;

    if (isThreeSeat(gameType)) {
      if (minRequiredSeats > 3) {
        throw new RoomError(
          "TOO_MANY_HUMANS_FOR_DDZ",
          `三人桌最多支持 3 名真人，当前已有 ${minRequiredSeats} 名真人`
        );
      }
      maxSeats = 3;
      fillWithAI = minRequiredSeats < 3;
      aiCount = Math.max(0, 3 - minRequiredSeats);
    } else if (isFourSeat(gameType)) {
      if (minRequiredSeats > 4) {
        throw new RoomError(
          "TOO_MANY_HUMANS_FOR_" + gameType.toUpperCase(),
          `四人桌最多支持 4 名真人，当前已有 ${minRequiredSeats} 名真人`
        );
      }
      maxSeats = 4;
      fillWithAI = minRequiredSeats < 4;
      aiCount = Math.max(0, 4 - minRequiredSeats);
    } else {
      const switchingFromFixed =
        (isThreeSeat(prevGameType) || isFourSeat(prevGameType)) &&
        input.maxSeats === undefined;
      maxSeats = switchingFromFixed
        ? clampInt(Math.max(6, minRequiredSeats), MIN_SEATS, MAX_SEATS, 6)
        : clampInt(input.maxSeats, MIN_SEATS, MAX_SEATS, prev.maxSeats);
      if (maxSeats < minRequiredSeats) {
        throw new RoomError(
          "SEATS_OCCUPIED",
          `当前已有 ${minRequiredSeats} 名真人玩家在座，最大座位数不能小于 ${minRequiredSeats}`
        );
      }

      fillWithAI =
        typeof input.fillWithAI === "boolean" ? input.fillWithAI : prev.fillWithAI;

      const maxAIAllowed = Math.max(0, maxSeats - Math.max(1, minRequiredSeats));
      const desiredAI =
        input.aiCount !== undefined
          ? clampInt(input.aiCount, 0, maxAIAllowed, prev.aiCount)
          : clampInt(prev.aiCount, 0, maxAIAllowed, 0);
      aiCount = fillWithAI ? desiredAI : 0;
    }

    return {
      gameType,
      ddzBidMode,
      tuolajiMode,
      walletMode,
      maxSeats,
      smallBlind,
      bigBlind,
      baseBet,
      startingChips,
      fillWithAI,
      aiCount,
      turnTimeoutSec,
    };
  }

  findFreeSeat(room) {
    const occupied = new Set();
    for (const p of room.players.values()) {
      occupied.add(p.seatIndex);
    }
    for (let i = 0; i < room.config.maxSeats; i++) {
      if (!occupied.has(i)) return i;
    }
    return -1;
  }

  createRoom(payload = {}) {
    if (this.rooms.size >= this.maxRooms) {
      throw new RoomError("ROOM_LIMIT_REACHED", `当前服务器房间数已达上限（${this.maxRooms}），请加入现有房间或稍后再试`);
    }
    const roomCode = generateRoomCode(this.rooms);
    const config = this.normalizeConfig(payload, null, 1);
    if (payload.party === true) {
      if (!this.partyEnabled || payload.partyVersion !== 1) throw new RoomError("PARTY_DISABLED", "当前版本未开放聚会房");
      checkPartyConfig(payload, config);
    }
    const now = Date.now();

    const rawWalletMode = String(payload.walletMode || "casual").toLowerCase();
    if (rawWalletMode === "real" && !payload.accountUsername) {
      throw new RoomError("AUTH_REQUIRED_FOR_GOLD_ROOM", "金币房需要登录云账号才能创建");
    }

    const host = {
      playerId: generateId("p"),
      reconnectToken: generateToken(),
      seatIndex: 0,
      nickname: sanitizeNickname(payload.nickname, "房主"),
      avatar: sanitizeAvatar(payload.avatar, "🤠"),
      accountUsername: payload.accountUsername ? String(payload.accountUsername).trim().toLowerCase() : null,
      cosmetics: payload.cosmetics && typeof payload.cosmetics === "object"
        ? {
            avatarFrame: payload.cosmetics.avatarFrame || "none",
            title: payload.cosmetics.title || "none",
            titleText: payload.cosmetics.titleText || "",
          }
        : { avatarFrame: "none", title: "none", titleText: "" },
      isAI: false,
      ready: true,
      connected: true,
      chips: config.startingChips,
      lastEmoteTs: 0,
    };

    const tavernOwner = payload.tavernOwner
      ? String(payload.tavernOwner).trim().toLowerCase()
      : null;

    const room = {
      roomCode,
      status: "lobby", // lobby | playing
      hostId: host.playerId,
      tavernOwner,
      tavernSnapshot: payload.tavernSnapshot || null,
      createdAt: now,
      lastActivityAt: now,
      turnDeadlineTs: null,
      _deadlinePhaseKey: null,
      handStartChips: {},
      currentHandUid: null,
      settledHandUids: new Set(),
      tableLockKeys: new Map(), // playerId -> lockKey
      config,
      players: new Map([[host.playerId, host]]),
      engine: null,
    };

    if (payload.party === true) {
      room.party = party.create();
      room.tavernOwner = room.tavernSnapshot = null;
      party.refresh(room, true);
    }
    this.rooms.set(roomCode, room);
    return { room, player: host };
  }

  joinRoom(payload = {}) {
    const room = this.getRoom(payload.roomCode);
    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "房间不存在或已解散");
    }

    if (payload.partyId && payload.partyId !== room.party?.id)
      throw new RoomError("PARTY_EXPIRED", "上次聚会已结束，不能用原凭据进入新房间");

    // accountUsername comes from the verified session in the WebSocket handler.
    if (room.party) {
      if (payload.partyVersion !== 1) throw new RoomError("PARTY_VERSION", "请升级客户端后再加入聚会");
      const seats = [...room.players.values()];
      const old = seats.find(p => p.reconnectToken === payload.reconnectToken);
      if (payload.reconnectToken && (!old || (!old.connected && old.holdUntil < Date.now())))
        throw new RoomError("PARTY_EXPIRED", "聚会座位已失效，请重新输入房号加入");
      if (old && old.accountUsername !== (payload.accountUsername || null))
        throw new RoomError("ACCOUNT_CHANGED", "请用入座时的身份重连");
      if (!old && payload.accountUsername && seats.some(p => p.accountUsername === payload.accountUsername))
        throw new RoomError("ALREADY_SEATED", "请在原设备重连聚会");
    } else if (paired(room.config.gameType) && payload.accountUsername) {
      const seat = [...room.players.values()].find(p => p.accountUsername === payload.accountUsername);
      if (seat && seat.reconnectToken !== payload.reconnectToken) {
        if (seat.connected) throw new RoomError("ALREADY_SEATED", "该账号已在此桌，请先断开另一台设备");
        seat.reconnectToken = generateToken();
        payload = { ...payload, reconnectToken: seat.reconnectToken };
      }
    }
    // 断线重连优先：通过 reconnectToken 精确找回原座位
    if (payload.reconnectToken) {
      for (const existing of room.players.values()) {
        if (existing.reconnectToken === payload.reconnectToken) {
          if (paired(room.config.gameType) && existing.accountUsername &&
              existing.accountUsername !== payload.accountUsername) {
            throw new RoomError("ACCOUNT_CHANGED", "请用入座时的账号重连");
          }
          existing.connected = true;
          if (room.party) {
            delete existing.holdUntil;
            this.transferHostIfOffline(room.roomCode);
            party.refresh(room);
          }
          if (payload.nickname) {
            existing.nickname = sanitizeNickname(payload.nickname, existing.nickname);
          }
          if (payload.avatar) {
            existing.avatar = sanitizeAvatar(payload.avatar, existing.avatar);
          }
          if (payload.accountUsername) {
            existing.accountUsername = String(payload.accountUsername).trim().toLowerCase();
          }
          if (payload.cosmetics && typeof payload.cosmetics === "object") {
            existing.cosmetics = {
              avatarFrame: payload.cosmetics.avatarFrame || "none",
              title: payload.cosmetics.title || "none",
              titleText: payload.cosmetics.titleText || "",
            };
          }
          room.lastActivityAt = Date.now();
          return { room, player: existing, reconnected: true };
        }
      }
    }

    if (room.status !== "lobby") {
      throw new RoomError("GAME_IN_PROGRESS", "该房间牌局已开始，请等待本局结束或使用重连凭证");
    }

    if (room.config.walletMode === "real" && !payload.accountUsername) {
      throw new RoomError("AUTH_REQUIRED_FOR_GOLD_ROOM", "该房间为金币房，请先登录云账号后再入座");
    }

    const freeSeat = this.findFreeSeat(room);
    if (freeSeat < 0) {
      throw new RoomError("ROOM_FULL", `房间已满（上限 ${room.config.maxSeats} 人）`);
    }

    const player = {
      playerId: generateId("p"),
      reconnectToken: generateToken(),
      seatIndex: freeSeat,
      nickname: sanitizeNickname(payload.nickname, `玩家${freeSeat + 1}`),
      avatar: sanitizeAvatar(payload.avatar, "🃏"),
      accountUsername: payload.accountUsername ? String(payload.accountUsername).trim().toLowerCase() : null,
      cosmetics: payload.cosmetics && typeof payload.cosmetics === "object"
        ? {
            avatarFrame: payload.cosmetics.avatarFrame || "none",
            title: payload.cosmetics.title || "none",
            titleText: payload.cosmetics.titleText || "",
          }
        : { avatarFrame: "none", title: "none", titleText: "" },
      isAI: false,
      ready: false,
      connected: true,
      chips: room.config.startingChips,
      lastEmoteTs: 0,
    };

    room.players.set(player.playerId, player);
    if (room.party) this.transferHostIfOffline(room.roomCode);
    party.refresh(room, true);

    // 若新真人加入后导致 AI 补位超过空余座位数，自动收缩 aiCount；固定座位数游戏精确补齐
    if (isThreeSeat(room.config.gameType)) {
      const neededAI = Math.max(0, 3 - room.players.size);
      room.config.fillWithAI = neededAI > 0;
      room.config.aiCount = neededAI;
    } else if (isFourSeat(room.config.gameType)) {
      const neededAI = Math.max(0, 4 - room.players.size);
      room.config.fillWithAI = neededAI > 0;
      room.config.aiCount = neededAI;
    } else {
      const remainingSlots = Math.max(0, room.config.maxSeats - room.players.size);
      if (room.config.aiCount > remainingSlots) {
        room.config.aiCount = remainingSlots;
      }
    }

    room.lastActivityAt = Date.now();
    return { room, player, reconnected: false };
  }

  updateRoomConfig(roomCode, playerId, patch = {}) {
    const room = this.getRoom(roomCode);
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "房间不存在");
    if (room.hostId !== playerId) {
      throw new RoomError("NOT_HOST", "只有房主可以修改房间配置");
    }
    const canModify =
      room.status === "lobby" ||
      (room.status === "playing" && room.engine && room.engine.state.phase === "ended");
    if (!canModify) {
      throw new RoomError("GAME_IN_PROGRESS", "牌局进行中无法修改房间配置");
    }

    const humanCount = room.players.size;
    const prevWalletMode = room.config.walletMode || "casual";
    checkPartyReady(room);
    const nextConfig = this.normalizeConfig(patch, room.config, humanCount);
    if (room.party) {
      checkPartyConfig(patch, nextConfig);
      party.finish(room);
    }

    if (nextConfig.walletMode === "real") {
      for (const p of room.players.values()) {
        if (!p.accountUsername) {
          throw new RoomError(
            "AUTH_REQUIRED_FOR_GOLD_ROOM",
            `玩家「${p.nickname}」尚未登录云账号，无法切换为金币房`
          );
        }
      }
    }

    const walletModeChanged = prevWalletMode !== nextConfig.walletMode;
    const transitioningFromEnded = room.status === "playing";
    if (transitioningFromEnded) {
      room.status = "lobby";
      room.engine = null;
      room.turnDeadlineTs = null;
      room._deadlinePhaseKey = null;
    }

    room.config = nextConfig;

    // 缩容或修改配置时按原座位顺序重排所有真人座位为 0..humanCount-1，彻底杜绝撞座
    const orderedHumans = Array.from(room.players.values()).sort(
      (a, b) => a.seatIndex - b.seatIndex
    );
    orderedHumans.forEach((p, idx) => {
      p.seatIndex = idx;
      p.chips = nextConfig.startingChips;
      if (walletModeChanged && p.playerId !== room.hostId) {
        p.ready = false;
      } else if (transitioningFromEnded && !walletModeChanged) {
        p.ready = true;
      }
    });

    party.refresh(room, true);
    room.lastActivityAt = Date.now();
    return room;
  }

  returnToLobby(roomCode, playerId) {
    const room = this.getRoom(roomCode);
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "房间不存在");
    if (room.hostId !== playerId) {
      throw new RoomError("NOT_HOST", "只有房主可以返回大厅");
    }

    if (room.party && room.engine && room.engine.state.phase !== "ended" && room.party.hand)
      throw new RoomError("GAME_IN_PROGRESS", "本局未结束，暂时无法返回大厅");
    party.finish(room);
    room.status = "lobby";
    room.engine = null;
    room.turnDeadlineTs = null;
    room._deadlinePhaseKey = null;

    const orderedHumans = Array.from(room.players.values()).sort(
      (a, b) => a.seatIndex - b.seatIndex
    );
    orderedHumans.forEach((p, idx) => {
      p.seatIndex = idx;
      p.ready = true;
    });

    if (isThreeSeat(room.config.gameType)) {
      const neededAI = Math.max(0, 3 - room.players.size);
      room.config.maxSeats = 3;
      room.config.fillWithAI = neededAI > 0;
      room.config.aiCount = neededAI;
    } else if (isFourSeat(room.config.gameType)) {
      const neededAI = Math.max(0, 4 - room.players.size);
      room.config.maxSeats = 4;
      room.config.fillWithAI = neededAI > 0;
      room.config.aiCount = neededAI;
    }

    party.refresh(room, true);
    room.lastActivityAt = Date.now();
    return room;
  }

  toggleReady(roomCode, playerId, explicitReady) {
    const room = this.getRoom(roomCode);
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "房间不存在");
    const player = room.players.get(playerId);
    if (!player) throw new RoomError("PLAYER_NOT_IN_ROOM", "你不在该房间中");
    if (room.status !== "lobby") {
      throw new RoomError("GAME_IN_PROGRESS", "牌局进行中无需切换准备状态");
    }

    player.ready = typeof explicitReady === "boolean" ? explicitReady : !player.ready;
    room.lastActivityAt = Date.now();
    return room;
  }

  handleEmote(roomCode, playerId, payload = {}) {
    const room = this.getRoom(roomCode);
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "房间不存在");
    const player = room.players.get(playerId);
    if (!player) throw new RoomError("PLAYER_NOT_IN_ROOM", "你不在该房间中");

    const emoji = truncateChars(payload.emoji, EMOTE_MAX_EMOJI_CHARS, false);
    const text = truncateChars(payload.text, EMOTE_MAX_TEXT_CHARS, true);
    if (!emoji && !text) {
      throw new RoomError("INVALID_EMOTE", "表情或快捷短语不能为空");
    }

    const now = Date.now();
    if (player.lastEmoteTs && now - player.lastEmoteTs < this.emoteCooldownMs) {
      throw new RoomError("EMOTE_COOLDOWN", "表情发送过于频繁，请稍后再试");
    }

    player.lastEmoteTs = now;
    room.lastActivityAt = now;
    return {
      room,
      emote: {
        playerId: player.playerId,
        seatIndex: player.seatIndex,
        nickname: player.nickname,
        emoji,
        text,
        ts: now,
      },
    };
  }

  markDisconnected(roomCode, playerId) {
    const room = this.getRoom(roomCode);
    if (!room) return null;
    const player = room.players.get(playerId);
    if (!player) return null;
    if (room.party && !player.connected) return room;
    player.connected = false;
    if (room.party) {
      player.holdUntil = Date.now() + party.holdMs;
      this.transferHostIfOffline(roomCode);
      party.refresh(room);
    }
    room.lastActivityAt = Date.now();
    return room;
  }

  transferHostIfOffline(roomCode) {
    const room = this.getRoom(roomCode);
    if (!room) return null;
    const currentHost = room.players.get(room.hostId);
    if (currentHost && currentHost.connected) return null;

    const onlineCandidates = Array.from(room.players.values())
      .filter((p) => p.connected && p.playerId !== room.hostId)
      .sort((a, b) => a.seatIndex - b.seatIndex);

    if (onlineCandidates.length === 0) return null;

    const previousHostId = room.hostId;
    const nextHost = onlineCandidates[0];
    room.hostId = nextHost.playerId;
    nextHost.ready = true;
    room.lastActivityAt = Date.now();
    return { room, previousHostId, newHost: nextHost };
  }

  expirePartySeats(room, now = Date.now()) {
    let changed = false;
    for (const p of party.waiting(room)) {
      if (now <= p.holdUntil) continue;
      this.leaveRoom(room.roomCode, p.playerId, "断线超过 3 分钟");
      changed = true;
    }
    return changed;
  }

  leaveRoom(roomCode, playerId, reason = "玩家主动退出") {
    const room = this.getRoom(roomCode);
    if (!room) return null;
    if (room.party && room.players.has(playerId)) party.finish(room, reason);
    const existed = room.players.delete(playerId);
    if (!existed) return null;

    if (room.status === "playing" && room.engine) {
      if (!room.party) room.engine.markPlayerLeft(playerId);
      this.syncChipsFromEngine(room);
    }

    if (room.players.size === 0) {
      this.rooms.delete(room.roomCode);
      return null;
    }

    // 房主离场优先顺延给在线且座位号最小的真人
    if (room.hostId === playerId) {
      const remaining = Array.from(room.players.values()).sort((a, b) => {
        if (a.connected !== b.connected) return a.connected ? -1 : 1;
        return a.seatIndex - b.seatIndex;
      });
      const nextHost = remaining[0];
      room.hostId = nextHost.playerId;
      nextHost.ready = true;
    }

    if (room.party) return this.returnToLobby(roomCode, room.hostId);

    // 固定座位游戏在大厅有人离开时自动补齐 AI
    if (room.status === "lobby" && isThreeSeat(room.config.gameType)) {
      const neededAI = Math.max(0, 3 - room.players.size);
      room.config.fillWithAI = neededAI > 0;
      room.config.aiCount = neededAI;
    } else if (room.status === "lobby" && isFourSeat(room.config.gameType)) {
      const neededAI = Math.max(0, 4 - room.players.size);
      room.config.fillWithAI = neededAI > 0;
      room.config.aiCount = neededAI;
    }

    room.lastActivityAt = Date.now();
    return room;
  }

  expired(room, now) {
    if (room.party && party.waiting(room).length) return false;
    const idle = now - room.lastActivityAt;
    if ([...room.players.values()].some(p => p.connected)) return idle >= this.idleRoomTtlMs;
    return idle >= (persistent(room) ? retentionMs : Math.min(this.emptyRoomTtlMs, this.idleRoomTtlMs));
  }

  pruneIdleRooms(now = Date.now()) {
    const pruned = [];
    for (const [roomCode, room] of this.rooms.entries()) {
      if (room.players.size === 0) {
        this.rooms.delete(roomCode);
        pruned.push(roomCode);
        continue;
      }
      if (this.expired(room, now)) {
        this.rooms.delete(roomCode);
        pruned.push(roomCode);
      }
    }
    return pruned;
  }

  serializeRoom(room) {
    const seats = [];
    const humansBySeat = new Map();
    for (const p of room.players.values()) {
      humansBySeat.set(p.seatIndex, p);
    }

    const aiNeeded = room.config.fillWithAI
      ? Math.min(room.config.aiCount, Math.max(0, room.config.maxSeats - room.players.size))
      : 0;

    let aiAssigned = 0;
    for (let seatIndex = 0; seatIndex < room.config.maxSeats; seatIndex++) {
      const human = humansBySeat.get(seatIndex);
      if (human) {
        seats.push({
          seatIndex,
          playerId: human.playerId,
          nickname: human.nickname,
          avatar: human.avatar,
          accountUsername: room.party ? null : human.accountUsername || null,
          ...(room.party ? { member: human.partyMember } : {}),
          cosmetics: human.cosmetics || { avatarFrame: "none", title: "none", titleText: "" },
          isAI: false,
          isHost: human.playerId === room.hostId,
          ready: human.ready,
          connected: human.connected,
          chips: human.chips,
        });
      } else if (aiAssigned < aiNeeded) {
        const aiProfile = getAIProfileForSeat(seatIndex);
        seats.push({
          seatIndex,
          playerId: `ai_${seatIndex}`,
          nickname: `${aiProfile.name} (AI)`,
          avatar: aiProfile.avatar,
          isAI: true,
          isHost: false,
          ready: true,
          connected: true,
          chips: room.config.startingChips,
        });
        aiAssigned += 1;
      }
    }

    const allHumansReady = Array.from(room.players.values()).every((p) => p.ready && (!room.party || p.connected));
    const canStart =
      isThreeSeat(room.config.gameType)
        ? seats.length === 3 && allHumansReady
        : isFourSeat(room.config.gameType)
          ? seats.length === 4 && allHumansReady
          : seats.length >= MIN_SEATS && seats.length <= MAX_SEATS && allHumansReady;

    return {
      roomCode: room.roomCode,
      status: room.status,
      hostId: room.hostId,
      tavernOwner: room.tavernOwner || null,
      tavern: room.tavernSnapshot || null,
      config: { ...room.config },
      ...(room.party ? { party: party.snapshot(room) } : {}),
      humanCount: room.players.size,
      totalSeated: seats.length,
      canStart,
      seats,
    };
  }

  syncChipsFromEngine(room) {
    if (!room || !room.engine) return;
    for (const ep of room.engine.state.players) {
      if (!ep.isAI) {
        const hp = room.players.get(ep.playerId);
        if (hp) hp.chips = ep.chips;
      }
    }
  }

  startGame(roomCode, playerId, options = {}) {
    const room = this.getRoom(roomCode);
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "房间不存在");
    if (room.hostId !== playerId) {
      throw new RoomError("NOT_HOST", "只有房主可以开始牌局");
    }
    if (room.status !== "lobby") {
      throw new RoomError("GAME_IN_PROGRESS", "牌局已经开始");
    }

    checkPartyReady(room, true);
    const serialized = this.serializeRoom(room);
    if (isThreeSeat(room.config.gameType)) {
      if (serialized.totalSeated !== 3) {
        throw new RoomError("NOT_ENOUGH_PLAYERS", "三人桌需要恰好 3 名玩家（含 AI 补位）才能开局");
      }
    } else if (isFourSeat(room.config.gameType)) {
      if (serialized.totalSeated !== 4) {
        throw new RoomError("NOT_ENOUGH_PLAYERS", "四人桌需要恰好 4 名玩家（含 AI 补位）才能开局");
      }
    } else if (serialized.totalSeated < MIN_SEATS) {
      throw new RoomError("NOT_ENOUGH_PLAYERS", "至少需要 2 名玩家（含可选 AI 补位）才能开局");
    }
    if (!serialized.canStart) {
      throw new RoomError("PLAYERS_NOT_READY", "尚有玩家未准备");
    }

    const getWalletCoins = typeof options.getWalletCoins === "function" ? options.getWalletCoins : null;
    const isRealWallet = room.config.walletMode === "real";

    if (isRealWallet) {
      for (const seat of serialized.seats) {
        if (!seat.isAI && !seat.accountUsername) {
          throw new RoomError(
            "AUTH_REQUIRED_FOR_GOLD_ROOM",
            `玩家「${seat.nickname}」未登录云账号，无法开始金币房牌局`
          );
        }
      }
    }

    const enginePlayers = serialized.seats.map((seat) => {
      let seatChips = room.config.startingChips;
      if (!seat.isAI && isRealWallet && seat.accountUsername && getWalletCoins) {
        const walletCoins = getWalletCoins(seat.accountUsername);
        if (typeof walletCoins === "number" && Number.isFinite(walletCoins)) {
          seatChips = Math.max(0, Math.min(room.config.startingChips, Math.round(walletCoins)));
          const minNeeded =
            room.config.gameType === "holdem" ? room.config.bigBlind : room.config.baseBet;
          if (seatChips < minNeeded) {
            throw new RoomError(
              "INSUFFICIENT_WALLET_COINS",
              `玩家「${seat.nickname}」随身现金不足（需至少 $${minNeeded}），请从银行取款、抢劫、领救济或切换娱乐房`
            );
          }
        }
      }
      return {
        playerId: seat.playerId,
        seatIndex: seat.seatIndex,
        nickname: seat.nickname,
        avatar: seat.avatar,
        isAI: seat.isAI,
        chips: seatChips,
        aiProfile: seat.isAI ? getAIProfileForSeat(seat.seatIndex) : null,
      };
    });

    // 关键修复：在调用 engine.startHand()（扣盲注/底注）之前精确记录每人本手起始筹码与唯一牌局标识
    const preHandChips = {};
    for (const ep of enginePlayers) {
      preHandChips[ep.playerId] = Number(ep.chips) || 0;
    }
    const nextHandUid = `${room.roomCode}:${crypto.randomUUID()}`;

    try {
      if (room.config.gameType === "doudizhu") {
        room.engine = new DoudizhuEngine({
          baseBet: room.config.baseBet,
          startingChips: room.config.startingChips,
          turnTimeoutSec: room.config.turnTimeoutSec,
          ddzBidMode: room.config.ddzBidMode,
          players: enginePlayers,
        });
      } else if (room.config.gameType === "niuniu") {
        room.engine = new NiuNiuEngine({
          baseBet: room.config.baseBet,
          startingChips: room.config.startingChips,
          turnTimeoutSec: room.config.turnTimeoutSec,
          players: enginePlayers,
        });
      } else if (room.config.gameType === "zhajinhua") {
        room.engine = new ZhajinhuaEngine({
          baseBet: room.config.baseBet,
          startingChips: room.config.startingChips,
          turnTimeoutSec: room.config.turnTimeoutSec,
          players: enginePlayers,
        });
      } else if (room.config.gameType === "tuolaji") {
        room.engine = new TuolajiEngine({
          tuolajiMode: room.config.tuolajiMode,
          baseBet: room.config.baseBet,
          startingChips: room.config.startingChips,
          turnTimeoutSec: room.config.turnTimeoutSec,
          players: enginePlayers,
        });
      } else if (isMahjong(room.config.gameType) || isBluff(room.config.gameType)) {
        room.engine = new ScriptRoom(room.config.gameType,enginePlayers);
      } else if (room.config.gameType === "bridge") {
        room.engine = new BridgeRoom({players:enginePlayers});
      } else if (room.config.gameType === "guandan") {
        room.engine = new GuandanEngine({
          players: enginePlayers, baseBet: room.config.baseBet, startingChips: room.config.startingChips,
        });
      } else if (room.config.gameType === "tractor") {
        room.engine = new TractorEngine({
          baseBet: room.config.baseBet,
          startingChips: room.config.startingChips,
          turnTimeoutSec: room.config.turnTimeoutSec,
          players: enginePlayers,
        });
      } else {
        room.engine = new HoldemEngine({
          smallBlind: room.config.smallBlind,
          bigBlind: room.config.bigBlind,
          startingChips: room.config.startingChips,
          turnTimeoutSec: room.config.turnTimeoutSec,
          players: enginePlayers,
        });
      }
      room.engine.startHand();
    } catch (err) {
      room.engine = null;
      if (err instanceof EngineError || err instanceof RuleError) {
        throw new RoomError(err.code, err.message);
      }
      throw err;
    }

    room.handStartChips = preHandChips;
    room.currentHandUid = nextHandUid;
    party.begin(room);
    room.status = "playing";
    room._deadlinePhaseKey = null;
    room.lastActivityAt = Date.now();
    this.syncChipsFromEngine(room);
    return room;
  }

  submitAction(roomCode, playerId, actionOrPayload, raiseTo) {
    const room = this.getRoom(roomCode);
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "房间不存在");
    if (room.status !== "playing" || !room.engine) {
      throw new RoomError("GAME_NOT_STARTED", "牌局尚未开始");
    }

    checkPartyReady(room);
    const isPayloadObj =
      actionOrPayload !== null && typeof actionOrPayload === "object";
    const action = isPayloadObj ? actionOrPayload.action : actionOrPayload;

    try {
      if (room.config.gameType === "holdem") {
        const targetRaise = isPayloadObj ? actionOrPayload.raiseTo : raiseTo;
        room.engine.applyAction(playerId, action, targetRaise);
      } else {
        const arg = isPayloadObj ? actionOrPayload : raiseTo;
        room.engine.applyAction(playerId, action, arg);
      }
    } catch (err) {
      if (err instanceof EngineError || err instanceof RuleError) {
        throw new RoomError(err.code, err.message);
      }
      throw err;
    }

    room.lastActivityAt = Date.now();
    this.syncChipsFromEngine(room);
    return room;
  }

  getPendingAIPlayers(room) {
    if (!room || room.status !== "playing" || !room.engine) return [];
    if (typeof room.engine.getPendingAIPlayers === "function") {
      return room.engine.getPendingAIPlayers();
    }
    return [];
  }

  getPendingHumanPlayers(room) {
    if (!room || room.status !== "playing" || !room.engine) return [];
    if (typeof room.engine.getPendingHumanPlayers === "function") {
      return room.engine.getPendingHumanPlayers();
    }
    return [];
  }

  autoActCurrentTurn(roomCode, reason = "timeout", onlyPlayerIds = null) {
    const room = this.getRoom(roomCode);
    if (!room || room.status !== "playing" || !room.engine) return null;

    if (party.waiting(room).length) return null;
    const isSimultaneous =
      room.config.gameType === "niuniu" ||
      (typeof room.engine.isSimultaneousPhase === "function" &&
        room.engine.isSimultaneousPhase());

    if (isSimultaneous) {
      const acted = room.engine.autoActPendingHumans(reason, onlyPlayerIds);
      if (!acted || acted.length === 0) return null;
      room.lastActivityAt = Date.now();
      this.syncChipsFromEngine(room);
      return {
        room,
        player: acted[0].player,
        action: acted[0].action,
        label: acted[0].label,
        acted,
      };
    }

    const turnPlayer = this.getCurrentTurnPlayer(room);
    if (!turnPlayer || turnPlayer.isAI) return null;

    const legal = room.engine.getLegalActions(turnPlayer.playerId);
    if (!legal.isMyTurn) return null;

    if (room.config.gameType === "doudizhu") {
      let action;
      let label;
      if (legal.phase === "bidding") {
        action = "bid";
        const isRobSub = legal.bidSubPhase === "rob";
        label = isRobSub
          ? reason === "disconnect"
            ? "断线不抢"
            : "超时不抢"
          : reason === "disconnect"
            ? "断线不叫"
            : "超时不叫";
        room.engine.applyAction(turnPlayer.playerId, "bid", { bid: 0 }, "", label);
      } else if (legal.canPass) {
        action = "pass";
        label = reason === "disconnect" ? "断线不出" : "超时不出";
        room.engine.applyAction(turnPlayer.playerId, "pass", null, "", label);
      } else {
        action = "play";
        label = reason === "disconnect" ? "断线出牌" : "超时出牌";
        room.engine.applyAction(
          turnPlayer.playerId,
          "play",
          { cardIds: legal.hintCardIds },
          "",
          label
        );
      }
      room.lastActivityAt = Date.now();
      this.syncChipsFromEngine(room);
      return { room, player: turnPlayer, action, label };
    }

    if (room.config.gameType === "zhajinhua") {
      const action = "fold";
      const label = reason === "disconnect" ? "断线弃牌" : "超时弃牌";
      room.engine.applyAction(turnPlayer.playerId, "fold", null, "", label);
      room.lastActivityAt = Date.now();
      this.syncChipsFromEngine(room);
      return { room, player: turnPlayer, action, label };
    }

    if (room.config.gameType === "tuolaji") {
      let action;
      let label;
      if (room.engine.tuolajiMode === "dream" && legal.phase === "opening") {
        action = "open";
        label = reason === "disconnect" ? "断线开牌" : "超时开牌";
        const targetSeat = legal.openTargets[0];
        room.engine.applyAction(turnPlayer.playerId, "open", { targetSeat }, "", label);
      } else {
        action = "fold";
        label = reason === "disconnect" ? "断线弃牌" : "超时弃牌";
        room.engine.applyAction(turnPlayer.playerId, "fold", null, "", label);
      }
      room.lastActivityAt = Date.now();
      this.syncChipsFromEngine(room);
      return { room, player: turnPlayer, action, label };
    }

    if (paired(room.config.gameType)) {
      const move = room.config.gameType === "guandan" ? suggestGuandan(room.engine.state, turnPlayer) : room.engine.decision();
      room.engine.applyAction(turnPlayer.playerId, move.action, move);
      room.lastActivityAt = Date.now();
      this.syncChipsFromEngine(room);
      return { room, player: turnPlayer, action: move.action, label: reason === "disconnect" ? "断线托管" : "超时托管" };
    }
    if (room.config.gameType === "tractor") {
      let action;
      let label;
      if (legal.phase === "calling") {
        action = "pass_call";
        label = reason === "disconnect" ? "断线不亮" : "超时不亮";
        room.engine.applyAction(turnPlayer.playerId, "pass_call", null, "", label);
      } else if (legal.phase === "burying") {
        action = "bury";
        label = reason === "disconnect" ? "断线埋底" : "超时埋底";
        room.engine.applyAction(
          turnPlayer.playerId,
          "bury",
          { cardIds: legal.hintBuryIds },
          "",
          label
        );
      } else {
        action = "play";
        label = reason === "disconnect" ? "断线出牌" : "超时出牌";
        room.engine.applyAction(
          turnPlayer.playerId,
          "play",
          { cardIds: legal.hintCardIds },
          "",
          label
        );
      }
      room.lastActivityAt = Date.now();
      this.syncChipsFromEngine(room);
      return { room, player: turnPlayer, action, label };
    }

    const action = legal.canCheck ? "check" : "fold";
    const label =
      action === "check"
        ? "超时过牌"
        : reason === "disconnect"
          ? "断线弃牌"
          : "超时弃牌";

    room.engine.applyAction(turnPlayer.playerId, action, 0, "", label);
    room.lastActivityAt = Date.now();
    this.syncChipsFromEngine(room);
    return { room, player: turnPlayer, action, label };
  }

  startNextHand(roomCode, playerId) {
    const room = this.getRoom(roomCode);
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "房间不存在");
    if (room.status !== "playing" || !room.engine) {
      throw new RoomError("GAME_NOT_STARTED", "牌局尚未开始");
    }
    if (room.hostId !== playerId) {
      throw new RoomError("NOT_HOST", "只有房主可以开启下一手");
    }

    if (room.party) {
      if (room.engine.state.phase !== "ended") throw new RoomError("GAME_IN_PROGRESS", "请先完成本局");
      party.finish(room);
      checkPartyReady(room, true);
    }

    // 关键修复：在调用 engine.startHand()（扣盲注/底注）之前精确快照本手起始筹码
    const preHandChips = {};
    for (const ep of room.engine.state.players) {
      preHandChips[ep.playerId] = Number(ep.chips) || 0;
    }
    const nextHandUid = `${room.roomCode}:${crypto.randomUUID()}`;

    try {
      room.engine.startHand();
    } catch (err) {
      if (err instanceof EngineError || err instanceof RuleError) {
        throw new RoomError(err.code, err.message);
      }
      throw err;
    }

    room.handStartChips = preHandChips;
    room.currentHandUid = nextHandUid;
    party.begin(room);
    room.lastActivityAt = Date.now();
    this.syncChipsFromEngine(room);
    return room;
  }

  rebuy(roomCode, playerId, targetAmount = null) {
    const room = this.getRoom(roomCode);
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "房间不存在");
    if (room.status !== "playing" || !room.engine) {
      throw new RoomError("GAME_NOT_STARTED", "牌局尚未开始");
    }

    const chips = targetAmount !== null ? Math.max(0, Math.round(Number(targetAmount) || 0)) : room.config.startingChips;
    try {
      room.engine.rebuyPlayer(playerId, chips);
    } catch (err) {
      if (err instanceof EngineError || err instanceof RuleError) {
        throw new RoomError(err.code, err.message);
      }
      throw err;
    }

    room.lastActivityAt = Date.now();
    this.syncChipsFromEngine(room);
    return room;
  }

  getCurrentTurnPlayer(room) {
    if (!room || room.status !== "playing" || !room.engine) return null;
    if (room.engine.state.runout) return null;
    const seat = room.engine.actorSeat ?? room.engine.state.turnSeat;
    if (seat < 0) return null;
    return room.engine.getPlayerBySeat(seat);
  }

  stepAIIfNeeded(roomCode) {
    const room = this.getRoom(roomCode);
    if (!room || room.status !== "playing" || !room.engine) return null;

    if (party.waiting(room).length) return null;
    const isSimultaneous =
      room.config.gameType === "niuniu" ||
      (typeof room.engine.isSimultaneousPhase === "function" &&
        room.engine.isSimultaneousPhase());

    if (isSimultaneous) {
      const pendingAIs = this.getPendingAIPlayers(room);
      if (pendingAIs.length === 0) return null;
      const aiPlayer = pendingAIs[0];
      if (room.config.gameType === "tuolaji") {
        const aiLegal = room.engine.getLegalActions(aiPlayer.playerId);
        const decision = decideTuolajiAI(room.engine.state, aiPlayer, aiLegal);
        room.engine.applyAction(aiPlayer.playerId, decision.action, decision, decision.speech);
      } else {
        const decision = decideNiuNiuAI(room.engine.state, aiPlayer);
        room.engine.applyAction(aiPlayer.playerId, decision.action, decision, decision.speech);
      }
      room.lastActivityAt = Date.now();
      this.syncChipsFromEngine(room);
      return room;
    }

    const turnPlayer = this.getCurrentTurnPlayer(room);
    if (!turnPlayer || !turnPlayer.isAI) return null;

    const legal = room.engine.getLegalActions(turnPlayer.playerId);
    if (room.config.gameType === "doudizhu") {
      const decision = decideDdzAI(room.engine.state, turnPlayer, legal);
      room.engine.applyAction(turnPlayer.playerId, decision.action, decision, decision.speech);
    } else if (room.config.gameType === "zhajinhua") {
      const decision = decideZjhAI(room.engine.state, turnPlayer, legal);
      room.engine.applyAction(turnPlayer.playerId, decision.action, decision, decision.speech);
    } else if (room.config.gameType === "tuolaji") {
      const decision = decideTuolajiAI(room.engine.state, turnPlayer, legal);
      room.engine.applyAction(turnPlayer.playerId, decision.action, decision, decision.speech);
    } else if (paired(room.config.gameType)) {
      const move = room.config.gameType === "guandan" ? suggestGuandan(room.engine.state, turnPlayer) : room.engine.decision();
      room.engine.applyAction(turnPlayer.playerId, move.action, move);
    } else if (room.config.gameType === "tractor") {
      const decision = decideTractorAI(room.engine.state, turnPlayer, legal);
      room.engine.applyAction(turnPlayer.playerId, decision.action, decision, decision.speech);
    } else {
      const decision = decideAIAction(room.engine.state, turnPlayer, legal);
      room.engine.applyAction(
        turnPlayer.playerId,
        decision.action,
        decision.raiseTo || 0,
        decision.speech
      );
    }
    room.lastActivityAt = Date.now();
    this.syncChipsFromEngine(room);
    return room;
  }

  stepRunoutIfNeeded(roomCode) {
    const room = this.getRoom(roomCode);
    if (!room || room.status !== "playing" || !room.engine) return null;
    if (!room.engine.state.runout) return null;

    room.engine.stepRunout();
    room.lastActivityAt = Date.now();
    this.syncChipsFromEngine(room);
    return room;
  }

  getGameView(roomCode, viewerPlayerId) {
    const room = this.getRoom(roomCode);
    if (!room || !room.engine) return null;
    const view = room.engine.getViewForPlayer(viewerPlayerId);
    view.roomCode = room.roomCode;
    if (room.party) view.party = true;
    if (paired(room.config.gameType)) {
      view.roomSaved = persistent(room) && room.checkpointOK === true;
    }
    view.hostId = room.hostId;
    view.tavernOwner = room.tavernOwner || null;
    view.tavern = room.tavernSnapshot || null;
    view.walletMode = room.config.walletMode || "casual";
    view.turnDeadlineTs = room.turnDeadlineTs ?? null;
    view.turnTimeoutSec = room.config.turnTimeoutSec;
    view.seats = view.seats.map((s) => {
      const human = room.players.get(s.playerId);
      return {
        ...s,
        connected: s.isAI ? true : Boolean(human && human.connected),
        isHost: s.playerId === room.hostId,
        accountUsername: s.isAI || room.party ? null : (human && human.accountUsername) || null,
        cosmetics: s.isAI
          ? { avatarFrame: "none", title: "none", titleText: "" }
          : (human && human.cosmetics) || { avatarFrame: "none", title: "none", titleText: "" },
      };
    });
    return view;
  }
}

module.exports = {
  MIN_SEATS,
  MAX_SEATS,
  AI_ROSTER,
  getAIProfileForSeat,
  RoomError,
  RoomManager,
};
