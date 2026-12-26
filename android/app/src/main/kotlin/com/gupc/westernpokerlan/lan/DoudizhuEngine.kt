package com.gupc.westernpokerlan.lan

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import kotlin.math.max
import kotlin.math.min

data class DdzCard(
    val id: String,
    val suit: String,
    val color: String,
    val label: String,
    val value: Int,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("suit", suit)
        .put("color", color)
        .put("label", label)
        .put("value", value)
}

data class DdzPlay(
    val type: String,
    val label: String,
    val mainRank: Int,
    val length: Int,
    val count: Int,
    val cards: List<DdzCard>,
) {
    fun toJson(): JSONObject {
        val arr = JSONArray()
        for (c in cards) arr.put(c.toJson())
        return JSONObject()
            .put("type", type)
            .put("typeName", label)
            .put("label", label)
            .put("mainRank", mainRank)
            .put("length", length)
            .put("count", count)
            .put("cards", arr)
    }
}

data class DdzLegalActions(
    val isMyTurn: Boolean = false,
    val phase: String = "idle",
    val ddzBidMode: String = "score",
    val bidSubPhase: String = "score",
    val validBids: List<Int> = emptyList(),
    val canCallLandlord: Boolean = false,
    val canRobLandlord: Boolean = false,
    val canPassBid: Boolean = false,
    val canPlay: Boolean = false,
    val canPass: Boolean = false,
    val mustPlay: Boolean = false,
    val hintCardIds: List<String> = emptyList(),
)

data class DdzAiDecision(
    val action: String,
    val bid: Int = 0,
    val cardIds: List<String> = emptyList(),
    val speech: String = "",
)

class DdzPlayer(
    val playerId: String,
    val seatIndex: Int,
    val nickname: String,
    val avatar: String,
    val isAI: Boolean,
    val aiProfile: AiProfile?,
    var chips: Int,
) {
    var leftTable: Boolean = false
    var autoManaged: Boolean = false
    val isAiControlled: Boolean
        get() = isAI || autoManaged

    var isLandlord: Boolean = false
    var role: String = ""
    var bid: Int = -1
    var playCount: Int = 0
    val cards: MutableList<DdzCard> = mutableListOf()
    var lastAction: String = ""
    var actionText: String = ""
    val lastPlayedCards: MutableList<DdzCard> = mutableListOf()
    var winner: Boolean = false
    var wonAmount: Int = 0
    var deltaChips: Int = 0
    var bubble: String = ""
}

object DoudizhuRules {
    private val SUITS = listOf(
        "♠" to "black",
        "♥" to "red",
        "♣" to "black",
        "♦" to "red",
    )

    private val RANKS = listOf(
        "3" to 3, "4" to 4, "5" to 5, "6" to 6, "7" to 7, "8" to 8, "9" to 9,
        "10" to 10, "J" to 11, "Q" to 12, "K" to 13, "A" to 14, "2" to 15,
    )

    private val rng = SecureRandom()

    fun suitWeight(suit: String): Int = when (suit) {
        "👑" -> 6
        "🃏" -> 5
        "♠" -> 4
        "♥" -> 3
        "♣" -> 2
        "♦" -> 1
        else -> 0
    }

    fun sortCardsDesc(cards: List<DdzCard>): List<DdzCard> =
        cards.sortedWith(compareByDescending<DdzCard> { it.value }.thenByDescending { suitWeight(it.suit) })

    fun createDeck(): MutableList<DdzCard> {
        val deck = ArrayList<DdzCard>(54)
        for ((suit, color) in SUITS) {
            for ((label, value) in RANKS) {
                deck.add(DdzCard(id = "$suit$label", suit = suit, color = color, label = label, value = value))
            }
        }
        deck.add(DdzCard(id = "SJ", suit = "🃏", color = "black", label = "小王", value = 16))
        deck.add(DdzCard(id = "BJ", suit = "👑", color = "red", label = "大王", value = 17))
        for (i in deck.size - 1 downTo 1) {
            val j = rng.nextInt(i + 1)
            val tmp = deck[i]
            deck[i] = deck[j]
            deck[j] = tmp
        }
        return deck
    }

    fun classifyPlay(cards: List<DdzCard>): DdzPlay? {
        if (cards.isEmpty()) return null
        val n = cards.size
        val sorted = sortCardsDesc(cards)
        val byVal = sorted.groupBy { it.value }
        val distinct = byVal.size
        val groupsDesc = byVal.entries.sortedWith(
            compareByDescending<Map.Entry<Int, List<DdzCard>>> { it.value.size }
                .thenByDescending { it.key }
        )

        if (n == 1) {
            return DdzPlay("single", "单张", sorted[0].value, 1, 1, sorted)
        }

        if (n == 2) {
            if (byVal.containsKey(16) && byVal.containsKey(17)) {
                return DdzPlay("rocket", "王炸", 17, 1, 2, sorted)
            }
            if (distinct == 1) {
                return DdzPlay("pair", "对子", sorted[0].value, 1, 2, sorted)
            }
            return null
        }

        if (n == 3) {
            if (distinct == 1) {
                return DdzPlay("triple", "三张", sorted[0].value, 1, 3, sorted)
            }
            return null
        }

        if (n == 4) {
            if (distinct == 1) {
                return DdzPlay("bomb", "炸弹", sorted[0].value, 1, 4, sorted)
            }
            if (distinct == 2 && groupsDesc[0].value.size == 3) {
                val ordered = groupsDesc[0].value + groupsDesc[1].value
                return DdzPlay("triple_one", "三带一", groupsDesc[0].key, 1, 4, ordered)
            }
            return null
        }

        if (n == 5 && distinct == 2 && groupsDesc[0].value.size == 3 && groupsDesc[1].value.size == 2) {
            val ordered = groupsDesc[0].value + groupsDesc[1].value
            return DdzPlay("triple_two", "三带二", groupsDesc[0].key, 1, 5, ordered)
        }

        // 顺子: >= 5 consecutive singles, max <= 14 (A)
        if (n >= 5 && distinct == n) {
            val ranksAsc = byVal.keys.sorted()
            if (ranksAsc.last() <= 14 && ranksAsc.last() - ranksAsc.first() == n - 1) {
                return DdzPlay("straight", "顺子", ranksAsc.last(), n, n, sorted)
            }
        }

        // 连对: >= 3 consecutive pairs, max <= 14
        if (n >= 6 && n % 2 == 0) {
            val k = n / 2
            if (k >= 3 && distinct == k && byVal.values.all { it.size == 2 }) {
                val ranksAsc = byVal.keys.sorted()
                if (ranksAsc.last() <= 14 && ranksAsc.last() - ranksAsc.first() == k - 1) {
                    return DdzPlay("pair_straight", "连对", ranksAsc.last(), k, n, sorted)
                }
            }
        }

        // 纯飞机: >= 2 consecutive triples, max <= 14
        if (n >= 6 && n % 3 == 0) {
            val k = n / 3
            if (k >= 2 && distinct == k && byVal.values.all { it.size == 3 }) {
                val ranksAsc = byVal.keys.sorted()
                if (ranksAsc.last() <= 14 && ranksAsc.last() - ranksAsc.first() == k - 1) {
                    return DdzPlay("airplane", "飞机", ranksAsc.last(), k, n, sorted)
                }
            }
        }

        // 四带二单: 4 + any 2 cards
        if (n == 6 && groupsDesc[0].value.size == 4) {
            val ordered = groupsDesc[0].value + groupsDesc.drop(1).flatMap { it.value }
            return DdzPlay("four_two_single", "四带二单", groupsDesc[0].key, 1, 6, ordered)
        }

        // 飞机带单: k >= 2 consecutive triples (<= 14) + k single kickers
        if (n >= 8 && n % 4 == 0) {
            val k = n / 4
            if (k >= 2) {
                for (end in 14 downTo (3 + k - 1)) {
                    val start = end - k + 1
                    var ok = true
                    for (r in start..end) {
                        if ((byVal[r]?.size ?: 0) < 3) {
                            ok = false
                            break
                        }
                    }
                    if (ok) {
                        val core = mutableListOf<DdzCard>()
                        val usedIds = HashSet<String>(3 * k)
                        for (r in end downTo start) {
                            val taken = byVal[r]!!.take(3)
                            core.addAll(taken)
                            for (c in taken) usedIds.add(c.id)
                        }
                        val wings = sorted.filter { it.id !in usedIds }
                        return DdzPlay("airplane_single", "飞机带单", end, k, n, core + wings)
                    }
                }
            }
        }

        // 飞机带对: k >= 2 consecutive triples (<= 14) + k pairs
        if (n >= 10 && n % 5 == 0) {
            val k = n / 5
            if (k >= 2) {
                for (end in 14 downTo (3 + k - 1)) {
                    val start = end - k + 1
                    var ok = true
                    for (r in start..end) {
                        if ((byVal[r]?.size ?: 0) < 3) {
                            ok = false
                            break
                        }
                    }
                    if (!ok) continue
                    var pairsOk = true
                    for ((r, list) in byVal) {
                        val rem = if (r in start..end) list.size - 3 else list.size
                        if (rem % 2 != 0) {
                            pairsOk = false
                            break
                        }
                    }
                    if (pairsOk) {
                        val core = mutableListOf<DdzCard>()
                        val usedIds = HashSet<String>(3 * k)
                        for (r in end downTo start) {
                            val taken = byVal[r]!!.take(3)
                            core.addAll(taken)
                            for (c in taken) usedIds.add(c.id)
                        }
                        val wings = sorted.filter { it.id !in usedIds }
                        return DdzPlay("airplane_pair", "飞机带对", end, k, n, core + wings)
                    }
                }
            }
        }

        // 四带二对: 4 + 2 pairs (also handles 4 + 4 as quad + two pairs)
        if (n == 8 && groupsDesc[0].value.size == 4) {
            val quadRank = groupsDesc[0].key
            val restEven = byVal.all { (r, list) -> r == quadRank || list.size % 2 == 0 }
            if (restEven) {
                val ordered = groupsDesc[0].value + groupsDesc.drop(1).flatMap { it.value }
                return DdzPlay("four_two_pair", "四带二对", quadRank, 1, 8, ordered)
            }
        }

        return null
    }

