package com.abhinavxt.loopwise

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateCheckTest {
    @Test
    fun newerVersionsAreNewer() {
        assertTrue(UpdateCheck.isNewer("1.3", "1.2"))
        assertTrue(UpdateCheck.isNewer("1.10", "1.9"))
        assertTrue(UpdateCheck.isNewer("1.2.1", "1.2"))
        assertTrue(UpdateCheck.isNewer("2.0", "1.12.4"))
    }

    @Test
    fun sameOrOlderVersionsAreNot() {
        assertFalse(UpdateCheck.isNewer("1.2", "1.2"))
        assertFalse(UpdateCheck.isNewer("1.2.0", "1.2"))
        assertFalse(UpdateCheck.isNewer("1.1", "1.2"))
        assertFalse(UpdateCheck.isNewer("1.9", "1.10"))
    }

    @Test
    fun suffixesAreIgnored() {
        assertFalse(UpdateCheck.isNewer("1.2-beta", "1.2"))
        assertTrue(UpdateCheck.isNewer("1.3-rc1", "1.2"))
    }
}
