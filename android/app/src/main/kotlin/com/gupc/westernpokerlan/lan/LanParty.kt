package com.gupc.westernpokerlan.lan

import org.json.JSONObject
import java.util.UUID

/** Owned by LanRoomManager's monitor. No cloud identity, game snapshots or money. */
internal class LanParty(val holdMs: Long = HOLD_MS) {
    companion object {
        const val VERSION = 1
        const val HOLD_MS = 180_000L
        const val MAX_HANDS = 100
        val modes = listOf("bluffcard", "bluffdice", "doudizhu")

        fun advertise(response: JSONObject): JSONObject = response
            .put("partyVersion", VERSION).put("partyModes", modes.array())

        fun requireVersion(payload: JSONObject) {
            if (payload.optInt("partyVersion", 0) != VERSION)
                throw EngineException("PARTY_VERSION", "请升级客户端后再加入聚会")
        }

        fun checkConfig(config: RoomConfig, payload: JSONObject) {
            if (config.gameType !in modes)
                throw EngineException("PARTY_MODE", "聚会仅支持吹牛B纸牌、骰子和斗地主")
            if (!payload.optString("walletMode", "casual").equals("casual", ignoreCase = true))
                throw EngineException("PARTY_CASUAL", "聚会只计桌分，不能使用金币")
        }
    }

    val id = UUID.randomUUID().toString()
    private var key = UUID.randomUUID().toString()
    private var nextMember = 1
    private var revision = 0L
    private val history = mutableListOf<JSONObject>()
    private data class Participant(val id: String, val nickname: String, val member: Int?)
    private var roster: List<Participant>? = null
    var turnGeneration = 0L
    var expiryGeneration = 0L

    fun expired(player: HumanPlayer, now: Long): Boolean =
        !player.connected && now > player.disconnectedAt + holdMs

    fun changed(room: LanRoom, resetReady: Boolean = false) {
        key = UUID.randomUUID().toString()
        turnGeneration++
        if (room.players[room.hostId]?.connected != true) {
            room.players.values.filter { it.connected }.minByOrNull { it.seatIndex }?.let {
                room.hostId = it.playerId
                it.ready = true
            }
        }
        for (player in room.players.values) {
            if (player.partyMember == 0) player.partyMember = nextMember++
            if (resetReady) player.ready = player.playerId == room.hostId
        }
    }

    fun checkAction(room: LanRoom, type: String, payload: JSONObject) {
        if (type == "send_emote") return
        if (type == "rebuy" || type == "send_interaction")
            throw EngineException("PARTY_CASUAL", "聚会不使用金币，可发送免费表情")
        if (payload.optString("partyKey", "") != key)
            throw EngineException("PARTY_STALE", "牌桌已更新，请重新确认")
        if (room.players.values.any { !it.connected })
            throw EngineException("PARTY_PAUSED", "有玩家断线，请等待重连或保座结束")
        if (roster != null && type in listOf("next_hand", "end_party", "return_to_lobby"))
            throw EngineException("GAME_IN_PROGRESS", "请先完成本局")
        if ((type == "start_game" || type == "next_hand") && history.size >= MAX_HANDS)
            throw EngineException("PARTY_FULL", "战报已满，请结束聚会后另开一场")
    }

    fun begin(room: LanRoom, seats: List<EnginePlayerInput>) {
        changed(room)
        roster = seats.map { Participant(it.playerId, it.nickname, room.players[it.playerId]?.partyMember) }
    }

    // Consume the roster once, before a new engine can reuse the same hand or seat number.
    fun finish(room: LanRoom, interruption: String = "") {
        val participants = roster ?: return
        val engine = room.activeEngine ?: return
        val reason = if (engine.phase == "ended") "" else interruption.ifBlank { return }
        val players = participants.map { p ->
            val row = teamJson("nickname" to p.nickname, "member" to p.member, "isAI" to (p.member == null))
            if (reason.isEmpty()) {
                when (engine) {
                    is ActiveGameEngine.Doudizhu -> {
                        val player = engine.engine.players.single { it.playerId == p.id }
                        row.put("won", player.winner).put("delta", player.deltaChips)
                    }
                    is ActiveGameEngine.PairGame -> {
                        val player = engine.engine.players.single { it.playerId == p.id }
                        row.put("won", player.winner).put("delta", player.delta)
                    }
                    else -> error("Unexpected party game")
                }
            }
            row
        }
        history.add(teamJson("number" to history.size + 1, "gameType" to room.config.gameType,
            "reason" to reason, "players" to players.array()))
        roster = null
        changed(room)
    }

    fun report() = teamJson("id" to id, "history" to history.array())

    fun stampGame(view: JSONObject) {
        view.put("party", true).put("walletMode", "casual").put("partyId", id).put("partyKey", key)
    }

    fun snapshot(room: LanRoom): JSONObject = report()
        .put("revision", ++revision)
        .put("key", key).put("maxHands", MAX_HANDS).put("active", roster != null)
        .put("serverNow", System.currentTimeMillis())
        .put("waiting", room.players.values.filterNot { it.connected }.map {
            teamJson("nickname" to it.nickname, "until" to it.disconnectedAt + holdMs)
        }.array())
}
