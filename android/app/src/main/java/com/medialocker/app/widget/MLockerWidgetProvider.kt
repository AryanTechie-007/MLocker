package com.medialocker.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.medialocker.app.MainActivity
import com.medialocker.app.R
import com.medialocker.app.data.db.MLockerDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Local-only Android Home Screen widget showing the latest in-progress title
 * and total library count from the on-device Room SQLite DB.
 */
class MLockerWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val dao = MLockerDatabase.getInstance(context).dao()
                val all = dao.getAllMediaOnce()
                val inProgress = all.firstOrNull { it.status == "in_progress" }
                val completedCount = all.count { it.status == "completed" }
                val titleText = inProgress?.title ?: if (all.isEmpty()) "No titles yet" else "${all.size} titles tracked"
                val subtitleText = when {
                    inProgress != null && inProgress.mediaType == "manga" && (inProgress.readChapters ?: 0) > 0 ->
                        "Ch ${inProgress.readChapters}" + (inProgress.totalChapters?.let { " / $it" } ?: "")
                    inProgress != null && (inProgress.watchedEpisodes ?: 0) > 0 ->
                        "Ep ${inProgress.watchedEpisodes}" + (inProgress.totalEpisodes?.let { " / $it" } ?: "")
                    else -> "$completedCount completed · Tap to open"
                }

                val openIntent = PendingIntent.getActivity(
                    context,
                    0,
                    Intent(context, MainActivity::class.java),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )

                for (widgetId in appWidgetIds) {
                    val views = RemoteViews(context.packageName, R.layout.widget_mlocker).apply {
                        setTextViewText(R.id.widget_title, titleText)
                        setTextViewText(R.id.widget_subtitle, subtitleText)
                        setOnClickPendingIntent(R.id.widget_root, openIntent)
                    }
                    appWidgetManager.updateAppWidget(widgetId, views)
                }
            } finally {
                pendingResult.finish()
            }
        }
    }
}
