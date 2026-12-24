package com.jaiz.jivanos

import java.util.UUID

/**
 * Pure Kotlin logic for Android checklist notifications and durable outbox state.
 * Contains ZERO android.* imports so all core invariants are testable with plain JUnit 4.
 */
object ChecklistOutboxLogic {

    const val ACTION_CHECKLIST_ACTION = "com.jaiz.jivanos.ACTION_CHECKLIST_ACTION"
    const val MAX_CHECKLIST_ROWS = 5
    const val MAX_TITLE_CODE_POINTS = 60
    const val MAX_BODY_CODE_POINTS = 90
    const val MAX_ROW_LABEL_CODE_POINTS = 48
    const val MAX_APPLIED_IDS = 500
    const val DEFAULT_SNOOZE_MINUTES = 10
    const val MIN_SNOOZE_MINUTES = 1
    const val MAX_SNOOZE_MINUTES = 1440

    val VALID_TYPES: Set<String> = setOf("task", "habit", "medication", "goal")
    val VALID_ACTIONS: Set<String> = setOf("toggle_row", "done", "snooze", "add_amount", "open_more")
    val VALID_AUTO_COMPLETE_RULES: Set<String> = setOf("none", "any", "all")

    private val DATE_REGEX = Regex("^\\d{4}-\\d{2}-\\d{2}$")
    private val SAFE_ID_REGEX = Regex("^[a-zA-Z0-9_.:@-]{1,128}$")

    data class ChecklistRowState(
        val id: String,
        val label: String,
        val checked: Boolean
    )

    data class ChecklistNotificationState(
        val notifId: Int,
        val tag: String,
        val type: String,
        val itemId: String,
        val occurrenceDate: String,
        val title: String,
        val body: String,
        val channelId: String,
        val style: String,
        val isAlarm: Boolean,
        val scheduledTime: String,
        val autoCompleteRule: String,
        val parentUpdatedAt: Long,
        val hasAddAmount: Boolean,
        val snoozeMinutes: Int,
        val rows: List<ChecklistRowState>
    )

    data class ChecklistOutboxEntry(
        val id: String,
        val createdAt: Long,
        val action: String,
        val type: String,
        val itemId: String,
        val occurrenceDate: String,
        val rowId: String,
        val targetChecked: Boolean?,
        val parentUpdatedAt: Long,
        val snoozeMinutes: Int
    )

    data class ChecklistDisplayRow(
        val index: Int,
        val rowId: String,
        val label: String,
        val checked: Boolean,
        val contentDescription: String
    )

    data class ChecklistDisplayModel(
        val title: String,
        val collapsedSummary: String,
        val progressText: String,
        val visibleRows: List<ChecklistDisplayRow>,
        val overflowCount: Int,
        val moreLabel: String,
        val hasAddAmount: Boolean,
        val doneLabel: String,
        val snoozeLabel: String
    )

    data class OutboxTickResult(
        val accepted: Boolean,
        val outboxEntry: ChecklistOutboxEntry?,
        val updatedState: ChecklistNotificationState?,
        val shouldDismiss: Boolean,
        val allChecked: Boolean,
        val checkedCount: Int,
        val totalCount: Int
    )

    data class ValidatedIntentExtras(
        val notifId: Int,
        val tag: String,
        val action: String,
        val type: String,
        val itemId: String,
        val occurrenceDate: String,
        val rowId: String,
        val rowIndex: Int,
        val snoozeMinutes: Int,
        val opId: String
    )

    data class RowActionMapping(
        val slotIndex: Int,
        val rowId: String,
        val action: String,
        val requestCode: Int
    )

    interface ChecklistOutboxStorage {
        fun saveState(state: ChecklistNotificationState)
        fun getState(type: String, itemId: String, occurrenceDate: String): ChecklistNotificationState?
        fun deleteState(type: String, itemId: String, occurrenceDate: String)
        fun enqueue(entry: ChecklistOutboxEntry): Boolean
        fun peekSorted(): List<ChecklistOutboxEntry>
        fun drainSorted(): List<ChecklistOutboxEntry>
        fun markApplied(opIds: Collection<String>)
        fun isApplied(opId: String): Boolean
        fun appliedCount(): Int
    }

    @JvmStatic
    fun stateKey(type: String, itemId: String, occurrenceDate: String): String {
        val normType = normalizeType(type)
        val normDate = occurrenceDate.trim()
        return "$normType:${itemId.trim()}:$normDate"
    }

