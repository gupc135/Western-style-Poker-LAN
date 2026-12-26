package com.gupc.westernpokerlan.lan

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import kotlin.math.max
import kotlin.math.min

data class ZjhCard(
    val id: String,
    val suit: String,
    val color: String,
    val label: String,
    val value: Int,
) {
    val suitPower: Int
        get() = ZhajinhuaRules.suitPower(suit)

    fun toJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("suit", suit)
        .put("color", color)
        .put("label", label)
        .put("value", value)
}

data class ZjhHandEval(
    val rank: Int,
    val name: String,
    val is235: Boolean,
    val tiebreakers: List<Int>,
    val orderedCards: List<ZjhCard>,
)

data class ZjhRaiseOption(
    val stake: Int,
    val cost: Int,
    val label: String,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("stake", stake)
        .put("cost", cost)
        .put("label", label)
}

data class ZjhCompareRecord(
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

data class ZjhLegalActions(
    val isMyTurn: Boolean = false,
    val phase: String = "idle",
    val canLook: Boolean = false,
    val canCall: Boolean = false,
    val callCost: Int = 0,
    val canRaise: Boolean = false,
    val raiseOptions: List<ZjhRaiseOption> = emptyList(),
    val canCompare: Boolean = false,
    val compareCost: Int = 0,
    val compareTargets: List<Int> = emptyList(),
    val canFold: Boolean = false,
)

data class ZjhAiDecision(
    val action: String,
    val stake: Int = 0,
    val targetSeat: Int = -1,
    val speech: String = "",
)

class ZjhPlayer(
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

    val cards: MutableList<ZjhCard> = mutableListOf()
    var handEval: ZjhHandEval? = null
    var totalBet: Int = 0
    var hasLooked: Boolean = false
    var folded: Boolean = false
    var eliminated: Boolean = false
    var allIn: Boolean = false
    var actionText: String = ""
    var winner: Boolean = false
    var wonAmount: Int = 0
    var deltaChips: Int = 0
    var bubble: String = ""

    val isActiveInHand: Boolean
        get() = !sittingOut && !folded && !eliminated
}

object ZhajinhuaRules {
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

    fun suitPower(suit: String): Int = when (suit) {
        "♠" -> 4
        "♥" -> 3
        "♣" -> 2
        "♦" -> 1
        else -> 0
    }

    fun createDeck(): MutableList<ZjhCard> {
        val deck = ArrayList<ZjhCard>(52)
        for ((suit, color) in SUITS) {
            for ((label, value) in RANKS) {
                deck.add(ZjhCard(id = "$suit$label", suit = suit, color = color, label = label, value = value))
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

    fun sortDesc(cards: List<ZjhCard>): List<ZjhCard> =
        cards.sortedWith(compareByDescending<ZjhCard> { it.value }.thenByDescending { it.suitPower })

    fun evaluateZjhHand(cards: List<ZjhCard>): ZjhHandEval {
        if (cards.size != 3) {
            throw EngineException("INVALID_HAND_SIZE", "炸金花手牌必须为 3 张（当前 ${cards.size} 张）")
        }
        val sorted = sortDesc(cards)
        val r0 = sorted[0].value
        val r1 = sorted[1].value
        val r2 = sorted[2].value
        val isFlush = sorted[0].suit == sorted[1].suit && sorted[1].suit == sorted[2].suit
        val distinctSuits = sorted.map { it.suit }.toSet().size
        val isA23 = (r0 == 14 && r1 == 3 && r2 == 2)
        val isRegularStraight = (r0 - 1 == r1 && r1 - 1 == r2)
        val isStraight = isA23 || isRegularStraight
        val maxSuit = sorted.maxOf { it.suitPower }
        val is235 = distinctSuits == 3 && r0 == 5 && r1 == 3 && r2 == 2

        // 5: 豹子
        if (r0 == r1 && r1 == r2) {
            return ZjhHandEval(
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
            return ZjhHandEval(
                rank = 4,
                name = "同花顺",
                is235 = false,
                tiebreakers = straightRanks + maxSuit,
                orderedCards = sorted,
            )
        }

        // 3: 金花
        if (isFlush) {
            return ZjhHandEval(
                rank = 3,
                name = "金花",
                is235 = false,
                tiebreakers = listOf(r0, r1, r2, maxSuit),
                orderedCards = sorted,
            )
        }

        // 2: 顺子
        if (isStraight) {
            val straightRanks = if (isA23) listOf(3, 2, 1) else listOf(r0, r1, r2)
            val topSuit = if (isA23) sorted[1].suitPower else sorted[0].suitPower
            return ZjhHandEval(
                rank = 2,
                name = "顺子",
                is235 = false,
                tiebreakers = straightRanks + topSuit,
                orderedCards = sorted,
            )
        }

        // 1: 对子
        if (r0 == r1 || r1 == r2) {
            val pairRank = if (r0 == r1) r0 else r1
            val kicker = if (r0 == r1) sorted[2] else sorted[0]
            val pairCards = sorted.filter { it.value == pairRank }
            val pairMaxSuit = pairCards.maxOf { it.suitPower }
            return ZjhHandEval(
                rank = 1,
                name = "对子",
                is235 = false,
                tiebreakers = listOf(pairRank, kicker.value, pairMaxSuit, kicker.suitPower),
                orderedCards = pairCards + kicker,
            )
        }

        // 0: 单张 (note: 235 keeps rank 0 and is235=true; only beats 豹子)
        return ZjhHandEval(
            rank = 0,
            name = if (is235) "单张(235)" else "单张",
            is235 = is235,
            tiebreakers = listOf(r0, r1, r2, sorted[0].suitPower),
            orderedCards = sorted,
        )
    }

    fun compareZjhHands(a: ZjhHandEval, b: ZjhHandEval): Int {
        if (a.is235 && b.rank == 5) return 1
        if (b.is235 && a.rank == 5) return -1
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

class ZhajinhuaEngine(
    val baseBet: Int = 10,
    val startingChips: Int = 1000,
    playerInputs: List<EnginePlayerInput>,
) {
    val players: List<ZjhPlayer>
    val maxStake: Int = baseBet * 10
    val maxRounds: Int = 15

    var handNo: Int = 0
        private set
    var phase: String = "idle"
        private set
    var currentStake: Int = baseBet
        private set
    var pot: Int = 0
        private set
    var roundNo: Int = 1
        private set
    var dealerSeat: Int = -1
        private set
    var turnSeat: Int = -1
        private set
    var lastCompare: ZjhCompareRecord? = null
        private set
    var message: String = "等待开始经典炸金花"
        private set
    var lastEventType: String = "idle"
        private set
    var lastEventSeat: Int = -1
        private set

    private var roundStarterSeat: Int = -1
    private var actsInRound: Int = 0
    private var roundActiveCountSnapshot: Int = 0
    private val rng = SecureRandom()

    init {
        if (playerInputs.size < 2 || playerInputs.size > 8) {
            throw EngineException("INVALID_PLAYER_COUNT", "炸金花支持 2~8 名玩家（当前 ${playerInputs.size} 人）")
        }
        players = playerInputs.sortedBy { it.seatIndex }.map { p ->
            ZjhPlayer(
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

    fun getPlayerById(playerId: String): ZjhPlayer? = players.firstOrNull { it.playerId == playerId }

    fun getPlayerBySeat(seatIndex: Int): ZjhPlayer? = players.firstOrNull { it.seatIndex == seatIndex }

    private fun activePlayers(): List<ZjhPlayer> = players.filter { it.isActiveInHand }

    private fun actingEligiblePlayers(): List<ZjhPlayer> = players.filter { it.isActiveInHand && !it.allIn }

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

    fun rebuyPlayer(playerId: String, amount: Int = startingChips): ZjhPlayer {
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

        handNo += 1
        val deck = ZhajinhuaRules.createDeck()
        var cursor = 0
        pot = 0
        currentStake = baseBet
        roundNo = 1
        lastCompare = null

        for (p in players) {
            p.cards.clear()
            p.handEval = null
            p.totalBet = 0
            p.hasLooked = false
            p.folded = false
            p.eliminated = false
            p.allIn = false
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
                repeat(3) { p.cards.add(deck[cursor++]) }
                p.handEval = ZhajinhuaRules.evaluateZjhHand(p.cards)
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
            // Everyone (or all but one) already all-in on ante
            finishShowdown("底注全下自动开牌")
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
        message = "第 $handNo 局 · 炸金花开始（底注 $baseBet · 轮到 $firstName 行动）"
    }

    private fun stakeMultiplier(p: ZjhPlayer): Int = if (p.hasLooked) 2 else 1

    private fun buildRaiseOptions(p: ZjhPlayer): List<ZjhRaiseOption> {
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

        val out = mutableListOf<ZjhRaiseOption>()
        for (stake in candidates) {
            val cost = stake * mult
            if (p.chips >= cost) {
                out.add(ZjhRaiseOption(stake = stake, cost = cost, label = "$stake"))
            }
        }
        return out
    }

    fun getLegalActions(playerId: String): ZjhLegalActions {
        val p = getPlayerById(playerId) ?: return ZjhLegalActions(phase = phase)
        if (phase != "betting" || !p.isActiveInHand) {
            return ZjhLegalActions(isMyTurn = false, phase = phase)
        }
        val canLook = !p.hasLooked && p.cards.size == 3
        val isMyTurn = p.seatIndex == turnSeat && !p.allIn
        if (!isMyTurn) {
            return ZjhLegalActions(isMyTurn = false, phase = phase, canLook = canLook)
        }
        val mult = stakeMultiplier(p)
        val rawCallCost = currentStake * mult
        val callCost = min(p.chips, rawCallCost)
        val raiseOpts = buildRaiseOptions(p)
        val active = activePlayers()
        val compareTargets = active.filter { it.seatIndex != p.seatIndex }.map { it.seatIndex }
        val canCompare = (roundNo >= 2 || active.size == 2) && compareTargets.isNotEmpty() && p.chips > 0
        return ZjhLegalActions(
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
        speech: String = "",
        actionTextOverride: String? = null,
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
                afterActionAdvance(actor.seatIndex, actorEliminatedOrFolded = true)
            }

            "call" -> {
                val mult = stakeMultiplier(actor)
                val paid = payChips(actor, currentStake * mult)
                actor.actionText = actionTextOverride ?: if (actor.allIn) "全下 $paid" else "跟注 $paid"
                lastEventType = "call"
                lastEventSeat = actor.seatIndex
                message = "${actor.nickname} ${actor.actionText}"
                afterActionAdvance(actor.seatIndex, actorEliminatedOrFolded = false)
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
                afterActionAdvance(actor.seatIndex, actorEliminatedOrFolded = false)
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
                val actorEval = actor.handEval ?: ZhajinhuaRules.evaluateZjhHand(actor.cards)
                val targetEval = target.handEval ?: ZhajinhuaRules.evaluateZjhHand(target.cards)
                val cmp = ZhajinhuaRules.compareZjhHands(actorEval, targetEval)
                // Ties favor defender (target)
                val challengerWins = cmp > 0
                val winner = if (challengerWins) actor else target
                val loser = if (challengerWins) target else actor
                loser.eliminated = true
                loser.actionText = "比牌出局"
                winner.actionText = if (winner.seatIndex == actor.seatIndex) "比牌胜 (-$paid)" else "守擂胜"
                lastCompare = ZjhCompareRecord(
                    challengerSeat = actor.seatIndex,
                    targetSeat = target.seatIndex,
                    winnerSeat = winner.seatIndex,
                    loserSeat = loser.seatIndex,
                )
                lastEventType = "compare"
                lastEventSeat = actor.seatIndex
                message = "${actor.nickname} 与 ${target.nickname} 比牌 · ${winner.nickname} 胜出！"
                afterActionAdvance(actor.seatIndex, actorEliminatedOrFolded = (loser.seatIndex == actor.seatIndex))
            }

            else -> throw EngineException("INVALID_ACTION", "未知炸金花操作：$action")
        }
    }

    private fun payChips(p: ZjhPlayer, rawAmount: Int): Int {
        val paid = min(p.chips, max(0, rawAmount))
        p.chips -= paid
        p.totalBet += paid
        pot += paid
        if (p.chips == 0) {
            p.allIn = true
        }
        return paid
    }

    private fun afterActionAdvance(actedSeat: Int, actorEliminatedOrFolded: Boolean) {
        val survivors = activePlayers()
        if (survivors.size <= 1) {
            finishShowdown("其余玩家已弃牌或出局")
            return
        }

        val actingEligible = actingEligiblePlayers()
        if (actingEligible.isEmpty()) {
            finishShowdown("所有存活玩家已全下，自动开牌")
            return
        }
        if (actingEligible.size == 1 && survivors.size >= 2) {
            // Only 1 player with chips left; others all-in -> showdown immediately
            finishShowdown("全下自动开牌")
            return
        }

        if (!actorEliminatedOrFolded) {
            actsInRound += 1
        }

        val nextSeat = nextActiveSeat(actedSeat, includeAllIn = false)
        if (nextSeat < 0) {
            finishShowdown("自动开牌")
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
                finishShowdown("已达最大轮数 ($maxRounds 轮)，自动开牌")
                return
            }
        }

        turnSeat = nextSeat
        val nextName = getPlayerBySeat(turnSeat)?.nickname ?: "下家"
        message = "$message · 轮到 $nextName"
    }

    private fun finishShowdown(reason: String) {
        val survivors = activePlayers()
        val startPot = pot
        val payoutByPlayer = HashMap<String, Int>()
        for (p in players) {
            p.winner = false
            p.wonAmount = 0
            if (p.cards.size == 3 && p.handEval == null) {
                p.handEval = ZhajinhuaRules.evaluateZjhHand(p.cards)
            }
        }

        if (survivors.size == 1) {
            val w = survivors.first()
            payoutByPlayer[w.playerId] = startPot
        } else if (survivors.isNotEmpty()) {
            // Side-pot layered settlement by totalBet for exact fairness & chip conservation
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
                    if (ZhajinhuaRules.compareZjhHands(cand.handEval!!, best.handEval!!) > 0) {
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
                    if (ZhajinhuaRules.compareZjhHands(cand.handEval!!, best.handEval!!) > 0) {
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
        if (phase != "betting" || actor.seatIndex != turnSeat || !actor.isActiveInHand || actor.allIn) return
        val label = if (disconnected) "断线弃牌" else "超时弃牌"
        applyAction(playerId, "fold", actionTextOverride = label)
    }

    fun markPlayerLeft(playerId: String): Boolean {
        val p = getPlayerById(playerId) ?: return false
        if (p.leftTable && p.autoManaged) return false
        p.leftTable = true
        p.autoManaged = true
        if (phase == "betting" && p.isActiveInHand) {
            p.folded = true
            p.actionText = "离桌弃牌"
            p.bubble = "已离桌"
            val survivors = activePlayers()
            if (survivors.size <= 1) {
                finishShowdown("其余玩家已离桌弃牌")
            } else if (p.seatIndex == turnSeat) {
                afterActionAdvance(p.seatIndex, actorEliminatedOrFolded = true)
            }
        }
        return true
    }

    fun decideAI(player: ZjhPlayer): ZjhAiDecision {
        val aggr = player.aiProfile?.aggr ?: 0.55
        if (!player.hasLooked) {
            val lookProb = when {
                roundNo == 1 -> 0.42
                roundNo == 2 -> 0.72
                else -> 0.92
            }
            if (rng.nextDouble() < lookProb) {
                return ZjhAiDecision("look", speech = "我先看看牌。")
            }
            // Blind play
            val raiseOpts = buildRaiseOptions(player)
            if (roundNo <= 2 && raiseOpts.isNotEmpty() && rng.nextDouble() < 0.28 * aggr) {
                return ZjhAiDecision("raise", stake = raiseOpts.first().stake, speech = "闷牌加注！")
            }
            return ZjhAiDecision("call", speech = "闷跟一手。")
        }

        // Already looked
        val eval = player.handEval ?: ZhajinhuaRules.evaluateZjhHand(player.cards)
        val active = activePlayers()
        val compareTargets = active.filter { it.seatIndex != player.seatIndex }.map { it.seatIndex }
        val canCompare = (roundNo >= 2 || active.size == 2) && compareTargets.isNotEmpty() && player.chips > 0
        val raiseOpts = buildRaiseOptions(player)
        val highCardRank = eval.tiebreakers.firstOrNull() ?: 0

        if (eval.rank >= 3) {
            // 金花 / 同花顺 / 豹子 -> aggressive!
            if (raiseOpts.isNotEmpty() && rng.nextDouble() < 0.65 + aggr * 0.25) {
                val pickIdx = if (eval.rank >= 4 && raiseOpts.size > 1) raiseOpts.size - 1 else min(1, raiseOpts.lastIndex)
                return ZjhAiDecision("raise", stake = raiseOpts[pickIdx].stake, speech = "牌硬，加注！")
            }
            if (canCompare && roundNo >= 4 && rng.nextDouble() < 0.35) {
                return ZjhAiDecision("compare", targetSeat = compareTargets[rng.nextInt(compareTargets.size)], speech = "来比个牌！")
            }
            return ZjhAiDecision("call", speech = "跟到底！")
        }

        if (eval.rank == 2 || (eval.rank == 1 && highCardRank >= 10)) {
            // 顺子 or 大对子 (10+)
            if (raiseOpts.isNotEmpty() && roundNo <= 3 && rng.nextDouble() < 0.35 * aggr) {
                return ZjhAiDecision("raise", stake = raiseOpts.first().stake, speech = "跟紧点，加注！")
            }
            if (canCompare && roundNo >= 3 && rng.nextDouble() < 0.45) {
                return ZjhAiDecision("compare", targetSeat = compareTargets[rng.nextInt(compareTargets.size)], speech = "比牌试试！")
            }
            return ZjhAiDecision("call", speech = "跟注。")
        }

        if (eval.rank == 1 || (eval.rank == 0 && highCardRank >= 13)) {
            // 小对子 or A/K 高牌
            if (canCompare && roundNo >= 2 && rng.nextDouble() < 0.42) {
                return ZjhAiDecision("compare", targetSeat = compareTargets[rng.nextInt(compareTargets.size)], speech = "开一张看看。")
            }
            if (currentStake > baseBet * 4 && rng.nextDouble() < 0.55) {
                return ZjhAiDecision("fold", speech = "注太高了，撤！")
            }
            return ZjhAiDecision("call", speech = "再跟一轮。")
        }

        // Weak high card
        if (eval.is235 && roundNo <= 2 && rng.nextDouble() < 0.25) {
            return ZjhAiDecision("call", speech = "留一手 235。")
        }
        val bluffChance = 0.08 * aggr
        if (roundNo == 1 && currentStake <= baseBet * 2 && rng.nextDouble() < bluffChance) {
            return ZjhAiDecision("call", speech = "偷看一轮。")
        }
        if (canCompare && roundNo >= 2 && currentStake <= baseBet * 2 && rng.nextDouble() < 0.2) {
            return ZjhAiDecision("compare", targetSeat = compareTargets[rng.nextInt(compareTargets.size)], speech = "搏一搏！")
        }
        return ZjhAiDecision("fold", speech = "牌太小，弃了。")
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
            val isSelf = p.playerId == viewerPlayerId
            val canSeeCards = (isSelf && p.hasLooked) || revealAll
            val cardsArr = JSONArray()
            if (!p.sittingOut && p.cards.isNotEmpty()) {
                if (canSeeCards) {
                    val ordered = p.handEval?.orderedCards ?: p.cards
                    for (c in ordered) cardsArr.put(c.toJson())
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

        val lastEventObj = JSONObject()
            .put("type", lastEventType)
            .put("gameType", "zhajinhua")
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
            .put("gameType", "zhajinhua")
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
                    .put("canFold", legal.canFold),
            )
    }
}
