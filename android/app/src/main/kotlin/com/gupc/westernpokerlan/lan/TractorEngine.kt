package com.gupc.westernpokerlan.lan

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import kotlin.math.max
import kotlin.math.min

data class TractorCard(
    val id: String,
    val deck: Int,
    val suit: String,
    val color: String,
    val label: String,
    val value: Int,
) {
    val point: Int
        get() = when (value) {
            5 -> 5
            10, 13 -> 10
            else -> 0
        }

    fun toJson(isTrump: Boolean? = null): JSONObject {
        val obj = JSONObject()
            .put("id", id)
            .put("deck", deck)
            .put("suit", suit)
            .put("color", color)
            .put("label", label)
            .put("value", value)
        if (isTrump != null) {
            obj.put("isTrump", isTrump)
        }
        return obj
    }
}

data class TractorPlay(
    val type: String, // "single" | "pair" | "tractor"
    val group: String, // "trump" | "♠" | "♥" | "♣" | "♦"
    val power: Int,
    val pairCount: Int,
    val cards: List<TractorCard>,
)

data class TractorCallOption(
    val suit: String,
    val strength: Int,
    val label: String,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("suit", suit)
        .put("strength", strength)
        .put("label", label)
}

data class TractorTrickEntry(
    val seatIndex: Int,
    val playerId: String,
    val cards: List<TractorCard>,
    val playType: String,
)

data class TractorLastTrick(
    val entries: List<TractorTrickEntry>,
    val winnerSeat: Int,
    val points: Int,
)

data class TractorLegalActions(
    val isMyTurn: Boolean = false,
    val phase: String = "idle",
    val canCallTrump: Boolean = false,
    val callOptions: List<TractorCallOption> = emptyList(),
    val canPassCall: Boolean = false,
    val canBury: Boolean = false,
    val buryCount: Int = 8,
    val hintBuryIds: List<String> = emptyList(),
    val canPlay: Boolean = false,
    val requiredCount: Int = 0,
    val hintCardIds: List<String> = emptyList(),
)

data class TractorAiDecision(
    val action: String,
    val suit: String = "",
    val strength: Int = 0,
    val cardIds: List<String> = emptyList(),
    val speech: String = "",
)

class TractorPlayer(
    val playerId: String,
    val seatIndex: Int,
    val nickname: String,
    val avatar: String,
    val isAI: Boolean,
    val aiProfile: AiProfile?,
    var chips: Int,
) {
    val team: Int
        get() = seatIndex % 2

    var leftTable: Boolean = false
    var autoManaged: Boolean = false
    val isAiControlled: Boolean
        get() = isAI || autoManaged

    var isBanker: Boolean = false
    val cards: MutableList<TractorCard> = mutableListOf()
    var actionText: String = ""
    var winner: Boolean = false
    var wonAmount: Int = 0
    var deltaChips: Int = 0
    var bubble: String = ""
}

object TractorRules {
    private val SUITS = listOf(
        "♠" to "black",
        "♥" to "red",
        "♣" to "black",
        "♦" to "red",
    )

