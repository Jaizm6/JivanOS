package com.jaiz.jivanos

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Renders real tappable checkbox notifications using DecoratedCustomViewStyle + RemoteViews
 * on Android, updating notifications in place silently without re-alerting or opening the app.
 */
object ChecklistNotificationHelper {

    private const val BROADCAST_TIMEOUT_MS = 8000L
    private val broadcastExecutor = Executors.newSingleThreadExecutor()
    private val timeoutHandler = Handler(Looper.getMainLooper())

    private val ROW_CONTAINER_IDS = intArrayOf(
        R.id.notif_row_0,
        R.id.notif_row_1,
        R.id.notif_row_2,
        R.id.notif_row_3,
        R.id.notif_row_4
    )
    private val ROW_CHECK_IDS = intArrayOf(
        R.id.notif_row_check_0,
        R.id.notif_row_check_1,
        R.id.notif_row_check_2,
        R.id.notif_row_check_3,
        R.id.notif_row_check_4
    )
    private val ROW_LABEL_IDS = intArrayOf(
        R.id.notif_row_label_0,
        R.id.notif_row_label_1,
        R.id.notif_row_label_2,
        R.id.notif_row_label_3,
        R.id.notif_row_label_4
    )

    @JvmStatic
    fun parseRowsJson(rawJson: String?): List<ChecklistOutboxLogic.ChecklistRowState> {
        if (rawJson.isNullOrBlank()) return emptyList()
        return try {
            val arr = JSONArray(rawJson)
            val rows = mutableListOf<ChecklistOutboxLogic.ChecklistRowState>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id", "").trim()
                val label = obj.optString("label", obj.optString("text", "")).trim()
                if (id.isEmpty() || label.isEmpty()) continue
                val checked = obj.optBoolean("checked", obj.optBoolean("done", false))
                rows.add(ChecklistOutboxLogic.ChecklistRowState(id = id, label = label, checked = checked))
            }
            rows
        } catch (_: Throwable) {
            emptyList()
        }
    }

    @JvmStatic
    fun showOrUpdateChecklistNotification(
        context: Context,
        state: ChecklistOutboxLogic.ChecklistNotificationState,
        silentInPlaceUpdate: Boolean
    ): Boolean {
        if (state.rows.isEmpty()) {
            return false
        }
        return try {
            JivanNotificationReceiver.ensureNotificationChannels(context)
            ChecklistOutboxStore.saveNotificationState(context, state)

            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                ?: return false

            val model = ChecklistOutboxLogic.buildDisplayModel(state)
            val pkg = context.packageName

            val collapsedRv = RemoteViews(pkg, R.layout.notif_checklist_collapsed).apply {
                setTextViewText(R.id.notif_collapsed_title, model.title)
                setTextViewText(R.id.notif_collapsed_summary, model.collapsedSummary)
            }

            val expandedRv = RemoteViews(pkg, R.layout.notif_checklist_expanded).apply {
                setTextViewText(R.id.notif_expanded_title, model.title)
                setTextViewText(R.id.notif_expanded_progress, model.progressText)

                for (slot in 0 until ChecklistOutboxLogic.MAX_CHECKLIST_ROWS) {
                    val row = model.visibleRows.getOrNull(slot)
                    if (row == null) {
                        setViewVisibility(ROW_CONTAINER_IDS[slot], View.GONE)
                    } else {
                        setViewVisibility(ROW_CONTAINER_IDS[slot], View.VISIBLE)
                        setTextViewText(ROW_LABEL_IDS[slot], row.label)
                        setImageViewResource(
                            ROW_CHECK_IDS[slot],
                            if (row.checked) R.drawable.ic_checkbox_checked else R.drawable.ic_checkbox_unchecked
                        )
                        setContentDescription(ROW_CONTAINER_IDS[slot], row.contentDescription)
                        val togglePi = buildBroadcastPendingIntent(
                            context = context,
                            state = state,
                            action = "toggle_row",
                            rowId = row.rowId,
                            rowIndex = slot
                        )
                        setOnClickPendingIntent(ROW_CONTAINER_IDS[slot], togglePi)
                    }
                }

                if (model.overflowCount > 0) {
                    setViewVisibility(R.id.notif_more_row, View.VISIBLE)
                    setTextViewText(R.id.notif_more_label, model.moreLabel)
                    setOnClickPendingIntent(
                        R.id.notif_more_row,
                        buildOpenActivityPendingIntent(context, state, "open_more")
                    )
                } else {
                    setViewVisibility(R.id.notif_more_row, View.GONE)
                }

                setTextViewText(R.id.notif_btn_done, model.doneLabel)
                setOnClickPendingIntent(
                    R.id.notif_btn_done,
                    buildBroadcastPendingIntent(
                        context = context,
                        state = state,
                        action = "done",
                        rowId = "",
                        rowIndex = -1
                    )
                )

                if (model.hasAddAmount) {
                    setViewVisibility(R.id.notif_btn_add_amount, View.VISIBLE)
                    setOnClickPendingIntent(
                        R.id.notif_btn_add_amount,
                        buildOpenActivityPendingIntent(context, state, "add_amount")
                    )
                } else {
                    setViewVisibility(R.id.notif_btn_add_amount, View.GONE)
                }

                setTextViewText(R.id.notif_btn_snooze, model.snoozeLabel)
                setOnClickPendingIntent(
                    R.id.notif_btn_snooze,
                    buildBroadcastPendingIntent(
                        context = context,
                        state = state,
                        action = "snooze",
                        rowId = "",
                        rowIndex = -1
                    )
                )
            }

            val iconRes = context.applicationInfo.icon.takeIf { it != 0 }
                ?: android.R.drawable.ic_popup_reminder
            val contentPi = buildOpenActivityPendingIntent(context, state, "open")

            val channelId = if (state.channelId.isNotBlank()) {
                state.channelId
            } else {
                JivanNotificationReceiver.CHANNEL_NORMAL_PANEL
            }
            val priority = when {
                silentInPlaceUpdate -> NotificationCompat.PRIORITY_DEFAULT
                state.isAlarm -> NotificationCompat.PRIORITY_MAX
                state.style == "popup_card" || state.style == "notification_alert" || state.style == "dynamic_island" ->
                    NotificationCompat.PRIORITY_HIGH
                else -> NotificationCompat.PRIORITY_DEFAULT
            }

            val builder = NotificationCompat.Builder(context, channelId)
                .setSmallIcon(iconRes)
                .setContentTitle(model.title)
                .setContentText(model.collapsedSummary)
                .setCustomContentView(collapsedRv)
                .setCustomBigContentView(expandedRv)
                .setStyle(NotificationCompat.DecoratedCustomViewStyle())
                .setContentIntent(contentPi)
                .setPriority(priority)
                .setAutoCancel(false)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)

            if (silentInPlaceUpdate) {
                builder.setOnlyAlertOnce(true)
                    .setSilent(true)
                    .setVibrate(null)
                    .setSound(null)
            } else if (state.isAlarm) {
                builder.setVibrate(longArrayOf(0L))
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
            } else {
                builder.setCategory(NotificationCompat.CATEGORY_REMINDER)
            }

            if (!JivanNotificationReceiver.areSystemNotificationsEnabled(context)) {
                return false
            }
            nm.notify(state.tag, state.notifId, builder.build())
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JvmStatic
    fun dismissChecklistNotification(
        context: Context,
        notifId: Int,
        tag: String?,
        type: String?,
        itemId: String?,
        occurrenceDate: String?
    ) {
        try {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            val safeTag = tag?.trim().orEmpty()
            if (nm != null && notifId != 0) {
                if (safeTag.isNotEmpty()) {
                    nm.cancel(safeTag, notifId)
                }
                nm.cancel(notifId)
            }
            if (!type.isNullOrBlank() && !itemId.isNullOrBlank()) {
                ChecklistOutboxStore.deleteNotificationState(
                    context,
                    ChecklistOutboxLogic.normalizeType(type),
                    itemId,
                    occurrenceDate.orEmpty()
                )
            }
        } catch (_: Throwable) {
        }
    }

    @JvmStatic
    fun handleChecklistBroadcastAsync(
        context: Context,
        intent: Intent,
        pendingResult: BroadcastReceiver.PendingResult?
    ) {
        val appCtx = context.applicationContext ?: context
        if (pendingResult == null) {
            broadcastExecutor.execute { handleChecklistBroadcast(appCtx, intent) }
            return
        }
        val finished = AtomicBoolean(false)
        val finishOnce = {
            if (finished.compareAndSet(false, true)) {
                try {
                    pendingResult.finish()
                } catch (_: Throwable) {
                }
            }
        }
        val timeoutRunnable = Runnable { finishOnce() }
        timeoutHandler.postDelayed(timeoutRunnable, BROADCAST_TIMEOUT_MS)
        broadcastExecutor.execute {
            try {
                handleChecklistBroadcast(appCtx, intent)
            } finally {
                timeoutHandler.removeCallbacks(timeoutRunnable)
                finishOnce()
            }
        }
    }

    @JvmStatic
    fun handleChecklistBroadcast(context: Context, intent: Intent) {
        try {
            val validated = ChecklistOutboxLogic.validateIntentExtras(
                notifId = intent.getIntExtra("notifId", 0),
                tag = intent.getStringExtra("tag"),
                action = intent.getStringExtra("checklistAction"),
                type = intent.getStringExtra("type"),
                itemId = intent.getStringExtra("itemId"),
                occurrenceDate = intent.getStringExtra("occurrenceDate"),
                rowId = intent.getStringExtra("rowId"),
                rowIndex = intent.getIntExtra("rowIndex", -1),
                snoozeMinutes = intent.getIntExtra("snoozeMinutes", ChecklistOutboxLogic.DEFAULT_SNOOZE_MINUTES),
                opId = intent.getStringExtra("opId")
            ) ?: return

            val state = ChecklistOutboxStore.getNotificationState(
                context,
                validated.type,
                validated.itemId,
                validated.occurrenceDate
            ) ?: return

            when (validated.action) {
                "toggle_row" -> {
                    val result = ChecklistOutboxLogic.applyRowTick(
                        state = state,
                        rowId = validated.rowId,
                        opId = UUID.randomUUID().toString(),
                        nowMs = System.currentTimeMillis()
                    )
                    val entry = result.outboxEntry ?: return
                    if (!result.accepted) return

                    ChecklistOutboxStore.enqueueAndUpdateState(
                        context = context,
                        entry = entry,
                        updatedState = result.updatedState,
                        removeState = result.shouldDismiss
                    )

                    if (result.shouldDismiss) {
                        dismissChecklistNotification(
                            context = context,
                            notifId = state.notifId,
                            tag = state.tag,
                            type = state.type,
                            itemId = state.itemId,
                            occurrenceDate = state.occurrenceDate
                        )
                    } else if (result.updatedState != null) {
                        showOrUpdateChecklistNotification(
                            context = context,
                            state = result.updatedState,
                            silentInPlaceUpdate = true
                        )
                    }

                    JivanSystemNotificationsPlugin.notifyLiveBridgeChecklistIfActive(
                        entry.id,
                        entry.action,
                        entry.type,
                        entry.itemId,
                        entry.occurrenceDate,
                        entry.rowId,
                        entry.targetChecked,
                        entry.snoozeMinutes
                    )
                }

                "done" -> {
                    val result = ChecklistOutboxLogic.applyDoneAction(
                        state = state,
                        opId = UUID.randomUUID().toString(),
                        nowMs = System.currentTimeMillis()
                    )
                    val entry = result.outboxEntry ?: return
                    ChecklistOutboxStore.enqueueAndUpdateState(
                        context = context,
                        entry = entry,
                        updatedState = null,
                        removeState = true
                    )
                    dismissChecklistNotification(
                        context = context,
                        notifId = state.notifId,
                        tag = state.tag,
                        type = state.type,
                        itemId = state.itemId,
                        occurrenceDate = state.occurrenceDate
                    )
                    JivanSystemNotificationsPlugin.notifyLiveBridgeChecklistIfActive(
                        entry.id,
                        entry.action,
                        entry.type,
                        entry.itemId,
                        entry.occurrenceDate,
                        "",
                        true,
                        entry.snoozeMinutes
                    )
                }

                "snooze" -> {
                    val result = ChecklistOutboxLogic.applySnoozeAction(
                        state = state,
                        snoozeMinutes = validated.snoozeMinutes,
                        opId = UUID.randomUUID().toString(),
                        nowMs = System.currentTimeMillis()
                    )
                    val entry = result.outboxEntry ?: return
                    ChecklistOutboxStore.enqueueAndUpdateState(
                        context = context,
                        entry = entry,
                        updatedState = state,
                        removeState = false
                    )
                    val triggerAtMs = System.currentTimeMillis() + (entry.snoozeMinutes * 60L * 1000L)
                    JivanNotificationReceiver.scheduleExactNativeReminder(
                        context,
                        state.notifId + 1000,
                        state.title,
                        state.body,
                        state.type,
                        state.itemId,
                        state.scheduledTime,
                        state.style,
                        false,
                        triggerAtMs
                    )
                    dismissChecklistNotification(
                        context = context,
                        notifId = state.notifId,
                        tag = state.tag,
                        type = state.type,
                        itemId = state.itemId,
                        occurrenceDate = state.occurrenceDate
                    )
                    JivanSystemNotificationsPlugin.notifyLiveBridgeChecklistIfActive(
                        entry.id,
                        entry.action,
                        entry.type,
                        entry.itemId,
                        entry.occurrenceDate,
                        "",
                        null,
                        entry.snoozeMinutes
                    )
                }
            }
        } catch (_: Throwable) {
        }
    }

    private fun buildBroadcastPendingIntent(
        context: Context,
        state: ChecklistOutboxLogic.ChecklistNotificationState,
        action: String,
        rowId: String,
        rowIndex: Int
    ): PendingIntent {
        val intent = Intent(context, JivanNotificationReceiver::class.java).apply {
            this.action = ChecklistOutboxLogic.ACTION_CHECKLIST_ACTION
            putExtra("notifId", state.notifId)
            putExtra("tag", state.tag)
            putExtra("checklistAction", action)
            putExtra("type", state.type)
            putExtra("itemId", state.itemId)
            putExtra("occurrenceDate", state.occurrenceDate)
            putExtra("rowId", rowId)
            putExtra("rowIndex", rowIndex)
            putExtra("snoozeMinutes", state.snoozeMinutes)
        }
        val reqCode = ChecklistOutboxLogic.buildUniqueRequestCode(state.notifId, action, rowIndex)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getBroadcast(context, reqCode, intent, flags)
    }

    private fun buildOpenActivityPendingIntent(
        context: Context,
        state: ChecklistOutboxLogic.ChecklistNotificationState,
        action: String
    ): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("v", 1)
            putExtra("notifAction", action)
            putExtra("type", state.type)
            putExtra("category", state.type)
            putExtra("entityId", state.itemId)
            putExtra("occurrenceDate", state.occurrenceDate)
            putExtra("scheduledTime", state.scheduledTime)
            putExtra("notificationStyle", state.style)
        }
        val slot = when (action) {
            "open_more" -> 101
            "add_amount" -> 102
            else -> 100
        }
        val reqCode = ChecklistOutboxLogic.buildUniqueRequestCode(state.notifId, action, slot)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getActivity(context, reqCode, intent, flags)
    }
}
