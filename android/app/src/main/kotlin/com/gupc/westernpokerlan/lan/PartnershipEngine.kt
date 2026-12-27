package com.gupc.westernpokerlan.lan

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.Collections

internal fun teamCheck(condition: Boolean, message: String) {
    if (!condition) throw EngineException("TABLE_RULE", message)
}

internal fun teamJson(vararg pairs: Pair<String, Any?>): JSONObject = JSONObject().apply {
    pairs.forEach { (key,value) -> put(key, value ?: JSONObject.NULL) }
}

internal fun Iterable<*>.array(): JSONArray = JSONArray().also { a -> forEach { a.put(it ?: JSONObject.NULL) } }
internal fun Int.suit() = this % 54 / 13
internal fun Int.rank() = if (this % 54 < 52) this % 54 % 13 + 2 else this % 54 - 36
internal fun Int.card() = teamJson("id" to this, "s" to suit(), "r" to rank())
internal fun List<Int>.cardsJson() = map { it.card() }.array()

class TeamSeat(input: EnginePlayerInput) {
    val playerId = input.playerId
    val seatIndex = input.seatIndex
    var nickname = input.nickname
    val avatar = input.avatar
    var isAI = input.isAI
    var chips = input.chips
    val cards = mutableListOf<Int>()
    var winner = false
    var delta = 0
}

// Native phone authority. Never send the deck or another player's private hand.
abstract class PartnershipEngine(val type: String, inputs: List<EnginePlayerInput>) {
    val players = inputs.sortedBy { it.seatIndex }.map(::TeamSeat)
    private val rng = SecureRandom()
    var phase = "idle"
        protected set
    var handNo = 0
        protected set
    var turnSeat = -1
        protected set
    open val actorSeat: Int get() = turnSeat
    val actor get() = players.getOrNull(actorSeat)
    var revision = 0
        private set
    protected var message = ""
    protected var lastEvent = JSONObject()

    init {
        val seats = if (type == "mahstar") 3 else 4
        teamCheck(players.map { it.seatIndex } == (0 until seats).toList(), "座位人数不符")
    }

    fun startHand() {
        teamCheck(phase == "idle" || phase == "ended", "请先完成当前对局")
        val size = when (type) { "bridge" -> 13; "guandan" -> 27; else -> 0 }
        val deck = (0 until size * 4).toMutableList()
        Collections.shuffle(deck, rng)
        players.forEachIndexed { i,p ->
            p.cards.clear()
            p.cards.addAll(deck.subList(i * size, (i+1) * size))
            p.cards.sortDescending()
            p.winner = false
            p.delta = 0
        }
        revision++
        handNo++
        message = ""
        lastEvent = teamJson("type" to "hand_started")
        start()
    }

    protected abstract fun start()
    protected abstract fun apply(move: JSONObject)
    abstract fun suggest(): JSONObject
    protected abstract fun project(view: JSONObject, mine: Boolean)

    fun act(id: String, move: JSONObject) {
        teamCheck(actor?.playerId == id && phase != "ended", "还没轮到你操作")
        val seat = turnSeat
        apply(move)
        revision++
        lastEvent = teamJson("type" to (if (phase=="ended") "hand_ended" else move.optString("action")), "seatIndex" to seat)
    }

    fun markPlayerLeft(id: String): Boolean {
        val p = players.find { it.playerId == id } ?: return false
        p.isAI = true
        p.nickname = "托管牌手"
        return true
    }

    fun rebuyPlayer(id: String, amount: Int) {
        val p = players.first { it.playerId == id }
        teamCheck(type=="guandan" && phase=="ended" && p.chips==0,"仅允许掼蛋局间零分补码")
        p.chips = amount
    }

    fun view(id: String, room: LanRoom, connected: Map<String,Boolean>): JSONObject {
        val me = players.first { it.playerId == id }
        val mine = actor === me
        val seats = players.map { p -> teamJson(
            "playerId" to p.playerId, "seatIndex" to p.seatIndex, "nickname" to p.nickname, "avatar" to p.avatar,
            "isAI" to p.isAI, "connected" to (p.isAI || connected[p.playerId]==true), "isHost" to (room.hostId==p.playerId),
            "chips" to p.chips, "cardCount" to p.cards.size, "winner" to p.winner, "lastDelta" to p.delta
        ) }.array()
        val view = teamJson(
            "gameType" to type, "phase" to phase, "handNo" to handNo, "turnSeat" to turnSeat, "actorSeat" to actorSeat,
            "mySeat" to me.seatIndex, "myCards" to me.cards.cardsJson(), "myPlayerId" to me.playerId, "seats" to seats,
            "roomCode" to room.roomCode, "hostId" to room.hostId, "turnDeadlineTs" to room.turnDeadlineTs,
            "turnTimeoutSec" to room.config.turnTimeoutSec, "walletMode" to "casual", "roomSaved" to false,
            "message" to message, "lastEvent" to lastEvent, "legalActions" to teamJson("isMyTurn" to mine,"phase" to phase),
            "winners" to players.filter { it.winner }.map { teamJson("playerId" to it.playerId,"amount" to it.delta) }.array()
        )
        project(view,mine)
        return view
    }
}
