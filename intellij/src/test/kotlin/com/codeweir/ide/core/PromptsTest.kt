package com.codeweir.ide.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PromptsTest {
    private val task = Decode.taskDetail(Fixtures.json(Fixtures.GET_TASK))

    @Test
    fun `the Claude Code command is the plugin's implement command`() {
        assertEquals("claude \"/codeweir:implement 482\"", Prompts.claudeCommand(482))
    }

    @Test
    fun `branch names follow codeweir-id-slug`() {
        assertEquals("codeweir/482-partial-refunds", Prompts.branchName(482, "Partial refunds!"))
        assertEquals("codeweir/9-zahl-ungen-api", Prompts.branchName(9, "  Zahl ungen — API  "))
        assertEquals("codeweir/482", Prompts.branchName(482, "—"))
        assertEquals("codeweir/482", Prompts.branchName(482, null))
        assertTrue(Prompts.branchName(1, "x".repeat(100)).length <= "codeweir/1-".length + 40)
    }

    @Test
    fun `the assistant prompt names the tools in order, with the task's own values`() {
        val p = Prompts.forAssistant(task)

        val getTask = p.indexOf("get_task with {\"task\": 482}")
        val conventions = p.indexOf("get_conventions with {\"project\": \"payments-api\"}")
        val attach = p.indexOf("attach_draft with {\"task\": 482, \"branch\": \"codeweir/482-partial-refunds\"}")
        assertTrue(p, getTask >= 0 && conventions > getTask && attach > conventions)
        assertTrue(p.contains("git fetch origin master"))
        assertTrue(p.contains("acceptance criteria"))
        assertTrue(p.contains("Ask me before `git push -u origin codeweir/482-partial-refunds`"))
        assertTrue(p.contains("Do not call delegate_task"))
    }

    @Test
    fun `an open draft's branch is continued, not replaced`() {
        val onCoderDraft = task.copy(
            title = "Something else",
            draft = task.draft!!.copy(origin = "coder", sourceBranch = "codeweir/482-ai-draft"),
        )
        val p = Prompts.forAssistant(onCoderDraft)
        assertTrue(p.contains("\"branch\": \"codeweir/482-ai-draft\""))
        assertFalse(p.contains("codeweir/482-something-else"))
    }

    @Test
    fun `without a project the prompt still works`() {
        val p = Prompts.forAssistant(task.copy(project = null, draft = null))
        assertTrue(p.contains("Call get_conventions and follow"))
        assertTrue(p.contains("the project's target branch"))
        assertTrue(p.contains("\"branch\": \"codeweir/482-partial-refunds\""))
    }

    @Test
    fun `the status line and the review-gate card read as §128_4 shows them`() {
        assertEquals("Codeweir #482 · G5 waits on Tural H.", Prompts.statusLine(482, task))
        assertEquals("Codeweir #482", Prompts.statusLine(482, null))
        assertEquals("Codeweir #482 · waiting gate", Prompts.statusLine(482, task.copy(waitingOn = null)))
        assertEquals("G5 Code review (human) — Tural H. decides in the console", Prompts.reviewCard(task.reviewGate!!))
        assertEquals("G5 Code review (human) — approved", Prompts.reviewCard(task.reviewGate!!.copy(status = "approved")))
    }

    private val regulated = Decode.taskDetail(Fixtures.taskWithCompliance(Fixtures.COMPLIANCE))

    @Test
    fun `the prompt carries the obligations, their acceptance and the gaps`() {
        val p = Prompts.forAssistant(regulated)

        assertTrue(p, p.contains("- [gdpr:Art. 32(1)(b)] Security of processing (must). Acceptance: The refund export refuses"))
        assertTrue(p, p.contains("- [hipaa:§164.312(b)] Audit controls (should). Acceptance: Every refund is written to the audit log"))
        assertTrue(p, p.contains("- [gdpr:Art. 25] Data protection by design (must)"))
        assertTrue(p, p.contains("(G10 approved by Aysel K.)"))
        assertTrue(p, p.contains("[hipaa:§164.312(b)] no story covers the audit log"))
        assertTrue(p, p.contains("at the same level as the stories' criteria"))
        assertTrue(p, p.contains("name the code and the test that meet its acceptance criterion"))
        assertTrue("frameworks are named generically, never PCI alone", p.contains("GDPR, HIPAA, SOC 2, PCI DSS"))
    }

    @Test
    fun `the self-review runs before attach_draft, and attach_draft carries the compliance summary`() {
        val p = Prompts.forAssistant(regulated)

        val review = p.indexOf("Call review_changes with {\"diff\": <the output of `git diff origin/master...HEAD`>, \"title\": \"Partial refunds\", \"project\": \"payments-api\"}")
        val status = p.indexOf("poll get_status", review)
        val attach = p.indexOf("call attach_draft with {\"task\": 482, \"branch\": \"codeweir/482-partial-refunds\", \"compliance_summary\": " +
            "\"Compliance: [gdpr:Art. 32(1)(b)] addressed in <file>; [hipaa:§164.312(b)] addressed in <file>; [gdpr:Art. 25] addressed in <file>\"}")
        assertTrue(p, review > p.indexOf("get_conventions") && status > review && attach > status)
        assertTrue(p.contains("Fix every critical, blocker and major finding and every compliance_flags entry"))
        assertTrue(p.contains("say why in your report"))
        assertTrue(p.contains("at most two rounds"))
        assertTrue(p.contains("List the minor and info findings for me"))
        assertTrue(p.contains("Never fix away a pci_flags or compliance_flags entry silently"))
        assertTrue(p.contains("`[tag] not addressed — <why>`"))
    }

    @Test
    fun `without a record the prompt still asks for the self-review and says when to add the summary`() {
        val p = Prompts.forAssistant(task)

        assertTrue(p, p.contains("the task had no compliance record. If get_task now lists obligations, they apply."))
        assertTrue(p.contains("Call review_changes with"))
        assertTrue(p.contains("If get_task listed obligations, add \"compliance_summary\""))
        assertTrue(p.contains("`Compliance: [tag] addressed in <file>; [tag] not addressed — <why>`"))
        assertFalse(p.contains("\"compliance_summary\": \"Compliance:"))

        val noProject = Prompts.forAssistant(task.copy(project = null, draft = null))
        assertTrue(noProject, noProject.contains("{\"diff\": <the output of `git diff origin/<target>...HEAD`, where <target> is the project's target branch>, \"title\": \"Partial refunds\"}"))
    }

    @Test
    fun `nothing applies, or everything was removed, is said as such`() {
        val na = regulated.compliance!!.copy(obligations = emptyList(), notApplicable = "No personal data is touched.")
        assertTrue(Prompts.forAssistant(regulated.copy(compliance = na)).contains("no obligation applied: No personal data is touched."))

        val removed = regulated.compliance!!.copy(obligations = emptyList(), notApplicable = null)
        assertTrue(Prompts.forAssistant(regulated.copy(compliance = removed)).contains("every obligation on this task had been removed"))
    }

    @Test
    fun `G10's state reads as one line`() {
        val c = regulated.compliance!!
        val g10Row = Gate(10, "Compliance review", "compliance", "pending", listOf("Aysel K."), null, null, null)

        assertEquals("G10 approved by Aysel K.", Prompts.g10Line(c, regulated.gates))
        assertEquals("G10 waits on the Compliance officer (Aysel K.)", Prompts.g10Line(c.copy(g10 = null), regulated.gates + g10Row))
        assertEquals("G10 waits on the Compliance officer", Prompts.g10Line(c.copy(g10 = ComplianceGate("pending", null, null)), emptyList()))
        assertEquals("G10 rejected by Aysel K.", Prompts.g10Line(c.copy(g10 = c.g10!!.copy(status = "rejected")), emptyList()))
        assertEquals("No G10 on this task: the obligations are as the analyst proposed them", Prompts.g10Line(c.copy(g10 = null), regulated.gates))
    }
}
