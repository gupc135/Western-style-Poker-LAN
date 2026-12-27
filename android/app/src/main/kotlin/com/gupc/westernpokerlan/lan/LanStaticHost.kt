package com.gupc.westernpokerlan.lan

import android.content.res.AssetManager
import android.util.Base64
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 零外部依赖的嵌入式局域网 HTTP + RFC 6455 WebSocket (/ws) 一体化房主服务（Android 模式 2 · v2.0）
 * 与 Node.js 版 server/index.js 共享完全一致的单端口(3000)与 v2.0 JSON 协议：
 * - 有界线程池（最大 32 线程）防止连接洪泛
 * - WebSocket 单帧与分片累计大小上限 64KB（65536 字节）防 OOM
 * - 服务端定时 Ping 心跳自动清理僵尸连接
 * - 提供 GET /api/health 与 GET /api/rooms 接口
 * - 无线/热点网卡优先（wlan/ap/swlan），自动过滤蜂窝/虚拟/隧道网卡
 */
class LanStaticHost(
    private val assets: AssetManager,
    val port: Int = 3000,
) {
    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private var acceptExecutor: ExecutorService? = null
    private var workerPool: ExecutorService? = null
    private var heartbeatScheduler: ScheduledExecutorService? = null
    private var roomManager: LanRoomManager? = null
    private val activeWsConnections = ConcurrentHashMap.newKeySet<WsConnection>()

    private class WsConnection(
        val socket: Socket,
        val output: BufferedOutputStream,
        val writeLock: Any,
        val awaitingPong: AtomicBoolean = AtomicBoolean(false),
    )

    val isRunning: Boolean
        get() = running.get()

    fun getActiveRoomCount(): Int = roomManager?.getActiveRoomCount() ?: 0

    fun start(): Boolean {
        if (running.get()) return true
        return try {
            val socket = ServerSocket(port).apply {
                reuseAddress = true
            }
            serverSocket = socket
            roomManager = LanRoomManager(mahjongSource = { name ->
                assets.open("web/js/games/$name.js").bufferedReader().use { it.readText() }
            })
            running.set(true)

            val workers = ThreadPoolExecutor(
                8,
                MAX_WORKER_THREADS,
                60L,
                TimeUnit.SECONDS,
                LinkedBlockingQueue(MAX_PENDING_CONNECTIONS),
                { r -> Thread(r, "wsp-http-ws-worker").apply { isDaemon = true } },
            )
            workerPool = workers

            val acceptor = Executors.newSingleThreadExecutor { r ->
                Thread(r, "wsp-accept-loop").apply { isDaemon = true }
            }
            acceptExecutor = acceptor
            acceptor.execute { acceptLoop(socket, workers) }

            val hb = Executors.newSingleThreadScheduledExecutor { r ->
                Thread(r, "wsp-ws-heartbeat").apply { isDaemon = true }
            }
            heartbeatScheduler = hb
            hb.scheduleAtFixedRate({ runWsHeartbeat() }, WS_HEARTBEAT_INTERVAL_MS, WS_HEARTBEAT_INTERVAL_MS, TimeUnit.MILLISECONDS)
            true
        } catch (_: Exception) {
            stop()
            false
        }
    }

    fun stop() {
        running.set(false)
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null

        heartbeatScheduler?.shutdownNow()
        heartbeatScheduler = null

        for (conn in activeWsConnections) {
            try {
                conn.socket.close()
            } catch (_: Exception) {
            }
        }
        activeWsConnections.clear()

        roomManager?.shutdown()
        roomManager = null

        acceptExecutor?.shutdownNow()
        acceptExecutor = null

        workerPool?.shutdownNow()
        workerPool = null
    }

    private fun acceptLoop(socket: ServerSocket, executor: ExecutorService) {
        while (running.get()) {
            try {
                val client = socket.accept()
                try {
                    executor.execute { handleClient(client) }
                } catch (_: RejectedExecutionException) {
                    // 连接池已满，优雅拒绝新连接防止雪崩
                    try {
                        client.close()
                    } catch (_: Exception) {
                    }
                }
            } catch (_: Exception) {
                if (!running.get()) break
            }
        }
    }

    private fun runWsHeartbeat() {
        if (!running.get()) return
        for (conn in activeWsConnections) {
            if (conn.socket.isClosed) {
                activeWsConnections.remove(conn)
                continue
            }
            if (conn.awaitingPong.getAndSet(true)) {
                // 上一个心跳周期未收到 Pong 或任何上行帧，判定为僵尸连接并清理
                activeWsConnections.remove(conn)
                try {
                    conn.socket.close()
                } catch (_: Exception) {
                }
            } else {
                synchronized(conn.writeLock) {
                    try {
                        writeWsFrame(conn.output, 0x9, ByteArray(0))
                    } catch (_: Exception) {
                        activeWsConnections.remove(conn)
                        try {
                            conn.socket.close()
                        } catch (_: Exception) {
                        }
                    }
                }
            }
        }
    }

    private fun handleClient(client: Socket) {
        try {
            client.soTimeout = 10_000
            val input = BufferedInputStream(client.getInputStream())
            val output = BufferedOutputStream(client.getOutputStream())
            val requestLine = readLine(input) ?: run { client.close(); return }
            val parts = requestLine.split(" ")
            if (parts.size < 2) {
                client.use {
                    writeResponse(output, 400, "Bad Request", "text/plain; charset=utf-8", "Bad Request".toByteArray(), false)
                }
                return
            }
            val method = parts[0]
            val rawTarget = parts[1].substringBefore("?")
            val decodedPath = try {
                URLDecoder.decode(rawTarget, "UTF-8")
            } catch (_: Exception) {
                client.use {
                    writeResponse(output, 400, "Bad Request", "text/plain; charset=utf-8", "Bad Request".toByteArray(), method == "HEAD")
                }
                return
            }

            val headers = linkedMapOf<String, String>()
            while (true) {
                val line = readLine(input) ?: break
                if (line.isEmpty()) break
                val colon = line.indexOf(':')
                if (colon > 0) {
                    headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
                }
            }

            // WebSocket 升级握手（/ws）
            val upgrade = headers["upgrade"]?.lowercase()
            val wsKey = headers["sec-websocket-key"]
            if (decodedPath == "/ws" && upgrade == "websocket" && !wsKey.isNullOrEmpty()) {
                handleWebSocket(client, input, output, wsKey)
                return
            }

            client.use {
                if (method != "GET" && method != "HEAD") {
                    writeResponse(output, 405, "Method Not Allowed", "text/plain; charset=utf-8", ByteArray(0), method == "HEAD")
                    return
                }

                if (decodedPath == "/api/health") {
                    val (roomCount, onlinePlayers) = roomManager?.getStats() ?: (0 to 0)
                    val bodyJson = JSONObject()
                        .put("ok", true)
                        .put("service", "western-style-poker-android-host")
                        .put("version", LanRoomManager.SERVER_VERSION)
                        .put("mode", "android-embedded")
                        .put("port", port)
                        .put("limits", JSONObject().put("minSeats", 2).put("maxSeats", 8))
                        .put("rooms", JSONObject().put("roomCount", roomCount).put("onlinePlayers", onlinePlayers))
                    writeResponse(
                        output,
                        200,
                        "OK",
                        "application/json; charset=utf-8",
                        bodyJson.toString().toByteArray(Charsets.UTF_8),
                        method == "HEAD",
                        cacheControl = "no-store",
                    )
                    return
                }

                if (decodedPath == "/api/rooms") {
                    val roomsArr = roomManager?.listRoomsJson() ?: org.json.JSONArray()
                    val bodyJson = LanParty.advertise(JSONObject().put("rooms", roomsArr))
                    writeResponse(
                        output,
                        200,
                        "OK",
                        "application/json; charset=utf-8",
                        bodyJson.toString().toByteArray(Charsets.UTF_8),
                        method == "HEAD",
                        cacheControl = "no-store",
                    )
                    return
                }

                val rel = if (decodedPath == "/" || decodedPath.isEmpty()) "index.html" else decodedPath.trimStart('/')
                if (rel.contains("..") || rel.contains('\\')) {
                    writeResponse(output, 403, "Forbidden", "text/plain; charset=utf-8", "Forbidden".toByteArray(), method == "HEAD")
                    return
                }

                val assetBytes = readAsset("web/$rel")
                if (assetBytes == null) {
                    writeResponse(output, 404, "Not Found", "text/plain; charset=utf-8", "Not Found".toByteArray(), method == "HEAD")
                    return
                }

                writeResponse(output, 200, "OK", guessMime(rel), assetBytes, method == "HEAD")
            }
        } catch (_: Exception) {
            try {
                client.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun handleWebSocket(
        socket: Socket,
        input: BufferedInputStream,
        output: BufferedOutputStream,
        secKey: String,
    ) {
        val mgr = roomManager ?: run { socket.close(); return }
        val sha1 = MessageDigest.getInstance("SHA-1")
            .digest((secKey + WS_MAGIC_GUID).toByteArray(Charsets.UTF_8))
        val accept = Base64.encodeToString(sha1, Base64.NO_WRAP)

        val handshake = buildString {
            append("HTTP/1.1 101 Switching Protocols\r\n")
            append("Upgrade: websocket\r\n")
            append("Connection: Upgrade\r\n")
            append("Sec-WebSocket-Accept: $accept\r\n\r\n")
        }
        output.write(handshake.toByteArray(Charsets.UTF_8))
        output.flush()
        socket.soTimeout = 0 // 长连接由服务端 Ping 心跳负责检活

        val writeLock = Any()
        val conn = WsConnection(socket, output, writeLock)
        activeWsConnections.add(conn)

        val session = object : WsClientSession {
            override fun sendText(text: String) {
                val payload = text.toByteArray(Charsets.UTF_8)
                synchronized(writeLock) {
                    try {
                        writeWsFrame(output, 0x1, payload)
                    } catch (_: Exception) {
                        try {
                            socket.close()
                        } catch (_: Exception) {
                        }
                    }
                }
            }

            override fun close() {
                synchronized(writeLock) {
                    try {
                        writeWsFrame(output, 0x8, ByteArray(0))
                    } catch (_: Exception) {
                    }
                    try {
                        socket.close()
                    } catch (_: Exception) {
                    }
                }
            }
        }

        mgr.onOpen(session)
        try {
            val fragmented = ByteArrayOutputStream()
            var expectingContinuation = false
            while (running.get() && !socket.isClosed) {
                val b0 = input.read()
                if (b0 == -1) break
                val b1 = input.read()
                if (b1 == -1) break

                val fin = (b0 and 0x80) != 0
                val opcode = b0 and 0x0F
                val masked = (b1 and 0x80) != 0
                var len = (b1 and 0x7F).toLong()
                if (len == 126L) {
                    val hi = readExactByte(input)
                    val lo = readExactByte(input)
                    len = ((hi shl 8) or lo).toLong()
                } else if (len == 127L) {
                    len = 0L
                    repeat(8) { len = (len shl 8) or readExactByte(input).toLong() }
                }
                // 单帧长度合法性与 64KB 防 OOM 上限校验
                if (len < 0L || len > MAX_WS_PAYLOAD_BYTES) {
                    sendCloseCode(writeLock, output, 1009)
                    break
                }
                val isControl = (opcode and 0x08) != 0
                if (isControl && (!fin || len > 125L)) {
                    sendCloseCode(writeLock, output, 1002)
                    break
                }

                val maskKey = if (masked) readExactBytes(input, 4) else null
                val data = readExactBytes(input, len.toInt())
                if (maskKey != null) {
                    for (i in data.indices) {
                        data[i] = (data[i].toInt() xor maskKey[i % 4].toInt()).toByte()
                    }
                }

                // 收到任意合法客户端帧即刷新心跳存活标志
                conn.awaitingPong.set(false)

                when (opcode) {
                    0x8 -> break // Close
                    0x9 -> synchronized(writeLock) { writeWsFrame(output, 0xA, data) } // Ping -> Pong
                    0xA -> {} // Pong
                    0x1 -> {
                        if (expectingContinuation) {
                            sendCloseCode(writeLock, output, 1002)
                            break
                        }
                        fragmented.reset()
                        if (data.size > MAX_WS_PAYLOAD_BYTES) {
                            sendCloseCode(writeLock, output, 1009)
                            break
                        }
                        fragmented.write(data)
                        if (fin) {
                            val text = fragmented.toString("UTF-8")
                            fragmented.reset()
                            mgr.onTextMessage(session, text)
                        } else {
                            expectingContinuation = true
                        }
                    }
                    0x0 -> {
                        if (!expectingContinuation) {
                            sendCloseCode(writeLock, output, 1002)
                            break
                        }
                        // 分片累计大小严格限制 <= 65536 字节防 OOM
                        if (fragmented.size() + data.size > MAX_WS_PAYLOAD_BYTES) {
                            sendCloseCode(writeLock, output, 1009)
                            break
                        }
                        fragmented.write(data)
                        if (fin) {
                            val text = fragmented.toString("UTF-8")
                            fragmented.reset()
                            expectingContinuation = false
                            mgr.onTextMessage(session, text)
                        }
                    }
                    else -> {
                        // 不支持二进制或其他扩展帧
                        sendCloseCode(writeLock, output, 1003)
                        break
                    }
                }
            }
        } catch (_: Exception) {
        } finally {
            activeWsConnections.remove(conn)
            mgr.onClose(session)
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun sendCloseCode(writeLock: Any, output: BufferedOutputStream, code: Int) {
        val payload = byteArrayOf(((code shr 8) and 0xFF).toByte(), (code and 0xFF).toByte())
        synchronized(writeLock) {
            try {
                writeWsFrame(output, 0x8, payload)
            } catch (_: Exception) {
            }
        }
    }

    private fun readExactByte(input: BufferedInputStream): Int {
        val b = input.read()
        if (b == -1) throw EOFException()
        return b
    }

    private fun readExactBytes(input: BufferedInputStream, length: Int): ByteArray {
        val out = ByteArray(length)
        var offset = 0
        while (offset < length) {
            val read = input.read(out, offset, length - offset)
            if (read == -1) throw EOFException()
            offset += read
        }
        return out
    }

    private fun writeWsFrame(output: BufferedOutputStream, opcode: Int, payload: ByteArray) {
        output.write(0x80 or (opcode and 0x0F))
        val len = payload.size
        when {
            len <= 125 -> output.write(len)
            len <= 65535 -> {
                output.write(126)
                output.write((len shr 8) and 0xFF)
                output.write(len and 0xFF)
            }
            else -> {
                output.write(127)
                val l = len.toLong()
                for (shift in 56 downTo 0 step 8) {
                    output.write(((l ushr shift) and 0xFFL).toInt())
                }
            }
        }
        if (payload.isNotEmpty()) output.write(payload)
        output.flush()
    }

    private fun readLine(input: BufferedInputStream): String? {
        val baos = ByteArrayOutputStream()
        var prev = -1
        while (true) {
            val b = input.read()
            if (b == -1) return if (baos.size() == 0) null else baos.toString("UTF-8")
            if (b == '\n'.code) {
                val str = baos.toString("UTF-8")
                return if (prev == '\r'.code && str.isNotEmpty()) str.dropLast(1) else str
            }
            baos.write(b)
            prev = b
            if (baos.size() > 8192) return null
        }
    }

    private fun readAsset(assetPath: String): ByteArray? {
        return try {
            assets.open(assetPath).use { it.readBytes() }
        } catch (_: Exception) {
            null
        }
    }

    private fun writeResponse(
        output: BufferedOutputStream,
        status: Int,
        reason: String,
        contentType: String,
        body: ByteArray,
        headOnly: Boolean,
        cacheControl: String = "no-cache",
    ) {
        val headers = buildString {
            append("HTTP/1.1 $status $reason\r\n")
            append("Content-Type: $contentType\r\n")
            append("Content-Length: ${body.size}\r\n")
            append("Cache-Control: $cacheControl\r\n")
            append("Connection: close\r\n\r\n")
        }
        output.write(headers.toByteArray(Charsets.UTF_8))
        if (!headOnly && body.isNotEmpty()) {
            output.write(body)
        }
        output.flush()
    }

    private fun guessMime(path: String): String {
        val lower = path.lowercase()
        return when {
            lower.endsWith(".html") -> "text/html; charset=utf-8"
            lower.endsWith(".css") -> "text/css; charset=utf-8"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript; charset=utf-8"
            lower.endsWith(".json") -> "application/json; charset=utf-8"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".ico") -> "image/x-icon"
            lower.endsWith(".mp3") -> "audio/mpeg"
            lower.endsWith(".ogg") -> "audio/ogg"
            lower.endsWith(".opus") -> "audio/ogg; codecs=opus"
            lower.endsWith(".wav") -> "audio/wav"
            lower.endsWith(".m4a") -> "audio/mp4"
            else -> "application/octet-stream"
        }
    }

    companion object {
        private const val WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        private const val MAX_WORKER_THREADS = 32
        private const val MAX_PENDING_CONNECTIONS = 64
        private const val MAX_WS_PAYLOAD_BYTES = 65536
        private const val WS_HEARTBEAT_INTERVAL_MS = 20_000L

        private val BLOCKED_IFACE_REGEX = Regex(
            "(rmnet|ccmni|pdp|tun|tap|ppp|tailscale|wg|wireguard|zerotier|dummy|veth|docker|clash|utun|ipsec|epdg)",
            RegexOption.IGNORE_CASE,
        )
        private val HOTSPOT_REGEX = Regex("^(ap[0-9_]|ap$|swlan|softap|wlan[0-9]+[-_]ap).*", RegexOption.IGNORE_CASE)
        private val PREFERRED_WLAN_REGEX = Regex("^(wlan|ap|swlan|softap|wifi|p2p).*", RegexOption.IGNORE_CASE)
        private val SECONDARY_LAN_REGEX = Regex("^(eth|en|usb|rndis).*", RegexOption.IGNORE_CASE)

        /**
         * 优先选取无线与手机热点网卡（wlan/ap/swlan），过滤蜂窝/隧道/虚拟网卡（rmnet/ccmni/tun/tailscale/dummy）。
         */
        fun getLocalIpv4(): String? = getLocalIpv4Candidates().firstOrNull()

        fun getLocalIpv4Candidates(): List<String> {
            return try {
                val interfaces = NetworkInterface.getNetworkInterfaces() ?: return emptyList()
                val candidates = mutableListOf<Pair<Int, String>>()
                for (ni in interfaces) {
                    if (!ni.isUp || ni.isLoopback || ni.isVirtual) continue
                    val name = ni.name.orEmpty()
                    if (BLOCKED_IFACE_REGEX.containsMatchIn(name)) continue

                    for (addr in ni.inetAddresses) {
                        if (addr !is Inet4Address || addr.isLoopbackAddress || addr.isLinkLocalAddress) continue
                        val ip = addr.hostAddress ?: continue
                        if (isCgnatAddress(ip)) continue

                        val baseScore = when {
                            HOTSPOT_REGEX.matches(name) -> 130
                            PREFERRED_WLAN_REGEX.matches(name) -> 100
                            SECONDARY_LAN_REGEX.matches(name) -> 60
                            else -> 30
                        }
                        val privateBonus = if (addr.isSiteLocalAddress) 20 else 0
                        candidates.add((baseScore + privateBonus) to ip)
                    }
                }
                candidates.sortedByDescending { it.first }.map { it.second }.distinct()
            } catch (_: Exception) {
                emptyList()
            }
        }

        private fun isCgnatAddress(ip: String): Boolean {
            val parts = ip.split(".")
            if (parts.size != 4) return false
            val a = parts[0].toIntOrNull() ?: return false
            val b = parts[1].toIntOrNull() ?: return false
            return a == 100 && b in 64..127
        }
    }
}
