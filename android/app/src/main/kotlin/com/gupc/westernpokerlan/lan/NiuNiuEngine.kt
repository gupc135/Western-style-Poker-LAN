package com.gupc.westernpokerlan.lan

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import kotlin.math.max
import kotlin.math.min

data class NnCard(
    val id: String,
    val suit: String,
    val color: String,
    val label: String,
    val value: Int,
) {
    val point: Int
        get() = min(10, value)

    val suitPower: Int
        get() = NiuNiuEvaluator.suitPower(suit)

    fun toJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("suit", suit)
        .put("color", color)
        .put("label", label)
        .put("value", value)
}

data class NnHandEval(
    val rank: Int,
    val name: String,
    val mult: Int,
    val orderedCards: List<NnCard>,
    val bullGroup: List<Int>,
    val maxCardValue: Int,
    val maxCardSuitPower: Int,
    val score: Long,
)

data class NnLegalActions(
    val isMyTurn: Boolean = false,
    val phase: String = "idle",
    val canRob: Boolean = false,
    val robOptions: List<Int> = emptyList(),
    val canBet: Boolean = false,
    val betOptions: List<Int> = emptyList(),
    val isBanker: Boolean = false,
)

data class NnAiDecision(
    val action: String,
    val mult: Int,
    val speech: String = "",
)

class NnPlayer(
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

    var isBanker: Boolean = false
    var robMult: Int = -1
    var betMult: Int = 0
    var hasActed: Boolean = false
    val cards: MutableList<NnCard> = mutableListOf()
    var handEval: NnHandEval? = null
    var actionText: String = ""
    var winner: Boolean = false
    var wonAmount: Int = 0
    var deltaChips: Int = 0
    var bubble: String = ""
}

object NiuNiuEvaluator {
    private val SUITS = listOf(
        "♠" to "black",
        "♥" to "red",
        "♣" to "black",
        "♦" to "red",
    )

    private val RANKS = listOf(
        "A" to 1, "2" to 2, "3" to 3, "4" to 4, "5" to 5, "6" to 6, "7" to 7,
        "8" to 8, "9" to 9, "10" to 10, "J" to 11, "Q" to 12, "K" to 13,
    )

    private val BULL_NAMES = arrayOf(
        "无牛", "牛一", "牛二", "牛三", "牛四", "牛五",
        "牛六", "牛七", "牛八", "牛九", "牛牛",
    )

    private val rng = SecureRandom()

    fun suitPower(suit: String): Int = when (suit) {
        "♠" -> 4
        "♥" -> 3
        "♣" -> 2
        "♦" -> 1
        else -> 0
    }

    fun createDeck(): MutableList<NnCard> {
        val deck = ArrayList<NnCard>(52)
        for ((suit, color) in SUITS) {
            for ((label, value) in RANKS) {
                deck.add(NnCard(id = "$suit$label", suit = suit, color = color, label = label, value = value))
            }
        }
        for (i in deck.size - 1 downTo 1) {
            val j = rng.nextInt(i + 1)
            val tmp = deck[i]
            deck[i] = deck[j]
            deck[j] = tmp
        }
        return deck
    }

    private fun sortDesc(cards: List<NnCard>): List<NnCard> =
        cards.sortedWith(compareByDescending<NnCard> { it.value }.thenByDescending { it.suitPower })

    private fun buildEval(
        rank: Int,
        name: String,
        mult: Int,
        orderedCards: List<NnCard>,
        bullGroup: List<Int>,
        maxCard: NnCard,
    ): NnHandEval {
        val score = rank * 1000L + maxCard.value * 10L + maxCard.suitPower
        return NnHandEval(
            rank = rank,
            name = name,
            mult = mult,
            orderedCards = orderedCards,
            bullGroup = bullGroup,
            maxCardValue = maxCard.value,
            maxCardSuitPower = maxCard.suitPower,
            score = score,
        )
    }