    fun canBeat(play: DdzPlay, prevPlay: DdzPlay?): Boolean {
        if (prevPlay == null) return true
        if (play.type == "rocket") return true
        if (prevPlay.type == "rocket") return false
        if (play.type == "bomb") {
            return prevPlay.type != "bomb" || play.mainRank > prevPlay.mainRank
        }
        if (prevPlay.type == "bomb") return false
        return play.type == prevPlay.type &&
            play.count == prevPlay.count &&
            play.length == prevPlay.length &&
            play.mainRank > prevPlay.mainRank
    }

    fun findHint(hand: List<DdzCard>, prevPlay: DdzPlay?): List<String> {
        if (hand.isEmpty()) return emptyList()
        if (prevPlay == null) {
            val whole = classifyPlay(hand)
            if (whole != null) return whole.cards.map { it.id }
            return pickSmallestLead(hand).map { it.id }
        }
        val candidates = findBeatingCandidates(hand, prevPlay)
        val first = candidates.firstOrNull() ?: return emptyList()
        return first.cards.map { it.id }
    }

    internal fun findBeatingCandidates(hand: List<DdzCard>, prevPlay: DdzPlay): List<DdzPlay> {
        if (prevPlay.type == "rocket") return emptyList()
        val sortedAsc = hand.sortedWith(compareBy<DdzCard> { it.value }.thenBy { suitWeight(it.suit) })
        val byVal = sortedAsc.groupBy { it.value }
        val ranksAsc = byVal.keys.sorted()
        val results = mutableListOf<DdzPlay>()

        fun addIfValid(cards: List<DdzCard>) {
            val p = classifyPlay(cards) ?: return
            if (canBeat(p, prevPlay)) results.add(p)
        }

        when (prevPlay.type) {
            "single" -> {
                // Prefer exact singles, then pairs, then triples, then bombs (avoid breaking rocket early)
                val hasRocket = byVal.containsKey(16) && byVal.containsKey(17)
                val orderedRanks = ranksAsc.filter { it > prevPlay.mainRank }.sortedWith(
                    compareBy<Int> { r ->
                        val sz = byVal[r]!!.size
                        when {
                            hasRocket && (r == 16 || r == 17) -> 5
                            sz == 1 -> 1
                            sz == 2 -> 2
                            sz == 3 -> 3
                            else -> 4
                        }
                    }.thenBy { it }
                )
                for (r in orderedRanks) {
                    addIfValid(listOf(byVal[r]!!.first()))
                }
            }

            "pair" -> {
                val orderedRanks = ranksAsc.filter { it > prevPlay.mainRank && byVal[it]!!.size >= 2 }.sortedWith(
                    compareBy<Int> { byVal[it]!!.size }.thenBy { it }
                )
                for (r in orderedRanks) {
                    addIfValid(byVal[r]!!.take(2))
                }
            }

            "triple" -> {
                val orderedRanks = ranksAsc.filter { it > prevPlay.mainRank && byVal[it]!!.size >= 3 }.sortedWith(
                    compareBy<Int> { byVal[it]!!.size }.thenBy { it }
                )
                for (r in orderedRanks) {
                    addIfValid(byVal[r]!!.take(3))
                }
            }

            "triple_one" -> {
                val tripleRanks = ranksAsc.filter { it > prevPlay.mainRank && byVal[it]!!.size >= 3 }
                    .sortedWith(compareBy<Int> { byVal[it]!!.size }.thenBy { it })
                for (tr in tripleRanks) {
                    val kicker = pickSmallestSingles(byVal, setOf(tr), 1)
                    if (kicker.size == 1) {
                        addIfValid(byVal[tr]!!.take(3) + kicker)
                    }
                }
            }

            "triple_two" -> {
                val tripleRanks = ranksAsc.filter { it > prevPlay.mainRank && byVal[it]!!.size >= 3 }
                    .sortedWith(compareBy<Int> { byVal[it]!!.size }.thenBy { it })
                for (tr in tripleRanks) {
                    val pair = pickSmallestPairs(byVal, setOf(tr), 1)
                    if (pair.size == 2) {
                        addIfValid(byVal[tr]!!.take(3) + pair)
                    }
                }
            }

            "straight" -> {
                val len = prevPlay.length
                val minEnd = prevPlay.mainRank + 1
                for (end in minEnd..14) {
                    val start = end - len + 1
                    if (start < 3) continue
                    if ((start..end).all { (byVal[it]?.size ?: 0) >= 1 }) {
                        val cards = (start..end).map { byVal[it]!!.first() }
                        addIfValid(cards)
                    }
                }
            }

            "pair_straight" -> {
                val len = prevPlay.length
                val minEnd = prevPlay.mainRank + 1
                for (end in minEnd..14) {
                    val start = end - len + 1
                    if (start < 3) continue
                    if ((start..end).all { (byVal[it]?.size ?: 0) >= 2 }) {
                        val cards = (start..end).flatMap { byVal[it]!!.take(2) }
                        addIfValid(cards)
                    }
                }
            }

            "airplane" -> {
                val len = prevPlay.length
                val minEnd = prevPlay.mainRank + 1
                for (end in minEnd..14) {
                    val start = end - len + 1
                    if (start < 3) continue
                    if ((start..end).all { (byVal[it]?.size ?: 0) >= 3 }) {
                        val cards = (start..end).flatMap { byVal[it]!!.take(3) }
                        addIfValid(cards)
                    }
                }
            }

            "airplane_single" -> {
                val len = prevPlay.length
                val minEnd = prevPlay.mainRank + 1
                for (end in minEnd..14) {
                    val start = end - len + 1
                    if (start < 3) continue
                    if ((start..end).all { (byVal[it]?.size ?: 0) >= 3 }) {
                        val core = (start..end).flatMap { byVal[it]!!.take(3) }
                        val excluded = (start..end).toSet()
                        val wings = pickSmallestSingles(byVal, excluded, len)
                        if (wings.size == len) {
                            addIfValid(core + wings)
                        } else {
                            // Also allow leftover 4th card from core ranks
                            val coreIds = core.map { it.id }.toSet()
                            val rest = sortedAsc.filter { it.id !in coreIds }.take(len)
                            if (rest.size == len) addIfValid(core + rest)
                        }
                    }
                }
            }

            "airplane_pair" -> {
                val len = prevPlay.length
                val minEnd = prevPlay.mainRank + 1
                for (end in minEnd..14) {
                    val start = end - len + 1
                    if (start < 3) continue
                    if ((start..end).all { (byVal[it]?.size ?: 0) >= 3 }) {
                        val core = (start..end).flatMap { byVal[it]!!.take(3) }
                        val excluded = (start..end).toSet()
                        val wings = pickSmallestPairs(byVal, excluded, len)
                        if (wings.size == len * 2) {
                            addIfValid(core + wings)
                        }
                    }
                }
            }

            "four_two_single" -> {
                val quadRanks = ranksAsc.filter { it > prevPlay.mainRank && byVal[it]!!.size == 4 }
                for (qr in quadRanks) {
                    val kickers = pickSmallestSingles(byVal, setOf(qr), 2)
                    if (kickers.size == 2) {
                        addIfValid(byVal[qr]!! + kickers)
                    }
                }
            }

            "four_two_pair" -> {
                val quadRanks = ranksAsc.filter { it > prevPlay.mainRank && byVal[it]!!.size == 4 }
                for (qr in quadRanks) {
                    val pairs = pickSmallestPairs(byVal, setOf(qr), 2)
                    if (pairs.size == 4) {
                        addIfValid(byVal[qr]!! + pairs)
                    }
                }
            }

            "bomb" -> {
                val bombRanks = ranksAsc.filter { it > prevPlay.mainRank && byVal[it]!!.size == 4 }
                for (br in bombRanks) {
                    addIfValid(byVal[br]!!)
                }
            }
        }

        // Bombs beat any non-bomb / non-rocket play
        if (prevPlay.type != "bomb") {
            for (r in ranksAsc) {
                val list = byVal[r]!!
                if (list.size == 4) {
                    addIfValid(list)
                }
            }
        }

        // Rocket beats everything except rocket
        if (byVal.containsKey(16) && byVal.containsKey(17)) {
            addIfValid(listOf(byVal[17]!!.first(), byVal[16]!!.first()))
        }

        return results
    }

