package com.medialocker.app

import com.medialocker.app.data.update.AndroidUpdateChecker
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidUpdateCheckerTest {
    @Test
    fun comparesSemanticVersionsAccurately() {
        assertTrue(AndroidUpdateChecker.compareVersions("2.0.0", "1.8.0") > 0)
        assertTrue(AndroidUpdateChecker.compareVersions("v2.0.1", "2.0.0") > 0)
        assertTrue(AndroidUpdateChecker.compareVersions("2.1.0", "2.0.0") > 0)
        assertTrue(AndroidUpdateChecker.compareVersions("1.8.0", "1.8.0") == 0)
        assertTrue(AndroidUpdateChecker.compareVersions("1.7.9", "1.8.0") < 0)
    }
}
