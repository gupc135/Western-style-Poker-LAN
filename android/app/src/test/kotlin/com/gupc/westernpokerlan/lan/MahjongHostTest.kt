package com.gupc.westernpokerlan.lan

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class MahjongHostTest {
    @Test fun allVariantsProtectHandsAndFinishOnPhoneHost() {
        for (type in MahjongHost.sizes.keys + ScriptTableHost.bluffModes) {
            val seats = List(if (type == "mahstar") 3 else 4) { EnginePlayerInput("p$it",it,"guest$it") }
            val engine = MahjongHost(type,seats) { File("../../web/js/games/$it.js").readText() }
            val room = LanRoom("TEST","p0",RoomConfig(gameType=type))
            engine.startHand()
            var steps = 0
            while (engine.phase != "ended") {
                assertTrue(++steps <= 1800)
                val actor = engine.actor!!
                val decision = engine.suggest()
                if (steps % 7 == 1) {
                    val view = engine.view(actor.playerId,room,emptyMap()).getJSONObject("table")
                    assertFalse(view.has("wall") || view.has("random") || view.has("moves"))
                    for (i in seats.indices) {
                        val p = view.getJSONArray("players").getJSONObject(i)
                        if (i != actor.seatIndex && !p.optBoolean("shown",false)) assertEquals(0,p.getJSONArray("hand").length())
                    }
                    val other = seats[(actor.seatIndex+1)%seats.size].playerId
                    assertThrows(EngineException::class.java) { engine.act(other,decision) }
                }
                engine.act(actor.playerId,decision)
                assertThrows(EngineException::class.java) { engine.act(actor.playerId,decision) }
            }
            assertEquals(0,engine.players.sumOf { it.delta })
            engine.startHand()
            assertEquals(2,engine.handNo)
        }
    }
}