    private val RANKS = listOf(
        "2" to 2, "3" to 3, "4" to 4, "5" to 5, "6" to 6, "7" to 7, "8" to 8,
        "9" to 9, "10" to 10, "J" to 11, "Q" to 12, "K" to 13, "A" to 14,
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

    fun rankLabel(value: Int): String = when (value) {
        11 -> "J"
        12 -> "Q"
        13 -> "K"
        14 -> "A"
        16 -> "小王"
        17 -> "大王"
        else -> value.toString()
    }

    fun createDeck(): MutableList<TractorCard> {
        val deck = ArrayList<TractorCard>(108)
        for (d in 1..2) {
            for ((suit, color) in SUITS) {
                for ((label, value) in RANKS) {
                    deck.add(
                        TractorCard(
                            id = "d${d}_${suit}${label}",
                            deck = d,
                            suit = suit,
                            color = color,
                            label = label,
                            value = value,
                        )
                    )
                }
            }
            deck.add(TractorCard(id = "d${d}_SJ", deck = d, suit = "🃏", color = "black", label = "小王", value = 16))
            deck.add(TractorCard(id = "d${d}_BJ", deck = d, suit = "👑", color = "red", label = "大王", value = 17))
        }
        for (i in deck.size - 1 downTo 1) {
            val j = rng.nextInt(i + 1)
            val tmp = deck[i]
            deck[i] = deck[j]
            deck[j] = tmp
        }
        return deck
    }

    fun isTrump(card: TractorCard, levelRank: Int, trumpSuit: String): Boolean {
        if (card.value >= 16) return true
        if (card.value == levelRank) return true
        if (trumpSuit.isNotEmpty() && trumpSuit != "NT" && card.suit == trumpSuit) return true
        return false
    }

    fun effectiveGroup(card: TractorCard, levelRank: Int, trumpSuit: String): String =
        if (isTrump(card, levelRank, trumpSuit)) "trump" else card.suit

    /**
     * Power scale within effectiveGroup (strictly consecutive for tractor detection):
     * - Side suit (values 2..14 excluding levelRank): 1..12
     * - Trump suit with trumpSuit in {♠,♥,♣,♦}:
     *   - non-level trump suit cards: 1..12
     *   - off-suit level cards: 13
     *   - trump-suit level cards: 14
     *   - SJ: 15
     *   - BJ: 16
     * - Trump suit == "NT" (no-trump):
     *   - off-suit level cards: 13
     *   - SJ: 14
     *   - BJ: 15
     */
    fun cardPower(card: TractorCard, levelRank: Int, trumpSuit: String): Int {
        val isNt = trumpSuit == "NT"
        if (card.value == 17) return if (isNt) 15 else 16
        if (card.value == 16) return if (isNt) 14 else 15
        if (card.value == levelRank) {
            return if (!isNt && trumpSuit.isNotEmpty() && card.suit == trumpSuit) 14 else 13
        }
        // Regular rank 2..14 excluding levelRank -> 1..12
        return if (card.value < levelRank) card.value - 1 else card.value - 2
    }

    fun exactPairKey(card: TractorCard): String = "${card.suit}#${card.value}"

    fun sortHand(cards: List<TractorCard>, levelRank: Int, trumpSuit: String): List<TractorCard> {
        return cards.sortedWith(
            compareByDescending<TractorCard> { if (isTrump(it, levelRank, trumpSuit)) 1 else 0 }
                .thenComparator { a, b ->
                    val ta = isTrump(a, levelRank, trumpSuit)
                    val tb = isTrump(b, levelRank, trumpSuit)
                    if (ta && tb) {
                        val pCmp = cardPower(b, levelRank, trumpSuit).compareTo(cardPower(a, levelRank, trumpSuit))
                        if (pCmp != 0) pCmp else suitWeight(b.suit).compareTo(suitWeight(a.suit))
                    } else {
                        val sCmp = suitWeight(b.suit).compareTo(suitWeight(a.suit))
                        if (sCmp != 0) sCmp else cardPower(b, levelRank, trumpSuit).compareTo(cardPower(a, levelRank, trumpSuit))
                    }
                }
        )
    }

    fun classifyPlay(cards: List<TractorCard>, levelRank: Int, trumpSuit: String): TractorPlay? {
        if (cards.isEmpty()) return null
        val n = cards.size
        val firstGroup = effectiveGroup(cards[0], levelRank, trumpSuit)
        if (cards.any { effectiveGroup(it, levelRank, trumpSuit) != firstGroup }) return null

        if (n == 1) {
            val c = cards[0]
            return TractorPlay(
                type = "single",
                group = firstGroup,
                power = cardPower(c, levelRank, trumpSuit),
                pairCount = 0,
                cards = cards,
            )
        }

        if (n == 2) {
            if (exactPairKey(cards[0]) != exactPairKey(cards[1])) return null
            return TractorPlay(
                type = "pair",
                group = firstGroup,
                power = cardPower(cards[0], levelRank, trumpSuit),
                pairCount = 1,
                cards = cards,
            )
        }

        if (n >= 4 && n % 2 == 0) {
            val byKey = cards.groupBy { exactPairKey(it) }
            if (byKey.values.any { it.size != 2 }) return null
            val powers = byKey.values.map { cardPower(it.first(), levelRank, trumpSuit) }
            // Powers must all be distinct and strictly consecutive (e.g. off-suit level pair + trump level pair + SJ + BJ)
            if (powers.toSet().size != powers.size) return null
            val sortedAsc = powers.sorted()
            for (i in 1 until sortedAsc.size) {
                if (sortedAsc[i] != sortedAsc[i - 1] + 1) return null
            }
            return TractorPlay(
                type = "tractor",
                group = firstGroup,
                power = sortedAsc.last(),
                pairCount = sortedAsc.size,
                cards = sortHand(cards, levelRank, trumpSuit),
            )
        }

        return null
    }

    fun countExactPairs(cards: List<TractorCard>): Int =
        cards.groupBy { exactPairKey(it) }.values.sumOf { it.size / 2 }

    fun findExactPairs(cards: List<TractorCard>, levelRank: Int, trumpSuit: String): List<Pair<Int, List<TractorCard>>> {
        return cards.groupBy { exactPairKey(it) }
            .values
            .filter { it.size >= 2 }
            .map { cardPower(it.first(), levelRank, trumpSuit) to it.take(2) }
            .sortedBy { it.first }
    }

    /**
     * Find all valid tractors of exact length [pairLen] within [cards] (must share same effectiveGroup).
     */
    fun findTractorsOfLength(
        cards: List<TractorCard>,
        pairLen: Int,
        levelRank: Int,
        trumpSuit: String,
    ): List<TractorPlay> {
        if (pairLen < 2) return emptyList()
        val pairsByPower = findExactPairs(cards, levelRank, trumpSuit).groupBy { it.first }
        val sortedPowers = pairsByPower.keys.sorted()
        val out = mutableListOf<TractorPlay>()
        for (i in 0..sortedPowers.size - pairLen) {
            var consecutive = true
            for (k in 1 until pairLen) {
                if (sortedPowers[i + k] != sortedPowers[i + k - 1] + 1) {
                    consecutive = false
                    break
                }
            }
            if (consecutive) {
                val tractorCards = mutableListOf<TractorCard>()
                for (k in 0 until pairLen) {
                    tractorCards.addAll(pairsByPower[sortedPowers[i + k]]!!.first().second)
                }
                val play = classifyPlay(tractorCards, levelRank, trumpSuit)
                if (play != null && play.type == "tractor") out.add(play)
            }
        }
        return out
    }

    fun validateFollowPlay(
        hand: List<TractorCard>,
        selected: List<TractorCard>,
        leadType: String,
        leadGroup: String,
        leadCount: Int,
        leadPairs: Int,
        levelRank: Int,
        trumpSuit: String,
    ): String? {
        if (selected.size != leadCount) {
            return "跟牌必须恰好出 $leadCount 张"
        }
        val suitCards = hand.filter { effectiveGroup(it, levelRank, trumpSuit) == leadGroup }
        val selectedSuit = selected.filter { effectiveGroup(it, levelRank, trumpSuit) == leadGroup }

        if (suitCards.size <= leadCount) {
            if (selectedSuit.size != suitCards.size) {
                val gName = if (leadGroup == "trump") "主牌" else leadGroup
                return "必须先出完手中的所有 $gName"
            }
            return null
        }

        // Player has more than leadCount cards of leadGroup -> MUST play all from leadGroup
        if (selectedSuit.size != leadCount) {
            val gName = if (leadGroup == "trump") "主牌" else leadGroup
            return "手中 $gName 充足，必须全跟 $gName"
        }

        if (leadType == "pair") {
            val availPairs = countExactPairs(suitCards)
            if (availPairs > 0 && countExactPairs(selectedSuit) < 1) {
                return "有对子时必须跟对子"
            }
        } else if (leadType == "tractor") {
            val availTractors = findTractorsOfLength(suitCards, leadPairs, levelRank, trumpSuit)
            if (availTractors.isNotEmpty()) {
                val play = classifyPlay(selectedSuit, levelRank, trumpSuit)
                if (play == null || play.type != "tractor" || play.pairCount != leadPairs) {
                    return "有拖拉机时必须跟拖拉机"
                }
            } else {
                val availPairs = countExactPairs(suitCards)
                val reqPairs = min(leadPairs, availPairs)
                if (countExactPairs(selectedSuit) < reqPairs) {
                    return "必须尽量跟出对子（至少 $reqPairs 对）"
                }
            }
        }
        return null
    }

    fun pickLegalFollow(
        hand: List<TractorCard>,
        leadType: String,
        leadGroup: String,
        leadCount: Int,
        leadPairs: Int,
        levelRank: Int,
        trumpSuit: String,
    ): List<TractorCard> {
        val suitCards = hand.filter { effectiveGroup(it, levelRank, trumpSuit) == leadGroup }
            .sortedBy { cardPower(it, levelRank, trumpSuit) }
        val otherCards = hand.filter { effectiveGroup(it, levelRank, trumpSuit) != leadGroup }
            .sortedWith(
                compareBy<TractorCard> { if (isTrump(it, levelRank, trumpSuit)) 1 else 0 }
                    .thenBy { it.point }
                    .thenBy { cardPower(it, levelRank, trumpSuit) }
            )

        if (suitCards.size <= leadCount) {
            return suitCards + otherCards.take(leadCount - suitCards.size)
        }

        if (leadType == "single") {
            return listOf(suitCards.first())
        }

        if (leadType == "pair") {
            val pairs = findExactPairs(suitCards, levelRank, trumpSuit)
            return if (pairs.isNotEmpty()) {
                pairs.first().second
            } else {
                suitCards.take(2)
            }
        }

        // tractor
        val tractors = findTractorsOfLength(suitCards, leadPairs, levelRank, trumpSuit)
        if (tractors.isNotEmpty()) {
            return tractors.first().cards
        }
        val chosen = mutableListOf<TractorCard>()
        val usedIds = mutableSetOf<String>()
        val pairs = findExactPairs(suitCards, levelRank, trumpSuit)
        for ((_, pCards) in pairs) {
            if (chosen.size >= leadCount) break
            chosen.addAll(pCards)
            for (c in pCards) usedIds.add(c.id)
        }
        for (c in suitCards) {
            if (chosen.size >= leadCount) break
            if (usedIds.add(c.id)) chosen.add(c)
        }
        return chosen.take(leadCount)
    }

    fun pickBuryCards(hand: List<TractorCard>, levelRank: Int, trumpSuit: String): List<TractorCard> {
        // Avoid burying trumps & high points when safe
        val ordered = hand.sortedWith(
            compareBy<TractorCard> { if (isTrump(it, levelRank, trumpSuit)) 1 else 0 }
                .thenBy { it.point }
                .thenBy { cardPower(it, levelRank, trumpSuit) }
        )
        return ordered.take(8)
    }
}

class TractorEngine(
    val baseBet: Int = 10,
    val startingChips: Int = 1000,
    playerInputs: List<EnginePlayerInput>,
) {
    val players: List<TractorPlayer>
    val teamLevels: IntArray = intArrayOf(2, 2)

    var handNo: Int = 0
        private set
    var phase: String = "idle"
        private set
    var levelRank: Int = 2
        private set
    var trumpSuit: String = ""
        private set
    var bankerSeat: Int = 0
        private set
    var bankerTeam: Int = 0
        private set
    var callerSeat: Int = -1
        private set
    var callStrength: Int = 0
        private set
    var defenderPoints: Int = 0
        private set
    var trickNo: Int = 1
        private set
    var turnSeat: Int = -1
        private set
    var trickLeadSeat: Int = -1
        private set
    var trickLeadType: String = ""
        private set
    var trickLeadGroup: String = ""
        private set
    val trickCards: MutableList<TractorTrickEntry> = mutableListOf()
    var lastTrick: TractorLastTrick? = null
        private set
    val kittyCards: MutableList<TractorCard> = mutableListOf()
    var kittyPoints: Int = 0
        private set
    var kittyMultiplier: Int = 1
        private set
    var winnerTeam: Int = -1
        private set
    var levelGain: Int = 0
        private set
    var message: String = "等待开始拖拉机（80分）"
        private set
    var lastEventType: String = "idle"
        private set
    var lastEventSeat: Int = -1
        private set

    private var callsDone: Int = 0
    private var trickLeadCount: Int = 0
    private var trickLeadPairs: Int = 0
    private var nextBankerSeat: Int = 0
    private var callHasBigJokerPair: Boolean = false
    private val rng = SecureRandom()

    init {
        if (playerInputs.size != 4) {
            throw EngineException("TRACTOR_REQUIRES_4_PLAYERS", "拖拉机需要恰好 4 名玩家（当前 ${playerInputs.size} 人）")
        }
        val sorted = playerInputs.sortedBy { it.seatIndex }
        players = sorted.mapIndexed { idx, p ->
            TractorPlayer(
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

    fun getPlayerById(playerId: String): TractorPlayer? = players.firstOrNull { it.playerId == playerId }

    fun getPlayerBySeat(seatIndex: Int): TractorPlayer? = players.firstOrNull { it.seatIndex == seatIndex }

    private fun nextSeat(seat: Int): Int = (seat + 1) % 4

    fun rebuyPlayer(playerId: String, amount: Int = startingChips): TractorPlayer {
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
            if (p.isAI && p.chips < baseBet * 4) {
                p.chips = startingChips
            }
        }
        handNo += 1
        bankerSeat = if (handNo == 1) 0 else nextBankerSeat
        bankerTeam = bankerSeat % 2
        levelRank = teamLevels[bankerTeam]
        trumpSuit = ""
        callerSeat = -1
        callStrength = 0
        callHasBigJokerPair = false
        callsDone = 0
        defenderPoints = 0
        trickNo = 1
        trickLeadSeat = -1
        trickLeadType = ""
        trickLeadGroup = ""
        trickLeadCount = 0
        trickLeadPairs = 0
        trickCards.clear()
        lastTrick = null
        kittyCards.clear()
        kittyPoints = 0
        kittyMultiplier = 1
        winnerTeam = -1
        levelGain = 0

        val deck = TractorRules.createDeck()
        for (p in players) {
            p.cards.clear()
            p.isBanker = p.seatIndex == bankerSeat
            p.actionText = if (p.isBanker) "庄家" else ""
            p.winner = false
            p.wonAmount = 0
            p.deltaChips = 0
            p.bubble = ""
        }
        // Deal 25 cards each (100 cards), remaining 8 are kittyCards
        for (i in 0 until 100) {
            players[i % 4].cards.add(deck[i])
        }
        kittyCards.addAll(deck.subList(100, 108))
        for (p in players) {
            sortPlayerHand(p)
        }

        phase = "calling"
        turnSeat = bankerSeat
        lastEventType = "hand_started"
        lastEventSeat = turnSeat
        val lvLabel = TractorRules.rankLabel(levelRank)
        val firstName = getPlayerBySeat(turnSeat)?.nickname ?: "庄家"
        message = "第 $handNo 局 · 打 $lvLabel · 亮主阶段，轮到 $firstName"
    }

    private fun sortPlayerHand(p: TractorPlayer) {
        val sorted = TractorRules.sortHand(p.cards, levelRank, trumpSuit)
        p.cards.clear()
        p.cards.addAll(sorted)
    }

    fun availableCallOptions(player: TractorPlayer): List<TractorCallOption> {
        if (phase != "calling") return emptyList()
        val opts = mutableListOf<TractorCallOption>()
        val lvLabel = TractorRules.rankLabel(levelRank)
        for (suit in listOf("♠", "♥", "♣", "♦")) {
            val count = player.cards.count { it.suit == suit && it.value == levelRank }
            if (count >= 1 && callStrength == 0) {
                opts.add(TractorCallOption(suit, 1, "亮 $suit$lvLabel"))
            }
            if (count >= 2 && (callStrength < 2 || (callerSeat == player.seatIndex && trumpSuit == suit && callStrength == 1))) {
                val prefix = if (callStrength == 0) "亮" else "反"
                opts.add(TractorCallOption(suit, 2, "$prefix $suit$lvLabel 对"))
            }
        }
        val sjCount = player.cards.count { it.value == 16 }
        val bjCount = player.cards.count { it.value == 17 }
        if (sjCount >= 2 && (callStrength < 2 || trumpSuit != "NT")) {
            opts.add(TractorCallOption("NT", 2, "无主(双小王)"))
        }
        if (bjCount >= 2 && (callStrength < 2 || trumpSuit != "NT" || !callHasBigJokerPair)) {
            opts.add(TractorCallOption("NT", 2, "无主(双大王)"))
        }
        return opts
    }

    fun getLegalActions(playerId: String): TractorLegalActions {
        val p = getPlayerById(playerId) ?: return TractorLegalActions(phase = phase)
        val isMyTurn = phase in setOf("calling", "burying", "playing") && p.seatIndex == turnSeat
        if (!isMyTurn) {
            return TractorLegalActions(isMyTurn = false, phase = phase)
        }
        return when (phase) {
            "calling" -> {
                val opts = availableCallOptions(p)
                TractorLegalActions(
                    isMyTurn = true,
                    phase = phase,
                    canCallTrump = opts.isNotEmpty(),
                    callOptions = opts,
                    canPassCall = true,
                )
            }

            "burying" -> {
                val hintBury = TractorRules.pickBuryCards(p.cards, levelRank, trumpSuit).map { it.id }
                TractorLegalActions(
                    isMyTurn = true,
                    phase = phase,
                    canBury = true,
                    buryCount = 8,
                    hintBuryIds = hintBury,
                )
            }

            "playing" -> {
                val hint = computeHintPlay(p).map { it.id }
                val reqCount = if (trickCards.isEmpty()) 0 else trickLeadCount
                TractorLegalActions(
                    isMyTurn = true,
                    phase = phase,
                    canPlay = true,
                    requiredCount = reqCount,
                    hintCardIds = hint,
                )
            }

            else -> TractorLegalActions(phase = phase)
        }
    }

    fun applyAction(
        playerId: String,
        action: String,
        suit: String = "",
        strength: Int = 0,
        cardIds: List<String> = emptyList(),
        speech: String = "",
        actionTextOverride: String? = null,
    ) {
        if (phase !in setOf("calling", "burying", "playing")) {
            throw EngineException("INVALID_PHASE", "当前阶段无法操作")
        }
        val actor = getPlayerById(playerId) ?: throw EngineException("PLAYER_NOT_FOUND", "玩家不在牌桌中")
        if (actor.seatIndex != turnSeat) {
            throw EngineException("NOT_YOUR_TURN", "还没轮到你行动")
        }
        actor.bubble = speech

        when (phase) {
            "calling" -> {
                when (action) {
                    "call_trump" -> {
                        val opts = availableCallOptions(actor)
                        val match = if (strength > 0) {
                            opts.firstOrNull { it.suit == suit && it.strength == strength }
                        } else {
                            opts.filter { it.suit == suit }.maxByOrNull { it.strength }
                        } ?: throw EngineException("INVALID_CALL", "无法亮主 $suit（牌力不足或未达到反主条件）")

                        trumpSuit = match.suit
                        callerSeat = actor.seatIndex
                        callStrength = match.strength
                        if (match.suit == "NT") {
                            callHasBigJokerPair = match.label.contains("大王")
                        } else {
                            callHasBigJokerPair = false
                        }
                        actor.actionText = actionTextOverride ?: match.label
                        lastEventType = "call_trump"
                        lastEventSeat = actor.seatIndex
                        for (p in players) sortPlayerHand(p)
                        advanceCallingTurn("${actor.nickname} ${match.label}")
                    }

                    "pass_call" -> {
                        actor.actionText = actionTextOverride ?: "不亮"
                        lastEventType = "pass_call"
                        lastEventSeat = actor.seatIndex
                        advanceCallingTurn("${actor.nickname} 不亮")
                    }

                    else -> throw EngineException("INVALID_ACTION", "亮主阶段仅支持 call_trump / pass_call")
                }
            }

            "burying" -> {
                if (action != "bury") {
                    throw EngineException("INVALID_ACTION", "扣底阶段仅支持 bury 操作")
                }
                if (cardIds.size != 8) {
                    throw EngineException("INVALID_BURY_COUNT", "必须恰好扣 8 张底牌（当前 ${cardIds.size} 张）")
                }
                if (cardIds.toSet().size != 8) {
                    throw EngineException("DUPLICATE_CARDS", "扣底牌中包含重复卡牌")
                }
                val cardMap = actor.cards.associateBy { it.id }
                val buried = cardIds.map { cid ->
                    cardMap[cid] ?: throw EngineException("CARD_NOT_IN_HAND", "手牌中不存在：$cid")
                }
                val buriedIds = buried.map { it.id }.toSet()
                actor.cards.removeAll { it.id in buriedIds }
                kittyCards.clear()
                kittyCards.addAll(buried)
                kittyPoints = kittyCards.sumOf { it.point }
                sortPlayerHand(actor)
                actor.actionText = actionTextOverride ?: "已扣底"

                phase = "playing"
                trickNo = 1
                turnSeat = bankerSeat
                trickLeadSeat = bankerSeat
                trickLeadType = ""
                trickLeadGroup = ""
                trickLeadCount = 0
                trickLeadPairs = 0
                trickCards.clear()
                lastEventType = "buried"
                lastEventSeat = actor.seatIndex
                message = "${actor.nickname} 完成扣底 · 第 1 墩由庄家领出"
            }

            "playing" -> {
                if (action != "play") {
                    throw EngineException("INVALID_ACTION", "出牌阶段仅支持 play 操作")
                }
                if (cardIds.isEmpty()) {
                    throw EngineException("EMPTY_PLAY", "请选择要出的牌")
                }
                if (cardIds.toSet().size != cardIds.size) {
                    throw EngineException("DUPLICATE_CARDS", "出牌中包含重复卡牌")
                }
                val cardMap = actor.cards.associateBy { it.id }
                val selected = cardIds.map { cid ->
                    cardMap[cid] ?: throw EngineException("CARD_NOT_IN_HAND", "手牌中不存在：$cid")
                }

                val entryPlayType: String
                if (trickCards.isEmpty()) {
                    val play = TractorRules.classifyPlay(selected, levelRank, trumpSuit)
                        ?: throw EngineException("INVALID_LEAD", "领出牌型必须为单张、对子或拖拉机")
                    trickLeadSeat = actor.seatIndex
                    trickLeadType = play.type
                    trickLeadGroup = play.group
                    trickLeadCount = play.cards.size
                    trickLeadPairs = play.pairCount
                    entryPlayType = play.type
                } else {
                    val err = TractorRules.validateFollowPlay(
                        hand = actor.cards,
                        selected = selected,
                        leadType = trickLeadType,
                        leadGroup = trickLeadGroup,
                        leadCount = trickLeadCount,
                        leadPairs = trickLeadPairs,
                        levelRank = levelRank,
                        trumpSuit = trumpSuit,
                    )
                    if (err != null) {
                        throw EngineException("INVALID_FOLLOW", err)
                    }
                    val classified = TractorRules.classifyPlay(selected, levelRank, trumpSuit)
                    entryPlayType = classified?.type ?: "mixed"
                }

                val playedIds = selected.map { it.id }.toSet()
                actor.cards.removeAll { it.id in playedIds }
                val sortedPlayed = TractorRules.sortHand(selected, levelRank, trumpSuit)
                trickCards.add(
                    TractorTrickEntry(
                        seatIndex = actor.seatIndex,
                        playerId = actor.playerId,
                        cards = sortedPlayed,
                        playType = entryPlayType,
                    )
                )
                actor.actionText = actionTextOverride ?: playTypeLabel(entryPlayType)
                lastEventType = "play"
                lastEventSeat = actor.seatIndex

                if (trickCards.size < 4) {
                    turnSeat = nextSeat(actor.seatIndex)
                    val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "下家"
                    message = "${actor.nickname} 出牌 · 轮到 $nextName 跟牌"
                } else {
                    resolveTrick()
                }
            }
        }
    }

    private fun playTypeLabel(type: String): String = when (type) {
        "single" -> "单张"
        "pair" -> "对子"
        "tractor" -> "拖拉机"
        else -> "跟牌"
    }

    private fun advanceCallingTurn(prefixMsg: String) {
        callsDone += 1
        if (callsDone >= 4) {
            if (trumpSuit.isEmpty()) {
                // Fallback: flip kitty to determine trump
                val firstNonJoker = kittyCards.firstOrNull { it.value <= 14 }
                trumpSuit = firstNonJoker?.suit ?: "NT"
                callerSeat = -1
                callStrength = 0
                for (p in players) sortPlayerHand(p)
            }
            val banker = getPlayerBySeat(bankerSeat)!!
            banker.cards.addAll(kittyCards)
            sortPlayerHand(banker)
            phase = "burying"
            turnSeat = bankerSeat
            lastEventType = "enter_burying"
            lastEventSeat = bankerSeat
            val trumpLabel = if (trumpSuit == "NT") "无主" else trumpSuit
            message = "$prefixMsg · 确定主花色为 $trumpLabel · 请庄家 ${banker.nickname} 扣底 8 张"
        } else {
            turnSeat = nextSeat(turnSeat)
            val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "下家"
            message = "$prefixMsg · 轮到 $nextName 亮主"
        }
    }

    private fun determineTrickWinner(): Int {
        var bestEntry = trickCards[0]
        var bestPlay = TractorRules.classifyPlay(bestEntry.cards, levelRank, trumpSuit)!!
        for (i in 1 until trickCards.size) {
            val cand = trickCards[i]
            val candPlay = TractorRules.classifyPlay(cand.cards, levelRank, trumpSuit) ?: continue
            if (candPlay.type != trickLeadType || candPlay.cards.size != trickLeadCount) continue
            if (trickLeadType == "tractor" && candPlay.pairCount != trickLeadPairs) continue

            val candIsTrump = candPlay.group == "trump"
            val bestIsTrump = bestPlay.group == "trump"

            val candWins = when {
                !bestIsTrump && candIsTrump -> true // Ruff!
                bestIsTrump && !candIsTrump -> false
                candPlay.group != bestPlay.group -> false // Off-suit slough cannot win
                else -> candPlay.power > bestPlay.power // Strict > : ties go to earlier play
            }
            if (candWins) {
                bestEntry = cand
                bestPlay = candPlay
            }
        }
        return bestEntry.seatIndex
    }

    private fun resolveTrick() {
        val winSeat = determineTrickWinner()
        val winner = getPlayerBySeat(winSeat)!!
        val pts = trickCards.sumOf { e -> e.cards.sumOf { it.point } }
        if (winner.team != bankerTeam) {
            defenderPoints += pts
        }
        lastTrick = TractorLastTrick(
            entries = trickCards.toList(),
            winnerSeat = winSeat,
            points = pts,
        )
        lastEventType = "trick_ended"
        lastEventSeat = winSeat

        if (trickNo >= 25 || players.any { it.cards.isEmpty() }) {
            kittyPoints = kittyCards.sumOf { it.point }
            if (winner.team != bankerTeam) {
                kittyMultiplier = when (trickLeadType) {
                    "single" -> 2
                    "pair" -> 4
                    "tractor" -> min(8, 1 shl trickLeadPairs)
                    else -> 2
                }
                defenderPoints += kittyPoints * kittyMultiplier
            } else {
                kittyMultiplier = 1
            }
            settleHand()
        } else {
            trickNo += 1
            trickCards.clear()
            trickLeadType = ""
            trickLeadGroup = ""
            trickLeadCount = 0
            trickLeadPairs = 0
            trickLeadSeat = winSeat
            turnSeat = winSeat
            val ptNote = if (pts > 0) "（+${pts}分）" else ""
            message = "第 ${trickNo - 1} 墩由 ${winner.nickname} 赢下$ptNote · 闲家当前 $defenderPoints 分"
        }
    }

    private fun advanceLevel(current: Int, gain: Int): Int {
        var lv = current + gain
        if (lv > 14) lv = ((lv - 2) % 13) + 2
        return lv.coerceIn(2, 14)
    }

    private fun settleHand() {
        if (defenderPoints < 80) {
            winnerTeam = bankerTeam
            levelGain = when {
                defenderPoints == 0 -> 3
                defenderPoints < 40 -> 2
                else -> 1
            }
            teamLevels[bankerTeam] = advanceLevel(teamLevels[bankerTeam], levelGain)
            nextBankerSeat = (bankerSeat + 2) % 4
        } else {
            winnerTeam = 1 - bankerTeam
            levelGain = min(3, (defenderPoints - 80) / 40)
            teamLevels[winnerTeam] = advanceLevel(teamLevels[winnerTeam], levelGain)
            nextBankerSeat = (bankerSeat + 1) % 4
        }

        val stake = baseBet * max(1, levelGain)
        val losers = players.filter { it.team != winnerTeam }
        val winners = players.filter { it.team == winnerTeam }.sortedBy { it.seatIndex }
        var totalCollected = 0
        for (l in losers) {
            val paid = min(l.chips, stake)
            l.chips -= paid
            l.deltaChips = -paid
            l.winner = false
            l.wonAmount = 0
            l.actionText = "-$paid"
            totalCollected += paid
        }
        val half = totalCollected / 2
        val rem = totalCollected - half * 2
        winners.forEachIndexed { idx, w ->
            val gain = half + if (idx == 0) rem else 0
            w.chips += gain
            w.deltaChips = gain
            w.winner = true
            w.wonAmount = gain
            w.actionText = "+$gain"
        }

        phase = "ended"
        turnSeat = -1
        lastEventType = "hand_ended"
        lastEventSeat = winners.firstOrNull()?.seatIndex ?: -1
        val sideName = if (winnerTeam == bankerTeam) "庄家队" else "闲家队"
        val kittyNote = if (kittyMultiplier > 1) "（抠底 ×$kittyMultiplier）" else ""
        message = "本局结束！$sideName 获胜$kittyNote · 闲家得分 $defenderPoints · 升 $levelGain 级"
    }

    private fun computeHintPlay(player: TractorPlayer): List<TractorCard> {
        if (player.cards.isEmpty()) return emptyList()
        if (trickCards.isEmpty()) {
            val lowest = player.cards.minWithOrNull(
                compareBy<TractorCard> { if (TractorRules.isTrump(it, levelRank, trumpSuit)) 1 else 0 }
                    .thenBy { TractorRules.cardPower(it, levelRank, trumpSuit) }
            )!!
            return listOf(lowest)
        }
        return TractorRules.pickLegalFollow(
            hand = player.cards,
            leadType = trickLeadType,
            leadGroup = trickLeadGroup,
            leadCount = trickLeadCount,
            leadPairs = trickLeadPairs,
            levelRank = levelRank,
            trumpSuit = trumpSuit,
        )
    }

    fun autoActForTimeout(playerId: String, disconnected: Boolean) {
        val actor = getPlayerById(playerId) ?: return
        if (actor.seatIndex != turnSeat) return
        when (phase) {
            "calling" -> {
                val label = if (disconnected) "断线不亮" else "超时不亮"
                applyAction(playerId, "pass_call", actionTextOverride = label)
            }

            "burying" -> {
                val ids = TractorRules.pickBuryCards(actor.cards, levelRank, trumpSuit).map { it.id }
                val label = if (disconnected) "断线扣底" else "超时扣底"
                applyAction(playerId, "bury", cardIds = ids, actionTextOverride = label)
            }

            "playing" -> {
                val ids = computeHintPlay(actor).map { it.id }
                val label = if (disconnected) "断线托管" else "超时出牌"
                applyAction(playerId, "play", cardIds = ids, actionTextOverride = label)
            }
        }
    }

    fun decideAI(player: TractorPlayer): TractorAiDecision {
        return when (phase) {
            "calling" -> {
                val opts = availableCallOptions(player)
                if (opts.isEmpty()) return TractorAiDecision("pass_call")
                val ntOpt = opts.lastOrNull { it.suit == "NT" }
                if (ntOpt != null && rng.nextDouble() < 0.7) {
                    return TractorAiDecision("call_trump", suit = "NT", strength = ntOpt.strength, speech = "无主！")
                }
                val pairOpt = opts.firstOrNull { it.strength == 2 && it.suit != "NT" }
                if (pairOpt != null) {
                    val suitCount = player.cards.count { it.suit == pairOpt.suit }
                    if (suitCount >= 6 || rng.nextDouble() < 0.45) {
                        return TractorAiDecision("call_trump", suit = pairOpt.suit, strength = 2, speech = "反主 ${pairOpt.suit}！")
                    }
                }
                val singleOpts = opts.filter { it.strength == 1 }
                if (singleOpts.isNotEmpty() && callStrength == 0) {
                    val best = singleOpts.maxByOrNull { opt -> player.cards.count { it.suit == opt.suit } }!!
                    if (player.cards.count { it.suit == best.suit } >= 5 || player.seatIndex == bankerSeat) {
                        return TractorAiDecision("call_trump", suit = best.suit, strength = 1, speech = "亮主 ${best.suit}！")
                    }
                }
                TractorAiDecision("pass_call")
            }

            "burying" -> {
                val ids = TractorRules.pickBuryCards(player.cards, levelRank, trumpSuit).map { it.id }
                TractorAiDecision("bury", cardIds = ids, speech = "扣好了！")
            }

            "playing" -> {
                if (trickCards.isEmpty()) {
                    return decideAiLead(player)
                }
                return decideAiFollow(player)
            }

            else -> TractorAiDecision("pass_call")
        }
    }

    private fun decideAiLead(player: TractorPlayer): TractorAiDecision {
        // Prefer side Ace or strong pair/tractor if available; otherwise lowest side single
        val sideCards = player.cards.filter { !TractorRules.isTrump(it, levelRank, trumpSuit) }
        val pool = if (sideCards.isNotEmpty()) sideCards else player.cards
        val bySuit = pool.groupBy { TractorRules.effectiveGroup(it, levelRank, trumpSuit) }
        for ((_, list) in bySuit) {
            val tractors = TractorRules.findTractorsOfLength(list, 2, levelRank, trumpSuit)
            if (tractors.isNotEmpty()) {
                return TractorAiDecision("play", cardIds = tractors.first().cards.map { it.id }, speech = "拖拉机！")
            }
        }
        for ((_, list) in bySuit) {
            val pairs = TractorRules.findExactPairs(list, levelRank, trumpSuit)
            val highPair = pairs.lastOrNull { it.first >= 11 }
            if (highPair != null) {
                return TractorAiDecision("play", cardIds = highPair.second.map { it.id })
            }
        }
        val sideAce = sideCards.firstOrNull { it.value == 14 }
        if (sideAce != null && rng.nextDouble() < 0.65) {
            return TractorAiDecision("play", cardIds = listOf(sideAce.id))
        }
        val lowest = pool.minByOrNull { TractorRules.cardPower(it, levelRank, trumpSuit) }!!
        return TractorAiDecision("play", cardIds = listOf(lowest.id))
    }

    private fun decideAiFollow(player: TractorPlayer): TractorAiDecision {
        val currentWinSeat = determineTrickWinner()
        val partnerWinning = (currentWinSeat % 2) == player.team
        val suitCards = player.cards.filter {
            TractorRules.effectiveGroup(it, levelRank, trumpSuit) == trickLeadGroup
        }

        val chosen: List<TractorCard> = if (suitCards.size >= trickLeadCount && trickLeadType == "single") {
            val best = TractorRules.classifyPlay(trickCards[0].cards, levelRank, trumpSuit)!!
            var curBestPower = best.power
            var curBestIsTrump = best.group == "trump"
            for (i in 1 until trickCards.size) {
                val cp = TractorRules.classifyPlay(trickCards[i].cards, levelRank, trumpSuit) ?: continue
                if (cp.type != "single") continue
                val ct = cp.group == "trump"
                if ((!curBestIsTrump && ct) || (cp.group == trickLeadGroup && !curBestIsTrump && cp.power > curBestPower) || (curBestIsTrump && ct && cp.power > curBestPower)) {
                    curBestPower = cp.power
                    curBestIsTrump = ct
                }
            }
            val trickPts = trickCards.sumOf { e -> e.cards.sumOf { it.point } }
            if (partnerWinning && trickPts > 0) {
                // Feed points to winning partner if we have point card in suit
                val ptCard = suitCards.filter { it.point > 0 }.maxByOrNull { it.point }
                listOf(ptCard ?: suitCards.minByOrNull { TractorRules.cardPower(it, levelRank, trumpSuit) }!!)
            } else if (!partnerWinning && (trickLeadGroup == "trump" || !curBestIsTrump)) {
                val beat = suitCards.filter { TractorRules.cardPower(it, levelRank, trumpSuit) > curBestPower }
                    .minByOrNull { TractorRules.cardPower(it, levelRank, trumpSuit) }
                listOf(beat ?: suitCards.minByOrNull { TractorRules.cardPower(it, levelRank, trumpSuit) }!!)
            } else {
                listOf(suitCards.minByOrNull { TractorRules.cardPower(it, levelRank, trumpSuit) }!!)
            }
        } else {
            TractorRules.pickLegalFollow(
                hand = player.cards,
                leadType = trickLeadType,
                leadGroup = trickLeadGroup,
                leadCount = trickLeadCount,
                leadPairs = trickLeadPairs,
                levelRank = levelRank,
                trumpSuit = trumpSuit,
            )
        }

        // Always guard with strict validation fallback
        val err = TractorRules.validateFollowPlay(
            hand = player.cards,
            selected = chosen,
            leadType = trickLeadType,
            leadGroup = trickLeadGroup,
            leadCount = trickLeadCount,
            leadPairs = trickLeadPairs,
            levelRank = levelRank,
            trumpSuit = trumpSuit,
        )
        val safe = if (err == null) chosen else computeHintPlay(player)
        return TractorAiDecision("play", cardIds = safe.map { it.id })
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
        val revealAll = phase == "ended"
        val isViewerBanker = viewer?.seatIndex == bankerSeat

        val kittyArr = JSONArray()
        val showKitty = (phase == "burying" && isViewerBanker) || revealAll
        if (showKitty) {
            for (c in kittyCards) {
                kittyArr.put(c.toJson(TractorRules.isTrump(c, levelRank, trumpSuit)))
            }
        } else {
            repeat(kittyCards.size) { kittyArr.put(JSONObject().put("hidden", true)) }
        }

        val seatsArr = JSONArray()
        for (p in players) {
            val showCards = p.playerId == viewerPlayerId || revealAll
            val cardsArr = JSONArray()
            if (showCards) {
                for (c in p.cards) {
                    cardsArr.put(c.toJson(TractorRules.isTrump(c, levelRank, trumpSuit)))
                }
            } else {
                repeat(p.cards.size) { cardsArr.put(JSONObject().put("hidden", true)) }
            }
            val connected = if (p.isAI) true else (connectedMap[p.playerId] == true)
            seatsArr.put(
                JSONObject()
                    .put("seatIndex", p.seatIndex)
                    .put("playerId", p.playerId)
                    .put("nickname", p.nickname)
                    .put("avatar", p.avatar)
                    .put("isAI", p.isAI)
                    .put("isHost", p.playerId == hostId)
                    .put("connected", connected)
                    .put("chips", p.chips)
                    .put("team", p.team)
                    .put("isBanker", p.isBanker)
                    .put("cardCount", p.cards.size)
                    .put("cards", cardsArr)
                    .put("actionText", p.actionText)
                    .put("winner", p.winner)
                    .put("wonAmount", p.wonAmount)
                    .put("deltaChips", p.deltaChips)
                    .put("bubble", p.bubble)
            )
        }

        val trickArr = JSONArray()
        for (e in trickCards) {
            val cArr = JSONArray()
            for (c in e.cards) cArr.put(c.toJson(TractorRules.isTrump(c, levelRank, trumpSuit)))
            trickArr.put(
                JSONObject()
                    .put("seatIndex", e.seatIndex)
                    .put("playerId", e.playerId)
                    .put("cards", cArr)
                    .put("playType", e.playType)
            )
        }

        val lastTrickObj: Any = if (lastTrick != null) {
            val lt = lastTrick!!
            val entriesArr = JSONArray()
            for (e in lt.entries) {
                val cArr = JSONArray()
                for (c in e.cards) cArr.put(c.toJson(TractorRules.isTrump(c, levelRank, trumpSuit)))
                entriesArr.put(
                    JSONObject()
                        .put("seatIndex", e.seatIndex)
                        .put("playerId", e.playerId)
                        .put("cards", cArr)
                        .put("playType", e.playType)
                )
            }
            JSONObject()
                .put("entries", entriesArr)
                .put("winnerSeat", lt.winnerSeat)
                .put("points", lt.points)
        } else {
            JSONObject.NULL
        }

        val callOptsArr = JSONArray()
        for (opt in legal.callOptions) callOptsArr.put(opt.toJson())
        val hintBuryArr = JSONArray()
        for (id in legal.hintBuryIds) hintBuryArr.put(id)
        val hintCardArr = JSONArray()
        for (id in legal.hintCardIds) hintCardArr.put(id)

        val teamLevelsArr = JSONArray().put(teamLevels[0]).put(teamLevels[1])

        val lastEventObj = JSONObject()
            .put("type", lastEventType)
            .put("gameType", "tractor")
            .put("seatIndex", lastEventSeat)
        if (revealAll) {
            lastEventObj
                .put("winnerTeam", winnerTeam)
                .put("levelGain", levelGain)
                .put("defenderPoints", defenderPoints)
        }

        return JSONObject()
            .put("gameType", "tractor")
            .put("roomCode", roomCode)
            .put("hostId", hostId)
            .put("handNo", handNo)
            .put("phase", phase)
            .put("baseBet", baseBet)
            .put("levelRank", levelRank)
            .put("teamLevels", teamLevelsArr)
            .put("trumpSuit", trumpSuit)
            .put("bankerSeat", bankerSeat)
            .put("bankerTeam", bankerTeam)
            .put("callerSeat", callerSeat)
            .put("callStrength", callStrength)
            .put("defenderPoints", defenderPoints)
            .put("trickNo", trickNo)
            .put("turnSeat", turnSeat)
            .put("trickLeadSeat", trickLeadSeat)
            .put("trickLeadType", trickLeadType)
            .put("trickLeadGroup", trickLeadGroup)
            .put("trickCards", trickArr)
            .put("lastTrick", lastTrickObj)
            .put("kittyCards", kittyArr)
            .put("kittyPoints", kittyPoints)
            .put("kittyMultiplier", kittyMultiplier)
            .put("winnerTeam", winnerTeam)
            .put("levelGain", levelGain)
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
                    .put("canCallTrump", legal.canCallTrump)
                    .put("callOptions", callOptsArr)
                    .put("canPassCall", legal.canPassCall)
                    .put("canBury", legal.canBury)
                    .put("buryCount", legal.buryCount)
                    .put("hintBuryIds", hintBuryArr)
                    .put("canPlay", legal.canPlay)
                    .put("requiredCount", legal.requiredCount)
                    .put("hintCardIds", hintCardArr),
            )
    }
}
