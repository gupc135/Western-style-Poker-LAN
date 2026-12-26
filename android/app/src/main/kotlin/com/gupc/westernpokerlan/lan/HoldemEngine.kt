package com.gupc.westernpokerlan.lan

import java.security.SecureRandom
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class EngineException(val code: String, message: String) : RuntimeException(message)

data class Card(
    val suit: String,
    val color: String,
    val label: String,
    val value: Int,
)

data class HandEval(
    val category: Int,
    val name: String,
    val score: Long,
)

data class AiProfile(
    val name: String,
    val avatar: String,
    val tag: String,
    val tight: Double,
    val aggr: Double,
    val bluff: Double,
    val lines: Map<String, List<String>>,
)

data class LegalActions(
    val isMyTurn: Boolean = false,
    val canFold: Boolean = false,
    val canCheck: Boolean = false,
    val canCall: Boolean = false,
    val callAmount: Int = 0,
    val canRaise: Boolean = false,
    val minRaiseTo: Int = 0,
    val maxRaiseTo: Int = 0,
    val canAllIn: Boolean = false,
)

data class AiDecision(
    val action: String,
    val raiseTo: Int = 0,
    val speech: String = "",
)

data class EnginePlayerInput(
    val playerId: String,
    val seatIndex: Int,
    val nickname: String,
    val avatar: String = "🤠",
    val isAI: Boolean = false,
    val chips: Int = 1000,
    val aiProfile: AiProfile? = null,
)

class EnginePlayer(
    val playerId: String,
    val seatIndex: Int,
    val nickname: String,
    val avatar: String,
    val isAI: Boolean,
    val aiProfile: AiProfile?,
    var chips: Int,
) {
    var sittingOut: Boolean = false
    var leftTable: Boolean = false
    val cards: MutableList<Card> = mutableListOf()
    var bet: Int = 0
    var totalBet: Int = 0
    var folded: Boolean = false
    var allIn: Boolean = false
    var acted: Boolean = false
    var raiseLocked: Boolean = false
    var actionText: String = ""
    var handName: String = ""
    var winner: Boolean = false
    var wonAmount: Int = 0
    var bubble: String = ""
}

object PokerEvaluator {
    private val SUITS = listOf(
        "♠" to "black",
        "♥" to "red",
        "♦" to "red",
        "♣" to "black",
    )

    private val RANKS = listOf(
        "2" to 2, "3" to 3, "4" to 4, "5" to 5, "6" to 6, "7" to 7, "8" to 8,
        "9" to 9, "10" to 10, "J" to 11, "Q" to 12, "K" to 13, "A" to 14,
    )

    private val CATEGORIES = listOf(
        "高牌", "一对", "两对", "三条", "顺子", "同花", "葫芦", "四条", "同花顺", "皇家同花顺"
    )

    private val secureRandom = SecureRandom()

    fun createDeck(): MutableList<Card> {
        val deck = mutableListOf<Card>()
        for ((suit, color) in SUITS) {
            for ((label, value) in RANKS) {
                deck.add(Card(suit, color, label, value))
            }
        }
        for (i in deck.size - 1 downTo 1) {
            val j = secureRandom.nextInt(i + 1)
            val tmp = deck[i]
            deck[i] = deck[j]
            deck[j] = tmp
        }
        return deck
    }

    fun evaluate5(cards: List<Card>): HandEval {
        val values = IntArray(5)
        val counts = IntArray(15)
        var isFlush = true
        val suit0 = cards[0].suit

        for (i in 0 until 5) {
            val c = cards[i]
            values[i] = c.value
            counts[c.value]++
            if (c.suit != suit0) isFlush = false
        }

        for (i in 1 until 5) {
            val v = values[i]
            var j = i - 1
            while (j >= 0 && values[j] < v) {
                values[j + 1] = values[j]
                j--
            }
            values[j + 1] = v
        }

        val groups = mutableListOf<Pair<Int, Int>>()
        for (v in 14 downTo 2) {
            if (counts[v] > 0) groups.add(v to counts[v])
        }
        groups.sortWith(compareByDescending<Pair<Int, Int>> { it.second }.thenByDescending { it.first })

        var isStraight = false
        var straightHigh = 0
        if (groups.size == 5) {
            if (values[0] - values[4] == 4) {
                isStraight = true
                straightHigh = values[0]
            } else if (values[0] == 14 && values[1] == 5 && values[2] == 4 && values[3] == 3 && values[4] == 2) {
                isStraight = true
                straightHigh = 5
            }
        }

        val category: Int
        val score: Long
        val base = 10_000_000_000L
        if (isStraight && isFlush) {
            category = if (straightHigh == 14) 9 else 8
            score = category * base + straightHigh * 50625L
        } else if (groups[0].second == 4) {
            category = 7
            score = category * base + groups[0].first * 50625L + groups[1].first * 3375L
        } else if (groups[0].second == 3 && groups[1].second == 2) {
            category = 6
            score = category * base + groups[0].first * 50625L + groups[1].first * 3375L
        } else if (isFlush) {
            category = 5
            score = category * base + values[0] * 50625L + values[1] * 3375L + values[2] * 225L + values[3] * 15L + values[4]
        } else if (isStraight) {
            category = 4
            score = category * base + straightHigh * 50625L
        } else if (groups[0].second == 3) {
            category = 3
            score = category * base + groups[0].first * 50625L + groups[1].first * 3375L + groups[2].first * 225L
        } else if (groups[0].second == 2 && groups[1].second == 2) {
            category = 2
            score = category * base + groups[0].first * 50625L + groups[1].first * 3375L + groups[2].first * 225L
        } else if (groups[0].second == 2) {
            category = 1
            score = category * base + groups[0].first * 50625L + groups[1].first * 3375L + groups[2].first * 225L + groups[3].first * 15L
        } else {
            category = 0
            score = values[0] * 50625L + values[1] * 3375L + values[2] * 225L + values[3] * 15L + values[4]
        }

        return HandEval(category, CATEGORIES[category], score)
    }

