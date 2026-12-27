package com.gupc.westernpokerlan

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class HomeLibraryTest {
    @Test fun shelfOnlyAcceptsPlayableIds() {
        assertEquals(18, homeGameNames.size)
        val shelf = parseHomeShelf(JSONObject("""{
            "latest":{"mode":"mahstar","info":"第 2 局","at":100,"status":"本机"},
            "recent":["mahstar","mahstar","bad","bluffcard","doudizhu","bridge"],
            "favorites":["bluffdice","mahred","mahjong","lan"],
            "skipped":1
        }"""))
        assertEquals("mahstar", shelf.latest?.mode)
        assertEquals(listOf("mahstar","bluffcard","doudizhu"), shelf.recent)
        assertEquals(listOf("bluffdice","mahred"), shelf.favorites)
        assertTrue(shelf.note.isNotEmpty())
        assertNull(parseHomeShelf(JSONObject("""{"latest":{"mode":"lan","at":1}}""")).latest)
    }
}