    @JvmStatic
    fun normalizeType(rawType: String?): String {
        val lowered = (rawType ?: "").trim().lowercase()
        return when (lowered) {
            "med", "meds", "medication" -> "medication"
            "routine", "habit" -> "habit"
            "goal" -> "goal"
            "task" -> "task"
            else -> lowered
        }
    }

    @JvmStatic
    fun normalizeAutoCompleteRule(rawRule: String?): String {
        val lowered = (rawRule ?: "").trim().lowercase()
        return if (VALID_AUTO_COMPLETE_RULES.contains(lowered)) lowered else "none"
    }

    @JvmStatic
    fun truncateText(input: String, maxCodePoints: Int): String {
        val cleaned = input.replace(Regex("\\s+"), " ").trim()
        if (maxCodePoints <= 0) return ""
        val count = cleaned.codePointCount(0, cleaned.length)
        if (count <= maxCodePoints) return cleaned
        val cutLimit = (maxCodePoints - 1).coerceAtLeast(1)
        val endIndex = cleaned.offsetByCodePoints(0, cutLimit)
        return cleaned.substring(0, endIndex).trimEnd() + "…"
    }

    @JvmStatic
    fun isRtlText(input: String): Boolean {
        var i = 0
        while (i < input.length) {
            val cp = input.codePointAt(i)
            val isRtlBlock =
                cp in 0x0590..0x08FF ||
                    cp in 0xFB1D..0xFDFF ||
                    cp in 0xFE70..0xFEFF ||
                    cp in 0x10800..0x10FFF
            if (isRtlBlock) return true
            i += Character.charCount(cp)
        }
        return false
    }

    @JvmStatic
    fun formatRowLabel(rawLabel: String, maxCodePoints: Int = MAX_ROW_LABEL_CODE_POINTS): String {
        val truncated = truncateText(rawLabel, maxCodePoints)
        return if (isRtlText(truncated)) {
            "\u2068$truncated\u2069"
        } else {
            truncated
        }
    }

    @JvmStatic
    fun buildDisplayModel(state: ChecklistNotificationState): ChecklistDisplayModel {
        val total = state.rows.size
        val checkedCount = state.rows.count { it.checked }
        val progressText = "$checkedCount/$total"
        val safeTitle = truncateText(
            state.title.ifBlank { "JivanOS Reminder" },
            MAX_TITLE_CODE_POINTS
        )
        val rawBody = state.body.trim()
        val collapsedSummary = if (rawBody.isNotEmpty()) {
            val bodyPart = truncateText(rawBody, MAX_BODY_CODE_POINTS)
            "$bodyPart • $progressText"
        } else {
            "$checkedCount of $total done"
        }

        val cappedRows = state.rows.take(MAX_CHECKLIST_ROWS)
        val visibleRows = cappedRows.mapIndexed { idx, row ->
            val displayLabel = formatRowLabel(row.label, MAX_ROW_LABEL_CODE_POINTS)
            val statusWord = if (row.checked) "Checked" else "Unchecked"
            val plainLabel = truncateText(row.label, MAX_ROW_LABEL_CODE_POINTS)
            ChecklistDisplayRow(
                index = idx,
                rowId = row.id,
                label = displayLabel,
                checked = row.checked,
                contentDescription = "$statusWord: $plainLabel"
            )
        }

        val overflowCount = (total - MAX_CHECKLIST_ROWS).coerceAtLeast(0)
        val moreLabel = if (overflowCount > 0) "+$overflowCount more" else ""
        val snoozeMins = state.snoozeMinutes.coerceIn(MIN_SNOOZE_MINUTES, MAX_SNOOZE_MINUTES)
        val doneLabel = if (state.type == "medication") "Taken" else "Done"

        return ChecklistDisplayModel(
            title = safeTitle,
            collapsedSummary = collapsedSummary,
            progressText = progressText,
            visibleRows = visibleRows,
            overflowCount = overflowCount,
            moreLabel = moreLabel,
            hasAddAmount = state.hasAddAmount,
            doneLabel = doneLabel,
            snoozeLabel = "Snooze ${snoozeMins}m"
        )
    }

