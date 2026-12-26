package com.gupc.westernpokerlan.lan

import org.json.JSONObject

// Seats 0..3 = S,W,N,E. The declarer plays dummy but the trick records dummy's seat.
class BridgeTable(inputs: List<EnginePlayerInput>) : PartnershipEngine("bridge",inputs) {
    private data class Call(val seat: Int,val action: Any)
    private data class Play(val seat: Int,val id: Int)
    private val auction = mutableListOf<Call>()
    private val trick = mutableListOf<Play>()
    private var last = listOf<Play>()
    private var bid = -1
    private var bidder = -1
    private var factor = 1
    private var passes = 0
    private var dealer = 0
    private var score = 0
    private var declarer = -1
    private var dummy = -1
    private var played = 0
    private val totals = mutableListOf(0,0)
    private val tricks = mutableListOf(0,0)
    private var vulnerable = listOf(false,false)
    override val actorSeat get() = if (phase=="playing" && turnSeat==dummy) declarer else turnSeat

    override fun start() {
        val board = (handNo-1)%16
        dealer = (board+2)%4
        val v = (board+board/4)%4
        vulnerable = listOf(v and 1 != 0, v and 2 != 0)
        auction.clear()
        trick.clear()
        last = emptyList()
        bid = -1
        bidder = -1
        factor = 1
        passes = 0
        score = 0
        declarer = -1
        dummy = -1
        played = 0
        tricks.fill(0)
        phase = "auction"
        turnSeat = dealer
    }

    private fun legal(): List<Any> {
        if (phase=="auction") return buildList {
            add("pass")
            addAll(bid+1..34)
            val opponent = bid>=0 && bidder%2!=turnSeat%2
            if (opponent && factor==1) add("double")
            if (!opponent && factor==2) add("redouble")
        }
        if (phase!="playing") return emptyList()
        val cards = players[turnSeat].cards
        val suit = trick.firstOrNull()?.id?.suit()
        return cards.filter { it.suit()==suit }.ifEmpty { cards }
    }

    private fun best(plays: List<Play>): Play = plays.maxBy {
        it.id.rank() + when (it.id.suit()) {bid%5 -> 40; plays.first().id.suit() -> 20; else -> 0}
    }

    override fun apply(move: JSONObject) {
        val value = move.opt("value") ?: throw EngineException("BRIDGE_RULE","请选择叫品或手牌")
        val calling = phase=="auction"
        teamCheck(move.optString("action")== (if (calling) "call" else "play") && value in legal(),"叫牌或跟牌不合法")
        val seat = turnSeat
        if (calling) {
            auction.add(Call(seat,value))
            if (value=="pass") passes++ else {
                passes = 0
                if (value is Int) {
                    bid = value
                    bidder = seat
                    factor = 1
                } else factor *= 2
            }
            turnSeat = (seat+1)%4
            if (passes==4 && bid<0) {
                phase="ended"
                turnSeat=-1
                message="四家不叫 · 流局"
            } else if (passes==3 && bid>=0) {
                declarer = auction.first { it.seat%2==bidder%2 && it.action is Int && it.action%5==bid%5 }.seat
                dummy = (declarer+2)%4
                phase = "playing"
                turnSeat = (declarer+1)%4
            }
            return
        }
        val card = value as Int
        players[seat].cards.remove(card)
        played++
        trick.add(Play(seat,card))
        if (trick.size<4) {
            turnSeat = (seat+1)%4
            return
        }
        turnSeat = best(trick).seat
        tricks[turnSeat%2]++
        last = trick.toList()
        trick.clear()
        if (played<52) return
        val side = declarer%2
        score = points(bid,factor,vulnerable[side],tricks[side]) * (if(side==0) 1 else -1)
        val win = if (score>0) 0 else 1
        totals[win] += kotlin.math.abs(score)
        players.forEach { it.winner = it.seatIndex%2==win }
        turnSeat=-1
        phase="ended"
        val diff = tricks[side]-bid/5-7
        val result = when { diff==0 -> "完成";diff>0 -> "超 $diff 墩";else -> "宕 ${-diff} 墩" }
        val name = (bid/5+1).toString()+listOf("♣","♦","♥","♠","NT")[bid%5]+when(factor){2->" X";4->" XX";else->""}
        message = "南西北东"[declarer]+"家 $name · $result · 南北 "+(if(score>0) "+" else "")+score
    }

