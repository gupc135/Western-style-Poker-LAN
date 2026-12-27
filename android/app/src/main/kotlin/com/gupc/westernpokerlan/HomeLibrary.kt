package com.gupc.westernpokerlan

import android.annotation.SuppressLint
import android.content.Context
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.delay
import org.json.JSONObject

internal data class SavedTable(val mode: String, val info: String, val at: Long, val status: String)
internal data class HomeShelf(
    val latest: SavedTable? = null,
    val recent: List<String> = emptyList(),
    val favorites: List<String> = emptyList(),
    val note: String = "",
    val ready: Boolean = false,
)

internal fun parseHomeShelf(data: JSONObject): HomeShelf {
    fun modes(name: String): List<String> {
        val values = data.optJSONArray(name) ?: return emptyList()
        return (0 until minOf(values.length(), homeGameNames.size)).map { values.optString(it) }
            .filter { it in homeGameNames }.distinct()
    }
    val latest = data.optJSONObject("latest")?.let {
        val mode = it.optString("mode")
        val time = it.optLong("at", 0)
        if (mode !in homeGameNames || time <= 0) null
        else SavedTable(mode, it.optString("info").take(100), time, it.optString("status").take(20))
    }
    val note = when {
        data.optBoolean("changed") -> "档案或存档已更新，请重新选择。"
        data.optInt("skipped") > 0 -> "已跳过无法读取的存档，仍可从原玩法入口检查。"
        else -> ""
    }
    return HomeShelf(latest, modes("recent").take(3), modes("favorites"), note, ready = true)
}

/** Uses the game's WebView storage origin, with bundled modules only and no JS interface. */
internal class HomeLibrary(private val base: String) {
    var shelf by mutableStateOf(HomeShelf())
        private set
    private var reader: WebView? = null
    private var generation = 0
    private val fallback = HomeShelf(note = "存档摘要暂时不可用，可从下方玩法入口继续。")

    @SuppressLint("SetJavaScriptEnabled")
    @Suppress("DEPRECATION")
    fun attach(context: Context) {
        runCatching {
            val view = WebView(context)
            reader = view
            view.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = true
                allowFileAccessFromFileURLs = true
                allowUniversalAccessFromFileURLs = false
                allowContentAccess = false
                blockNetworkLoads = true
            }
            view.webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView, url: String?) {
                    if (reader === view) request("read")
                }

                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    if (reader === view) {
                        reader = null
                        generation++
                        shelf = fallback
                        view.destroy()
                    }
                    return true
                }
            }
            view.loadDataWithBaseURL(
                "file:///android_asset/web/index.html",
                """<!doctype html><meta charset="utf-8"><body id="native-shelf">
                    <script type="module" src="./js/shared/nativeHome.js"></script></body>""",
                "text/html", "UTF-8", null,
            )
        }.onFailure { release(); shelf = fallback }
    }

    fun timeout() {
        if (!shelf.ready) shelf = fallback
    }

    fun release() {
        generation++
        val view = reader ?: return
        reader = null
        view.stopLoading()
        view.destroy()
    }

    fun toggle(mode: String) = request("pin", mode)

    fun open(mode: String, resume: Boolean, choose: (String, String) -> Unit) {
        val name = homeGameNames[mode] ?: return
        request(if (resume) "resume" else "open", mode) { choose(mode, name) }
    }

    private fun request(operation: String, mode: String = "", accepted: (() -> Unit)? = null) {
        val view = reader ?: return
        val ticket = ++generation
        val args = listOf(base, operation, mode).joinToString(",") { JSONObject.quote(it) }
        view.evaluateJavascript("window.readNativeShelf && window.readNativeShelf($args)") { result ->
            if (reader !== view || generation != ticket) return@evaluateJavascript
            val data = runCatching { JSONObject(result.orEmpty()) }.getOrNull()
            if (data == null || data.optBoolean("unavailable")) {
                shelf = fallback
            } else {
                shelf = parseHomeShelf(data)
                if (!data.optBoolean("changed")) accepted?.invoke()
            }
        }
    }
}

@Composable
internal fun rememberHomeLibrary(base: String): HomeLibrary {
    val context = LocalContext.current
    val library = remember(context, base) { HomeLibrary(base) }
    DisposableEffect(library) {
        library.attach(context)
        onDispose { library.release() }
    }
    LaunchedEffect(library) {
        delay(4000L)
        library.timeout()
    }
    return library
}