    fun evaluateBest(cards: List<Card>): HandEval? {
        if (cards.size < 5) return null
        if (cards.size == 5) return evaluate5(cards)
        var best: HandEval? = null
        val n = cards.size
        val combo = ArrayList<Card>(5)
        for (i in 0 until 5) combo.add(cards[i])
        for (a in 0 until n - 4) {
            for (b in a + 1 until n - 3) {
                for (c in b + 1 until n - 2) {
                    for (d in c + 1 until n - 1) {
                        for (e in d + 1 until n) {
                            combo[0] = cards[a]
                            combo[1] = cards[b]
                            combo[2] = cards[c]
                            combo[3] = cards[d]
                            combo[4] = cards[e]
                            val ev = evaluate5(combo)
                            if (best == null || ev.score > best.score) best = ev
                        }
                    }
                }
            }
        }
        return best
    }

    fun preflopStrength(cards: List<Card>): Double {
        if (cards.size < 2) return 0.3
        val hi = max(cards[0].value, cards[1].value)
        val lo = min(cards[0].value, cards[1].value)
        if (hi == lo) return min(0.99, 0.52 + (hi - 2) * 0.038)
        var s = (hi + lo) / 28.0
        if (hi == 14) s += 0.14 else if (hi == 13) s += 0.08 else if (hi == 12) s += 0.05
        if (cards[0].suit == cards[1].suit) s += 0.06
        val gap = hi - lo
        if (gap == 1) s += 0.05 else if (gap == 2) s += 0.025 else if (gap >= 5) s -= 0.06
        return s.coerceIn(0.08, 0.92)
    }
}

object PokerAi {
    val ROSTER: List<AiProfile> = listOf(
        AiProfile("独眼杰克", "🤠", "LOOSE", 0.36, 0.72, 0.28, mapOf(
            "fold" to listOf("牌太烂，留着子弹下一局再打。"),
            "check" to listOf("过牌，子弹先上膛。"),
            "call" to listOf("这点筹码也想吓住独眼龙？跟了！"),
            "callAllin" to listOf("动不动就全下？老子今天专门治你，接了！", "吓唬谁呢！独眼龙跟到底，亮牌！"),
            "raise" to listOf("把筹码推出来，这才叫西部扑克！"),
            "allin" to listOf("全下！要么带走金子，要么留下靴子！"),
        )),
        AiProfile("神枪手艾琳", "🎯", "TIGHT", 0.66, 0.56, 0.12, mapOf(
            "fold" to listOf("赔率不对，没必要浪费子弹。"),
            "check" to listOf("过牌，观察一下局势。"),
            "call" to listOf("在我的射程之内，跟注。"),
            "callAllin" to listOf("你推得太急了——破绽已露，我接全下。"),
            "raise" to listOf("瞄准好了——加注。"),
            "allin" to listOf("一击毙命，全下。"),
        )),
        AiProfile("醉汉比利", "🥃", "CALLING", 0.28, 0.32, 0.16, mapOf(
            "fold" to listOf("嗝……这牌看得我头晕，算了。"),
            "check" to listOf("嗝，过牌过牌，再来一口波本。"),
            "call" to listOf("嘿嘿，我就喜欢看翻牌，跟了！"),
            "callAllin" to listOf("嗝！全下才够劲！比利陪你干了这杯！"),
            "raise" to listOf("嗝！今天手气发热，加一点！"),
            "allin" to listOf("管他呢！全部推进去！"),
        )),
        AiProfile("魔术师老K", "🎭", "TRICKY", 0.52, 0.78, 0.34, mapOf(
            "fold" to listOf("戏法还没准备好，这幕先跳过。"),
            "check" to listOf("猜猜我手里藏着哪张牌？过牌。"),
            "call" to listOf("你的表情出卖了你，我跟注。"),
            "callAllin" to listOf("拙劣的恐吓把戏——我接全下，揭晓谜底吧！"),
            "raise" to listOf("注意看我的手指——加注！"),
            "allin" to listOf("压轴大戏——全下！"),
        )),
        AiProfile("淘金客汉克", "⛏️", "ROCK", 0.72, 0.42, 0.08, mapOf(
            "fold" to listOf("全是沙子，淘不到金子，丢了。"),
            "check" to listOf("先蹲在矿坑边看看风向，过牌。"),
            "call" to listOf("有点金砂的影子，跟注看看。"),
            "callAllin" to listOf("老汉克手里的可是纯金，这把全下我接定了！"),
            "raise" to listOf("挖到硬货了！加注！"),
            "allin" to listOf("狗头金到手！老汉克全压了！"),
        )),
        AiProfile("警长怀亚特", "⭐", "BALANCED", 0.56, 0.62, 0.20, mapOf(
            "fold" to listOf("警徽告诉我这局该收手了。"),
            "check" to listOf("保持警惕，过牌。"),
            "call" to listOf("我奉陪到底，跟注。"),
            "callAllin" to listOf("狂徒，虚张声势到此为止——接你全下！"),
            "raise" to listOf("这里我说了算，加注！"),
            "allin" to listOf("以法律之名——全下！"),
        )),
        AiProfile("神父摩西", "⛪", "PREACHER", 0.64, 0.36, 0.09, mapOf(
            "fold" to listOf("主说贪婪是罪，这手牌我放下。"),
            "check" to listOf("静候天意，过牌。"),
            "call" to listOf("经书上说要有耐心，跟了。"),
            "callAllin" to listOf("傲慢必遭惩戒，我接下你的全下。"),
            "raise" to listOf("天意站在我这边——加注！"),
            "allin" to listOf("将一切交托于天命——全下！"),
        )),
        AiProfile("红皇后凯特", "💃", "MADAM", 0.44, 0.74, 0.26, mapOf(
            "fold" to listOf("哎呀，这牌可配不上我的红丝绒裙。"),
            "check" to listOf("女士优先，先看看戏，过牌。"),
            "call" to listOf("想从我沙龙里赢钱？没那么容易，跟了！"),
            "callAllin" to listOf("哟，这么急着全下？姐姐今天就接你的招！"),
            "raise" to listOf("把金币再堆高一点，这才够刺激嘛！"),
            "allin" to listOf("玩就玩个大的，老娘全压了！"),
        )),
        AiProfile("利维亚的杰洛特", "🐺", "MONTE_CARLO", 0.55, 0.65, 0.15, mapOf(
            "fold" to listOf("风在嚎……这手牌不值得拔剑，我撤。"),
            "check" to listOf("冥想片刻，看看下一张牌。"),
            "call" to listOf("赔率勉强过得去，跟注。"),
            "callAllin" to listOf("徽章在颤动……你在虚张声势，我接全下。"),
            "raise" to listOf("算清楚胜率了——加注。"),
            "allin" to listOf("剑已出鞘，全下！"),
        )),
        AiProfile("新维加斯的邮差", "🎰", "MONTE_CARLO", 0.45, 0.78, 0.28, mapOf(
            "fold" to listOf("连哔哔小子都提示胜率太低，弃牌。"),
            "check" to listOf("我在等幸运10点生效，先过牌。"),
            "call" to listOf("赌一把废土的运气，跟了！"),
            "callAllin" to listOf("天天梭哈是吧？V.A.T.S. 锁定抓鸡，全接！"),
            "raise" to listOf("V.A.T.S. 瞄准弱点，加注！"),
            "allin" to listOf("把瓶盖全推出来，全下！"),
        )),
        AiProfile("桐生一马", "🐉", "MONTE_CARLO", 0.58, 0.72, 0.04, mapOf(
            "fold" to listOf("没胜算的架，没必要硬撑，我退一步。"),
            "check" to listOf("不动如山，静观其变。"),
            "call" to listOf("既然坐上了这张牌桌，就没有退缩的道理，跟了！"),
            "callAllin" to listOf("用全下试探我？堂岛之龙绝不退缩，接下了！"),
            "raise" to listOf("堂堂正正一决胜负——加注！"),
            "allin" to listOf("赌上背上的刺青——全下！"),
        )),
    )

