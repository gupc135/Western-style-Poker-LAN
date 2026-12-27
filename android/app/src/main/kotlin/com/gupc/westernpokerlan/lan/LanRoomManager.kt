package com.gupc.westernpokerlan.lan

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlin.math.max

interface WsClientSession {
    fun sendText(text: String)
    fun close()
}

data class RoomConfig(
    val gameType: String = "holdem",
    val maxSeats: Int = 6,
    val smallBlind: Int = 10,
    val bigBlind: Int = 20,
    val baseBet: Int = 10,
    val startingChips: Int = 1000,
    val fillWithAI: Boolean = false,
    val aiCount: Int = 0,
    val turnTimeoutSec: Int = 30,
    val ddzBidMode: String = "rob",
    val tuolajiMode: String = "dream",
)

data class HumanPlayer(
    val playerId: String,
    val reconnectToken: String,
    var seatIndex: Int,
    var nickname: String,
    var avatar: String,
    var ready: Boolean,
    var connected: Boolean,
    var chips: Int,
    var disconnectedAt: Long = 0L,
    var lastEmoteTs: Long = 0L,
    var partyMember: Int = 0,
)

sealed class ActiveGameEngine {
    abstract val gameType: String
    abstract val phase: String

    data class Holdem(val engine: HoldemEngine) : ActiveGameEngine() {
        override val gameType: String = "holdem"
        override val phase: String get() = engine.phase
    }

    data class Doudizhu(val engine: DoudizhuEngine) : ActiveGameEngine() {
        override val gameType: String = "doudizhu"
        override val phase: String get() = engine.phase
    }

    data class NiuNiu(val engine: NiuNiuEngine) : ActiveGameEngine() {
        override val gameType: String = "niuniu"
        override val phase: String get() = engine.phase
    }

    data class Zhajinhua(val engine: ZhajinhuaEngine) : ActiveGameEngine() {
        override val gameType: String = "zhajinhua"
        override val phase: String get() = engine.phase
    }

    data class Tuolaji(val engine: TuolajiEngine) : ActiveGameEngine() {
        override val gameType: String = "tuolaji"
        override val phase: String get() = engine.phase
    }

    data class PairGame(val engine: PartnershipEngine) : ActiveGameEngine() {
        override val gameType get() = engine.type
        override val phase get() = engine.phase
    }

    data class Tractor(val engine: TractorEngine) : ActiveGameEngine() {
        override val gameType: String = "tractor"
        override val phase: String get() = engine.phase
    }
}

class LanRoom(
    val roomCode: String,
    var hostId: String,
    var config: RoomConfig,
    val createdAt: Long = System.currentTimeMillis(),
    var status: String = "lobby",
    val players: LinkedHashMap<String, HumanPlayer> = linkedMapOf(),
    var activeEngine: ActiveGameEngine? = null,
    var turnDeadlineTs: Long? = null,
) {
    internal var party: LanParty? = null
    val holdemEngine: HoldemEngine?
        get() = (activeEngine as? ActiveGameEngine.Holdem)?.engine
    val ddzEngine: DoudizhuEngine?
        get() = (activeEngine as? ActiveGameEngine.Doudizhu)?.engine
    val niuniuEngine: NiuNiuEngine?
        get() = (activeEngine as? ActiveGameEngine.NiuNiu)?.engine
    val zjhEngine: ZhajinhuaEngine?
        get() = (activeEngine as? ActiveGameEngine.Zhajinhua)?.engine
    val tuolajiEngine: TuolajiEngine?
        get() = (activeEngine as? ActiveGameEngine.Tuolaji)?.engine
    val tractorEngine: TractorEngine?
        get() = (activeEngine as? ActiveGameEngine.Tractor)?.engine
}

