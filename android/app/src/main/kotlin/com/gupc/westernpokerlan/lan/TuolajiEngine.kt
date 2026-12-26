package com.gupc.westernpokerlan.lan

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import kotlin.math.max
import kotlin.math.min

data class TuolajiCard(
    val id: String,
    val suit: String,
    val color: String,
    val label: String,
    val value: Int,
    val isWild: Boolean = false,
    val isNativeWild: Boolean = false,
) {
    val suitPower: Int
        get() = TuolajiRules.suitPower(suit)

    fun toJson(): JSONObject {
        val obj = JSONObject()
            .put("id", id)
            .put("suit", suit)
            .put("color", color)
            .put("label", label)
            .put("value", value)
        if (isWild) obj.put("isWild", true)
        if (isNativeWild) obj.put("isNativeWild", true)
        return obj
    }

    fun toWildJson(): JSONObject = JSONObject()
        .put("suit", suit)
        .put("color", color)
        .put("label", label)
        .put("value", value)
        .put("isWild", true)
}

data class TuolajiHandEval(
    val rank: Int,
    val name: String,
    val is235: Boolean,
    val tiebreakers: List<Int>,
    val orderedCards: List<TuolajiCard>,
    val wildCard: TuolajiCard? = null,
)

data class TuolajiRaiseOption(
    val stake: Int,
    val cost: Int,
    val label: String,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("stake", stake)
        .put("cost", cost)
        .put("label", label)
}

data class TuolajiCompareRecord(
    val challengerSeat: Int,
    val targetSeat: Int,
    val winnerSeat: Int,
    val loserSeat: Int,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("challengerSeat", challengerSeat)
        .put("targetSeat", targetSeat)
        .put("winnerSeat", winnerSeat)
        .put("loserSeat", loserSeat)
}

data class TuolajiDuelRecord(
    val bankerSeat: Int,
    val targetSeat: Int,
    val bankerWon: Boolean,
    val amount: Int,
    val triggered235: Boolean,
    val redealt: Boolean,
    val bankerHandName: String,
    val targetHandName: String,
    val bankerCards: List<TuolajiCard>,
    val targetCards: List<TuolajiCard>,
    val bankerWild: TuolajiCard?,
    val targetWild: TuolajiCard?,
    val isOpenAll: Boolean = false,
    val netDelta: Int = 0,
    val wonCount: Int = 0,
    val lostCount: Int = 0,
    val totalTargets: Int = 1,
) {
    fun toJson(): JSONObject {
        val bCards = JSONArray()
        for (c in bankerCards) bCards.put(c.toJson())
        val tCards = JSONArray()
        for (c in targetCards) tCards.put(c.toJson())
        return JSONObject()
            .put("bankerSeat", bankerSeat)
            .put("targetSeat", targetSeat)
            .put("bankerWon", bankerWon)
            .put("amount", amount)
            .put("triggered235", triggered235)
            .put("redealt", redealt)
            .put("bankerHandName", bankerHandName)
            .put("targetHandName", targetHandName)
            .put("bankerCards", bCards)
            .put("targetCards", tCards)
            .put("bankerWild", bankerWild?.toWildJson() ?: JSONObject.NULL)
            .put("targetWild", targetWild?.toWildJson() ?: JSONObject.NULL)
            .put("isOpenAll", isOpenAll)
            .put("netDelta", netDelta)
            .put("wonCount", wonCount)
            .put("lostCount", lostCount)
            .put("totalTargets", totalTargets)
    }
}

data class TuolajiLegalActions(
    val isMyTurn: Boolean = false,
    val phase: String = "idle",
    val canLook: Boolean = false,
    val canCall: Boolean = false,
    val callCost: Int = 0,
    val canRaise: Boolean = false,
    val raiseOptions: List<TuolajiRaiseOption> = emptyList(),
    val canCompare: Boolean = false,
    val compareCost: Int = 0,
    val compareTargets: List<Int> = emptyList(),
    val canFold: Boolean = false,
    val canBet: Boolean = false,
    val betOptions: List<Int> = emptyList(),
    val canOpen: Boolean = false,
    val canOpenAll: Boolean = false,
    val openTargets: List<Int> = emptyList(),
)

data class TuolajiAiDecision(
    val action: String,
    val stake: Int = 0,
    val targetSeat: Int = -1,
    val mult: Int = 0,
    val speech: String = "",
)

class TuolajiPlayer(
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
    var sittingOut: Boolean = false
    val isAiControlled: Boolean
        get() = isAI || autoManaged

    val cards: MutableList<TuolajiCard> = mutableListOf()
    var handEval: TuolajiHandEval? = null
    var actionText: String = ""
    var winner: Boolean = false
    var wonAmount: Int = 0
    var deltaChips: Int = 0
    var bubble: String = ""

    // Classic mode state
    var totalBet: Int = 0
    var hasLooked: Boolean = false
    var folded: Boolean = false
    var eliminated: Boolean = false
    var allIn: Boolean = false

    // Dream mode state
    var isBanker: Boolean = false
    var betMult: Int = 0
    var defeated: Boolean = false
    var winsCount: Int = 0
    var hasActed: Boolean = false

    val isActiveInHand: Boolean
        get() = !sittingOut && !folded && !eliminated

    val isAliveNonBanker: Boolean
        get() = !sittingOut && !isBanker && !defeated
}

object TuolajiRules {
    val BET_OPTIONS = listOf(1, 2, 3, 5)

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

    private val FULL_DECK_TEMPLATE: List<TuolajiCard> = buildList(52) {
        for ((suit, color) in SUITS) {
            for ((label, value) in RANKS) {
                add(TuolajiCard(id = "$suit$label", suit = suit, color = color, label = label, value = value))
            }
        }
    }

    val NATIVE_WILD_CARDS: List<TuolajiCard> = listOf(
        TuolajiCard(id = "BIG_JOKER", suit = "JOKER", color = "red", label = "大王", value = 17, isNativeWild = true),
        TuolajiCard(id = "SMALL_JOKER", suit = "JOKER", color = "black", label = "小王", value = 16, isNativeWild = true),
        TuolajiCard(id = "WHITE_CARD", suit = "WILD", color = "white", label = "白牌", value = 15, isNativeWild = true),
    )

    private val DREAM_DECK_TEMPLATE: List<TuolajiCard> = FULL_DECK_TEMPLATE + NATIVE_WILD_CARDS

    private val rng = SecureRandom()

    fun isNativeWild(card: TuolajiCard): Boolean =
        card.isNativeWild ||
            card.id == "BIG_JOKER" ||
            card.id == "SMALL_JOKER" ||
            card.id == "WHITE_CARD" ||
            card.suit == "JOKER" ||
            card.suit == "WILD"

    fun suitPower(suit: String): Int = when (suit) {
        "♠" -> 4
        "♥" -> 3
        "♣" -> 2
        "♦" -> 1
        else -> 0
    }

    fun createDeck(): MutableList<TuolajiCard> {
        val deck = ArrayList(FULL_DECK_TEMPLATE)
        for (i in deck.size - 1 downTo 1) {
            val j = rng.nextInt(i + 1)
            val tmp = deck[i]
            deck[i] = deck[j]
            deck[j] = tmp
        }
        return deck
    }

    fun createDreamDeck(): MutableList<TuolajiCard> {
        val deck = ArrayList(DREAM_DECK_TEMPLATE)
        for (i in deck.size - 1 downTo 1) {
            val j = rng.nextInt(i + 1)
            val tmp = deck[i]
            deck[i] = deck[j]
            deck[j] = tmp
        }
        return deck
    }

    fun sortDesc(cards: List<TuolajiCard>): List<TuolajiCard> =
        cards.sortedWith(compareByDescending<TuolajiCard> { it.value }.thenByDescending { it.suitPower })