    private val rng = java.util.Random()

    private fun preflopHeadsUpEquity(cards: List<Card>): Double {
        if (cards.size < 2) return 0.35
        val hi = max(cards[0].value, cards[1].value)
        val lo = min(cards[0].value, cards[1].value)
        if (hi == lo) {
            val pairEq = doubleArrayOf(
                0.0, 0.0, 0.50, 0.54, 0.57, 0.60, 0.63, 0.66, 0.69, 0.72, 0.75, 0.775, 0.80, 0.825, 0.852
            )
            return pairEq.getOrElse(hi) { 0.55 }
        }
        var eq = 0.205 + hi * 0.02 + lo * 0.01
        if (hi == 14) eq += 0.025 else if (hi == 13) eq += 0.01
        if (cards[0].suit == cards[1].suit) eq += 0.025
        val gap = hi - lo
        if (gap == 1 && lo >= 7) eq += 0.015
        else if (gap == 2 && lo >= 8) eq += 0.008
        else if (gap >= 5 && hi < 13) eq -= 0.02
        return eq.coerceIn(0.32, 0.685)
    }

    private data class PostflopEval(
        val strength: Double,
        val made: Double,
        val drawBonus: Double,
        val scaryBoard: Boolean,
        val category: Int,
    )

    private fun detailedPostflop(cards: List<Card>, board: List<Card>, oppCount: Int): PostflopEval {
        val all = cards + board
        val ev = PokerEvaluator.evaluateBest(all) ?: return PostflopEval(0.35, 0.35, 0.0, false, 0)
        val boardRanks = board.map { it.value }.distinct().sortedDescending()
        val boardTop = boardRanks.getOrElse(0) { 0 }
        val boardSecond = boardRanks.getOrElse(1) { 0 }
        val holeRanks = cards.map { it.value }.sortedDescending()
        val pocket = holeRanks.size >= 2 && holeRanks[0] == holeRanks[1]
        fun holeUses(v: Int): Boolean = cards.any { it.value == v }
        fun kickNorm(v: Int): Double = ((v - 2) / 12.0).coerceIn(0.0, 1.0)

        val suitBoard = board.groupingBy { it.suit }.eachCount()
        val scaryBoard = (suitBoard.values.maxOrNull() ?: 0) >= 4

        val groups = all.groupingBy { it.value }.eachCount()
            .entries.sortedWith(compareByDescending<Map.Entry<Int, Int>> { it.value }.thenByDescending { it.key })
        val pairRank = if (groups.isNotEmpty() && groups[0].value >= 2) groups[0].key else 0

        val cat = ev.category
        val made = when {
            cat >= 7 -> 0.98
            cat == 6 -> 0.95
            cat == 5 -> 0.92
            cat == 4 -> 0.89
            cat == 3 -> when {
                pocket && holeRanks[0] == groups[0].key -> 0.91
                holeUses(groups[0].key) -> 0.87
                else -> 0.82
            }
            cat == 2 -> {
                val u1 = holeUses(groups[0].key)
                val u2 = holeUses(groups[1].key)
                when {
                    u1 && u2 -> 0.81
                    u1 || u2 -> 0.76
                    else -> 0.36 + kickNorm(holeRanks[0]) * 0.08
                }
            }
            cat == 1 -> when {
                pocket -> if (pairRank > boardTop) min(0.84, 0.72 + (pairRank - boardTop) * 0.015) else 0.48 + kickNorm(pairRank) * 0.08
                !holeUses(pairRank) -> 0.16 + holeRanks.count { it > boardTop } * 0.07
                else -> {
                    val kicker = cards.firstOrNull { it.value != pairRank }?.value ?: holeRanks[0]
                    when (pairRank) {
                        boardTop -> 0.62 + kickNorm(kicker) * 0.11
                        boardSecond -> 0.48 + kickNorm(kicker) * 0.06
                        else -> 0.40 + kickNorm(kicker) * 0.05
                    }
                }
            }
            else -> 0.12 + holeRanks.count { it > boardTop } * 0.08
        }

        var drawBonus = 0.0
        if (board.size < 5 && cat < 5) {
            val suitAll = all.groupingBy { it.suit }.eachCount()
            if (suitAll.any { (s, cnt) -> cnt == 4 && cards.any { it.suit == s } }) {
                drawBonus += if (board.size == 3) 0.18 else 0.12
            }
            val uniq = all.map { it.value }.toMutableSet()
            if (14 in uniq) uniq.add(1)
            val sorted = uniq.sorted()
            var oesd = false
            for (i in 0 until sorted.size - 3) {
                if (sorted[i + 3] - sorted[i] == 3 && sorted[i] > 1 && sorted[i + 3] < 14) {
                    oesd = true
                    break
                }
            }
            if (oesd && cat < 4) drawBonus += if (board.size == 3) 0.14 else 0.09
        }

        val multiwayPenalty = max(0, oppCount - 1) * 0.025
        val strength = (made + drawBonus * (1.0 - made * 0.45) - multiwayPenalty).coerceIn(0.08, 0.99)
        return PostflopEval(strength, made, drawBonus, scaryBoard, cat)
    }

