package com.gupc.westernpokerlan.lan

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList

class PartnershipEngineTest {
    private val seats=(0..3).map { EnginePlayerInput("p$it",it,"guest$it") }
    private val room=LanRoom("TEST","p0",RoomConfig())
    private val online=seats.associate { it.playerId to true }

    @Test fun scoringAndCardTemplatesMatchWeb() {
        assertEquals(400,BridgeTable.points(14,1,false,9))
        assertEquals(620,BridgeTable.points(18,1,true,10))
        assertEquals(1430,BridgeTable.points(28,1,true,12))
        assertEquals(1520,BridgeTable.points(34,1,false,13))
        assertEquals(280,BridgeTable.points(6,2,false,9))
        assertEquals(-800,BridgeTable.points(18,2,false,6))
        assertEquals(-1000,BridgeTable.points(18,4,true,8))
        fun types(vararg ids: Int) = guandanPlays(ids.toList(),2,null,true)
        assertTrue(types(13,52).isEmpty())
        assertEquals("four",types(52,53,106,107).single().type)
        assertEquals("bomb-6-4-",types(13,4,17,30).single().code)
        assertEquals("full-5-5- 带小王",types(3,16,29,52,106).single().code)
        val flush=types(4,5,6,7,8).first()
        assertEquals("flush",flush.type)
        assertTrue(flush.beats(types(3,16,29,42,57).single()))
        assertTrue(types(3,16,29,42,57,70).single().beats(flush))
        assertEquals("straight",types(12,0,14,2,3).single().type)
    }

    @Test fun nativeGuandanAndBridgeFinishAndConserve() {
        for (game in listOf(GuandanTable(seats,10),BridgeTable(seats))) {
            repeat(50) {
                game.startHand()
                assertEquals(if (game.type=="bridge") 52 else 108,game.players.flatMap { it.cards }.distinct().size)
                var count=0
                while (game.phase!="ended") {
                    assertTrue(++count<350)
                    val actor=game.actor!!
                    if (count%9==1) {
                        val snapshot=game.view(actor.playerId,room,online)
                        assertTrue(snapshot.getJSONObject("legalActions").getBoolean("isMyTurn"))
                        assertFalse(snapshot.has("players"))
                        for (i in 0..3) assertFalse(snapshot.getJSONArray("seats").getJSONObject(i).has("cards"))
                    }
                    game.act(actor.playerId,game.suggest())
                }
                assertEquals(4000,game.players.sumOf { it.chips })
                if (game.type=="bridge") {
                    val v = game.view("p0",room,online)
                    if (v.getInt("bid")>=0) assertEquals(52,v.getInt("playedCount"))
                } else assertEquals(2,game.players.count { it.winner })
            }
        }
    }

    @Test fun dummyVisibilityAndAuthority() {
        val game=BridgeTable(seats)
        game.startHand()
        fun step(v: Any)=game.act(game.actor!!.playerId,teamJson("action" to "call","value" to v))
        step(3);step("pass");step(8);step("double");step("redouble");step("pass");step("pass");step("pass")
        val before=game.view("p2",room,online)
        assertEquals(2,before.getInt("declarer"))
        assertEquals(4,before.getInt("factor"))
        assertEquals(0,before.getJSONArray("dummyCards").length())
        game.act("p3",game.suggest())
        val after=game.view("p2",room,online)
        assertEquals(0,game.turnSeat)
        assertEquals(2,game.actorSeat)
        assertEquals(13,after.getJSONArray("dummyCards").length())
        assertTrue(game.view("p0",room,online).getJSONObject("legalActions").getJSONArray("values").length()==0)
        assertThrows(EngineException::class.java) { game.act("p0",game.suggest()) }
        assertThrows(EngineException::class.java) { game.act("p2",teamJson("action" to "play","value" to 1000)) }
        game.act("p2",game.suggest())
        assertEquals(12,game.players[0].cards.size)
    }

    private class Session : WsClientSession {
        val sent=CopyOnWriteArrayList<JSONObject>()
        override fun sendText(text: String) { sent.add(JSONObject(text)) }
        override fun close() {}
        fun last(type: String): JSONObject = sent.last { it.getString("type")==type }.getJSONObject("payload")
    }
    @Test fun roomSwitchAndReconnect() {
        val mgr=LanRoomManager(aiDelayMs=60000)
        var session=Session()
        fun send(type:String, payload: JSONObject=JSONObject()) {
            mgr.onTextMessage(session,teamJson("type" to type,"payload" to payload).toString())
            assertFalse(session.sent.last().optString("type")=="error")
        }
        try {
            mgr.onOpen(session)
            send("create_room",teamJson("gameType" to "guandan"))
            val joined=session.last("room_joined")
            assertEquals(4,joined.getJSONObject("room").getInt("totalSeated"))
            send("update_room_config",teamJson("gameType" to "bridge"))
            send("start_game")
            val view=session.last("game_state")
            assertEquals("bridge",view.getString("gameType"))
            mgr.onClose(session)
            session=Session()
            mgr.onOpen(session)
            send("join_room",teamJson("roomCode" to joined.getString("roomCode"),"reconnectToken" to joined.getString("reconnectToken")))
            assertTrue(session.last("room_joined").getBoolean("reconnected"))
            assertEquals(view.getJSONArray("myCards").toString(),session.last("game_state").getJSONArray("myCards").toString())
        } finally { mgr.shutdown() }
    }
}
