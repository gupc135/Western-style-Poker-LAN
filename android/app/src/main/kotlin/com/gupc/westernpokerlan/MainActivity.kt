package com.gupc.westernpokerlan

import android.Manifest
import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.gupc.westernpokerlan.lan.DiscoveredHost
import com.gupc.westernpokerlan.lan.LanDiscovery
import com.gupc.westernpokerlan.lan.LanHostService
import com.gupc.westernpokerlan.lan.LanStaticHost
import com.gupc.westernpokerlan.lan.QrCodeGenerator
import com.gupc.westernpokerlan.ui.theme.WesternPokerLANTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private enum class AppScreen {
    START_MENU,
    GAME,
}

private val SaloonBg = Color(0xFF0C131B)
private val SaloonCard = Color(0xFF15232F)
private val SaloonBrass = Color(0xFFE4AE63)
private val SaloonGoldBright = Color(0xFFFFD691)
private val SaloonIvory = Color(0xFFFFF1D8)
private val SaloonMuted = Color(0xFFBCC3C7)
private val SaloonEmerald = Color(0xFF1F7A48)
private val SaloonCrimson = Color(0xFFB3322E)

private const val PREFS_NAME = "wsp_lan_prefs"
private const val KEY_CLOUD_URL = "cloud_server_url"
private const val KEY_LAST_REMOTE_URL = "last_remote_url"
private const val KEY_RECENT_URLS = "recent_server_urls"

private fun loadRecentUrls(raw: String?): List<String> {
    if (raw.isNullOrBlank()) return emptyList()
    return raw.split("\n").map { it.trim() }.filter { it.isNotEmpty() }.distinct().take(3)
}

class MainActivity : ComponentActivity() {
    @Volatile
    private var defaultWsUrl: String = ServerEndpoint(DEFAULT_CLOUD_SERVER_URL).socket
    @Volatile
    private var cloudServerUrl: String = DEFAULT_CLOUD_SERVER_URL
    private var activeWebView: WebView? = null

    @Volatile
    private var openStartMenuHandler: (() -> Unit)? = null