    private fun aggressorManiacLevel(engine: HoldemEngine, toCall: Int, priorPot: Int, facingAllIn: Boolean): Double {
        val bb = max(1, engine.bigBlind)
        val isOverbetShove = facingAllIn && toCall > max(bb * 6, (priorPot * 2.0).roundToInt())
        val stat = engine.lastAggressorId?.let { engine.opponentStats[it] }
        var maniac = 0.0
        if (stat != null && stat.hands > 0 && stat.allIns >= 2) {
            val denom = max(2.0, stat.hands.toDouble())
            val rate = (stat.preflopAllIns * 1.15 + stat.allIns * 0.75 + stat.overbets * 0.3) / denom
            maniac = ((rate - 0.35) * 0.9).coerceIn(0.0, 1.0)
            if (stat.allIns >= 2 && stat.allIns.toDouble() / max(2, stat.hands) >= 0.5) {
                maniac = max(maniac, 0.55)
            }
            if (stat.allIns >= 3 && stat.allIns.toDouble() / max(2, stat.hands) >= 0.55) {
                maniac = max(maniac, 0.85)
            }
        }
        if (isOverbetShove) {
            val instant = if (engine.board.size < 3 && toCall >= bb * 15) 0.16 else 0.14
            maniac = min(1.0, maniac + instant)
        }
        return maniac
    }

    fun decide(engine: HoldemEngine, ai: EnginePlayer, legal: LegalActions): AiDecision {
        val profile = ai.aiProfile ?: ROSTER[0]
        val aliveOthers = engine.players.filter { !it.sittingOut && !it.folded && it.playerId != ai.playerId }
        val oppCount = max(1, aliveOthers.size)
        val bb = max(1, engine.bigBlind)

        val toCall = legal.callAmount
        val priorPot = max(bb, engine.pot - toCall)
        val potOdds = if (toCall > 0) toCall.toDouble() / max(1, engine.pot + toCall) else 0.0
        val facingAllIn = !legal.canCheck && (
            toCall >= (ai.chips * 0.72).roundToInt() ||
                (aliveOthers.any { it.allIn } && toCall >= bb * 6) ||
                toCall >= bb * 14
            )
        val maniac = aggressorManiacLevel(engine, toCall, priorPot, facingAllIn)

        fun raiseTarget(mult: Double): Int {
            val desired = (((engine.currentBet + max(bb.toDouble(), engine.pot * mult)) / 10.0).roundToInt() * 10)
            return desired.coerceIn(legal.minRaiseTo, legal.maxRaiseTo)
        }

        var action = "fold"
        var raiseTo = 0
        var calledAllIn = false

        if (facingAllIn) {
            val committedOpps = max(1, aliveOthers.count { it.allIn || it.bet >= (engine.currentBet * 0.8).roundToInt() })
            val extraCallerPenalty = max(0, committedOpps - 1) * 0.035
            val shortStackDiscount = if (potOdds < 0.36) (0.36 - potOdds) * 0.42 else 0.0

            if (engine.board.size < 3) {
                val huEq = preflopHeadsUpEquity(ai.cards)
                val baseNeed = 0.645 + (profile.tight - 0.5) * 0.18
                val need = max(0.50, baseNeed - maniac * 0.105 - shortStackDiscount + extraCallerPenalty)
                if (huEq + (rng.nextDouble() - 0.5) * 0.035 >= need) {
                    action = if (legal.canCall) "call" else "allin"
                    calledAllIn = true
                } else {
                    action = "fold"
                }
            } else {
                val pf = detailedPostflop(ai.cards, engine.board, committedOpps)
                val scaryPenalty = if (pf.scaryBoard && pf.category <= 3) 0.09 else 0.0
                val baseNeed = 0.61 + (profile.tight - 0.5) * 0.15 + scaryPenalty
                val need = max(0.44, baseNeed - maniac * 0.15 - shortStackDiscount + extraCallerPenalty)
                if (pf.strength + (rng.nextDouble() - 0.5) * 0.04 >= need) {
                    action = if (legal.canCall) "call" else "allin"
                    calledAllIn = true
                } else {
                    action = "fold"
                }
            }
        } else {
            val strength = if (engine.board.size < 3) {
                PokerEvaluator.preflopStrength(ai.cards)
            } else {
                detailedPostflop(ai.cards, engine.board, oppCount).strength
            }
            val eff = (strength + (rng.nextDouble() - 0.5) * 0.09).coerceIn(0.05, 0.99)

            if (legal.canCheck) {
                if (legal.canRaise && eff > 0.61 + (1.0 - profile.aggr) * 0.17) {
                    action = "raise"
                    raiseTo = raiseTarget(0.55)
                } else if (legal.canRaise && rng.nextDouble() < profile.bluff * 0.35) {
                    action = "raise"
                    raiseTo = raiseTarget(0.4)
                } else {
                    action = "check"
                }
            } else {
                val callTh = max(0.18, potOdds + (profile.tight - 0.5) * 0.2 - maniac * 0.1)
                val raiseTh = 0.72 + (1.0 - profile.aggr) * 0.14
                if (legal.canRaise && eff >= raiseTh) {
                    if (eff > 0.91 && ai.chips <= engine.pot * 1.5 && legal.canAllIn) {
                        action = "allin"
                    } else {
                        action = "raise"
                        raiseTo = raiseTarget(0.65)
                    }
                } else if (legal.canCall && eff >= callTh) {
                    action = "call"
                } else if (legal.canRaise && toCall <= bb * 4 && rng.nextDouble() < profile.bluff * 0.25) {
                    action = "raise"
                    raiseTo = raiseTarget(0.5)
                } else if (legal.canCall && toCall <= bb && eff > 0.22) {
                    action = "call"
                } else {
                    action = "fold"
                }
            }
        }

        if (action == "raise" && !legal.canRaise) {
            action = if (legal.canCall) "call" else "check"
            raiseTo = 0
        }
        if (action == "allin" && !legal.canAllIn) {
            action = if (legal.canCall) "call" else "check"
        }
        if (action == "call" && !legal.canCall) {
            action = if (legal.canCheck) "check" else "fold"
        }
        if (action == "check" && !legal.canCheck) {
            action = "fold"
        }

        val speechKey = if (calledAllIn && !profile.lines["callAllin"].isNullOrEmpty()) "callAllin" else action
        val pool = profile.lines[speechKey].orEmpty()
        val prob = if (calledAllIn) 0.82 else 0.32
        val speech = if (pool.isNotEmpty() && rng.nextDouble() < prob) pool[rng.nextInt(pool.size)] else ""
        return AiDecision(action, raiseTo, speech)
    }
}

