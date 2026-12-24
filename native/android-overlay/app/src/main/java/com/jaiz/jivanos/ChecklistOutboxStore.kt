package com.jaiz.jivanos

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * Durable native SharedPreferences store for checklist notification states and
 * pending outbox actions generated while the WebView is closed or killed.
 *
 * Security & privacy: MODE_PRIVATE only; zero personal data is ever logged.
 */
object ChecklistOutboxStore {

    private const val PREFS_NAME = "jivanos_checklist_outbox_prefs"
    private const val KEY_OUTBOX_ENTRIES = "outbox_entries_json"
    private const val KEY_NOTIF_STATES = "notif_states_json"
    private const val KEY_APPLIED_OP_IDS = "applied_op_ids_json"

    private val STORE_LOCK = Any()

    private fun prefs(context: Context): SharedPreferences {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }

    @JvmStatic
    fun enqueueAndUpdateState(
        context: Context,
        entry: ChecklistOutboxLogic.ChecklistOutboxEntry,
        updatedState: ChecklistOutboxLogic.ChecklistNotificationState?,
        removeState: Boolean
    ): Boolean {
        synchronized(STORE_LOCK) {
            return try {
                val p = prefs(context)
                val applied = readAppliedIds(p)
                if (applied.contains(entry.id)) {
                    return false
                }

                val outboxArr = readJsonArray(p.getString(KEY_OUTBOX_ENTRIES, "[]"))
                var duplicate = false
                for (i in 0 until outboxArr.length()) {
                    val obj = outboxArr.optJSONObject(i) ?: continue
                    if (obj.optString("id", "") == entry.id) {
                        duplicate = true
                        break
                    }
                }
                if (!duplicate) {
                    outboxArr.put(entryToJson(entry))
                }

                val statesObj = readJsonObject(p.getString(KEY_NOTIF_STATES, "{}"))
                val key = ChecklistOutboxLogic.stateKey(entry.type, entry.itemId, entry.occurrenceDate)
                if (removeState) {
                    statesObj.remove(key)
                } else if (updatedState != null) {
                    statesObj.put(key, stateToJson(updatedState))
                }

                p.edit()
                    .putString(KEY_OUTBOX_ENTRIES, outboxArr.toString())
                    .putString(KEY_NOTIF_STATES, statesObj.toString())
                    .commit()
                !duplicate
            } catch (_: Throwable) {
                false
            }
        }
    }

    @JvmStatic
    fun peekOutbox(context: Context): JSONArray {
        synchronized(STORE_LOCK) {
            return try {
                val p = prefs(context)
                val raw = readJsonArray(p.getString(KEY_OUTBOX_ENTRIES, "[]"))
                val applied = readAppliedIds(p)
                val items = mutableListOf<JSONObject>()
                for (i in 0 until raw.length()) {
                    val obj = raw.optJSONObject(i) ?: continue
                    val id = obj.optString("id", "")
                    if (id.isNotEmpty() && !applied.contains(id)) {
                        items.add(obj)
                    }
                }
                items.sortWith(compareBy<JSONObject>({ it.optLong("createdAt", 0L) }, { it.optString("id", "") }))
                val sorted = JSONArray()
                for (item in items) {
                    sorted.put(item)
                }
                sorted
            } catch (_: Throwable) {
                JSONArray()
            }
        }
    }

    @JvmStatic
    fun drainOutbox(context: Context): JSONArray {
        synchronized(STORE_LOCK) {
            return try {
                val p = prefs(context)
                val sorted = peekOutbox(context)
                p.edit().putString(KEY_OUTBOX_ENTRIES, "[]").commit()
                sorted
            } catch (_: Throwable) {
                JSONArray()
            }
        }
    }

