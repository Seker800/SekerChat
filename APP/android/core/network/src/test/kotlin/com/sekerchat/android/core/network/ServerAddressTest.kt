package com.sekerchat.android.core.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerAddressTest {

    @Test
    fun `adds https to a bare host`() {
        assertEquals("https://im.example.com", ServerAddress.normalize("im.example.com"))
    }

    @Test
    fun `keeps an explicit scheme and strips the trailing slash`() {
        assertEquals("http://10.0.2.2:3100", ServerAddress.normalize("http://10.0.2.2:3100/"))
    }

    @Test
    fun `strips a pasted api suffix so the app does not double it`() {
        assertEquals("https://im.example.com", ServerAddress.normalize("https://im.example.com/api"))
        assertEquals("https://im.example.com", ServerAddress.normalize("https://im.example.com/api/"))
    }

    @Test
    fun `drops query and fragment`() {
        assertEquals(
            "https://im.example.com",
            ServerAddress.normalize("https://im.example.com/?foo=1#bar"),
        )
    }

    @Test
    fun `empty input stays empty`() {
        assertEquals("", ServerAddress.normalize("   "))
        assertFalse(ServerAddress("") .isConfigured())
    }

    @Test
    fun `derives api and websocket endpoints together`() {
        val address = ServerAddress("https://im.example.com")
        assertEquals("https://im.example.com/api/", address.apiBaseUrl)
        assertEquals("wss://im.example.com/realtime", address.realtimeUrl)

        val local = ServerAddress("http://10.0.2.2:3100")
        assertEquals("http://10.0.2.2:3100/api/", local.apiBaseUrl)
        assertEquals("ws://10.0.2.2:3100/realtime", local.realtimeUrl)
    }

    @Test
    fun `rebasing a new address updates every derived endpoint`() {
        val address = ServerAddress("https://old.example.com")
        address.update("new.example.com")
        assertTrue(address.isConfigured())
        assertEquals("https://new.example.com", address.origin)
        assertEquals("wss://new.example.com/realtime", address.realtimeUrl)
    }
}