data class SidePotResolution(
    val payouts: Map<String, Int>,
    val distributed: Int,
)

object SidePotResolver {
    private class Tier(var amount: Int, val eligible: List<EnginePlayer>)

    fun resolve(
        players: List<EnginePlayer>,
        evalMap: Map<String, HandEval>,
        dealerSeatIndex: Int,
        expectedPot: Int,
    ): SidePotResolution {
        val levels = players.filter { it.totalBet > 0 }.map { it.totalBet }.distinct().sorted()
        var prev = 0
        val tiers = mutableListOf<Tier>()
        var dead = 0

        for (lv in levels) {
            val slice = lv - prev
            prev = lv
            if (slice <= 0) continue
            val contributors = players.filter { it.totalBet >= lv }
            val amount = slice * contributors.size
            val eligible = contributors.filter { !it.folded }
            if (eligible.isEmpty()) {
                dead += amount
            } else {
                tiers.add(Tier(amount, eligible))
            }
        }

        if (dead > 0) {
            if (tiers.isNotEmpty()) {
                tiers.last().amount += dead
            } else {
                tiers.add(Tier(dead, players.filter { !it.folded }))
            }
        }

        // v2.0 契约：非连续座位尾差顺时针排序，使用非负取模 ((diff % span) + span) % span
        val maxSeat = max(dealerSeatIndex, players.maxOfOrNull { it.seatIndex } ?: 0)
        val span = max(1, maxSeat + 1)
        fun oddRank(seatIndex: Int): Int {
            val diff = seatIndex - dealerSeatIndex
            val mod = ((diff % span) + span) % span
            return if (mod == 0) span else mod
        }

        val payouts = linkedMapOf<String, Int>()
        for (tier in tiers) {
            if (tier.eligible.isEmpty()) continue
            var bestScore = -1L
            for (p in tier.eligible) {
                val sc = evalMap[p.playerId]?.score ?: -1L
                if (sc > bestScore) bestScore = sc
            }
            val winners = tier.eligible
                .filter { (evalMap[it.playerId]?.score ?: -1L) == bestScore }
                .sortedBy { oddRank(it.seatIndex) }

            if (winners.isEmpty()) continue
            val share = tier.amount / winners.size
            var rem = tier.amount - share * winners.size
            for (w in winners) {
                val bonus = if (rem > 0) 1 else 0
                if (rem > 0) rem -= 1
                payouts[w.playerId] = (payouts[w.playerId] ?: 0) + share + bonus
            }
        }

        val distributed = payouts.values.sum()
        if (distributed != expectedPot) {
            throw IllegalStateException("[SidePot] 资金不守恒: distributed=$distributed, expectedPot=$expectedPot")
        }
        return SidePotResolution(payouts, distributed)
    }
}