    @JvmStatic
    fun markApplied(context: Context, opIds: List<String>) {
        if (opIds.isEmpty()) return
        synchronized(STORE_LOCK) {
            try {
                val p = prefs(context)
                val applied = readAppliedIds(p)
                val removeSet = mutableSetOf<String>()
                for (rawId in opIds) {
                    val id = rawId.trim()
                    if (id.isEmpty()) continue
                    applied.remove(id)
                    applied.add(id)
                    removeSet.add(id)
                }
                while (applied.size > ChecklistOutboxLogic.MAX_APPLIED_IDS) {
                    val it = applied.iterator()
                    if (it.hasNext()) {
                        it.next()
                        it.remove()
                    }
                }

                val existingOutbox = readJsonArray(p.getString(KEY_OUTBOX_ENTRIES, "[]"))
                val remainingOutbox = JSONArray()
                for (i in 0 until existingOutbox.length()) {
                    val obj = existingOutbox.optJSONObject(i) ?: continue
                    val id = obj.optString("id", "")
                    if (id.isNotEmpty() && !removeSet.contains(id)) {
                        remainingOutbox.put(obj)
                    }
                }

                val appliedArr = JSONArray()
                for (id in applied) {
                    appliedArr.put(id)
                }

                p.edit()
                    .putString(KEY_APPLIED_OP_IDS, appliedArr.toString())
                    .putString(KEY_OUTBOX_ENTRIES, remainingOutbox.toString())
                    .apply()
            } catch (_: Throwable) {
            }
        }
    }

    @JvmStatic
    fun saveNotificationState(
        context: Context,
        state: ChecklistOutboxLogic.ChecklistNotificationState
    ) {
        synchronized(STORE_LOCK) {
            try {
                val p = prefs(context)
                val statesObj = readJsonObject(p.getString(KEY_NOTIF_STATES, "{}"))
                val key = ChecklistOutboxLogic.stateKey(state.type, state.itemId, state.occurrenceDate)
                statesObj.put(key, stateToJson(state))
                p.edit().putString(KEY_NOTIF_STATES, statesObj.toString()).apply()
            } catch (_: Throwable) {
            }
        }
    }

    @JvmStatic
    fun getNotificationState(
        context: Context,
        type: String,
        itemId: String,
        occurrenceDate: String
    ): ChecklistOutboxLogic.ChecklistNotificationState? {
        synchronized(STORE_LOCK) {
            return try {
                val p = prefs(context)
                val statesObj = readJsonObject(p.getString(KEY_NOTIF_STATES, "{}"))
                val key = ChecklistOutboxLogic.stateKey(type, itemId, occurrenceDate)
                val obj = statesObj.optJSONObject(key) ?: return null
                jsonToState(obj)
            } catch (_: Throwable) {
                null
            }
        }
    }

    @JvmStatic
    fun deleteNotificationState(
        context: Context,
        type: String,
        itemId: String,
        occurrenceDate: String
    ) {
        synchronized(STORE_LOCK) {
            try {
                val p = prefs(context)
                val statesObj = readJsonObject(p.getString(KEY_NOTIF_STATES, "{}"))
                val key = ChecklistOutboxLogic.stateKey(type, itemId, occurrenceDate)
                statesObj.remove(key)
                p.edit().putString(KEY_NOTIF_STATES, statesObj.toString()).apply()
            } catch (_: Throwable) {
            }
        }
    }

    @JvmStatic
    fun jsonToState(obj: JSONObject): ChecklistOutboxLogic.ChecklistNotificationState? {
        val itemId = obj.optString("itemId", obj.optString("entityId", "")).trim()
        val type = ChecklistOutboxLogic.normalizeType(
            obj.optString("type", obj.optString("category", "task"))
        )
        if (itemId.isEmpty() || !ChecklistOutboxLogic.VALID_TYPES.contains(type)) {
            return null
        }

        val rowsArr = obj.optJSONArray("rows") ?: obj.optJSONArray("checklistRows") ?: JSONArray()
        val rows = mutableListOf<ChecklistOutboxLogic.ChecklistRowState>()
        for (i in 0 until rowsArr.length()) {
            val rowObj = rowsArr.optJSONObject(i) ?: continue
            val rowId = rowObj.optString("id", "").trim()
            val label = rowObj.optString("label", rowObj.optString("text", "")).trim()
            if (rowId.isEmpty() || label.isEmpty()) continue
            val checked = rowObj.optBoolean("checked", rowObj.optBoolean("done", false))
            rows.add(ChecklistOutboxLogic.ChecklistRowState(id = rowId, label = label, checked = checked))
        }

        val notifId = obj.optInt("notifId", obj.optInt("id", 0))
        if (notifId == 0) return null

        val tag = obj.optString("tag", "jivanos_checklist_$notifId").ifBlank { "jivanos_checklist_$notifId" }
        val occDate = obj.optString("occurrenceDate", "").trim()
        val title = obj.optString("title", "JivanOS Reminder")
        val body = obj.optString("body", "")
        val channelId = obj.optString("channelId", JivanNotificationReceiver.CHANNEL_NORMAL_PANEL)
        val style = obj.optString("style", obj.optString("notificationStyle", "normal_panel"))
        val isAlarm = obj.optBoolean("isAlarm", false)
        val scheduledTime = obj.optString("scheduledTime", "")
        val rule = ChecklistOutboxLogic.normalizeAutoCompleteRule(obj.optString("autoCompleteRule", "none"))
        val parentUpdatedAt = obj.optLong("parentUpdatedAt", 0L)
        val hasAddAmount = obj.optBoolean("hasAddAmount", false)
        val snoozeMinutes = obj.optInt("snoozeMinutes", ChecklistOutboxLogic.DEFAULT_SNOOZE_MINUTES)
            .coerceIn(ChecklistOutboxLogic.MIN_SNOOZE_MINUTES, ChecklistOutboxLogic.MAX_SNOOZE_MINUTES)

        return ChecklistOutboxLogic.ChecklistNotificationState(
            notifId = notifId,
            tag = tag,
            type = type,
            itemId = itemId,
            occurrenceDate = occDate,
            title = title,
            body = body,
            channelId = channelId,
            style = style,
            isAlarm = isAlarm,
            scheduledTime = scheduledTime,
            autoCompleteRule = rule,
            parentUpdatedAt = parentUpdatedAt,
            hasAddAmount = hasAddAmount,
            snoozeMinutes = snoozeMinutes,
            rows = rows
        )
    }

