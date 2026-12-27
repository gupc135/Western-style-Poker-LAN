package com.gupc.westernpokerlan.lan

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MultiGameEngineTest {

    // ===== Helper card constructors =====

    private fun ddz(suit: String, label: String): DdzCard {
        if (label == "小王" || suit == "SJ") {
            return DdzCard("SJ", "🃏", "black", "小王", 16)
        }
        if (label == "大王" || suit == "BJ") {
            return DdzCard("BJ", "👑", "red", "大王", 17)
        }
        val value = when (label) {
            "3" -> 3; "4" -> 4; "5" -> 5; "6" -> 6; "7" -> 7; "8" -> 8; "9" -> 9
            "10" -> 10; "J" -> 11; "Q" -> 12; "K" -> 13; "A" -> 14; "2" -> 15
            else -> error("Invalid DDZ label: $label")
        }
        val color = if (suit == "♥" || suit == "♦") "red" else "black"
        return DdzCard("$suit$label", suit, color, label, value)
    }

    private fun nn(suit: String, label: String): NnCard {
        val value = when (label) {
            "A" -> 1; "2" -> 2; "3" -> 3; "4" -> 4; "5" -> 5; "6" -> 6; "7" -> 7
            "8" -> 8; "9" -> 9; "10" -> 10; "J" -> 11; "Q" -> 12; "K" -> 13
            else -> error("Invalid NiuNiu label: $label")
        }
        val color = if (suit == "♥" || suit == "♦") "red" else "black"
        return NnCard("$suit$label", suit, color, label, value)
    }

    // ===== Doudizhu Tests =====

    @Test
    fun doudizhuClassifiesAllFourteenTypesAndRejectsInvalid() {
        val single = DoudizhuRules.classifyPlay(listOf(ddz("♠", "A")))
        assertNotNull(single)
        assertEquals("single", single!!.type)
        assertEquals(14, single.mainRank)

        val pair = DoudizhuRules.classifyPlay(listOf(ddz("♠", "9"), ddz("♥", "9")))
        assertEquals("pair", pair?.type)
        assertEquals(9, pair?.mainRank)

        val triple = DoudizhuRules.classifyPlay(listOf(ddz("♠", "7"), ddz("♥", "7"), ddz("♣", "7")))
        assertEquals("triple", triple?.type)

        val tripleOne = DoudizhuRules.classifyPlay(
            listOf(ddz("♠", "8"), ddz("♥", "8"), ddz("♣", "8"), ddz("♦", "3"))
        )
        assertEquals("triple_one", tripleOne?.type)
        assertEquals(8, tripleOne?.mainRank)

        val tripleTwo = DoudizhuRules.classifyPlay(
            listOf(ddz("♠", "Q"), ddz("♥", "Q"), ddz("♣", "Q"), ddz("♠", "4"), ddz("♦", "4"))
        )
        assertEquals("triple_two", tripleTwo?.type)
        assertEquals(12, tripleTwo?.mainRank)

        val straight = DoudizhuRules.classifyPlay(
            listOf(ddz("♠", "10"), ddz("♥", "J"), ddz("♣", "Q"), ddz("♦", "K"), ddz("♠", "A"))
        )
        assertEquals("straight", straight?.type)
        assertEquals(14, straight?.mainRank)
        assertEquals(5, straight?.length)

        // Straight with 2 is invalid
        val invalidStraightWith2 = DoudizhuRules.classifyPlay(
            listOf(ddz("♠", "J"), ddz("♥", "Q"), ddz("♣", "K"), ddz("♦", "A"), ddz("♠", "2"))
        )
        assertNull(invalidStraightWith2)

        val pairStraight = DoudizhuRules.classifyPlay(
            listOf(
                ddz("♠", "4"), ddz("♥", "4"),
                ddz("♠", "5"), ddz("♥", "5"),
                ddz("♠", "6"), ddz("♥", "6"),
            )
        )
        assertEquals("pair_straight", pairStraight?.type)
        assertEquals(3, pairStraight?.length)
        assertEquals(6, pairStraight?.mainRank)

        // Only 2 consecutive pairs is invalid
        val invalidTwoPairs = DoudizhuRules.classifyPlay(
            listOf(ddz("♠", "4"), ddz("♥", "4"), ddz("♠", "5"), ddz("♥", "5"))
        )
        assertNull(invalidTwoPairs)

        val airplane = DoudizhuRules.classifyPlay(
            listOf(
                ddz("♠", "6"), ddz("♥", "6"), ddz("♣", "6"),
                ddz("♠", "7"), ddz("♥", "7"), ddz("♣", "7"),
            )
        )
        assertEquals("airplane", airplane?.type)
        assertEquals(2, airplane?.length)
        assertEquals(7, airplane?.mainRank)

        val airplaneSingle = DoudizhuRules.classifyPlay(
            listOf(
                ddz("♠", "5"), ddz("♥", "5"), ddz("♣", "5"),
                ddz("♠", "6"), ddz("♥", "6"), ddz("♣", "6"),
                ddz("♦", "3"), ddz("♦", "9"),
            )
        )
        assertEquals("airplane_single", airplaneSingle?.type)
        assertEquals(2, airplaneSingle?.length)
        assertEquals(6, airplaneSingle?.mainRank)

        val airplanePair = DoudizhuRules.classifyPlay(
            listOf(
                ddz("♠", "9"), ddz("♥", "9"), ddz("♣", "9"),
                ddz("♠", "10"), ddz("♥", "10"), ddz("♣", "10"),
                ddz("♠", "3"), ddz("♦", "3"),
                ddz("♠", "4"), ddz("♦", "4"),
            )
        )
        assertEquals("airplane_pair", airplanePair?.type)
        assertEquals(2, airplanePair?.length)
        assertEquals(10, airplanePair?.mainRank)

        val fourTwoSingle = DoudizhuRules.classifyPlay(
            listOf(
                ddz("♠", "K"), ddz("♥", "K"), ddz("♣", "K"), ddz("♦", "K"),
                ddz("♠", "3"), ddz("♥", "5"),
            )
        )
        assertEquals("four_two_single", fourTwoSingle?.type)
        assertEquals(13, fourTwoSingle?.mainRank)

        val fourTwoPair = DoudizhuRules.classifyPlay(
            listOf(
                ddz("♠", "J"), ddz("♥", "J"), ddz("♣", "J"), ddz("♦", "J"),
                ddz("♠", "3"), ddz("♥", "3"),
                ddz("♠", "5"), ddz("♥", "5"),
            )
        )
        assertEquals("four_two_pair", fourTwoPair?.type)
        assertEquals(11, fourTwoPair?.mainRank)

        val bomb = DoudizhuRules.classifyPlay(
            listOf(ddz("♠", "8"), ddz("♥", "8"), ddz("♣", "8"), ddz("♦", "8"))
        )
        assertEquals("bomb", bomb?.type)
        assertEquals(8, bomb?.mainRank)

        val rocket = DoudizhuRules.classifyPlay(listOf(ddz("SJ", "小王"), ddz("BJ", "大王")))
        assertEquals("rocket", rocket?.type)
        assertEquals(17, rocket?.mainRank)
    }

    @Test
    fun doudizhuCanBeatAndFindHintRules() {
        val lowSingle = DoudizhuRules.classifyPlay(listOf(ddz("♠", "6")))!!
        val highSingle = DoudizhuRules.classifyPlay(listOf(ddz("♥", "2")))!!
        val lowBomb = DoudizhuRules.classifyPlay(
            listOf(ddz("♠", "4"), ddz("♥", "4"), ddz("♣", "4"), ddz("♦", "4"))
        )!!
        val highBomb = DoudizhuRules.classifyPlay(
            listOf(ddz("♠", "A"), ddz("♥", "A"), ddz("♣", "A"), ddz("♦", "A"))
        )!!
        val rocket = DoudizhuRules.classifyPlay(listOf(ddz("SJ", "小王"), ddz("BJ", "大王")))!!
        val pair = DoudizhuRules.classifyPlay(listOf(ddz("♠", "9"), ddz("♥", "9")))!!

        assertTrue(DoudizhuRules.canBeat(highSingle, lowSingle))
        assertFalse(DoudizhuRules.canBeat(lowSingle, highSingle))
        assertFalse(DoudizhuRules.canBeat(pair, lowSingle))
        assertTrue(DoudizhuRules.canBeat(lowBomb, highSingle))
        assertTrue(DoudizhuRules.canBeat(lowBomb, pair))
        assertTrue(DoudizhuRules.canBeat(highBomb, lowBomb))
        assertFalse(DoudizhuRules.canBeat(lowBomb, highBomb))
        assertTrue(DoudizhuRules.canBeat(rocket, highBomb))
        assertFalse(DoudizhuRules.canBeat(highBomb, rocket))

        val hand = listOf(
            ddz("♠", "3"),
            ddz("♥", "7"),
            ddz("♣", "10"),
            ddz("♠", "5"), ddz("♥", "5"), ddz("♣", "5"), ddz("♦", "5"),
        )
        val hintIds = DoudizhuRules.findHint(hand, lowSingle)
        assertEquals(listOf("♥7"), hintIds)

        val hintVs2 = DoudizhuRules.findHint(hand, highSingle)
        assertEquals(4, hintVs2.size) // Should suggest bomb of 5s

        val hintVsRocket = DoudizhuRules.findHint(hand, rocket)
        assertTrue(hintVsRocket.isEmpty())
    }

    @Test
    fun doudizhuAllPassRedealsThenForcesFirstBidder() {
        val engine = DoudizhuEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "A", chips = 1000),
                EnginePlayerInput("p1", 1, "B", chips = 1000),
                EnginePlayerInput("p2", 2, "C", chips = 1000),
            ),
        )
        engine.startHand()
        assertEquals("bidding", engine.phase)

        // 3 consecutive all-pass rounds: first two redeal, third forces firstBidder = 1
        repeat(9) {
            assertEquals("bidding", engine.phase)
            val actor = engine.getPlayerBySeat(engine.turnSeat)!!
            engine.applyAction(actor.playerId, "bid", bid = 0)
        }

        assertEquals("playing", engine.phase)
        assertEquals(1, engine.bidScore)
        assertTrue(engine.landlordSeat in 0..2)
        val landlord = engine.getPlayerBySeat(engine.landlordSeat)!!
        assertEquals(20, landlord.cards.size)
        assertTrue(engine.players.filter { !it.isLandlord }.all { it.cards.size == 17 })
    }

    @Test
    fun doudizhuSpringAndAntiSpringDetection() {
        // Test Landlord Spring: landlord empties hand while farmers play 0 times
        val engine1 = DoudizhuEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "地主", chips = 1000),
                EnginePlayerInput("p1", 1, "农一", chips = 1000),
                EnginePlayerInput("p2", 2, "农二", chips = 1000),
            ),
        )
        engine1.startHand()
        val firstBidder = engine1.getPlayerBySeat(engine1.turnSeat)!!
        engine1.applyAction(firstBidder.playerId, "bid", bid = 3)
        assertEquals("playing", engine1.phase)
        val ll = engine1.getPlayerBySeat(engine1.landlordSeat)!!
        // Replace landlord's hand with a single winning rocket so farmers never play
        ll.cards.clear()
        ll.cards.addAll(listOf(ddz("SJ", "小王"), ddz("BJ", "大王")))
        engine1.applyAction(ll.playerId, "play", cardIds = listOf("SJ", "BJ"))

        assertEquals("ended", engine1.phase)
        assertEquals("landlord", engine1.winnerSide)
        assertTrue("地主首手即出完且农民零出牌应判定春天", engine1.isSpring)
        // Rocket (*2) + Spring (*2) => multiplier = 4; stake = 10 * 3 * 4 = 120 per farmer
        assertEquals(4, engine1.multiplier)
        assertEquals(1240, ll.chips)
        assertEquals(3000, engine1.players.sumOf { it.chips })

        // Test Anti-Spring: landlord plays once, then farmer runs out without landlord playing again
        val engine2 = DoudizhuEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "A", chips = 1000),
                EnginePlayerInput("p1", 1, "B", chips = 1000),
                EnginePlayerInput("p2", 2, "C", chips = 1000),
            ),
        )
        engine2.startHand()
        val fb2 = engine2.getPlayerBySeat(engine2.turnSeat)!!
        engine2.applyAction(fb2.playerId, "bid", bid = 3)
        val ll2 = engine2.getPlayerBySeat(engine2.landlordSeat)!!
        ll2.cards.clear()
        ll2.cards.addAll(listOf(ddz("♠", "3"), ddz("♠", "4")))
        val f1 = engine2.getPlayerBySeat((engine2.landlordSeat + 1) % 3)!!
        f1.cards.clear()
        f1.cards.add(ddz("♥", "A"))

        engine2.applyAction(ll2.playerId, "play", cardIds = listOf("♠3"))
        engine2.applyAction(f1.playerId, "play", cardIds = listOf("♥A"))

        assertEquals("ended", engine2.phase)
        assertEquals("peasant", engine2.winnerSide)
        assertTrue("地主仅出一手农民即赢应判定反春", engine2.isSpring)
        assertEquals(2, engine2.multiplier)
        assertEquals(3000, engine2.players.sumOf { it.chips })
    }

    @Test
    fun doudizhuThreeAiFifteenHandsChipConservationAndLeftHandling() {
        val inputs = (0 until 3).map { i ->
            val prof = PokerAi.ROSTER[i]
            EnginePlayerInput("ai_$i", i, prof.name, prof.avatar, true, 1000, prof)
        }
        val engine = DoudizhuEngine(baseBet = 10, startingChips = 1000, playerInputs = inputs)

        repeat(15) {
            engine.startHand()
            val totalBefore = engine.players.sumOf { it.chips }
            var steps = 0
            while (engine.phase != "ended") {
                steps++
                assertTrue("斗地主单手步数异常: $steps", steps < 500)
                val actor = engine.getPlayerBySeat(engine.turnSeat)!!
                val dec = engine.decideAI(actor)
                engine.applyAction(actor.playerId, dec.action, bid = dec.bid, cardIds = dec.cardIds, speech = dec.speech)
            }
            assertEquals("斗地主总筹码必须严格守恒", totalBefore, engine.players.sumOf { it.chips })
            assertTrue("任何玩家筹码不得为负", engine.players.all { it.chips >= 0 })
            assertEquals(0, engine.players.sumOf { it.deltaChips })
        }

        // Verify markPlayerLeft marks human autoManaged without deadlocking
        val mixed = DoudizhuEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("h0", 0, "人类", isAI = false, chips = 1000),
                EnginePlayerInput("ai1", 1, "AI1", isAI = true, chips = 1000),
                EnginePlayerInput("ai2", 2, "AI2", isAI = true, chips = 1000),
            ),
        )
        mixed.startHand()
        assertTrue(mixed.markPlayerLeft("h0"))
        assertTrue(mixed.getPlayerById("h0")!!.isAiControlled)
        while (mixed.phase != "ended") {
            val actor = mixed.getPlayerBySeat(mixed.turnSeat)!!
            val dec = mixed.decideAI(actor)
            mixed.applyAction(actor.playerId, dec.action, bid = dec.bid, cardIds = dec.cardIds)
        }
        assertEquals("ended", mixed.phase)
        assertEquals(3000, mixed.players.sumOf { it.chips })
    }

    // ===== NiuNiu Tests =====

    @Test
    fun niuniuEvaluatorSpecialHandsRegularBullsAndTiebreakers() {
        // 五小牛: all < 5 and sum <= 10
        val fiveSmall = NiuNiuEvaluator.evaluateHand(
            listOf(nn("♠", "A"), nn("♥", "A"), nn("♣", "2"), nn("♦", "2"), nn("♠", "4"))
        )
        assertEquals(13, fiveSmall.rank)
        assertEquals("五小牛", fiveSmall.name)
        assertEquals(5, fiveSmall.mult)
        assertEquals(listOf(0, 1, 2), fiveSmall.bullGroup)

        // 炸弹牛 (and higher priority than 五花牛 when JJJJ+K)
        val bombBull = NiuNiuEvaluator.evaluateHand(
            listOf(nn("♠", "J"), nn("♥", "J"), nn("♣", "J"), nn("♦", "J"), nn("♠", "K"))
        )
        assertEquals(12, bombBull.rank)
        assertEquals("炸弹牛", bombBull.name)
        assertEquals(4, bombBull.mult)

        // 五花牛: all J/Q/K
        val fiveFace = NiuNiuEvaluator.evaluateHand(
            listOf(nn("♠", "J"), nn("♥", "Q"), nn("♣", "Q"), nn("♦", "K"), nn("♠", "K"))
        )
        assertEquals(11, fiveFace.rank)
        assertEquals("五花牛", fiveFace.name)
        assertEquals(5, fiveFace.mult)

        // 10 + J + Q + K + K is NOT 五花牛, it is 牛牛
        val bullBull = NiuNiuEvaluator.evaluateHand(
            listOf(nn("♠", "10"), nn("♥", "J"), nn("♣", "Q"), nn("♦", "K"), nn("♠", "K"))
        )
        assertEquals(10, bullBull.rank)
        assertEquals("牛牛", bullBull.name)
        assertEquals(3, bullBull.mult)
        assertEquals(0, bullBull.orderedCards.take(3).sumOf { it.point } % 10)

        // 牛七: (3 + 7 + 10) = 20, remaining (2 + 5) = 7
        val bull7 = NiuNiuEvaluator.evaluateHand(
            listOf(nn("♠", "3"), nn("♥", "7"), nn("♣", "10"), nn("♦", "2"), nn("♠", "5"))
        )
        assertEquals(7, bull7.rank)
        assertEquals("牛七", bull7.name)
        assertEquals(2, bull7.mult)
        assertEquals(listOf(0, 1, 2), bull7.bullGroup)
        assertEquals(0, bull7.orderedCards.take(3).sumOf { it.point } % 10)

        // 牛五: (4 + 6 + K) = 20, remaining (2 + 3) = 5 -> mult = 1
        val bull5 = NiuNiuEvaluator.evaluateHand(
            listOf(nn("♠", "4"), nn("♥", "6"), nn("♣", "K"), nn("♦", "2"), nn("♠", "3"))
        )
        assertEquals(5, bull5.rank)
        assertEquals("牛五", bull5.name)
        assertEquals(1, bull5.mult)

        // 无牛: no 3-card sum divisible by 10
        val noBull = NiuNiuEvaluator.evaluateHand(
            listOf(nn("♠", "A"), nn("♥", "2"), nn("♣", "3"), nn("♦", "K"), nn("♠", "K"))
        )
        assertEquals(0, noBull.rank)
        assertEquals("无牛", noBull.name)
        assertEquals(1, noBull.mult)
        assertTrue(noBull.bullGroup.isEmpty())

        // Priority ordering
        assertTrue(NiuNiuEvaluator.compareHands(fiveSmall, bombBull) > 0)
        assertTrue(NiuNiuEvaluator.compareHands(bombBull, fiveFace) > 0)
        assertTrue(NiuNiuEvaluator.compareHands(fiveFace, bullBull) > 0)
        assertTrue(NiuNiuEvaluator.compareHands(bullBull, bull7) > 0)
        assertTrue(NiuNiuEvaluator.compareHands(bull7, bull5) > 0)
        assertTrue(NiuNiuEvaluator.compareHands(bull5, noBull) > 0)

        // Tiebreaker: same rank (牛牛), higher max card value (K > Q)
        val nnK = NiuNiuEvaluator.evaluateHand(
            listOf(nn("♦", "K"), nn("♥", "10"), nn("♣", "10"), nn("♦", "6"), nn("♣", "4"))
        )
        val nnQ = NiuNiuEvaluator.evaluateHand(
            listOf(nn("♠", "Q"), nn("♠", "10"), nn("♦", "10"), nn("♥", "6"), nn("♠", "4"))
        )
        assertEquals(10, nnK.rank)
        assertEquals(10, nnQ.rank)
        assertTrue("同为牛牛时 K 应大于 Q", NiuNiuEvaluator.compareHands(nnK, nnQ) > 0)

        // Tiebreaker: same rank & same max card value (K), suit power ♠ > ♥ > ♣ > ♦
        val nnSpadeK = NiuNiuEvaluator.evaluateHand(
            listOf(nn("♠", "K"), nn("♠", "10"), nn("♦", "10"), nn("♥", "6"), nn("♠", "4"))
        )
        assertTrue("同为牛牛且最大牌同为 K 时 ♠ 应大于 ♦", NiuNiuEvaluator.compareHands(nnSpadeK, nnK) > 0)
    }

    @Test
    fun niuniuSixAiFifteenHandsChipConservation() {
        val inputs = (0 until 6).map { i ->
            val prof = PokerAi.ROSTER[i]
            EnginePlayerInput("ai_$i", i, prof.name, prof.avatar, true, 1000, prof)
        }
        val engine = NiuNiuEngine(baseBet = 10, startingChips = 1000, playerInputs = inputs)

        repeat(15) {
            engine.startHand()
            val totalBefore = engine.players.sumOf { it.chips }
            assertEquals("robbing", engine.phase)

            while (engine.phase == "robbing") {
                val pending = engine.getPendingAiPlayers()
                assertTrue(pending.isNotEmpty())
                val ai = pending.first()
                val dec = engine.decideAI(ai)
                engine.applyAction(ai.playerId, dec.action, dec.mult, dec.speech)
            }
            assertEquals("betting", engine.phase)
            assertTrue(engine.bankerSeat in 0..5)

            while (engine.phase == "betting") {
                val pending = engine.getPendingAiPlayers()
                assertTrue(pending.isNotEmpty())
                val ai = pending.first()
                val dec = engine.decideAI(ai)
                engine.applyAction(ai.playerId, dec.action, dec.mult, dec.speech)
            }

            assertEquals("ended", engine.phase)
            assertEquals("斗牛总筹码必须严格守恒", totalBefore, engine.players.sumOf { it.chips })
            assertTrue("任何玩家筹码不得为负", engine.players.all { it.chips >= 0 })
            assertEquals(0, engine.players.sumOf { it.deltaChips })
        }
    }

    @Test
    fun niuniuShortBankerCapAndAutoActPendingHumans() {
        val engine = NiuNiuEngine(
            baseBet = 50,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "短庄", isAI = false, chips = 100),
                EnginePlayerInput("p1", 1, "闲一", isAI = false, chips = 1000),
                EnginePlayerInput("p2", 2, "闲二", isAI = false, chips = 1000),
            ),
        )
        engine.startHand()
        // p0 robs 3, p1 & p2 timeout via autoActPendingHumans -> rob 0
        engine.applyAction("p0", "rob", 3)
        assertTrue(engine.autoActPendingHumans("timeout"))
        assertEquals("betting", engine.phase)
        assertEquals(0, engine.bankerSeat)
        assertEquals(3, engine.bankerMult)

        // Stack cards so both challengers beat banker with 五小牛 / 五花牛
        engine.getPlayerById("p0")!!.apply {
            cards.clear()
            cards.addAll(listOf(nn("♠", "A"), nn("♥", "2"), nn("♣", "3"), nn("♦", "K"), nn("♠", "K"))) // 无牛
        }
        engine.getPlayerById("p1")!!.apply {
            cards.clear()
            cards.addAll(listOf(nn("♠", "J"), nn("♥", "Q"), nn("♣", "Q"), nn("♦", "K"), nn("♠", "K"))) // 五花牛 x5
        }
        engine.getPlayerById("p2")!!.apply {
            cards.clear()
            cards.addAll(listOf(nn("♠", "A"), nn("♥", "A"), nn("♣", "2"), nn("♦", "2"), nn("♠", "4"))) // 五小牛 x5
        }

        engine.applyAction("p1", "bet", 5)
        engine.applyAction("p2", "bet", 5)

        assertEquals("ended", engine.phase)
        assertEquals(0, engine.getPlayerById("p0")!!.chips)
        assertEquals(2100, engine.players.sumOf { it.chips })
        assertEquals(0, engine.players.sumOf { it.deltaChips })
        assertTrue(engine.players.all { it.chips >= 0 })
    }

    // ===== Helper constructors for ZJH & Tractor =====

    private fun zjh(suit: String, label: String): ZjhCard {
        val value = when (label) {
            "2" -> 2; "3" -> 3; "4" -> 4; "5" -> 5; "6" -> 6; "7" -> 7; "8" -> 8
            "9" -> 9; "10" -> 10; "J" -> 11; "Q" -> 12; "K" -> 13; "A" -> 14
            else -> error("Invalid ZJH label: $label")
        }
        val color = if (suit == "♥" || suit == "♦") "red" else "black"
        return ZjhCard("$suit$label", suit, color, label, value)
    }

    private fun trc(deck: Int, suit: String, label: String): TractorCard {
        if (suit == "SJ" || label == "小王") {
            return TractorCard("d${deck}_SJ", deck, "🃏", "black", "小王", 16)
        }
        if (suit == "BJ" || label == "大王") {
            return TractorCard("d${deck}_BJ", deck, "👑", "red", "大王", 17)
        }
        val value = when (label) {
            "2" -> 2; "3" -> 3; "4" -> 4; "5" -> 5; "6" -> 6; "7" -> 7; "8" -> 8
            "9" -> 9; "10" -> 10; "J" -> 11; "Q" -> 12; "K" -> 13; "A" -> 14
            else -> error("Invalid Tractor label: $label")
        }
        val color = if (suit == "♥" || suit == "♦") "red" else "black"
        return TractorCard("d${deck}_$suit$label", deck, suit, color, label, value)
    }

    // ===== Doudizhu Rob Mode Tests =====

    @Test
    fun doudizhuRobModeCallRobCounterRobAndMultiplier() {
        val engine = DoudizhuEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "A", chips = 1000),
                EnginePlayerInput("p1", 1, "B", chips = 1000),
                EnginePlayerInput("p2", 2, "C", chips = 1000),
            ),
            ddzBidMode = "rob",
        )
        engine.startHand()
        assertEquals("rob", engine.ddzBidMode)
        assertEquals("bidding", engine.phase)
        assertEquals("call", engine.bidSubPhase)

        val legal0 = engine.getLegalActions("p0")
        assertTrue(legal0.canCallLandlord)
        assertFalse(legal0.canRobLandlord)
        assertEquals(listOf(0, 1), legal0.validBids)

        // p0 calls landlord using alias "call"
        engine.applyAction("p0", "call")
        assertEquals("rob", engine.bidSubPhase)
        assertEquals(0, engine.callerSeat)
        assertEquals(1, engine.turnSeat)
        assertEquals(1, engine.multiplier)

        // p1 robs using alias "rob" -> multiplier = 2
        val legal1 = engine.getLegalActions("p1")
        assertTrue(legal1.canRobLandlord)
        assertFalse(legal1.canCallLandlord)
        engine.applyAction("p1", "rob")
        assertEquals(1, engine.robCount)
        assertEquals(2, engine.multiplier)
        assertEquals(2, engine.turnSeat)

        // p2 passes using alias "pass_bid" -> caller p0 gets counter-rob turn!
        engine.applyAction("p2", "pass_bid")
        assertEquals("bidding", engine.phase)
        assertEquals("rob", engine.bidSubPhase)
        assertEquals(0, engine.turnSeat)

        // p0 counter-robs -> multiplier = 4, p0 becomes landlord!
        engine.applyAction("p0", "bid", bid = 1)
        assertEquals("playing", engine.phase)
        assertEquals(0, engine.landlordSeat)
        assertEquals(2, engine.robCount)
        assertEquals(4, engine.multiplier)
        assertEquals(20, engine.getPlayerBySeat(0)!!.cards.size)

        val view = engine.buildViewJson("p0", "ABCD", "p0", null, 30, mapOf("p0" to true, "p1" to true, "p2" to true))
        assertEquals("rob", view.getString("ddzBidMode"))
        assertEquals(0, view.getInt("callerSeat"))
        assertEquals(2, view.getInt("robCount"))
        assertEquals("rob", view.getJSONObject("legalActions").getString("ddzBidMode"))
    }

    @Test
    fun doudizhuRobModeAllPassRedealsAndAiConservation() {
        val engine = DoudizhuEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = (0 until 3).map { i ->
                val prof = PokerAi.ROSTER[i]
                EnginePlayerInput("ai_$i", i, prof.name, prof.avatar, true, 1000, prof)
            },
            ddzBidMode = "rob",
        )
        engine.startHand()
        // 3 consecutive all-pass rounds -> forced landlord
        repeat(9) {
            val actor = engine.getPlayerBySeat(engine.turnSeat)!!
            engine.applyAction(actor.playerId, "pass_bid")
        }
        assertEquals("playing", engine.phase)
        assertEquals(1, engine.bidScore)

        // Finish this hand + 9 more hands purely via AI
        repeat(10) { idx ->
            if (idx > 0) engine.startHand()
            val totalBefore = engine.players.sumOf { it.chips }
            var steps = 0
            while (engine.phase != "ended") {
                steps++
                assertTrue("DDZ rob mode hand stuck: $steps", steps < 500)
                val actor = engine.getPlayerBySeat(engine.turnSeat)!!
                val dec = engine.decideAI(actor)
                engine.applyAction(actor.playerId, dec.action, bid = dec.bid, cardIds = dec.cardIds)
            }
            assertEquals(totalBefore, engine.players.sumOf { it.chips })
            assertEquals(0, engine.players.sumOf { it.deltaChips })
        }
    }

    // ===== Zhajinhua Tests =====

    @Test
    fun zhajinhuaHandRanksA23235AndSuitTiebreakers() {
        val baozi = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♠", "A"), zjh("♥", "A"), zjh("♣", "A")))
        val baozi2 = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♠", "2"), zjh("♥", "2"), zjh("♣", "2")))
        val sfHigh = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♠", "Q"), zjh("♠", "K"), zjh("♠", "A")))
        val sfA23 = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♠", "A"), zjh("♠", "2"), zjh("♠", "3")))
        val sf234 = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♥", "2"), zjh("♥", "3"), zjh("♥", "4")))
        val flush = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♦", "2"), zjh("♦", "7"), zjh("♦", "K")))
        val straight = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♠", "5"), zjh("♥", "6"), zjh("♣", "7")))
        val straightA23 = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♠", "A"), zjh("♥", "2"), zjh("♣", "3")))
        val pair = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♠", "9"), zjh("♥", "9"), zjh("♦", "3")))
        val high235 = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♠", "2"), zjh("♥", "3"), zjh("♣", "5")))
        val highA = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♦", "A"), zjh("♥", "8"), zjh("♣", "4")))

        assertEquals(5, baozi.rank)
        assertEquals(4, sfHigh.rank)
        assertEquals(4, sfA23.rank)
        assertEquals(3, flush.rank)
        assertEquals(2, straight.rank)
        assertEquals(1, pair.rank)
        assertEquals(0, high235.rank)
        assertTrue(high235.is235)
        assertFalse(highA.is235)

        // Ordering & A23 smallest straight
        assertTrue(ZhajinhuaRules.compareZjhHands(baozi, sfHigh) > 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(sfHigh, sf234) > 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(sf234, sfA23) > 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(sfA23, flush) > 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(flush, straight) > 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(straight, straightA23) > 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(straightA23, pair) > 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(pair, highA) > 0)

        // 235 beats 豹子 ONLY
        assertTrue(ZhajinhuaRules.compareZjhHands(high235, baozi) > 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(high235, baozi2) > 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(baozi, high235) < 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(high235, sfHigh) < 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(high235, flush) < 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(high235, pair) < 0)
        assertTrue(ZhajinhuaRules.compareZjhHands(high235, highA) < 0)

        // Suit tiebreaker: same high card A-8-4, ♠ > ♦
        val highASpade = ZhajinhuaRules.evaluateZjhHand(listOf(zjh("♠", "A"), zjh("♣", "8"), zjh("♦", "4")))
        assertTrue(ZhajinhuaRules.compareZjhHands(highASpade, highA) > 0)
    }

    @Test
    fun zhajinhuaHiddenUntilLookLookKeepsTurnAndFifteenHandsConservation() {
        val engine = ZhajinhuaEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = (0 until 4).map { i ->
                val prof = PokerAi.ROSTER[i]
                EnginePlayerInput("p$i", i, prof.name, prof.avatar, i > 0, 1000, if (i > 0) prof else null)
            },
        )
        engine.startHand()
        val firstTurn = engine.turnSeat

        // Before look, owner's own cards must be hidden
        val beforeLook = engine.buildViewJson("p0", "ZJH1", "p0", null, 30, mapOf("p0" to true))
        val selfSeatBefore = beforeLook.getJSONArray("seats").getJSONObject(0)
        assertFalse(selfSeatBefore.getBoolean("hasLooked"))
        assertTrue(selfSeatBefore.getJSONArray("cards").getJSONObject(0).getBoolean("hidden"))

        // Off-turn look is allowed and does NOT change turnSeat
        val offTurnId = engine.players.first { it.seatIndex != firstTurn }.playerId
        assertTrue(engine.getLegalActions(offTurnId).canLook)
        engine.applyAction(offTurnId, "look")
        assertEquals(firstTurn, engine.turnSeat)
        assertTrue(engine.getPlayerById(offTurnId)!!.hasLooked)

        // Look does NOT consume turn
        if (!engine.getPlayerById("p0")!!.hasLooked) {
            engine.applyAction("p0", "look")
        }
        assertEquals(firstTurn, engine.turnSeat)
        val afterLook = engine.buildViewJson("p0", "ZJH1", "p0", null, 30, mapOf("p0" to true))
        val selfSeatAfter = afterLook.getJSONArray("seats").getJSONObject(0)
        assertTrue(selfSeatAfter.getBoolean("hasLooked"))
        assertFalse(selfSeatAfter.getJSONArray("cards").getJSONObject(0).optBoolean("hidden", false))

        // Mark p0 left -> auto folds without crash
        assertTrue(engine.markPlayerLeft("p0"))
        assertTrue(engine.getPlayerById("p0")!!.folded)

        // 15 AI hands conservation check
        val aiEngine = ZhajinhuaEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = (0 until 5).map { i ->
                val prof = PokerAi.ROSTER[i]
                EnginePlayerInput("ai_$i", i, prof.name, prof.avatar, true, 1000, prof)
            },
        )
        repeat(15) {
            aiEngine.startHand()
            val totalBefore = aiEngine.players.sumOf { it.chips } + aiEngine.pot
            var steps = 0
            while (aiEngine.phase != "ended") {
                steps++
                assertTrue("ZJH hand stuck: $steps", steps < 500)
                val actor = aiEngine.getPlayerBySeat(aiEngine.turnSeat)!!
                val dec = aiEngine.decideAI(actor)
                aiEngine.applyAction(actor.playerId, dec.action, stake = dec.stake, targetSeat = dec.targetSeat)
            }
            assertEquals(0, aiEngine.pot)
            assertEquals(totalBefore, aiEngine.players.sumOf { it.chips })
            assertTrue(aiEngine.players.all { it.chips >= 0 })
            assertEquals(0, aiEngine.players.sumOf { it.deltaChips })
        }
    }

    private fun tlj(suit: String, label: String): TuolajiCard {
        val value = when (label) {
            "2" -> 2; "3" -> 3; "4" -> 4; "5" -> 5; "6" -> 6; "7" -> 7; "8" -> 8
            "9" -> 9; "10" -> 10; "J" -> 11; "Q" -> 12; "K" -> 13; "A" -> 14
            else -> error("Invalid Tuolaji label: $label")
        }
        val color = if (suit == "♥" || suit == "♦") "red" else "black"
        return TuolajiCard("$suit$label", suit, color, label, value)
    }

    // ===== Tuolaji Tests =====

    @Test
    fun tuolajiClassicRanksStraightBeatsFlushAndBoth235BeatBaozi() {
        val baozi = TuolajiRules.evaluateClassicHand(listOf(tlj("♠", "A"), tlj("♥", "A"), tlj("♣", "A")))
        val sfHigh = TuolajiRules.evaluateClassicHand(listOf(tlj("♠", "Q"), tlj("♠", "K"), tlj("♠", "A")))
        val sfA23 = TuolajiRules.evaluateClassicHand(listOf(tlj("♠", "A"), tlj("♠", "2"), tlj("♠", "3")))
        val straight = TuolajiRules.evaluateClassicHand(listOf(tlj("♠", "5"), tlj("♥", "6"), tlj("♣", "7")))
        val straightA23 = TuolajiRules.evaluateClassicHand(listOf(tlj("♠", "A"), tlj("♥", "2"), tlj("♣", "3")))
        val flush = TuolajiRules.evaluateClassicHand(listOf(tlj("♦", "2"), tlj("♦", "7"), tlj("♦", "K")))
        val flush235 = TuolajiRules.evaluateClassicHand(listOf(tlj("♣", "2"), tlj("♣", "3"), tlj("♣", "5")))
        val offsuit235 = TuolajiRules.evaluateClassicHand(listOf(tlj("♠", "2"), tlj("♥", "3"), tlj("♣", "5")))
        val pair = TuolajiRules.evaluateClassicHand(listOf(tlj("♠", "9"), tlj("♥", "9"), tlj("♦", "3")))
        val highA = TuolajiRules.evaluateClassicHand(listOf(tlj("♦", "A"), tlj("♥", "8"), tlj("♣", "4")))

        assertEquals(5, baozi.rank)
        assertEquals(4, sfHigh.rank)
        assertEquals(3, straight.rank)
        assertEquals(2, flush.rank)
        assertEquals(2, flush235.rank)
        assertEquals(1, pair.rank)
        assertEquals(0, offsuit235.rank)
        assertTrue(offsuit235.is235)
        assertTrue(flush235.is235)
        assertFalse(highA.is235)

        // Straight strictly beats Flush in Tuolaji!
        assertTrue(TuolajiRules.compareTuolajiHands(straight, flush) > 0)
        assertTrue(TuolajiRules.compareTuolajiHands(straightA23, flush) > 0)
        assertTrue(TuolajiRules.compareTuolajiHands(straight, straightA23) > 0)
        assertTrue(TuolajiRules.compareTuolajiHands(sfHigh, sfA23) > 0)
        assertTrue(TuolajiRules.compareTuolajiHands(flush, pair) > 0)

        // Both off-suit and suited 235 beat 豹子 ONLY
        assertTrue(TuolajiRules.compareTuolajiHands(offsuit235, baozi) > 0)
        assertTrue(TuolajiRules.compareTuolajiHands(flush235, baozi) > 0)
        assertTrue(TuolajiRules.compareTuolajiHands(baozi, offsuit235) < 0)
        assertTrue(TuolajiRules.compareTuolajiHands(baozi, flush235) < 0)
        assertTrue(TuolajiRules.compareTuolajiHands(offsuit235, sfHigh) < 0)
        assertTrue(TuolajiRules.compareTuolajiHands(offsuit235, straight) < 0)
        assertTrue(TuolajiRules.compareTuolajiHands(offsuit235, flush) < 0)
        assertTrue(TuolajiRules.compareTuolajiHands(offsuit235, pair) < 0)
        assertTrue(TuolajiRules.compareTuolajiHands(offsuit235, highA) < 0)
        assertTrue(TuolajiRules.compareTuolajiHands(flush235, straight) < 0)
    }

    @Test
    fun tuolajiDreamWildPickingAndStrict235Rule() {
        val dream25Off = TuolajiRules.evaluateDreamHand(listOf(tlj("♠", "2"), tlj("♥", "5")))
        val dream25Suited = TuolajiRules.evaluateDreamHand(listOf(tlj("♠", "2"), tlj("♠", "5")))
        val dream23 = TuolajiRules.evaluateDreamHand(listOf(tlj("♠", "2"), tlj("♥", "3")))
        val dream23Suited = TuolajiRules.evaluateDreamHand(listOf(tlj("♠", "2"), tlj("♠", "3")))
        val dream35 = TuolajiRules.evaluateDreamHand(listOf(tlj("♠", "3"), tlj("♥", "5")))
        val dream35Suited = TuolajiRules.evaluateDreamHand(listOf(tlj("♠", "3"), tlj("♠", "5")))
        val dreamAA = TuolajiRules.evaluateDreamHand(listOf(tlj("♠", "A"), tlj("♥", "A")))

        // Strictly ONLY {2, 5} real cards have is235 = true
        assertTrue(dream25Off.is235)
        assertTrue(dream25Suited.is235)
        assertFalse("2+3 绝不可判定为 235", dream23.is235)
        assertFalse("同花 2+3 绝不可判定为 235", dream23Suited.is235)
        assertFalse("3+5 绝不可判定为 235", dream35.is235)
        assertFalse("同花 3+5 绝不可判定为 235", dream35Suited.is235)

        // Wild card properties
        val wildAA = dreamAA.wildCard
        assertNotNull(wildAA)
        assertTrue(wildAA!!.isWild)
        assertEquals(5, dreamAA.rank) // 豹子 A
        assertEquals(14, wildAA.value)
        assertEquals(4, dream23Suited.rank) // 同花顺 234
        assertEquals(3, dream23.rank) // 顺子 234
        assertEquals(4, dream35Suited.rank) // 同花顺 345
        assertEquals(3, dream35.rank) // 顺子 345

        // Wild picking must NOT use 235 override; during comparison 2+5 beats 豹子 while 2+3/3+5 lose
        assertTrue(TuolajiRules.compareTuolajiHands(dream25Off, dreamAA) > 0)
        assertTrue(TuolajiRules.compareTuolajiHands(dream25Suited, dreamAA) > 0)
        assertTrue(TuolajiRules.compareTuolajiHands(dream23, dreamAA) < 0)
        assertTrue(TuolajiRules.compareTuolajiHands(dream23Suited, dreamAA) < 0)
        assertTrue(TuolajiRules.compareTuolajiHands(dream35, dreamAA) < 0)
        assertTrue(TuolajiRules.compareTuolajiHands(dream35Suited, dreamAA) < 0)

        // Real-card suit powers break exact virtual ties
        val dreamAAHigh = TuolajiRules.evaluateDreamHand(listOf(tlj("♠", "A"), tlj("♥", "A")))
        val dreamAALow = TuolajiRules.evaluateDreamHand(listOf(tlj("♣", "A"), tlj("♦", "A")))
        assertTrue(TuolajiRules.compareTuolajiHands(dreamAAHigh, dreamAALow) > 0)

        // 55-card dream deck with 3 native wilds (大王, 小王, 白牌)
        val dreamDeck = TuolajiRules.createDreamDeck()
        assertEquals(55, dreamDeck.size)
        assertEquals(55, dreamDeck.map { it.id }.toSet().size)
        assertEquals(3, dreamDeck.count { TuolajiRules.isNativeWild(it) })
        val bigJoker = TuolajiRules.NATIVE_WILD_CARDS.first { it.id == "BIG_JOKER" }
        val smallJoker = TuolajiRules.NATIVE_WILD_CARDS.first { it.id == "SMALL_JOKER" }
        val whiteCard = TuolajiRules.NATIVE_WILD_CARDS.first { it.id == "WHITE_CARD" }

        val d8Small = TuolajiRules.evaluateDreamHand(listOf(tlj("♠", "8"), smallJoker))
        val d8HeartBig = TuolajiRules.evaluateDreamHand(listOf(tlj("♥", "8"), bigJoker))
        val d2White = TuolajiRules.evaluateDreamHand(listOf(tlj("♦", "2"), whiteCard))
        val dDoubleJoker = TuolajiRules.evaluateDreamHand(listOf(bigJoker, smallJoker))
        val dSmallWhite = TuolajiRules.evaluateDreamHand(listOf(smallJoker, whiteCard))

        assertEquals(5, d8Small.rank)
        assertEquals(8, d8Small.tiebreakers[0])
        assertFalse(d8Small.is235)
        assertEquals(5, d2White.rank)
        assertEquals(2, d2White.tiebreakers[0])
        assertFalse(d2White.is235)
        assertEquals(5, dDoubleJoker.rank)
        assertEquals(14, dDoubleJoker.tiebreakers[0])
        assertEquals(5, dSmallWhite.rank)
        assertEquals(14, dSmallWhite.tiebreakers[0])
        assertTrue(TuolajiRules.compareTuolajiHands(dream25Off, d8Small) > 0)
        assertTrue(TuolajiRules.compareTuolajiHands(d8Small, d8HeartBig) > 0)
        assertTrue(TuolajiRules.compareTuolajiHands(dDoubleJoker, d8Small) > 0)
    }

    @Test
    fun tuolajiClassicLookKeepsTurnAndFifteenHandsConservation() {
        val engine = TuolajiEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = (0 until 4).map { i ->
                val prof = PokerAi.ROSTER[i]
                EnginePlayerInput("p$i", i, prof.name, prof.avatar, i > 0, 1000, if (i > 0) prof else null)
            },
            tuolajiMode = "classic",
        )
        engine.startHand()
        assertFalse(engine.isSimultaneousPhase())
        val firstTurn = engine.turnSeat

        val beforeLook = engine.buildViewJson("p0", "TLJ1", "p0", null, 30, mapOf("p0" to true))
        assertEquals("tuolaji", beforeLook.getString("gameType"))
        assertEquals("classic", beforeLook.getString("tuolajiMode"))
        assertTrue(beforeLook.getJSONArray("seats").getJSONObject(0).getJSONArray("cards").getJSONObject(0).getBoolean("hidden"))

        engine.applyAction("p0", "look")
        assertEquals(firstTurn, engine.turnSeat)
        val afterLook = engine.buildViewJson("p0", "TLJ1", "p0", null, 30, mapOf("p0" to true))
        assertFalse(afterLook.getJSONArray("seats").getJSONObject(0).getJSONArray("cards").getJSONObject(0).optBoolean("hidden", false))

        assertTrue(engine.markPlayerLeft("p0"))
        assertTrue(engine.getPlayerById("p0")!!.folded)

        val aiEngine = TuolajiEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = (0 until 5).map { i ->
                val prof = PokerAi.ROSTER[i]
                EnginePlayerInput("ai_$i", i, prof.name, prof.avatar, true, 1000, prof)
            },
            tuolajiMode = "classic",
        )
        repeat(15) {
            aiEngine.startHand()
            val totalBefore = aiEngine.players.sumOf { it.chips } + aiEngine.pot
            var steps = 0
            while (aiEngine.phase != "ended") {
                steps++
                assertTrue("Tuolaji classic hand stuck: $steps", steps < 500)
                val actor = aiEngine.getPlayerBySeat(aiEngine.turnSeat)!!
                val dec = aiEngine.decideAI(actor)
                aiEngine.applyAction(actor.playerId, dec.action, stake = dec.stake, targetSeat = dec.targetSeat)
            }
            assertEquals(0, aiEngine.pot)
            assertEquals(totalBefore, aiEngine.players.sumOf { it.chips })
            assertEquals(0, aiEngine.players.sumOf { it.deltaChips })
        }
    }

    @Test
    fun tuolajiDreamFlowRedeal235EndReasonsAndConservation() {
        val engine = TuolajiEngine(
            baseBet = 20,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "庄家", isAI = false, chips = 1000),
                EnginePlayerInput("p1", 1, "闲一", isAI = false, chips = 1000),
                EnginePlayerInput("p2", 2, "闲二", isAI = false, chips = 1000),
            ),
            tuolajiMode = "dream",
        )
        engine.startHand()
        assertEquals("betting", engine.phase)
        assertTrue(engine.isSimultaneousPhase())
        assertEquals(0, engine.bankerSeat)
        assertEquals(49, engine.deckRemaining)

        // Stack cards: banker AA (豹子), p1 2+5 (is235 kills AA!), p2 2+3 (NOT 235, loses to AA)
        val p0 = engine.getPlayerById("p0")!!
        val p1 = engine.getPlayerById("p1")!!
        val p2 = engine.getPlayerById("p2")!!
        p0.cards.clear(); p0.cards.addAll(listOf(tlj("♠", "A"), tlj("♥", "A"))); p0.handEval = TuolajiRules.evaluateDreamHand(p0.cards)
        p1.cards.clear(); p1.cards.addAll(listOf(tlj("♣", "2"), tlj("♦", "5"))); p1.handEval = TuolajiRules.evaluateDreamHand(p1.cards)
        p2.cards.clear(); p2.cards.addAll(listOf(tlj("♣", "2"), tlj("♦", "3"))); p2.handEval = TuolajiRules.evaluateDreamHand(p2.cards)

        // Betting phase
        engine.applyAction("p1", "bet", mult = 5)
        assertEquals("betting", engine.phase)
        engine.applyAction("p2", "bet", mult = 3)
        assertEquals("opening", engine.phase)
        assertFalse(engine.isSimultaneousPhase())
        assertEquals(0, engine.turnSeat)

        // Banker opens p1 -> 2+5 kills AA -> banker loses 100, p1 stays alive, both redealt!
        engine.applyAction("p0", "open", targetSeat = 1)
        val duel1 = engine.lastDuel!!
        assertFalse(duel1.bankerWon)
        assertTrue(duel1.triggered235)
        assertTrue(duel1.redealt)
        assertEquals(100, duel1.amount)
        assertFalse(p1.defeated)
        assertEquals(900, p0.chips)
        assertEquals(1100, p1.chips)
        assertEquals(45, engine.deckRemaining)

        // Force banker win on p2 and then p1 -> all_cleared
        p0.cards.clear(); p0.cards.addAll(listOf(tlj("♠", "A"), tlj("♥", "A"))); p0.handEval = TuolajiRules.evaluateDreamHand(p0.cards)
        p1.cards.clear(); p1.cards.addAll(listOf(tlj("♦", "4"), tlj("♣", "7"))); p1.handEval = TuolajiRules.evaluateDreamHand(p1.cards)
        engine.applyAction("p0", "open", targetSeat = 2)
        assertTrue(p2.defeated)
        assertEquals(1, p0.winsCount)
        assertEquals("opening", engine.phase)

        engine.applyAction("p0", "open", targetSeat = 1)
        assertTrue(p1.defeated)
        assertEquals(2, p0.winsCount)
        assertEquals("ended", engine.phase)
        assertEquals("all_cleared", engine.endReason)
        assertEquals(1, engine.nextBankerSeat)
        assertEquals(3000, engine.players.sumOf { it.chips })
        assertEquals(0, engine.players.sumOf { it.deltaChips })

        // Verify JSON contract fields
        val view = engine.buildViewJson("p0", "TLJ2", "p0", null, 30, mapOf("p0" to true, "p1" to true, "p2" to true))
        assertEquals("tuolaji", view.getString("gameType"))
        assertEquals("dream", view.getString("tuolajiMode"))
        assertEquals(0, view.getInt("bankerSeat"))
        assertEquals(1, view.getInt("nextBankerSeat"))
        assertEquals("all_cleared", view.getString("endReason"))
        assertTrue(view.has("deckRemaining"))
        assertTrue(view.has("duelCount"))
        assertFalse(view.isNull("lastDuel"))
        val seat0 = view.getJSONArray("seats").getJSONObject(0)
        assertTrue(seat0.getBoolean("isBanker"))
        assertEquals(2, seat0.getInt("winsCount"))
        assertTrue(seat0.getJSONObject("wildCard").getBoolean("isWild"))
        assertTrue(seat0.has("is235"))
        assertTrue(seat0.has("betMult"))
        assertTrue(seat0.has("defeated"))

        // Verify multi-hand dream AI conservation
        val aiEngine = TuolajiEngine(
            baseBet = 20,
            startingChips = 1000,
            playerInputs = (0 until 4).map { i ->
                val prof = PokerAi.ROSTER[i]
                EnginePlayerInput("ai_$i", i, prof.name, prof.avatar, true, 1000, prof)
            },
            tuolajiMode = "dream",
        )
        repeat(10) {
            aiEngine.startHand()
            val totalBefore = aiEngine.players.sumOf { it.chips }
            var steps = 0
            while (aiEngine.phase != "ended") {
                steps++
                assertTrue("Tuolaji dream hand stuck: $steps", steps < 200)
                if (aiEngine.isSimultaneousPhase()) {
                    val ai = aiEngine.getPendingAiPlayers().first()
                    val dec = aiEngine.decideAI(ai)
                    aiEngine.applyAction(ai.playerId, dec.action, mult = dec.mult)
                } else {
                    val banker = aiEngine.getPlayerBySeat(aiEngine.turnSeat)!!
                    val dec = aiEngine.decideAI(banker)
                    aiEngine.applyAction(banker.playerId, dec.action, targetSeat = dec.targetSeat)
                }
            }
            assertTrue(aiEngine.endReason in setOf("all_cleared", "banker_busted", "deck_exhausted"))
            assertEquals(totalBefore, aiEngine.players.sumOf { it.chips })
            assertEquals(0, aiEngine.players.sumOf { it.deltaChips })
            assertTrue(aiEngine.players.all { it.chips >= 0 })
        }

        // Verify banker_busted path explicitly
        val bustEngine = TuolajiEngine(
            baseBet = 50,
            startingChips = 1000,
            playerInputs = listOf(
                EnginePlayerInput("b0", 0, "短庄", isAI = false, chips = 100),
                EnginePlayerInput("c1", 1, "挑战", isAI = false, chips = 1000),
            ),
            tuolajiMode = "dream",
        )
        bustEngine.startHand()
        bustEngine.getPlayerById("b0")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♦", "2"), tlj("♣", "7"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        bustEngine.getPlayerById("c1")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♠", "A"), tlj("♥", "A"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        bustEngine.applyAction("c1", "bet", mult = 5)
        bustEngine.applyAction("b0", "open", targetSeat = 1)
        assertEquals("ended", bustEngine.phase)
        assertEquals("banker_busted", bustEngine.endReason)
        assertEquals(0, bustEngine.getPlayerById("b0")!!.chips)
        assertEquals(1100, bustEngine.players.sumOf { it.chips })
    }

    @Test
    fun tuolajiDreamOpenAllAllClearedMixedRedealAndBust() {
        // 1) All cleared
        val winEng = TuolajiEngine(
            baseBet = 20,
            startingChips = 500,
            playerInputs = listOf(
                EnginePlayerInput("p0", 0, "庄家", isAI = false, chips = 500),
                EnginePlayerInput("p1", 1, "闲1", isAI = false, chips = 500),
                EnginePlayerInput("p2", 2, "闲2", isAI = false, chips = 500),
            ),
            tuolajiMode = "dream",
        )
        winEng.startHand()
        winEng.getPlayerById("p0")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♠", "A"), tlj("♥", "A"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        winEng.getPlayerById("p1")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♣", "4"), tlj("♦", "7"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        winEng.getPlayerById("p2")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♣", "6"), tlj("♦", "9"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        winEng.applyAction("p1", "bet", mult = 2)
        winEng.applyAction("p2", "bet", mult = 3)
        assertTrue(winEng.getLegalActions("p0").canOpenAll)
        winEng.applyAction("p0", "open_all")
        assertEquals("ended", winEng.phase)
        assertEquals("all_cleared", winEng.endReason)
        assertTrue(winEng.lastDuel!!.isOpenAll)
        assertEquals(100, winEng.lastDuel!!.netDelta)
        assertEquals(2, winEng.lastDuel!!.wonCount)
        assertEquals(0, winEng.lastDuel!!.lostCount)
        assertEquals(1500, winEng.players.sumOf { it.chips })

        // 2) Mixed outcome with 2+5 beating 豹子 and redeal 4 cards
        val mixEng = TuolajiEngine(
            baseBet = 20,
            startingChips = 500,
            playerInputs = listOf(
                EnginePlayerInput("m0", 0, "庄", isAI = false, chips = 500),
                EnginePlayerInput("m1", 1, "反杀", isAI = false, chips = 500),
                EnginePlayerInput("m2", 2, "淘汰", isAI = false, chips = 500),
            ),
            tuolajiMode = "dream",
        )
        mixEng.startHand()
        val deckBefore = mixEng.deckRemaining
        mixEng.getPlayerById("m0")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♠", "K"), tlj("♥", "K"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        mixEng.getPlayerById("m1")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♦", "2"), tlj("♣", "5"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        mixEng.getPlayerById("m2")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♣", "3"), tlj("♦", "8"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        mixEng.applyAction("m1", "bet", mult = 5)
        mixEng.applyAction("m2", "bet", mult = 2)
        mixEng.applyAction("m0", "open_all")
        assertEquals("opening", mixEng.phase)
        assertTrue(mixEng.getPlayerById("m2")!!.defeated)
        assertFalse(mixEng.getPlayerById("m1")!!.defeated)
        assertTrue(mixEng.lastDuel!!.isOpenAll)
        assertTrue(mixEng.lastDuel!!.triggered235)
        assertTrue(mixEng.lastDuel!!.redealt)
        assertEquals(-60, mixEng.lastDuel!!.netDelta)
        assertEquals(deckBefore - 4, mixEng.deckRemaining)
        assertEquals(1500, mixEng.players.sumOf { it.chips })
        assertFalse(mixEng.getLegalActions("m0").canOpenAll)

        // 3) Banker busted via open_all
        val bustEng = TuolajiEngine(
            baseBet = 50,
            startingChips = 500,
            playerInputs = listOf(
                EnginePlayerInput("b0", 0, "脆庄", isAI = false, chips = 100),
                EnginePlayerInput("b1", 1, "赢A", isAI = false, chips = 500),
                EnginePlayerInput("b2", 2, "赢B", isAI = false, chips = 500),
            ),
            tuolajiMode = "dream",
        )
        bustEng.startHand()
        bustEng.getPlayerById("b0")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♦", "2"), tlj("♣", "7"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        bustEng.getPlayerById("b1")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♠", "A"), tlj("♥", "A"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        bustEng.getPlayerById("b2")!!.apply { cards.clear(); cards.addAll(listOf(tlj("♠", "K"), tlj("♥", "K"))); handEval = TuolajiRules.evaluateDreamHand(cards) }
        bustEng.applyAction("b1", "bet", mult = 3)
        bustEng.applyAction("b2", "bet", mult = 3)
        bustEng.applyAction("b0", "open_all")
        assertEquals("ended", bustEng.phase)
        assertEquals("banker_busted", bustEng.endReason)
        assertEquals(0, bustEng.getPlayerById("b0")!!.chips)
        assertEquals(1100, bustEng.players.sumOf { it.chips })
    }

    // ===== Tractor Tests =====

    @Test
    fun tractorDeckTrumpChainAndStrictFollowRules() {
        val deck = TractorRules.createDeck()
        assertEquals(108, deck.size)
        assertEquals(108, deck.map { it.id }.toSet().size)

        // Off-suit level pair + trump level pair + SJ pair + BJ pair forms a valid 4-pair tractor chain!
        val chain = listOf(
            trc(1, "♥", "2"), trc(2, "♥", "2"),
            trc(1, "♠", "2"), trc(2, "♠", "2"),
            trc(1, "SJ", "小王"), trc(2, "SJ", "小王"),
            trc(1, "BJ", "大王"), trc(2, "BJ", "大王"),
        )
        val tractorPlay = TractorRules.classifyPlay(chain, levelRank = 2, trumpSuit = "♠")
        assertNotNull(tractorPlay)
        assertEquals("tractor", tractorPlay!!.type)
        assertEquals("trump", tractorPlay.group)
        assertEquals(4, tractorPlay.pairCount)

        // Side suit skips levelRank: level 5 -> pair of 4s + pair of 6s IS a tractor!
        val skipLevelChain = listOf(
            trc(1, "♦", "4"), trc(2, "♦", "4"),
            trc(1, "♦", "6"), trc(2, "♦", "6"),
        )
        val skipPlay = TractorRules.classifyPlay(skipLevelChain, levelRank = 5, trumpSuit = "♠")
        assertNotNull(skipPlay)
        assertEquals("tractor", skipPlay!!.type)
        assertEquals("♦", skipPlay.group)

        // Strict follow enforcement: holding a pair in lead suit must follow with pair
        val hand = listOf(
            trc(1, "♣", "7"), trc(2, "♣", "7"),
            trc(1, "♣", "9"), trc(1, "♦", "3"),
        )
        val badFollow = TractorRules.validateFollowPlay(
            hand = hand,
            selected = listOf(trc(1, "♣", "7"), trc(1, "♣", "9")),
            leadType = "pair",
            leadGroup = "♣",
            leadCount = 2,
            leadPairs = 1,
            levelRank = 2,
            trumpSuit = "♠",
        )
        assertNotNull(badFollow)
        val goodFollow = TractorRules.validateFollowPlay(
            hand = hand,
            selected = listOf(trc(1, "♣", "7"), trc(2, "♣", "7")),
            leadType = "pair",
            leadGroup = "♣",
            leadCount = 2,
            leadPairs = 1,
            levelRank = 2,
            trumpSuit = "♠",
        )
        assertNull(goodFollow)
    }

    @Test
    fun tractorFourAiFiveHandsConservationAndJsonContract() {
        val engine = TractorEngine(
            baseBet = 10,
            startingChips = 1000,
            playerInputs = (0 until 4).map { i ->
                val prof = PokerAi.ROSTER[i]
                EnginePlayerInput("ai_$i", i, prof.name, prof.avatar, true, 1000, prof)
            },
        )

        repeat(5) { handIdx ->
            engine.startHand()
            assertEquals("calling", engine.phase)
            assertEquals(8, engine.kittyCards.size)
            assertTrue(engine.players.all { it.cards.size == 25 })

            if (handIdx == 0) {
                val view = engine.buildViewJson("ai_0", "TRK1", "ai_0", null, 30, emptyMap())
                assertEquals("tractor", view.getString("gameType"))
                assertEquals(2, view.getJSONArray("teamLevels").length())
                assertTrue(view.getJSONArray("seats").getJSONObject(0).getJSONArray("cards").getJSONObject(0).has("isTrump"))
                assertTrue(view.getJSONArray("kittyCards").getJSONObject(0).getBoolean("hidden"))
            }

            var steps = 0
            while (engine.phase != "ended") {
                steps++
                assertTrue("Tractor hand stuck: $steps", steps < 300)
                val actor = engine.getPlayerBySeat(engine.turnSeat)!!
                val dec = engine.decideAI(actor)
                engine.applyAction(actor.playerId, dec.action, suit = dec.suit, strength = dec.strength, cardIds = dec.cardIds)
            }

            assertEquals(4000, engine.players.sumOf { it.chips })
            assertEquals(0, engine.players.sumOf { it.deltaChips })
            assertTrue(engine.players.all { it.chips >= 0 })
            assertTrue(engine.winnerTeam in 0..1)
            assertTrue(engine.levelGain in 0..3)
        }
    }

    // ===== LanRoomManager v2.3 Multi-Game Tests =====

    private class FakeWsSession : WsClientSession {
        val sent = mutableListOf<JSONObject>()
        var closed = false
        override fun sendText(text: String) {
            sent.add(JSONObject(text))
        }
        override fun close() {
            closed = true
        }
        fun lastOfType(type: String): JSONObject? = sent.lastOrNull { it.optString("type") == type }
    }

    @Test
    fun lanRoomManagerSupportsSixGamesDdzBidModeTuolajiModeAndTractorLimit() {
        val mgr = LanRoomManager(aiDelayMs = 60_000L)
        try {
            val s0 = FakeWsSession()
            mgr.onOpen(s0)
            assertEquals(com.gupc.westernpokerlan.BuildConfig.VERSION_NAME + "-android", s0.lastOfType("connected")!!.getJSONObject("payload").getString("serverVersion"))

            // Create room with doudizhu (default rob mode)
            mgr.onTextMessage(
                s0,
                JSONObject().put("type", "create_room")
                    .put("payload", JSONObject().put("nickname", "房主").put("gameType", "doudizhu"))
                    .toString(),
            )
            var joined = s0.lastOfType("room_joined")!!.getJSONObject("payload")
            val roomCode = joined.getString("roomCode")
            var cfg = joined.getJSONObject("room").getJSONObject("config")
            assertEquals("doudizhu", cfg.getString("gameType"))
            assertEquals("rob", cfg.getString("ddzBidMode"))
            assertEquals(3, joined.getJSONObject("room").getInt("totalSeated"))

            // Switch to doudizhu score mode
            mgr.onTextMessage(
                s0,
                JSONObject().put("type", "switch_game")
                    .put("payload", JSONObject().put("gameType", "doudizhu").put("ddzBidMode", "score"))
                    .toString(),
            )
            cfg = s0.lastOfType("room_state")!!.getJSONObject("payload").getJSONObject("room").getJSONObject("config")
            assertEquals("score", cfg.getString("ddzBidMode"))

            // Switch to tractor -> auto-fills AI up to 4
            mgr.onTextMessage(
                s0,
                JSONObject().put("type", "switch_game")
                    .put("payload", JSONObject().put("gameType", "tractor"))
                    .toString(),
            )
            val tractorRoom = s0.lastOfType("room_state")!!.getJSONObject("payload").getJSONObject("room")
            assertEquals("tractor", tractorRoom.getJSONObject("config").getString("gameType"))
            assertEquals(4, tractorRoom.getInt("totalSeated"))
            assertTrue(tractorRoom.getBoolean("canStart"))

            // Switch to zhajinhua with AI fill
            mgr.onTextMessage(
                s0,
                JSONObject().put("type", "switch_game")
                    .put("payload", JSONObject().put("gameType", "zhajinhua").put("fillWithAI", true).put("aiCount", 2))
                    .toString(),
            )
            val zjhRoom = s0.lastOfType("room_state")!!.getJSONObject("payload").getJSONObject("room")
            assertEquals("zhajinhua", zjhRoom.getJSONObject("config").getString("gameType"))

            // Join 4 more humans (total 5) and verify TOO_MANY_HUMANS_FOR_TRACTOR and TOO_MANY_HUMANS_FOR_DDZ
            val extras = (1..4).map { idx ->
                val sx = FakeWsSession()
                mgr.onOpen(sx)
                mgr.onTextMessage(
                    sx,
                    JSONObject().put("type", "join_room")
                        .put("payload", JSONObject().put("roomCode", roomCode).put("nickname", "友$idx"))
                        .toString(),
                )
                sx
            }
            mgr.onTextMessage(
                s0,
                JSONObject().put("type", "switch_game")
                    .put("payload", JSONObject().put("gameType", "tractor"))
                    .toString(),
            )
            assertEquals("TOO_MANY_HUMANS_FOR_TRACTOR", s0.lastOfType("error")!!.getJSONObject("payload").getString("code"))

            mgr.onTextMessage(
                s0,
                JSONObject().put("type", "switch_game")
                    .put("payload", JSONObject().put("gameType", "doudizhu"))
                    .toString(),
            )
            assertEquals("TOO_MANY_HUMANS_FOR_DDZ", s0.lastOfType("error")!!.getJSONObject("payload").getString("code"))

            // Switch to tuolaji (default dream mode)
            mgr.onTextMessage(
                s0,
                JSONObject().put("type", "switch_game")
                    .put("payload", JSONObject().put("gameType", "tuolaji").put("fillWithAI", true).put("aiCount", 2))
                    .toString(),
            )
            val tljDreamCfg = s0.lastOfType("room_state")!!.getJSONObject("payload").getJSONObject("room").getJSONObject("config")
            assertEquals("tuolaji", tljDreamCfg.getString("gameType"))
            assertEquals("dream", tljDreamCfg.getString("tuolajiMode"))

            // Switch to tuolaji classic mode
            mgr.onTextMessage(
                s0,
                JSONObject().put("type", "switch_game")
                    .put("payload", JSONObject().put("gameType", "tuolaji").put("tuolajiMode", "classic"))
                    .toString(),
            )
            val tljClassicCfg = s0.lastOfType("room_state")!!.getJSONObject("payload").getJSONObject("room").getJSONObject("config")
            assertEquals("classic", tljClassicCfg.getString("tuolajiMode"))

            // Ready all & start tuolaji classic
            for (sx in extras) {
                mgr.onTextMessage(sx, JSONObject().put("type", "toggle_ready").put("payload", JSONObject().put("ready", true)).toString())
            }
            mgr.onTextMessage(s0, JSONObject().put("type", "start_game").put("payload", JSONObject()).toString())
            val gsTlj = s0.lastOfType("game_state")!!.getJSONObject("payload")
            assertEquals("tuolaji", gsTlj.getString("gameType"))
            assertEquals("classic", gsTlj.getString("tuolajiMode"))
            assertEquals("betting", gsTlj.getString("phase"))

            // Return to lobby, switch to zhajinhua & start
            mgr.onTextMessage(s0, JSONObject().put("type", "return_to_lobby").put("payload", JSONObject()).toString())
            mgr.onTextMessage(
                s0,
                JSONObject().put("type", "switch_game")
                    .put("payload", JSONObject().put("gameType", "zhajinhua"))
                    .toString(),
            )
            mgr.onTextMessage(s0, JSONObject().put("type", "start_game").put("payload", JSONObject()).toString())
            val gs = s0.lastOfType("game_state")!!.getJSONObject("payload")
            assertEquals("zhajinhua", gs.getString("gameType"))
            assertEquals("betting", gs.getString("phase"))
        } finally {
            mgr.shutdown()
        }
    }
}
