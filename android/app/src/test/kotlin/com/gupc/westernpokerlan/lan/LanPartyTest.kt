package com.gupc.westernpokerlan.lan

import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class LanPartyTest {
    private class Peer(val manager: LanRoomManager) : WsClientSession {
        private val inbox = CopyOnWriteArrayList<JSONObject>()
        val expired = CountDownLatch(1)
        init { manager.onOpen(this) }
        override fun sendText(text: String) {
            val event = JSONObject(text)
            inbox.add(event)
            if (event.optString("type") == "room_state" && text.contains("断线超过 3 分钟"))
                expired.countDown()
        }
        override fun close() = manager.onClose(this)
        fun last(type: String) = inbox.last { it.getString("type") == type }.getJSONObject("payload")
        fun room() = inbox.last { it.optString("type") in listOf("room_joined","room_state") }
            .getJSONObject("payload").getJSONObject("room")
        fun party() = room().getJSONObject("party")
        fun send(type: String, data: JSONObject = JSONObject(), error: String? = null) {
            if (type !in listOf("create_room","join_room") && !data.has("partyKey"))
                data.put("partyKey", party().getString("key"))
            val start = inbox.size
            manager.onTextMessage(this, teamJson("type" to type, "payload" to data).toString())
            val rejected = inbox.drop(start).firstOrNull { it.getString("type") == "error" }
            assertEquals(error, rejected?.getJSONObject("payload")?.getString("code"))
        }
    }

    private fun host(manager: LanRoomManager, game: String = "doudizhu"): Peer = Peer(manager).apply {
        assertEquals(1, last("connected").getInt("partyVersion"))
        send("create_room", teamJson("partyVersion" to 1, "party" to true, "gameType" to game))
    }

    private fun join(a: Peer) = Peer(a.manager).apply {
        send("join_room", teamJson("roomCode" to a.room().getString("roomCode"), "partyVersion" to 1))
    }

    @Test fun switchAcrossEnginesAndTransferOnDisconnect() {
        val manager = LanRoomManager(aiDelayMs = 60_000L)
        try {
            val a = host(manager, "bluffcard")
            val original = a.last("room_joined")
            val code = original.getString("roomCode")
            assertEquals(0, manager.listRoomsJson().length())
            val legacy = Peer(manager)
            legacy.send("join_room", teamJson("roomCode" to code), "PARTY_VERSION")
            val b = join(a)
            val c = join(a)
            val d = join(a)
            val key = a.party().getString("key")
            a.send("switch_game", teamJson("gameType" to "doudizhu"), "TOO_MANY_HUMANS_FOR_DDZ")
            assertEquals(key, a.party().getString("key"))
            d.send("leave_room")
            a.send("switch_game", teamJson("gameType" to "bluffdice"))
            assertEquals(4, a.room().getInt("totalSeated"))
            a.send("switch_game", teamJson("gameType" to "doudizhu"))
            assertEquals(3, a.room().getInt("totalSeated"))
            assertFalse(a.room().getBoolean("canStart"))
            a.send("update_room_config", teamJson("walletMode" to "real"), "PARTY_CASUAL")
            b.send("toggle_ready")
            c.send("toggle_ready")
            a.send("start_game")
            assertTrue(b.last("game_state").getBoolean("party"))
            a.send("player_action", teamJson("partyKey" to key), "PARTY_STALE")
            a.close()
            assertEquals(b.last("room_joined").getString("playerId"), b.room().getString("hostId"))
            assertEquals(1, b.party().getJSONArray("waiting").length())
            b.send("next_hand", error = "PARTY_PAUSED")
            val back = Peer(manager)
            val credentials = teamJson("roomCode" to code, "partyVersion" to 1,
                "reconnectToken" to original.getString("reconnectToken"), "partyId" to b.party().getString("id"))
            back.send("join_room", credentials)
            assertTrue(back.last("room_joined").getBoolean("reconnected"))
            assertEquals(b.last("room_joined").getString("playerId"), back.room().getString("hostId"))
            assertEquals(0, back.party().getJSONArray("waiting").length())
            b.send("return_to_lobby", error = "GAME_IN_PROGRESS")
            back.send("leave_room")
            assertEquals("lobby", b.room().getString("status"))
            assertEquals(1, b.party().getJSONArray("history").length())
            back.send("join_room", credentials, "PARTY_EXPIRED")
            c.send("end_party", error = "NOT_HOST")
            b.send("end_party")
            assertEquals(1, c.last("party_ended").getJSONArray("history").length())
            assertEquals(0, manager.getActiveRoomCount())
        } finally { manager.shutdown() }
    }

    @Test fun expiryUsesStrictBoundaryAndCancelsOnlyOneHand() {
        val party = LanParty()
        val seat = HumanPlayer("p", "private", 0, "甲", "", true, false, 1000, disconnectedAt = 50L)
        assertFalse(party.expired(seat, 180_050L))
        assertTrue(party.expired(seat, 180_051L))
        val manager = LanRoomManager(aiDelayMs = 60_000L, partyHoldMs = 60L,
            mahjongSource = { File("../../web/js/games/$it.js").readText() })
        try {
            val a = host(manager, "bluffdice")
            val b = join(a)
            b.send("toggle_ready")
            a.send("start_game")
            a.close()
            assertTrue(b.expired.await(4, TimeUnit.SECONDS))
            val row = b.party().getJSONArray("history").getJSONObject(0)
            assertEquals("断线超过 3 分钟", row.getString("reason"))
            assertFalse(row.getJSONArray("players").getJSONObject(0).has("delta"))
            assertEquals(1, b.room().getInt("humanCount"))
            assertEquals("lobby", b.room().getString("status"))
        } finally { manager.shutdown() }
    }

    @Test fun reportKeepsPublicResultsAndStableMemberNumbers() {
        val party = LanParty()
        val room = LanRoom("TEST", "p0", RoomConfig())
        repeat(3) { i ->
            room.players["p$i"] = HumanPlayer("p$i", "secret$i", i, "同名", "", true, true, 1000)
        }
        for (mode in LanParty.modes) {
            val count = if (mode == "doudizhu") 3 else 4
            val seats = List(count) { EnginePlayerInput("p$it", it, "同名", isAI = it == 3) }
            room.config = RoomConfig(gameType = mode)
            if (mode == "doudizhu") {
                val ddz = DoudizhuEngine(playerInputs = seats)
                room.activeEngine = ActiveGameEngine.Doudizhu(ddz)
                ddz.startHand()
                party.begin(room, seats)
                var steps = 0
                while (ddz.phase != "ended") {
                    assertTrue(++steps < 500)
                    ddz.autoActForTimeout(ddz.getPlayerBySeat(ddz.turnSeat)!!.playerId, false)
                }
            } else {
                val game = ScriptTableHost(mode, seats) { File("../../web/js/games/$it.js").readText() }
                room.activeEngine = ActiveGameEngine.PairGame(game)
                game.startHand()
                party.begin(room, seats)
                var steps = 0
                while (game.phase != "ended") {
                    assertTrue(++steps <= 1800)
                    game.act(game.actor!!.playerId, game.suggest())
                }
            }
            party.finish(room)
            party.finish(room, "late event")
        }
        val report = party.report()
        val rows = report.getJSONArray("history")
        assertEquals(3, rows.length())
        for (i in 0..2) {
            val row = rows.getJSONObject(i)
            assertEquals(i + 1, row.getInt("number"))
            val seats = row.getJSONArray("players")
            assertEquals(0, (0 until seats.length()).sumOf { seats.getJSONObject(it).getInt("delta") })
            for (j in 0..2) assertEquals(j + 1, seats.getJSONObject(j).getInt("member"))
        }
        for (hidden in listOf("secret","reconnectToken","playerId","cards","diceValues","roomCode"))
            assertFalse(report.toString().contains(hidden))
    }
}
