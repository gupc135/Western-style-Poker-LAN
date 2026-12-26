package com.gupc.westernpokerlan.lan

import org.json.JSONObject

private val faces = listOf("","","2","3","4","5","6","7","8","9","10","J","Q","K","A","","小王","大王")
private val names = mapOf("single" to "单张","pair" to "对子","triple" to "三张","full" to "三带对",
    "straight" to "顺子","pairs" to "三连对","plane" to "钢板","flush" to "同花顺","bomb" to "炸弹","four" to "四大天王")
private fun power(rank: Int, level: Int) = if (rank==level) 15 else rank
private fun Int.wild(level: Int) = suit()==1 && rank()==level
internal data class GdPlay(val type: String, val rank: Int, val strength: Int, val tier: Int, val ids: List<Int>, val suffix: String) {
    val code get() = "$type-$rank-${ids.size}-$suffix"
    val label get() = if (type=="four") "四大天王" else (if(type=="bomb") "${ids.size}张" else "")+names[type]+" "+faces[rank]+suffix
    fun beats(other: GdPlay?) = other==null || tier>other.tier || (tier==other.tier && type==other.type && strength>other.strength)
    fun json() = teamJson("type" to type,"rank" to rank,"strength" to strength,"tier" to tier,
        "cardIds" to ids.array(),"cards" to ids.cardsJson(),"code" to code,"label" to label)
}

// Enumerate templates using the same physical IDs, wild rules and interpretation codes as guandanCore.js.
internal fun guandanPlays(hand: List<Int>, level: Int, last: GdPlay?=null, exact: Boolean=false): List<GdPlay> {
    val groups = Array(18) { mutableListOf<Int>() }
    val wild = mutableListOf<Int>()
    hand.forEach { if (it.wild(level)) wild.add(it) else groups[it.rank()].add(it) }
    val result = mutableListOf<GdPlay>()
    fun sized(n: Int) = if (exact) n==hand.size else n<=hand.size
    fun add(type: String, rank: Int, ids: List<Int>, tier: Int=0, suffix: String="") {
        val seq = type=="straight" || type=="pairs" || type=="plane" || type=="flush"
        val move = GdPlay(type,rank,if(seq) rank else power(rank,level),tier,ids,suffix)
        if (move.beats(last)) result.add(move)
    }
    if (sized(1)) hand.forEach { add("single",it.rank(),listOf(it)) }
    if (sized(4) && groups[16].size==2 && groups[17].size==2) add("four",17,groups[16]+groups[17],99)
    val ranks = (2..14).toList()+listOf(16,17)
    fun need(r: Int, n: Int) = maxOf(0,n-groups[r].size)
    for (r in ranks) {
        val max = groups[r].size + if (r>14) 0 else wild.size
        for (n in 2..max) {
            if (!sized(n) || (need(r,n)==n && r!=level)) continue
            val ids = groups[r].take(n)+wild.take(need(r,n))
            if (n<4) add(if(n==2) "pair" else "triple",r,ids) else add("bomb",r,ids,n*2)
        }
        if (!sized(5) || r>14 || need(r,3)>wild.size) continue
        for (pair in ranks) {
            if (pair==r || (pair>14 && need(pair,2)>0)) continue
            val miss=need(r,3)+need(pair,2)
            if (miss>wild.size || (need(pair,2)==2 && pair!=level)) continue
            add("full",r,groups[r].take(3)+groups[pair].take(2)+wild.take(miss),0," 带"+faces[pair])
        }
    }
    for ((type,len,count) in listOf(Triple("straight",5,1),Triple("pairs",3,2),Triple("plane",2,3))) {
        if (!sized(len*count)) continue
        for (hi in len..14) {
            val seq=(hi-len+1..hi).map { if (it==1) 14 else it }
            val picked=seq.flatMap { groups[it].take(count) }.toMutableList()
            val missing=len*count-picked.size
            if (missing>wild.size) continue
            if (type=="straight") {
                for (suit in 0..3) {
                    val natural=seq.mapNotNull { groups[it].find { c -> c.suit()==suit } }
                    if (natural.size+wild.size>=5) add("flush",hi,natural+wild.take(5-natural.size),11)
                }
                if (missing==0 && picked.all { it.suit()==picked.first().suit() }) {
                    val i=seq.indexOfFirst { groups[it].any { c -> c.suit()!=picked.first().suit() } }
                    if (i<0) continue
                    picked[i]=groups[seq[i]].first { it.suit()!=picked.first().suit() }
                }
            }
            add(type,hi,picked+wild.take(missing))
        }
    }
    return result
}