    inner class AndroidLanBridge {
        var pendingSwitch: (() -> Unit)? = null

        @JavascriptInterface
        fun finishSwitch() {
            runOnUiThread {
                val next = pendingSwitch
                pendingSwitch = null
                next?.invoke()
            }
        }

        @JavascriptInterface
        fun getDefaultServerUrl(): String = defaultWsUrl

        @JavascriptInterface
        fun getCloudServerUrl(): String = cloudServerUrl

        @Volatile
        var invitationIp: String = ""

        @JavascriptInterface
        fun getLocalIp(): String {
            val available = LanStaticHost.getLocalIpv4Candidates()
            return invitationIp.takeIf { it in available } ?: available.firstOrNull() ?: "127.0.0.1"
        }

        @JavascriptInterface
        fun isEmbeddedHostRunning(): Boolean = LanHostService.state.value.isRunning

        @JavascriptInterface
        fun openStartMenu() {
            runOnUiThread {
                openStartMenuHandler?.invoke()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        setContent {
            WesternPokerLANTheme {
                Surface(modifier = Modifier.fillMaxSize(), color = SaloonBg) {
                    PokerAppShell(
                        bridge = remember { AndroidLanBridge() },
                        onRegisterMenuOpener = { opener -> openStartMenuHandler = opener },
                        onDefaultWsUrlChange = { defaultWsUrl = it },
                        onCloudServerUrlChange = { cloudServerUrl = it },
                        onWebViewCreated = { activeWebView = it },
                        onMoveToBackground = { moveTaskToBack(true) },
                        onFinishActivity = { finish() },
                        onSetImmersive = { immersive -> applyImmersiveMode(immersive) },
                    )
                }
            }
        }
    }

    private fun applyImmersiveMode(immersive: Boolean) {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (immersive) {
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
    }

    override fun onDestroy() {
        openStartMenuHandler = null
        // 仅销毁 WebView，绝不停止前台房主服务（LanHostService），防止误杀局域网牌桌
        activeWebView?.let { wv ->
            try {
                wv.stopLoading()
                wv.removeJavascriptInterface("AndroidLanBridge")
                wv.webChromeClient = null
                wv.loadUrl("about:blank")
                wv.clearHistory()
                wv.removeAllViews()
                wv.destroy()
            } catch (_: Exception) {
            }
        }
        activeWebView = null
        super.onDestroy()
    }
}

private fun loadPokerArt(context: Context, path: String): ImageBitmap? {
    return try {
        context.assets.open("web/$path").use { stream ->
            BitmapFactory.decodeStream(stream)?.asImageBitmap()
        }
    } catch (_: Exception) {
        null
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun PokerAppShell(
    bridge: MainActivity.AndroidLanBridge,
    onRegisterMenuOpener: (() -> Unit) -> Unit,
    onDefaultWsUrlChange: (String) -> Unit,
    onCloudServerUrlChange: (String) -> Unit,
    onWebViewCreated: (WebView?) -> Unit,
    onMoveToBackground: () -> Unit,
    onFinishActivity: () -> Unit,
    onSetImmersive: (Boolean) -> Unit,
) {
    val context = LocalContext.current
    val isLandscape = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
    val scope = rememberCoroutineScope()
    val hostState by LanHostService.state.collectAsStateWithLifecycle()
    val frontier = remember(context) { loadPokerArt(context, "art/frontier.png") }

    var currentScreen by remember { mutableStateOf(AppScreen.START_MENU) }
    var currentModeLabel by remember { mutableStateOf("局域网德州") }
    var localIpPreview by remember { mutableStateOf(LanStaticHost.getLocalIpv4() ?: "127.0.0.1") }
    var panelExpanded by remember { mutableStateOf(false) }
    var inviteAddresses by remember { mutableStateOf(emptyList<String>()) }
    var inviteIp by remember { mutableStateOf("") }
    var hostRoomCode by remember { mutableStateOf("") }
    var confirmStopParty by remember { mutableStateOf(false) }

    val prefs = remember(context) { context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }
    var cloudServerUrl by remember {
        mutableStateOf(ServerEndpoint.parse(prefs.getString(KEY_CLOUD_URL, null).orEmpty())?.base ?: DEFAULT_CLOUD_SERVER_URL)
    }
    var recentServerUrls by remember {
        mutableStateOf(loadRecentUrls(prefs.getString(KEY_RECENT_URLS, "")).mapNotNull { ServerEndpoint.parse(it)?.base }.distinct())
    }
    var remoteUrlInput by remember {
        mutableStateOf(ServerEndpoint.parse(prefs.getString(KEY_LAST_REMOTE_URL, null).orEmpty())?.base ?: cloudServerUrl)
    }
    var showCloudEditDialog by remember { mutableStateOf(false) }
    var cloudEditDraft by remember { mutableStateOf(cloudServerUrl) }
    var activeUrl by remember {
        mutableStateOf("file:///android_asset/web/index.html?mode=lan&shell=android&nosplash=1")
    }
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var webViewEpoch by remember { mutableIntStateOf(0) }
    var scanning by remember { mutableStateOf(false) }
    var discoveredHosts by remember { mutableStateOf<List<DiscoveredHost>>(emptyList()) }
    var scanHint by remember { mutableStateOf("") }
    var copiedFeedback by remember { mutableStateOf(false) }
    var showHostExitDialog by remember { mutableStateOf(false) }
    var pendingNavigateToLocalHost by remember { mutableStateOf(false) }
    var lastBackPressTs by remember { mutableLongStateOf(0L) }

    LaunchedEffect(isLandscape, currentScreen) {
        onSetImmersive(isLandscape && currentScreen == AppScreen.GAME)
    }

    fun finishReturn() {
        bridge.pendingSwitch = null
        localIpPreview = LanStaticHost.getLocalIpv4() ?: "127.0.0.1"
        if (hostState.isRunning) LanHostService.refreshIp(context)
        panelExpanded = false
        // 不在此处抢先 destroy WebView，由 AndroidView.onRelease 在脱离视图树后再安全销毁，避免 Chromium 渲染进程报错日志
        currentScreen = AppScreen.START_MENU
    }

    fun returnToStartMenu() {
        val game = webViewRef ?: return finishReturn()
        // A loaded game owns confirmation and checkpoints. Never time out a player's decision.
        game.evaluateJavascript(
            "if (window.CasinoShell) { window.CasinoShell.back(); true } else { false }",
        ) { handled ->
            if (handled == "false" && game === webViewRef) finishReturn()
        }
    }

    LaunchedEffect(cloudServerUrl) {
        onCloudServerUrlChange(cloudServerUrl)
    }

    LaunchedEffect(Unit) {
        onRegisterMenuOpener {
            finishReturn()
        }
    }

    val startHostAndLoad = remember(context) {
        {
            pendingNavigateToLocalHost = true
            LanHostService.startHost(context, LanHostService.DEFAULT_PORT)
        }
    }

    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { _ ->
        startHostAndLoad()
    }

    fun requestStartEmbeddedHost() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                return
            }
        }
        startHostAndLoad()
    }

    fun navigateWeb(url: String, label: String) {
        panelExpanded = false
        val game = webViewRef
        fun loadDestination() {
            currentModeLabel = label
            activeUrl = url
            if (currentScreen == AppScreen.GAME && game != null) game.loadUrl(url)
            else currentScreen = AppScreen.GAME
        }
        if (currentScreen != AppScreen.GAME || game == null) return loadDestination()
        bridge.pendingSwitch = { if (game === webViewRef) loadDestination() }
        game.evaluateJavascript(
            "if (window.CasinoShell) window.CasinoShell.requestAndroidSwitch(); else window.AndroidLanBridge.finishSwitch(); void 0",
            null,
        )
    }

    fun openOfflineMode(modeParam: String, label: String) {
        onDefaultWsUrlChange(ServerEndpoint(cloudServerUrl).socket)
        navigateWeb(
            "file:///android_asset/web/index.html?mode=$modeParam&shell=android&nosplash=1",
            label,
        )
    }

    fun triggerLanScan() {
        if (scanning) return
        scanning = true
        scanHint = "正在扫描局域网内的 PC / 手机房主…"
        scope.launch {
            val found = withContext(Dispatchers.IO) { LanDiscovery.scan(2400) }
            discoveredHosts = found
            scanning = false
            scanHint = if (found.isEmpty()) {
                "暂未发现广播中的房主，请确认同一 Wi-Fi/热点或手动输入 IP"
            } else {
                "发现 ${found.size} 个局域网房主，点击即可直接加入："
            }
        }
    }

    fun enterPhoneHost() {
        onDefaultWsUrlChange("ws://127.0.0.1:${hostState.port}/ws")
        navigateWeb("file:///android_asset/web/index.html?mode=lan&shell=android&nosplash=1", "手机房主 · 局域网")
    }

    fun refreshInviteAddresses() {
        inviteAddresses = LanStaticHost.getLocalIpv4Candidates()
        if (inviteIp !in inviteAddresses) inviteIp = inviteAddresses.firstOrNull().orEmpty()
        localIpPreview = inviteIp.ifEmpty { "127.0.0.1" }
        if (hostState.isRunning) LanHostService.refreshIp(context)
    }

    LaunchedEffect(inviteIp) { bridge.invitationIp = inviteIp }

    LaunchedEffect(hostState.isRunning, hostState.httpUrl) {
        if (hostState.isRunning) {
            if (panelExpanded) refreshInviteAddresses()
            localIpPreview = hostState.localIp
            if (pendingNavigateToLocalHost) {
                pendingNavigateToLocalHost = false
                enterPhoneHost()
            }
        }
    }

    LaunchedEffect(copiedFeedback) {
        if (copiedFeedback) {
            delay(2000L)
            copiedFeedback = false
        }
    }

    fun rememberRemoteUrl(normalizedHttp: String) {
        val updated = (listOf(normalizedHttp) + recentServerUrls).distinct().take(3)
        recentServerUrls = updated
        prefs.edit()
            .putString(KEY_LAST_REMOTE_URL, normalizedHttp)
            .putString(KEY_RECENT_URLS, updated.joinToString("\n"))
            .apply()
    }

    fun connectToHttpHost(rawUrl: String, label: String = "联机大厅", openTavern: Boolean = false) {
        val endpoint = ServerEndpoint.parse(rawUrl.ifBlank { cloudServerUrl })
        if (endpoint == null) {
            Toast.makeText(context, "请输入有效的服务器地址，例如 192.168.1.10:3000", Toast.LENGTH_SHORT).show()
            return
        }
        if (endpoint.base != cloudServerUrl) {
            remoteUrlInput = endpoint.base
            rememberRemoteUrl(endpoint.base)
        }
        onCloudServerUrlChange(cloudServerUrl)
        onDefaultWsUrlChange(endpoint.socket)
        // Only load bundled scripts into the bridged WebView, including on manual LAN connections.
        val panel = if (openTavern) "&panel=tavern" else ""
        val invite = endpoint.room?.let { "&room=$it" }.orEmpty()
        navigateWeb("file:///android_asset/web/index.html?mode=lan&shell=android&nosplash=1$panel$invite", label)
    }

    fun copyUrlToClipboard(url: String) {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        clipboard?.setPrimaryClip(ClipData.newPlainText("荒野小镖客局域网地址", url))
        copiedFeedback = true
        Toast.makeText(context, "已复制局域网地址：$url", Toast.LENGTH_SHORT).show()
    }

    BackHandler(enabled = true) {
        when (currentScreen) {
            AppScreen.GAME -> {
                when {
                    panelExpanded -> panelExpanded = false
                    else -> {
                        returnToStartMenu()
                    }
                }
            }
            AppScreen.START_MENU -> {
                if (hostState.isRunning) {
                    showHostExitDialog = true
                } else {
                    val now = System.currentTimeMillis()
                    if (now - lastBackPressTs < 2000L) {
                        onFinishActivity()
                    } else {
                        lastBackPressTs = now
                        Toast.makeText(context, "再按一次返回退出荒野小镖客", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
    }

    if (showHostExitDialog) {
        AlertDialog(
            onDismissRequest = { showHostExitDialog = false },
            containerColor = SaloonCard,
            titleContentColor = SaloonGoldBright,
            textContentColor = SaloonIvory,
            title = { Text("手机房主正在运行") },
            text = {
                Text("局域网牌桌服务（${hostState.httpUrl}）仍在后台托管，直接关闭会中断所有好友连接。建议最小化到后台保活。")
            },
            confirmButton = {
                Button(
                    onClick = {
                        showHostExitDialog = false
                        onMoveToBackground()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SaloonBrass,
                        contentColor = Color(0xFF1A1005),
                    ),
                ) {
                    Text("最小化到后台", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    TextButton(
                        onClick = {
                            showHostExitDialog = false
                            LanHostService.stopHost(context)
                            onFinishActivity()
                        },
                    ) {
                        Text("停止房主并退出", color = Color(0xFFFF7B72))
                    }
                    TextButton(onClick = { showHostExitDialog = false }) {
                        Text("取消", color = SaloonIvory)
                    }
                }
            },
        )
    }

    if (showCloudEditDialog) {
        AlertDialog(
            onDismissRequest = { showCloudEditDialog = false },
            containerColor = SaloonCard,
            titleContentColor = SaloonGoldBright,
            textContentColor = SaloonIvory,
            title = { Text("修改默认云服务器地址") },
            text = {
                Column {
                    OutlinedTextField(
                        value = cloudEditDraft,
                        onValueChange = { cloudEditDraft = it },
                        label = { Text("云服务器地址", fontSize = 11.sp) },
                        singleLine = true,
                        colors = saloonTextFieldColors(),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text("进入联机游玩时自动连接。请只填写可信的云存档服务器。", color = SaloonMuted, fontSize = 12.sp)
                    TextButton(onClick = { cloudEditDraft = DEFAULT_CLOUD_SERVER_URL }) {
                        Text("恢复内置公网地址", color = SaloonGoldBright)
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val norm = ServerEndpoint.parse(cloudEditDraft)?.base
                        if (norm == null) {
                            Toast.makeText(context, "地址无效，请检查协议、主机和端口", Toast.LENGTH_SHORT).show()
                            return@Button
                        }
                        cloudServerUrl = norm
                        remoteUrlInput = norm
                        prefs.edit()
                            .putString(KEY_CLOUD_URL, norm)
                            .putString(KEY_LAST_REMOTE_URL, norm)
                            .apply()
                        showCloudEditDialog = false
                        Toast.makeText(context, "已保存默认云服：$norm", Toast.LENGTH_SHORT).show()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SaloonBrass,
                        contentColor = Color(0xFF1A1005),
                    ),
                ) {
                    Text("保存", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showCloudEditDialog = false }) {
                    Text("取消", color = SaloonIvory)
                }
            },
        )
    }

    // Only a party on this device can contribute a room code to the hotspot invitation.
    androidx.compose.runtime.DisposableEffect(panelExpanded, webViewRef, activeUrl, hostState.isRunning) {
        var live = true
        hostRoomCode = ""
        if (panelExpanded && hostState.isRunning) {
            webViewRef?.evaluateJavascript("window.LanHoldemGame?.localPartyCode?.(${hostState.port})") { raw ->
                val code = raw.orEmpty().trim('"')
                if (live && code.matches(Regex("[A-Z0-9]{4}"))) hostRoomCode = code
            }
        }
        onDispose { live = false }
    }
    val inviteUrl = if (!hostState.isRunning || inviteIp.isBlank()) "" else
        "http://$inviteIp:${hostState.port}" + if (hostRoomCode.isEmpty()) "" else "/?mode=lan&room=$hostRoomCode"
    val qrBitmap = remember(panelExpanded, inviteUrl) {
        if (panelExpanded && inviteUrl.isNotEmpty()) QrCodeGenerator.generateQrBitmap(inviteUrl, sizePx = 480) else null
    }
    if (confirmStopParty) {
        AlertDialog(
            onDismissRequest = { confirmStopParty = false },
            title = { Text("停止手机房主？") },
            text = { Text("停止服务会断开所有人的连接并结束整场聚会。只想暂离时，请返回主菜单并保持热点开启。") },
            confirmButton = {
                TextButton(onClick = { confirmStopParty = false; LanHostService.stopHost(context) }) { Text("停止服务") }
            },
            dismissButton = { TextButton(onClick = { confirmStopParty = false }) { Text("继续托管") } },
        )
    }

    when (currentScreen) {
        AppScreen.START_MENU -> WesternHome(
            frontier = frontier,
            hosting = hostState.isRunning,
            onPhoneHost = ::enterPhoneHost,
            cloudServerUrl = cloudServerUrl,
            onLocalGame = ::openOfflineMode,
            onOnline = { connectToHttpHost(cloudServerUrl, "联机游玩") },
            onTavern = { connectToHttpHost(cloudServerUrl, "我的酒馆", openTavern = true) },
        )

        AppScreen.GAME -> {
            val rootModifier = if (isLandscape) {
                Modifier
                    .fillMaxSize()
                    .background(SaloonBg)
            } else {
                Modifier
                    .fillMaxSize()
                    .background(SaloonBg)
                    .statusBarsPadding()
                    .navigationBarsPadding()
            }

            Column(modifier = rootModifier) {
                // 竖屏极简暗金顶栏：返回主菜单 + 房主/模式状态 + 联机/扫码面板
                if (!isLandscape) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(
                                Brush.horizontalGradient(
                                    listOf(Color(0xFF1F120C), Color(0xFF140D09), Color(0xFF18140F))
                                )
                            )
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color(0x28D4A33B))
                                .border(1.dp, Color(0x66D4A33B), RoundedCornerShape(8.dp))
                                .clickable {
                                    returnToStartMenu()
                                }
                                .padding(horizontal = 9.dp, vertical = 5.dp),
                        ) {
                            Text(
                                text = "◀ 主菜单",
                                color = SaloonGoldBright,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }

                        Spacer(modifier = Modifier.width(8.dp))

                        Text(
                            text = if (hostState.isRunning) {
                                "● 房主 ${hostState.httpUrl.removePrefix("http://")}"
                            } else {
                                "荒野小镖客 · $currentModeLabel"
                            },
                            color = if (hostState.isRunning) Color(0xFF88F2B0) else SaloonGoldBright,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )

                        Spacer(modifier = Modifier.width(6.dp))

                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (panelExpanded) Color(0x44D4A33B) else Color(0x1FFFFFFF))
                                .border(1.dp, Color(0x55D4A33B), RoundedCornerShape(8.dp))
                                .clickable {
                                    if (!panelExpanded) refreshInviteAddresses()
                                    panelExpanded = !panelExpanded
                                }
                                .padding(horizontal = 9.dp, vertical = 5.dp),
                        ) {
                            Text(
                                text = if (panelExpanded) "收起 ▲" else "联机设置 ▼",
                                color = SaloonIvory,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                }

                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    key(webViewEpoch) {
                        AndroidView(
                            modifier = Modifier.fillMaxSize(),
                            factory = { ctx ->
                                WebView(ctx).apply {
                                    layoutParams = ViewGroup.LayoutParams(
                                        ViewGroup.LayoutParams.MATCH_PARENT,
                                        ViewGroup.LayoutParams.MATCH_PARENT,
                                    )
                                    setBackgroundColor(android.graphics.Color.parseColor("#0D0806"))
                                    settings.javaScriptEnabled = true
                                    settings.domStorageEnabled = true
                                    settings.useWideViewPort = true
                                    settings.loadWithOverviewMode = true
                                    settings.allowFileAccess = true
                                    @Suppress("DEPRECATION")
                                    settings.allowFileAccessFromFileURLs = true
                                    @Suppress("DEPRECATION")
                                    settings.allowUniversalAccessFromFileURLs = true
                                    settings.mediaPlaybackRequiresUserGesture = false
                                    settings.cacheMode = WebSettings.LOAD_DEFAULT
                                    webViewClient = object : WebViewClient() {
                                        override fun onRenderProcessGone(
                                            view: WebView?,
                                            detail: RenderProcessGoneDetail?,
                                        ): Boolean {
                                            try {
                                                view?.stopLoading()
                                                view?.removeJavascriptInterface("AndroidLanBridge")
                                                view?.destroy()
                                            } catch (_: Exception) {
                                            }
                                            webViewRef = null
                                            webViewEpoch += 1
                                            Toast.makeText(
                                                context,
                                                "牌桌视图已自动恢复",
                                                Toast.LENGTH_SHORT,
                                            ).show()
                                            return true
                                        }
                                    }
                                    webChromeClient = WebChromeClient()
                                    addJavascriptInterface(bridge, "AndroidLanBridge")
                                    loadUrl(activeUrl)
                                    webViewRef = this
                                    onWebViewCreated(this)
                                }
                            },
                            onRelease = { wv ->
                                try {
                                    wv.stopLoading()
                                    wv.removeJavascriptInterface("AndroidLanBridge")
                                    wv.webChromeClient = null
                                    wv.webViewClient = WebViewClient()
                                    wv.removeAllViews()
                                    wv.destroy()
                                } catch (_: Exception) {
                                }
                                if (webViewRef === wv) {
                                    webViewRef = null
                                    onWebViewCreated(null)
                                }
                            },
                        )
                    }

                    // 横屏沉浸式右上角悬浮胶囊
                    if (isLandscape && !panelExpanded) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(top = 6.dp, end = 12.dp)
                                .clip(RoundedCornerShape(999.dp))
                                .background(Color(0xC81A100A))
                                .border(1.dp, Color(0x88D4A33B), RoundedCornerShape(999.dp))
                                .clickable {
                                    refreshInviteAddresses()
                                    panelExpanded = true
                                }
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                        ) {
                            Text(
                                text = if (hostState.isRunning) "● 房主 / 菜单" else "联机设置 / 菜单",
                                color = if (hostState.isRunning) Color(0xFF7AF0A8) else SaloonGoldBright,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }

                    // 牌桌内悬浮联机/房主与快捷菜单面板
                    if (panelExpanded) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(Color(0xB8000000))
                                .clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                ) { panelExpanded = false },
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(10.dp)
                                    .background(SaloonCard, RoundedCornerShape(16.dp))
                                    .border(1.dp, Color(0x77D4A33B), RoundedCornerShape(16.dp))
                                    .clickable(
                                        interactionSource = remember { MutableInteractionSource() },
                                        indication = null,
                                    ) { /* 阻止点击穿透 */ }
                                    .verticalScroll(rememberScrollState())
                                    .padding(14.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = "联机设置",
                                        color = SaloonGoldBright,
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.Bold,
                                    )
                                    TextButton(
                                        onClick = {
                                            returnToStartMenu()
                                        },
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                                    ) {
                                        Text("返回主菜单", color = SaloonGoldBright, fontSize = 12.sp)
                                    }
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(Modifier.weight(1f)) {
                                        Text("默认云服务器", color = SaloonIvory, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                                        Text(cloudServerUrl, color = SaloonMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                    TextButton(onClick = {
                                        cloudEditDraft = cloudServerUrl
                                        showCloudEditDialog = true
                                    }) { Text("改地址", color = SaloonGoldBright) }
                                    OutlinedButton(onClick = { connectToHttpHost(cloudServerUrl, "联机游玩") }) {
                                        Text("连接", color = SaloonIvory)
                                    }
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Button(
                                        onClick = {
                                            if (hostState.isRunning) {
                                                if (hostRoomCode.isNotEmpty()) confirmStopParty = true
                                                else LanHostService.stopHost(context)
                                            } else {
                                                requestStartEmbeddedHost()
                                            }
                                        },
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = if (hostState.isRunning) SaloonCrimson else SaloonBrass,
                                            contentColor = if (hostState.isRunning) Color.White else Color(0xFF1A1005),
                                        ),
                                        modifier = Modifier.weight(1f),
                                    ) {
                                        Text(
                                            text = if (hostState.isRunning) "停止手机房主" else "开启手机房主 (建房)",
                                            fontSize = 12.5.sp,
                                            fontWeight = FontWeight.Bold,
                                        )
                                    }

                                    OutlinedButton(
                                        enabled = !scanning,
                                        onClick = { triggerLanScan() },
                                    ) {
                                        Text(
                                            text = if (scanning) "搜索中…" else "扫描房主",
                                            color = SaloonIvory,
                                            fontSize = 12.sp,
                                        )
                                    }
                                }

                                if (!hostState.errorMessage.isNullOrBlank()) {
                                    Text(
                                        text = hostState.errorMessage ?: "",
                                        color = Color(0xFFFF8A80),
                                        fontSize = 12.sp,
                                    )
                                }

                                Text(
                                    text = "热点聚会 · 先打开系统热点，让朋友接入。开启手机房主后，选吹牛B纸牌、骰子或斗地主，勾选「聚会房」。建好再打开这里分享房号。",
                                    color = SaloonIvory, fontSize = 12.sp,
                                )
                                if (hostState.isRunning) {
                                    if (inviteAddresses.size > 1) {
                                        Text("若朋友连不上，请切到热点对应的地址", color = SaloonMuted, fontSize = 12.sp)
                                        for (ip in inviteAddresses) {
                                            TextButton(onClick = { inviteIp = ip; copiedFeedback = false }) {
                                                Text((if (ip == inviteIp) "✓  " else "") + ip,
                                                    color = if (ip == inviteIp) SaloonGoldBright else SaloonIvory)
                                            }
                                        }
                                    }
                                    HostQrCard(
                                        httpUrl = inviteUrl,
                                        qrBitmap = qrBitmap,
                                        copiedFeedback = copiedFeedback,
                                        onCopy = { if (inviteUrl.isNotEmpty()) copyUrlToClipboard(inviteUrl) },
                                        onRefreshIp = ::refreshInviteAddresses,
                                        onEnterTable = ::enterPhoneHost,
                                    )
                                } else {
                                    Text(
                                        text = "当前本机局域网 IP：$localIpPreview（同 Wi-Fi 或手机热点均可建房）",
                                        color = SaloonMuted,
                                        fontSize = 11.sp,
                                    )
                                }

                                if (scanHint.isNotEmpty()) {
                                    Text(scanHint, color = SaloonIvory, fontSize = 11.5.sp)
                                }
                                if (discoveredHosts.isNotEmpty()) {
                                    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                        for (h in discoveredHosts) {
                                            Button(
                                                onClick = { connectToHttpHost(h.url) },
                                                colors = ButtonDefaults.buttonColors(
                                                    containerColor = SaloonEmerald,
                                                    contentColor = SaloonIvory,
                                                ),
                                                modifier = Modifier.fillMaxWidth(),
                                            ) {
                                                Text("加入 ${h.label} (${h.url})", fontSize = 12.sp)
                                            }
                                        }
                                    }
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    OutlinedTextField(
                                        value = remoteUrlInput,
                                        onValueChange = { remoteUrlInput = it },
                                        label = { Text("手动输入 PC / 手机房主地址", fontSize = 11.sp) },
                                        singleLine = true,
                                        colors = saloonTextFieldColors(),
                                        modifier = Modifier.weight(1f),
                                    )
                                    Button(
                                        onClick = { connectToHttpHost(remoteUrlInput) },
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = SaloonEmerald,
                                            contentColor = SaloonIvory,
                                        ),
                                    ) {
                                        Text("连接")
                                    }
                                }

                                if (recentServerUrls.isNotEmpty()) {
                                    Text("最近连接", color = SaloonMuted, fontSize = 12.sp)
                                    recentServerUrls.forEach { url ->
                                        TextButton(
                                            onClick = { connectToHttpHost(url) },
                                            modifier = Modifier.fillMaxWidth(),
                                        ) { Text(url, color = SaloonGoldBright, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HostQrCard(
    httpUrl: String,
    qrBitmap: ImageBitmap?,
    copiedFeedback: Boolean,
    onCopy: () -> Unit,
    onRefreshIp: () -> Unit,
    onEnterTable: () -> Unit,
    onStopHost: (() -> Unit)? = null,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(Color(0xFF101C14))
            .border(1.dp, Color(0x66F8DF89), RoundedCornerShape(14.dp))
            .padding(12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text = when {
                httpUrl.isEmpty() -> "尚未找到可分享地址。打开热点或连接 Wi-Fi 后刷新 IP。"
                "?mode=lan&room=" in httpUrl -> "聚会房 ${httpUrl.substringAfter("room=")} · 朋友扫码后点「加入房间」"
                else -> "好友扫码打开大厅，再输入房号加入"
            },
            color = SaloonIvory,
            fontSize = 12.sp,
        )
        Text(
            text = httpUrl,
            color = SaloonGoldBright,
            fontSize = 15.5.sp,
            fontWeight = FontWeight.ExtraBold,
        )
        if (qrBitmap != null) {
            Box(
                modifier = Modifier
                    .size(168.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White)
                    .padding(8.dp),
                contentAlignment = Alignment.Center,
            ) {
                Image(
                    bitmap = qrBitmap,
                    contentDescription = "局域网访问地址二维码",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Button(
                onClick = onCopy,
                enabled = httpUrl.isNotBlank(),
                colors = ButtonDefaults.buttonColors(
                    containerColor = SaloonEmerald,
                    contentColor = Color.White,
                ),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
            ) {
                Text(if (copiedFeedback) "已复制 ✓" else "复制地址", fontSize = 12.sp)
            }
            OutlinedButton(
                onClick = onRefreshIp,
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
            ) {
                Text("刷新 IP", color = SaloonIvory, fontSize = 12.sp)
            }
            if (onStopHost != null) {
                TextButton(
                    onClick = onStopHost,
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
                ) {
                    Text("停止房主", color = Color(0xFFFF8A80), fontSize = 12.sp)
                }
            } else {
                TextButton(
                    onClick = onEnterTable,
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
                ) {
                    Text("进入牌桌", color = SaloonGoldBright, fontSize = 12.sp)
                }
            }
        }
    }
}

@Composable
private fun saloonTextFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = SaloonIvory,
    unfocusedTextColor = SaloonIvory,
    cursorColor = SaloonGoldBright,
    focusedBorderColor = SaloonGoldBright,
    unfocusedBorderColor = Color(0x88D4A33B),
    focusedLabelColor = SaloonGoldBright,
    unfocusedLabelColor = SaloonMuted,
)