    private fun chooseBid(): Any {
        val hand = players[turnSeat].cards
        val points = hand.sumOf { (it.rank()-10).coerceAtLeast(0) }
        val lengths = (0..3).map { s -> hand.count { it.suit()==s } }
        val long = lengths.lastIndexOf(lengths.max())
        val balanced = lengths.min()>=2 && lengths.count { it==2 }<=1
        if (auction.any { it.seat==turnSeat && it.action is Int }) return "pass"
        val partner = auction.firstOrNull { it.seat==(turnSeat+2)%4 && it.action is Int }?.action as? Int
        if (partner!=null) {
            val suit = partner%5
            if (suit==4 && points>=9 && bid<14) return 14
            if (suit!=4 && lengths[suit]>=3 && points>=6) {
                val raise=suit+5*when { points>=13 -> if(suit<2) 4 else 3; points>=10 -> 2; else -> 1 }
                if (raise>bid) return raise
            }
            if (points>=9 && lengths[long]>=5 && long>bid) return long
            return if (points>=6 && bid<4) 4 else "pass"
        }
        if (balanced && points in 15..17 && bid<4) return 4
        if (balanced && points>=20 && bid<9) return 9
        if (points>=12 && long>bid) return long
        if (points>=14 && lengths[long]>=5 && long+5>bid) return long+5
        return if (points>=17 && "double" in legal()) "double" else "pass"
    }

    override fun suggest(): JSONObject {
        if (phase=="auction") return teamJson("action" to "call","value" to chooseBid())
        val ids = legal().filterIsInstance<Int>().sortedWith(compareBy({it.suit()==bid%5},{it.rank()}))
        val choice = when {
            trick.isEmpty() -> ids.find { it.rank()==14 }
            best(trick).seat%2!=turnSeat%2 -> ids.find { best(trick+Play(turnSeat,it)).seat==turnSeat }
            else -> null
        }
        return teamJson("action" to "play","value" to (choice ?: ids.first()))
    }

    override fun project(view: JSONObject, mine: Boolean) {
        fun List<Play>.json() = map { teamJson("seat" to it.seat,"card" to it.id.card()) }.array()
        view.getJSONObject("legalActions").put("values",(if (mine) legal() else emptyList()).array())
        view.put("dealer",dealer).put("totals",totals.array()).put("vulnerable",vulnerable.array())
            .put("auction",auction.map { teamJson("seat" to it.seat,"action" to it.action) }.array())
            .put("bid",bid).put("bidder",bidder).put("factor",factor).put("declarer",declarer).put("dummy",dummy)
            .put("trick",trick.json()).put("lastTrick",last.json()).put("tricks",tricks.array()).put("score",score)
            .put("playedCount",played).put("dummyCards",(if (played>0) players[dummy].cards else emptyList()).cardsJson())
    }

    companion object {
        fun points(bid: Int, factor: Int, vul: Boolean, taken: Int): Int {
            val strain = bid%5
            val level = bid/5+1
            val extra = taken-level-6
            if (extra<0) {
                val down = -extra
                if (factor==1) return -down*(if(vul) 100 else 50)
                val penalty = if (vul) 200+(down-1)*300 else 100+minOf(2,down-1)*200+maxOf(0,down-3)*300
                return -penalty*factor/2
            }
            val rate = if (strain<2) 20 else 30
            val value = (level*rate+(if(strain==4) 10 else 0))*factor
            val bonus = if (value<100) 50 else if(vul) 500 else 300
            val slam = when(level){7 -> if(vul) 1500 else 1000; 6 -> if(vul) 750 else 500; else -> 0}
            val over = if(factor==1) rate else (if(vul) 200 else 100)*factor/2
            return value+bonus+slam+extra*over+(if(factor==1) 0 else factor*25)
        }
    }
}
