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
            if (node.isVisibleToUser && node.text?.contains(label) == true) return node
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
                    read(a, "document.getElementById('home-menu-btn').click()")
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
                read(a, "document.getElementById('home-menu-btn').click()")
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
            read(a, "document.getElementById('home-menu-btn').click()")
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
            read(a,"document.querySelector('#lan-leave-btn').click()")
            waitFor(a,"!document.querySelector('#lan-entry-panel').classList.contains('hidden')")
            SystemClock.sleep(1000)
        }
    }

    private fun verifyPhoneHost(a: Activity) {
        assertEquals("false",read(a,"window.AndroidLanBridge.isEmbeddedHostRunning()"))
        choose("联机设置")
        choose("开启手机房主")
        try {
            waitFor(a,"""window.AndroidLanBridge.isEmbeddedHostRunning() &&
                document.querySelector('#lan-server-url')?.value === 'ws://127.0.0.1:3000/ws' &&
                document.querySelector('#lan-conn-pill')?.classList.contains('ok')""",22000)
            assertEquals("true",read(a,"window.AndroidLanBridge.getCloudServerUrl()==='https://$host'"))
            report("Phone hosting started")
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
                      if ((await resp.json()).version!=='2.7.0-android') throw Error('wrong-host');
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
            if (read(a,"window.AndroidLanBridge.isEmbeddedHostRunning()") == "true") {
                read(a,"""(async()=>{ const res = await fetch("http://127.0.0.1:3000/api/rooms");
                    window.__testRead=(await res.json()).rooms.length===0?"empty":"busy"; })()""")
                waitFor(a,"window.__testRead==='empty'",7000)
                choose("联机设置")
                choose("停止手机房主")
                waitFor(a,"!window.AndroidLanBridge.isEmbeddedHostRunning()")
                report("Phone hosting stopped after both guests left")
            }
        }
    }

    @Test fun automaticLobby() {
        assumeTrue(args.getString("publicLobby") == "true")
        val ctx = driver.targetContext
        val intent = Intent().setClassName(ctx.packageName, "${ctx.packageName}.MainActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val a = driver.startActivitySync(intent)
        try {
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
            if (args.getString("phonePairs")=="true") {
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
                    read(a,"document.querySelector('#lan-leave-btn').click()")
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
                    read(a,"document.querySelector('#lan-leave-btn').click()")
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