class LanRoomManager(
    private val aiDelayMs: Long = 650L,
    private val runoutStepDelayMs: Long = 1100L,
    private val disconnectTurnGraceMs: Long = 5000L,
    private val hostFailoverGraceMs: Long = 8000L,
    private val emoteCooldownMs: Long = 1500L,
    private val partyHoldMs: Long = LanParty.HOLD_MS,
    private val mahjongSource: (String) -> String = { error("Missing bundled Mahjong rules") },
) {
    private val rooms = linkedMapOf<String, LanRoom>()
    private val sessions = ConcurrentHashMap<WsClientSession, SessionMeta>()
    private val scheduler = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "wsp-room-scheduler").apply { isDaemon = true }
    }
    private val aiTasks = ConcurrentHashMap<String, ScheduledFuture<*>>()
    private val turnTimeoutTasks = ConcurrentHashMap<String, ScheduledFuture<*>>()
    private val runoutTasks = ConcurrentHashMap<String, ScheduledFuture<*>>()
    private val partyExpiryTasks = ConcurrentHashMap<String, ScheduledFuture<*>>()
    private val hostGraceTasks = ConcurrentHashMap<String, ScheduledFuture<*>>()
    private val rng = SecureRandom()
    private val codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

    private data class SessionMeta(
        var roomCode: String? = null,
        var playerId: String? = null,
    )

    private data class LeaveOutcome(
        val room: LanRoom?,
        val gameUpdated: Boolean,
    )

    private data class CloseEffect(
        val room: LanRoom,
        val shortenTurn: Boolean,
        val scheduleHostGrace: Boolean,
    )

    private data class JoinOutcome(
        val oldLeave: LeaveOutcome,
        val room: LanRoom,
        val player: HumanPlayer,
        val reconnected: Boolean,
        val restoreTurnTimer: Boolean,
    )

    private sealed class NextTask {
        data object None : NextTask()
        data object HostGraceCheck : NextTask()
        data object HoldemRunoutStep : NextTask()
        data object HoldemAiTurn : NextTask()
        data class HoldemHumanTimeout(val seatIndex: Int, val playerId: String, val delayMs: Long) : NextTask()
        data object DdzAiTurn : NextTask()
        data class DdzHumanTimeout(val seatIndex: Int, val playerId: String, val delayMs: Long) : NextTask()
        data class NiuNiuStep(
            val hasPendingAi: Boolean,
            val humanTimeoutDelayMs: Long?,
            val phaseSnapshot: String,
        ) : NextTask()
        data object ZjhAiTurn : NextTask()
        data class ZjhHumanTimeout(val seatIndex: Int, val playerId: String, val delayMs: Long) : NextTask()
        data class TuolajiStep(
            val hasPendingAi: Boolean,
            val humanTimeoutDelayMs: Long?,
            val phaseSnapshot: String,
        ) : NextTask()
        data object TuolajiAiTurn : NextTask()
        data class TuolajiHumanTimeout(val seatIndex: Int, val playerId: String, val delayMs: Long) : NextTask()
        data class PairMove(val engine: PartnershipEngine, val revision: Int, val actor: String,
                            val isAI: Boolean, val deadline: Long?, val delay: Long) : NextTask()
        data object TractorAiTurn : NextTask()
        data class TractorHumanTimeout(val seatIndex: Int, val playerId: String, val delayMs: Long) : NextTask()
    }

    fun getActiveRoomCount(): Int = synchronized(this) { rooms.size }

    fun getStats(): Pair<Int, Int> = synchronized(this) {
        var onlinePlayers = 0
        for (room in rooms.values) {
            for (p in room.players.values) {
                if (p.connected) onlinePlayers++
            }
        }
        rooms.size to onlinePlayers
    }

    /**
     * 生成 v2.2 房间列表（供 WS `list_rooms` 与 HTTP `GET /api/rooms` 共享）
     */
    fun listRoomsJson(): JSONArray = synchronized(this) {
        val arr = JSONArray()
        for (room in rooms.values.sortedByDescending { it.createdAt }) {
            if (room.party != null) continue
            val hostNick = room.players[room.hostId]?.nickname ?: "房主"
            val active = room.activeEngine
            val totalSeated = if (room.status == "playing" && active != null) {
                when (active) {
                    is ActiveGameEngine.Holdem -> active.engine.players.count { !it.leftTable }
                    is ActiveGameEngine.Doudizhu -> active.engine.players.size
                    is ActiveGameEngine.NiuNiu -> active.engine.players.count { !it.leftTable }
                    is ActiveGameEngine.Zhajinhua -> active.engine.players.count { !it.leftTable }
                    is ActiveGameEngine.Tuolaji -> active.engine.players.count { !it.leftTable }
                    is ActiveGameEngine.PairGame -> active.engine.players.size
                    is ActiveGameEngine.Tractor -> active.engine.players.size
                }
            } else {
                room.players.size + aiNeededForLobbyLocked(room)
            }
            arr.put(
                JSONObject()
                    .put("roomCode", room.roomCode)
                    .put("hostNickname", hostNick)
                    .put("status", room.status)
                    .put("gameType", room.config.gameType)
                    .put("baseBet", room.config.baseBet)
                    .put("humanCount", room.players.size)
                    .put("totalSeated", totalSeated)
                    .put("maxSeats", room.config.maxSeats)
                    .put("smallBlind", room.config.smallBlind)
                    .put("bigBlind", room.config.bigBlind)
                    .put("fillWithAI", room.config.fillWithAI)
            )
        }
        arr
    }

    @Synchronized
    fun shutdown() {
        partyExpiryTasks.values.forEach { it.cancel(false) }
        partyExpiryTasks.clear()
        aiTasks.values.forEach { it.cancel(true) }
        aiTasks.clear()
        turnTimeoutTasks.values.forEach { it.cancel(true) }
        turnTimeoutTasks.clear()
        runoutTasks.values.forEach { it.cancel(true) }
        runoutTasks.clear()
        hostGraceTasks.values.forEach { it.cancel(true) }
        hostGraceTasks.clear()
        scheduler.shutdownNow()
    }

    fun onOpen(session: WsClientSession) {
        sessions[session] = SessionMeta()
        sendJson(
            session,
            "connected",
            LanParty.advertise(JSONObject())
                .put("serverVersion", SERVER_VERSION)
                .put("teamGames", (listOf("guandan","bridge") + ScriptTableHost.sizes.keys + ScriptTableHost.bluffModes).array())
                .put("limits", JSONObject().put("minSeats", 2).put("maxSeats", 8)),
        )
    }

    fun onClose(session: WsClientSession) {
        val meta = sessions.remove(session) ?: return
        val code = meta.roomCode ?: return
        val pid = meta.playerId ?: return

        val effect = synchronized(this) {
            val r = rooms[code] ?: return@synchronized null
            val p = r.players[pid] ?: return@synchronized null
            // A replacement socket may already have claimed this seat before the close callback.
            if (r.party != null && sessions.values.any { it.roomCode == code && it.playerId == pid })
                return@synchronized null
            p.connected = false
            p.disconnectedAt = System.currentTimeMillis()
            r.party?.let {
                it.changed(r)
                r.turnDeadlineTs = null
                clearAllTimersForRoom(code)
                schedulePartyExpiryLocked(r)
                return@synchronized CloseEffect(r, shortenTurn = false, scheduleHostGrace = false)
            }

            val active = r.activeEngine
            val shouldShortenTurn = if (r.status == "playing" && active != null) {
                when (active) {
                    is ActiveGameEngine.Holdem -> {
                        val eng = active.engine
                        !eng.runout &&
                            eng.phase in HOLDEM_ACTIVE_PHASES &&
                            eng.getPlayerBySeat(eng.turnSeat)?.playerId == pid
                    }
                    is ActiveGameEngine.Doudizhu -> {
                        val eng = active.engine
                        eng.phase in DDZ_ACTIVE_PHASES &&
                            eng.getPlayerBySeat(eng.turnSeat)?.playerId == pid
                    }
                    is ActiveGameEngine.NiuNiu -> {
                        val eng = active.engine
                        if (eng.phase in NIUNIU_ACTIVE_PHASES) {
                            val pendingHumans = eng.getPendingHumanPlayers()
                            pendingHumans.isNotEmpty() &&
                                pendingHumans.all { r.players[it.playerId]?.connected != true }
                        } else false
                    }
                    is ActiveGameEngine.Zhajinhua -> {
                        val eng = active.engine
                        eng.phase in ZJH_ACTIVE_PHASES &&
                            eng.getPlayerBySeat(eng.turnSeat)?.playerId == pid
                    }
                    is ActiveGameEngine.Tuolaji -> {
                        val eng = active.engine
                        if (eng.isSimultaneousPhase()) {
                            val pendingHumans = eng.getPendingHumanPlayers()
                            pendingHumans.isNotEmpty() &&
                                pendingHumans.all { r.players[it.playerId]?.connected != true }
                        } else {
                            eng.phase in TUOLAJI_ACTIVE_PHASES &&
                                eng.getPlayerBySeat(eng.turnSeat)?.playerId == pid
                        }
                    }
                    is ActiveGameEngine.PairGame -> active.engine.actor?.playerId == pid
                    is ActiveGameEngine.Tractor -> {
                        val eng = active.engine
                        eng.phase in TRACTOR_ACTIVE_PHASES &&
                            eng.getPlayerBySeat(eng.turnSeat)?.playerId == pid
                    }
                }
            } else false

            if (shouldShortenTurn) {
                // 断线玩家轮次倒计时缩短为 5 秒宽限期
                val shortened = System.currentTimeMillis() + disconnectTurnGraceMs
                val current = r.turnDeadlineTs
                r.turnDeadlineTs = if (current == null) shortened else minOf(current, shortened)
            }

            val needHostGrace = (r.hostId == pid) && (r.status == "lobby" || active?.phase == "ended")
            CloseEffect(r, shouldShortenTurn, needHostGrace)
        } ?: return

        broadcastRoom(effect.room)
        if (effect.room.status == "playing" && effect.room.activeEngine != null) {
            broadcastGame(effect.room)
        }
        if (effect.room.party != null) return
        if (effect.shortenTurn || effect.room.activeEngine is ActiveGameEngine.PairGame) {
            scheduleRoomProgression(effect.room)
        }
        if (effect.scheduleHostGrace) {
            scheduleHostFailoverIfNeeded(effect.room)
        }
    }

    fun onTextMessage(session: WsClientSession, raw: String) {
        val msg = try {
            JSONObject(raw)
        } catch (_: Exception) {
            sendJson(session, "error", JSONObject().put("code", "BAD_JSON").put("message", "消息必须是合法 JSON"))
            return
        }
        val type = msg.optString("type", "")
        val payload = msg.optJSONObject("payload") ?: JSONObject()
        val reqId = if (msg.has("reqId") && !msg.isNull("reqId")) msg.optString("reqId") else null
        val meta = sessions[session] ?: return

        try {
            when (type) {
                "ping" -> {
                    sendJson(
                        session,
                        "pong",
                        JSONObject()
                            .put("ts", if (payload.has("ts")) payload.opt("ts") else JSONObject.NULL)
                            .put("serverTs", System.currentTimeMillis()),
                        reqId,
                    )
                }

                "auth_profile" -> {
                    sendJson(
                        session,
                        "action_ack",
                        JSONObject().put("ok", true).put("authenticated", false),
                        reqId,
                    )
                }

                "list_rooms" -> {
                    sendJson(
                        session,
                        "room_list",
                        LanParty.advertise(JSONObject().put("rooms", listRoomsJson())),
                        reqId,
                    )
                }

                "create_room" -> {
                    val (oldLeave, newRoom, host) = synchronized(this) {
                        rejectPartyRedirectLocked(meta)
                        val cfg = normalizeConfig(payload, null, 1)
                        val party = if (payload.optBoolean("party", false)) {
                            LanParty.requireVersion(payload)
                            LanParty.checkConfig(cfg, payload)
                            LanParty(partyHoldMs)
                        } else null
                        val prev = leaveLocked(meta.roomCode, meta.playerId)
                        val code = generateRoomCodeLocked()
                        val player = HumanPlayer(
                            playerId = genId("p"),
                            reconnectToken = genHex(16),
                            seatIndex = 0,
                            nickname = sanitizeNick(payload.optString("nickname", ""), "房主"),
                            avatar = sanitizeAvatar(payload.optString("avatar", ""), "🤠"),
                            ready = true,
                            connected = true,
                            chips = cfg.startingChips,
                        )
                        val created = LanRoom(code, player.playerId, cfg)
                        created.players[player.playerId] = player
                        created.party = party
                        party?.changed(created, resetReady = true)
                        rooms[code] = created
                        meta.roomCode = code
                        meta.playerId = player.playerId
                        Triple(prev, created, player)
                    }
                    handleLeaveBroadcast(oldLeave)
                    sendJson(
                        session,
                        "room_joined",
                        JSONObject()
                            .put("roomCode", newRoom.roomCode)
                            .put("playerId", host.playerId)
                            .put("seatIndex", host.seatIndex)
                            .put("reconnectToken", host.reconnectToken)
                            .put("reconnected", false)
                            .put("room", serializeRoom(newRoom)),
                        reqId,
                    )
                }

                "join_room" -> {
                    val res = synchronized(this) {
                        rejectPartyRedirectLocked(meta)
                        val code = payload.optString("roomCode", "").trim().uppercase()
                        val target = rooms[code] ?: throw EngineException("ROOM_NOT_FOUND", "房间不存在或已解散")
                        val party = target.party
                        val savedId = payload.optString("partyId", "")
                        if (savedId.isNotEmpty() && party?.id != savedId)
                            throw EngineException("PARTY_EXPIRED", "上次聚会已结束，不能用原凭据进入新房间")
                        val token = payload.optString("reconnectToken", "").trim()
                        val existing = if (token.isEmpty()) null else target.players.values.firstOrNull { it.reconnectToken == token }
                        if (party != null) {
                            LanParty.requireVersion(payload)
                            if (token.isNotEmpty() && (existing == null || party.expired(existing, System.currentTimeMillis())))
                                throw EngineException("PARTY_EXPIRED", "聚会座位已失效，请重新输入房号加入")
                            if (existing == null && target.status != "lobby")
                                throw EngineException("GAME_IN_PROGRESS", "请等待本局结束或使用原座位重连")
                            if (existing == null && target.players.size >= target.config.maxSeats)
                                throw EngineException("ROOM_FULL", "聚会房已满")
                        }
                        val prev = if (meta.roomCode != null && meta.roomCode != code) {
                            leaveLocked(meta.roomCode, meta.playerId)
                        } else {
                            LeaveOutcome(null, false)
                        }

                        if (token.isNotEmpty()) {
                            if (existing != null) {
                                existing.connected = true
                                existing.disconnectedAt = 0L
                                val nick = payload.optString("nickname", "").trim()
                                if (nick.isNotEmpty()) existing.nickname = sanitizeNick(nick, existing.nickname)
                                val av = payload.optString("avatar", "").trim()
                                if (av.isNotEmpty()) existing.avatar = sanitizeAvatar(av, existing.avatar)
                                if (target.hostId == existing.playerId) {
                                    clearHostGraceTimer(target.roomCode)
                                }
                                meta.roomCode = target.roomCode
                                meta.playerId = existing.playerId

                                if (party != null) {
                                    party.changed(target)
                                    schedulePartyExpiryLocked(target)
                                    refreshTurnDeadlineLocked(target)
                                    return@synchronized JoinOutcome(prev, target, existing, true, true)
                                }
                                val active = target.activeEngine
                                val shouldRestore = if (target.status == "playing" && active != null) {
                                    when (active) {
                                        is ActiveGameEngine.Holdem -> {
                                            val eng = active.engine
                                            !eng.runout &&
                                                eng.phase in HOLDEM_ACTIVE_PHASES &&
                                                eng.getPlayerBySeat(eng.turnSeat)?.playerId == existing.playerId
                                        }
                                        is ActiveGameEngine.Doudizhu -> {
                                            val eng = active.engine
                                            eng.phase in DDZ_ACTIVE_PHASES &&
                                                eng.getPlayerBySeat(eng.turnSeat)?.playerId == existing.playerId
                                        }
                                        is ActiveGameEngine.NiuNiu -> {
                                            val eng = active.engine
                                            eng.phase in NIUNIU_ACTIVE_PHASES &&
                                                eng.getPendingHumanPlayers().any { it.playerId == existing.playerId }
                                        }
                                        is ActiveGameEngine.Zhajinhua -> {
                                            val eng = active.engine
                                            eng.phase in ZJH_ACTIVE_PHASES &&
                                                eng.getPlayerBySeat(eng.turnSeat)?.playerId == existing.playerId
                                        }
                                        is ActiveGameEngine.Tuolaji -> {
                                            val eng = active.engine
                                            if (eng.isSimultaneousPhase()) {
                                                eng.getPendingHumanPlayers().any { it.playerId == existing.playerId }
                                            } else {
                                                eng.phase in TUOLAJI_ACTIVE_PHASES &&
                                                    eng.getPlayerBySeat(eng.turnSeat)?.playerId == existing.playerId
                                            }
                                        }
                                        is ActiveGameEngine.PairGame -> active.engine.actor?.playerId == existing.playerId
                                        is ActiveGameEngine.Tractor -> {
                                            val eng = active.engine
                                            eng.phase in TRACTOR_ACTIVE_PHASES &&
                                                eng.getPlayerBySeat(eng.turnSeat)?.playerId == existing.playerId
                                        }
                                    }
                                } else false

                                if (shouldRestore) {
                                    refreshTurnDeadlineLocked(target, forceReset = true)
                                }
                                return@synchronized JoinOutcome(prev, target, existing, true, shouldRestore)
                            }
                        }

                        if (target.status != "lobby") {
                            throw EngineException("GAME_IN_PROGRESS", "牌局已开始，请等待本局结束或使用重连凭证")
                        }
                        val occupied = target.players.values.map { it.seatIndex }.toSet()
                        val freeSeat = (0 until target.config.maxSeats).firstOrNull { it !in occupied }
                            ?: throw EngineException("ROOM_FULL", "房间已满（上限 ${target.config.maxSeats} 人）")

                        val joined = HumanPlayer(
                            playerId = genId("p"),
                            reconnectToken = genHex(16),
                            seatIndex = freeSeat,
                            nickname = sanitizeNick(payload.optString("nickname", ""), "玩家${freeSeat + 1}"),
                            avatar = sanitizeAvatar(payload.optString("avatar", ""), "🃏"),
                            ready = false,
                            connected = true,
                            chips = target.config.startingChips,
                        )
                        target.players[joined.playerId] = joined
                        party?.changed(target, resetReady = true)
                        reconcileLobbyAiConfigLocked(target)
                        meta.roomCode = target.roomCode
                        meta.playerId = joined.playerId
                        JoinOutcome(prev, target, joined, false, false)
                    }

                    handleLeaveBroadcast(res.oldLeave)
                    if (res.reconnected) kickDuplicate(res.room.roomCode, res.player.playerId, session)

                    sendJson(
                        session,
                        "room_joined",
                        JSONObject()
                            .put("roomCode", res.room.roomCode)
                            .put("playerId", res.player.playerId)
                            .put("seatIndex", res.player.seatIndex)
                            .put("reconnectToken", res.player.reconnectToken)
                            .put("reconnected", res.reconnected)
                            .put("room", serializeRoom(res.room)),
                        reqId,
                    )
                    broadcastRoom(res.room)
                    if (res.room.status == "playing" && res.room.activeEngine != null) {
                        if (res.restoreTurnTimer || res.room.activeEngine is ActiveGameEngine.PairGame) {
                            broadcastGame(res.room)
                            scheduleRoomProgression(res.room)
                        } else {
                            sendJson(session, "game_state", buildGameView(res.room, res.player.playerId))
                        }
                    }
                }

                "leave_room" -> {
                    val outcome = synchronized(this) {
                        val code = meta.roomCode
                        val res = leaveLocked(code, meta.playerId)
                        meta.roomCode = null
                        meta.playerId = null
                        res
                    }
                    handleLeaveBroadcast(outcome)
                    sendJson(session, "action_ack", JSONObject().put("ok", true), reqId)
                }

                "end_party" -> {
                    val (report, recipients) = synchronized(this) {
                        val (r, pid) = requireRoomAndPlayerLocked(meta, type, payload)
                        val party = r.party
                        if (party == null || r.hostId != pid) throw EngineException("NOT_HOST", "只有聚会房主可以散场")
                        clearAllTimersForRoom(r.roomCode)
                        rooms.remove(r.roomCode)
                        val peers = sessions.entries.filter { it.value.roomCode == r.roomCode }.map {
                            it.value.roomCode = null
                            it.value.playerId = null
                            it.key
                        }
                        party.report() to peers
                    }
                    for (peer in recipients) sendJson(peer, "party_ended", report)
                }

                "send_interaction" -> throw EngineException("PARTY_CASUAL", "手机房主仅支持免费表情")

                "update_room_config", "switch_game" -> {
                    val room = synchronized(this) {
                        val (r, pid) = requireRoomAndPlayerLocked(meta, type, payload)
                        val isEndedPlaying = r.status == "playing" && r.activeEngine?.phase == "ended"
                        if (isEndedPlaying) {
                            maybeFailoverDisconnectedHostLocked(r, forceIfPastGrace = true)
                        }
                        if (r.hostId != pid) throw EngineException("NOT_HOST", "只有房主可以修改房间配置或切换玩法")
                        if (r.status != "lobby" && !isEndedPlaying) {
                            throw EngineException("GAME_IN_PROGRESS", "牌局进行中无法修改配置，请等待本局结束")
                        }
                        val nextCfg = normalizeConfig(payload, r.config, r.players.size)
                        if (r.party != null) LanParty.checkConfig(nextCfg, payload)

                        if (isEndedPlaying) {
                            clearAllTimersForRoom(r.roomCode)
                            r.activeEngine = null
                            r.turnDeadlineTs = null
                            r.status = "lobby"
                            for (p in r.players.values) {
                                p.ready = true
                            }
                        }

                        r.config = nextCfg

                        // 缩容安全重排座位：保留有效且不冲突的座位，越界座位分配最低空闲座位，绝不撞座
                        val ordered = r.players.values.sortedBy { it.seatIndex }
                        val usedSeats = mutableSetOf<Int>()
                        val overflow = mutableListOf<HumanPlayer>()
                        for (p in ordered) {
                            if (p.seatIndex in 0 until nextCfg.maxSeats && usedSeats.add(p.seatIndex)) {
                                // 保持原座位
                            } else {
                                overflow.add(p)
                            }
                            p.chips = nextCfg.startingChips
                        }
                        for (p in overflow) {
                            val freeSeat = (0 until nextCfg.maxSeats).first { it !in usedSeats }
                            p.seatIndex = freeSeat
                            usedSeats.add(freeSeat)
                        }
                        r.party?.changed(r, resetReady = true)
                        r
                    }
                    sendJson(session, "action_ack", JSONObject().put("ok", true), reqId)
                    broadcastRoom(room)
                }

                "return_to_lobby" -> {
                    val room = synchronized(this) {
                        val (r, pid) = requireRoomAndPlayerLocked(meta, type, payload)
                        maybeFailoverDisconnectedHostLocked(r, forceIfPastGrace = true)
                        if (r.hostId != pid) throw EngineException("NOT_HOST", "只有房主可以返回大厅")
                        clearAllTimersForRoom(r.roomCode)
                        r.activeEngine = null
                        r.turnDeadlineTs = null
                        r.status = "lobby"
                        for (p in r.players.values) {
                            p.ready = true
                        }
                        reconcileLobbyAiConfigLocked(r)
                        r.party?.changed(r, resetReady = true)
                        r
                    }
                    sendJson(session, "action_ack", JSONObject().put("ok", true), reqId)
                    broadcastRoom(room)
                }

                "toggle_ready" -> {
                    val room = synchronized(this) {
                        val (r, pid) = requireRoomAndPlayerLocked(meta, type, payload)
                        val p = r.players[pid] ?: throw EngineException("PLAYER_NOT_IN_ROOM", "不在房间中")
                        if (r.status != "lobby") throw EngineException("GAME_IN_PROGRESS", "牌局进行中无需准备")
                        p.ready = if (payload.has("ready")) payload.optBoolean("ready", !p.ready) else !p.ready
                        r
                    }
                    sendJson(session, "action_ack", JSONObject().put("ok", true), reqId)
                    broadcastRoom(room)
                }

                "start_game" -> {
                    val room = synchronized(this) {
                        val (r, pid) = requireRoomAndPlayerLocked(meta, type, payload)
                        if (r.hostId != pid) throw EngineException("NOT_HOST", "只有房主可以开始牌局")
                        if (r.status != "lobby") throw EngineException("GAME_IN_PROGRESS", "牌局已经开始")
                        reconcileLobbyAiConfigLocked(r)
                        val seats = buildLobbySeatsLocked(r)
                        if (!r.players.values.all { it.ready }) throw EngineException("PLAYERS_NOT_READY", "尚有玩家未准备")

                        val active: ActiveGameEngine = when (r.config.gameType) {
                            "doudizhu" -> {
                                if (seats.size != 3) {
                                    throw EngineException("DDZ_REQUIRES_3_PLAYERS", "斗地主需要恰好 3 名玩家")
                                }
                                val eng = DoudizhuEngine(
                                    baseBet = r.config.baseBet,
                                    startingChips = r.config.startingChips,
                                    playerInputs = seats,
                                    ddzBidMode = r.config.ddzBidMode,
                                )
                                eng.startHand()
                                ActiveGameEngine.Doudizhu(eng)
                            }
                            "niuniu" -> {
                                if (seats.size < 2) {
                                    throw EngineException("NOT_ENOUGH_PLAYERS", "至少需要 2 名玩家")
                                }
                                val eng = NiuNiuEngine(
                                    baseBet = r.config.baseBet,
                                    startingChips = r.config.startingChips,
                                    playerInputs = seats,
                                )
                                eng.startHand()
                                ActiveGameEngine.NiuNiu(eng)
                            }
                            "zhajinhua" -> {
                                if (seats.size < 2) {
                                    throw EngineException("NOT_ENOUGH_PLAYERS", "至少需要 2 名玩家")
                                }
                                val eng = ZhajinhuaEngine(
                                    baseBet = r.config.baseBet,
                                    startingChips = r.config.startingChips,
                                    playerInputs = seats,
                                )
                                eng.startHand()
                                ActiveGameEngine.Zhajinhua(eng)
                            }
                            "tuolaji" -> {
                                if (seats.size < 2) {
                                    throw EngineException("NOT_ENOUGH_PLAYERS", "至少需要 2 名玩家")
                                }
                                val eng = TuolajiEngine(
                                    baseBet = r.config.baseBet,
                                    startingChips = r.config.startingChips,
                                    playerInputs = seats,
                                    tuolajiMode = r.config.tuolajiMode,
                                )
                                eng.startHand()
                                ActiveGameEngine.Tuolaji(eng)
                            }
                            in ScriptTableHost.sizes, in ScriptTableHost.bluffModes -> {
                                val eng = ScriptTableHost(r.config.gameType, seats, mahjongSource)
                                eng.startHand()
                                ActiveGameEngine.PairGame(eng)
                            }
                            "guandan", "bridge" -> {
                                val eng = if (r.config.gameType=="bridge") BridgeTable(seats)
                                    else GuandanTable(seats,r.config.baseBet)
                                eng.startHand()
                                ActiveGameEngine.PairGame(eng)
                            }
                            "tractor" -> {
                                if (seats.size != 4) {
                                    throw EngineException("TRACTOR_REQUIRES_4_PLAYERS", "拖拉机需要恰好 4 名玩家")
                                }
                                val eng = TractorEngine(
                                    baseBet = r.config.baseBet,
                                    startingChips = r.config.startingChips,
                                    playerInputs = seats,
                                )
                                eng.startHand()
                                ActiveGameEngine.Tractor(eng)
                            }
                            else -> {
                                if (seats.size < 2) {
                                    throw EngineException("NOT_ENOUGH_PLAYERS", "至少需要 2 名玩家")
                                }
                                val eng = HoldemEngine(
                                    smallBlind = r.config.smallBlind,
                                    bigBlind = r.config.bigBlind,
                                    startingChips = r.config.startingChips,
                                    playerInputs = seats,
                                )
                                eng.startHand()
                                ActiveGameEngine.Holdem(eng)
                            }
                        }

                        r.activeEngine = active
                        r.status = "playing"
                        r.party?.begin(r, seats)
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    sendJson(session, "action_ack", JSONObject().put("ok", true), reqId)
                    broadcastRoom(room)
                    broadcastGame(room)
                    scheduleRoomProgression(room)
                }

                "player_action" -> {
                    var skipProgression = false
                    val room = synchronized(this) {
                        val (r, pid) = requireRoomAndPlayerLocked(meta, type, payload)
                        val active = r.activeEngine ?: throw EngineException("GAME_NOT_STARTED", "牌局尚未开始")
                        when (active) {
                            is ActiveGameEngine.Holdem -> {
                                active.engine.applyAction(
                                    pid,
                                    payload.optString("action", ""),
                                    payload.optInt("raiseTo", 0),
                                )
                                syncChipsLocked(r)
                                refreshTurnDeadlineLocked(r, forceReset = true)
                            }
                            is ActiveGameEngine.Doudizhu -> {
                                val action = payload.optString("action", "")
                                val bid = if (payload.has("bid")) payload.optInt("bid", 0) else payload.optInt("score", 0)
                                val cardIds = extractCardIds(payload)
                                active.engine.applyAction(pid, action, bid = bid, cardIds = cardIds)
                                syncChipsLocked(r)
                                refreshTurnDeadlineLocked(r, forceReset = true)
                            }
                            is ActiveGameEngine.NiuNiu -> {
                                val prevPhase = active.engine.phase
                                val action = payload.optString("action", "")
                                val mult = payload.optInt("mult", 0)
                                active.engine.applyAction(pid, action, mult)
                                syncChipsLocked(r)
                                refreshTurnDeadlineLocked(r, forceReset = active.engine.phase != prevPhase)
                            }
                            is ActiveGameEngine.Zhajinhua -> {
                                val action = payload.optString("action", "")
                                val stake = payload.optInt("stake", 0)
                                val targetSeat = payload.optInt("targetSeat", -1)
                                active.engine.applyAction(pid, action, stake = stake, targetSeat = targetSeat)
                                syncChipsLocked(r)
                                if (action != "look") {
                                    refreshTurnDeadlineLocked(r, forceReset = true)
                                } else {
                                    skipProgression = true
                                }
                            }
                            is ActiveGameEngine.Tuolaji -> {
                                val eng = active.engine
                                val prevPhase = eng.phase
                                val wasSimultaneous = eng.isSimultaneousPhase()
                                val action = payload.optString("action", "")
                                val stake = payload.optInt("stake", 0)
                                val targetSeat = payload.optInt("targetSeat", -1)
                                val mult = payload.optInt("mult", 0)
                                eng.applyAction(pid, action, stake = stake, targetSeat = targetSeat, mult = mult)
                                syncChipsLocked(r)
                                if (action != "look") {
                                    val forceReset = !wasSimultaneous || eng.phase != prevPhase
                                    refreshTurnDeadlineLocked(r, forceReset = forceReset)
                                } else {
                                    skipProgression = true
                                }
                            }
                            is ActiveGameEngine.PairGame -> {
                                active.engine.act(pid, payload)
                                syncChipsLocked(r)
                                refreshTurnDeadlineLocked(r)
                            }
                            is ActiveGameEngine.Tractor -> {
                                val action = payload.optString("action", "")
                                val suit = payload.optString("suit", "")
                                val strength = payload.optInt("strength", 0)
                                val cardIds = extractCardIds(payload)
                                active.engine.applyAction(
                                    pid,
                                    action,
                                    suit = suit,
                                    strength = strength,
                                    cardIds = cardIds,
                                )
                                syncChipsLocked(r)
                                refreshTurnDeadlineLocked(r, forceReset = true)
                            }
                        }
                        r
                    }
                    sendJson(session, "action_ack", JSONObject().put("ok", true), reqId)
                    broadcastGame(room)
                    if (!skipProgression) {
                        scheduleRoomProgression(room)
                    }
                }

                "next_hand" -> {
                    val room = synchronized(this) {
                        val (r, pid) = requireRoomAndPlayerLocked(meta, type, payload)
                        val active = r.activeEngine ?: throw EngineException("GAME_NOT_STARTED", "牌局尚未开始")
                        // 若房主已断线超过宽限期，先顺延房主避免结算卡死
                        maybeFailoverDisconnectedHostLocked(r, forceIfPastGrace = true)
                        if (r.hostId != pid) throw EngineException("NOT_HOST", "只有房主可以开启下一手")
                        clearHostGraceTimer(r.roomCode)
                        when (active) {
                            is ActiveGameEngine.Holdem -> active.engine.startHand()
                            is ActiveGameEngine.Doudizhu -> active.engine.startHand()
                            is ActiveGameEngine.NiuNiu -> active.engine.startHand()
                            is ActiveGameEngine.Zhajinhua -> active.engine.startHand()
                            is ActiveGameEngine.Tuolaji -> active.engine.startHand()
                            is ActiveGameEngine.PairGame -> active.engine.startHand()
                            is ActiveGameEngine.Tractor -> active.engine.startHand()
                        }
                        r.party?.begin(r, buildLobbySeatsLocked(r))
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    sendJson(session, "action_ack", JSONObject().put("ok", true), reqId)
                    broadcastRoom(room)
                    broadcastGame(room)
                    scheduleRoomProgression(room)
                }

                "rebuy" -> {
                    val room = synchronized(this) {
                        val (r, pid) = requireRoomAndPlayerLocked(meta, type, payload)
                        val active = r.activeEngine ?: throw EngineException("GAME_NOT_STARTED", "牌局尚未开始")
                        when (active) {
                            is ActiveGameEngine.Holdem -> active.engine.rebuyPlayer(pid, r.config.startingChips)
                            is ActiveGameEngine.Doudizhu -> active.engine.rebuyPlayer(pid, r.config.startingChips)
                            is ActiveGameEngine.NiuNiu -> active.engine.rebuyPlayer(pid, r.config.startingChips)
                            is ActiveGameEngine.Zhajinhua -> active.engine.rebuyPlayer(pid, r.config.startingChips)
                            is ActiveGameEngine.Tuolaji -> active.engine.rebuyPlayer(pid, r.config.startingChips)
                            is ActiveGameEngine.PairGame -> active.engine.rebuyPlayer(pid, r.config.startingChips)
                            is ActiveGameEngine.Tractor -> active.engine.rebuyPlayer(pid, r.config.startingChips)
                        }
                        syncChipsLocked(r)
                        r
                    }
                    sendJson(session, "action_ack", JSONObject().put("ok", true), reqId)
                    broadcastRoom(room)
                    broadcastGame(room)
                }

                "send_emote" -> {
                    val (roomCode, emotePayload) = synchronized(this) {
                        val (r, pid) = requireRoomAndPlayerLocked(meta, type, payload)
                        val p = r.players[pid] ?: throw EngineException("PLAYER_NOT_IN_ROOM", "不在房间中")
                        val now = System.currentTimeMillis()
                        if (now - p.lastEmoteTs < emoteCooldownMs) {
                            throw EngineException("EMOTE_RATE_LIMITED", "发送表情过于频繁，请稍后再试")
                        }
                        val emoji = takeCodePoints(payload.optString("emoji", "").trim(), 4)
                        val text = takeCodePoints(
                            payload.optString("text", "").trim().replace(Regex("\\s+"), " "),
                            24,
                        )
                        if (emoji.isEmpty() && text.isEmpty()) {
                            throw EngineException("INVALID_EMOTE", "表情或短语不能为空")
                        }
                        p.lastEmoteTs = now
                        val body = JSONObject()
                            .put("playerId", p.playerId)
                            .put("seatIndex", p.seatIndex)
                            .put("nickname", p.nickname)
                            .put("emoji", emoji)
                            .put("text", text)
                            .put("ts", now)
                        r.roomCode to body
                    }
                    sendJson(session, "action_ack", JSONObject().put("ok", true), reqId)
                    broadcastEmote(roomCode, emotePayload)
                }

                else -> throw EngineException("UNKNOWN_TYPE", "未知消息类型: $type")
            }
        } catch (ex: EngineException) {
            sendJson(session, "error", JSONObject().put("code", ex.code).put("message", ex.message ?: "操作失败"), reqId)
        } catch (ex: Exception) {
            sendJson(session, "error", JSONObject().put("code", "INTERNAL_ERROR").put("message", ex.message ?: "内部异常"), reqId)
        }
    }

    private fun extractCardIds(payload: JSONObject): List<String> {
        val arr = payload.optJSONArray("cardIds") ?: return emptyList()
        val out = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val cid = arr.optString(i, "")
            if (cid.isNotEmpty()) out.add(cid)
        }
        return out
    }

    private fun aiNeededForLobbyLocked(room: LanRoom): Int = when (room.config.gameType) {
        "doudizhu", "mahstar" -> max(0, 3 - room.players.size)
        in FOUR_PLAYER_GAMES -> max(0, 4 - room.players.size)
        else -> if (room.config.fillWithAI) {
            minOf(room.config.aiCount, max(0, room.config.maxSeats - room.players.size))
        } else 0
    }

    private fun reconcileLobbyAiConfigLocked(room: LanRoom) {
        when (room.config.gameType) {
            "doudizhu", "mahstar" -> {
                val remaining = max(0, 3 - room.players.size)
                room.config = room.config.copy(
                    maxSeats = 3,
                    fillWithAI = remaining > 0,
                    aiCount = remaining,
                )
            }
            in FOUR_PLAYER_GAMES -> {
                val remaining = max(0, 4 - room.players.size)
                room.config = room.config.copy(
                    maxSeats = 4,
                    fillWithAI = remaining > 0,
                    aiCount = remaining,
                )
            }
            else -> {
                val remaining = max(0, room.config.maxSeats - room.players.size)
                if (room.config.aiCount > remaining) {
                    room.config = room.config.copy(aiCount = remaining)
                }
            }
        }
    }

    private fun handleLeaveBroadcast(outcome: LeaveOutcome) {
        val room = outcome.room ?: return
        broadcastRoom(room)
        if (outcome.gameUpdated) {
            broadcastGame(room)
            scheduleRoomProgression(room)
        }
    }

    private fun rejectPartyRedirectLocked(meta: SessionMeta) {
        val code = meta.roomCode ?: return
        if (rooms[code]?.party != null) throw EngineException("PARTY_SEATED", "请先退出当前聚会")
    }

    private fun requireRoomAndPlayerLocked(meta: SessionMeta, type: String, payload: JSONObject): Pair<LanRoom, String> {
        val code = meta.roomCode ?: throw EngineException("NOT_IN_ROOM", "请先创建或加入房间")
        val pid = meta.playerId ?: throw EngineException("NOT_IN_ROOM", "请先创建或加入房间")
        val r = rooms[code] ?: throw EngineException("ROOM_NOT_FOUND", "房间不存在")
        if (r.players[pid]?.connected != true) throw EngineException("NOT_IN_ROOM", "座位已失效")
        r.party?.checkAction(r, type, payload)
        return r to pid
    }

    private fun leaveLocked(roomCode: String?, playerId: String?, reason: String = "玩家主动退出"): LeaveOutcome {
        if (roomCode == null || playerId == null) return LeaveOutcome(null, false)
        val r = rooms[roomCode] ?: return LeaveOutcome(null, false)
        if (playerId !in r.players) return LeaveOutcome(null, false)
        r.party?.finish(r, reason)
        r.players.remove(playerId)

        if (r.players.isEmpty()) {
            rooms.remove(roomCode)
            clearAllTimersForRoom(roomCode)
            return LeaveOutcome(null, false)
        }

        if (r.hostId == playerId) {
            val next = r.players.values
                .sortedWith(compareByDescending<HumanPlayer> { it.connected }.thenBy { it.seatIndex })
                .first()
            r.hostId = next.playerId
            next.ready = true
            clearHostGraceTimer(roomCode)
        }

        r.party?.let {
            clearAllTimersForRoom(roomCode)
            r.activeEngine = null
            r.turnDeadlineTs = null
            r.status = "lobby"
            r.players.values.sortedBy { p -> p.seatIndex }.forEachIndexed { index, p -> p.seatIndex = index }
            reconcileLobbyAiConfigLocked(r)
            it.changed(r, resetReady = true)
            schedulePartyExpiryLocked(r)
            return LeaveOutcome(r, false)
        }
        if (r.status == "lobby") {
            reconcileLobbyAiConfigLocked(r)
        }

        var gameUpdated = false
        val active = r.activeEngine
        if (r.status == "playing" && active != null) {
            val prevPhase = active.phase
            val wasSimultaneous = (active is ActiveGameEngine.NiuNiu) ||
                (active is ActiveGameEngine.Tuolaji && active.engine.isSimultaneousPhase())
            gameUpdated = when (active) {
                is ActiveGameEngine.Holdem -> active.engine.markPlayerLeft(playerId)
                is ActiveGameEngine.Doudizhu -> active.engine.markPlayerLeft(playerId)
                is ActiveGameEngine.NiuNiu -> active.engine.markPlayerLeft(playerId)
                is ActiveGameEngine.Zhajinhua -> active.engine.markPlayerLeft(playerId)
                is ActiveGameEngine.Tuolaji -> active.engine.markPlayerLeft(playerId)
                is ActiveGameEngine.PairGame -> active.engine.markPlayerLeft(playerId)
                is ActiveGameEngine.Tractor -> active.engine.markPlayerLeft(playerId)
            }
            syncChipsLocked(r)
            val forceReset = !wasSimultaneous || active.phase != prevPhase
            refreshTurnDeadlineLocked(r, forceReset = forceReset)
        }
        return LeaveOutcome(r, gameUpdated)
    }

    private fun maybeFailoverDisconnectedHostLocked(room: LanRoom, forceIfPastGrace: Boolean): Boolean {
        if (room.party != null) return false
        val host = room.players[room.hostId] ?: return false
        if (host.connected) return false
        val inTransferableState = room.status == "lobby" || room.activeEngine?.phase == "ended"
        if (!inTransferableState) return false
        if (forceIfPastGrace && host.disconnectedAt > 0L && System.currentTimeMillis() - host.disconnectedAt < hostFailoverGraceMs) {
            return false
        }
        val nextHost = room.players.values
            .filter { it.connected && it.playerId != room.hostId }
            .minByOrNull { it.seatIndex }
            ?: return false
        room.hostId = nextHost.playerId
        nextHost.ready = true
        return true
    }

    private fun syncChipsLocked(room: LanRoom) {
        if (room.activeEngine?.phase == "ended") room.party?.finish(room)
        val active = room.activeEngine ?: return
        when (active) {
            is ActiveGameEngine.Holdem -> {
                for (ep in active.engine.players) {
                    if (!ep.isAI) room.players[ep.playerId]?.chips = ep.chips
                }
            }
            is ActiveGameEngine.Doudizhu -> {
                for (ep in active.engine.players) {
                    if (!ep.isAI) room.players[ep.playerId]?.chips = ep.chips
                }
            }
            is ActiveGameEngine.NiuNiu -> {
                for (ep in active.engine.players) {
                    if (!ep.isAI) room.players[ep.playerId]?.chips = ep.chips
                }
            }
            is ActiveGameEngine.Zhajinhua -> {
                for (ep in active.engine.players) {
                    if (!ep.isAI) room.players[ep.playerId]?.chips = ep.chips
                }
            }
            is ActiveGameEngine.Tuolaji -> {
                for (ep in active.engine.players) {
                    if (!ep.isAI) room.players[ep.playerId]?.chips = ep.chips
                }
            }
            is ActiveGameEngine.PairGame -> active.engine.players.forEach {
                if (!it.isAI) room.players[it.playerId]?.chips = it.chips
            }
            is ActiveGameEngine.Tractor -> {
                for (ep in active.engine.players) {
                    if (!ep.isAI) room.players[ep.playerId]?.chips = ep.chips
                }
            }
        }
    }

    private fun refreshTurnDeadlineLocked(room: LanRoom, forceReset: Boolean = true) {
        val active = room.activeEngine
        if (active == null || (room.party != null && room.players.values.any { !it.connected })) {
            room.turnDeadlineTs = null
            return
        }
        when (active) {
            is ActiveGameEngine.Holdem -> {
                val eng = active.engine
                if (eng.phase !in HOLDEM_ACTIVE_PHASES || eng.runout || eng.turnSeat < 0) {
                    room.turnDeadlineTs = null
                    return
                }
                val actor = eng.getPlayerBySeat(eng.turnSeat)
                if (actor == null || actor.isAI) {
                    room.turnDeadlineTs = null
                    return
                }
                val isConnected = room.players[actor.playerId]?.connected == true
                val delayMs = computeHumanDelayMs(room.config.turnTimeoutSec, isConnected)
                room.turnDeadlineTs = if (delayMs > 0L) System.currentTimeMillis() + delayMs else null
            }

            is ActiveGameEngine.Doudizhu -> {
                val eng = active.engine
                if (eng.phase !in DDZ_ACTIVE_PHASES || eng.turnSeat < 0) {
                    room.turnDeadlineTs = null
                    return
                }
                val actor = eng.getPlayerBySeat(eng.turnSeat)
                if (actor == null || actor.isAiControlled) {
                    room.turnDeadlineTs = null
                    return
                }
                val isConnected = room.players[actor.playerId]?.connected == true
                val delayMs = computeHumanDelayMs(room.config.turnTimeoutSec, isConnected)
                room.turnDeadlineTs = if (delayMs > 0L) System.currentTimeMillis() + delayMs else null
            }

            is ActiveGameEngine.NiuNiu -> {
                val eng = active.engine
                if (eng.phase !in NIUNIU_ACTIVE_PHASES) {
                    room.turnDeadlineTs = null
                    return
                }
                val pendingHumans = eng.getPendingHumanPlayers()
                if (pendingHumans.isEmpty()) {
                    room.turnDeadlineTs = null
                    return
                }
                val anyOnline = pendingHumans.any { room.players[it.playerId]?.connected == true }
                val delayMs = computeHumanDelayMs(room.config.turnTimeoutSec, anyOnline)
                if (delayMs <= 0L) {
                    room.turnDeadlineTs = null
                    return
                }
                val targetTs = System.currentTimeMillis() + delayMs
                room.turnDeadlineTs = when {
                    forceReset || room.turnDeadlineTs == null -> targetTs
                    !anyOnline -> minOf(room.turnDeadlineTs!!, targetTs)
                    else -> room.turnDeadlineTs
                }
            }

            is ActiveGameEngine.Zhajinhua -> {
                val eng = active.engine
                if (eng.phase !in ZJH_ACTIVE_PHASES || eng.turnSeat < 0) {
                    room.turnDeadlineTs = null
                    return
                }
                val actor = eng.getPlayerBySeat(eng.turnSeat)
                if (actor == null || actor.isAiControlled) {
                    room.turnDeadlineTs = null
                    return
                }
                val isConnected = room.players[actor.playerId]?.connected == true
                val delayMs = computeHumanDelayMs(room.config.turnTimeoutSec, isConnected)
                room.turnDeadlineTs = if (delayMs > 0L) System.currentTimeMillis() + delayMs else null
            }

            is ActiveGameEngine.Tuolaji -> {
                val eng = active.engine
                if (eng.phase !in TUOLAJI_ACTIVE_PHASES) {
                    room.turnDeadlineTs = null
                    return
                }
                if (eng.isSimultaneousPhase()) {
                    val pendingHumans = eng.getPendingHumanPlayers()
                    if (pendingHumans.isEmpty()) {
                        room.turnDeadlineTs = null
                        return
                    }
                    val anyOnline = pendingHumans.any { room.players[it.playerId]?.connected == true }
                    val delayMs = computeHumanDelayMs(room.config.turnTimeoutSec, anyOnline)
                    if (delayMs <= 0L) {
                        room.turnDeadlineTs = null
                        return
                    }
                    val targetTs = System.currentTimeMillis() + delayMs
                    room.turnDeadlineTs = when {
                        forceReset || room.turnDeadlineTs == null -> targetTs
                        !anyOnline -> minOf(room.turnDeadlineTs!!, targetTs)
                        else -> room.turnDeadlineTs
                    }
                } else {
                    if (eng.turnSeat < 0) {
                        room.turnDeadlineTs = null
                        return
                    }
                    val actor = eng.getPlayerBySeat(eng.turnSeat)
                    if (actor == null || actor.isAiControlled) {
                        room.turnDeadlineTs = null
                        return
                    }
                    val isConnected = room.players[actor.playerId]?.connected == true
                    val delayMs = computeHumanDelayMs(room.config.turnTimeoutSec, isConnected)
                    room.turnDeadlineTs = if (delayMs > 0L) System.currentTimeMillis() + delayMs else null
                }
            }

            is ActiveGameEngine.PairGame -> {
                val actor = active.engine.actor
                val ms = if (actor==null || actor.isAI) 0L else
                    computeHumanDelayMs(room.config.turnTimeoutSec,room.players[actor.playerId]?.connected==true)
                room.turnDeadlineTs = if (ms>0L) System.currentTimeMillis()+ms else null
            }
            is ActiveGameEngine.Tractor -> {
                val eng = active.engine
                if (eng.phase !in TRACTOR_ACTIVE_PHASES || eng.turnSeat < 0) {
                    room.turnDeadlineTs = null
                    return
                }
                val actor = eng.getPlayerBySeat(eng.turnSeat)
                if (actor == null || actor.isAiControlled) {
                    room.turnDeadlineTs = null
                    return
                }
                val isConnected = room.players[actor.playerId]?.connected == true
                val delayMs = computeHumanDelayMs(room.config.turnTimeoutSec, isConnected)
                room.turnDeadlineTs = if (delayMs > 0L) System.currentTimeMillis() + delayMs else null
            }
        }
    }

    private fun computeHumanDelayMs(timeoutSec: Int, isConnected: Boolean): Long = when {
        !isConnected -> disconnectTurnGraceMs
        timeoutSec > 0 -> timeoutSec * 1000L
        else -> 0L
    }

    private fun kickDuplicate(roomCode: String, playerId: String, current: WsClientSession) {
        for ((sess, meta) in sessions.entries) {
            if (sess !== current && meta.roomCode == roomCode && meta.playerId == playerId) {
                meta.roomCode = null
                meta.playerId = null
                sendJson(sess, "error", JSONObject().put("code", "SESSION_REPLACED").put("message", "你的座位已在其他设备重连"))
                sess.close()
            }
        }
    }

    private fun clearAITimer(roomCode: String) {
        aiTasks.remove(roomCode)?.cancel(false)
    }

    private fun clearTurnTimeoutTimer(roomCode: String) {
        turnTimeoutTasks.remove(roomCode)?.cancel(false)
    }

    private fun clearRunoutTimer(roomCode: String) {
        runoutTasks.remove(roomCode)?.cancel(false)
    }

    private fun clearHostGraceTimer(roomCode: String) {
        hostGraceTasks.remove(roomCode)?.cancel(false)
    }

    // Only one hold timer per room. A cancelled callback can already be waiting for the lock.
    private fun schedulePartyExpiryLocked(room: LanRoom) {
        val party = room.party ?: return
        val code = room.roomCode
        val generation = ++party.expiryGeneration
        partyExpiryTasks.remove(code)?.cancel(false)
        if (scheduler.isShutdown) return
        val first = room.players.values.filterNot { it.connected }.minOfOrNull { it.disconnectedAt } ?: return
        val delay = max(1L, first + party.holdMs + 1L - System.currentTimeMillis())
        partyExpiryTasks[code] = scheduler.schedule({
            val notify = synchronized(this) {
                if (rooms[code] !== room || party.expiryGeneration != generation || scheduler.isShutdown)
                    return@synchronized false
                val now = System.currentTimeMillis()
                val expired = room.players.values.filter { party.expired(it, now) }
                for (player in expired) leaveLocked(code, player.playerId, "断线超过 3 分钟")
                if (expired.isEmpty()) schedulePartyExpiryLocked(room)
                expired.isNotEmpty() && rooms[code] === room
            }
            if (notify) broadcastRoom(room)
        }, delay, TimeUnit.MILLISECONDS)
    }

    private fun clearAllTimersForRoom(roomCode: String) {
        partyExpiryTasks.remove(roomCode)?.cancel(false)
        clearAITimer(roomCode)
        clearTurnTimeoutTimer(roomCode)
        clearRunoutTimer(roomCode)
        clearHostGraceTimer(roomCode)
    }

    private fun scheduleHostFailoverIfNeeded(room: LanRoom) {
        if (room.party != null) return
        val code = room.roomCode
        val needGrace = synchronized(this) {
            val r = rooms[code] ?: return@synchronized false
            val host = r.players[r.hostId] ?: return@synchronized false
            if (host.connected) return@synchronized false
            val transferable = r.status == "lobby" || r.activeEngine?.phase == "ended"
            val hasOnlineFallback = r.players.values.any { it.connected && it.playerId != r.hostId }
            transferable && hasOnlineFallback
        }
        if (!needGrace) {
            clearHostGraceTimer(code)
            return
        }
        if (hostGraceTasks.containsKey(code)) return

        hostGraceTasks[code] = scheduler.schedule({
            hostGraceTasks.remove(code)
            val transferredRoom = synchronized(this) {
                val r = rooms[code] ?: return@synchronized null
                if (maybeFailoverDisconnectedHostLocked(r, forceIfPastGrace = false)) r else null
            }
            if (transferredRoom != null) {
                broadcastRoom(transferredRoom)
                if (transferredRoom.status == "playing" && transferredRoom.activeEngine != null) {
                    broadcastGame(transferredRoom)
                }
            }
        }, hostFailoverGraceMs, TimeUnit.MILLISECONDS)
    }

    /**
     * 统一推进器：支持德州（全下跑马/AI/超时）、斗地主（AI/托管/超时）、明牌斗牛（并发 AI + 并发人类超时）与结算态房主顺延
     */
    @Synchronized
    private fun scheduleRoomProgression(room: LanRoom) {
        val code = room.roomCode
        if (rooms[code] !== room || scheduler.isShutdown) return
        val generation = room.party?.let { ++it.turnGeneration }
        if (room.party != null && room.players.values.any { !it.connected }) return
        clearAITimer(code)
        clearTurnTimeoutTimer(code)
        clearRunoutTimer(code)

        val task = synchronized(this) {
            val r = rooms[code] ?: return@synchronized NextTask.None
            val active = r.activeEngine ?: return@synchronized NextTask.None
            if (active.phase == "ended") {
                return@synchronized NextTask.HostGraceCheck
            }

            when (active) {
                is ActiveGameEngine.Holdem -> {
                    val eng = active.engine
                    if (eng.runout) return@synchronized NextTask.HoldemRunoutStep
                    if (eng.turnSeat < 0 || eng.phase !in HOLDEM_ACTIVE_PHASES) {
                        return@synchronized NextTask.None
                    }
                    val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized NextTask.None
                    if (actor.isAI) {
                        return@synchronized NextTask.HoldemAiTurn
                    }
                    val deadline = r.turnDeadlineTs ?: return@synchronized NextTask.None
                    val delay = max(100L, deadline - System.currentTimeMillis())
                    NextTask.HoldemHumanTimeout(actor.seatIndex, actor.playerId, delay)
                }

                is ActiveGameEngine.Doudizhu -> {
                    val eng = active.engine
                    if (eng.turnSeat < 0 || eng.phase !in DDZ_ACTIVE_PHASES) {
                        return@synchronized NextTask.None
                    }
                    val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized NextTask.None
                    if (actor.isAiControlled) {
                        return@synchronized NextTask.DdzAiTurn
                    }
                    val deadline = r.turnDeadlineTs ?: return@synchronized NextTask.None
                    val delay = max(100L, deadline - System.currentTimeMillis())
                    NextTask.DdzHumanTimeout(actor.seatIndex, actor.playerId, delay)
                }

                is ActiveGameEngine.NiuNiu -> {
                    val eng = active.engine
                    if (eng.phase !in NIUNIU_ACTIVE_PHASES) {
                        return@synchronized NextTask.None
                    }
                    val hasPendingAi = eng.getPendingAiPlayers().isNotEmpty()
                    val pendingHumans = eng.getPendingHumanPlayers()
                    val humanDelay = if (pendingHumans.isNotEmpty() && r.turnDeadlineTs != null) {
                        max(100L, r.turnDeadlineTs!! - System.currentTimeMillis())
                    } else null
                    if (!hasPendingAi && humanDelay == null) {
                        NextTask.None
                    } else {
                        NextTask.NiuNiuStep(hasPendingAi, humanDelay, eng.phase)
                    }
                }

                is ActiveGameEngine.Zhajinhua -> {
                    val eng = active.engine
                    if (eng.turnSeat < 0 || eng.phase !in ZJH_ACTIVE_PHASES) {
                        return@synchronized NextTask.None
                    }
                    val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized NextTask.None
                    if (actor.isAiControlled) {
                        return@synchronized NextTask.ZjhAiTurn
                    }
                    val deadline = r.turnDeadlineTs ?: return@synchronized NextTask.None
                    val delay = max(100L, deadline - System.currentTimeMillis())
                    NextTask.ZjhHumanTimeout(actor.seatIndex, actor.playerId, delay)
                }

                is ActiveGameEngine.Tuolaji -> {
                    val eng = active.engine
                    if (eng.phase !in TUOLAJI_ACTIVE_PHASES) {
                        return@synchronized NextTask.None
                    }
                    if (eng.isSimultaneousPhase()) {
                        val hasPendingAi = eng.getPendingAiPlayers().isNotEmpty()
                        val pendingHumans = eng.getPendingHumanPlayers()
                        val humanDelay = if (pendingHumans.isNotEmpty() && r.turnDeadlineTs != null) {
                            max(100L, r.turnDeadlineTs!! - System.currentTimeMillis())
                        } else null
                        if (!hasPendingAi && humanDelay == null) {
                            NextTask.None
                        } else {
                            NextTask.TuolajiStep(hasPendingAi, humanDelay, eng.phase)
                        }
                    } else {
                        if (eng.turnSeat < 0) return@synchronized NextTask.None
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized NextTask.None
                        if (actor.isAiControlled) {
                            return@synchronized NextTask.TuolajiAiTurn
                        }
                        val deadline = r.turnDeadlineTs ?: return@synchronized NextTask.None
                        val delay = max(100L, deadline - System.currentTimeMillis())
                        NextTask.TuolajiHumanTimeout(actor.seatIndex, actor.playerId, delay)
                    }
                }

                is ActiveGameEngine.PairGame -> {
                    if (r.players.values.none { it.connected }) return@synchronized NextTask.None
                    val eng = active.engine
                    val actor = eng.actor ?: return@synchronized NextTask.None
                    val deadline = r.turnDeadlineTs
                    val delay = if (actor.isAI) aiDelayMs else {
                        if (deadline==null) return@synchronized NextTask.None
                        max(100L,deadline-System.currentTimeMillis())
                    }
                    NextTask.PairMove(eng,eng.revision,actor.playerId,actor.isAI,deadline,delay)
                }
                is ActiveGameEngine.Tractor -> {
                    val eng = active.engine
                    if (eng.turnSeat < 0 || eng.phase !in TRACTOR_ACTIVE_PHASES) {
                        return@synchronized NextTask.None
                    }
                    val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized NextTask.None
                    if (actor.isAiControlled) {
                        return@synchronized NextTask.TractorAiTurn
                    }
                    val deadline = r.turnDeadlineTs ?: return@synchronized NextTask.None
                    val delay = max(100L, deadline - System.currentTimeMillis())
                    NextTask.TractorHumanTimeout(actor.seatIndex, actor.playerId, delay)
                }
            }
        }

        when (task) {
            NextTask.None -> Unit
            NextTask.HostGraceCheck -> scheduleHostFailoverIfNeeded(room)

            NextTask.HoldemRunoutStep -> {
                runoutTasks[code] = scheduler.schedule({
                    runoutTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        val eng = r.holdemEngine ?: return@synchronized null
                        if (!eng.runout) return@synchronized null
                        eng.stepRunout()
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, runoutStepDelayMs, TimeUnit.MILLISECONDS)
            }

            NextTask.HoldemAiTurn -> {
                aiTasks[code] = scheduler.schedule({
                    aiTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        val eng = r.holdemEngine ?: return@synchronized null
                        if (eng.runout || eng.turnSeat < 0) return@synchronized null
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized null
                        if (!actor.isAI) return@synchronized null
                        val legal = eng.getLegalActions(actor.playerId)
                        val dec = PokerAi.decide(eng, actor, legal)
                        eng.applyAction(actor.playerId, dec.action, dec.raiseTo, dec.speech)
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, aiDelayMs, TimeUnit.MILLISECONDS)
            }

            is NextTask.HoldemHumanTimeout -> {
                turnTimeoutTasks[code] = scheduler.schedule({
                    turnTimeoutTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        val eng = r.holdemEngine ?: return@synchronized null
                        if (eng.runout || eng.phase !in HOLDEM_ACTIVE_PHASES) return@synchronized null
                        if (eng.turnSeat != task.seatIndex) return@synchronized null
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized null
                        if (actor.playerId != task.playerId || actor.isAI) return@synchronized null

                        val legal = eng.getLegalActions(actor.playerId)
                        val disconnected = r.players[actor.playerId]?.connected != true
                        val autoAction = if (legal.canCheck) "check" else "fold"
                        val label = when {
                            autoAction == "check" -> "超时过牌"
                            disconnected -> "断线弃牌"
                            else -> "超时弃牌"
                        }
                        eng.applyAction(actor.playerId, autoAction, 0, "", actionTextOverride = label)
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, task.delayMs, TimeUnit.MILLISECONDS)
            }

            NextTask.DdzAiTurn -> {
                aiTasks[code] = scheduler.schedule({
                    aiTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        if (room !== r || r.party?.turnGeneration != generation) return@synchronized null
                        val eng = r.ddzEngine ?: return@synchronized null
                        if (eng.phase !in DDZ_ACTIVE_PHASES || eng.turnSeat < 0) return@synchronized null
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized null
                        if (!actor.isAiControlled) return@synchronized null
                        val dec = eng.decideAI(actor)
                        eng.applyAction(actor.playerId, dec.action, bid = dec.bid, cardIds = dec.cardIds, speech = dec.speech)
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, aiDelayMs, TimeUnit.MILLISECONDS)
            }

            is NextTask.DdzHumanTimeout -> {
                turnTimeoutTasks[code] = scheduler.schedule({
                    turnTimeoutTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        if (room !== r || r.party?.turnGeneration != generation) return@synchronized null
                        val eng = r.ddzEngine ?: return@synchronized null
                        if (eng.phase !in DDZ_ACTIVE_PHASES || eng.turnSeat != task.seatIndex) return@synchronized null
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized null
                        if (actor.playerId != task.playerId || actor.isAiControlled) return@synchronized null
                        val disconnected = r.players[actor.playerId]?.connected != true
                        eng.autoActForTimeout(actor.playerId, disconnected)
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, task.delayMs, TimeUnit.MILLISECONDS)
            }

            is NextTask.NiuNiuStep -> {
                if (task.hasPendingAi) {
                    aiTasks[code] = scheduler.schedule({
                        aiTasks.remove(code)
                        val updated = synchronized(this) {
                            val r = rooms[code] ?: return@synchronized null
                            val eng = r.niuniuEngine ?: return@synchronized null
                            if (eng.phase !in NIUNIU_ACTIVE_PHASES) return@synchronized null
                            val ai = eng.getPendingAiPlayers().firstOrNull() ?: return@synchronized null
                            val prevPhase = eng.phase
                            val dec = eng.decideAI(ai)
                            eng.applyAction(ai.playerId, dec.action, dec.mult, dec.speech)
                            syncChipsLocked(r)
                            refreshTurnDeadlineLocked(r, forceReset = eng.phase != prevPhase)
                            r
                        }
                        if (updated != null) {
                            broadcastGame(updated)
                            scheduleRoomProgression(updated)
                        }
                    }, aiDelayMs, TimeUnit.MILLISECONDS)
                }

                if (task.humanTimeoutDelayMs != null) {
                    turnTimeoutTasks[code] = scheduler.schedule({
                        turnTimeoutTasks.remove(code)
                        val updated = synchronized(this) {
                            val r = rooms[code] ?: return@synchronized null
                            val eng = r.niuniuEngine ?: return@synchronized null
                            if (eng.phase != task.phaseSnapshot) return@synchronized null
                            val pendingHumans = eng.getPendingHumanPlayers()
                            if (pendingHumans.isEmpty()) return@synchronized null
                            val allDisconnected = pendingHumans.all { r.players[it.playerId]?.connected != true }
                            val prevPhase = eng.phase
                            eng.autoActPendingHumans(if (allDisconnected) "disconnect" else "timeout")
                            syncChipsLocked(r)
                            refreshTurnDeadlineLocked(r, forceReset = eng.phase != prevPhase)
                            r
                        }
                        if (updated != null) {
                            broadcastGame(updated)
                            scheduleRoomProgression(updated)
                        }
                    }, task.humanTimeoutDelayMs, TimeUnit.MILLISECONDS)
                }
            }

            NextTask.ZjhAiTurn -> {
                aiTasks[code] = scheduler.schedule({
                    aiTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        val eng = r.zjhEngine ?: return@synchronized null
                        if (eng.phase !in ZJH_ACTIVE_PHASES || eng.turnSeat < 0) return@synchronized null
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized null
                        if (!actor.isAiControlled) return@synchronized null
                        val dec = eng.decideAI(actor)
                        eng.applyAction(
                            actor.playerId,
                            dec.action,
                            stake = dec.stake,
                            targetSeat = dec.targetSeat,
                            speech = dec.speech,
                        )
                        syncChipsLocked(r)
                        if (dec.action != "look") {
                            refreshTurnDeadlineLocked(r, forceReset = true)
                        }
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, aiDelayMs, TimeUnit.MILLISECONDS)
            }

            is NextTask.ZjhHumanTimeout -> {
                turnTimeoutTasks[code] = scheduler.schedule({
                    turnTimeoutTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        val eng = r.zjhEngine ?: return@synchronized null
                        if (eng.phase !in ZJH_ACTIVE_PHASES || eng.turnSeat != task.seatIndex) return@synchronized null
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized null
                        if (actor.playerId != task.playerId || actor.isAiControlled) return@synchronized null
                        val disconnected = r.players[actor.playerId]?.connected != true
                        eng.autoActForTimeout(actor.playerId, disconnected)
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, task.delayMs, TimeUnit.MILLISECONDS)
            }

            is NextTask.TuolajiStep -> {
                if (task.hasPendingAi) {
                    aiTasks[code] = scheduler.schedule({
                        aiTasks.remove(code)
                        val updated = synchronized(this) {
                            val r = rooms[code] ?: return@synchronized null
                            val eng = r.tuolajiEngine ?: return@synchronized null
                            if (!eng.isSimultaneousPhase()) return@synchronized null
                            val ai = eng.getPendingAiPlayers().firstOrNull() ?: return@synchronized null
                            val prevPhase = eng.phase
                            val dec = eng.decideAI(ai)
                            eng.applyAction(ai.playerId, dec.action, mult = dec.mult, speech = dec.speech)
                            syncChipsLocked(r)
                            refreshTurnDeadlineLocked(r, forceReset = eng.phase != prevPhase)
                            r
                        }
                        if (updated != null) {
                            broadcastGame(updated)
                            scheduleRoomProgression(updated)
                        }
                    }, aiDelayMs, TimeUnit.MILLISECONDS)
                }

                if (task.humanTimeoutDelayMs != null) {
                    turnTimeoutTasks[code] = scheduler.schedule({
                        turnTimeoutTasks.remove(code)
                        val updated = synchronized(this) {
                            val r = rooms[code] ?: return@synchronized null
                            val eng = r.tuolajiEngine ?: return@synchronized null
                            if (!eng.isSimultaneousPhase() || eng.phase != task.phaseSnapshot) return@synchronized null
                            val pendingHumans = eng.getPendingHumanPlayers()
                            if (pendingHumans.isEmpty()) return@synchronized null
                            val allDisconnected = pendingHumans.all { r.players[it.playerId]?.connected != true }
                            val prevPhase = eng.phase
                            eng.autoActPendingHumans(if (allDisconnected) "disconnect" else "timeout")
                            syncChipsLocked(r)
                            refreshTurnDeadlineLocked(r, forceReset = eng.phase != prevPhase)
                            r
                        }
                        if (updated != null) {
                            broadcastGame(updated)
                            scheduleRoomProgression(updated)
                        }
                    }, task.humanTimeoutDelayMs, TimeUnit.MILLISECONDS)
                }
            }

            NextTask.TuolajiAiTurn -> {
                aiTasks[code] = scheduler.schedule({
                    aiTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        val eng = r.tuolajiEngine ?: return@synchronized null
                        if (eng.phase !in TUOLAJI_ACTIVE_PHASES || eng.isSimultaneousPhase() || eng.turnSeat < 0) {
                            return@synchronized null
                        }
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized null
                        if (!actor.isAiControlled) return@synchronized null
                        val dec = eng.decideAI(actor)
                        eng.applyAction(
                            actor.playerId,
                            dec.action,
                            stake = dec.stake,
                            targetSeat = dec.targetSeat,
                            mult = dec.mult,
                            speech = dec.speech,
                        )
                        syncChipsLocked(r)
                        if (dec.action != "look") {
                            refreshTurnDeadlineLocked(r, forceReset = true)
                        }
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, aiDelayMs, TimeUnit.MILLISECONDS)
            }

            is NextTask.TuolajiHumanTimeout -> {
                turnTimeoutTasks[code] = scheduler.schedule({
                    turnTimeoutTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        val eng = r.tuolajiEngine ?: return@synchronized null
                        if (eng.phase !in TUOLAJI_ACTIVE_PHASES || eng.isSimultaneousPhase() || eng.turnSeat != task.seatIndex) {
                            return@synchronized null
                        }
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized null
                        if (actor.playerId != task.playerId || actor.isAiControlled) return@synchronized null
                        val disconnected = r.players[actor.playerId]?.connected != true
                        eng.autoActForTimeout(actor.playerId, disconnected)
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, task.delayMs, TimeUnit.MILLISECONDS)
            }

            is NextTask.PairMove -> {
                val queue = if (task.isAI) aiTasks else turnTimeoutTasks
                queue[code] = scheduler.schedule({
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        if (room !== r || r.party?.turnGeneration != generation) return@synchronized null
                        val eng = (r.activeEngine as? ActiveGameEngine.PairGame)?.engine ?: return@synchronized null
                        // Discard stale jobs after reconnects, changes of controller or a new deal.
                        if (task.engine !== eng || eng.revision!=task.revision || eng.actor?.playerId!=task.actor ||
                            eng.actor?.isAI!=task.isAI || task.deadline!=r.turnDeadlineTs ||
                            r.players.values.none { it.connected }) return@synchronized null
                        eng.act(task.actor,eng.suggest())
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r)
                        r
                    }
                    if (updated!=null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                },task.delay,TimeUnit.MILLISECONDS)
            }
            NextTask.TractorAiTurn -> {
                aiTasks[code] = scheduler.schedule({
                    aiTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        val eng = r.tractorEngine ?: return@synchronized null
                        if (eng.phase !in TRACTOR_ACTIVE_PHASES || eng.turnSeat < 0) return@synchronized null
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized null
                        if (!actor.isAiControlled) return@synchronized null
                        val dec = eng.decideAI(actor)
                        eng.applyAction(
                            actor.playerId,
                            dec.action,
                            suit = dec.suit,
                            strength = dec.strength,
                            cardIds = dec.cardIds,
                            speech = dec.speech,
                        )
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, aiDelayMs, TimeUnit.MILLISECONDS)
            }

            is NextTask.TractorHumanTimeout -> {
                turnTimeoutTasks[code] = scheduler.schedule({
                    turnTimeoutTasks.remove(code)
                    val updated = synchronized(this) {
                        val r = rooms[code] ?: return@synchronized null
                        val eng = r.tractorEngine ?: return@synchronized null
                        if (eng.phase !in TRACTOR_ACTIVE_PHASES || eng.turnSeat != task.seatIndex) return@synchronized null
                        val actor = eng.getPlayerBySeat(eng.turnSeat) ?: return@synchronized null
                        if (actor.playerId != task.playerId || actor.isAiControlled) return@synchronized null
                        val disconnected = r.players[actor.playerId]?.connected != true
                        eng.autoActForTimeout(actor.playerId, disconnected)
                        syncChipsLocked(r)
                        refreshTurnDeadlineLocked(r, forceReset = true)
                        r
                    }
                    if (updated != null) {
                        broadcastGame(updated)
                        scheduleRoomProgression(updated)
                    }
                }, task.delayMs, TimeUnit.MILLISECONDS)
            }
        }
    }

    private fun buildLobbySeatsLocked(room: LanRoom): List<EnginePlayerInput> {
        val humansBySeat = room.players.values.associateBy { it.seatIndex }
        val aiNeeded = aiNeededForLobbyLocked(room)

        val out = mutableListOf<EnginePlayerInput>()
        var aiCount = 0
        for (seat in 0 until room.config.maxSeats) {
            val h = humansBySeat[seat]
            if (h != null) {
                out.add(EnginePlayerInput(h.playerId, seat, h.nickname, h.avatar, false, h.chips, null))
            } else if (aiCount < aiNeeded) {
                val prof = PokerAi.ROSTER[aiCount % PokerAi.ROSTER.size]
                out.add(EnginePlayerInput("ai_$seat", seat, "${prof.name} (AI)", prof.avatar, true, room.config.startingChips, prof))
                aiCount++
            }
        }
        return out
    }

    private fun serializeRoom(room: LanRoom): JSONObject = synchronized(this) {
        val seatsArr = JSONArray()
        val humansBySeat = room.players.values.associateBy { it.seatIndex }
        val aiNeeded = aiNeededForLobbyLocked(room)
        var aiAssigned = 0
        for (seat in 0 until room.config.maxSeats) {
            val h = humansBySeat[seat]
            if (h != null) {
                seatsArr.put(
                    JSONObject()
                        .put("seatIndex", seat)
                        .put("playerId", h.playerId)
                        .apply { if (room.party != null) put("member", h.partyMember) }
                        .put("nickname", h.nickname)
                        .put("avatar", h.avatar)
                        .put("isAI", false)
                        .put("isHost", h.playerId == room.hostId)
                        .put("ready", h.ready)
                        .put("connected", h.connected)
                        .put("chips", h.chips)
                )
            } else if (aiAssigned < aiNeeded) {
                val prof = PokerAi.ROSTER[aiAssigned % PokerAi.ROSTER.size]
                seatsArr.put(
                    JSONObject()
                        .put("seatIndex", seat)
                        .put("playerId", "ai_$seat")
                        .put("nickname", "${prof.name} (AI)")
                        .put("avatar", prof.avatar)
                        .put("isAI", true)
                        .put("isHost", false)
                        .put("ready", true)
                        .put("connected", true)
                        .put("chips", room.config.startingChips)
                )
                aiAssigned++
            }
        }
        val total = seatsArr.length()
        val validSeatCount = when (room.config.gameType) {
            "doudizhu", "mahstar" -> total == 3
            in FOUR_PLAYER_GAMES -> total == 4
            else -> total in 2..8
        }
        JSONObject()
            .put("roomCode", room.roomCode)
            .put("status", room.status)
            .apply { room.party?.let { put("party", it.snapshot(room)) } }
            .put("hostId", room.hostId)
            .put(
                "config",
                JSONObject()
                    .put("gameType", room.config.gameType)
                    .apply { if (room.party != null) put("walletMode", "casual") }
                    .put("maxSeats", room.config.maxSeats)
                    .put("smallBlind", room.config.smallBlind)
                    .put("bigBlind", room.config.bigBlind)
                    .put("baseBet", room.config.baseBet)
                    .put("startingChips", room.config.startingChips)
                    .put("fillWithAI", room.config.fillWithAI)
                    .put("aiCount", room.config.aiCount)
                    .put("turnTimeoutSec", room.config.turnTimeoutSec)
                    .put("ddzBidMode", room.config.ddzBidMode)
                    .put("tuolajiMode", room.config.tuolajiMode)
            )
            .put("humanCount", room.players.size)
            .put("totalSeated", total)
            .put("canStart", validSeatCount && room.players.values.all { it.ready && (room.party == null || it.connected) })
            .put("seats", seatsArr)
    }

    private fun buildGameView(room: LanRoom, viewerId: String): JSONObject = synchronized(this) {
        val active = room.activeEngine!!
        val connectedMap = room.players.mapValues { it.value.connected }

        return@synchronized when (active) {
            is ActiveGameEngine.Doudizhu -> active.engine.buildViewJson(
                viewerPlayerId = viewerId,
                roomCode = room.roomCode,
                hostId = room.hostId,
                turnDeadlineTs = room.turnDeadlineTs,
                turnTimeoutSec = room.config.turnTimeoutSec,
                connectedMap = connectedMap,
            )

            is ActiveGameEngine.NiuNiu -> active.engine.buildViewJson(
                viewerPlayerId = viewerId,
                roomCode = room.roomCode,
                hostId = room.hostId,
                turnDeadlineTs = room.turnDeadlineTs,
                turnTimeoutSec = room.config.turnTimeoutSec,
                connectedMap = connectedMap,
            )

            is ActiveGameEngine.Zhajinhua -> active.engine.buildViewJson(
                viewerPlayerId = viewerId,
                roomCode = room.roomCode,
                hostId = room.hostId,
                turnDeadlineTs = room.turnDeadlineTs,
                turnTimeoutSec = room.config.turnTimeoutSec,
                connectedMap = connectedMap,
            )

            is ActiveGameEngine.Tuolaji -> active.engine.buildViewJson(
                viewerPlayerId = viewerId,
                roomCode = room.roomCode,
                hostId = room.hostId,
                turnDeadlineTs = room.turnDeadlineTs,
                turnTimeoutSec = room.config.turnTimeoutSec,
                connectedMap = connectedMap,
            )

            is ActiveGameEngine.PairGame -> active.engine.view(viewerId,room,connectedMap)
            is ActiveGameEngine.Tractor -> active.engine.buildViewJson(
                viewerPlayerId = viewerId,
                roomCode = room.roomCode,
                hostId = room.hostId,
                turnDeadlineTs = room.turnDeadlineTs,
                turnTimeoutSec = room.config.turnTimeoutSec,
                connectedMap = connectedMap,
            )

            is ActiveGameEngine.Holdem -> buildHoldemGameViewLocked(room, active.engine, viewerId)
        }.apply {
            room.party?.stampGame(this)
        }
    }

    private fun buildHoldemGameViewLocked(room: LanRoom, eng: HoldemEngine, viewerId: String): JSONObject {
        val viewer = eng.getPlayerById(viewerId)
        val legal = eng.getLegalActions(viewerId)

        val boardArr = JSONArray()
        for (c in eng.board) {
            boardArr.put(JSONObject().put("suit", c.suit).put("color", c.color).put("label", c.label).put("value", c.value))
        }

        val seatsArr = JSONArray()
        for (p in eng.players) {
            val canSee = p.playerId == viewerId || (eng.revealAll && !p.folded)
            val cardsArr = JSONArray()
            for (c in p.cards) {
                if (canSee) {
                    cardsArr.put(JSONObject().put("suit", c.suit).put("color", c.color).put("label", c.label).put("value", c.value))
                } else {
                    cardsArr.put(JSONObject().put("hidden", true))
                }
            }
            val connected = if (p.isAI) true else (room.players[p.playerId]?.connected == true)
            seatsArr.put(
                JSONObject()
                    .put("seatIndex", p.seatIndex)
                    .put("playerId", p.playerId)
                    .put("nickname", p.nickname)
                    .put("avatar", p.avatar)
                    .put("isAI", p.isAI)
                    .put("isHost", p.playerId == room.hostId)
                    .put("connected", connected)
                    .put("chips", p.chips)
                    .put("sittingOut", p.sittingOut)
                    .put("bet", p.bet)
                    .put("totalBet", p.totalBet)
                    .put("folded", p.folded)
                    .put("allIn", p.allIn)
                    .put("actionText", p.actionText)
                    .put("handName", if (canSee) p.handName else "")
                    .put("winner", p.winner)
                    .put("wonAmount", p.wonAmount)
                    .put("bubble", p.bubble)
                    .put("cards", cardsArr)
            )
        }

        val winnersArr = JSONArray()
        for (wid in eng.lastWinnerIds) winnersArr.put(JSONObject().put("playerId", wid))

        return JSONObject()
            .put("gameType", "holdem")
            .put("roomCode", room.roomCode)
            .put("hostId", room.hostId)
            .put("handNo", eng.handNo)
            .put("phase", eng.phase)
            .put("pot", eng.pot)
            .put("currentBet", eng.currentBet)
            .put("minRaise", eng.minRaise)
            .put("smallBlind", eng.smallBlind)
            .put("bigBlind", eng.bigBlind)
            .put("dealerSeat", eng.dealerSeat)
            .put("sbSeat", eng.sbSeat)
            .put("bbSeat", eng.bbSeat)
            .put("turnSeat", eng.turnSeat)
            .put("turnDeadlineTs", room.turnDeadlineTs ?: JSONObject.NULL)
            .put("turnTimeoutSec", room.config.turnTimeoutSec)
            .put("runout", eng.runout)
            .put("board", boardArr)
            .put("revealAll", eng.revealAll)
            .put("message", eng.message)
            .put("lastEvent", JSONObject().put("type", eng.lastEventType).put("winners", winnersArr))
            .put("myPlayerId", viewer?.playerId ?: JSONObject.NULL)
            .put("mySeatIndex", viewer?.seatIndex ?: -1)
            .put("myHandName", eng.getViewerHandName(viewerId))
            .put(
                "legalActions",
                JSONObject()
                    .put("isMyTurn", legal.isMyTurn)
                    .put("canFold", legal.canFold)
                    .put("canCheck", legal.canCheck)
                    .put("canCall", legal.canCall)
                    .put("callAmount", legal.callAmount)
                    .put("canRaise", legal.canRaise)
                    .put("minRaiseTo", legal.minRaiseTo)
                    .put("maxRaiseTo", legal.maxRaiseTo)
                    .put("canAllIn", legal.canAllIn)
            )
            .put("seats", seatsArr)
    }

    private fun broadcastRoom(room: LanRoom) {
        val payload = synchronized(this) {
            if (rooms[room.roomCode] !== room) return
            JSONObject().put("room", serializeRoom(room))
        }
        for ((sess, meta) in sessions.entries) {
            if (meta.roomCode == room.roomCode) sendJson(sess, "room_state", payload)
        }
    }

    private fun broadcastGame(room: LanRoom) {
        if (room.activeEngine == null) return
        if (room.party != null && room.activeEngine?.phase == "ended") broadcastRoom(room)
        for ((sess, meta) in sessions.entries) {
            val pid = meta.playerId
            if (meta.roomCode == room.roomCode && pid != null) {
                val view = synchronized(this) {
                    if (rooms[room.roomCode] !== room || room.activeEngine == null) return
                    if (pid !in room.players) null else buildGameView(room, pid)
                }
                if (view != null) sendJson(sess, "game_state", view)
            }
        }
    }

    private fun broadcastEmote(roomCode: String, emotePayload: JSONObject) {
        for ((sess, meta) in sessions.entries) {
            if (meta.roomCode == roomCode) {
                sendJson(sess, "emote", emotePayload)
            }
        }
    }

    private fun sendJson(session: WsClientSession, type: String, payload: JSONObject, reqId: String? = null) {
        val root = JSONObject().put("type", type).put("payload", payload)
        if (reqId != null) root.put("reqId", reqId)
        session.sendText(root.toString())
    }

    private fun normalizeConfig(input: JSONObject, prev: RoomConfig?, minRequired: Int): RoomConfig {
        val base = prev ?: RoomConfig()
        val rawGameType = if (input.has("gameType") && !input.isNull("gameType")) {
            input.optString("gameType", "").trim().lowercase()
        } else {
            ""
        }
        val gameType = if (rawGameType.isEmpty()) {
            if (base.gameType in VALID_GAME_TYPES) base.gameType else "holdem"
        } else {
            if (rawGameType !in VALID_GAME_TYPES) {
                throw EngineException("INVALID_GAME_TYPE", "不支持的游戏类型: $rawGameType")
            }
            rawGameType
        }

        val sb = input.optInt("smallBlind", base.smallBlind).coerceIn(1, 10000)
        val bb = input.optInt("bigBlind", max(sb, base.bigBlind)).coerceIn(sb, sb * 50)
        val baseBet = input.optInt("baseBet", base.baseBet).coerceIn(1, 10000)
        val minChips = if (gameType == "holdem") bb * 2 else baseBet * 2
        val chips = input.optInt("startingChips", max(minChips, base.startingChips)).coerceIn(minChips, 1_000_000)
        val timeout = if (input.has("turnTimeoutSec")) {
            val rawTimeout = input.optInt("turnTimeoutSec", base.turnTimeoutSec)
            if (rawTimeout <= 0) 0 else rawTimeout.coerceIn(10, 120)
        } else {
            base.turnTimeoutSec
        }

        val rawBidMode = if (input.has("ddzBidMode") && !input.isNull("ddzBidMode")) {
            input.optString("ddzBidMode", "").trim().lowercase()
        } else {
            ""
        }
        val ddzBidMode = when (rawBidMode) {
            "rob", "score" -> rawBidMode
            "" -> if (base.ddzBidMode == "score") "score" else "rob"
            else -> "rob"
        }

        val rawTuolajiMode = if (input.has("tuolajiMode") && !input.isNull("tuolajiMode")) {
            input.optString("tuolajiMode", "").trim().lowercase()
        } else {
            ""
        }
        val tuolajiMode = when (rawTuolajiMode) {
            "dream", "classic" -> rawTuolajiMode
            "" -> if (base.tuolajiMode == "classic") "classic" else "dream"
            else -> "dream"
        }

        if (gameType == "doudizhu" || gameType == "mahstar") {
            if (minRequired > 3) {
                throw EngineException("TOO_MANY_HUMANS_FOR_DDZ", "三人桌最多支持 3 名真人，当前已有 ${minRequired} 名真人")
            }
            val aiNeeded = max(0, 3 - minRequired)
            return RoomConfig(
                gameType = gameType,
                maxSeats = 3,
                smallBlind = sb,
                bigBlind = bb,
                baseBet = baseBet,
                startingChips = chips,
                fillWithAI = minRequired < 3,
                aiCount = aiNeeded,
                turnTimeoutSec = timeout,
                ddzBidMode = ddzBidMode,
                tuolajiMode = tuolajiMode,
            )
        }

        if (gameType in FOUR_PLAYER_GAMES) {
            if (minRequired > 4) {
                throw EngineException("TOO_MANY_HUMANS_FOR_${gameType.uppercase()}", "四人桌最多支持 4 名真人，当前已有 ${minRequired} 名真人")
            }
            val aiNeeded = max(0, 4 - minRequired)
            return RoomConfig(
                gameType = gameType,
                maxSeats = 4,
                smallBlind = sb,
                bigBlind = bb,
                baseBet = baseBet,
                startingChips = chips,
                fillWithAI = minRequired < 4,
                aiCount = aiNeeded,
                turnTimeoutSec = timeout,
                ddzBidMode = ddzBidMode,
                tuolajiMode = tuolajiMode,
            )
        }

        val maxSeats = if ((base.gameType == "doudizhu" || base.gameType == "mahstar" || base.gameType in FOUR_PLAYER_GAMES) && !input.has("maxSeats")) {
            max(6, minRequired).coerceIn(2, 8)
        } else {
            input.optInt("maxSeats", base.maxSeats).coerceIn(2, 8)
        }
        if (maxSeats < minRequired) {
            throw EngineException("SEATS_OCCUPIED", "座位数不能小于当前真人数 $minRequired")
        }
        val fill = if (input.has("fillWithAI")) input.optBoolean("fillWithAI", base.fillWithAI) else base.fillWithAI
        val maxAi = max(0, maxSeats - max(1, minRequired))
        val ai = if (fill) input.optInt("aiCount", base.aiCount).coerceIn(0, maxAi) else 0

        return RoomConfig(
            gameType = gameType,
            maxSeats = maxSeats,
            smallBlind = sb,
            bigBlind = bb,
            baseBet = baseBet,
            startingChips = chips,
            fillWithAI = fill,
            aiCount = ai,
            turnTimeoutSec = timeout,
            ddzBidMode = ddzBidMode,
            tuolajiMode = tuolajiMode,
        )
    }

    private fun generateRoomCodeLocked(): String {
        repeat(64) {
            val sb = StringBuilder(4)
            repeat(4) { sb.append(codeAlphabet[rng.nextInt(codeAlphabet.length)]) }
            val code = sb.toString()
            if (!rooms.containsKey(code)) return code
        }
        throw EngineException("ROOM_CODE_EXHAUSTED", "无法分配房间号")
    }

    private fun genId(prefix: String): String = "${prefix}_${genHex(6)}"

    private fun genHex(bytes: Int): String {
        val buf = ByteArray(bytes)
        rng.nextBytes(buf)
        return buf.joinToString("") { "%02x".format(it) }
    }

    private fun takeCodePoints(raw: String, maxCount: Int): String {
        if (raw.isEmpty() || maxCount <= 0) return ""
        val sb = StringBuilder()
        var i = 0
        var count = 0
        while (i < raw.length && count < maxCount) {
            val cp = raw.codePointAt(i)
            sb.appendCodePoint(cp)
            i += Character.charCount(cp)
            count++
        }
        return sb.toString()
    }

    private fun sanitizeNick(raw: String, fallback: String): String {
        val c = takeCodePoints(raw.trim().replace(Regex("\\s+"), " "), 16)
        return c.ifEmpty { fallback }
    }

    private fun sanitizeAvatar(raw: String, fallback: String): String {
        val s = takeCodePoints(raw.trim(), 2)
        return s.ifEmpty { fallback }
    }

    companion object {
        val SERVER_VERSION = com.gupc.westernpokerlan.BuildConfig.VERSION_NAME + "-android"
        private val FOUR_PLAYER_GAMES = setOf("tractor", "guandan", "bridge", "mahclassic", "mahblood", "mahred") + ScriptTableHost.bluffModes
        private val VALID_GAME_TYPES = setOf("holdem", "doudizhu", "niuniu", "zhajinhua", "tuolaji", "mahstar") + FOUR_PLAYER_GAMES
        private val HOLDEM_ACTIVE_PHASES = setOf("preflop", "flop", "turn", "river")
        private val DDZ_ACTIVE_PHASES = setOf("bidding", "playing")
        private val NIUNIU_ACTIVE_PHASES = setOf("robbing", "betting")
        private val ZJH_ACTIVE_PHASES = setOf("betting")
        private val TUOLAJI_ACTIVE_PHASES = setOf("betting", "opening")
        private val TRACTOR_ACTIVE_PHASES = setOf("calling", "burying", "playing")
    }
}