    @JvmStatic
    fun applyRowTick(
        state: ChecklistNotificationState,
        rowId: String,
        opId: String = UUID.randomUUID().toString(),
        nowMs: Long = System.currentTimeMillis()
    ): OutboxTickResult {
        val targetIndex = state.rows.indexOfFirst { it.id == rowId }
        if (targetIndex < 0) {
            return OutboxTickResult(
                accepted = false,
                outboxEntry = null,
                updatedState = state,
                shouldDismiss = false,
                allChecked = state.rows.isNotEmpty() && state.rows.all { it.checked },
                checkedCount = state.rows.count { it.checked },
                totalCount = state.rows.size
            )
        }

        val targetRow = state.rows[targetIndex]
        val nextChecked = !targetRow.checked
        val nextRows = state.rows.mapIndexed { idx, row ->
            if (idx == targetIndex) row.copy(checked = nextChecked) else row
        }
        val checkedCount = nextRows.count { it.checked }
        val totalCount = nextRows.size
        val allChecked = totalCount > 0 && checkedCount == totalCount

        val rule = normalizeAutoCompleteRule(state.autoCompleteRule)
        val shouldDismiss = when (rule) {
            "all" -> allChecked
            "any" -> checkedCount > 0
            else -> false
        }

        val updatedState = state.copy(rows = nextRows)
        val entry = ChecklistOutboxEntry(
            id = opId.ifBlank { UUID.randomUUID().toString() },
            createdAt = nowMs,
            action = "toggle_row",
            type = normalizeType(state.type),
            itemId = state.itemId,
            occurrenceDate = state.occurrenceDate,
            rowId = targetRow.id,
            targetChecked = nextChecked,
            parentUpdatedAt = state.parentUpdatedAt,
            snoozeMinutes = state.snoozeMinutes
        )

        return OutboxTickResult(
            accepted = true,
            outboxEntry = entry,
            updatedState = updatedState,
            shouldDismiss = shouldDismiss,
            allChecked = allChecked,
            checkedCount = checkedCount,
            totalCount = totalCount
        )
    }

    @JvmStatic
    fun applyDoneAction(
        state: ChecklistNotificationState,
        opId: String = UUID.randomUUID().toString(),
        nowMs: Long = System.currentTimeMillis()
    ): OutboxTickResult {
        val nextRows = state.rows.map { it.copy(checked = true) }
        val entry = ChecklistOutboxEntry(
            id = opId.ifBlank { UUID.randomUUID().toString() },
            createdAt = nowMs,
            action = "done",
            type = normalizeType(state.type),
            itemId = state.itemId,
            occurrenceDate = state.occurrenceDate,
            rowId = "",
            targetChecked = true,
            parentUpdatedAt = state.parentUpdatedAt,
            snoozeMinutes = state.snoozeMinutes
        )
        return OutboxTickResult(
            accepted = true,
            outboxEntry = entry,
            updatedState = state.copy(rows = nextRows),
            shouldDismiss = true,
            allChecked = nextRows.isNotEmpty(),
            checkedCount = nextRows.size,
            totalCount = nextRows.size
        )
    }

    @JvmStatic
    fun applySnoozeAction(
        state: ChecklistNotificationState,
        snoozeMinutes: Int,
        opId: String = UUID.randomUUID().toString(),
        nowMs: Long = System.currentTimeMillis()
    ): OutboxTickResult {
        val clamped = snoozeMinutes.coerceIn(MIN_SNOOZE_MINUTES, MAX_SNOOZE_MINUTES)
        val entry = ChecklistOutboxEntry(
            id = opId.ifBlank { UUID.randomUUID().toString() },
            createdAt = nowMs,
            action = "snooze",
            type = normalizeType(state.type),
            itemId = state.itemId,
            occurrenceDate = state.occurrenceDate,
            rowId = "",
            targetChecked = null,
            parentUpdatedAt = state.parentUpdatedAt,
            snoozeMinutes = clamped
        )
        return OutboxTickResult(
            accepted = true,
            outboxEntry = entry,
            updatedState = state,
            shouldDismiss = true,
            allChecked = state.rows.isNotEmpty() && state.rows.all { it.checked },
            checkedCount = state.rows.count { it.checked },
            totalCount = state.rows.size
        )
    }