class GuandanTable(inputs: List<EnginePlayerInput>, private val base: Int) : PartnershipEngine("guandan",inputs) {
    private data class Exchange(val from: Int, val to: Int, val card: Int, var done: Boolean=false)
    private val levels = mutableListOf(2,2)
    private var level=2
    private var matchWon=false
    private var previous=-1
    private val out=mutableListOf<Int>()
    private val passed=mutableSetOf<Int>()
    private val exchanges=mutableListOf<Exchange>()
    private val moves=arrayOfNulls<JSONObject>(4)
    private var last: GdPlay?=null
    private var lastSeat=-1
    private fun sortHands() {
        val order = compareByDescending<Int>{power(it.rank(),level)}.thenByDescending { it.suit() }.thenBy { it }
        players.forEach { it.cards.sortWith(order) }
    }

    override fun start() {
        if (matchWon) {
            levels.fill(2)
            out.clear()
        }
        val places = out.toList()
        previous=places.firstOrNull() ?: -1
        level=if(previous<0) 2 else levels[previous%2]
        matchWon=false
        out.clear()
        passed.clear()
        exchanges.clear()
        moves.fill(null)
        last=null
        lastSeat=-1
        turnSeat=(0..3).random()
        phase="playing"
        message="首家自由领出"
        sortHands()
        if (previous<0) return
        val double = places[1]%2==previous%2
        val donors=places.takeLast(if(double) 2 else 1)
        if (donors.flatMap { players[it].cards }.count { it.rank()==17 }==2) {
            turnSeat=previous
            message="双大王抗贡 · 上游先出"
            return
        }
        val offers=donors.map { it to players[it].cards.first { c -> !c.wild(level) } }
            .sortedWith(compareByDescending<Pair<Int,Int>> { power(it.second.rank(),level) }.thenByDescending { (it.first+3)%4==previous })
        offers.forEachIndexed { i,(from,id) ->
            val to=places[i]
            players[from].cards.remove(id)
            players[to].cards.add(id)
            exchanges.add(Exchange(from,to,id))
        }
        sortHands()
        phase="returning"
        turnSeat=previous
        message="请选择一张还牌"
    }

    private fun returns(): List<Int> {
        val hand=players[turnSeat].cards
        return hand.filter { it.rank()<=10 && it.rank()!=level }.ifEmpty { hand.filter { it.rank()==hand.last().rank() } }
    }

