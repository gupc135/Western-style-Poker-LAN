package com.gupc.westernpokerlan

import java.net.URI

internal const val DEFAULT_CLOUD_SERVER_URL = "https://47.95.31.200"

internal data class ServerEndpoint(val base: String, val room: String? = null) {
    val socket: String get() = base.replaceFirst("http", "ws") + "/ws"

    companion object {
        private val invitation = Regex("(?:^|&)room=([a-zA-Z0-9]{4})(?:&|$)")

        fun parse(raw: String): ServerEndpoint? {
            val value = raw.trim()
            if (value.isBlank()) return null
            val uri = runCatching { URI(if ("://" in value) value else "http://$value") }
                .getOrNull() ?: return null
            val host = uri.host?.lowercase() ?: return null
            if (uri.rawUserInfo != null || uri.rawFragment != null ||
                uri.rawAuthority.endsWith(':') || uri.rawPath.trimEnd('/') !in setOf("", "/ws") ||
                (uri.port != -1 && uri.port !in 1..65535)
            ) return null
            val secure = when (uri.scheme.lowercase()) {
                "https", "wss" -> true
                "http", "ws" -> false
                else -> return null
            }
            val room = invitation.find(uri.rawQuery.orEmpty())?.groupValues?.get(1)?.uppercase()
            val base = if (host == "47.95.31.200" && uri.port in setOf(-1, 80, 443, 3000)) {
                DEFAULT_CLOUD_SERVER_URL
            } else {
                val scheme = if (secure) "https" else "http"
                val port = if (uri.port == -1 || uri.port == (if (secure) 443 else 80)) "" else ":${uri.port}"
                "$scheme://$host$port"
            }
            return ServerEndpoint(base, room)
        }
    }
}