    @JvmStatic
    fun validateIntentExtras(
        notifId: Int,
        tag: String?,
        action: String?,
        type: String?,
        itemId: String?,
        occurrenceDate: String?,
        rowId: String?,
        rowIndex: Int,
        snoozeMinutes: Int,
        opId: String?
    ): ValidatedIntentExtras? {
        if (notifId == 0) return null
        val normAction = (action ?: "").trim().lowercase()
        if (!VALID_ACTIONS.contains(normAction)) return null

        val normType = normalizeType(type)
        if (!VALID_TYPES.contains(normType)) return null

        val safeItemId = (itemId ?: "").trim()
        if (!SAFE_ID_REGEX.matches(safeItemId)) return null

        val safeDate = (occurrenceDate ?: "").trim()
        if (safeDate.isNotEmpty() && !DATE_REGEX.matches(safeDate)) return null

        val safeRowId = (rowId ?: "").trim()
        if (normAction == "toggle_row") {
            if (safeRowId.isEmpty() || !SAFE_ID_REGEX.matches(safeRowId)) return null
            if (rowIndex < 0 || rowIndex >= MAX_CHECKLIST_ROWS) return null
        }

        val safeTag = (tag ?: "").trim().ifEmpty { "jivanos_checklist_$notifId" }
        val safeSnooze = if (snoozeMinutes <= 0) {
            DEFAULT_SNOOZE_MINUTES
        } else {
            snoozeMinutes.coerceIn(MIN_SNOOZE_MINUTES, MAX_SNOOZE_MINUTES)
        }
        val safeOpId = (opId ?: "").trim().ifEmpty { UUID.randomUUID().toString() }

        return ValidatedIntentExtras(
            notifId = notifId,
            tag = safeTag,
            action = normAction,
            type = normType,
            itemId = safeItemId,
            occurrenceDate = safeDate,
            rowId = safeRowId,
            rowIndex = rowIndex,
            snoozeMinutes = safeSnooze,
            opId = safeOpId
        )
    }

    @JvmStatic
    fun buildUniqueRequestCode(notifId: Int, action: String, slotIndex: Int): Int {
        val raw = "$notifId|$action|$slotIndex"
        var hash = 17
        for (ch in raw) {
            hash = hash * 31 + ch.code
        }
        val positive = hash and 0x7fffffff
        return if (positive == 0) 1 else positive
    }

    @JvmStatic
    fun resolveRowActionMapping(
        slotIndex: Int,
        state: ChecklistNotificationState
    ): RowActionMapping? {
        if (slotIndex < 0 || slotIndex >= MAX_CHECKLIST_ROWS) return null
        val row = state.rows.getOrNull(slotIndex) ?: return null
        val reqCode = buildUniqueRequestCode(state.notifId, "toggle_row", slotIndex)
        return RowActionMapping(
            slotIndex = slotIndex,
            rowId = row.id,
            action = "toggle_row",
            requestCode = reqCode
        )
    }

    /**
     * In-memory outbox store enforcing ordering by createdAt, UUID idempotency,
     * and bounded appliedIds history. Implements ChecklistOutboxStorage for pure JVM tests.
     */
    class ChecklistOutboxMemoryStore(
        private val maxAppliedIds: Int = MAX_APPLIED_IDS
    ) : ChecklistOutboxStorage {
        private val entries = mutableListOf<ChecklistOutboxEntry>()
        private val appliedIds = LinkedHashSet<String>()
        private val states = LinkedHashMap<String, ChecklistNotificationState>()

        override fun saveState(state: ChecklistNotificationState) {
            states[stateKey(state.type, state.itemId, state.occurrenceDate)] = state
        }

        override fun getState(type: String, itemId: String, occurrenceDate: String): ChecklistNotificationState? {
            return states[stateKey(type, itemId, occurrenceDate)]
        }

        override fun deleteState(type: String, itemId: String, occurrenceDate: String) {
            states.remove(stateKey(type, itemId, occurrenceDate))
        }

        override fun enqueue(entry: ChecklistOutboxEntry): Boolean {
            if (appliedIds.contains(entry.id)) return false
            if (entries.any { it.id == entry.id }) return false
            entries.add(entry)
            return true
        }

        override fun peekSorted(): List<ChecklistOutboxEntry> {
            return entries.sortedWith(compareBy<ChecklistOutboxEntry>({ it.createdAt }, { it.id }))
        }

        override fun drainSorted(): List<ChecklistOutboxEntry> {
            val snapshot = peekSorted()
            entries.clear()
            return snapshot
        }

        override fun markApplied(opIds: Collection<String>) {
            for (id in opIds) {
                val trimmed = id.trim()
                if (trimmed.isEmpty()) continue
                appliedIds.remove(trimmed)
                appliedIds.add(trimmed)
                entries.removeAll { it.id == trimmed }
            }
            while (appliedIds.size > maxAppliedIds) {
                val it = appliedIds.iterator()
                if (it.hasNext()) {
                    it.next()
                    it.remove()
                }
            }
        }

        override fun isApplied(opId: String): Boolean = appliedIds.contains(opId)

        override fun appliedCount(): Int = appliedIds.size
    }
}