    override fun apply(move: JSONObject) {
        val action=move.optString("action")
        val seat=turnSeat
        val p=players[seat]
        if (action=="pass") {
            teamCheck(phase=="playing" && last!=null,"领出或还贡时不能过牌")
            passed.add(seat)
            moves[seat]=teamJson("label" to "过","cards" to emptyList<Int>().array())
        } else {
            val input=move.optJSONArray("cardIds") ?: throw EngineException("INVALID_CARDS","请选择手牌")
            teamCheck(input.length() in 1..10,"出牌数量有误")
            val ids=(0 until input.length()).mapNotNull { input.opt(it) as? Int }.toSet()
            val selected=p.cards.filter { it in ids }
            teamCheck(selected.size==input.length(),"请选择自己的手牌，不能重复")
            if (phase=="returning") {
                teamCheck(action=="return" && selected.size==1 && selected.first() in returns(),"请选一张允许的还牌")
                val x=exchanges.first { !it.done }
                p.cards.remove(selected.first())
                players[x.from].cards.add(selected.first())
                sortHands()
                x.done=true
                val pending=exchanges.find { !it.done }
                phase=if (pending==null) "playing" else "returning"
                turnSeat=pending?.to ?: exchanges.first().from
                message=if (pending==null) "还牌完成 · 进贡方领出" else "请另一位搭档还牌"
                return
            }
            teamCheck(action=="play","未知操作")
            val code=move.optString("code","")
            val play=guandanPlays(selected,level,last,true).filter { code.isEmpty() || it.code==code }
                .maxWithOrNull(compareBy<GdPlay> { it.tier }.thenBy { it.strength })
                ?: throw EngineException("GUANDAN_RULE","牌型不合法或未压过上家")
            if (last==null) moves.fill(null)
            p.cards.removeAll(ids)
            last=play
            moves[seat]=play.json()
            lastSeat=seat
            passed.clear()
            if (p.cards.isEmpty()) {
                out.add(seat)
                if (out.size==3 || (out.size==2 && out[0]%2==out[1]%2)) return finish()
            }
        }
        val next=(1..4).map { (it+seat)%4 }.find { it!=lastSeat && it !in passed && players[it].cards.isNotEmpty() }
        if (next!=null) {
            turnSeat=next
            message="请压牌或过牌"
        } else {
            val wind=players[lastSeat].cards.isEmpty()
            turnSeat=if (wind) (lastSeat+2)%4 else lastSeat
            message=if (wind) "搭档接风 · 任意领出" else "本轮获胜 · 重新领出"
            last=null
            passed.clear()
        }
    }

    private fun finish() {
        out.addAll((0..3).filterNot { it in out })
        val team=out.first()%2
        val gain=4-out.indexOf((out.first()+2)%4)
        matchWon=level==14 && previous%2==team && gain>=2
        levels[team]=minOf(14,levels[team]+gain)
        val stake=minOf(base*gain,players.filter { it.seatIndex%2!=team }.minOf { it.chips })
        players.forEach {
            it.winner=it.seatIndex%2==team
            it.delta=if (it.winner) stake else -stake
            it.chips+=it.delta
        }
        phase="ended"
        turnSeat=-1
        message=if (matchWon) "过 A，赢得整场！" else (if (gain==3) "双上 · " else "")+"升至 "+faces[levels[team]]
    }

    override fun suggest(): JSONObject {
        if (phase=="returning") return teamJson("action" to "return","cardIds" to listOf(returns().last()).array())
        val p=players[turnSeat]
        val plays=guandanPlays(p.cards,level,last)
        val win=plays.firstOrNull { it.ids.size==p.cards.size }
        val pass=teamJson("action" to "pass")
        if (win==null && last!=null && lastSeat%2==turnSeat%2) return pass
        val counts=p.cards.groupingBy { it.rank() }.eachCount()
        val danger=players.any { it.seatIndex%2!=turnSeat%2 && it.cards.size in 1..2 }
        val best=win ?: plays.minByOrNull { play ->
            val split=play.tier==0 && play.ids.any { counts.getValue(it.rank())>=4 }
            play.tier*14 + play.strength - play.ids.size*4 + (if(split) 30 else 0) +
                play.ids.count { it.wild(level) }*6 + (if(danger && play.ids.size==1) 24-play.strength*2 else 0)
        } ?: return pass
        if (win==null && last!=null && best.tier>0 && !danger && p.cards.size>9) return pass
        return teamJson("action" to "play","cardIds" to best.ids.array(),"code" to best.code)
    }

    override fun project(view: JSONObject, mine: Boolean) {
        view.getJSONObject("legalActions").put("canPass",mine && last!=null)
            .put("returnIds",(if (mine && phase=="returning") returns() else emptyList()).array())
        view.put("level",level).put("teamLevels",levels.array()).put("matchWon",matchWon)
            .put("out",out.array()).put("lastPlay",last?.json() ?: JSONObject.NULL).put("lastSeat",lastSeat)
            .put("moves",moves.toList().array()).put("exchanges",exchanges.map {
                teamJson("from" to it.from,"to" to it.to,"card" to it.card.card(),"done" to it.done)
            }.array())
    }
}