    private fun pickSmallestSingles(
        byVal: Map<Int, List<DdzCard>>,
        excludeRanks: Set<Int>,
        need: Int,
    ): List<DdzCard> {
        val hasRocket = byVal.containsKey(16) && byVal.containsKey(17)
        val out = mutableListOf<DdzCard>()
        // Pass 1: exact singles (not jokers if possible), then pairs, then triples, then jokers/bombs
        val ranksOrdered = byVal.keys.filter { it !in excludeRanks }.sortedWith(
            compareBy<Int> { r ->
                val sz = byVal[r]!!.size
                when {
                    hasRocket && (r == 16 || r == 17) -> 5
                    sz == 1 && r < 16 -> 1
                    sz == 1 -> 2
                    sz == 2 -> 3
                    sz == 3 -> 4
                    else -> 6
                }
            }.thenBy { it }
        )
        for (r in ranksOrdered) {
            for (c in byVal[r]!!) {
                out.add(c)
                if (out.size == need) return out
            }
        }
        return out
    }

    private fun pickSmallestPairs(
        byVal: Map<Int, List<DdzCard>>,
        excludeRanks: Set<Int>,
        needPairs: Int,
    ): List<DdzCard> {
        val out = mutableListOf<DdzCard>()
        val ranksOrdered = byVal.keys.filter { it !in excludeRanks && byVal[it]!!.size >= 2 }.sortedWith(
            compareBy<Int> { r ->
                when (byVal[r]!!.size) {
                    2 -> 1
                    3 -> 2
                    else -> 3
                }
            }.thenBy { it }
        )
        var pairsTaken = 0
        for (r in ranksOrdered) {
            val list = byVal[r]!!
            val availPairs = list.size / 2
            var idx = 0
            repeat(availPairs) {
                if (pairsTaken < needPairs) {
                    out.add(list[idx])
                    out.add(list[idx + 1])
                    idx += 2
                    pairsTaken++
                }
            }
            if (pairsTaken >= needPairs) break
        }
        return out
    }

    private fun pickSmallestLead(hand: List<DdzCard>): List<DdzCard> {
        val sortedAsc = hand.sortedWith(compareBy<DdzCard> { it.value }.thenBy { suitWeight(it.suit) })
        val byVal = sortedAsc.groupBy { it.value }
        val nonBombs = byVal.keys.filter { byVal[it]!!.size < 4 }.sorted()
        if (nonBombs.isNotEmpty()) {
            val lowRank = nonBombs.first()
            val group = byVal[lowRank]!!
            if (group.size == 3) {
                val single = pickSmallestSingles(byVal, setOf(lowRank), 1)
                if (single.size == 1 && single[0].value <= 13) return group + single
                val pair = pickSmallestPairs(byVal, setOf(lowRank), 1)
                if (pair.size == 2 && pair[0].value <= 13) return group + pair
            }
            return group
        }
        val firstRank = byVal.keys.minOrNull()!!
        return byVal[firstRank]!!
    }
}

