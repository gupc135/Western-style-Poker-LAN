package com.gupc.westernpokerlan

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServerEndpointTest {
    @Test fun oldAndCurrentAddressesUseOneSecureOrigin() {
        for (address in listOf("47.95.31.200", "http://47.95.31.200:3000/", "47.95.31.200:443",
            "ws://47.95.31.200:3000/ws", "WSS://47.95.31.200/ws", DEFAULT_CLOUD_SERVER_URL)) {
            val server = requireNotNull(ServerEndpoint.parse(address))
            assertEquals(DEFAULT_CLOUD_SERVER_URL, server.base)
            assertEquals("wss://47.95.31.200/ws", server.socket)
        }
    }

    @Test fun localHostsAndInvitationsRemainUsable() {
        val server = requireNotNull(ServerEndpoint.parse("192.168.1.6:3000/?mode=lan&room=q7a9"))
        assertEquals("ws://192.168.1.6:3000/ws", server.socket)
        assertEquals("Q7A9", server.room)
        assertEquals("https://cards.example:8443", ServerEndpoint.parse("wss://cards.example:8443/ws/")?.base)
        assertEquals("ws://[::1]:3000/ws", ServerEndpoint.parse("[::1]:3000")?.socket)
    }

    @Test fun malformedAddressesAreRejected() {
        for (address in listOf("", "foo bar", "file:///tmp", "ftp://host", "http://user@host",
            "http://host:0", "host:65536", "https://host:/", "https://host/path")) {
            assertNull(address, ServerEndpoint.parse(address))
        }
    }
}
