package com.codeweir.ide.core

import org.junit.Assert.assertEquals
import org.junit.Test

/** §128.4: the console's rule (§87.7) plus this plugin's `codeweir/<id>-`. */
class BranchTaskTest {
    private fun id(branch: String?) = BranchTask.taskId(branch)

    @Test
    fun `the console's prefixes`() {
        assertEquals(482L, id("feature-482"))
        assertEquals(17L, id("bugfix/task-17-null-amount"))
        assertEquals(99L, id("fix/#99"))
        assertEquals(7L, id("NX-7"))
        assertEquals(31L, id("Feature-31"))
    }

    @Test
    fun `this plugin's own branches`() {
        assertEquals(482L, id("codeweir/482-partial-refunds"))
        assertEquals(5L, id("team/codeweir/5-x"))
        assertEquals(null, id("codeweir/482"))
        assertEquals(null, id("mycodeweir/5-x"))
        assertEquals(7L, id("CODEWEIR/7-x"))
    }

    @Test
    fun `a codeweir branch needs the dash, and a glued prefix does not count`() {
        assertEquals(5L, id("team/codeweir/5-x"))
        assertEquals(null, id("codeweir/482"))
        assertEquals(null, id("mycodeweir/5-x"))
    }

    @Test
    fun `glued, too long, zero and plain numbers do not count`() {
        assertEquals(null, id("abcnx-5"))
        assertEquals(null, id("feature482"))
        assertEquals(null, id("task-12abc"))
        assertEquals(null, id("task-12_b"))
        assertEquals(null, id("feature-1234567890"))
        assertEquals(null, id("nx-0"))
        assertEquals(null, id("release-2024"))
        assertEquals(null, id("main"))
        assertEquals(null, id(""))
        assertEquals(null, id(null))
    }

    @Test
    fun `the leftmost match wins, after a zero`() {
        assertEquals(1L, id("task-1-codeweir/2-x"))
        assertEquals(3L, id("codeweir/3-task-4"))
        assertEquals(6L, id("codeweir/6-task-9"))
        assertEquals(8L, id("nx-0-feature-8"))
    }
}
