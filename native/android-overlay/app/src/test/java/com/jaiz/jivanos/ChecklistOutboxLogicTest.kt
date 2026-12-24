package com.jaiz.jivanos

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Pure JVM unit tests for ChecklistOutboxLogic (no Robolectric or Android SDK needed).
 */
class ChecklistOutboxLogicTest {

    private fun sampleState(
        rowCount: Int = 3,
        checkedIndices: Set<Int> = emptySet(),
        autoCompleteRule: String = "none",
        type: String = "task",
        hasAddAmount: Boolean = false,
        title: String = "Morning routine",
        body: String = "Take your drops"
    ): ChecklistOutboxLogic.ChecklistNotificationState {
        val rows = (0 until rowCount).map { idx ->
            ChecklistOutboxLogic.ChecklistRowState(
                id = "r$idx",
                label = "Step ${idx + 1}",
                checked = checkedIndices.contains(idx)
            )
        }
        return ChecklistOutboxLogic.ChecklistNotificationState(
            notifId = 4242,
            tag = "jivanos_checklist_4242",
            type = type,
            itemId = "item-1",
            occurrenceDate = "2026-12-23",
            title = title,
            body = body,
            channelId = "jivanos_channel_normal_panel",
            style = "normal_panel",
            isAlarm = false,
            scheduledTime = "09:00",
            autoCompleteRule = autoCompleteRule,
            parentUpdatedAt = 1000L,
            hasAddAmount = hasAddAmount,
            snoozeMinutes = 10,
            rows = rows
        )
    }

    @Test
    fun buildDisplayModel_handlesRowCountsAndOverflow() {
        val zero = ChecklistOutboxLogic.buildDisplayModel(sampleState(rowCount = 0))
        assertEquals(0, zero.visibleRows.size)
        assertEquals(0, zero.overflowCount)
        assertEquals("", zero.moreLabel)

        val one = ChecklistOutboxLogic.buildDisplayModel(sampleState(rowCount = 1))
        assertEquals(1, one.visibleRows.size)
        assertEquals(0, one.overflowCount)
        assertEquals("0/1", one.progressText)

        val three = ChecklistOutboxLogic.buildDisplayModel(
            sampleState(rowCount = 3, checkedIndices = setOf(0))
        )
        assertEquals(3, three.visibleRows.size)
        assertEquals(0, three.overflowCount)
        assertEquals("1/3", three.progressText)
        assertEquals("Take your drops • 1/3", three.collapsedSummary)

        val five = ChecklistOutboxLogic.buildDisplayModel(sampleState(rowCount = 5))
        assertEquals(5, five.visibleRows.size)
        assertEquals(0, five.overflowCount)
        assertEquals("", five.moreLabel)

        val eight = ChecklistOutboxLogic.buildDisplayModel(sampleState(rowCount = 8))
        assertEquals(5, eight.visibleRows.size)
        assertEquals(3, eight.overflowCount)
        assertEquals("+3 more", eight.moreLabel)
    }

    @Test
    fun buildDisplayModel_usesMedicationLabelsAndAddAmountFlag() {
        val med = ChecklistOutboxLogic.buildDisplayModel(
            sampleState(rowCount = 2, type = "medication", hasAddAmount = true)
        )
        assertEquals("Taken", med.doneLabel)
        assertTrue(med.hasAddAmount)
        assertEquals("Snooze 10m", med.snoozeLabel)
    }

    @Test
    fun truncateText_preservesSurrogatePairEmojis() {
        val text = "💧💧💧💧💧💧💧"
        val truncated = ChecklistOutboxLogic.truncateText(text, 4)
        assertEquals(4, truncated.codePointCount(0, truncated.length))
        assertTrue(truncated.endsWith("…"))
        assertFalse(truncated.any { it.isHighSurrogate() && truncated.indexOf(it) == truncated.length - 1 })
    }

    @Test
    fun formatRowLabel_wrapsRtlTextInUnicodeIsolate() {
        val rtl = ChecklistOutboxLogic.formatRowLabel("قطرة للعين")
        assertTrue(rtl.startsWith("\u2068"))
        assertTrue(rtl.endsWith("\u2069"))

        val ltr = ChecklistOutboxLogic.formatRowLabel("15 drops for vertigo")
        assertFalse(ltr.startsWith("\u2068"))
    }

    @Test
    fun applyRowTick_honorsAutoCompleteRulesStrictly() {
        val noneState = sampleState(rowCount = 2, checkedIndices = setOf(0), autoCompleteRule = "none")
        val noneResult = ChecklistOutboxLogic.applyRowTick(noneState, "r1", opId = "op-1", nowMs = 2000L)
        assertTrue(noneResult.accepted)
        assertTrue(noneResult.allChecked)
        assertFalse(noneResult.shouldDismiss)
        assertEquals(2, noneResult.checkedCount)

        val anyState = sampleState(rowCount = 2, autoCompleteRule = "any")
        val anyResult = ChecklistOutboxLogic.applyRowTick(anyState, "r0", opId = "op-2", nowMs = 2000L)
        assertTrue(anyResult.accepted)
        assertTrue(anyResult.shouldDismiss)
        assertEquals(1, anyResult.checkedCount)

        val allState1 = sampleState(rowCount = 2, autoCompleteRule = "all")
        val allFirst = ChecklistOutboxLogic.applyRowTick(allState1, "r0", opId = "op-3", nowMs = 2000L)
        assertTrue(allFirst.accepted)
        assertFalse(allFirst.shouldDismiss)
        assertEquals(1, allFirst.checkedCount)

        val allSecond = ChecklistOutboxLogic.applyRowTick(allFirst.updatedState!!, "r1", opId = "op-4", nowMs = 3000L)
        assertTrue(allSecond.accepted)
        assertTrue(allSecond.allChecked)
        assertTrue(allSecond.shouldDismiss)
    }