    @JvmStatic
    fun stateToJson(state: ChecklistOutboxLogic.ChecklistNotificationState): JSONObject {
        val obj = JSONObject()
        obj.put("notifId", state.notifId)
        obj.put("tag", state.tag)
        obj.put("type", state.type)
        obj.put("itemId", state.itemId)
        obj.put("occurrenceDate", state.occurrenceDate)
        obj.put("title", state.title)
        obj.put("body", state.body)
        obj.put("channelId", state.channelId)
        obj.put("style", state.style)
        obj.put("isAlarm", state.isAlarm)
        obj.put("scheduledTime", state.scheduledTime)
        obj.put("autoCompleteRule", state.autoCompleteRule)
        obj.put("parentUpdatedAt", state.parentUpdatedAt)
        obj.put("hasAddAmount", state.hasAddAmount)
        obj.put("snoozeMinutes", state.snoozeMinutes)

        val rowsArr = JSONArray()
        for (row in state.rows) {
            val rowObj = JSONObject()
            rowObj.put("id", row.id)
            rowObj.put("label", row.label)
            rowObj.put("checked", row.checked)
            rowsArr.put(rowObj)
        }
        obj.put("rows", rowsArr)
        return obj
    }

    private fun entryToJson(entry: ChecklistOutboxLogic.ChecklistOutboxEntry): JSONObject {
        val obj = JSONObject()
        obj.put("id", entry.id)
        obj.put("createdAt", entry.createdAt)
        obj.put("action", entry.action)
        obj.put("type", entry.type)
        obj.put("itemId", entry.itemId)
        obj.put("occurrenceDate", entry.occurrenceDate)
        obj.put("rowId", entry.rowId)
        if (entry.targetChecked != null) {
            obj.put("targetChecked", entry.targetChecked)
        } else {
            obj.put("targetChecked", JSONObject.NULL)
        }
        obj.put("parentUpdatedAt", entry.parentUpdatedAt)
        obj.put("snoozeMinutes", entry.snoozeMinutes)
        return obj
    }

    private fun readAppliedIds(prefs: SharedPreferences): LinkedHashSet<String> {
        val result = LinkedHashSet<String>()
        val arr = readJsonArray(prefs.getString(KEY_APPLIED_OP_IDS, "[]"))
        for (i in 0 until arr.length()) {
            val id = arr.optString(i, "").trim()
            if (id.isNotEmpty()) {
                result.add(id)
            }
        }
        return result
    }

    private fun readJsonArray(raw: String?): JSONArray {
        return try {
            JSONArray(raw ?: "[]")
        } catch (_: Throwable) {
            JSONArray()
        }
    }

    private fun readJsonObject(raw: String?): JSONObject {
        return try {
            JSONObject(raw ?: "{}")
        } catch (_: Throwable) {
            JSONObject()
        }
    }
}
