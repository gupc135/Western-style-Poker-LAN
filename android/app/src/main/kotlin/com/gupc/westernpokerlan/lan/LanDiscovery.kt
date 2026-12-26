package com.gupc.westernpokerlan.lan

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

data class DiscoveredHost(
    val url: String,
    val label: String,
    val sourceIp: String,
)

/**
 * 局域网 UDP 广播信标（端口 3001）：
 * Android 手机房主与 PC Node.js 房主均发送 "WSP_LAN_HOST|<httpUrl>|<label>"，
 * 手机端点击“搜索局域网房主”即可自动发现并一键加入，无需手输 IP。
 */
object LanDiscovery {
    const val UDP_PORT = 3001
    private const val PREFIX = "WSP_LAN_HOST|"

    private val scheduler = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "wsp-udp-beacon").apply { isDaemon = true }
    }
    private var beaconTask: ScheduledFuture<*>? = null

    fun startBeacon(httpUrlProvider: () -> String, label: String = "Android 手机房主") {
        stopBeacon()
        beaconTask = scheduler.scheduleAtFixedRate({
            try {
                val url = httpUrlProvider().trim()
                if (url.isEmpty()) return@scheduleAtFixedRate
                val msg = "$PREFIX$url|$label".toByteArray(Charsets.UTF_8)
                val targets = collectBroadcastTargets()
                DatagramSocket().use { sock ->
                    sock.broadcast = true
                    for (addr in targets) {
                        try {
                            val packet = DatagramPacket(msg, msg.size, addr, UDP_PORT)
                            sock.send(packet)
                        } catch (_: Exception) {
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }, 0L, 2000L, TimeUnit.MILLISECONDS)
    }

    fun stopBeacon() {
        beaconTask?.cancel(true)
        beaconTask = null
    }

    fun scan(timeoutMs: Int = 2600): List<DiscoveredHost> {
        val found = linkedMapOf<String, DiscoveredHost>()
        var socket: DatagramSocket? = null
        try {
            // 使用未绑定构造 + reuseAddress + 显式绑定，避免与本机信标或残留套接字端口冲突
            socket = DatagramSocket(null).apply {
                reuseAddress = true
                broadcast = true
                bind(InetSocketAddress(UDP_PORT))
                soTimeout = 400
            }
            val deadline = System.currentTimeMillis() + timeoutMs
            val buf = ByteArray(512)
            while (System.currentTimeMillis() < deadline) {
                try {
                    val packet = DatagramPacket(buf, buf.size)
                    socket.receive(packet)
                    val text = String(packet.data, 0, packet.length, Charsets.UTF_8).trim()
                    if (text.startsWith(PREFIX)) {
                        val parts = text.removePrefix(PREFIX).split("|")
                        val url = parts.getOrNull(0)?.trim().orEmpty()
                        val label = parts.getOrNull(1)?.trim().orEmpty().ifEmpty { "局域网房主" }
                        if (url.startsWith("http://") || url.startsWith("https://")) {
                            found[url] = DiscoveredHost(url, label, packet.address.hostAddress ?: "")
                        }
                    }
                } catch (_: java.net.SocketTimeoutException) {
                }
            }
        } catch (_: Exception) {
        } finally {
            try {
                socket?.close()
            } catch (_: Exception) {
            }
        }
        return found.values.toList()
    }

    private fun collectBroadcastTargets(): List<InetAddress> {
        val targets = linkedSetOf<InetAddress>()
        try {
            targets.add(InetAddress.getByName("255.255.255.255"))
        } catch (_: Exception) {
        }
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            if (interfaces != null) {
                for (ni in interfaces) {
                    if (!ni.isUp || ni.isLoopback) continue
                    for (ia in ni.interfaceAddresses) {
                        val bcast = ia.broadcast
                        if (bcast != null) targets.add(bcast)
                    }
                }
            }
        } catch (_: Exception) {
        }
        return targets.toList()
    }
}