    /**
     * 标准 3 张牌拖拉机牌型评估：
     * rank 5 豹子 > 4 同花顺 > 3 顺子 > 2 同花 > 1 对子 > 0 单张（顺子 > 同花）
     * {2, 3, 5} 不论花色（含同花 235）均为 is235 = true，专杀豹子。
     */
    fun evaluateClassicHand(cards: List<TuolajiCard>): TuolajiHandEval {
        if (cards.size != 3) {
            throw EngineException("INVALID_HAND_SIZE", "标准拖拉机手牌必须为 3 张（当前 ${cards.size} 张）")
        }
        val sorted = sortDesc(cards)
        val r0 = sorted[0].value
        val r1 = sorted[1].value
        val r2 = sorted[2].value
        val isFlush = sorted[0].suit == sorted[1].suit && sorted[1].suit == sorted[2].suit
        val isA23 = (r0 == 14 && r1 == 3 && r2 == 2)
        val isRegularStraight = (r0 - 1 == r1 && r1 - 1 == r2)
        val isStraight = isA23 || isRegularStraight
        val maxSuit = sorted.maxOf { it.suitPower }
        val is235 = (r0 == 5 && r1 == 3 && r2 == 2)

        // 5: 豹子
        if (r0 == r1 && r1 == r2) {
            return TuolajiHandEval(
                rank = 5,
                name = "豹子",
                is235 = false,
                tiebreakers = listOf(r0, maxSuit),
                orderedCards = sorted,
            )
        }

        // 4: 同花顺 (A23 is smallest straight [3, 2, 1])
        if (isFlush && isStraight) {
            val straightRanks = if (isA23) listOf(3, 2, 1) else listOf(r0, r1, r2)
            return TuolajiHandEval(
                rank = 4,
                name = "同花顺",
                is235 = false,
                tiebreakers = straightRanks + maxSuit,
                orderedCards = sorted,
            )
        }

        // 3: 顺子（高于同花！）
        if (isStraight) {
            val straightRanks = if (isA23) listOf(3, 2, 1) else listOf(r0, r1, r2)
            val topSuit = if (isA23) sorted[1].suitPower else sorted[0].suitPower
            return TuolajiHandEval(
                rank = 3,
                name = "顺子",
                is235 = false,
                tiebreakers = straightRanks + topSuit,
                orderedCards = sorted,
            )
        }

        // 2: 同花（含同花 235，保留 is235 = true）
        if (isFlush) {
            return TuolajiHandEval(
                rank = 2,
                name = if (is235) "同花(235)" else "同花",
                is235 = is235,
                tiebreakers = listOf(r0, r1, r2, maxSuit),
                orderedCards = sorted,
            )
        }

        // 1: 对子
        if (r0 == r1 || r1 == r2) {
            val pairRank = if (r0 == r1) r0 else r1
            val kicker = if (r0 == r1) sorted[2] else sorted[0]
            val pairCards = sorted.filter { it.value == pairRank }
            val pairMaxSuit = pairCards.maxOf { it.suitPower }
            return TuolajiHandEval(
                rank = 1,
                name = "对子",
                is235 = false,
                tiebreakers = listOf(pairRank, kicker.value, pairMaxSuit, kicker.suitPower),
                orderedCards = pairCards + kicker,
            )
        }

        // 0: 单张（保留 is235 = true）
        return TuolajiHandEval(
            rank = 0,
            name = if (is235) "单张(235)" else "单张",
            is235 = is235,
            tiebreakers = listOf(r0, r1, r2, sorted[0].suitPower),
            orderedCards = sorted,
        )
    }

    /**
     * 梦幻 2 张真实牌 + 1 张虚拟赖子评估：
     * 仅当两张真实牌点数严格为 {2, 5}（同色或异色）时 is235 = true；
     * 2+3 与 3+5 必须为 is235 = false（按顺子/同花顺评估）。
     * 穷举剩余 50 张牌（不启用 235 覆盖规则）选取最强赖子，并在 tiebreakers 末尾追加两张真实牌花色权重保证严格序。
     */
    fun evaluateDreamHand(twoCards: List<TuolajiCard>): TuolajiHandEval {
        if (twoCards.size != 2) {
            throw EngineException("INVALID_HAND_SIZE", "梦幻拖拉机手牌必须为 2 张真实牌（当前 ${twoCards.size} 张）")
        }
        val sortedReal = sortDesc(twoCards)
        val realSuitPowers = sortedReal.map { it.suitPower }
        val realWilds = sortedReal.filter { isNativeWild(it) }
        val normals = sortedReal.filterNot { isNativeWild(it) }

        // 情况 2：2 张原生赖子（大小王/白牌）+ 1 虚构赖子 -> 最大豹子 AAA
        if (realWilds.size == 2) {
            val subA1 = TuolajiCard(id = "♠A", suit = "♠", color = "black", label = "A", value = 14, isWild = true)
            val subA2 = TuolajiCard(id = "♥A", suit = "♥", color = "red", label = "A", value = 14, isWild = true)
            val subA3 = TuolajiCard(id = "♣A", suit = "♣", color = "black", label = "A", value = 14, isWild = true)
            val chosen = evaluateClassicHand(listOf(subA1, subA2, subA3))
            return TuolajiHandEval(
                rank = chosen.rank,
                name = "豹子",
                is235 = false,
                tiebreakers = chosen.tiebreakers + realSuitPowers,
                orderedCards = chosen.orderedCards,
                wildCard = subA1,
            )
        }

        // 情况 1：1 张原生赖子 + 1 张普通牌 + 1 虚构赖子 -> 直接凑成该普通牌点数的豹子
        if (realWilds.size == 1) {
            val normal = normals[0]
            val unusedSuits = SUITS.filter { it.first != normal.suit }
            val sub1 = TuolajiCard(
                id = "${unusedSuits[0].first}${normal.label}",
                suit = unusedSuits[0].first,
                color = unusedSuits[0].second,
                label = normal.label,
                value = normal.value,
                isWild = true,
            )
            val sub2 = TuolajiCard(
                id = "${unusedSuits[1].first}${normal.label}",
                suit = unusedSuits[1].first,
                color = unusedSuits[1].second,
                label = normal.label,
                value = normal.value,
                isWild = true,
            )
            val chosen = evaluateClassicHand(listOf(normal, sub1, sub2))
            return TuolajiHandEval(
                rank = chosen.rank,
                name = "豹子",
                is235 = false,
                tiebreakers = chosen.tiebreakers + realSuitPowers,
                orderedCards = chosen.orderedCards,
                wildCard = sub1,
            )
        }

        // 情况 0：0 张原生赖子（原逻辑不变，严格仅 {2, 5} 标记 is235 = true）
        val realIds = sortedReal.map { it.id }.toSet()
        val realValues = sortedReal.map { it.value }.toSet()
        val is235 = realValues.size == 2 && realValues.contains(2) && realValues.contains(5)

        var bestEval: TuolajiHandEval? = null
        var bestWild: TuolajiCard? = null
        for (cand in FULL_DECK_TEMPLATE) {
            if (cand.id in realIds) continue
            val ev = evaluateClassicHand(listOf(sortedReal[0], sortedReal[1], cand))
            if (bestEval == null || compareTuolajiHands(ev, bestEval, allow235 = false) > 0) {
                bestEval = ev
                bestWild = cand.copy(isWild = true)
            }
        }

        val chosen = bestEval!!
        val wild = bestWild!!
        val ordered = chosen.orderedCards.map { c ->
            if (c.id == wild.id) c.copy(isWild = true) else c
        }
        val finalName = if (is235 && !chosen.name.contains("235")) "${chosen.name}(235)" else chosen.name
        return TuolajiHandEval(
            rank = chosen.rank,
            name = finalName,
            is235 = is235,
            tiebreakers = chosen.tiebreakers + realSuitPowers,
            orderedCards = ordered,
            wildCard = wild,
        )
    }

    fun compareTuolajiHands(a: TuolajiHandEval, b: TuolajiHandEval, allow235: Boolean = true): Int {
        if (allow235) {
            if (a.is235 && b.rank == 5) return 1
            if (b.is235 && a.rank == 5) return -1
        }
        val rankCmp = a.rank.compareTo(b.rank)
        if (rankCmp != 0) return rankCmp
        val len = min(a.tiebreakers.size, b.tiebreakers.size)
        for (i in 0 until len) {
            val c = a.tiebreakers[i].compareTo(b.tiebreakers[i])
            if (c != 0) return c
        }
        return 0
    }
}

