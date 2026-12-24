package com.medialocker.app.data.tracking

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.browser.customtabs.CustomTabsCallback
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.browser.customtabs.CustomTabsServiceConnection
import com.medialocker.app.core.domain.DomainValidators

/**
 * Option 2: Launches Chrome Custom Tabs bound to a CustomTabsCallback so MLocker
 * pauses the foreground stopwatch notification when the browser tab hides (when
 * supported by the user's browser). Keeps logins, ad-blockers, and Cloudflare intact.
 */
object CustomTabsTracker {
    private var activeConnection: CustomTabsServiceConnection? = null

    fun launchTrackedCustomTab(
        context: Context,
        rawUrl: String,
    ): Boolean {
        if (!DomainValidators.isValidSourceUrl(rawUrl)) return false
        val uri = Uri.parse(rawUrl.trim())
        val appContext = context.applicationContext

        val provider = CustomTabsClient.getPackageName(appContext, null)
        if (!provider.isNullOrBlank()) {
            unbind(appContext)
            val callback = object : CustomTabsCallback() {
                override fun onNavigationEvent(navigationEvent: Int, extras: Bundle?) {
                    when (navigationEvent) {
                        TAB_HIDDEN -> TrackedSessionService.notifyTabHidden(appContext, hidden = true)
                        TAB_SHOWN -> TrackedSessionService.notifyTabHidden(appContext, hidden = false)
                    }
                }
            }
            val connection = object : CustomTabsServiceConnection() {
                override fun onCustomTabsServiceConnected(name: ComponentName, client: CustomTabsClient) {
                    client.warmup(0L)
                    val session = client.newSession(callback)
                    val customTab = if (session != null) {
                        CustomTabsIntent.Builder(session).build()
                    } else {
                        CustomTabsIntent.Builder().build()
                    }
                    customTab.intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    runCatching { customTab.launchUrl(appContext, uri) }
                        .onFailure { openExternalFallback(appContext, uri) }
                }

                override fun onServiceDisconnected(name: ComponentName?) {
                    activeConnection = null
                }
            }
            val bound = runCatching {
                CustomTabsClient.bindCustomTabsService(appContext, provider, connection)
            }.getOrDefault(false)
            if (bound) {
                activeConnection = connection
                return true
            }
        }

        return runCatching {
            CustomTabsIntent.Builder().build().apply {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                launchUrl(appContext, uri)
            }
            true
        }.getOrElse {
            openExternalFallback(appContext, uri)
        }
    }

    private fun openExternalFallback(context: Context, uri: Uri): Boolean {
        return runCatching {
            context.startActivity(
                Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
            true
        }.getOrDefault(false)
    }

    fun unbind(context: Context) {
        activeConnection?.let { conn ->
            runCatching { context.applicationContext.unbindService(conn) }
        }
        activeConnection = null
    }
}