class DoudizhuEngine(
    val baseBet: Int = 10,
    val startingChips: Int = 1000,
    playerInputs: List<EnginePlayerInput>,
    ddzBidMode: String = "score",
) {
    val ddzBidMode: String = if (ddzBidMode == "rob") "rob" else "score"
    val players: List<DdzPlayer>
    var handNo: Int = 0
        private set
    var phase: String = "idle"
        private set
    var bidSubPhase: String = if (this.ddzBidMode == "rob") "call" else "score"
        private set
    var callerSeat: Int = -1
        private set
    var robCount: Int = 0
        private set
    var bidScore: Int = 0
        private set
    var multiplier: Int = 1
        private set
    var turnSeat: Int = -1
        private set
    var landlordSeat: Int = -1
        private set
    var lastPlaySeat: Int = -1
        private set
    var lastPlay: DdzPlay? = null
        private set
    val kittyCards: MutableList<DdzCard> = mutableListOf()
    var winnerSide: String = ""
        private set
    var isSpring: Boolean = false
        private set
    var bombCount: Int = 0
        private set
    var message: String = "等待开始斗地主"
        private set
    var lastEventType: String = "idle"
        private set
    var lastEventSeat: Int = -1
        private set
    var lastEventPlayType: String = ""
        private set

    private var firstBidderSeat: Int = 0
    private var redealCount: Int = 0
    private var highestBidderSeat: Int = -1
    private var bidsDoneCount: Int = 0
    private var passStreak: Int = 0
    private var landlordPlayCount: Int = 0
    private var farmerPlayCount: Int = 0
    private val robQueue: ArrayDeque<Int> = ArrayDeque()
    private var callerRobDecided: Boolean = false
    private val passedCallSeats: MutableSet<Int> = mutableSetOf()

    init {
        if (playerInputs.size != 3) {
            throw EngineException("DDZ_REQUIRES_3_PLAYERS", "斗地主需要恰好 3 名玩家（当前 ${playerInputs.size} 人）")
        }
        val sorted = playerInputs.sortedBy { it.seatIndex }
        players = sorted.mapIndexed { idx, p ->
            DdzPlayer(
                playerId = p.playerId,
                seatIndex = idx,
                nickname = p.nickname,
                avatar = p.avatar,
                isAI = p.isAI,
                aiProfile = p.aiProfile,
                chips = max(0, p.chips),
            )
        }
    }

    fun getPlayerById(playerId: String): DdzPlayer? = players.firstOrNull { it.playerId == playerId }

    fun getPlayerBySeat(seatIndex: Int): DdzPlayer? = players.firstOrNull { it.seatIndex == seatIndex }

    private fun nextSeat(seat: Int): Int = (seat + 1) % 3

    fun rebuyPlayer(playerId: String, amount: Int = startingChips): DdzPlayer {
        val p = getPlayerById(playerId) ?: throw EngineException("PLAYER_NOT_FOUND", "玩家不在牌桌中")
        if (phase != "idle" && phase != "ended") {
            throw EngineException("HAND_IN_PROGRESS", "请等待本局结束后再补充筹码")
        }
        val threshold = max(baseBet * 6, 1)
        if (p.chips >= threshold) {
            throw EngineException("ENOUGH_CHIPS", "当前筹码充足，无需补充")
        }
        val added = max(amount, startingChips)
        p.chips += added
        return p
    }

    fun markPlayerLeft(playerId: String): Boolean {
        val p = getPlayerById(playerId) ?: return false
        if (p.leftTable && p.autoManaged) return false
        p.leftTable = true
        p.autoManaged = true
        p.bubble = "已托管"
        return true
    }

    fun startHand() {
        if (phase != "idle" && phase != "ended") {
            throw EngineException("HAND_IN_PROGRESS", "当前牌局尚未结束")
        }
        for (p in players) {
            if (p.isAI && p.chips < baseBet * 3) {
                p.chips = startingChips
            }
        }
        handNo += 1
        firstBidderSeat = (handNo - 1) % 3
        redealCount = 0
        dealFreshRound(isRedeal = false)
    }

    private fun dealFreshRound(isRedeal: Boolean) {
        val deck = DoudizhuRules.createDeck()
        kittyCards.clear()
        for (p in players) {
            p.isLandlord = false
            p.role = ""
            p.bid = -1
            p.playCount = 0
            p.cards.clear()
            p.lastAction = ""
            p.actionText = ""
            p.lastPlayedCards.clear()
            p.winner = false
            p.wonAmount = 0
            p.deltaChips = 0
            p.bubble = ""
        }
        for (i in 0 until 51) {
            players[i % 3].cards.add(deck[i])
        }
        for (p in players) {
            val sorted = DoudizhuRules.sortCardsDesc(p.cards)
            p.cards.clear()
            p.cards.addAll(sorted)
        }
        kittyCards.addAll(DoudizhuRules.sortCardsDesc(deck.subList(51, 54)))

        bidScore = 0
        multiplier = 1
        callerSeat = -1
        robCount = 0
        robQueue.clear()
        callerRobDecided = false
        passedCallSeats.clear()
        bidSubPhase = if (ddzBidMode == "rob") "call" else "score"
        landlordSeat = -1
        lastPlaySeat = -1
        lastPlay = null
        passStreak = 0
        highestBidderSeat = -1
        bidsDoneCount = 0
        winnerSide = ""
        isSpring = false
        bombCount = 0
        landlordPlayCount = 0
        farmerPlayCount = 0

        phase = "bidding"
        turnSeat = firstBidderSeat
        lastEventType = if (isRedeal) "redeal" else "hand_started"
        lastEventSeat = turnSeat
        lastEventPlayType = ""
        val firstName = getPlayerBySeat(turnSeat)?.nickname ?: "玩家"
        val bidHint = if (ddzBidMode == "rob") "叫地主" else "叫分"
        message = if (isRedeal) {
            "无人叫地主，重新发牌（第 ${redealCount + 1} 次）· 轮到 $firstName $bidHint"
        } else {
            "第 $handNo 局 · 叫地主阶段，轮到 $firstName $bidHint"
        }
    }

    fun getLegalActions(playerId: String): DdzLegalActions {
        val p = getPlayerById(playerId) ?: return DdzLegalActions(
            phase = phase,
            ddzBidMode = ddzBidMode,
            bidSubPhase = bidSubPhase,
        )
        val isMyTurn = (phase == "bidding" || phase == "playing") && p.seatIndex == turnSeat
        if (!isMyTurn) {
            return DdzLegalActions(
                isMyTurn = false,
                phase = phase,
                ddzBidMode = ddzBidMode,
                bidSubPhase = bidSubPhase,
            )
        }
        if (phase == "bidding") {
            return if (ddzBidMode == "rob") {
                DdzLegalActions(
                    isMyTurn = true,
                    phase = phase,
                    ddzBidMode = ddzBidMode,
                    bidSubPhase = bidSubPhase,
                    validBids = listOf(0, 1),
                    canCallLandlord = bidSubPhase == "call",
                    canRobLandlord = bidSubPhase == "rob",
                    canPassBid = true,
                )
            } else {
                val validBids = mutableListOf(0)
                for (s in (bidScore + 1)..3) validBids.add(s)
                DdzLegalActions(
                    isMyTurn = true,
                    phase = phase,
                    ddzBidMode = ddzBidMode,
                    bidSubPhase = bidSubPhase,
                    validBids = validBids,
                    canPassBid = true,
                )
            }
        }
        if (phase == "playing") {
            val mustPlay = lastPlay == null || lastPlaySeat == p.seatIndex
            val hint = DoudizhuRules.findHint(p.cards, if (mustPlay) null else lastPlay)
            return DdzLegalActions(
                isMyTurn = true,
                phase = phase,
                ddzBidMode = ddzBidMode,
                bidSubPhase = bidSubPhase,
                canPlay = true,
                canPass = !mustPlay,
                mustPlay = mustPlay,
                hintCardIds = hint,
            )
        }
        return DdzLegalActions(
            phase = phase,
            ddzBidMode = ddzBidMode,
            bidSubPhase = bidSubPhase,
        )
    }

    fun applyAction(
        playerId: String,
        action: String,
        bid: Int = 0,
        cardIds: List<String> = emptyList(),
        speech: String = "",
        actionTextOverride: String? = null,
    ) {
        if (phase != "bidding" && phase != "playing") {
            throw EngineException("INVALID_PHASE", "当前阶段无法操作")
        }
        val actor = getPlayerById(playerId) ?: throw EngineException("PLAYER_NOT_FOUND", "玩家不在牌桌中")
        if (actor.seatIndex != turnSeat) {
            throw EngineException("NOT_YOUR_TURN", "还没轮到你行动")
        }
        actor.bubble = speech

        when (phase) {
            "bidding" -> {
                if (ddzBidMode == "rob") {
                    val (normAction, normBid) = when (action) {
                        "bid" -> "bid" to bid
                        "call" -> {
                            if (bidSubPhase != "call") {
                                throw EngineException("INVALID_ACTION", "当前为抢地主子阶段，请使用 rob 或 pass_bid")
                            }
                            "bid" to 1
                        }
                        "rob" -> {
                            if (bidSubPhase != "rob") {
                                throw EngineException("INVALID_ACTION", "当前为叫地主子阶段，请使用 call 或 pass_bid")
                            }
                            "bid" to 1
                        }
                        "pass_bid" -> "bid" to 0
                        else -> throw EngineException("INVALID_ACTION", "抢地主阶段仅支持 bid/call/rob/pass_bid")
                    }
                    if (normAction != "bid" || normBid !in listOf(0, 1)) {
                        throw EngineException("INVALID_BID", "无效选择：$normBid（可选 [0, 1]）")
                    }

                    actor.bid = normBid
                    lastEventType = "bid"
                    lastEventSeat = actor.seatIndex
                    lastEventPlayType = ""

                    if (bidSubPhase == "call") {
                        if (normBid == 0) {
                            passedCallSeats.add(actor.seatIndex)
                            bidsDoneCount += 1
                            actor.lastAction = actionTextOverride ?: "不叫"
                            actor.actionText = actor.lastAction
                            if (bidsDoneCount >= 3) {
                                redealCount += 1
                                if (redealCount < 3) {
                                    firstBidderSeat = nextSeat(firstBidderSeat)
                                    dealFreshRound(isRedeal = true)
                                } else {
                                    assignLandlord(firstBidderSeat, 1, forced = true)
                                }
                            } else {
                                turnSeat = nextSeat(actor.seatIndex)
                                val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "下家"
                                message = "${actor.nickname} ${actor.lastAction} · 轮到 $nextName 叫地主"
                            }
                        } else {
                            callerSeat = actor.seatIndex
                            highestBidderSeat = actor.seatIndex
                            bidScore = 1
                            multiplier = 1
                            actor.lastAction = actionTextOverride ?: "叫地主"
                            actor.actionText = actor.lastAction
                            robQueue.clear()
                            val candidates = listOf(nextSeat(actor.seatIndex), nextSeat(nextSeat(actor.seatIndex)))
                            for (s in candidates) {
                                if (s !in passedCallSeats) robQueue.addLast(s)
                            }
                            if (robQueue.isEmpty()) {
                                assignLandlord(actor.seatIndex, 1, preserveMultiplier = true)
                            } else {
                                bidSubPhase = "rob"
                                turnSeat = robQueue.first()
                                val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "下家"
                                message = "${actor.nickname} 叫地主 · 轮到 $nextName 抢地主"
                            }
                        }
                    } else {
                        // bidSubPhase == "rob"
                        if (normBid == 1) {
                            highestBidderSeat = actor.seatIndex
                            robCount += 1
                            multiplier *= 2
                            actor.lastAction = actionTextOverride ?: "抢地主!"
                            actor.actionText = actor.lastAction
                        } else {
                            actor.lastAction = actionTextOverride ?: "不抢"
                            actor.actionText = actor.lastAction
                        }
                        if (actor.seatIndex == callerSeat) {
                            callerRobDecided = true
                        }
                        if (robQueue.isNotEmpty()) {
                            robQueue.removeFirst()
                        }
                        if (robQueue.isEmpty()) {
                            if (robCount > 0 && !callerRobDecided) {
                                robQueue.addLast(callerSeat)
                                turnSeat = callerSeat
                                val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "叫地主玩家"
                                message = "${actor.nickname} ${actor.lastAction} · 轮到 $nextName 决定是否反抢"
                            } else {
                                assignLandlord(highestBidderSeat, 1, preserveMultiplier = true)
                            }
                        } else {
                            turnSeat = robQueue.first()
                            val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "下家"
                            message = "${actor.nickname} ${actor.lastAction} · 轮到 $nextName 抢地主"
                        }
                    }
                    return
                }

                if (action != "bid") {
                    throw EngineException("INVALID_ACTION", "叫地主阶段仅支持叫分 (bid)")
                }
                val legal = getLegalActions(playerId)
                if (bid !in legal.validBids) {
                    throw EngineException("INVALID_BID", "无效叫分：$bid（可选 ${legal.validBids}）")
                }
                actor.bid = bid
                actor.lastAction = actionTextOverride ?: if (bid == 0) "不叫" else "叫 ${bid} 分"
                actor.actionText = actor.lastAction
                bidsDoneCount += 1

                if (bid > bidScore) {
                    bidScore = bid
                    highestBidderSeat = actor.seatIndex
                }

                lastEventType = "bid"
                lastEventSeat = actor.seatIndex
                lastEventPlayType = ""

                if (bid == 3) {
                    assignLandlord(actor.seatIndex, 3)
                    return
                }

                if (bidsDoneCount >= 3) {
                    if (highestBidderSeat >= 0) {
                        assignLandlord(highestBidderSeat, bidScore)
                    } else {
                        redealCount += 1
                        if (redealCount < 3) {
                            firstBidderSeat = nextSeat(firstBidderSeat)
                            dealFreshRound(isRedeal = true)
                        } else {
                            // 连续 3 次全不叫，强制首叫玩家 1 分坐庄
                            assignLandlord(firstBidderSeat, 1, forced = true)
                        }
                    }
                    return
                }

                turnSeat = nextSeat(actor.seatIndex)
                val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "下家"
                message = "${actor.nickname} ${actor.lastAction} · 轮到 $nextName 叫分"
            }

            "playing" -> {
                when (action) {
                    "pass" -> {
                        val mustPlay = lastPlay == null || lastPlaySeat == actor.seatIndex
                        if (mustPlay) {
                            throw EngineException("MUST_PLAY", "本轮由你领出，不能不出")
                        }
                        actor.lastAction = actionTextOverride ?: "不出"
                        actor.actionText = actor.lastAction
                        actor.lastPlayedCards.clear()
                        passStreak += 1
                        lastEventType = "pass"
                        lastEventSeat = actor.seatIndex
                        lastEventPlayType = ""

                        val next = nextSeat(actor.seatIndex)
                        if (next == lastPlaySeat || passStreak >= 2) {
                            turnSeat = lastPlaySeat
                            lastPlay = null
                            lastPlaySeat = -1
                            passStreak = 0
                            val leaderName = getPlayerBySeat(turnSeat)?.nickname ?: "领出者"
                            message = "${actor.nickname} 不出 · 新一轮由 $leaderName 领出"
                        } else {
                            turnSeat = next
                            val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "下家"
                            message = "${actor.nickname} 不出 · 轮到 $nextName"
                        }
                    }

                    "play" -> {
                        if (cardIds.isEmpty()) {
                            throw EngineException("EMPTY_PLAY", "请选择要出的牌")
                        }
                        if (cardIds.toSet().size != cardIds.size) {
                            throw EngineException("DUPLICATE_CARDS", "出牌中包含重复的牌")
                        }
                        val cardMap = actor.cards.associateBy { it.id }
                        val selected = cardIds.map { cid ->
                            cardMap[cid] ?: throw EngineException("CARD_NOT_IN_HAND", "手牌中不存在：$cid")
                        }
                        val play = DoudizhuRules.classifyPlay(selected)
                            ?: throw EngineException("INVALID_PLAY", "所选牌型不合法")
                        val prevToBeat = if (lastPlaySeat == actor.seatIndex) null else lastPlay
                        if (!DoudizhuRules.canBeat(play, prevToBeat)) {
                            throw EngineException("CANNOT_BEAT", "出牌必须大过上家（${prevToBeat?.label ?: ""}）")
                        }

                        if (prevToBeat == null) {
                            for (other in players) {
                                if (other.seatIndex != actor.seatIndex) {
                                    other.lastAction = ""
                                    other.actionText = ""
                                    other.lastPlayedCards.clear()
                                }
                            }
                        }

                        val playedIds = selected.map { it.id }.toSet()
                        actor.cards.removeAll { it.id in playedIds }
                        actor.lastAction = actionTextOverride ?: play.label
                        actor.actionText = actor.lastAction
                        actor.lastPlayedCards.clear()
                        actor.lastPlayedCards.addAll(play.cards)
                        actor.playCount += 1

                        if (actor.isLandlord) {
                            landlordPlayCount += 1
                        } else {
                            farmerPlayCount += 1
                        }

                        if (play.type == "bomb" || play.type == "rocket") {
                            bombCount += 1
                            multiplier *= 2
                        }

                        lastPlay = play
                        lastPlaySeat = actor.seatIndex
                        passStreak = 0

                        if (actor.cards.isEmpty()) {
                            finishHand(actor)
                        } else {
                            turnSeat = nextSeat(actor.seatIndex)
                            lastEventType = if (play.type == "bomb" || play.type == "rocket") play.type else "play"
                            lastEventSeat = actor.seatIndex
                            lastEventPlayType = play.type
                            val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "下家"
                            val bombTag = if (play.type == "bomb" || play.type == "rocket") "（倍数 ×$multiplier）" else ""
                            message = "${actor.nickname} 打出 ${play.label}$bombTag · 轮到 $nextName"
                        }
                    }

                    else -> throw EngineException("INVALID_ACTION", "未知斗地主操作：$action")
                }
            }
        }
    }

    private fun assignLandlord(
        seatIndex: Int,
        score: Int,
        forced: Boolean = false,
        preserveMultiplier: Boolean = false,
    ) {
        landlordSeat = seatIndex
        bidScore = max(1, score)
        if (!preserveMultiplier) {
            multiplier = 1
        }
        val landlord = getPlayerBySeat(seatIndex)!!
        for (p in players) {
            val isLl = (p.seatIndex == seatIndex)
            p.isLandlord = isLl
            p.role = if (isLl) "landlord" else "peasant"
            p.lastAction = ""
            p.actionText = if (isLl) {
                when {
                    forced -> "保底地主 (1分)"
                    ddzBidMode == "rob" && robCount > 0 -> "地主 (抢×$robCount)"
                    ddzBidMode == "rob" -> "地主"
                    else -> "地主 (${bidScore}分)"
                }
            } else {
                "农民"
            }
            p.lastPlayedCards.clear()
        }
        landlord.bid = bidScore
        landlord.cards.addAll(kittyCards)
        val sorted = DoudizhuRules.sortCardsDesc(landlord.cards)
        landlord.cards.clear()
        landlord.cards.addAll(sorted)

        phase = "playing"
        turnSeat = landlordSeat
        lastPlay = null
        lastPlaySeat = -1
        passStreak = 0
        lastEventType = "landlord_chosen"
        lastEventSeat = landlordSeat
        lastEventPlayType = ""
        message = when {
            forced -> "连续三轮无人叫地主，${landlord.nickname} 强制 1 分坐庄！底牌已亮出，请地主出牌"
            ddzBidMode == "rob" -> "${landlord.nickname} 成为地主（抢地主 $robCount 次，当前倍数 ×$multiplier）！获得 3 张底牌，请地主先出牌"
            else -> "${landlord.nickname} 叫 ${bidScore} 分成为地主！获得 3 张底牌，请地主先出牌"
        }
    }

    private fun finishHand(winner: DdzPlayer) {
        winnerSide = if (winner.isLandlord) "landlord" else "peasant"

        // 春天：地主出完所有牌而两位农民一张未出；反春：农民赢且地主仅出过首手牌
        if (winnerSide == "landlord" && farmerPlayCount == 0) {
            isSpring = true
            multiplier *= 2
        } else if (winnerSide == "peasant" && landlordPlayCount <= 1) {
            isSpring = true
            multiplier *= 2
        }

        val stake = baseBet * bidScore * multiplier
        val landlord = getPlayerBySeat(landlordSeat)!!
        val farmers = players.filter { !it.isLandlord }.sortedBy { it.seatIndex }

        if (winnerSide == "landlord") {
            var totalWon = 0
            for (f in farmers) {
                val paid = min(f.chips, stake)
                f.chips -= paid
                f.deltaChips = -paid
                f.winner = false
                f.wonAmount = 0
                f.actionText = "-$paid"
                totalWon += paid
            }
            landlord.chips += totalWon
            landlord.deltaChips = totalWon
            landlord.winner = true
            landlord.wonAmount = totalWon
            landlord.actionText = "+$totalWon"
        } else {
            val maxPay = min(landlord.chips, stake * 2)
            val half = maxPay / 2
            val rem = maxPay - half * 2
            landlord.chips -= maxPay
            landlord.deltaChips = -maxPay
            landlord.winner = false
            landlord.wonAmount = 0
            landlord.actionText = "-$maxPay"

            for (f in farmers) {
                val gain = if (f.playerId == winner.playerId) half + rem else half
                f.chips += gain
                f.deltaChips = gain
                f.winner = true
                f.wonAmount = gain
                f.actionText = "+$gain"
            }
        }

        phase = "ended"
        turnSeat = -1
        lastEventType = "hand_ended"
        lastEventSeat = winner.seatIndex
        lastEventPlayType = lastPlay?.type ?: ""
        val springTag = when {
            isSpring && winnerSide == "landlord" -> "【春天 ×2】"
            isSpring && winnerSide == "peasant" -> "【反春 ×2】"
            else -> ""
        }
        val sideName = if (winnerSide == "landlord") "地主 ${landlord.nickname}" else "农民阵营"
        message = "本局结束！$sideName 获胜$springTag（底分 ${baseBet} × 叫分 ${bidScore} × 倍数 ${multiplier}）"
    }

    fun autoActForTimeout(playerId: String, disconnected: Boolean) {
        val actor = getPlayerById(playerId) ?: return
        if (actor.seatIndex != turnSeat) return
        if (phase == "bidding") {
            val label = if (ddzBidMode == "rob" && bidSubPhase == "rob") {
                if (disconnected) "断线不抢" else "超时不抢"
            } else {
                if (disconnected) "断线不叫" else "超时不叫"
            }
            applyAction(playerId, "bid", bid = 0, actionTextOverride = label)
        } else if (phase == "playing") {
            val mustPlay = lastPlay == null || lastPlaySeat == actor.seatIndex
            if (mustPlay) {
                val hint = DoudizhuRules.findHint(actor.cards, null)
                val ids = if (hint.isNotEmpty()) hint else listOf(actor.cards.last().id)
                val label = if (disconnected) "断线托管" else "超时出牌"
                applyAction(playerId, "play", cardIds = ids, actionTextOverride = label)
            } else {
                val label = if (disconnected) "断线不出" else "超时不出"
                applyAction(playerId, "pass", actionTextOverride = label)
            }
        }
    }

    fun decideAI(player: DdzPlayer): DdzAiDecision {
        if (phase == "bidding") {
            val score = evaluateBidStrength(player.cards)
            if (ddzBidMode == "rob") {
                return if (bidSubPhase == "call") {
                    val call = if (score >= 5.5) 1 else 0
                    val speech = if (call == 1) "我叫地主！" else "牌一般，不叫。"
                    DdzAiDecision(action = "bid", bid = call, speech = speech)
                } else {
                    val rob = if (score >= 7.5 + robCount * 1.8) 1 else 0
                    val speech = if (rob == 1) "这牌必须抢地主！" else "不抢了。"
                    DdzAiDecision(action = "bid", bid = rob, speech = speech)
                }
            }
            val desired = when {
                score >= 9.0 -> 3
                score >= 6.5 -> 2
                score >= 4.2 -> 1
                else -> 0
            }
            val chosen = if (desired > bidScore) desired else 0
            val speech = when (chosen) {
                3 -> "这手牌我包了，3分！"
                2 -> "牌不错，叫2分！"
                1 -> "试试看，叫1分。"
                else -> "牌太散，不叫。"
            }
            return DdzAiDecision(action = "bid", bid = chosen, speech = speech)
        }

        val mustPlay = lastPlay == null || lastPlaySeat == player.seatIndex
        if (mustPlay) {
            return chooseAiLead(player)
        }
        return chooseAiFollow(player)
    }

    private fun evaluateBidStrength(cards: List<DdzCard>): Double {
        val byVal = cards.groupBy { it.value }
        var s = 0.0
        val hasSJ = byVal.containsKey(16)
        val hasBJ = byVal.containsKey(17)
        if (hasSJ && hasBJ) {
            s += 6.0
        } else {
            if (hasBJ) s += 3.0
            if (hasSJ) s += 2.0
        }
        s += (byVal[15]?.size ?: 0) * 1.8
        s += (byVal[14]?.size ?: 0) * 0.8
        s += (byVal[13]?.size ?: 0) * 0.35
        for ((r, list) in byVal) {
            if (list.size == 4) s += 4.0
            else if (list.size == 3 && r <= 14) s += 0.6
        }
        return s
    }

    private fun chooseAiLead(player: DdzPlayer): DdzAiDecision {
        val hand = player.cards
        val whole = DoudizhuRules.classifyPlay(hand)
        if (whole != null) {
            return DdzAiDecision("play", cardIds = whole.cards.map { it.id }, speech = "一手带走！")
        }

        val sortedAsc = hand.sortedWith(compareBy<DdzCard> { it.value }.thenBy { DoudizhuRules.suitWeight(it.suit) })
        val byVal = sortedAsc.groupBy { it.value }
        val nonBombRanks = byVal.keys.filter { byVal[it]!!.size < 4 }.sorted()

        val oppMinCards = players
            .filter { it.seatIndex != player.seatIndex && (player.isLandlord || it.isLandlord) }
            .minOfOrNull { it.cards.size } ?: 17

        // 1. Try airplane (length >= 2)
        val tripleRanks = nonBombRanks.filter { it <= 14 && byVal[it]!!.size == 3 }
        if (tripleRanks.size >= 2) {
            var runStart = 0
            while (runStart < tripleRanks.size) {
                var runEnd = runStart
                while (runEnd + 1 < tripleRanks.size && tripleRanks[runEnd + 1] == tripleRanks[runEnd] + 1) {
                    runEnd++
                }
                val len = runEnd - runStart + 1
                if (len >= 2) {
                    val run = tripleRanks.subList(runStart, runEnd + 1)
                    val core = run.flatMap { byVal[it]!! }
                    val singles = nonBombRanks.filter { it !in run && byVal[it]!!.size == 1 && it <= 13 }
                    if (singles.size >= len) {
                        val wings = singles.take(len).map { byVal[it]!!.first() }
                        return DdzAiDecision("play", cardIds = (core + wings).map { it.id }, speech = "起飞！")
                    }
                    val pairs = nonBombRanks.filter { it !in run && byVal[it]!!.size == 2 && it <= 13 }
                    if (pairs.size >= len) {
                        val wings = pairs.take(len).flatMap { byVal[it]!! }
                        return DdzAiDecision("play", cardIds = (core + wings).map { it.id }, speech = "飞机带对！")
                    }
                    return DdzAiDecision("play", cardIds = core.map { it.id }, speech = "飞机！")
                }
                runStart = runEnd + 1
            }
        }

        // 2. Try straight (>= 5) using ranks <= 13 (keep A/2)
        val straightPool = nonBombRanks.filter { it <= 13 }
        if (straightPool.size >= 5) {
            var runStart = 0
            while (runStart < straightPool.size) {
                var runEnd = runStart
                while (runEnd + 1 < straightPool.size && straightPool[runEnd + 1] == straightPool[runEnd] + 1) {
                    runEnd++
                }
                if (runEnd - runStart + 1 >= 5) {
                    val run = straightPool.subList(runStart, runEnd + 1)
                    val cards = run.map { byVal[it]!!.first() }
                    return DdzAiDecision("play", cardIds = cards.map { it.id }, speech = "顺子走起！")
                }
                runStart = runEnd + 1
            }
        }

        // 3. Try pair_straight (>= 3 pairs)
        val pairPool = nonBombRanks.filter { it <= 13 && byVal[it]!!.size >= 2 }
        if (pairPool.size >= 3) {
            var runStart = 0
            while (runStart < pairPool.size) {
                var runEnd = runStart
                while (runEnd + 1 < pairPool.size && pairPool[runEnd + 1] == pairPool[runEnd] + 1) {
                    runEnd++
                }
                if (runEnd - runStart + 1 >= 3) {
                    val run = pairPool.subList(runStart, runEnd + 1)
                    val cards = run.flatMap { byVal[it]!!.take(2) }
                    return DdzAiDecision("play", cardIds = cards.map { it.id }, speech = "连对！")
                }
                runStart = runEnd + 1
            }
        }

        // 4. Try triple + wing (low triple <= 13)
        val lowTriple = tripleRanks.firstOrNull { it <= 13 }
        if (lowTriple != null) {
            val lowSingle = nonBombRanks.firstOrNull { it != lowTriple && byVal[it]!!.size == 1 && it <= 13 }
            if (lowSingle != null) {
                return DdzAiDecision("play", cardIds = (byVal[lowTriple]!! + byVal[lowSingle]!!.first()).map { it.id })
            }
            val lowPair = nonBombRanks.firstOrNull { it != lowTriple && byVal[it]!!.size == 2 && it <= 12 }
            if (lowPair != null) {
                return DdzAiDecision("play", cardIds = (byVal[lowTriple]!! + byVal[lowPair]!!).map { it.id })
            }
            return DdzAiDecision("play", cardIds = byVal[lowTriple]!!.map { it.id })
        }

        // 5. Pair vs Single (if opponent has <= 2 cards, prefer pair or high single!)
        val exactPairs = nonBombRanks.filter { byVal[it]!!.size == 2 }
        val exactSingles = nonBombRanks.filter { byVal[it]!!.size == 1 }
        if (oppMinCards == 1) {
            if (exactPairs.isNotEmpty()) {
                return DdzAiDecision("play", cardIds = byVal[exactPairs.first()]!!.map { it.id })
            }
            if (exactSingles.isNotEmpty()) {
                // Lead highest single to prevent opponent from shedding a low single
                return DdzAiDecision("play", cardIds = listOf(byVal[exactSingles.last()]!!.first().id))
            }
        }

        if (exactPairs.isNotEmpty() && (exactSingles.isEmpty() || exactPairs.first() <= exactSingles.first() + 1) && exactPairs.first() <= 13) {
            return DdzAiDecision("play", cardIds = byVal[exactPairs.first()]!!.map { it.id })
        }
        if (exactSingles.isNotEmpty()) {
            return DdzAiDecision("play", cardIds = listOf(byVal[exactSingles.first()]!!.first().id))
        }

        val hint = DoudizhuRules.findHint(hand, null)
        return DdzAiDecision("play", cardIds = if (hint.isNotEmpty()) hint else listOf(hand.last().id))
    }

    private fun chooseAiFollow(player: DdzPlayer): DdzAiDecision {
        val prev = lastPlay ?: return chooseAiLead(player)
        val prevPlayer = getPlayerBySeat(lastPlaySeat)
        val isTeammate = prevPlayer != null && !player.isLandlord && !prevPlayer.isLandlord

        // If we can empty our hand in one play, ALWAYS win immediately!
        val whole = DoudizhuRules.classifyPlay(player.cards)
        if (whole != null && DoudizhuRules.canBeat(whole, prev)) {
            return DdzAiDecision("play", cardIds = whole.cards.map { it.id }, speech = "收工！")
        }

        val candidates = DoudizhuRules.findBeatingCandidates(player.cards, prev)
        if (candidates.isEmpty()) {
            return DdzAiDecision("pass", speech = "")
        }

        val nonBombCandidates = candidates.filter { it.type != "bomb" && it.type != "rocket" }
        val bombCandidates = candidates.filter { it.type == "bomb" || it.type == "rocket" }

        if (isTeammate) {
            val teammateCards = prevPlayer.cards.size
            // Never bomb a teammate; let teammate keep control if they played strong or are nearly out
            if (teammateCards <= 4 || prev.type == "bomb" || prev.type == "rocket" || prev.mainRank >= 12) {
                return DdzAiDecision("pass", speech = "队友漂亮，过！")
            }
            // Only overtake very cheap single/pair from teammate with a cheap mid card
            val gentle = nonBombCandidates.firstOrNull {
                (it.type == "single" || it.type == "pair") && it.mainRank <= 12
            }
            return if (gentle != null && prev.mainRank <= 8) {
                DdzAiDecision("play", cardIds = gentle.cards.map { it.id })
            } else {
                DdzAiDecision("pass")
            }
        }

        // Playing against opponent
        val oppCards = prevPlayer?.cards?.size ?: 17
        val urgent = oppCards <= 3

        if (nonBombCandidates.isNotEmpty()) {
            // If urgent and playing single/pair against opponent with <=2 cards, block with a stronger card
            val picked = if (urgent && oppCards <= 2 && (prev.type == "single" || prev.type == "pair")) {
                nonBombCandidates.last()
            } else {
                nonBombCandidates.first()
            }
            return DdzAiDecision("play", cardIds = picked.cards.map { it.id })
        }

        // Only bombs/rocket can beat
        if (bombCandidates.isNotEmpty()) {
            val shouldBomb = urgent || oppCards <= 5 || player.cards.size <= 6 || prev.count >= 5 || prev.type == "bomb"
            if (shouldBomb) {
                val b = bombCandidates.first()
                val speech = if (b.type == "rocket") "王炸！翻倍！" else "炸掉！"
                return DdzAiDecision("play", cardIds = b.cards.map { it.id }, speech = speech)
            }
        }

        return DdzAiDecision("pass")
    }

    fun buildViewJson(
        viewerPlayerId: String,
        roomCode: String,
        hostId: String,
        turnDeadlineTs: Long?,
        turnTimeoutSec: Int,
        connectedMap: Map<String, Boolean>,
    ): JSONObject {
        val viewer = getPlayerById(viewerPlayerId)
        val legal = getLegalActions(viewerPlayerId)

        val kittyArr = JSONArray()
        if (phase == "bidding") {
            repeat(kittyCards.size) { kittyArr.put(JSONObject().put("hidden", true)) }
        } else if (phase == "playing" || phase == "ended") {
            for (c in kittyCards) kittyArr.put(c.toJson())
        }

        val revealAll = phase == "ended"
        val seatsArr = JSONArray()
        for (p in players) {
            val showCards = p.playerId == viewerPlayerId || revealAll
            val cardsArr = JSONArray()
            if (showCards) {
                for (c in p.cards) cardsArr.put(c.toJson())
            } else {
                repeat(p.cards.size) { cardsArr.put(JSONObject().put("hidden", true)) }
            }
            val playedArr = JSONArray()
            for (c in p.lastPlayedCards) playedArr.put(c.toJson())

            val connected = if (p.isAI) true else (connectedMap[p.playerId] == true)
            seatsArr.put(
                JSONObject()
                    .put("playerId", p.playerId)
                    .put("seatIndex", p.seatIndex)
                    .put("nickname", p.nickname)
                    .put("avatar", p.avatar)
                    .put("isAI", p.isAI)
                    .put("isHost", p.playerId == hostId)
                    .put("connected", connected)
                    .put("sittingOut", false)
                    .put("chips", p.chips)
                    .put("role", p.role)
                    .put("isLandlord", p.isLandlord)
                    .put("bid", p.bid)
                    .put("playCount", p.playCount)
                    .put("cardCount", p.cards.size)
                    .put("cards", cardsArr)
                    .put("lastAction", p.lastAction)
                    .put("actionText", p.actionText)
                    .put("lastPlayedCards", playedArr)
                    .put("winner", p.winner)
                    .put("wonAmount", p.wonAmount)
                    .put("deltaChips", p.deltaChips)
                    .put("bubble", p.bubble)
            )
        }

        val validBidsArr = JSONArray()
        for (b in legal.validBids) validBidsArr.put(b)
        val hintArr = JSONArray()
        for (cid in legal.hintCardIds) hintArr.put(cid)

        val lastEventObj = JSONObject()
            .put("type", lastEventType)
            .put("gameType", "doudizhu")
            .put("seatIndex", lastEventSeat)
            .put("playType", lastEventPlayType)
        if (phase == "ended") {
            val winnersArr = JSONArray()
            for (p in players) {
                if (p.winner) {
                    winnersArr.put(
                        JSONObject()
                            .put("playerId", p.playerId)
                            .put("seatIndex", p.seatIndex)
                            .put("amount", p.wonAmount)
                    )
                }
            }
            lastEventObj
                .put("winnerSide", winnerSide)
                .put("winnerSeat", lastEventSeat)
                .put("isSpring", isSpring)
                .put("multiplier", multiplier)
                .put("bombCount", bombCount)
                .put("bidScore", bidScore)
                .put("winners", winnersArr)
        }

        return JSONObject()
            .put("gameType", "doudizhu")
            .put("roomCode", roomCode)
            .put("hostId", hostId)
            .put("handNo", handNo)
            .put("phase", phase)
            .put("ddzBidMode", ddzBidMode)
            .put("bidSubPhase", bidSubPhase)
            .put("callerSeat", callerSeat)
            .put("robCount", robCount)
            .put("baseBet", baseBet)
            .put("bidScore", bidScore)
            .put("multiplier", multiplier)
            .put("turnSeat", turnSeat)
            .put("landlordSeat", landlordSeat)
            .put("lastPlaySeat", lastPlaySeat)
            .put("lastPlay", lastPlay?.toJson() ?: JSONObject.NULL)
            .put("kittyCards", kittyArr)
            .put("winnerSide", winnerSide)
            .put("isSpring", isSpring)
            .put("bombCount", bombCount)
            .put("revealAll", revealAll)
            .put("runout", false)
            .put("message", message)
            .put("lastEvent", lastEventObj)
            .put("turnDeadlineTs", turnDeadlineTs ?: JSONObject.NULL)
            .put("turnTimeoutSec", turnTimeoutSec)
            .put("myPlayerId", viewer?.playerId ?: JSONObject.NULL)
            .put("mySeatIndex", viewer?.seatIndex ?: -1)
            .put("seats", seatsArr)
            .put(
                "legalActions",
                JSONObject()
                    .put("isMyTurn", legal.isMyTurn)
                    .put("phase", legal.phase)
                    .put("ddzBidMode", legal.ddzBidMode)
                    .put("bidSubPhase", legal.bidSubPhase)
                    .put("validBids", validBidsArr)
                    .put("canCallLandlord", legal.canCallLandlord)
                    .put("canRobLandlord", legal.canRobLandlord)
                    .put("canPassBid", legal.canPassBid)
                    .put("canPlay", legal.canPlay)
                    .put("canPass", legal.canPass)
                    .put("mustPlay", legal.mustPlay)
                    .put("hintCardIds", hintArr),
            )
    }
}