class TuolajiEngine(
    val baseBet: Int = 10,
    val startingChips: Int = 1000,
    playerInputs: List<EnginePlayerInput>,
    tuolajiMode: String = "dream",
) {
    val tuolajiMode: String = if (tuolajiMode.trim().lowercase() == "classic") "classic" else "dream"
    val players: List<TuolajiPlayer>
    val maxStake: Int = baseBet * 10
    val maxRounds: Int = 15

    var handNo: Int = 0
        private set
    var phase: String = "idle"
        private set
    var pot: Int = 0
        private set
    var currentStake: Int = baseBet
        private set
    var roundNo: Int = 1
        private set
    var dealerSeat: Int = -1
        private set
    var turnSeat: Int = -1
        private set
    var lastCompare: TuolajiCompareRecord? = null
        private set

    // Dream mode state
    var bankerSeat: Int = -1
        private set
    var nextBankerSeat: Int = 0
        private set
    var duelCount: Int = 0
        private set
    var endReason: String = ""
        private set
    var lastDuel: TuolajiDuelRecord? = null
        private set

    var message: String = if (this.tuolajiMode == "dream") "等待开始梦幻拖拉机" else "等待开始标准拖拉机"
        private set
    var lastEventType: String = "idle"
        private set
    var lastEventSeat: Int = -1
        private set

    private val deck: MutableList<TuolajiCard> = mutableListOf()
    private val dreamStartChips: MutableMap<String, Int> = HashMap()
    private var roundStarterSeat: Int = -1
    private var actsInRound: Int = 0
    private var roundActiveCountSnapshot: Int = 0
    private val rng = SecureRandom()

    val deckRemaining: Int
        get() = if (tuolajiMode == "dream") deck.size else 0

    init {
        if (playerInputs.size < 2 || playerInputs.size > 8) {
            throw EngineException("INVALID_PLAYER_COUNT", "拖拉机支持 2~8 名玩家（当前 ${playerInputs.size} 人）")
        }
        players = playerInputs.sortedBy { it.seatIndex }.map { p ->
            TuolajiPlayer(
                playerId = p.playerId,
                seatIndex = p.seatIndex,
                nickname = p.nickname,
                avatar = p.avatar,
                isAI = p.isAI,
                aiProfile = p.aiProfile,
                chips = max(0, p.chips),
            )
        }
    }

    fun isSimultaneousPhase(): Boolean = tuolajiMode == "dream" && phase == "betting"

    fun getPlayerById(playerId: String): TuolajiPlayer? = players.firstOrNull { it.playerId == playerId }

    fun getPlayerBySeat(seatIndex: Int): TuolajiPlayer? = players.firstOrNull { it.seatIndex == seatIndex }

    private fun activePlayers(): List<TuolajiPlayer> = players.filter { it.isActiveInHand }

    private fun actingEligiblePlayers(): List<TuolajiPlayer> = players.filter { it.isActiveInHand && !it.allIn }

    private fun aliveNonBankers(): List<TuolajiPlayer> = players.filter { it.isAliveNonBanker }

    private fun nextActiveSeat(fromSeat: Int, includeAllIn: Boolean = false): Int {
        val list = players
        val idx = list.indexOfFirst { it.seatIndex == fromSeat }
        val start = if (idx >= 0) idx else 0
        for (offset in 1..list.size) {
            val cand = list[(start + offset) % list.size]
            if (cand.isActiveInHand && (includeAllIn || !cand.allIn)) {
                return cand.seatIndex
            }
        }
        return -1
    }

    private fun nextDreamBankerSeat(fromSeat: Int): Int {
        val list = players
        val idx = list.indexOfFirst { it.seatIndex == fromSeat }
        val start = if (idx >= 0) idx else 0
        for (offset in 1..list.size) {
            val cand = list[(start + offset) % list.size]
            if (!cand.leftTable && cand.chips > 0) {
                return cand.seatIndex
            }
        }
        for (offset in 1..list.size) {
            val cand = list[(start + offset) % list.size]
            if (!cand.leftTable) {
                return cand.seatIndex
            }
        }
        return list.first().seatIndex
    }

    fun getPendingAiPlayers(): List<TuolajiPlayer> {
        if (!isSimultaneousPhase()) return emptyList()
        return aliveNonBankers().filter { !it.hasActed && it.isAiControlled }
    }

    fun getPendingHumanPlayers(): List<TuolajiPlayer> {
        if (!isSimultaneousPhase()) return emptyList()
        return aliveNonBankers().filter { !it.hasActed && !it.isAiControlled }
    }

    fun autoActPendingHumans(reason: String): Boolean {
        if (!isSimultaneousPhase()) return false
        val pending = getPendingHumanPlayers()
        if (pending.isEmpty()) return false
        val label = if (reason == "disconnect") "断线默认1x" else "超时默认1x"
        for (p in pending) {
            if (phase == "betting" && !p.hasActed && p.isAliveNonBanker) {
                applyAction(p.playerId, "bet", mult = 1, actionTextOverride = label)
            }
        }
        return true
    }

    fun rebuyPlayer(playerId: String, amount: Int = startingChips): TuolajiPlayer {
        val p = getPlayerById(playerId) ?: throw EngineException("PLAYER_NOT_FOUND", "玩家不在牌桌中")
        if (phase != "idle" && phase != "ended") {
            throw EngineException("HAND_IN_PROGRESS", "请等待本局结束后再补充筹码")
        }
        val threshold = max(baseBet * 5, 1)
        if (p.chips >= threshold) {
            throw EngineException("ENOUGH_CHIPS", "当前筹码充足，无需补充")
        }
        val added = max(amount, startingChips)
        p.chips += added
        p.sittingOut = false
        return p
    }

    fun startHand() {
        if (phase != "idle" && phase != "ended") {
            throw EngineException("HAND_IN_PROGRESS", "当前牌局尚未结束")
        }
        for (p in players) {
            if (p.leftTable) {
                p.sittingOut = true
            } else {
                if (p.isAI && p.chips < baseBet * 5) {
                    p.chips = startingChips
                }
                p.sittingOut = p.chips <= 0
            }
        }
        val eligible = players.filter { !it.sittingOut }
        if (eligible.size < 2) {
            throw EngineException("NOT_ENOUGH_PLAYERS", "至少需要 2 名持有筹码的玩家")
        }

        if (tuolajiMode == "dream") {
            startDreamHand(eligible)
        } else {
            startClassicHand(eligible)
        }
    }

    private fun startClassicHand(eligible: List<TuolajiPlayer>) {
        handNo += 1
        deck.clear()
        val shuffled = TuolajiRules.createDeck()
        var cursor = 0
        pot = 0
        currentStake = baseBet
        roundNo = 1
        lastCompare = null
        lastDuel = null
        duelCount = 0
        endReason = ""
        bankerSeat = -1

        for (p in players) {
            p.cards.clear()
            p.handEval = null
            p.totalBet = 0
            p.hasLooked = false
            p.folded = false
            p.eliminated = false
            p.allIn = false
            p.isBanker = false
            p.betMult = 0
            p.defeated = false
            p.winsCount = 0
            p.hasActed = false
            p.winner = false
            p.wonAmount = 0
            p.deltaChips = 0
            p.bubble = ""
            p.actionText = when {
                p.leftTable -> "已离桌"
                p.sittingOut -> "观战/筹码耗尽"
                else -> ""
            }
            if (!p.sittingOut) {
                repeat(3) { p.cards.add(shuffled[cursor++]) }
                p.handEval = TuolajiRules.evaluateClassicHand(p.cards)
                val ante = min(p.chips, baseBet)
                p.chips -= ante
                p.totalBet += ante
                pot += ante
                if (p.chips == 0) {
                    p.allIn = true
                    p.actionText = "全下底注"
                } else {
                    p.actionText = "底注 $ante"
                }
            }
        }

        val dealerPos = (handNo - 1) % eligible.size
        dealerSeat = eligible[dealerPos].seatIndex
        val firstTurn = nextActiveSeat(dealerSeat, includeAllIn = false)
        if (actingEligiblePlayers().size <= 1) {
            finishClassicShowdown("底注全下自动开牌")
            return
        }

        phase = "betting"
        turnSeat = firstTurn
        roundStarterSeat = firstTurn
        actsInRound = 0
        roundActiveCountSnapshot = actingEligiblePlayers().size
        lastEventType = "hand_started"
        lastEventSeat = turnSeat
        val firstName = getPlayerBySeat(turnSeat)?.nickname ?: "玩家"
        message = "第 $handNo 局 · 标准拖拉机开始（底注 $baseBet · 顺子>同花 · 轮到 $firstName）"
    }

    private fun startDreamHand(eligible: List<TuolajiPlayer>) {
        handNo += 1
        deck.clear()
        deck.addAll(TuolajiRules.createDreamDeck())
        pot = 0
        currentStake = baseBet
        roundNo = 1
        lastCompare = null
        lastDuel = null
        duelCount = 0
        endReason = ""
        dreamStartChips.clear()

        val chosenBanker = if (handNo == 1) {
            eligible.firstOrNull { it.seatIndex == 0 } ?: eligible.first()
        } else {
            eligible.firstOrNull { it.seatIndex == nextBankerSeat }
                ?: getPlayerBySeat(nextDreamBankerSeat(nextBankerSeat))?.takeIf { !it.sittingOut }
                ?: eligible.first()
        }
        bankerSeat = chosenBanker.seatIndex
        dealerSeat = bankerSeat

        for (p in players) {
            p.cards.clear()
            p.handEval = null
            p.totalBet = 0
            p.hasLooked = false
            p.folded = false
            p.eliminated = false
            p.allIn = false
            p.isBanker = (p.seatIndex == bankerSeat)
            p.betMult = 0
            p.defeated = false
            p.winsCount = 0
            p.hasActed = false
            p.winner = false
            p.wonAmount = 0
            p.deltaChips = 0
            p.bubble = ""
            p.actionText = when {
                p.leftTable -> "已离桌"
                p.sittingOut -> "观战/筹码耗尽"
                p.isBanker -> "本局庄家"
                else -> "待下注"
            }
            if (!p.sittingOut) {
                dreamStartChips[p.playerId] = p.chips
                p.cards.add(deck.removeAt(deck.lastIndex))
                p.cards.add(deck.removeAt(deck.lastIndex))
                p.handEval = TuolajiRules.evaluateDreamHand(p.cards)
            }
        }

        phase = "betting"
        turnSeat = -1
        lastEventType = "hand_started"
        lastEventSeat = bankerSeat
        message = "第 $handNo 局 · 梦幻拖拉机开始（庄家：${chosenBanker.nickname} · 请闲家下注）"
    }

    private fun stakeMultiplier(p: TuolajiPlayer): Int = if (p.hasLooked) 2 else 1

    private fun buildRaiseOptions(p: TuolajiPlayer): List<TuolajiRaiseOption> {
        val mult = stakeMultiplier(p)
        val candidates = listOf(
            baseBet,
            baseBet * 2,
            baseBet * 3,
            baseBet * 4,
            baseBet * 5,
            baseBet * 8,
            baseBet * 10,
        ).distinct().filter { it > currentStake && it <= maxStake }.sorted()

        val out = mutableListOf<TuolajiRaiseOption>()
        for (stake in candidates) {
            val cost = stake * mult
            if (p.chips >= cost) {
                out.add(TuolajiRaiseOption(stake = stake, cost = cost, label = "$stake"))
            }
        }
        return out
    }

    fun getLegalActions(playerId: String): TuolajiLegalActions {
        val p = getPlayerById(playerId) ?: return TuolajiLegalActions(phase = phase)
        if (tuolajiMode == "dream") {
            if (phase == "betting" && p.isAliveNonBanker && !p.hasActed) {
                return TuolajiLegalActions(
                    isMyTurn = true,
                    phase = phase,
                    canBet = true,
                    betOptions = TuolajiRules.BET_OPTIONS,
                )
            }
            if (phase == "opening" && p.isBanker && !p.sittingOut) {
                val targets = aliveNonBankers().map { it.seatIndex }
                return TuolajiLegalActions(
                    isMyTurn = targets.isNotEmpty(),
                    phase = phase,
                    canOpen = targets.isNotEmpty(),
                    canOpenAll = targets.size >= 2,
                    openTargets = targets,
                )
            }
            return TuolajiLegalActions(isMyTurn = false, phase = phase)
        }

        // Classic mode
        if (phase != "betting" || !p.isActiveInHand) {
            return TuolajiLegalActions(isMyTurn = false, phase = phase)
        }
        val canLook = !p.hasLooked && p.cards.size == 3
        val isMyTurn = p.seatIndex == turnSeat && !p.allIn
        if (!isMyTurn) {
            return TuolajiLegalActions(isMyTurn = false, phase = phase, canLook = canLook)
        }
        val mult = stakeMultiplier(p)
        val rawCallCost = currentStake * mult
        val callCost = min(p.chips, rawCallCost)
        val raiseOpts = buildRaiseOptions(p)
        val active = activePlayers()
        val compareTargets = active.filter { it.seatIndex != p.seatIndex }.map { it.seatIndex }
        val canCompare = (roundNo >= 2 || active.size == 2) && compareTargets.isNotEmpty() && p.chips > 0
        return TuolajiLegalActions(
            isMyTurn = true,
            phase = phase,
            canLook = canLook,
            canCall = p.chips > 0,
            callCost = callCost,
            canRaise = raiseOpts.isNotEmpty(),
            raiseOptions = raiseOpts,
            canCompare = canCompare,
            compareCost = callCost,
            compareTargets = compareTargets,
            canFold = true,
        )
    }

    fun applyAction(
        playerId: String,
        action: String,
        stake: Int = 0,
        targetSeat: Int = -1,
        mult: Int = 0,
        speech: String = "",
        actionTextOverride: String? = null,
    ) {
        if (tuolajiMode == "dream") {
            applyDreamAction(playerId, action, targetSeat, mult, speech, actionTextOverride)
        } else {
            applyClassicAction(playerId, action, stake, targetSeat, speech, actionTextOverride)
        }
    }

    private fun applyDreamAction(
        playerId: String,
        action: String,
        targetSeat: Int,
        mult: Int,
        speech: String,
        actionTextOverride: String?,
    ) {
        val actor = getPlayerById(playerId) ?: throw EngineException("PLAYER_NOT_FOUND", "玩家不在牌桌中")
        if (actor.sittingOut) {
            throw EngineException("PLAYER_INACTIVE", "你当前处于观战状态")
        }

        when (phase) {
            "betting" -> {
                if (action != "bet") {
                    throw EngineException("INVALID_ACTION", "下注阶段仅支持 bet 操作")
                }
                if (actor.isBanker) {
                    throw EngineException("BANKER_CANNOT_BET", "庄家无需下注")
                }
                if (actor.defeated) {
                    throw EngineException("PLAYER_DEFEATED", "你已退出本局")
                }
                if (actor.hasActed) {
                    throw EngineException("ALREADY_ACTED", "你已完成下注")
                }
                if (mult !in TuolajiRules.BET_OPTIONS) {
                    throw EngineException("INVALID_BET_MULT", "下注倍数必须为 1/2/3/5")
                }
                actor.betMult = mult
                actor.hasActed = true
                actor.bubble = speech
                actor.actionText = actionTextOverride ?: "下注 ${mult}x"
                lastEventType = "bet"
                lastEventSeat = actor.seatIndex
                message = "${actor.nickname} ${actor.actionText}"
                checkDreamBettingComplete()
            }

            "opening" -> {
                if (!actor.isBanker) {
                    throw EngineException("NOT_BANKER", "只有庄家可以发起开牌")
                }
                if (action == "open_all") {
                    actor.bubble = speech
                    resolveDreamOpenAll(actor, actionTextOverride)
                    return
                }
                if (action != "open") {
                    throw EngineException("INVALID_ACTION", "开牌阶段仅支持 open 或 open_all 操作")
                }
                val target = getPlayerBySeat(targetSeat)
                    ?: throw EngineException("INVALID_TARGET", "开牌目标不存在")
                if (!target.isAliveNonBanker) {
                    throw EngineException("INVALID_TARGET", "目标已阵亡或不可开牌")
                }
                actor.bubble = speech
                resolveDreamDuel(actor, target, actionTextOverride)
            }

            else -> throw EngineException("INVALID_PHASE", "当前阶段无法操作")
        }
    }

    private fun checkDreamBettingComplete() {
        val alive = aliveNonBankers()
        if (alive.isEmpty()) {
            finishDreamHand("all_cleared")
            return
        }
        if (alive.all { it.hasActed }) {
            phase = "opening"
            turnSeat = bankerSeat
            val bankerName = getPlayerBySeat(bankerSeat)?.nickname ?: "庄家"
            message = "所有闲家已下注 · 轮到庄家 $bankerName 选择开牌目标！"
        }
    }

    private fun resolveDreamDuel(
        banker: TuolajiPlayer,
        target: TuolajiPlayer,
        actionTextOverride: String?,
    ) {
        val bankerEval = banker.handEval ?: TuolajiRules.evaluateDreamHand(banker.cards)
        val targetEval = target.handEval ?: TuolajiRules.evaluateDreamHand(target.cards)
        val cmp = TuolajiRules.compareTuolajiHands(bankerEval, targetEval, allow235 = true)
        val triggered235 = (bankerEval.is235 && targetEval.rank == 5) || (targetEval.is235 && bankerEval.rank == 5)
        val bankerWon = cmp >= 0

        val bCardsSnap = banker.cards.toList()
        val tCardsSnap = target.cards.toList()
        val bWildSnap = bankerEval.wildCard
        val tWildSnap = targetEval.wildCard
        val bHandName = bankerEval.name
        val tHandName = targetEval.name

        val stake = baseBet * max(1, target.betMult)
        duelCount += 1

        var amount = 0
        var redealt = false
        var finishReason: String? = null

        if (bankerWon) {
            amount = min(target.chips, stake)
            target.chips -= amount
            banker.chips += amount
            target.defeated = true
            banker.winsCount += 1
            banker.actionText = actionTextOverride ?: "开牌胜 +$amount"
            target.actionText = "不敌庄家 -$amount"
            if (aliveNonBankers().isEmpty()) {
                finishReason = "all_cleared"
            }
        } else {
            amount = min(banker.chips, stake)
            banker.chips -= amount
            target.chips += amount
            // target.defeated remains false!
            banker.actionText = actionTextOverride ?: "开牌负 -$amount"
            target.actionText = "反杀庄家 +$amount"
            when {
                banker.chips <= 0 -> finishReason = "banker_busted"
                deck.size < 4 -> finishReason = "deck_exhausted"
                else -> {
                    banker.cards.clear()
                    banker.cards.add(deck.removeAt(deck.lastIndex))
                    banker.cards.add(deck.removeAt(deck.lastIndex))
                    banker.handEval = TuolajiRules.evaluateDreamHand(banker.cards)

                    target.cards.clear()
                    target.cards.add(deck.removeAt(deck.lastIndex))
                    target.cards.add(deck.removeAt(deck.lastIndex))
                    target.handEval = TuolajiRules.evaluateDreamHand(target.cards)
                    redealt = true
                }
            }
        }

        // Keep deltaChips up-to-date after every duel
        for (p in players) {
            val start = dreamStartChips[p.playerId] ?: continue
            p.deltaChips = p.chips - start
            p.winner = p.deltaChips > 0
            p.wonAmount = max(0, p.deltaChips)
        }

        lastDuel = TuolajiDuelRecord(
            bankerSeat = banker.seatIndex,
            targetSeat = target.seatIndex,
            bankerWon = bankerWon,
            amount = amount,
            triggered235 = triggered235,
            redealt = redealt,
            bankerHandName = bHandName,
            targetHandName = tHandName,
            bankerCards = bCardsSnap,
            targetCards = tCardsSnap,
            bankerWild = bWildSnap,
            targetWild = tWildSnap,
        )
        lastEventType = "open"
        lastEventSeat = banker.seatIndex

        if (finishReason != null) {
            finishDreamHand(finishReason)
        } else {
            val tag235 = if (triggered235) " · 235 专杀豹子！" else ""
            val redealHint = if (redealt) " · 双方重发2张继续！" else ""
            val winnerDesc = if (bankerWon) "${banker.nickname} 胜出并淘汰 ${target.nickname}" else "${target.nickname} 胜出"
            message = "对决#$duelCount：$bHandName vs $tHandName → $winnerDesc ($amount)$tag235$redealHint"
        }
    }

    private fun resolveDreamOpenAll(
        banker: TuolajiPlayer,
        actionTextOverride: String?,
    ) {
        val alive = aliveNonBankers()
        if (alive.isEmpty()) {
            throw EngineException("INVALID_TARGET", "没有可开牌的存活闲家")
        }

        val orderedSeats = players.map { it.seatIndex }
        val bankerPos = orderedSeats.indexOf(banker.seatIndex)
        val targets = alive.sortedBy {
            (orderedSeats.indexOf(it.seatIndex) - bankerPos + orderedSeats.size) % orderedSeats.size
        }

        val bankerEval = banker.handEval ?: TuolajiRules.evaluateDreamHand(banker.cards)
        val bCardsSnap = banker.cards.toList()
        val bWildSnap = bankerEval.wildCard
        val bHandName = bankerEval.name

        val defeatedList = mutableListOf<TuolajiPlayer>()
        val survivorList = mutableListOf<TuolajiPlayer>()
        var any235 = false

        for (t in targets) {
            val tEval = t.handEval ?: TuolajiRules.evaluateDreamHand(t.cards)
            if ((bankerEval.is235 && tEval.rank == 5) || (tEval.is235 && bankerEval.rank == 5)) {
                any235 = true
            }
            val cmp = TuolajiRules.compareTuolajiHands(bankerEval, tEval, allow235 = true)
            if (cmp >= 0) defeatedList.add(t) else survivorList.add(t)
        }

        duelCount += 1
        var netDelta = 0

        // 先收后付、顺时针封顶赔付，严守零和筹码守恒
        for (t in defeatedList) {
            val stake = baseBet * max(1, t.betMult)
            val amt = min(t.chips, stake)
            t.chips -= amt
            banker.chips += amt
            netDelta += amt
            t.defeated = true
            banker.winsCount += 1
            t.actionText = "被通杀 -$amt"
        }

        for (t in survivorList) {
            val stake = baseBet * max(1, t.betMult)
            val amt = min(banker.chips, stake)
            banker.chips -= amt
            t.chips += amt
            netDelta -= amt
            t.actionText = "反杀庄家 +$amt"
        }

        val wonCount = defeatedList.size
        val lostCount = survivorList.size
        banker.actionText = actionTextOverride ?: if (netDelta >= 0) "通开 +$netDelta" else "通开 -${-netDelta}"

        var redealt = false
        var finishReason: String? = null
        val needed = 2 * (1 + survivorList.size)
        when {
            lostCount == 0 -> finishReason = "all_cleared"
            banker.chips <= 0 -> finishReason = "banker_busted"
            deck.size < needed -> finishReason = "deck_exhausted"
            else -> {
                banker.cards.clear()
                banker.cards.add(deck.removeAt(deck.lastIndex))
                banker.cards.add(deck.removeAt(deck.lastIndex))
                banker.handEval = TuolajiRules.evaluateDreamHand(banker.cards)
                for (t in survivorList) {
                    t.cards.clear()
                    t.cards.add(deck.removeAt(deck.lastIndex))
                    t.cards.add(deck.removeAt(deck.lastIndex))
                    t.handEval = TuolajiRules.evaluateDreamHand(t.cards)
                }
                redealt = true
            }
        }

        for (p in players) {
            val start = dreamStartChips[p.playerId] ?: continue
            p.deltaChips = p.chips - start
            p.winner = p.deltaChips > 0
            p.wonAmount = max(0, p.deltaChips)
        }

        lastDuel = TuolajiDuelRecord(
            bankerSeat = banker.seatIndex,
            targetSeat = -1,
            bankerWon = (lostCount == 0),
            amount = kotlin.math.abs(netDelta),
            triggered235 = any235,
            redealt = redealt,
            bankerHandName = bHandName,
            targetHandName = "胜${wonCount}负${lostCount}",
            bankerCards = bCardsSnap,
            targetCards = emptyList(),
            bankerWild = bWildSnap,
            targetWild = null,
            isOpenAll = true,
            netDelta = netDelta,
            wonCount = wonCount,
            lostCount = lostCount,
            totalTargets = targets.size,
        )
        lastEventType = "open"
        lastEventSeat = banker.seatIndex

        if (finishReason != null) {
            finishDreamHand(finishReason)
        } else {
            val signStr = if (netDelta >= 0) "+$netDelta" else "-${-netDelta}"
            val tag235 = if (any235) " · 25反杀！" else ""
            message = "通开全场 ${targets.size} 家：胜${wonCount}负${lostCount}（$signStr）$tag235 · 存活方重发2张继续"
        }
    }

    private fun finishDreamHand(reason: String) {
        endReason = reason
        phase = "ended"
        turnSeat = -1
        nextBankerSeat = nextDreamBankerSeat(bankerSeat)
        lastEventType = "hand_ended"

        for (p in players) {
            if (p.sittingOut) continue
            val start = dreamStartChips[p.playerId] ?: p.chips
            p.deltaChips = p.chips - start
            p.winner = p.deltaChips > 0
            p.wonAmount = max(0, p.deltaChips)
        }
        val bankerName = getPlayerBySeat(bankerSeat)?.nickname ?: "庄家"
        val nextName = getPlayerBySeat(nextBankerSeat)?.nickname ?: "下家"
        val reasonText = when (reason) {
            "all_cleared" -> "庄家 $bankerName 清台通吃"
            "banker_busted" -> "庄家 $bankerName 筹码归零破产"
            "deck_exhausted" -> "牌堆余牌不足，提前结算"
            else -> "本局结束"
        }
        message = "$reasonText · 下局庄家：$nextName"
    }

    private fun applyClassicAction(
        playerId: String,
        action: String,
        stake: Int,
        targetSeat: Int,
        speech: String,
        actionTextOverride: String?,
    ) {
        if (phase != "betting") {
            throw EngineException("INVALID_PHASE", "当前阶段无法操作")
        }
        val actor = getPlayerById(playerId) ?: throw EngineException("PLAYER_NOT_FOUND", "玩家不在牌桌中")
        if (!actor.isActiveInHand) {
            throw EngineException("PLAYER_INACTIVE", "你已弃牌或被淘汰")
        }

        if (action == "look") {
            if (actor.hasLooked) {
                throw EngineException("ALREADY_LOOKED", "你已经看过牌了")
            }
            actor.hasLooked = true
            actor.actionText = actionTextOverride ?: "已看牌"
            if (speech.isNotEmpty()) actor.bubble = speech
            lastEventType = "look"
            lastEventSeat = actor.seatIndex
            // Does NOT consume turn!
            message = "${actor.nickname} 看牌了"
            return
        }

        if (actor.seatIndex != turnSeat) {
            throw EngineException("NOT_YOUR_TURN", "还没轮到你行动")
        }
        if (actor.allIn) {
            throw EngineException("PLAYER_ALL_IN", "你已全下")
        }
        actor.bubble = speech

        when (action) {
            "fold" -> {
                actor.folded = true
                actor.actionText = actionTextOverride ?: "弃牌"
                lastEventType = "fold"
                lastEventSeat = actor.seatIndex
                message = "${actor.nickname} ${actor.actionText}"
                afterClassicActionAdvance(actor.seatIndex, actorEliminatedOrFolded = true)
            }

            "call" -> {
                val mult = stakeMultiplier(actor)
                val paid = payChips(actor, currentStake * mult)
                actor.actionText = actionTextOverride ?: if (actor.allIn) "全下 $paid" else "跟注 $paid"
                lastEventType = "call"
                lastEventSeat = actor.seatIndex
                message = "${actor.nickname} ${actor.actionText}"
                afterClassicActionAdvance(actor.seatIndex, actorEliminatedOrFolded = false)
            }

            "raise" -> {
                val opts = buildRaiseOptions(actor)
                val targetStake = if (stake > 0) stake else (opts.firstOrNull()?.stake ?: 0)
                if (targetStake <= currentStake || targetStake > maxStake) {
                    throw EngineException("INVALID_RAISE", "加注底额必须介于 ${currentStake + 1}~$maxStake")
                }
                val mult = stakeMultiplier(actor)
                val cost = targetStake * mult
                if (actor.chips < cost) {
                    throw EngineException("INSUFFICIENT_CHIPS", "筹码不足，无法加注至 $targetStake")
                }
                currentStake = targetStake
                val paid = payChips(actor, cost)
                actor.actionText = actionTextOverride ?: "加注至 $targetStake (-$paid)"
                lastEventType = "raise"
                lastEventSeat = actor.seatIndex
                message = "${actor.nickname} 加注至 $targetStake"
                afterClassicActionAdvance(actor.seatIndex, actorEliminatedOrFolded = false)
            }

            "compare" -> {
                val active = activePlayers()
                if (roundNo < 2 && active.size > 2) {
                    throw EngineException("COMPARE_NOT_ALLOWED", "第 2 轮起或仅剩 2 人时方可比牌")
                }
                val target = getPlayerBySeat(targetSeat)
                    ?: throw EngineException("INVALID_TARGET", "比牌目标不存在")
                if (!target.isActiveInHand || target.seatIndex == actor.seatIndex) {
                    throw EngineException("INVALID_TARGET", "只能与仍在牌局中的其他玩家比牌")
                }
                val mult = stakeMultiplier(actor)
                val paid = payChips(actor, currentStake * mult)
                val actorEval = actor.handEval ?: TuolajiRules.evaluateClassicHand(actor.cards)
                val targetEval = target.handEval ?: TuolajiRules.evaluateClassicHand(target.cards)
                val cmp = TuolajiRules.compareTuolajiHands(actorEval, targetEval, allow235 = true)
                // Ties favor defender (target)
                val challengerWins = cmp > 0
                val winner = if (challengerWins) actor else target
                val loser = if (challengerWins) target else actor
                loser.eliminated = true
                loser.actionText = "比牌出局"
                winner.actionText = if (winner.seatIndex == actor.seatIndex) "比牌胜 (-$paid)" else "守擂胜"
                lastCompare = TuolajiCompareRecord(
                    challengerSeat = actor.seatIndex,
                    targetSeat = target.seatIndex,
                    winnerSeat = winner.seatIndex,
                    loserSeat = loser.seatIndex,
                )
                lastEventType = "compare"
                lastEventSeat = actor.seatIndex
                message = "${actor.nickname} 与 ${target.nickname} 比牌 · ${winner.nickname} 胜出！"
                afterClassicActionAdvance(actor.seatIndex, actorEliminatedOrFolded = (loser.seatIndex == actor.seatIndex))
            }

            else -> throw EngineException("INVALID_ACTION", "未知拖拉机操作：$action")
        }
    }

    private fun payChips(p: TuolajiPlayer, rawAmount: Int): Int {
        val paid = min(p.chips, max(0, rawAmount))
        p.chips -= paid
        p.totalBet += paid
        pot += paid
        if (p.chips == 0) {
            p.allIn = true
        }
        return paid
    }

    private fun afterClassicActionAdvance(actedSeat: Int, actorEliminatedOrFolded: Boolean) {
        val survivors = activePlayers()
        if (survivors.size <= 1) {
            finishClassicShowdown("其余玩家已弃牌或出局")
            return
        }

        val actingEligible = actingEligiblePlayers()
        if (actingEligible.isEmpty()) {
            finishClassicShowdown("所有存活玩家已全下，自动开牌")
            return
        }
        if (actingEligible.size == 1 && survivors.size >= 2) {
            finishClassicShowdown("全下自动开牌")
            return
        }

        if (!actorEliminatedOrFolded) {
            actsInRound += 1
        }

        val nextSeat = nextActiveSeat(actedSeat, includeAllIn = false)
        if (nextSeat < 0) {
            finishClassicShowdown("自动开牌")
            return
        }

        val wrapped = actsInRound >= max(1, roundActiveCountSnapshot) || nextSeat == roundStarterSeat
        if (wrapped) {
            roundNo += 1
            actsInRound = 0
            roundStarterSeat = nextSeat
            roundActiveCountSnapshot = actingEligible.size
            if (roundNo > maxRounds) {
                roundNo = maxRounds
                finishClassicShowdown("已达最大轮数 ($maxRounds 轮)，自动开牌")
                return
            }
        }

        turnSeat = nextSeat
        val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "下家"
        message = "$message · 轮到 $nextName"
    }

    private fun finishClassicShowdown(reason: String) {
        val survivors = activePlayers()
        val startPot = pot
        val payoutByPlayer = HashMap<String, Int>()
        for (p in players) {
            p.winner = false
            p.wonAmount = 0
            if (p.cards.size == 3 && p.handEval == null) {
                p.handEval = TuolajiRules.evaluateClassicHand(p.cards)
            }
        }

        if (survivors.size == 1) {
            val w = survivors.first()
            payoutByPlayer[w.playerId] = startPot
        } else if (survivors.isNotEmpty()) {
            // Side-pot layered settlement by totalBet for exact zero-sum chip conservation
            val levels = players.map { it.totalBet }.filter { it > 0 }.distinct().sorted()
            var prevLevel = 0
            var distributed = 0
            for (level in levels) {
                val slice = level - prevLevel
                if (slice <= 0) continue
                var layerPot = 0
                for (p in players) {
                    if (p.totalBet >= level) {
                        layerPot += slice
                    } else if (p.totalBet > prevLevel) {
                        layerPot += (p.totalBet - prevLevel)
                    }
                }
                if (layerPot <= 0) {
                    prevLevel = level
                    continue
                }
                val eligible = survivors.filter { it.totalBet >= level }
                val pool = if (eligible.isNotEmpty()) eligible else survivors
                var best = pool.first()
                for (cand in pool.drop(1)) {
                    if (TuolajiRules.compareTuolajiHands(cand.handEval!!, best.handEval!!, allow235 = true) > 0) {
                        best = cand
                    }
                }
                payoutByPlayer[best.playerId] = (payoutByPlayer[best.playerId] ?: 0) + layerPot
                distributed += layerPot
                prevLevel = level
            }
            val rem = startPot - distributed
            if (rem > 0) {
                var best = survivors.first()
                for (cand in survivors.drop(1)) {
                    if (TuolajiRules.compareTuolajiHands(cand.handEval!!, best.handEval!!, allow235 = true) > 0) {
                        best = cand
                    }
                }
                payoutByPlayer[best.playerId] = (payoutByPlayer[best.playerId] ?: 0) + rem
            }
        }

        pot = 0
        for (p in players) {
            if (p.sittingOut) continue
            val won = payoutByPlayer[p.playerId] ?: 0
            p.chips += won
            p.wonAmount = won
            p.deltaChips = won - p.totalBet
            p.winner = won > 0
            if (won > 0) {
                p.actionText = "赢 +$won"
            } else if (p.actionText.isEmpty()) {
                p.actionText = "输 -${p.totalBet}"
            }
        }

        phase = "ended"
        turnSeat = -1
        lastEventType = "hand_ended"
        val winners = players.filter { it.winner }
        lastEventSeat = winners.firstOrNull()?.seatIndex ?: -1
        val winnerDesc = winners.joinToString("、") { w ->
            val h = if (survivors.size > 1) "(${w.handEval?.name ?: ""})" else ""
            "${w.nickname}$h +${w.wonAmount}"
        }
        message = "本局结束（$reason）· 赢家：$winnerDesc"
    }

    fun autoActForTimeout(playerId: String, disconnected: Boolean) {
        val actor = getPlayerById(playerId) ?: return
        if (tuolajiMode == "dream") {
            if (phase == "betting" && actor.isAliveNonBanker && !actor.hasActed) {
                val label = if (disconnected) "断线默认1x" else "超时默认1x"
                applyAction(playerId, "bet", mult = 1, actionTextOverride = label)
            } else if (phase == "opening" && actor.isBanker && !actor.sittingOut) {
                val firstTarget = aliveNonBankers().firstOrNull() ?: return
                val label = if (disconnected) "断线自动开牌" else "超时自动开牌"
                applyAction(playerId, "open", targetSeat = firstTarget.seatIndex, actionTextOverride = label)
            }
            return
        }

        if (phase != "betting" || actor.seatIndex != turnSeat || !actor.isActiveInHand || actor.allIn) return
        val label = if (disconnected) "断线弃牌" else "超时弃牌"
        applyAction(playerId, "fold", actionTextOverride = label)
    }

    fun markPlayerLeft(playerId: String): Boolean {
        val p = getPlayerById(playerId) ?: return false
        if (p.leftTable && p.autoManaged) return false
        p.leftTable = true
        p.autoManaged = true

        if (tuolajiMode == "dream") {
            if ((phase == "betting" || phase == "opening") && !p.sittingOut) {
                if (!p.isBanker && !p.defeated) {
                    p.defeated = true
                    p.hasActed = true
                    p.actionText = "离桌弃权"
                    p.bubble = "已离桌"
                    if (aliveNonBankers().isEmpty()) {
                        finishDreamHand("all_cleared")
                    } else if (phase == "betting") {
                        checkDreamBettingComplete()
                    }
                } else if (p.isBanker) {
                    p.bubble = "AI托管"
                }
            }
            return true
        }

        if (phase == "betting" && p.isActiveInHand) {
            p.folded = true
            p.actionText = "离桌弃牌"
            p.bubble = "已离桌"
            val survivors = activePlayers()
            if (survivors.size <= 1) {
                finishClassicShowdown("其余玩家已离桌弃牌")
            } else if (p.seatIndex == turnSeat) {
                afterClassicActionAdvance(p.seatIndex, actorEliminatedOrFolded = true)
            }
        }
        return true
    }

    fun decideAI(player: TuolajiPlayer): TuolajiAiDecision {
        val aggr = player.aiProfile?.aggr ?: 0.55
        if (tuolajiMode == "dream") {
            if (phase == "betting") {
                val ev = player.handEval ?: TuolajiRules.evaluateDreamHand(player.cards)
                val mult = when {
                    ev.is235 -> if (rng.nextDouble() < 0.7) 3 else 2
                    ev.rank >= 4 -> if (rng.nextDouble() < 0.75) 5 else 3
                    ev.rank == 3 -> if (rng.nextDouble() < 0.65) 3 else 5
                    ev.rank == 2 -> if (rng.nextDouble() < 0.55) 3 else 2
                    ev.rank == 1 -> if (rng.nextDouble() < 0.5 * aggr) 2 else 1
                    else -> if (rng.nextDouble() < 0.15 * aggr) 2 else 1
                }
                val speech = if (mult >= 3) "这把赖子不错，压 ${mult}x！" else "先压 ${mult}x 探探。"
                return TuolajiAiDecision(action = "bet", mult = mult, speech = speech)
            }
            if (phase == "opening") {
                val targets = aliveNonBankers()
                if (targets.isEmpty()) return TuolajiAiDecision(action = "open", targetSeat = -1)
                val ev = player.handEval ?: TuolajiRules.evaluateDreamHand(player.cards)
                if (ev.rank == 5 && targets.size >= 2 && rng.nextDouble() < 0.45) {
                    return TuolajiAiDecision(action = "open_all", speech = "豹子在手，通开全场！")
                }
                // Slight preference for lower betMult when banker is cautious, else random
                val target = if (rng.nextDouble() < 0.55) {
                    targets.minByOrNull { it.betMult } ?: targets.first()
                } else {
                    targets[rng.nextInt(targets.size)]
                }
                return TuolajiAiDecision(
                    action = "open",
                    targetSeat = target.seatIndex,
                    speech = "开 ${target.nickname}！",
                )
            }
            return TuolajiAiDecision(action = "bet", mult = 1)
        }

        // Classic mode AI
        if (!player.hasLooked) {
            val lookProb = when {
                roundNo == 1 -> 0.42
                roundNo == 2 -> 0.72
                else -> 0.92
            }
            if (rng.nextDouble() < lookProb) {
                return TuolajiAiDecision("look", speech = "我先看看牌。")
            }
            val raiseOpts = buildRaiseOptions(player)
            if (roundNo <= 2 && raiseOpts.isNotEmpty() && rng.nextDouble() < 0.28 * aggr) {
                return TuolajiAiDecision("raise", stake = raiseOpts.first().stake, speech = "闷牌加注！")
            }
            return TuolajiAiDecision("call", speech = "闷跟一手。")
        }

        val eval = player.handEval ?: TuolajiRules.evaluateClassicHand(player.cards)
        val active = activePlayers()
        val compareTargets = active.filter { it.seatIndex != player.seatIndex }.map { it.seatIndex }
        val canCompare = (roundNo >= 2 || active.size == 2) && compareTargets.isNotEmpty() && player.chips > 0
        val raiseOpts = buildRaiseOptions(player)
        val highCardRank = eval.tiebreakers.firstOrNull() ?: 0

        if (eval.rank >= 3) {
            // 顺子 / 同花顺 / 豹子（顺子 > 同花）
            if (raiseOpts.isNotEmpty() && rng.nextDouble() < 0.65 + aggr * 0.25) {
                val pickIdx = if (eval.rank >= 4 && raiseOpts.size > 1) raiseOpts.size - 1 else min(1, raiseOpts.lastIndex)
                return TuolajiAiDecision("raise", stake = raiseOpts[pickIdx].stake, speech = "牌硬，加注！")
            }
            if (canCompare && roundNo >= 4 && rng.nextDouble() < 0.35) {
                return TuolajiAiDecision("compare", targetSeat = compareTargets[rng.nextInt(compareTargets.size)], speech = "来比个牌！")
            }
            return TuolajiAiDecision("call", speech = "跟到底！")
        }

        if (eval.rank == 2 || (eval.rank == 1 && highCardRank >= 10)) {
            if (raiseOpts.isNotEmpty() && roundNo <= 3 && rng.nextDouble() < 0.35 * aggr) {
                return TuolajiAiDecision("raise", stake = raiseOpts.first().stake, speech = "跟紧点，加注！")
            }
            if (canCompare && roundNo >= 3 && rng.nextDouble() < 0.45) {
                return TuolajiAiDecision("compare", targetSeat = compareTargets[rng.nextInt(compareTargets.size)], speech = "比牌试试！")
            }
            return TuolajiAiDecision("call", speech = "跟注。")
        }

        if (eval.rank == 1 || (eval.rank == 0 && highCardRank >= 13)) {
            if (canCompare && roundNo >= 2 && rng.nextDouble() < 0.42) {
                return TuolajiAiDecision("compare", targetSeat = compareTargets[rng.nextInt(compareTargets.size)], speech = "开一张看看。")
            }
            if (currentStake > baseBet * 4 && rng.nextDouble() < 0.55) {
                return TuolajiAiDecision("fold", speech = "注太高了，撤！")
            }
            return TuolajiAiDecision("call", speech = "再跟一轮。")
        }

        if (eval.is235 && roundNo <= 2 && rng.nextDouble() < 0.25) {
            return TuolajiAiDecision("call", speech = "留一手 235。")
        }
        val bluffChance = 0.08 * aggr
        if (roundNo == 1 && currentStake <= baseBet * 2 && rng.nextDouble() < bluffChance) {
            return TuolajiAiDecision("call", speech = "偷看一轮。")
        }
        if (canCompare && roundNo >= 2 && currentStake <= baseBet * 2 && rng.nextDouble() < 0.2) {
            return TuolajiAiDecision("compare", targetSeat = compareTargets[rng.nextInt(compareTargets.size)], speech = "搏一搏！")
        }
        return TuolajiAiDecision("fold", speech = "牌太小，弃了。")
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
        val isDream = tuolajiMode == "dream"

        val seatsArr = JSONArray()
        for (p in players) {
            val isSelf = p.playerId == viewerPlayerId
            val canSeeCards = if (isDream) {
                isSelf || revealAll || p.defeated
            } else {
                (isSelf && p.hasLooked) || revealAll
            }
            val cardsArr = JSONArray()
            if (!p.sittingOut && p.cards.isNotEmpty()) {
                if (canSeeCards) {
                    val toShow = if (isDream) p.cards else (p.handEval?.orderedCards ?: p.cards)
                    for (c in toShow) cardsArr.put(c.toJson())
                } else {
                    repeat(p.cards.size) { cardsArr.put(JSONObject().put("hidden", true)) }
                }
            }
            val connected = if (p.isAI) true else (connectedMap[p.playerId] == true)
            val showHandMeta = canSeeCards && p.handEval != null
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
                    .put("sittingOut", p.sittingOut)
                    .put("totalBet", p.totalBet)
                    .put("hasLooked", p.hasLooked)
                    .put("folded", p.folded)
                    .put("eliminated", p.eliminated)
                    .put("allIn", p.allIn)
                    .put("isBanker", p.isBanker)
                    .put("betMult", p.betMult)
                    .put("defeated", p.defeated)
                    .put("winsCount", p.winsCount)
                    .put("wildCard", if (showHandMeta) (p.handEval!!.wildCard?.toWildJson() ?: JSONObject.NULL) else JSONObject.NULL)
                    .put("is235", if (showHandMeta) p.handEval!!.is235 else false)
                    .put("actionText", p.actionText)
                    .put("handName", if (showHandMeta) p.handEval!!.name else "")
                    .put("handRank", if (showHandMeta) p.handEval!!.rank else -1)
                    .put("winner", p.winner)
                    .put("wonAmount", p.wonAmount)
                    .put("deltaChips", p.deltaChips)
                    .put("bubble", p.bubble)
                    .put("cards", cardsArr)
            )
        }

        val raiseOptsArr = JSONArray()
        for (opt in legal.raiseOptions) raiseOptsArr.put(opt.toJson())
        val compareTargetsArr = JSONArray()
        for (t in legal.compareTargets) compareTargetsArr.put(t)
        val betOptsArr = JSONArray()
        for (b in legal.betOptions) betOptsArr.put(b)
        val openTargetsArr = JSONArray()
        for (t in legal.openTargets) openTargetsArr.put(t)

        val lastEventObj = JSONObject()
            .put("type", lastEventType)
            .put("gameType", "tuolaji")
            .put("seatIndex", lastEventSeat)
        if (revealAll) {
            val winnersArr = JSONArray()
            for (p in players) {
                if (p.winner) {
                    winnersArr.put(
                        JSONObject()
                            .put("playerId", p.playerId)
                            .put("seatIndex", p.seatIndex)
                            .put("amount", p.wonAmount)
                            .put("handName", p.handEval?.name ?: "")
                    )
                }
            }
            lastEventObj.put("winners", winnersArr)
        }

        return JSONObject()
            .put("gameType", "tuolaji")
            .put("tuolajiMode", tuolajiMode)
            .put("roomCode", roomCode)
            .put("hostId", hostId)
            .put("handNo", handNo)
            .put("phase", phase)
            .put("baseBet", baseBet)
            .put("currentStake", currentStake)
            .put("maxStake", maxStake)
            .put("pot", pot)
            .put("roundNo", roundNo)
            .put("maxRounds", maxRounds)
            .put("dealerSeat", dealerSeat)
            .put("bankerSeat", bankerSeat)
            .put("nextBankerSeat", nextBankerSeat)
            .put("deckRemaining", deckRemaining)
            .put("duelCount", duelCount)
            .put("endReason", endReason)
            .put("lastDuel", lastDuel?.toJson() ?: JSONObject.NULL)
            .put("turnSeat", turnSeat)
            .put("revealAll", revealAll)
            .put("runout", false)
            .put("message", message)
            .put("lastEvent", lastEventObj)
            .put("lastCompare", lastCompare?.toJson() ?: JSONObject.NULL)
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
                    .put("canLook", legal.canLook)
                    .put("canCall", legal.canCall)
                    .put("callCost", legal.callCost)
                    .put("canRaise", legal.canRaise)
                    .put("raiseOptions", raiseOptsArr)
                    .put("canCompare", legal.canCompare)
                    .put("compareCost", legal.compareCost)
                    .put("compareTargets", compareTargetsArr)
                    .put("canFold", legal.canFold)
                    .put("canBet", legal.canBet)
                    .put("betOptions", betOptsArr)
                    .put("canOpen", legal.canOpen)
                    .put("canOpenAll", legal.canOpenAll)
                    .put("openTargets", openTargetsArr),
            )
    }
}
