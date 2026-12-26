package com.medialocker.app

import com.medialocker.app.core.domain.ReaderIdleTracker
import com.medialocker.app.core.domain.ReaderTrackingRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReaderTrackingRulesTest {
    @Test
    fun blocksDangerousSchemes() {
        assertTrue(ReaderTrackingRules.isAllowedReaderUrl("https://mangadex.org/chapter/123"))
        assertTrue(ReaderTrackingRules.isAllowedReaderUrl("http://example.com/ch1"))
        assertFalse(ReaderTrackingRules.isAllowedReaderUrl("javascript:alert(1)"))
        assertFalse(ReaderTrackingRules.isAllowedReaderUrl("file:///etc/passwd"))
        assertFalse(ReaderTrackingRules.isAllowedReaderUrl("content://media/external/file"))
        assertFalse(ReaderTrackingRules.isAllowedReaderUrl("data:text/html,<h1>hi</h1>"))
        assertFalse(ReaderTrackingRules.isAllowedReaderUrl("intent://scan/#Intent;scheme=zxing;end"))
    }

    @Test
    fun matchesRegisteredDomainAndSubdomainsOnly() {
        assertTrue(ReaderTrackingRules.isSameRegisteredDomain("https://mangadex.org/title/abc", "mangadex.org"))
        assertTrue(ReaderTrackingRules.isSameRegisteredDomain("https://m.mangadex.org/chapter/1", "mangadex.org"))
        assertTrue(ReaderTrackingRules.isSameRegisteredDomain("https://www.mangadex.org/chapter/1", "mangadex.org"))
        assertFalse(ReaderTrackingRules.isSameRegisteredDomain("https://evil-mangadex.org/chapter/1", "mangadex.org"))
        assertFalse(ReaderTrackingRules.isSameRegisteredDomain("https://ads.other.com/pop", "mangadex.org"))
    }

    @Test
    fun extractsSafeSharedUrlsFromBrowserText() {
        assertEquals(
            "https://mangaplus.shueisha.co.jp/viewer/1001",
            ReaderTrackingRules.extractSharedHttpUrl("Reading this! https://mangaplus.shueisha.co.jp/viewer/1001."),
        )
        assertNull(ReaderTrackingRules.extractSharedHttpUrl("javascript:alert(1)"))
        assertNull(ReaderTrackingRules.extractSharedHttpUrl("no link here"))
    }

    @Test
    fun readerPulseCreditsOnlyWhenFocusedOnDomainAndNotIdle() {
        val t0 = 1_000_000L
        assertTrue(
            ReaderTrackingRules.shouldCreditReaderPulse(
                appInForeground = true,
                isScreenInteractive = true,
                onRegisteredDomain = true,
                userPaused = false,
                nowMs = t0 + 60_000L,
                lastInteractionMs = t0,
                idleCutoffSeconds = 90,
            )
        )
        assertFalse(
            ReaderTrackingRules.shouldCreditReaderPulse(
                appInForeground = true,
                isScreenInteractive = true,
                onRegisteredDomain = true,
                userPaused = false,
                nowMs = t0 + 91_000L,
                lastInteractionMs = t0,
                idleCutoffSeconds = 90,
            )
        )
        assertFalse(
            ReaderTrackingRules.shouldCreditReaderPulse(
                appInForeground = false,
                isScreenInteractive = true,
                onRegisteredDomain = true,
                userPaused = false,
                nowMs = t0 + 5_000L,
                lastInteractionMs = t0,
                idleCutoffSeconds = 90,
            )
        )
        assertFalse(
            ReaderTrackingRules.shouldCreditReaderPulse(
                appInForeground = true,
                isScreenInteractive = true,
                onRegisteredDomain = false,
                userPaused = false,
                nowMs = t0 + 5_000L,
                lastInteractionMs = t0,
                idleCutoffSeconds = 90,
            )
        )
    }

    @Test
    fun idleTrackerUpdatesAndExpiresCleanly() {
        val tracker = ReaderIdleTracker(initialNowMs = 10_000L, idleCutoffSeconds = 60)
        assertFalse(tracker.isIdle(69_999L))
        assertTrue(tracker.isIdle(70_001L))
        tracker.recordInteraction(75_000L)
        assertFalse(tracker.isIdle(100_000L))
    }

    @Test
    fun excludesCompletedAndDroppedTitlesFromTracking() {
        assertTrue(ReaderTrackingRules.isTrackableMediaStatus("in_progress"))
        assertTrue(ReaderTrackingRules.isTrackableMediaStatus("plan_to_consume"))
        assertTrue(ReaderTrackingRules.isTrackableMediaStatus("on_hold"))
        assertFalse(ReaderTrackingRules.isTrackableMediaStatus("completed"))
        assertFalse(ReaderTrackingRules.isTrackableMediaStatus("COMPLETED"))
        assertFalse(ReaderTrackingRules.isTrackableMediaStatus("dropped"))
    }

    @Test
    fun appUsageMatchesApprovedPackageOnlyWhenScreenOnAndNotPaused() {
        val approved = setOf("jp.co.shueisha.mangaplus", "app.mihon")
        assertTrue(ReaderTrackingRules.isApprovedPackageActive("app.mihon", approved, isScreenInteractive = true, userPaused = false))
        assertFalse(ReaderTrackingRules.isApprovedPackageActive("com.twitter.android", approved, isScreenInteractive = true, userPaused = false))
        assertFalse(ReaderTrackingRules.isApprovedPackageActive("app.mihon", approved, isScreenInteractive = false, userPaused = false))
        assertFalse(ReaderTrackingRules.isApprovedPackageActive("app.mihon", approved, isScreenInteractive = true, userPaused = true))
    }
}
