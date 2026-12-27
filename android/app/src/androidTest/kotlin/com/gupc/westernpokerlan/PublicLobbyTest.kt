package com.gupc.westernpokerlan

import android.app.Activity
import android.content.Intent
import android.content.pm.ActivityInfo
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/** Explicit device checks. Public practice rooms only, with no wallet actions. */
@RunWith(AndroidJUnit4::class)
class PublicLobbyTest {
    private val driver = InstrumentationRegistry.getInstrumentation()
    private val args = InstrumentationRegistry.getArguments()
    private val host = "47.95.31.200"

    private fun report(message: String) {
        driver.sendStatus(2, Bundle().apply { putString("stream", "\n$message\n") })
    }

    @Test fun tls13WithSystemTrust() {
        assumeTrue(args.getString("publicLobby") == "true" && Build.VERSION.SDK_INT >= 29)
        val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
        for (path in listOf("/api/health", "/api/economy/catalog", "/art/frontier.png")) {
            val start = SystemClock.elapsedRealtime()
            Socket().use { tcp ->
                tcp.connect(InetSocketAddress(host,443),6000)
                (factory.createSocket(tcp,host,443,true) as SSLSocket).use { s ->
                    s.soTimeout = 8500
                    s.enabledProtocols = arrayOf("TLSv1.3")
                    s.sslParameters = s.sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }
                    s.startHandshake()
                    assertEquals("TLSv1.3", s.session.protocol)
                    val message = "GET $path HTTP/1.1\r\nHost: $host\r\n" +
                        "User-Agent: Mozilla/5.0 WesternPoker/AndroidCheck\r\nConnection: close\r\n\r\n"
                    s.outputStream.write(message.toByteArray(Charsets.US_ASCII))
                    val bytes = s.inputStream.readBytes()
                    val status = String(bytes,0,minOf(bytes.size,20),Charsets.US_ASCII)
                    assertTrue(status, status.startsWith("HTTP/1.1 200"))
                    if (path.endsWith("png")) assertTrue(bytes.size > 2_300_000)
                    report("Android TLS1.3 verified $path HTTP 200 bytes=${bytes.size} ms=${SystemClock.elapsedRealtime()-start}")
                }
            }
        }
    }

    private fun findWebView(root: View): WebView? {
        if (root is WebView) return root
        if (root is ViewGroup) for (i in 0 until root.childCount) {
            findWebView(root.getChildAt(i))?.let { return it }
        }
        return null
    }

    private fun read(a: Activity, expression: String): String {
        val result = ArrayBlockingQueue<String>(1)
        driver.runOnMainSync {
            val w = findWebView(a.window.decorView)
            if (w == null || w.url?.startsWith("file:///android_asset/web/") != true) result.offer("no view")
            else w.evaluateJavascript(expression) { result.offer(it ?: "null") }
        }
        return result.poll(3, TimeUnit.SECONDS) ?: "no callback"
    }

    private fun waitFor(a: Activity, expression: String, ms: Long = 14000) {
        val end = SystemClock.elapsedRealtime() + ms
        do {
            if (read(a,expression) == "true") return
            SystemClock.sleep(180)
        } while (SystemClock.elapsedRealtime() < end)
        val state = read(a, """[document.readyState,document.querySelector('#lan-conn-pill')?.textContent,
            document.querySelector('#lan-rooms-status')?.textContent,window.__testRead]""")
        fail("Timeout $expression $state")
    }

    private fun menuItem(label: String): AccessibilityNodeInfo {
        fun find(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
            if (node == null || node.packageName?.toString() != driver.targetContext.packageName) return null
            // The recent-games row may contain both submodes before the main picker.
            val matches = if (label == "吹牛B") node.text?.toString() == label else node.text?.contains(label) == true
            if (node.isVisibleToUser && matches) return node
            for (i in 0 until node.childCount) find(node.getChild(i))?.let { return it }
            return null
        }
        val end = SystemClock.elapsedRealtime() + 8500
        do {
            find(driver.uiAutomation.rootInActiveWindow)?.let { return it }
            SystemClock.sleep(180)
        } while (SystemClock.elapsedRealtime() < end)
        throw AssertionError("Missing menu item: $label")
    }

    private fun choose(label: String) {
        var node = menuItem(label)
        while (!node.isClickable) node = node.parent ?: throw AssertionError("Not clickable: $label")
        assertTrue(label, node.performAction(AccessibilityNodeInfo.ACTION_CLICK))
        driver.waitForIdleSync()
    }

    private fun verifyHome(a: Activity) {
        val home = listOf("本地游玩", "联机游玩", "我的酒馆")
        val games = mapOf(
            "多米诺骨牌" to "domino", "快刀戳指缝" to "knife",
            "德州扑克" to "holdem", "经典 21 点" to "blackjack", "欢乐斗地主" to "doudizhu",
            "明牌斗牛" to "niuniu", "炸金花" to "zhajinhua", "拖拉机" to "tuolaji", "升级 80 分" to "tractor",
            "掼蛋" to "guandan", "桥牌" to "bridge",
        )
        fun verify(label: String) {
            home.forEach { menuItem(it) }
            report(label)
            if (args.getString("capture") == "true") SystemClock.sleep(1800)
        }
        val orientation = a.requestedOrientation
        try {
            driver.runOnMainSync { a.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
            SystemClock.sleep(850)
            verify("Portrait home OK")
            choose("本地游玩")
            games.keys.forEach { menuItem(it) }
            report("Local selection OK")
            if (args.getString("capture") == "true") SystemClock.sleep(1800)
            choose("返回主菜单")
            menuItem("我的酒馆")
            driver.runOnMainSync { a.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
            SystemClock.sleep(1050)
            verify("Landscape home OK")
        } finally {
            driver.runOnMainSync { a.requestedOrientation = orientation }
            SystemClock.sleep(850)
        }
        for ((label, mode) in games) {
            if (args.getString("partners") == "true" && mode !in setOf("guandan","bridge")) continue
            choose("本地游玩")
            choose(label)
            waitFor(a, "window.__WSP_APP_BOOTED__ && document.querySelector('#$mode-view.active')?.getBoundingClientRect().width > 0")
            val ready = """document.querySelector('#resume-dialog').hidden &&
                /已存|已同步/.test(document.getElementById('save-status').textContent)"""
            val choice = "document.querySelector('.resume-actions button.gold')?.textContent.includes('继续')"
            waitFor(a, "($ready) || ($choice)")
            if (read(a, choice) == "true") {
                assertEquals("true",read(a, "document.querySelectorAll('.resume-actions button').length === 3"))
                if (args.getString("cloudSaves") == "true" && mode == "knife") {
                    report("Cloud choice visible")
                    if (args.getString("capture") == "true") SystemClock.sleep(1600)
                }
                read(a, "document.querySelector('.resume-actions button.gold').click()")
            }
            waitFor(a, ready)
            if (args.getString("cloudSaves") == "true") {
                val pair = mode in setOf("guandan","bridge")
                val turn = """!!document.querySelector('#$mode-view .pt-table[data-turn=you]')"""
                if (pair) {
                    waitFor(a,turn)
                    read(a,"document.querySelector('#$mode-view .pt-hint').click()")
                    if (mode == "guandan") {
                        read(a,"document.querySelector('#guandan-view .pt-play:not(:disabled)')?.click()")
                        if (read(a,turn) == "true") read(a,"document.querySelector('#guandan-view .pt-pass').click()")
                    } else {
                        read(a,"document.querySelector('#bridge-view .pt-call.pt-gold, #bridge-view .pt-card[aria-pressed=true]')?.click()")
                    }
                    waitFor(a,"($turn) || !!document.querySelector('#$mode-view .pt-table[data-phase=ended]')")
                }
                waitFor(a,"document.getElementById('save-status').textContent === '已同步云端'")
                read(a,"""(async () => {
                  try {
                    const client = window.ProfileClient;
                    const key = "wsp_game_v1:" + client.getApiBase() + "/" + client.getProfile().username.toLowerCase() + ":$mode";
                    const before = JSON.parse(localStorage.getItem(key));
                    const result = await client.gameSave("$mode");
                    window.__testRead = !before.dirty && result.slot?.id === before.slot.id &&
                      JSON.stringify(result.slot.state) === JSON.stringify(before.slot.state) ? "match" : "mismatch";
                  } catch (e) {window.__testRead = e.code || e.name}
                })()""")
                waitFor(a, "window.__testRead === 'match'")
                report("Cloud readback matched: $mode")
                if (pair) {
                    if (args.getString("capture") == "true") SystemClock.sleep(1800)
                    val cards = """JSON.stringify([...document.querySelectorAll('#$mode-view .pt-card')].map(c=>c.dataset.card))"""
                    val savedHand = read(a,cards)
                    read(a, "document.getElementById('home-menu-btn').click(); document.querySelector('#leave-dialog[open] #leave-confirm')?.click()")
                    menuItem("联机游玩")
                    choose("本地游玩")
                    choose(label)
                    waitFor(a,choice)
                    read(a, "document.querySelector('.resume-actions button.gold').click()")
                    waitFor(a,"document.querySelector('#$mode-view .pt-table') != null && ($ready)")
                    assertEquals(savedHand,read(a,cards))
                    report("Restored hand matched: $mode")
                }
            } else if (mode == "domino" || mode == "knife") {
                val key = """'wsp_game_v1:' + (ProfileClient.isLoggedIn() ?
                    ProfileClient.getApiBase() + '/' + ProfileClient.getProfile().username.toLowerCase() : 'guest') + ':$mode'"""
                val state = "JSON.parse(localStorage.getItem($key)).slot.state"
                report("Ready: $mode " + read(a,"[ProfileClient.isLoggedIn(), document.getElementById('save-status').textContent, $state.phase]"))
                if (mode == "domino") {
                    if (read(a,"$state.line.length") == "0") read(a, "document.querySelector('.bone-hand button:not(:disabled)')?.click()")
                    report("After move " + read(a,"[document.querySelectorAll('.bone-chain .bone').length,$state.line.length]"))
                    waitFor(a, "$state.line.length >= 1")
                } else {
                    read(a, """document.querySelector('.saloon-choices button').click();
                        document.querySelector('.knife-desk .lit')?.click();
                        document.querySelector('.saloon-choices button').click()""")
                    waitFor(a, "$state.hits >= 1 && $state.phase === 'paused'")
                }
                val progress = if (mode == "knife") "$state.score" else "JSON.stringify($state.hand)"
                val before = read(a,progress)
                report("Progress stored: $mode")
                if (args.getString("capture") == "true") SystemClock.sleep(1600)
                read(a, "document.getElementById('home-menu-btn').click(); document.querySelector('#leave-dialog[open] #leave-confirm')?.click()")
                menuItem("联机游玩")
                choose("本地游玩")
                choose(label)
                waitFor(a, choice)
                report("Continue dialog: $mode")
                if (args.getString("capture") == "true") SystemClock.sleep(1600)
                read(a, "document.querySelector('.resume-actions button.gold').click()")
                waitFor(a, ready)
                assertEquals(before, read(a,progress))
                report("Restored: $mode")
            }
            read(a, "document.getElementById('home-menu-btn').click(); document.querySelector('#leave-dialog[open] #leave-confirm')?.click()")
            menuItem("联机游玩")
            report("Local table and return OK: $mode")
        }
        choose("我的酒馆")
        waitFor(a,"document.querySelector('[data-tv=close]')?.getBoundingClientRect().width > 0")
        read(a,"document.querySelector('[data-tv=go-login], [data-tv=profile]').click()")
        waitFor(a,"document.querySelector('#profile-modal-overlay:not(.hidden) .pf-dialog')?.getBoundingClientRect().width > 0")
        report("Tavern and profile opened")
        read(a,"window.ProfileModal.close(); document.getElementById('home-menu-btn').click()")
    }

    private fun verifyPairRoom(a: Activity, game: String, network: String) {
        val stage = "#lan-$game-stage"
        waitFor(a,"!document.querySelector('#lan-entry-panel').classList.contains('hidden')")
        assertEquals("true",read(a,"!localStorage.getItem('wsp_lan_session_v2')"))
        val option = "document.querySelector('#lan-create-game-picker [data-game=$game]')"
        waitFor(a,"!$option.disabled")
        read(a,"""$option.click()
            document.querySelector('#lan-create-wallet-mode').value='casual';
            document.querySelector('#lan-create-btn').click()""")
        try {
            waitFor(a, "!document.querySelector('#lan-room-panel').classList.contains('hidden')")
            val code=read(a,"document.querySelector('#lan-room-code-display').textContent").trim('"')
            assertTrue(Regex("[A-Z0-9]{4}").matches(code))
            report("Table $network $game $code")
            waitFor(a,"document.querySelector('#lan-room-panel').textContent.includes('联机验证') && !document.querySelector('#lan-start-btn').disabled",30000)
            read(a,"document.querySelector('#lan-start-btn').click()")
            val turn = """!!document.querySelector('$stage .pt-table[data-turn=you]')"""
            waitFor(a,turn,25000)
            assertEquals(if(game=="bridge") "13" else "27",read(a,"document.querySelectorAll('$stage .pt-card').length"))
            if (game=="guandan") {
                read(a,"document.querySelector('$stage .pt-hint').click()")
                report("Ready $network $game")
                SystemClock.sleep(1450)
                read(a,"""(document.querySelector('$stage .pt-play:not(:disabled)') ||
                    document.querySelector('$stage .pt-pass')).click()""")
                waitFor(a,"!!document.querySelector('$stage .pt-table[data-turn=others]')")
            } else {
                waitFor(a,"!!document.querySelector('$stage .pt-table[data-phase=auction]')")
                // Host calls a genuine legal bid. Let the other seats respond before checking the dummy.
                read(a,"document.querySelector('$stage .pt-bids .pt-call:not(:disabled)').click()")
                waitFor(a,"!!document.querySelector('$stage .pt-table[data-phase=playing]')",30000)
                waitFor(a,"!!document.querySelector('$stage .pt-seat .pt-minis') || ($turn)")
                val hand=read(a, "document.querySelector('$stage .pt-pos0 b').textContent")
                if (!hand.contains("明手")) {
                    waitFor(a,turn,20000)
                    read(a,"document.querySelector('$stage .pt-hint').click()")
                    waitFor(a,"!!document.querySelector('$stage .pt-card[aria-pressed=true]:not(:disabled)')")
                }
                report("Ready $network $game")
                SystemClock.sleep(1450)
                if (!hand.contains("明手")) {
                    read(a,"document.querySelector('$stage .pt-card[aria-pressed=true]').click()")
                    waitFor(a,"!!document.querySelector('$stage .pt-pos0 .pt-minis') || !!document.querySelector('$stage .pt-table[data-turn=others]')")
                }
                waitFor(a,"!!document.querySelector('$stage .pt-dummy') || document.querySelector('$stage .pt-pos0 b').textContent.includes('明手')")
            }
            report("Action confirmed $network $game")
            SystemClock.sleep(1800)
        } finally {
            read(a,"document.querySelector('#lan-leave-btn').click(); document.querySelector('#leave-dialog[open] #leave-confirm')?.click()")
            waitFor(a,"!document.querySelector('#lan-entry-panel').classList.contains('hidden')")
            SystemClock.sleep(1000)
        }
    }

    // The app hosts and plays its own seat. An independent WebSocket guest uses
    // the advertised Wi-Fi address (or WSS). Other seats may join from a PC.
    private fun verifyNetworkMahjong(a: Activity, via: String) {
        val address = if (via=="cloud") "wss://$host/ws" else {
            val ip=read(a,"window.AndroidLanBridge.getLocalIp()").trim('"')
            require(Regex("""(?:10|192\.168|172\.(?:1[6-9]|2[0-9]|3[01]))\.[0-9.]+""").matches(ip))
            "ws://$ip:3000/ws"
        }
        for(mode in listOf("mahclassic","mahblood","mahred","mahstar")){
            val count=if(mode=="mahstar")3 else 4
            val stage="#lan-mahjong-stage"
            waitFor(a,"!!document.querySelector('#lan-entry-panel:not(.hidden)')")
            assertEquals("true",read(a,"!localStorage.getItem('wsp_lan_session_v2')"))
            val option="document.querySelector('#lan-create-game-picker [data-game=$mode]')"
            waitFor(a,"!$option.disabled")
            read(a,"$option.click()")
            assertEquals("true",read(a,"document.querySelector('#lan-create-wallet-mode:disabled')?.value==='casual'"))
            read(a,"document.querySelector('#lan-create-btn').click()")
            try {
                waitFor(a,"!!document.querySelector('#lan-room-panel:not(.hidden)')")
                val code=read(a,"document.querySelector('#lan-room-code-display').textContent").trim('"')
                assertTrue(Regex("[A-Z0-9]{4}").matches(code))
                read(a,"""(()=>{
                    const ws=window.__mjGuest=new WebSocket('$address'), M=MahjongCore;
                    const send=(type,payload={})=>ws.send(JSON.stringify({type,payload}));
                    let last=-1;
                    window.__testRead="opening";
                    ws.onmessage=({data})=>{
                      const {type,payload:v}=JSON.parse(data);
                      if(type==='error'){window.__testRead=v.code;return}
                      if(type==='connected'&&v.teamGames.includes('$mode'))
                        send('join_room',{nickname:'验证来宾',roomCode:'$code'});
                      if(type==='room_joined'){send('toggle_ready',{ready:true});window.__testRead='joined'}
                      if(type==='room_state'&&v.room.humanCount===$count&&v.room.canStart)window.__testRead='full';
                      if(type!=='game_state')return;
                      const t=v.table,i=v.mySeat,p=t.players[i];
                      if(t.mode!=='$mode'||t.players.length!==$count||t.wall||t.rng||t.submitted||
                         (t.phase!=='ended'&&t.players.some((q,k)=>k!==i&&!q.shown&&q.hand.length))){
                        window.__testRead="invalid-private-view";return;
                      }
                      if(t.phase==='ended'){
                        window.__testRead=t.players.reduce((v,x)=>v+x.score,0)===0?'settled':'imbalance';return;
                      }
                      if(t.round>1||t.seq===last||!v.legalActions.isMyTurn)return;
                      last=t.seq;
                      let action=t.phase,arg;
                      if(action==='exchange')arg=M.suggestExchange(p);
                      if(action==='lack')arg=M.familyMin(p);
                      if(action==='claim')action=t.pending.ops.includes('hu')?'hu':'pass';
                      if(action==='playing'){
                        t.wall={length:t.remaining};
                        action=M.own(t).includes('hu')?'hu':'discard';
                        if(action==='discard')arg=M.suggest(t);
                      }
                      send('player_action',{action,arg,seq:t.seq,round:t.round});
                    };
                })()""")
                waitFor(a,"window.__testRead==='joined'")
                report("Table $via $mode $code")
                waitFor(a,"window.__testRead==='full' && !document.querySelector('#lan-start-btn').disabled",25000)
                report("All seats ready $via $mode")
                read(a,"document.querySelector('#lan-start-btn').click()")
                waitFor(a,"!!document.querySelector('$stage .mj-table[data-turn=you]')",22000)
                assertEquals(count.toString(),read(a,"document.querySelectorAll('$stage .mj-seat').length"))
                assertEquals("true",read(a,"document.querySelector('$stage').scrollWidth<=document.querySelector('$stage').clientWidth+1"))
                if(via=="cloud")waitFor(a,"document.body.textContent.includes('已云存')")
                report("Ready $via $mode")
                SystemClock.sleep(1100)
                read(a,"""(()=>{
                    let last=-1;
                    window.__mjPlay=setInterval(()=>{
                      const b=document.querySelector('$stage .mj-table[data-turn=you]');
                      if(!b||last===b.dataset.seq||b.dataset.round!=='1')return;
                      last=b.dataset.seq;
                      const sel=s=>document.querySelector('$stage '+s);
                      if(sel('[data-op=hu]'))sel('[data-op=hu]').click();
                      else if(b.dataset.phase==='claim')sel('.mj-pass').click();
                      else if(b.dataset.phase==='lack')sel('.mj-actions .mj-gold').click();
                      else {
                        sel('.mj-hint').click();
                        sel(b.dataset.phase==='exchange'?'.mj-actions .mj-gold':'.discard').click()
                      }
                    },130);
                })()""")
                waitFor(a,"window.__testRead==='settled' && !!document.querySelector('$stage .mj-ledger')",85000)
                read(a,"clearInterval(window.__mjPlay);document.querySelector('$stage .mj-tool .mj-gold').click()")
                waitFor(a,"!!document.querySelector('$stage .mj-table[data-round=\"2\"]')")
                report("Settled, zero sum, next hand $via $mode")
            } catch (e: AssertionError) {
                report("Table failure $mode " + e.message?.take(210) + " " + read(a,"document.querySelector('#toast-banner')?.textContent?.slice(0,140)"))
                throw e
            } finally {
                read(a,"""clearInterval(window.__mjPlay);
                    if(window.__mjGuest?.readyState===1){
                        window.__mjGuest.send(JSON.stringify({type:'leave_room',payload:{}}));window.__mjGuest.close()
                    }
                    document.querySelector('#lan-leave-btn').click();
                    document.querySelector('#leave-dialog[open] #leave-confirm')?.click()""")
                waitFor(a,"!!document.querySelector('#lan-entry-panel:not(.hidden)')")
                SystemClock.sleep(1050)
            }
        }
    }

    // Opt-in only, on an upgraded device with both bluff saves already synced.
    // Inspect the saved game without playing a turn or starting a fresh game.
    private fun verifyShelf(a: Activity) {
        val orientation = a.requestedOrientation
        try {
            for ((position, label) in listOf(
                ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE to "Landscape",
                ActivityInfo.SCREEN_ORIENTATION_PORTRAIT to "Portrait"
            )) {
                driver.runOnMainSync { a.requestedOrientation = position }
                SystemClock.sleep(1100)
                menuItem("继续上局")
                menuItem("吹牛B · 骰子")
                menuItem("本地游玩")
                menuItem("联机游玩")
                menuItem("我的酒馆")
                report("$label resume visible")
                SystemClock.sleep(1100)
            }
        } finally {
            driver.runOnMainSync { a.requestedOrientation = orientation }
            SystemClock.sleep(600)
        }
        choose("继续上局")
        waitFor(a, "!!document.querySelector('.resume-actions .gold')")
        read(a, "document.querySelector('.resume-actions .gold').click()")
        waitFor(a, "!!document.querySelector('.bf-table[data-mode=bluffdice]')")
        report("Native resume OK, step " + read(a, "document.querySelector('.bf-table').dataset.seq"))
        read(a, """(async()=>{
            window.__testRead='pending';
            try {
                const api=window.ProfileClient;
                for (const mode of ['bluffcard','bluffdice']) {
                    const key="wsp_game_v1:"+api.getApiBase()+"/"+api.getProfile().username.toLowerCase()+":"+mode;
                    const local=JSON.parse(localStorage.getItem(key)), remote=await api.gameSave(mode);
                    if(!local || local.dirty || local.slot.id!==remote.slot.id ||
                        JSON.stringify(local.slot.state)!==JSON.stringify(remote.slot.state))
                        throw Error('mismatch');
                    if (mode==='bluffdice' && String(window.BluffCore.restore(remote.slot.state,mode).seq)!==document.querySelector('.bf-table').dataset.seq)
                        throw Error('step');
                }
                window.__testRead='match';
            }catch(e){window.__testRead=e.name+' '+(e.code||'')}
        })()""")
        waitFor(a, "window.__testRead==='match'", 24000)
        report("Bluff cards and dice: local and cloud states identical")
        read(a, "document.getElementById('home-menu-btn').click()")
        waitFor(a, "!!document.querySelector('#leave-dialog[open] #leave-confirm')")
        read(a, "document.querySelector('#leave-confirm').click()")
        menuItem("联机游玩")
        choose("本地游玩")
        menuItem("最近")
        menuItem("吹牛B · 骰子")
        choose("管理收藏")
        choose("☆ 荒野赌徒")
        try {
            menuItem("★ 荒野赌徒")
            report("Recent and favorite added")
            SystemClock.sleep(1000)
        } finally {
            choose("★ 荒野赌徒")
            menuItem("☆ 荒野赌徒")
        }
        report("Favorite restored")
        choose("收起收藏设置")
        choose("吹牛B")
        waitFor(a, """document.querySelector('.bf-picker h2')?.textContent==='吹牛B' &&
            document.querySelectorAll('.bf-option').length===2""")
        report("Both bluff options visible")
        read(a, "document.getElementById('home-menu-btn').click()")
        menuItem("联机游玩")
    }

    // A companion connects to the real embedded server using the reported room code.
    private fun verifyParty(a: Activity) {
        fun click(selector: String) {
            waitFor(a, "!!document.querySelector('$selector:not(:disabled)')")
            read(a, "document.querySelector('$selector').click()")
        }
        click("#lan-create-game-picker [data-game=bluffcard]")
        waitFor(a, "!!document.querySelector('#party-choice:not(.hidden)')")
        click("#party-create")
        click("#lan-create-btn")
        waitFor(a, "!!window.LanHoldemGame.localPartyCode(3000)")
        val code = read(a, "window.LanHoldemGame.localPartyCode(3000)").trim('"')
        require(Regex("[A-Z0-9]{4}").matches(code))
        choose("联机设置")
        SystemClock.sleep(500)
        choose("停止手机房主")
        menuItem("停止手机房主？")
        choose("继续托管")
        choose("收起 ▲")
        report("Stop warning dismissed, hosting continued")
        report("Alpha table $code")
        waitFor(a, "document.querySelector('#lan-room-panel').innerText.includes('PCguest') && !document.querySelector('#lan-start-btn').disabled", 25000)
        click("#lan-start-btn")
        val playing = """window.LanHoldemGame?.party()?.active===true &&
            !window.LanHoldemGame.party().waiting.length && !!document.querySelector('#lan-bluff-stage .bf-table')"""
        waitFor(a, playing)
        report("Phone party started")
        SystemClock.sleep(1100)
        click("#home-menu-btn")
        click("#leave-dialog[open] #leave-confirm")
        menuItem("回到本机大厅")
        SystemClock.sleep(1600)
        choose("回到本机大厅")
        click("#lan-reconnect-btn:not(.hidden)")
        waitFor(a, playing)
        assertEquals("\"$code\"", read(a, "window.LanHoldemGame.localPartyCode(3000)"))
        report("Phone party reconnected")
        click("#lan-leave-btn")
        click("#leave-dialog[open] #leave-confirm")
        waitFor(a, "!window.LanHoldemGame.inRoom()")
        report("Phone party left")
        if (args.getString("hold")=="true") {
            // Private parties don't appear in /api/rooms. Check the actual room count.
            read(a, """(async()=>{
                window.__testRead='busy';
                while ((await (await fetch('http://127.0.0.1:3000/api/health')).json()).rooms.roomCount)
                    await new Promise(done=>setTimeout(done,1000));
                window.__testRead='empty';
            })()""")
            waitFor(a, "window.__testRead==='empty'", 220000)
        }
    }

    private fun verifyPhoneHost(a: Activity) {
        val version = a.packageManager.getPackageInfo(a.packageName, 0).versionName
        assertEquals("false",read(a,"window.AndroidLanBridge.isEmbeddedHostRunning()"))
        choose("联机设置")
        choose("开启手机房主")
        try {
            waitFor(a,"""window.AndroidLanBridge.isEmbeddedHostRunning() &&
                document.querySelector('#lan-server-url')?.value === 'ws://127.0.0.1:3000/ws' &&
                document.querySelector('#lan-conn-pill')?.classList.contains('ok')""",22000)
            assertEquals("true",read(a,"window.AndroidLanBridge.getCloudServerUrl()==='https://$host'"))
            read(a,"""(async()=>{
                window.__testRead='checking-host';
                const data=await (await fetch('http://127.0.0.1:3000/api/health')).json();
                window.__testRead=data.version;
            })()""")
            waitFor(a,"window.__testRead==='$version-android'")
            report("Phone hosting started, verified $version-android")
            if (args.getString("alpha")=="party") { verifyParty(a); return }
            if (args.getString("bluff")=="phone") { verifyBluffNetwork(a,"phone"); return }
            if (args.getString("phoneMahjong")=="true") {
                verifyNetworkMahjong(a,"phone")
                return
            }
            // Exercise four independent clients through the WLAN address advertised to guests.
            // This also checks that the embedded server is not bound solely to loopback.
            for (mode in listOf("guandan","bridge")) {
                val wlan = read(a,"window.AndroidLanBridge.getLocalIp()").trim('"')
                require(Regex("""(?:10|192\.168|172\.(?:1[6-9]|2[0-9]|3[01]))\.[0-9.]+""").matches(wlan))
                read(a,"""(async()=>{
                    const ip='$wlan',mode='$mode', clients=[];
                    window.__testRead='opening';
                    const wait=async cond=>{for(let n=0;n<360;n++){if(cond())return;await new Promise(r=>setTimeout(r,40))}throw Error('timeout')};
                    try {
                      const resp=await fetch('http://'+ip+':3000/api/health');
                      if ((await resp.json()).version!=='$version-android') throw Error('wrong-host');
                      for (let i=0;i<4;i++){
                        const ws=new WebSocket('ws://'+ip+':3000/ws');
                        const p={ws,send:(type,payload={})=>ws.send(JSON.stringify({type,payload}))};
                        clients.push(p);
                        ws.onmessage=e=>{
                          const {type,payload:v}=JSON.parse(e.data);
                          if(type==='connected'){
                            if(i===0)p.send('create_room',{nickname:'组队验证',gameType:mode,walletMode:'casual'});
                            else p.send('join_room',{roomCode:clients[0].code,nickname:'客户端'+i});
                          }
                          if(type==='room_joined'){p.code=v.roomCode;if(i)p.send('toggle_ready',{ready:true})}
                          if(type==='room_state')p.room=v.room;
                          if(type==='game_state')p.view=v;
                        };
                        await wait(()=>p.code);
                      }
                      const lead=clients[0];
                      await wait(()=>lead.room?.humanCount===4 && lead.room.canStart);
                      lead.send('start_game');
                      await wait(()=>clients.every(c=>c.view));
                      const ids=clients.flatMap(c=>c.view.myCards.map(card=>card.id));
                      if(new Set(ids).size!==(mode==='bridge'?52:108))throw Error('deal');
                      const first=clients.find(c=>c.view.legalActions.isMyTurn);
                      first.send('player_action',mode==='bridge'?{action:'call',value:0}:{action:'play',cardIds:[first.view.myCards[0].id]});
                      await wait(()=>clients.every(c=>c.view.lastEvent.type===(mode==='bridge'?'call':'play')));
                      window.__testRead='wlan-ok';
                    } catch(e){window.__testRead='wlan-'+e.name}
                    finally{
                      for(const c of clients) {
                        if(c.ws.readyState===1)c.send('leave_room');
                        c.ws.close();
                      }
                    }
                })()""")
                waitFor(a,"window.__testRead==='wlan-ok'",20000)
                report("Four local WLAN-address sockets passed $mode")
                SystemClock.sleep(450)
            }
            verifyPairRoom(a,"guandan","phone")
            verifyPairRoom(a,"bridge","phone")
        } finally {
            if (read(a,"window.AndroidLanBridge.isEmbeddedHostRunning()") == "true" &&
                (args.getString("alpha")!="party" || read(a,"window.LanHoldemGame?.inRoom()")=="false")) {
                SystemClock.sleep(1600)
                read(a,"""(async()=>{ const res = await fetch("http://127.0.0.1:3000/api/health");
                    window.__testRead=(await res.json()).rooms.roomCount===0?"empty":"busy"; })()""")
                waitFor(a,"window.__testRead==='empty'",7000)
                choose("联机设置")
                choose("停止手机房主")
                waitFor(a,"!window.AndroidLanBridge.isEmbeddedHostRunning()")
                report("Phone hosting stopped after both guests left")
            }
        }
    }

    // Use only the new mode. Never overwrite an existing decision to start a new run.
    private fun verifyGambler(a: Activity) {
        fun enter() {
            choose("本地游玩")
            choose("荒野赌徒")
            waitFor(a,"""window.__WSP_APP_BOOTED__ && !!document.querySelector('#gambler-view.active') &&
                (!!document.querySelector('.rg-board') || !!document.querySelector('.resume-actions .gold'))""")
            if (read(a,"!!document.querySelector('.resume-actions .gold')") == "true") {
                assertEquals("true",read(a,"document.querySelectorAll('.resume-actions button').length===3"))
                read(a,"document.querySelector('.resume-actions .gold').click()")
            }
            waitFor(a,"!!document.querySelector('.rg-board')")
        }
        fun tap(selector: String) {
            waitFor(a,"!!document.querySelector('$selector:not(:disabled)')")
            read(a,"document.querySelector('$selector').click()")
        }
        fun cloudRead() {
            waitFor(a,"document.getElementById('save-status').textContent==='已同步云端'",20000)
            read(a,"""(async()=>{
                window.__testRead="pending";
                try {
                    const client=window.ProfileClient;
                    const key="wsp_game_v1:"+client.getApiBase()+"/"+client.getProfile().username.toLowerCase()+":gambler";
                    const local=JSON.parse(localStorage.getItem(key)), remote=await client.gameSave("gambler");
                    window.__testRead=!local.dirty && local.slot.id===remote.slot?.id &&
                        JSON.stringify(local.slot.state)===JSON.stringify(remote.slot.state) ? "match":"mismatch";
                }catch(e){ window.__testRead=e.code||e.name }
            })()""")
            waitFor(a,"window.__testRead==='match'")
            report("Gambler cloud readback verified")
        }
        enter()
        if (args.getString("readOnlyRun") != "true" && read(a,"!!document.querySelector('.rg-role')") == "true") {
            report("Gambler welcome")
            SystemClock.sleep(1400)
            tap(".rg-role:last-child")
        }
        // A player's real run may already be between tables or at its final result.
        val fingerprint = """JSON.stringify([document.querySelector('.rg-board').textContent,
            [...document.querySelectorAll('.rg-card')].map(c=>[c.dataset.card,c.getAttribute('aria-pressed'),c.className])])"""
        val scene = """document.querySelector('.rg-board').lastElementChild.className"""
        report("Gambler scene " + read(a,scene))
        if (args.getString("readOnlyRun") != "true") {
            waitFor(a,"document.querySelectorAll('.rg-card').length===7")
            if(read(a,"!!document.querySelector('.rg-spin:not(:disabled)')")=="true") tap(".rg-spin")
            tap(".rg-hint")
            tap(".rg-fire")
            waitFor(a,"document.querySelectorAll('.rg-card.came').length===2")
            tap(".rg-hint")
            assertEquals("2",read(a,"document.querySelectorAll('.rg-card[aria-pressed=true]').length"))
        }
        val expected=read(a,fingerprint)
        assertEquals("true",read(a,"document.querySelector('#gambler-view').scrollWidth<=document.querySelector('#gambler-view').clientWidth+1"))
        waitFor(a,"/已存|已同步/.test(document.querySelector('#save-status').textContent)")
        if (args.getString("cloudSaves")=="true") cloudRead()
        report("Gambler live hand")
        SystemClock.sleep(1450)
        driver.uiAutomation.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
        waitFor(a,"document.querySelector('#leave-dialog').open")
        SystemClock.sleep(1400)
        tap("#leave-cancel")
        assertEquals(expected, read(a,fingerprint))
        report("Android back cancelled, same gambler hand")
        tap("#home-menu-btn")
        tap("#leave-dialog[open] #leave-confirm")
        menuItem("联机游玩")
        enter()
        assertEquals(expected,read(a,fingerprint))
        report("Gambler scene and progress restored")
        if (args.getString("cloudSaves")=="true") cloudRead()
        if (read(a,"!!document.querySelector('.rg-receipt')")=="true") {
            tap(".rg-receipt")
            waitFor(a,"document.querySelector('.rg-help').textContent.includes('上手结算')")
            tap(".rg-help .rg-plain")
        }
        tap("#home-menu-btn")
        tap("#leave-dialog[open] #leave-confirm")
        menuItem("联机游玩")
    }

    private fun verifyMahjong(a: Activity) {
        fun tap(selector: String) {
            waitFor(a,"!!document.querySelector('$selector:not(:disabled)')")
            read(a,"document.querySelector('$selector').click()")
        }
        fun picker() {
            choose("本地游玩")
            choose("麻将馆")
            waitFor(a,"document.querySelectorAll('.mj-option').length===4")
        }
        fun enter(mode:String): Boolean {
            tap(".mj-option[data-mode=$mode]")
            waitFor(a,"!!document.querySelector('.mj-table,.mj-sheet,.resume-actions .gold')")
            val resume=read(a,"!!document.querySelector('.resume-actions .gold')")=="true"
            if (resume) {
                assertEquals("true",read(a,"document.querySelectorAll('.resume-actions button').length===3"))
                tap(".resume-actions .gold")
            }
            waitFor(a,"!!document.querySelector('.mj-table,.mj-sheet')")
            return resume
        }
        val steady="!!document.querySelector('.mj-hint,.mj-pass,.mj-ledger')"
        val visible="""JSON.stringify([document.querySelector('.mj-prompt')?.textContent,
            document.querySelector('.mj-center')?.textContent,
            Array.from(document.querySelectorAll('.mj-tileBtn')).map(e=>e.dataset.tile),
            document.querySelector('.mj-ledger')?.textContent])"""
        fun verifyCloud(mode:String){
            waitFor(a,"document.querySelector('#save-status').textContent==='已同步云端'",22000)
            read(a,"""(async()=>{
                window.__testRead='pending';
                try{
                    const api=window.ProfileClient;
                    const key="wsp_game_v1:"+api.getApiBase()+"/"+api.getProfile().username.toLowerCase()+":$mode";
                    const local=JSON.parse(localStorage.getItem(key)), remote=await api.gameSave("$mode");
                    const replay=window.MahjongCore.restore(remote.slot.state,"$mode");
                    window.__testRead=!local.dirty && replay.mode==="$mode" && local.slot.id===remote.slot.id &&
                      JSON.stringify(local.slot.state)===JSON.stringify(remote.slot.state) ? "match":"mismatch";
                }catch(e){window.__testRead=e.code||e.name}
            })()""")
            waitFor(a,"window.__testRead==='match'")
        }
        picker()
        report("Mahjong picker ready")
        SystemClock.sleep(1150)
        for(mode in listOf("mahclassic","mahblood","mahred","mahstar")){
            if(!enter(mode)){
                if (mode=="mahblood") {
                    tap(".mj-hint")
                    report("Mahjong exchange ready")
                    SystemClock.sleep(1100)
                    tap(".mj-gold")
                    waitFor(a,"document.querySelector('.mj-prompt')?.textContent.includes('定缺')")
                    tap(".mj-gold")
                }
                waitFor(a,"document.querySelectorAll('.mj-tileBtn').length===14")
                tap(".mj-hint")
                tap(".mj-gold.discard")
            }
            waitFor(a,steady,30000)
            verifyCloud(mode)
            val before=read(a,visible)
            assertEquals("true",read(a,"document.querySelector('#mahjong-view').scrollWidth<=document.querySelector('#mahjong-view').clientWidth+1"))
            report("Mahjong synced $mode")
            SystemClock.sleep(1150)
            tap("#home-menu-btn")
            tap("#leave-dialog[open] #leave-confirm")
            menuItem("联机游玩")
            picker()
            assertTrue(enter(mode))
            waitFor(a,steady)
            assertEquals(before,read(a,visible))
            verifyCloud(mode)
            report("Mahjong restored $mode")
            if(read(a,"!!document.querySelector('.mj-tool')")=="true")tap(".mj-tool button:first-child")
            else tap(".mj-sheet .mj-btn")
            tap("#leave-dialog[open] #leave-confirm")
            waitFor(a,"!!document.querySelector('.mj-picker')")
        }
        tap("#home-menu-btn")
        menuItem("联机游玩")
    }

    // Runs explicitly on a connected device. Use only the two new casual slots.
    private fun verifySoloBluff(a: Activity) {
        fun tap(sel: String) {
            waitFor(a,"!!document.querySelector('$sel:not(:disabled)')")
            read(a,"document.querySelector('$sel').click()")
        }
        fun picker() {
            choose("本地游玩")
            choose("吹牛B")
            waitFor(a,"document.querySelectorAll('.bf-option').length===2")
        }
        fun enter(mode:String): Boolean {
            tap(".bf-option[data-mode=$mode]")
            waitFor(a,"!!document.querySelector('.bf-table,.resume-actions .gold')")
            val resume=read(a,"!!document.querySelector('.resume-actions .gold')")=="true"
            if(resume) {
                assertEquals("true",read(a,"document.querySelectorAll('.resume-actions button').length===3"))
                tap(".resume-actions .gold")
            }
            waitFor(a,"!!document.querySelector('.bf-table')")
            return resume
        }
        val steady="!!document.querySelector('.bf-table[data-turn=you],.bf-end')"
        val visible="""JSON.stringify([document.querySelector('.bf-table').dataset.seq,
            document.querySelector('.bf-play,.bf-showdown,.bf-end').innerText,
            Array.from(document.querySelectorAll('.bf-hand [aria-label]')).map(e=>e.getAttribute('aria-label'))])"""
        fun cloud(mode:String){
            waitFor(a,"document.querySelector('#save-status').textContent==='已同步云端'",25000)
            read(a,"""(async()=>{
                window.__testRead='pending';
                try{
                    const api=window.ProfileClient;
                    const key="wsp_game_v1:"+api.getApiBase()+"/"+api.getProfile().username.toLowerCase()+":$mode";
                    const local=JSON.parse(localStorage.getItem(key)), remote=await api.gameSave("$mode");
                    const replay=window.BluffCore.restore(remote.slot.state,"$mode");
                    window.__testRead=!local.dirty && replay.mode==="$mode" && local.slot.id===remote.slot.id &&
                      JSON.stringify(local.slot.state)===JSON.stringify(remote.slot.state) ? "match":"mismatch";
                }catch(e){window.__testRead=e.code||e.name}
            })()""")
            waitFor(a,"window.__testRead==='match'")
        }
        picker()
        for(mode in listOf("bluffcard","bluffdice")){
            if(!enter(mode)){
                waitFor(a,steady,44000)
                report("Local decision $mode")
                SystemClock.sleep(1300)
                read(a,"""(()=>{
                    document.querySelector('.bf-card:enabled')?.click();
                    document.querySelector('.bf-actions .bf-gold:enabled,.bf-actions .bf-danger:only-child,.bf-penalty .bf-danger')?.click()
                })()""")
            }
            waitFor(a,steady,52000)
            cloud(mode)
            val before=read(a,visible)
            assertEquals("true",read(a,"document.querySelector('#bluff-view').scrollWidth<=document.querySelector('#bluff-view').clientWidth+1"))
            report("Cloud save checked $mode")
            tap("#home-menu-btn")
            tap("#leave-dialog[open] #leave-confirm")
            menuItem("联机游玩")
            picker()
            assertTrue(enter(mode))
            waitFor(a,steady)
            assertEquals(before,read(a,visible))
            cloud(mode)
            report("Restore matched $mode")
            tap(".bf-bar button:first-child")
            tap("#leave-dialog[open] #leave-confirm")
            waitFor(a,"!!document.querySelector('.bf-picker')")
        }
        tap("#home-menu-btn")
        menuItem("联机游玩")
    }

    private fun verifyBluffNetwork(a: Activity, via: String) {
        val address=if(via=="cloud") "wss://$host/ws" else {
            val ip=read(a,"window.AndroidLanBridge.getLocalIp()").trim('"')
            require(Regex("""(?:10|192\.168|172\.(?:1[6-9]|2[0-9]|3[01]))\.[0-9.]+""").matches(ip))
            "ws://$ip:3000/ws"
        }
        for(mode in listOf("bluffcard","bluffdice")){
            val stage="#lan-bluff-stage"
            waitFor(a,"!!document.querySelector('#lan-entry-panel:not(.hidden)')")
            assertEquals("true",read(a,"!localStorage.getItem('wsp_lan_session_v2')"))
            val option="document.querySelector('#lan-create-game-picker [data-game=$mode]')"
            waitFor(a,"!$option.disabled")
            read(a,"$option.click()")
            assertEquals("true",read(a,"document.querySelector('#lan-create-wallet-mode:disabled')?.value==='casual'"))
            read(a,"document.querySelector('#lan-create-btn').click()")
            try {
                waitFor(a,"!!document.querySelector('#lan-room-panel:not(.hidden)')")
                val code=read(a,"document.querySelector('#lan-room-code-display').textContent").trim('"')
                require(Regex("[A-Z0-9]{4}").matches(code))
                val guestsOnPhone=if(args.getString("externalBluff")=="true") 1 else 3
                report("Bluff table $via $mode $code")
                read(a,"""(()=>{
                    const guests=window.__bfGuests=[],done=new Set();
                    window.__testRead="opening";
                    window.__bfErrors=[];
                    for(let k=1;k<=$guestsOnPhone;k++){
                        const ws=new WebSocket('$address');
                        guests.push(ws);
                        const send=(type,payload={})=>ws.send(JSON.stringify({type,payload}));
                        let seq=-1;
                        ws.onmessage=({data})=>{
                            const {type,payload:v}=JSON.parse(data);
                            if(type==='error'){window.__bfErrors.push(v.code);return}
                            if(type==='connected'&&v.teamGames.includes('$mode'))
                                send('join_room',{nickname:'陪练'+k,roomCode:'$code'});
                            if(type==='room_joined')send('toggle_ready',{ready:true});
                            if(type==='room_state'&&v.room.humanCount===4&&v.room.canStart)window.__testRead='full';
                            if(type!=='game_state')return;
                            const t=v.table;
                            if(t.mode!=='$mode'||t.players.length!==4||t.random||t.moves||t.last?.ids||
                                t.players.some((p,i)=>p.mark!=null||i!==v.mySeat&&p.hand.length)){
                                window.__bfErrors.push('private-view');return;
                            }
                            if(t.phase==='ended'){
                                if(t.players.reduce((v,x)=>v+x.score,0)!==0)window.__bfErrors.push('scores');
                                done.add(k);
                                if(done.size===$guestsOnPhone)window.__testRead='settled';
                                return;
                            }
                            if(t.round>1||t.seq===seq||!v.legalActions.isMyTurn)return;
                            seq=t.seq;
                            setTimeout(()=>send('player_action',BluffCore.choose(t,Math.random)),125);
                        };
                    }
                })()""")
                waitFor(a,"window.__testRead==='full'&&!document.querySelector('#lan-start-btn').disabled",23000)
                read(a,"document.querySelector('#lan-start-btn').click()")
                waitFor(a,"!!document.querySelector('$stage .bf-table[data-turn=you]')",26000)
                assertEquals("true",read(a,"document.querySelector('$stage').scrollWidth<=document.querySelector('$stage').clientWidth+1"))
                report("Ready $via $mode")
                SystemClock.sleep(1500)
                read(a,"""(()=>{
                    let seq=-1;
                    window.__bfPlay=setInterval(()=>{
                        const b=document.querySelector('$stage .bf-table[data-turn=you]');
                        if(!b||b.dataset.seq===seq||b.dataset.round!=='1')return;
                        seq=b.dataset.seq;
                        const sel=s=>document.querySelector('$stage '+s);
                        sel('.bf-card:enabled')?.click();
                        (sel('.bf-danger:enabled')||sel('.bf-actions .bf-gold:enabled'))?.click();
                    },175)
                })()""")
                waitFor(a,"window.__testRead==='settled' && !!document.querySelector('$stage .bf-end')",75000)
                assertEquals("[]",read(a,"window.__bfErrors"))
                read(a,"clearInterval(window.__bfPlay);document.querySelector('$stage .bf-end .bf-gold').click()")
                waitFor(a,"document.querySelector('$stage .bf-table')?.dataset.round==='2'")
                report("Private views, settlement and next hand passed $via $mode")
            } finally {
                read(a,"""clearInterval(window.__bfPlay);
                    for(const ws of window.__bfGuests||[]){
                        if(ws.readyState===1)ws.send(JSON.stringify({type:'leave_room',payload:{}}));
                        ws.close();
                    }
                    document.querySelector('#lan-leave-btn').click();
                    document.querySelector('#leave-dialog[open] #leave-confirm')?.click()""")
                waitFor(a,"!!document.querySelector('#lan-entry-panel:not(.hidden)')")
                SystemClock.sleep(1200)
            }
        }
    }

    // Isolated practice examples only. Restore the prior progress even on assertion failure.
    private fun verifyLessons(a: Activity) {
        choose("本地游玩")
        choose("新手教程")
        waitFor(a, "document.querySelectorAll('dialog[open] button[data-course]').length===18")
        fun tap(sel: String) {
            waitFor(a,"!!document.querySelector('$sel:not(:disabled)')")
            read(a,"document.querySelector('$sel').click()")
        }
        report("Native menu opened 18 tutorials")
        val key = "wsp_lessons_1_tractor"
        val original = read(a,"localStorage.getItem('$key')")
        try {
            for (mode in listOf("bridge","guandan","tractor")) {
                tap(".lr-course[data-course=$mode]")
                waitFor(a, "document.querySelectorAll('.lr-step').length===9")
                if (mode != "tractor") tap(".lr-text")
            }
            tap(".lr-step:nth-child(7)")
            for (i in listOf(1,2,3,4)) tap(".lr-pick:nth-child($i)")
            tap(".lr-submit")
            waitFor(a,"!!document.querySelector('.lr-result:not(.is-right) strong')")
            for (i in listOf(3,5)) tap(".lr-pick:nth-child($i)")
            tap(".lr-submit")
            waitFor(a,"!!document.querySelector('.lr-result.is-right') && JSON.parse(localStorage.getItem('$key')).includes(6)")
            report("Lesson retry and local progress passed")
            if (args.getString("capture")=="true") SystemClock.sleep(1700)
        } finally {
            if (original=="null") read(a,"localStorage.removeItem('$key')")
            else if (original.startsWith("\"")) read(a,"localStorage.setItem('$key',$original)")
        }
        tap(".lr-close")
        menuItem("联机游玩")
    }

    @Test fun automaticLobby() {
        assumeTrue(args.getString("publicLobby") == "true")
        val ctx = driver.targetContext
        val intent = Intent().setClassName(ctx.packageName, "${ctx.packageName}.MainActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val a = driver.startActivitySync(intent)
        try {
            if (args.getString("alpha")=="shelf") { verifyShelf(a); return }
            if (args.getString("lessons")=="true") { verifyLessons(a); return }
            if (args.getString("bluff")=="solo") { verifySoloBluff(a); return }
            if (args.getString("gambler")=="true") verifyGambler(a)
            if (args.getString("mahjong")=="true") verifyMahjong(a)
            if (args.getString("gambler")=="true" || args.getString("mahjong")=="true") return
            if (args.getString("menu") == "true") verifyHome(a)
            choose("联机游玩")
            val start = SystemClock.elapsedRealtime()
            val online = """document.querySelector('#lan-server-url')?.value === 'wss://$host/ws' &&
                document.querySelector('#lan-conn-pill')?.classList.contains('ok')"""
            waitFor(a,online)
            report("App WebView auto WSS connected in ${SystemClock.elapsedRealtime()-start}ms")
            read(a, """(async()=>{
                window.__testRead='started';
                try {
                    const paths=['/api/health','/api/economy/catalog','/api/leaderboard','/api/rooms'];
                    const responses=await Promise.all(paths.map(path=>fetch('https://$host'+path,{cache:'no-store'})));
                    const bodies=await Promise.all(responses.map(r=>r.json()));
                    window.__testRead=bodies.every(o=>o.ok) && !!bodies[1].catalog &&
                        Array.isArray(bodies[2].items) && Array.isArray(bodies[3].rooms) ? 'ok' : 'bad';
                } catch(e){window.__testRead=e.name}
            })()""")
            waitFor(a,"window.__testRead === 'ok'")
            report("WebView HTTPS health/catalog/leaderboard/rooms OK")
            if (args.getString("alpha")=="party") { verifyPhoneHost(a); return }
            if(args.getString("bluff")=="cloud"){verifyBluffNetwork(a,"cloud");return}
            if(args.getString("bluff")=="phone"){verifyPhoneHost(a);return}
            // A temporary LAN target must not replace the trusted cloud origin.
            fun change(address: String) {
                read(a, """(()=>{const f=document.querySelector('#lan-server-url');
                    f.value='$address';for(const t of ['input','change'])f.dispatchEvent(new Event(t));
                })()""")
            }
            change("127.0.0.1:1")
            waitFor(a,"document.querySelector('#lan-server-url').value === 'ws://127.0.0.1:1/ws' && !document.querySelector('#lan-conn-pill').classList.contains('ok')")
            val port = args.getString("alternatePort")?.toIntOrNull()
            val localRoom = args.getString("alternateRoom")
            if (port != null && localRoom != null) {
                require(port in 1024..65535 && Regex("[A-Z0-9]{4}").matches(localRoom))
                change("127.0.0.1:$port")
                waitFor(a, """document.querySelector('#lan-server-url').value === 'ws://127.0.0.1:$port/ws' &&
                    document.querySelector('#lan-conn-pill').classList.contains('ok') &&
                    document.querySelector('#lan-rooms-list').textContent.includes('$localRoom')""")
                assertEquals("true",read(a,"window.AndroidLanBridge.getCloudServerUrl()==='https://$host'"))
                report("Second server connected, local room $localRoom visible, cloud address unchanged")
            }
            change("http://$host:3000")
            waitFor(a,online)
            if (localRoom != null && Regex("[A-Z0-9]{4}").matches(localRoom)) {
                waitFor(a, "!document.querySelector('#lan-rooms-list').textContent.includes('$localRoom')")
            }
            report("Manual address change and legacy -> WSS reconnect OK")
            if (args.getString("cloudMahjong")=="true") {
                verifyNetworkMahjong(a,"cloud")
                return
            }
            if (args.getString("phonePairs")=="true" || args.getString("phoneMahjong")=="true") {
                verifyPhoneHost(a)
                return
            }
            if (args.getString("publicBridge")=="true") verifyPairRoom(a,"bridge","cloud")
            if (args.getString("guandanRoom") == "true") {
                waitFor(a,"!document.querySelector('#lan-entry-panel').classList.contains('hidden')")
                assertEquals("true",read(a,"!localStorage.getItem('wsp_lan_session_v2')"))
                read(a,"""document.querySelector('#lan-create-game-picker [data-game=guandan]').click();
                    document.querySelector('#lan-create-wallet-mode').value='casual';
                    document.querySelector('#lan-create-btn').click()""")
                try {
                    waitFor(a, "!document.querySelector('#lan-room-panel').classList.contains('hidden')")
                    val code=read(a,"document.querySelector('#lan-room-code-display').textContent").trim('"')
                    assertTrue(Regex("[A-Z0-9]{4}").matches(code))
                    report("Guandan practice $code")
                    waitFor(a,"document.querySelector('#lan-room-panel').textContent.includes('联机验证') && !document.querySelector('#lan-start-btn').disabled",30000)
                    read(a,"document.querySelector('#lan-start-btn').click()")
                    val turn = """!!document.querySelector('#lan-guandan-stage .pt-table[data-turn=you]')"""
                    waitFor(a,turn,25000)
                    assertEquals("27",read(a,"document.querySelectorAll('#lan-guandan-stage .pt-card').length"))
                    waitFor(a,"document.querySelector('#lan-guandan-stage').textContent.includes('已云存')")
                    read(a,"document.querySelector('#lan-guandan-stage .pt-hint').click()")
                    report("Guandan online cards OK")
                    SystemClock.sleep(1700)
                    read(a,"""(document.querySelector('#lan-guandan-stage .pt-play:not(:disabled)') ||
                        document.querySelector('#lan-guandan-stage .pt-pass')).click()""")
                    waitFor(a,"!!document.querySelector('#lan-guandan-stage .pt-table[data-turn=others]')")
                    report("Guandan public move acknowledged")
                    SystemClock.sleep(2100)
                } finally {
                    read(a,"document.querySelector('#lan-leave-btn').click(); document.querySelector('#leave-dialog[open] #leave-confirm')?.click()")
                    waitFor(a,"!document.querySelector('#lan-entry-panel').classList.contains('hidden')")
                    SystemClock.sleep(900)
                }
            }
            if (args.getString("guestRoom") == "true") {
                assertEquals("true",read(a,"!localStorage.getItem('wsp_lan_session_v2') && !localStorage.getItem('wsp_cloud_auth_v2')"))
                read(a, """document.querySelector('#lan-create-wallet-mode').value='casual';
                    const seats=document.querySelector('#lan-create-seats');
                    seats.value='2';seats.dispatchEvent(new Event('change'));
                    const ai=document.querySelector('#lan-create-ai-toggle');if(ai.checked)ai.click();
                    document.querySelector('#lan-nickname').value='安卓验证';
                    document.querySelector('#lan-create-btn').click()""")
                try {
                    waitFor(a, "!document.querySelector('#lan-room-panel').classList.contains('hidden')")
                    val code=read(a,"document.querySelector('#lan-room-code-display').textContent").trim('"')
                    assertTrue(Regex("[A-Z0-9]{4}").matches(code))
                    report("Guest room $code")
                    if(args.getString("peer")=="true") {
                        waitFor(a,"document.querySelector('#lan-room-panel').textContent.includes('联机验证')",50000)
                        report("Peer joined and visible")
                        if(args.getString("play")=="true") {
                            waitFor(a,"!document.querySelector('#lan-start-btn').disabled")
                            read(a,"document.querySelector('#lan-start-btn').click()")
                            val canFold = "!document.querySelector('#lan-hd-fold').disabled"
                            val ended = "!document.querySelector('#lan-hd-next').disabled && !document.querySelector('#lan-hd-next').classList.contains('hidden')"
                            waitFor(a,"($canFold) || ($ended)")
                            if (read(a,canFold) == "true") read(a,"document.querySelector('#lan-hd-fold').click()")
                            waitFor(a,ended)
                            report("Android saw completed practice hand")
                        }
                    }
                } finally {
                    read(a,"document.querySelector('#lan-leave-btn').click(); document.querySelector('#leave-dialog[open] #leave-confirm')?.click()")
                    waitFor(a,"!document.querySelector('#lan-entry-panel').classList.contains('hidden')")
                    SystemClock.sleep(900)
                }
            }
            waitFor(a,online)
            report("App lobby still connected")
        } finally {
            driver.runOnMainSync { a.finish() }
        }
    }
}