class HoldemEngine(
    val smallBlind: Int = 10,
    val bigBlind: Int = 20,
    val startingChips: Int = 1000,
    playerInputs: List<EnginePlayerInput>,
) {
    val players: List<EnginePlayer>
    var handNo: Int = 0
    var phase: String = "idle"
    var pot: Int = 0
    var currentBet: Int = 0
    var minRaise: Int = bigBlind
    var dealerSeat: Int = -1
    var sbSeat: Int = -1
    var bbSeat: Int = -1
    var turnSeat: Int = -1
    var revealAll: Boolean = false
    var runout: Boolean = false
    var message: String = "等待房主开始牌局"
    var lastEventType: String = ""
    var lastWinnerIds: List<String> = emptyList()
    var lastAggressorId: String? = null
    val opponentStats: MutableMap<String, OpponentStat> = mutableMapOf()

    data class OpponentStat(
        var hands: Int = 0,
        var allIns: Int = 0,
        var preflopAllIns: Int = 0,
        var overbets: Int = 0,
    )

    private var deck: MutableList<Card> = mutableListOf()
    val board: MutableList<Card> = mutableListOf()

    init {
        if (playerInputs.size < 2) throw EngineException("INVALID_PLAYERS", "至少需要 2 名玩家")
        if (playerInputs.size > 8) throw EngineException("TOO_MANY_PLAYERS", "单桌最多 8 名玩家")
        players = playerInputs.sortedBy { it.seatIndex }.map {
            EnginePlayer(it.playerId, it.seatIndex, it.nickname, it.avatar, it.isAI, it.aiProfile, max(0, it.chips))
        }
    }

    private fun money(n: Int): String = "$" + max(0, n)

    fun getPlayerById(id: String): EnginePlayer? = players.firstOrNull { it.playerId == id }
    fun getPlayerBySeat(seat: Int): EnginePlayer? = players.firstOrNull { it.seatIndex == seat }
    private fun inHandPlayers(): List<EnginePlayer> = players.filter { !it.sittingOut || it.totalBet > 0 }
    private fun activePlayers(): List<EnginePlayer> = players.filter { !it.sittingOut && !it.folded }
    private fun canAct(p: EnginePlayer): Boolean = !p.sittingOut && !p.folded && !p.allIn && p.chips > 0

    private fun nextSeatMatching(fromSeat: Int, pred: (EnginePlayer) -> Boolean): Int {
        val n = players.size
        if (n == 0) return -1
        var startPos = players.indexOfFirst { it.seatIndex == fromSeat }
        if (startPos < 0) {
            // 当 fromSeat 已不在列表时，找第一个 seatIndex > fromSeat 的前驱位置
            val nextIdx = players.indexOfFirst { it.seatIndex > fromSeat }
            startPos = if (nextIdx >= 0) nextIdx - 1 else n - 1
        }
        for (step in 1..n) {
            val idx = (startPos + step) % n
            if (pred(players[idx])) return players[idx].seatIndex
        }
        return -1
    }

    private fun commitChips(p: EnginePlayer, amount: Int): Int {
        val actual = min(p.chips, max(0, amount))
        p.chips -= actual
        p.bet += actual
        p.totalBet += actual
        pot += actual
        if (p.chips == 0) p.allIn = true
        return actual
    }

    /**
     * v2.0 契约：局间补码采用累加模式，不吞没剩余零钱
     */
    fun rebuyPlayer(playerId: String, amount: Int = startingChips): EnginePlayer {
        val p = getPlayerById(playerId) ?: throw EngineException("PLAYER_NOT_FOUND", "玩家不在牌桌中")
        if (p.leftTable) throw EngineException("PLAYER_LEFT", "该玩家已离开牌桌")
        if (phase != "idle" && phase != "ended") throw EngineException("HAND_IN_PROGRESS", "本局结束后方可补码")
        if (p.chips >= bigBlind) throw EngineException("CHIPS_SUFFICIENT", "筹码仍充足，无需补码")
        val added = max(bigBlind * 5, amount)
        p.chips += added
        p.sittingOut = false
        return p
    }

    /**
     * v2.0 契约：局中离场防死锁。将离场玩家标记为 folded + sittingOut + leftTable，
     * 若正值其回合或触发轮次结束/仅剩 1 人，立即推进或结算本局。
     */
    fun markPlayerLeft(playerId: String): Boolean {
        val p = getPlayerById(playerId) ?: return false
        if (p.leftTable && p.sittingOut && p.folded) return false

        val wasTurn = p.seatIndex == turnSeat
        p.leftTable = true
        p.sittingOut = true
        p.folded = true
        p.acted = true
        p.actionText = "已离桌"

        if (phase !in ACTIVE_PHASES) {
            return true
        }

        lastEventType = "player_left"
        val alive = activePlayers()
        if (alive.size == 1) {
            runout = false
            finishByFold(alive[0])
            return true
        }
        if (alive.isEmpty()) {
            runout = false
            turnSeat = -1
            phase = "ended"
            lastEventType = "hand_ended"
            message = "所有玩家均已离桌，牌局结束"
            return true
        }

        if (runout) {
            return true
        }

        if (isBettingRoundDone()) {
            advanceStreet()
            return true
        }

        if (wasTurn) {
            val next = nextSeatMatching(p.seatIndex) { canAct(it) }
            if (next < 0) {
                advanceStreet()
            } else {
                turnSeat = next
            }
        }
        return true
    }

    fun startHand() {
        if (phase != "idle" && phase != "ended") throw EngineException("HAND_IN_PROGRESS", "当前牌局尚未结束")
        for (p in players) {
            if (p.leftTable) {
                p.sittingOut = true
            } else {
                if (p.isAI && p.chips < bigBlind) p.chips = startingChips
                p.sittingOut = p.chips <= 0
            }
        }
        val eligible = players.filter { !it.sittingOut }
        if (eligible.size < 2) throw EngineException("NOT_ENOUGH_PLAYERS", "至少需要 2 名持有筹码的玩家")

        dealerSeat = if (handNo == 0 || dealerSeat < 0) {
            eligible[0].seatIndex
        } else {
            nextSeatMatching(dealerSeat) { !it.sittingOut }
        }

        handNo += 1
        deck = PokerEvaluator.createDeck()
        board.clear()
        pot = 0
        revealAll = false
        runout = false
        minRaise = bigBlind
        turnSeat = -1
        lastWinnerIds = emptyList()
        lastAggressorId = null
        for (p in eligible) {
            opponentStats.getOrPut(p.playerId) { OpponentStat() }.hands += 1
        }

        for (p in players) {
            p.cards.clear()
            p.bet = 0
            p.totalBet = 0
            p.folded = p.sittingOut
            p.allIn = false
            p.acted = false
            p.raiseLocked = false
            p.actionText = when {
                p.leftTable -> "已离桌"
                p.sittingOut -> "观战/筹码耗尽"
                else -> ""
            }
            p.handName = ""
            p.winner = false
            p.wonAmount = 0
            p.bubble = ""
        }

        val isHeadsUp = eligible.size == 2
        sbSeat = if (isHeadsUp) dealerSeat else nextSeatMatching(dealerSeat) { !it.sittingOut }
        bbSeat = nextSeatMatching(sbSeat) { !it.sittingOut }

        val sbP = getPlayerBySeat(sbSeat)!!
        val bbP = getPlayerBySeat(bbSeat)!!
        val sbPaid = commitChips(sbP, smallBlind)
        sbP.actionText = if (sbP.allIn) "全下小盲 ${money(sbPaid)}" else "小盲 ${money(sbPaid)}"
        val bbPaid = commitChips(bbP, bigBlind)
        bbP.actionText = if (bbP.allIn) "全下大盲 ${money(bbPaid)}" else "大盲 ${money(bbPaid)}"

        // v2.0 契约：短大盲时保留完整大盲额作为当前下注基线
        currentBet = maxOf(bigBlind, sbPaid, bbPaid)

        val dealOrder = mutableListOf<EnginePlayer>()
        var cursor = dealerSeat
        repeat(eligible.size) {
            cursor = nextSeatMatching(cursor) { !it.sittingOut }
            dealOrder.add(getPlayerBySeat(cursor)!!)
        }
        repeat(2) {
            for (p in dealOrder) {
                p.cards.add(deck.removeAt(deck.lastIndex))
            }
        }

        phase = "preflop"
        lastEventType = "hand_started"

        val actors = activePlayers().filter { canAct(it) }
        val maxBlindPaid = max(sbPaid, bbPaid)
        if (actors.isEmpty() || (actors.size == 1 && actors[0].bet >= maxBlindPaid)) {
            beginRunout("第 $handNo 局 · 大小盲全下亮牌，等待发公共牌…")
            return
        }

        turnSeat = if (isHeadsUp) {
            if (canAct(sbP)) sbSeat else nextSeatMatching(sbSeat) { canAct(it) }
        } else {
            nextSeatMatching(bbSeat) { canAct(it) }
        }
        message = "第 $handNo 局 · 翻牌前下注"
    }

    fun getLegalActions(playerId: String): LegalActions {
        if (phase !in ACTIVE_PHASES || runout) return LegalActions()
        val p = getPlayerById(playerId) ?: return LegalActions()
        if (p.seatIndex != turnSeat || !canAct(p)) return LegalActions()

        val toCall = max(0, currentBet - p.bet)
        val maxTotal = p.bet + p.chips
        val minRaiseTo = min(maxTotal, currentBet + minRaise)
        val canCheck = toCall == 0
        val canCall = toCall > 0
        val canRaise = !p.raiseLocked && p.chips > toCall && maxTotal > currentBet
        val canAllIn = p.chips > 0 && (!p.raiseLocked || p.chips <= toCall)

        return LegalActions(
            isMyTurn = true,
            canFold = true,
            canCheck = canCheck,
            canCall = canCall,
            callAmount = min(p.chips, toCall),
            canRaise = canRaise,
            minRaiseTo = if (canRaise) minRaiseTo else 0,
            maxRaiseTo = if (canRaise) maxTotal else 0,
            canAllIn = canAllIn,
        )
    }

    private fun isBettingRoundDone(): Boolean {
        val alive = activePlayers()
        if (alive.size <= 1) return true
        val actors = alive.filter { canAct(it) }
        if (actors.isEmpty()) return true
        if (actors.size == 1 && actors[0].bet >= currentBet) return true
        return actors.all { it.acted && it.bet == currentBet }
    }

    fun applyAction(
        playerId: String,
        action: String,
        raiseTo: Int = 0,
        speech: String = "",
        actionTextOverride: String? = null,
    ) {
        if (phase !in ACTIVE_PHASES || runout) {
            throw EngineException("INVALID_PHASE", "当前阶段不能执行牌局动作")
        }
        val p = getPlayerById(playerId) ?: throw EngineException("PLAYER_NOT_FOUND", "玩家不在牌桌中")
        if (p.seatIndex != turnSeat) throw EngineException("NOT_YOUR_TURN", "尚未轮到你行动")

        val legal = getLegalActions(playerId)
        val act = action.lowercase()
        val toCall = max(0, currentBet - p.bet)
        val prevBet = p.bet
        val prevCurrentBet = currentBet
        val prevPot = pot

        when (act) {
            "fold" -> {
                p.folded = true
                p.acted = true
                p.actionText = actionTextOverride ?: "弃牌"
            }
            "check" -> {
                if (!legal.canCheck) throw EngineException("CANNOT_CHECK", "需要跟注 ${money(toCall)}，不能过牌")
                p.acted = true
                p.actionText = actionTextOverride ?: "过牌"
            }
            "call" -> {
                if (!legal.canCall) throw EngineException("CANNOT_CALL", "当前无人加注，请直接过牌")
                val paid = commitChips(p, toCall)
                p.acted = true
                p.actionText = actionTextOverride ?: if (p.allIn) "全下 ${money(p.bet)}" else "跟注 ${money(paid)}"
            }
            "raise" -> {
                if (!legal.canRaise) throw EngineException("CANNOT_RAISE", "当前不能加注")
                val maxTotal = p.bet + p.chips
                val target = min(maxTotal, raiseTo)
                if (target < legal.minRaiseTo && target < maxTotal) {
                    throw EngineException("RAISE_TOO_SMALL", "加注目标至少为 ${money(legal.minRaiseTo)}")
                }
                val added = target - p.bet
                val diff = target - currentBet
                commitChips(p, added)
                val fullRaise = diff >= minRaise
                if (fullRaise) minRaise = diff
                currentBet = max(currentBet, p.bet)
                for (other in players) {
                    if (other.playerId != p.playerId && !other.sittingOut && !other.folded && !other.allIn) {
                        if (fullRaise) other.raiseLocked = false else if (other.acted) other.raiseLocked = true
                        other.acted = false
                    }
                }
                p.acted = true
                p.actionText = actionTextOverride ?: if (p.allIn) "全下 ${money(p.bet)}" else "加注到 ${money(p.bet)}"
            }
            "allin" -> {
                if (!legal.canAllIn) throw EngineException("CANNOT_ALLIN", "当前不能全下")
                val added = p.chips
                val target = p.bet + added
                val diff = target - currentBet
                commitChips(p, added)
                if (target > currentBet) {
                    val fullRaise = diff >= minRaise
                    if (fullRaise) minRaise = diff
                    currentBet = target
                    for (other in players) {
                        if (other.playerId != p.playerId && !other.sittingOut && !other.folded && !other.allIn) {
                            if (fullRaise) other.raiseLocked = false else if (other.acted) other.raiseLocked = true
                            other.acted = false
                        }
                    }
                }
                p.acted = true
                p.actionText = actionTextOverride ?: "全下 ${money(p.bet)}"
            }
            else -> throw EngineException("INVALID_ACTION", "不支持的动作: $action")
        }

        if (speech.isNotEmpty()) p.bubble = speech
        if (p.bet > prevCurrentBet) {
            lastAggressorId = p.playerId
            val addedChips = max(0, p.bet - prevBet)
            val stat = opponentStats.getOrPut(p.playerId) { OpponentStat(hands = max(1, handNo)) }
            if (p.allIn && addedChips > max(toCall, bigBlind * 3)) {
                stat.allIns += 1
                if (phase == "preflop") stat.preflopAllIns += 1
            }
            if (addedChips > max(bigBlind * 5, (prevPot * 1.8).roundToInt())) {
                stat.overbets += 1
            }
        }
        lastEventType = "player_action"

        val alive = activePlayers()
        if (alive.size <= 1) {
            finishByFold(alive[0])
            return
        }
        if (isBettingRoundDone()) {
            advanceStreet()
            return
        }
        turnSeat = nextSeatMatching(p.seatIndex) { canAct(it) }
    }

    private fun dealBoard(count: Int) {
        deck.removeAt(deck.lastIndex) // 烧牌
        repeat(count) {
            board.add(deck.removeAt(deck.lastIndex))
        }
    }

    private fun resetStreetBets() {
        for (p in players) {
            p.bet = 0
            p.acted = false
            p.raiseLocked = false
            if (!p.sittingOut && !p.folded && !p.allIn) p.actionText = ""
        }
        currentBet = 0
        minRaise = bigBlind
        lastAggressorId = null
    }

    private fun beginRunout(runoutMessage: String) {
        revealAll = true
        turnSeat = -1
        runout = true
        lastEventType = "runout_started"
        message = runoutMessage
    }

    /**
     * v2.0 契约：全下逐街步进（Flop -> Turn -> River -> Showdown）
     * @return true 表示仍需继续步进下一街或摊牌；false 表示跑马已结束
     */
    fun stepRunout(): Boolean {
        if (!runout || phase !in ACTIVE_PHASES) {
            runout = false
            return false
        }

        val alive = activePlayers()
        if (alive.size == 1) {
            runout = false
            finishByFold(alive[0])
            return false
        }
        if (alive.isEmpty()) {
            runout = false
            turnSeat = -1
            phase = "ended"
            return false
        }

        return when (phase) {
            "preflop" -> {
                phase = "flop"
                dealBoard(3)
                lastEventType = "runout_step"
                message = "第 $handNo 局 · 全下跑马 翻牌圈 FLOP"
                true
            }
            "flop" -> {
                phase = "turn"
                dealBoard(1)
                lastEventType = "runout_step"
                message = "第 $handNo 局 · 全下跑马 转牌圈 TURN"
                true
            }
            "turn" -> {
                phase = "river"
                dealBoard(1)
                lastEventType = "runout_step"
                message = "第 $handNo 局 · 全下跑马 河牌圈 RIVER"
                true
            }
            "river" -> {
                runout = false
                runShowdown()
                false
            }
            else -> {
                runout = false
                false
            }
        }
    }

    private fun advanceStreet() {
        resetStreetBets()
        val alive = activePlayers()
        if (alive.size <= 1) {
            finishByFold(alive[0])
            return
        }
        if (phase == "river") {
            runShowdown()
            return
        }

        val actors = alive.filter { canAct(it) }
        if (actors.size <= 1) {
            beginRunout("第 $handNo 局 · 全下亮牌！依次发公共牌…")
            return
        }

        when (phase) {
            "preflop" -> { phase = "flop"; dealBoard(3) }
            "flop" -> { phase = "turn"; dealBoard(1) }
            "turn" -> { phase = "river"; dealBoard(1) }
        }
        turnSeat = nextSeatMatching(dealerSeat) { canAct(it) }
        val streetName = when (phase) {
            "flop" -> "翻牌圈 FLOP"
            "turn" -> "转牌圈 TURN"
            "river" -> "河牌圈 RIVER"
            else -> ""
        }
        message = "第 $handNo 局 · $streetName"
    }

    private fun finishByFold(winner: EnginePlayer) {
        val won = pot
        winner.chips += won
        winner.winner = true
        winner.wonAmount = won
        winner.actionText = "赢得 ${money(won)}"
        pot = 0
        turnSeat = -1
        runout = false
        phase = "ended"
        lastEventType = "hand_ended"
        lastWinnerIds = listOf(winner.playerId)
        message = "其余玩家均已弃牌，${winner.nickname} 独揽底池 ${money(won)}！"
    }

    private fun runShowdown() {
        revealAll = true
        turnSeat = -1
        runout = false
        val alive = activePlayers()
        val evalMap = mutableMapOf<String, HandEval>()
        for (p in alive) {
            val ev = PokerEvaluator.evaluateBest(p.cards + board)
            if (ev != null) {
                evalMap[p.playerId] = ev
                p.handName = ev.name
            }
        }
        val res = SidePotResolver.resolve(inHandPlayers(), evalMap, dealerSeat, pot)
        val summary = mutableListOf<String>()
        val winners = mutableListOf<String>()
        for ((pid, amount) in res.payouts) {
            val p = getPlayerById(pid) ?: continue
            p.chips += amount
            p.winner = true
            p.wonAmount = amount
            p.actionText = "赢得 ${money(amount)}"
            summary.add("${p.nickname}（${p.handName}）+${money(amount)}")
            winners.add(pid)
        }
        pot = 0
        phase = "ended"
        lastEventType = "hand_ended"
        lastWinnerIds = winners
        message = "摊牌结算：${summary.joinToString(" · ")}"
    }

    fun getViewerHandName(viewerPlayerId: String): String {
        val v = getPlayerById(viewerPlayerId) ?: return ""
        if (v.sittingOut) return ""
        if (v.folded) return "已弃牌"
        if (v.cards.size + board.size >= 5) {
            return PokerEvaluator.evaluateBest(v.cards + board)?.name ?: ""
        }
        if (v.cards.size == 2) {
            return if (v.cards[0].value == v.cards[1].value) "口袋对子" else "起手底牌"
        }
        return ""
    }

    companion object {
        private val ACTIVE_PHASES = setOf("preflop", "flop", "turn", "river")
    }
}
