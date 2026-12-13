package com.sekerchat.android.core.model

import kotlinx.serialization.json.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SharedRealtimeTest {
    @Test fun matchesServerAndWeb() {
        val source = requireNotNull(javaClass.getResourceAsStream("/realtime.json"))
        val cases = source.bufferedReader().use { SekerChatJson.parseToJsonElement(it.readText()).jsonArray }
        assertTrue(cases.isNotEmpty())
        cases.forEach { case ->
            val data = case.jsonObject
            val parsed = RealtimeParser.parse(data.getValue("event").toString())
            assertEquals(case.toString(), data.getValue("valid").jsonPrimitive.boolean,
                parsed != null && parsed !is UnknownRealtimeEvent)
        }
    }
}