    fun evaluateHand(cards: List<NnCard>): NnHandEval {
        if (cards.size != 5) {
            throw EngineException("INVALID_HAND_SIZE", "斗牛手牌必须为 5 张（当前 ${cards.size} 张）")
        }
        val sorted = sortDesc(cards)
        val maxCard = sorted[0]

        // 1. 五小牛: 所有 5 张牌点数 < 5 (A/2/3/4) 且总点数 <= 10
        if (cards.all { it.value < 5 } && cards.sumOf { it.value } <= 10) {
            return buildEval(
                rank = 13,
                name = "五小牛",
                mult = 5,
                orderedCards = sorted,
                bullGroup = listOf(0, 1, 2),
                maxCard = maxCard,
            )
        }

        // 2. 炸弹牛: 四张相同点数 + 任意 1 张
        val freq = cards.groupBy { it.value }
        val quad = freq.entries.firstOrNull { it.value.size == 4 }
        if (quad != null) {
            val quadCards = sortDesc(quad.value)
            val kicker = cards.filter { it.value != quad.key }
            return buildEval(
                rank = 12,
                name = "炸弹牛",
                mult = 4,
                orderedCards = quadCards + kicker,
                bullGroup = listOf(0, 1, 2),
                maxCard = maxCard,
            )
        }

        // 3. 五花牛: 5 张全是 J/Q/K (value >= 11)
        if (cards.all { it.value >= 11 }) {
            return buildEval(
                rank = 11,
                name = "五花牛",
                mult = 5,
                orderedCards = sorted,
                bullGroup = listOf(0, 1, 2),
                maxCard = maxCard,
            )
        }

        // 4. 常规有牛 / 牛牛: 枚举 C(5,3) = 10 组，取最大牛点数
        var bestRank = -1
        var bestTriple = IntArray(3)
        for (i in 0 until 3) {
            for (j in i + 1 until 4) {
                for (k in j + 1 until 5) {
                    val sum3 = cards[i].point + cards[j].point + cards[k].point
                    if (sum3 % 10 == 0) {
                        var sum2 = 0
                        for (m in 0 until 5) {
                            if (m != i && m != j && m != k) sum2 += cards[m].point
                        }
                        val rem = sum2 % 10
                        val rank = if (rem == 0) 10 else rem
                        if (rank > bestRank) {
                            bestRank = rank
                            bestTriple = intArrayOf(i, j, k)
                        }
                    }
                }
            }
        }

        if (bestRank > 0) {
            val tripleSet = bestTriple.toSet()
            val group3 = sortDesc(bestTriple.map { cards[it] })
            val group2 = sortDesc(cards.indices.filter { it !in tripleSet }.map { cards[it] })
            val mult = when {
                bestRank == 10 -> 3
                bestRank >= 7 -> 2
                else -> 1
            }
            return buildEval(
                rank = bestRank,
                name = BULL_NAMES[bestRank],
                mult = mult,
                orderedCards = group3 + group2,
                bullGroup = listOf(0, 1, 2),
                maxCard = maxCard,
            )
        }

        // 5. 无牛
        return buildEval(
            rank = 0,
            name = BULL_NAMES[0],
            mult = 1,
            orderedCards = sorted,
            bullGroup = emptyList(),
            maxCard = maxCard,
        )
    }

    fun compareHands(a: NnHandEval, b: NnHandEval): Int = a.score.compareTo(b.score)
}

