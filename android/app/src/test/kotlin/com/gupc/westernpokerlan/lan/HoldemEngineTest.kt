package com.gupc.westernpokerlan.lan

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class HoldemEngineTest {

    @Test
    fun goldenFixtureEvaluatorAndSidePotsMatchContract() {
        val fixtureFile = locateGoldenFixture()
        assertTrue(
            "未找到跨端共享夹具 shared/fixtures/poker-golden.json，当前工作目录: ${File(".").absolutePath}",
            fixtureFile.exists() && fixtureFile.isFile,
        )

        val root = SimpleJson.parse(fixtureFile.readText(Charsets.UTF_8)) as Map<*, *>

        // 1. 校验全部 evaluatorCases
        val evaluatorCases = root["evaluatorCases"] as List<*>
        assertTrue("evaluatorCases 不应为空", evaluatorCases.isNotEmpty())
        for (rawCase in evaluatorCases) {
            val c = rawCase as Map<*, *>
            val caseName = c["name"] as String
            val expectedCategory = (c["expectedCategory"] as Number).toInt()
            val expectedName = c["expectedName"] as String
            val cardsJson = c["cards"] as List<*>
            val cards = cardsJson.map { item ->
                val m = item as Map<*, *>
                Card(
                    suit = m["suit"] as String,
                    color = m["color"] as String,
                    label = m["label"] as String,
                    value = (m["value"] as Number).toInt(),
                )
            }
            val ev = PokerEvaluator.evaluateBest(cards)
            assertNotNull("[$caseName] evaluateBest 不应返回 null", ev)
            assertEquals("[$caseName] category 不匹配", expectedCategory, ev!!.category)
            assertEquals("[$caseName] hand name 不匹配", expectedName, ev.name)
        }

        // 2. 校验全部 sidePotCases
        val sidePotCases = root["sidePotCases"] as List<*>
        assertTrue("sidePotCases 不应为空", sidePotCases.isNotEmpty())
        for (rawCase in sidePotCases) {
            val c = rawCase as Map<*, *>
            val caseName = c["name"] as String
            val dealerSeatIndex = (c["dealerSeatIndex"] as Number).toInt()
            val expectedPot = (c["expectedPot"] as Number).toInt()
            val playersJson = c["players"] as List<*>
            val expectedPayoutsJson = c["expectedPayouts"] as Map<*, *>

            val players = mutableListOf<EnginePlayer>()
            val evalMap = mutableMapOf<String, HandEval>()
            for (rawP in playersJson) {
                val pm = rawP as Map<*, *>
                val pid = pm["playerId"] as String
                val seatIndex = (pm["seatIndex"] as Number).toInt()
                val totalBet = (pm["totalBet"] as Number).toInt()
                val folded = pm["folded"] as Boolean
                val score = (pm["score"] as Number).toLong()
                val ep = EnginePlayer(pid, seatIndex, pid, "🤠", false, null, 0).apply {
                    this.totalBet = totalBet
                    this.folded = folded
                }
                players.add(ep)
                if (!folded) {
                    evalMap[pid] = HandEval(0, "Test", score)
                }
            }

            val res = SidePotResolver.resolve(players, evalMap, dealerSeatIndex, expectedPot)
            assertEquals("[$caseName] 总派彩不守恒", expectedPot, res.distributed)
            assertEquals("[$caseName] 赢家数量不匹配", expectedPayoutsJson.size, res.payouts.size)
            for ((k, v) in expectedPayoutsJson) {
                val pid = k as String
                val expectedAmount = (v as Number).toInt()
                assertEquals("[$caseName] 玩家 $pid 派彩不匹配", expectedAmount, res.payouts[pid])
            }
        }
    }

    @Test
    fun headsUpBlindsAndStreetTurnOrder() {
        val engine = HoldemEngine(
            smallBlind = 10,
            bigBlind = 20,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "亚瑟", chips = 1000),
                EnginePlayerInput("p1", 1, "约翰", chips = 1000),
            ),
        )

        engine.startHand()
        assertEquals(0, engine.dealerSeat)
        assertEquals(0, engine.sbSeat)
        assertEquals(1, engine.bbSeat)
        assertEquals(0, engine.turnSeat)

        engine.applyAction("p0", "call")
        assertEquals(1, engine.turnSeat)
        engine.applyAction("p1", "check")

        assertEquals("flop", engine.phase)
        assertEquals(3, engine.board.size)
        assertEquals(1, engine.turnSeat) // 翻后大盲先动

        repeat(3) {
            engine.applyAction("p1", "check")
            engine.applyAction("p0", "check")
        }
        assertEquals("ended", engine.phase)
        assertEquals(2000, engine.players.sumOf { it.chips })
    }

    @Test
    fun rebuyAccumulatesWithoutSwallowingRemainder() {
        val engine = HoldemEngine(
            smallBlind = 10,
            bigBlind = 20,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "亚瑟", chips = 15),
                EnginePlayerInput("p1", 1, "约翰", chips = 1000),
            ),
        )
        // 剩余 $15 < 大盲 $20，允许局间补码且应累加而非覆盖
        val updated = engine.rebuyPlayer("p0", 1000)
        assertEquals(1015, updated.chips)
        assertFalse(updated.sittingOut)
    }

    @Test
    fun shortBigBlindKeepsFullBigBlindCurrentBet() {
        val engine = HoldemEngine(
            smallBlind = 10,
            bigBlind = 20,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "庄家", chips = 1000),
                EnginePlayerInput("p1", 1, "小盲", chips = 1000),
                EnginePlayerInput("p2", 2, "短大盲", chips = 8),
            ),
        )
        engine.startHand()
        assertEquals(20, engine.currentBet)
        assertEquals(0, engine.turnSeat)
        val legalUtg = engine.getLegalActions("p0")
        assertTrue(legalUtg.canCall)
        assertEquals(20, legalUtg.callAmount)
    }

    @Test
    fun markPlayerLeftMidHandPreventsDeadlock() {
        // 3 人局：当前轮到的玩家中途离场，轮次应立即顺延至下一位
        val engine3 = HoldemEngine(
            smallBlind = 10,
            bigBlind = 20,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "A", chips = 1000),
                EnginePlayerInput("p1", 1, "B", chips = 1000),
                EnginePlayerInput("p2", 2, "C", chips = 1000),
            ),
        )
        engine3.startHand()
        val firstActor = engine3.getPlayerBySeat(engine3.turnSeat)!!
        assertTrue(engine3.markPlayerLeft(firstActor.playerId))
        assertTrue(firstActor.folded)
        assertTrue(firstActor.sittingOut)
        assertEquals("preflop", engine3.phase)
        assertTrue(engine3.turnSeat >= 0)
        assertTrue(engine3.turnSeat != firstActor.seatIndex)

        // 2 人局：其中一人局中离场，另一人立即收池结束本局
        val engine2 = HoldemEngine(
            smallBlind = 10,
            bigBlind = 20,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "A", chips = 1000),
                EnginePlayerInput("p1", 1, "B", chips = 1000),
            ),
        )
        engine2.startHand()
        val totalBefore = engine2.pot + engine2.players.sumOf { it.chips }
        assertTrue(engine2.markPlayerLeft("p0"))
        assertEquals("ended", engine2.phase)
        assertEquals(0, engine2.pot)
        assertEquals(-1, engine2.turnSeat)
        assertEquals(listOf("p1"), engine2.lastWinnerIds)
        assertEquals(totalBefore, engine2.players.sumOf { it.chips })
    }

    @Test
    fun allInStepRunoutAdvancesStreetByStreet() {
        val engine = HoldemEngine(
            smallBlind = 10,
            bigBlind = 20,
            startingChips = 500,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "亚瑟", chips = 500),
                EnginePlayerInput("p1", 1, "约翰", chips = 500),
            ),
        )
        engine.startHand()
        engine.applyAction("p0", "allin")
        engine.applyAction("p1", "call")

        // 触发跑马后先亮牌，尚未发翻牌
        assertTrue(engine.runout)
        assertTrue(engine.revealAll)
        assertEquals("preflop", engine.phase)
        assertEquals(0, engine.board.size)
        assertEquals(-1, engine.turnSeat)

        // Step 1: Flop (3 张)
        assertTrue(engine.stepRunout())
        assertEquals("flop", engine.phase)
        assertEquals(3, engine.board.size)
        assertTrue(engine.runout)

        // Step 2: Turn (4 张)
        assertTrue(engine.stepRunout())
        assertEquals("turn", engine.phase)
        assertEquals(4, engine.board.size)
        assertTrue(engine.runout)

        // Step 3: River (5 张)
        assertTrue(engine.stepRunout())
        assertEquals("river", engine.phase)
        assertEquals(5, engine.board.size)
        assertTrue(engine.runout)

        // Step 4: Showdown 结算
        assertFalse(engine.stepRunout())
        assertFalse(engine.runout)
        assertEquals("ended", engine.phase)
        assertEquals(0, engine.pot)
        assertEquals(1000, engine.players.sumOf { it.chips })
    }

    @Test
    fun shortAllInDoesNotReopenRaising() {
        val engine = HoldemEngine(
            smallBlind = 10,
            bigBlind = 20,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "A", chips = 1000),
                EnginePlayerInput("p1", 1, "B", chips = 1000),
                EnginePlayerInput("p2", 2, "C", chips = 70),
            ),
        )
        engine.startHand()
        engine.applyAction("p0", "raise", 60)
        engine.applyAction("p1", "call")
        engine.applyAction("p2", "allin")

        val legalP0 = engine.getLegalActions("p0")
        assertTrue(legalP0.canCall)
        assertEquals(10, legalP0.callAmount)
        assertFalse(legalP0.canRaise)
        assertFalse(legalP0.canAllIn)
    }

    @Test
    fun eightPlayerAiTenHandsChipConservation() {
        val inputs = (0 until 8).map { i ->
            val prof = PokerAi.ROSTER[i]
            EnginePlayerInput("ai_$i", i, prof.name, prof.avatar, true, 1000, prof)
        }
        val engine = HoldemEngine(10, 20, 1000, inputs)
        repeat(10) {
            engine.startHand()
            val initialTotal = engine.pot + engine.players.sumOf { it.chips }
            var steps = 0
            while (engine.phase != "ended") {
                steps++
                assertTrue("单手步数异常", steps < 400)
                if (engine.runout) {
                    engine.stepRunout()
                    continue
                }
                val actor = engine.getPlayerBySeat(engine.turnSeat)!!
                val legal = engine.getLegalActions(actor.playerId)
                val dec = PokerAi.decide(engine, actor, legal)
                engine.applyAction(actor.playerId, dec.action, dec.raiseTo, dec.speech)
            }
            assertEquals(0, engine.pot)
            assertEquals(initialTotal, engine.players.sumOf { it.chips })
        }
    }

    @Test
    fun antiShoveAiCallsStrongHandsAndAdaptsToManiac() {
        val engine = HoldemEngine(
            smallBlind = 10,
            bigBlind = 20,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("human", 0, "亚瑟", chips = 1000),
                EnginePlayerInput("ai1", 1, PokerAi.ROSTER[0].name, PokerAi.ROSTER[0].avatar, true, 1000, PokerAi.ROSTER[0]),
                EnginePlayerInput("ai2", 2, PokerAi.ROSTER[5].name, PokerAi.ROSTER[5].avatar, true, 1000, PokerAi.ROSTER[5]),
            ),
        )
        engine.startHand()
        val ai1 = engine.getPlayerById("ai1")!!
        ai1.cards.clear()
        ai1.cards.addAll(listOf(Card("♠", "black", "J", 11), Card("♥", "red", "J", 11)))
        engine.applyAction("human", "allin")
        val legal1 = engine.getLegalActions("ai1")
        val dec1 = PokerAi.decide(engine, ai1, legal1)
        assertTrue("拿 JJ 面对玩家首手全下应果断跟注，实际=${dec1.action}", dec1.action == "call" || dec1.action == "allin")

        engine.opponentStats["human"] = HoldemEngine.OpponentStat(hands = 3, allIns = 3, preflopAllIns = 3, overbets = 3)
        ai1.cards.clear()
        ai1.cards.addAll(listOf(Card("♣", "black", "6", 6), Card("♦", "red", "6", 6)))
        val decManiac = PokerAi.decide(engine, ai1, legal1)
        assertTrue("连续 3 手全下狂魔时拿 66 应抓鸡跟注，实际=${decManiac.action}", decManiac.action == "call" || decManiac.action == "allin")
    }

    private fun locateGoldenFixture(): File {
        val candidates = listOf(
            File("../../shared/fixtures/poker-golden.json"),
            File("../shared/fixtures/poker-golden.json"),
            File("shared/fixtures/poker-golden.json"),
        )
        return candidates.firstOrNull { it.exists() } ?: candidates.first()
    }

    /**
     * 纯 Kotlin 轻量 JSON 解析器：避免 Android JVM 单元测试中 org.json stub 抛出 Method not mocked
     */
    private object SimpleJson {
        fun parse(src: String): Any? = Parser(src).parseValue()

        private class Parser(private val s: String) {
            private var pos = 0

            fun parseValue(): Any? {
                skipWs()
                if (pos >= s.length) error("Unexpected EOF")
                return when (val ch = s[pos]) {
                    '{' -> parseObject()
                    '[' -> parseArray()
                    '"' -> parseString()
                    't' -> { expect("true"); true }
                    'f' -> { expect("false"); false }
                    'n' -> { expect("null"); null }
                    '-', in '0'..'9' -> parseNumber()
                    else -> error("Unexpected char '$ch' at $pos")
                }
            }

            private fun parseObject(): Map<String, Any?> {
                pos++ // '{'
                skipWs()
                val map = linkedMapOf<String, Any?>()
                if (peek() == '}') { pos++; return map }
                while (true) {
                    skipWs()
                    val key = parseString()
                    skipWs()
                    if (peek() != ':') error("Expected ':' at $pos")
                    pos++
                    map[key] = parseValue()
                    skipWs()
                    when (peek()) {
                        ',' -> pos++
                        '}' -> { pos++; return map }
                        else -> error("Expected ',' or '}' at $pos")
                    }
                }
            }

            private fun parseArray(): List<Any?> {
                pos++ // '['
                skipWs()
                val list = mutableListOf<Any?>()
                if (peek() == ']') { pos++; return list }
                while (true) {
                    list.add(parseValue())
                    skipWs()
                    when (peek()) {
                        ',' -> pos++
                        ']' -> { pos++; return list }
                        else -> error("Expected ',' or ']' at $pos")
                    }
                }
            }

            private fun parseString(): String {
                if (peek() != '"') error("Expected '\"' at $pos")
                pos++
                val sb = StringBuilder()
                while (pos < s.length) {
                    val ch = s[pos++]
                    if (ch == '"') return sb.toString()
                    if (ch == '\\') {
                        val esc = s[pos++]
                        when (esc) {
                            '"', '\\', '/' -> sb.append(esc)
                            'b' -> sb.append('\b')
                            'f' -> sb.append('\u000C')
                            'n' -> sb.append('\n')
                            'r' -> sb.append('\r')
                            't' -> sb.append('\t')
                            'u' -> {
                                val hex = s.substring(pos, pos + 4)
                                sb.append(hex.toInt(16).toChar())
                                pos += 4
                            }
                            else -> error("Invalid escape '\\$esc'")
                        }
                    } else {
                        sb.append(ch)
                    }
                }
                error("Unterminated string")
            }

            private fun parseNumber(): Number {
                val start = pos
                if (peek() == '-') pos++
                while (pos < s.length && s[pos].isDigit()) pos++
                var isDouble = false
                if (pos < s.length && s[pos] == '.') {
                    isDouble = true
                    pos++
                    while (pos < s.length && s[pos].isDigit()) pos++
                }
                if (pos < s.length && (s[pos] == 'e' || s[pos] == 'E')) {
                    isDouble = true
                    pos++
                    if (pos < s.length && (s[pos] == '+' || s[pos] == '-')) pos++
                    while (pos < s.length && s[pos].isDigit()) pos++
                }
                val token = s.substring(start, pos)
                return if (isDouble) token.toDouble() else token.toLong()
            }

            private fun expect(lit: String) {
                if (!s.startsWith(lit, pos)) error("Expected '$lit' at $pos")
                pos += lit.length
            }

            private fun peek(): Char = if (pos < s.length) s[pos] else '\u0000'

            private fun skipWs() {
                while (pos < s.length && s[pos].isWhitespace()) pos++
            }
        }
    }
}