    @Test
    fun applyRowTick_rejectsUnknownRowId() {
        val res = ChecklistOutboxLogic.applyRowTick(sampleState(rowCount = 2), "missing-row")
        assertFalse(res.accepted)
        assertNull(res.outboxEntry)
        assertFalse(res.shouldDismiss)
    }

    @Test
    fun validateIntentExtras_validatesAllowlistsAndBounds() {
        val valid = ChecklistOutboxLogic.validateIntentExtras(
            notifId = 100,
            tag = "t1",
            action = "toggle_row",
            type = "medication",
            itemId = "med_123",
            occurrenceDate = "2026-12-23",
            rowId = "dose-1",
            rowIndex = 2,
            snoozeMinutes = 15,
            opId = "uuid-1"
        )
        assertNotNull(valid)
        assertEquals("medication", valid!!.type)
        assertEquals("toggle_row", valid.action)

        // Unknown type
        assertNull(
            ChecklistOutboxLogic.validateIntentExtras(
                100, "t1", "done", "unknown", "id1", "2026-12-23", "", -1, 10, "u1"
            )
        )
        // Missing itemId
        assertNull(
            ChecklistOutboxLogic.validateIntentExtras(
                100, "t1", "done", "task", "   ", "2026-12-23", "", -1, 10, "u1"
            )
        )
        // Malformed date
        assertNull(
            ChecklistOutboxLogic.validateIntentExtras(
                100, "t1", "done", "task", "id1", "23-12-2026", "", -1, 10, "u1"
            )
        )
        // Toggle row out of bounds
        assertNull(
            ChecklistOutboxLogic.validateIntentExtras(
                100, "t1", "toggle_row", "task", "id1", "2026-12-23", "r5", 5, 10, "u1"
            )
        )
        // Invalid action
        assertNull(
            ChecklistOutboxLogic.validateIntentExtras(
                100, "t1", "delete_all", "task", "id1", "2026-12-23", "", -1, 10, "u1"
            )
        )
    }

    @Test
    fun buildUniqueRequestCode_producesDistinctPositiveCodes() {
        val c0 = ChecklistOutboxLogic.buildUniqueRequestCode(42, "toggle_row", 0)
        val c1 = ChecklistOutboxLogic.buildUniqueRequestCode(42, "toggle_row", 1)
        val done = ChecklistOutboxLogic.buildUniqueRequestCode(42, "done", -1)
        val snooze = ChecklistOutboxLogic.buildUniqueRequestCode(42, "snooze", -1)

        assertTrue(c0 > 0 && c1 > 0 && done > 0 && snooze > 0)
        assertNotEquals(c0, c1)
        assertNotEquals(done, snooze)
        assertEquals(c0, ChecklistOutboxLogic.buildUniqueRequestCode(42, "toggle_row", 0))
    }

    @Test
    fun outboxMemoryStore_ordersByCreatedAtAndEnforcesIdempotency() {
        val store = ChecklistOutboxLogic.ChecklistOutboxMemoryStore(maxAppliedIds = 3)
        val eLate = ChecklistOutboxLogic.ChecklistOutboxEntry(
            "op-late", 3000L, "toggle_row", "task", "t1", "2026-12-23", "r1", true, 100L, 10
        )
        val eEarly = ChecklistOutboxLogic.ChecklistOutboxEntry(
            "op-early", 1000L, "toggle_row", "task", "t1", "2026-12-23", "r0", true, 100L, 10
        )
        val eDup = eEarly.copy(createdAt = 5000L)

        assertTrue(store.enqueue(eLate))
        assertTrue(store.enqueue(eEarly))
        assertFalse(store.enqueue(eDup))

        val drained = store.drainSorted()
        assertEquals(listOf("op-early", "op-late"), drained.map { it.id })
        assertTrue(store.peekSorted().isEmpty())

        store.markApplied(listOf("op-early", "op-late"))
        assertFalse(store.enqueue(eEarly))
        assertTrue(store.isApplied("op-early"))

        // Verify appliedIds cap
        store.markApplied(listOf("op-3", "op-4"))
        assertEquals(3, store.appliedCount())
        assertFalse(store.isApplied("op-early"))
    }

    @Test
    fun resolveRowActionMapping_mapsVisibleSlotsAndRejectsOutOfBounds() {
        val state = sampleState(rowCount = 7)
        val slot0 = ChecklistOutboxLogic.resolveRowActionMapping(0, state)
        val slot4 = ChecklistOutboxLogic.resolveRowActionMapping(4, state)
        assertNotNull(slot0)
        assertNotNull(slot4)
        assertEquals("r0", slot0!!.rowId)
        assertEquals("toggle_row", slot0.action)
        assertEquals("r4", slot4!!.rowId)
        assertNotEquals(slot0.requestCode, slot4.requestCode)

        // Slot 5 is beyond MAX_CHECKLIST_ROWS (5) and must return null
        assertNull(ChecklistOutboxLogic.resolveRowActionMapping(5, state))
        assertNull(ChecklistOutboxLogic.resolveRowActionMapping(-1, state))

        val storage: ChecklistOutboxLogic.ChecklistOutboxStorage =
            ChecklistOutboxLogic.ChecklistOutboxMemoryStore()
        storage.saveState(state)
        assertNotNull(storage.getState(state.type, state.itemId, state.occurrenceDate))
        storage.deleteState(state.type, state.itemId, state.occurrenceDate)
        assertNull(storage.getState(state.type, state.itemId, state.occurrenceDate))
    }
}
