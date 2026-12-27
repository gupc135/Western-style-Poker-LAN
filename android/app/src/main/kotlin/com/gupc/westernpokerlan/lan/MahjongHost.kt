package com.gupc.westernpokerlan.lan

import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.javascript.Context
import org.mozilla.javascript.Function
import org.mozilla.javascript.Scriptable
import org.mozilla.javascript.RhinoException
import java.security.SecureRandom

// Each table owns a private interpreter in the foreground host service. The
// manager serializes calls, including from the timeout thread. No WebView,
// network-loaded script, Java host objects or player-supplied code are used.
typealias MahjongHost = ScriptTableHost
class ScriptTableHost(type: String, inputs: List<EnginePlayerInput>, source: (String) -> String) :
    PartnershipEngine(type, inputs) {
    companion object {
        val bluffModes = setOf("bluffcard","bluffdice")
        val sizes = mapOf("mahclassic" to 136, "mahblood" to 108, "mahred" to 112, "mahstar" to 84)
        private const val DRIVER = """
            (function(){
              let t=typeof BluffCore==="undefined"?MahjongTable:BluffCore,s=null;
              return function(method,json){
                let data=JSON.parse(json);
                if(method==="ranges")return JSON.stringify({n:t.ranges(data.mode)});
                if(method==="view")return JSON.stringify(t.view(s,data.i));
                if(method==="suggest")return JSON.stringify(t.suggest(s));
                if(method==="start")s=t.start(data.mode,s,data.indices);
                else t.act(s,data.i,data.move);
                return JSON.stringify({phase:s.phase,actor:t.actor(s),
                   delta:s.players.map(p=>p.score-p.start)});
              };
            })()
        """
    }
    private val random = SecureRandom()
    private val scope: Scriptable
    private val driver: Function

    private fun context(): Context = Context.enter().apply {
        setInterpretedMode(true)
        languageVersion = Context.VERSION_ECMASCRIPT
    }

    init {
        val cx = context()
        try {
            scope = cx.initSafeStandardObjects()
            val scripts = if (type in bluffModes) listOf("bluffCore") else listOf("mahjongCore","mahjongTable")
            for (name in scripts) {
                cx.evaluateString(scope, source(name), name, 1, null)
            }
            driver = cx.evaluateString(scope, DRIVER, "mahjongHost", 1, null) as Function
        } finally {
            Context.exit()
        }
    }

    private fun call(method: String, data: JSONObject = JSONObject()): JSONObject {
        val cx = context()
        try {
            val raw = driver.call(cx,scope,scope,arrayOf<Any>(method,data.toString()))
            return JSONObject(Context.toString(raw))
        } catch (e: RhinoException) {
            throw EngineException(if(type in bluffModes) "BLUFF_RULE" else "MAHJONG_RULE","此操作不可用，请按牌桌提示重新选择")
        } finally {
            Context.exit()
        }
    }

    private fun update(state: JSONObject) {
        turnSeat = state.getInt("actor")
        phase = state.getString("phase")
        val changes = state.getJSONArray("delta")
        players.forEachIndexed { i, p ->
            p.delta = changes.getInt(i)
            p.winner = phase == "ended" && p.delta > 0
        }
    }

    override fun start() {
        val indices = JSONArray()
        if (type in bluffModes) {
            val ranges = call("ranges",teamJson("mode" to type)).getJSONArray("n")
            for (i in 0 until ranges.length()) indices.put(random.nextInt(ranges.getInt(i)))
        } else {
            for (n in sizes.getValue(type) downTo 2) indices.put(random.nextInt(n))
            indices.put(random.nextInt(3))
        }
        update(call("start",teamJson("indices" to indices,"mode" to type)))
    }

    override fun apply(move: JSONObject) {
        val input = JSONObject()
        for (key in listOf("action","arg","round","seq")) if (move.has(key)) input.put(key,move.get(key))
        update(call("act",teamJson("i" to turnSeat,"move" to input)))
    }

    override fun suggest() = call("suggest")

    override fun project(view: JSONObject, mine: Boolean) {
        view.put("table",call("view",teamJson("i" to view.getInt("mySeat"))))
    }
}