class NiuNiuEngine(
    val baseBet: Int = 10,
    val startingChips: Int = 1000,
    playerInputs: List<EnginePlayerInput>,
) {
    val players: List<NnPlayer>
    var handNo: Int = 0
        private set
    var phase: String = "idle"
        private set
    var bankerSeat: Int = -1
        private set
    var bankerMult: Int = 1
        private set
    var message: String = "等待开始明牌斗牛"
        private set
    var lastEventType: String = "idle"
        private set

    private val rng = SecureRandom()

    init {
        if (playerInputs.size < 2 || playerInputs.size > 8) {
            throw EngineException("INVALID_PLAYER_COUNT", "明牌斗牛支持 2~8 名玩家（当前 ${playerInputs.size} 人）")
        }
        players = playerInputs.sortedBy { it.seatIndex }.map { p ->
            NnPlayer(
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

    fun getPlayerById(playerId: String): NnPlayer? = players.firstOrNull { it.playerId == playerId }

    fun getPlayerBySeat(seatIndex: Int): NnPlayer? = players.firstOrNull { it.seatIndex == seatIndex }

    private fun eligiblePlayers(): List<NnPlayer> = players.filter { !it.sittingOut }

    fun rebuyPlayer(playerId: String, amount: Int = startingChips): NnPlayer {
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
        val eligible = eligiblePlayers()
        if (eligible.size < 2) {
            throw EngineException("NOT_ENOUGH_PLAYERS", "至少需要 2 名持有筹码的玩家")
        }

        handNo += 1
        val deck = NiuNiuEvaluator.createDeck()
        var cursor = 0
        for (p in players) {
            p.cards.clear()
            p.isBanker = false
            p.robMult = -1
            p.betMult = 0
            p.hasActed = p.sittingOut
            p.handEval = null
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
                repeat(5) {
                    p.cards.add(deck[cursor++])
                }
            }
        }

        bankerSeat = -1
        bankerMult = 1
        phase = "robbing"
        lastEventType = "hand_started"
        message = "第 $handNo 局 · 明牌抢庄！查看前 4 张牌决定抢庄倍数"
    }

    fun getLegalActions(playerId: String): NnLegalActions {
        val p = getPlayerById(playerId) ?: return NnLegalActions(
            phase = phase,
            robOptions = ROB_OPTIONS,
            betOptions = BET_OPTIONS,
        )
        if (p.sittingOut) {
            return NnLegalActions(
                isMyTurn = false,
                phase = phase,
                robOptions = ROB_OPTIONS,
                betOptions = BET_OPTIONS,
                isBanker = p.isBanker,
            )
        }
        return when (phase) {
            "robbing" -> {
                val canRob = !p.hasActed
                NnLegalActions(
                    isMyTurn = canRob,
                    phase = phase,
                    canRob = canRob,
                    robOptions = ROB_OPTIONS,
                    betOptions = BET_OPTIONS,
                    isBanker = false,
                )
            }
            "betting" -> {
                val canBet = !p.isBanker && !p.hasActed
                NnLegalActions(
                    isMyTurn = canBet,
                    phase = phase,
                    canBet = canBet,
                    robOptions = ROB_OPTIONS,
                    betOptions = BET_OPTIONS,
                    isBanker = p.isBanker,
                )
            }
            else -> NnLegalActions(
                isMyTurn = false,
                phase = phase,
                robOptions = ROB_OPTIONS,
                betOptions = BET_OPTIONS,
                isBanker = p.isBanker,
            )
        }
    }

    fun applyAction(
        playerId: String,
        action: String,
        mult: Int,
        speech: String = "",
        actionTextOverride: String? = null,
    ) {
        val p = getPlayerById(playerId) ?: throw EngineException("PLAYER_NOT_FOUND", "玩家不在牌桌中")
        if (p.sittingOut) {
            throw EngineException("SITTING_OUT", "你当前处于观战状态")
        }

        when (phase) {
            "robbing" -> {
                if (action != "rob") {
                    throw EngineException("INVALID_ACTION", "当前为抢庄阶段，请提交 rob 操作")
                }
                if (p.hasActed) {
                    throw EngineException("ALREADY_ACTED", "你已完成抢庄选择")
                }
                if (mult !in ROB_OPTIONS) {
                    throw EngineException("INVALID_ROB_MULT", "抢庄倍数必须为 0/1/2/3")
                }
                p.robMult = mult
                p.hasActed = true
                p.actionText = actionTextOverride ?: if (mult == 0) "不抢" else "抢 ${mult} 倍"
                p.bubble = speech
                lastEventType = "rob"

                if (eligiblePlayers().all { it.hasActed }) {
                    finalizeRobbing()
                }
            }

            "betting" -> {
                if (action != "bet") {
                    throw EngineException("INVALID_ACTION", "当前为下注阶段，请提交 bet 操作")
                }
                if (p.isBanker) {
                    throw EngineException("BANKER_CANNOT_BET", "庄家无需下注，请等待闲家下注")
                }
                if (p.hasActed) {
                    throw EngineException("ALREADY_ACTED", "你已完成下注选择")
                }
                if (mult !in BET_OPTIONS) {
                    throw EngineException("INVALID_BET_MULT", "闲家下注倍数必须为 1/2/3/5")
                }
                p.betMult = mult
                p.hasActed = true
                p.actionText = actionTextOverride ?: "下注 ${mult} 倍"
                p.bubble = speech
                lastEventType = "bet"

                if (eligiblePlayers().filter { !it.isBanker }.all { it.hasActed }) {
                    settleHand()
                }
            }

            else -> throw EngineException("INVALID_PHASE", "当前阶段无法操作")
        }
    }

    private fun finalizeRobbing() {
        val eligible = eligiblePlayers()
        val maxRob = eligible.maxOf { max(0, it.robMult) }
        val banker = if (maxRob > 0) {
            val candidates = eligible.filter { it.robMult == maxRob }
            candidates[rng.nextInt(candidates.size)]
        } else {
            eligible[rng.nextInt(eligible.size)]
        }

        bankerSeat = banker.seatIndex
        bankerMult = if (maxRob > 0) maxRob else 1
        for (p in players) {
            p.isBanker = (p.seatIndex == bankerSeat)
            if (!p.sittingOut) {
                p.hasActed = p.isBanker
                p.betMult = 0
                if (p.isBanker) {
                    p.actionText = "庄家 ×${bankerMult}"
                } else {
                    p.actionText = ""
                }
            }
        }

        phase = "betting"
        lastEventType = "banker_selected"
        val randomNote = if (maxRob == 0) "（无人抢庄，随机指定）" else ""
        message = "${banker.nickname} 成为庄家（${bankerMult} 倍）$randomNote · 请闲家选择下注倍数"
    }

    private fun settleHand() {
        val eligible = eligiblePlayers()
        for (p in eligible) {
            val eval = NiuNiuEvaluator.evaluateHand(p.cards)
            p.handEval = eval
            p.cards.clear()
            p.cards.addAll(eval.orderedCards)
        }

        val banker = getPlayerBySeat(bankerSeat)!!
        val bankerEval = banker.handEval!!
        val bankerStartChips = banker.chips
        val challengers = eligible.filter { !it.isBanker }.sortedBy { it.seatIndex }

        val winnersOwed = LinkedHashMap<NnPlayer, Int>()
        var totalOwedToWinners = 0L

        // Step 1: Collect from losing challengers into banker's stack first (exact zero-sum, no negative chips)
        for (p in challengers) {
            val ev = p.handEval!!
            val betM = max(1, p.betMult)
            val cmp = NiuNiuEvaluator.compareHands(ev, bankerEval)
            if (cmp < 0) {
                val rawLoss = baseBet * bankerMult * betM * bankerEval.mult
                val paid = min(p.chips, rawLoss)
                p.chips -= paid
                p.deltaChips = -paid
                p.winner = false
                p.wonAmount = 0
                banker.chips += paid
            } else {
                val rawWin = baseBet * bankerMult * betM * ev.mult
                winnersOwed[p] = rawWin
                totalOwedToWinners += rawWin.toLong()
            }
        }

        // Step 2: Pay winning challengers from banker's available chips (proportional cap if banker busts)
        if (winnersOwed.isNotEmpty()) {
            val available = banker.chips
            if (totalOwedToWinners <= available.toLong()) {
                for ((w, owed) in winnersOwed) {
                    banker.chips -= owed
                    w.chips += owed
                    w.deltaChips = owed
                    w.winner = owed > 0
                    w.wonAmount = owed
                }
            } else {
                val payouts = LinkedHashMap<NnPlayer, Int>()
                var distributed = 0
                for ((w, owed) in winnersOwed) {
                    val share = ((owed.toLong() * available.toLong()) / totalOwedToWinners).toInt()
                    payouts[w] = share
                    distributed += share
                }
                var rem = available - distributed
                while (rem > 0) {
                    var progress = false
                    for ((w, owed) in winnersOwed) {
                        if (rem <= 0) break
                        val cur = payouts[w] ?: 0
                        if (cur < owed) {
                            payouts[w] = cur + 1
                            rem--
                            progress = true
                        }
                    }
                    if (!progress) break
                }
                val totalPaidOut = payouts.values.sum()
                banker.chips -= totalPaidOut
                for ((w, gain) in payouts) {
                    w.chips += gain
                    w.deltaChips = gain
                    w.winner = gain > 0
                    w.wonAmount = gain
                }
            }
        }

        banker.deltaChips = banker.chips - bankerStartChips
        banker.winner = banker.deltaChips > 0
        banker.wonAmount = max(0, banker.deltaChips)
        banker.actionText = "庄·${bankerEval.name} ${formatDelta(banker.deltaChips)}"

        for (p in challengers) {
            val ev = p.handEval!!
            p.actionText = "${ev.name} ${formatDelta(p.deltaChips)}"
        }

        phase = "ended"
        lastEventType = "hand_ended"
        val summary = eligible.joinToString(" · ") { p ->
            val role = if (p.isBanker) "庄" else "闲"
            "$role ${p.nickname}(${p.handEval?.name ?: ""}) ${formatDelta(p.deltaChips)}"
        }
        message = "亮牌结算：$summary"
    }

    private fun formatDelta(delta: Int): String = if (delta >= 0) "+$delta" else "$delta"

    fun decideAI(player: NnPlayer): NnAiDecision {
        // Strictly inspect ONLY the first 4 visible cards (Mingpai rule)
        val visible4 = player.cards.take(4)
        val strength = estimateFourCardStrength(visible4)
        val aggr = player.aiProfile?.aggr ?: 0.55
        val jitter = (rng.nextDouble() - 0.5) * 0.45 + (aggr - 0.55) * 0.6
        val score = strength + jitter

        if (phase == "robbing") {
            val mult = when {
                score >= 2.8 -> 3
                score >= 2.0 -> 2
                score >= 1.2 -> 1
                else -> 0
            }
            val speech = when (mult) {
                3 -> "这四张明牌太猛了，抢 3 倍！"
                2 -> "牌面不错，抢 2 倍！"
                1 -> "试着抢 1 倍。"
                else -> "牌面一般，不抢。"
            }
            return NnAiDecision("rob", mult, speech)
        }

        val mult = when {
            score >= 2.9 -> 5
            score >= 2.1 -> 3
            score >= 1.3 -> 2
            else -> 1
        }
        val speech = when (mult) {
            5 -> "重注 5 倍，拼了！"
            3 -> "加码 3 倍！"
            2 -> "下 2 倍看看。"
            else -> "稳一手，1 倍。"
        }
        return NnAiDecision("bet", mult, speech)
    }

    private fun estimateFourCardStrength(cards4: List<NnCard>): Double {
        if (cards4.size < 4) return 0.5
        var best = 0.4

        // 五小牛 draw
        if (cards4.all { it.value < 5 } && cards4.sumOf { it.value } <= 8) {
            best = max(best, 3.4)
        }
        // 五花牛 draw
        if (cards4.all { it.value >= 11 }) {
            best = max(best, 3.1)
        }
        // 炸弹牛 / 三条
        val maxFreq = cards4.groupingBy { it.value }.eachCount().values.maxOrNull() ?: 1
        if (maxFreq == 4) best = max(best, 4.2)
        else if (maxFreq == 3) best = max(best, 2.4)

        // Already guaranteed a bull using 3 of the 4 visible cards!
        for (i in 0 until 2) {
            for (j in i + 1 until 3) {
                for (k in j + 1 until 4) {
                    if ((cards4[i].point + cards4[j].point + cards4[k].point) % 10 == 0) {
                        val remIdx = (0 until 4).first { it != i && it != j && it != k }
                        val remPt = cards4[remIdx].point
                        val s = when {
                            remPt == 10 -> 2.7
                            remPt >= 7 -> 2.1
                            else -> 1.5
                        }
                        best = max(best, s)
                    }
                }
            }
        }

        // Pair of cards summing to 10 (only need a 10/J/Q/K or matching 5th card)
        var hasPairTen = false
        for (i in 0 until 3) {
            for (j in i + 1 until 4) {
                if ((cards4[i].point + cards4[j].point) % 10 == 0) {
                    hasPairTen = true
                }
            }
        }
        if (hasPairTen) best = max(best, 1.35)

        val tensCount = cards4.count { it.point == 10 }
        if (tensCount >= 2) best = max(best, 1.45 + (tensCount - 2) * 0.5)

        return best
    }

    fun getPendingAiPlayers(): List<NnPlayer> {
        return when (phase) {
            "robbing" -> eligiblePlayers().filter { !it.hasActed && it.isAiControlled }
            "betting" -> eligiblePlayers().filter { !it.isBanker && !it.hasActed && it.isAiControlled }
            else -> emptyList()
        }
    }

    fun getPendingHumanPlayers(): List<NnPlayer> {
        return when (phase) {
            "robbing" -> eligiblePlayers().filter { !it.hasActed && !it.isAiControlled }
            "betting" -> eligiblePlayers().filter { !it.isBanker && !it.hasActed && !it.isAiControlled }
            else -> emptyList()
        }
    }

    fun autoActPendingHumans(reason: String = "timeout"): Boolean {
        val startPhase = phase
        val pending = getPendingHumanPlayers()
        if (pending.isEmpty()) return false
        val isDisconnect = reason == "disconnect"
        for (p in pending) {
            if (phase != startPhase) break
            if (startPhase == "robbing" && !p.hasActed) {
                val label = if (isDisconnect) "断线不抢" else "超时不抢"
                applyAction(p.playerId, "rob", 0, actionTextOverride = label)
            } else if (startPhase == "betting" && !p.isBanker && !p.hasActed) {
                val label = if (isDisconnect) "断线下1倍" else "超时下1倍"
                applyAction(p.playerId, "bet", 1, actionTextOverride = label)
            }
        }
        return true
    }

    fun markPlayerLeft(playerId: String): Boolean {
        val p = getPlayerById(playerId) ?: return false
        if (p.leftTable && p.autoManaged) return false
        p.leftTable = true
        p.autoManaged = true
        if (!p.sittingOut) {
            if (phase == "robbing" && !p.hasActed) {
                applyAction(p.playerId, "rob", 0, actionTextOverride = "离桌不抢")
            } else if (phase == "betting" && !p.isBanker && !p.hasActed) {
                applyAction(p.playerId, "bet", 1, actionTextOverride = "离桌下1倍")
            }
        }
        return true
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
        val seatsArr = JSONArray()
        for (p in players) {
            val cardsArr = JSONArray()
            if (!p.sittingOut && p.cards.isNotEmpty()) {
                if (revealAll) {
                    for (c in p.cards) cardsArr.put(c.toJson())
                } else {
                    val isSelf = p.playerId == viewerPlayerId
                    for (idx in p.cards.indices) {
                        if (isSelf && idx < 4) {
                            cardsArr.put(p.cards[idx].toJson())
                        } else {
                            cardsArr.put(JSONObject().put("hidden", true))
                        }
                    }
                }
            }

            val bullGroupArr = JSONArray()
            if (revealAll && p.handEval != null) {
                for (bi in p.handEval!!.bullGroup) bullGroupArr.put(bi)
            }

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
                    .put("sittingOut", p.sittingOut)
                    .put("chips", p.chips)
                    .put("isBanker", p.isBanker)
                    .put("robMult", p.robMult)
                    .put("betMult", p.betMult)
                    .put("hasActed", p.hasActed)
                    .put("cards", cardsArr)
                    .put("handRank", if (revealAll && p.handEval != null) p.handEval!!.rank else 0)
                    .put("handName", if (revealAll) p.handEval?.name ?: "" else "")
                    .put("handMult", if (revealAll) p.handEval?.mult ?: 1 else 1)
                    .put("bullGroup", bullGroupArr)
                    .put("actionText", p.actionText)
                    .put("winner", p.winner)
                    .put("wonAmount", p.wonAmount)
                    .put("deltaChips", p.deltaChips)
                    .put("bubble", p.bubble)
            )
        }

        val robArr = JSONArray()
        for (o in legal.robOptions) robArr.put(o)
        val betArr = JSONArray()
        for (o in legal.betOptions) betArr.put(o)

        val lastEventObj = JSONObject()
            .put("type", lastEventType)
            .put("gameType", "niuniu")
        if (revealAll) {
            val banker = getPlayerBySeat(bankerSeat)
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
            lastEventObj
                .put("bankerSeat", bankerSeat)
                .put("bankerNet", banker?.deltaChips ?: 0)
                .put("winners", winnersArr)
        }

        return JSONObject()
            .put("gameType", "niuniu")
            .put("roomCode", roomCode)
            .put("hostId", hostId)
            .put("handNo", handNo)
            .put("phase", phase)
            .put("baseBet", baseBet)
            .put("bankerSeat", bankerSeat)
            .put("bankerMult", bankerMult)
            .put("turnSeat", -1)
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
                    .put("canRob", legal.canRob)
                    .put("robOptions", robArr)
                    .put("canBet", legal.canBet)
                    .put("betOptions", betArr)
                    .put("isBanker", legal.isBanker),
            )
    }

    companion object {
        val ROB_OPTIONS = listOf(0, 1, 2, 3)
        val BET_OPTIONS = listOf(1, 2, 3, 5)
    }
}
