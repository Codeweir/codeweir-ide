package com.codeweir.ide.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** §127.3's shapes, as `structuredContent` carries them. */
class DecodeTest {
    @Test
    fun `get_task decodes every part the detail pane shows`() {
        val t = Decode.taskDetail(Fixtures.json(Fixtures.GET_TASK))

        assertEquals("Partial refunds", t.title)
        assertEquals("HIGH", t.risk)
        assertEquals("payments-api", t.project?.name)
        assertEquals("master", t.project?.targetBranch)
        assertEquals(listOf(1, 5), t.gates.map { it.gate })
        assertEquals("Leyla M.", t.gates[0].decidedBy)
        assertEquals("Tural H.", t.waitingOn?.who)
        assertEquals(StoriesState.READY, t.stories.state)
        assertEquals(listOf("Amount <= captured", "Ledger entry written"), t.stories.items[0].ac)
        assertEquals(0.9, t.stories.items[0].confidence!!, 0.0)
        assertEquals("UI later", t.stories.items[1].note)
        assertEquals(12L, t.draft?.mrIid)
        assertEquals("developer", t.draft?.origin)
        assertEquals("codeweir/482-partial-refunds", t.draft?.sourceBranch)
        assertEquals("pending", t.draftStep)
        assertEquals("pending", t.reviewGate?.status)
        assertTrue(t.canAttach.ok)
        assertFalse(t.canDelegate.ok)
        assertEquals("gates_open", t.canDelegate.reason)
    }

    @Test
    fun `stories have three states, and each is a different answer`() {
        val absent = Decode.stories(Fixtures.json("""{"state":"absent","summary":null,"items":[]}"""))
        assertEquals(StoriesState.ABSENT, absent.state)
        assertNull(absent.summary)
        assertTrue(absent.items.isEmpty())

        val ready = Decode.stories(Fixtures.json("""{"state":"ready","summary":"s","items":[]}"""))
        assertEquals(StoriesState.READY, ready.state)
        assertTrue(ready.items.isEmpty())

        val unparsed = Decode.stories(Fixtures.json("""{"state":"unparsed","summary":null,"items":[]}"""))
        assertEquals(StoriesState.UNPARSED, unparsed.state)

        assertEquals(StoriesState.UNKNOWN, Decode.stories(Fixtures.json("""{"state":"later"}""")).state)
        assertEquals(StoriesState.ABSENT, Decode.stories(null).state)
    }

    @Test
    fun `an unparsed task keeps the raw spec and a missing project, draft and can`() {
        val t = Decode.taskDetail(Fixtures.json("""
            {"id":7,"title":"Raw","request":"r","risk":null,"status":"running","project":null,"gates":[],
             "waiting_on":null,"stories":{"state":"unparsed","summary":null,"items":[]},
             "spec":{"text":"free text","truncated":true},"draft":null,"draft_step":{"status":"absent","note":null},
             "review_gate":null}
        """))
        assertEquals(StoriesState.UNPARSED, t.stories.state)
        assertEquals("free text", t.spec?.text)
        assertTrue(t.spec!!.truncated)
        assertNull(t.project)
        assertNull(t.draft)
        assertNull(t.reviewGate)
        assertEquals("absent", t.draftStep)
        assertTrue("an older console without `can` lets the door decide", t.canDelegate.ok && t.canAttach.ok)
    }

    @Test
    fun `list_tasks rows tolerate nulls`() {
        val list = Decode.taskList(Fixtures.json(Fixtures.LIST_TASKS))
        assertTrue(list.truncated)
        assertEquals(listOf(482L, 491L), list.tasks.map { it.id })
        assertEquals(5, list.tasks[0].waitingOn?.gate)
        assertEquals("opened", list.tasks[0].draft?.state)
        assertNull(list.tasks[1].risk)
        assertNull(list.tasks[1].waitingOn)
        assertNull(list.tasks[1].draft)
        assertNull(list.tasks[1].url)
    }

    @Test
    fun `create, delegate and attach answers decode`() {
        val created = Decode.created(Fixtures.json("""{"id":491,"title":null,"status":"running","url":"u","next":"Intake sets the risk and the gates; G1 PO approval comes first."}"""))
        assertEquals(491L, created.id)
        assertNull(created.title)

        val delegated = Decode.delegated(Fixtures.json("""{"queued":true,"task":482,"next":"ai-coder is writing the draft; it usually takes 2–5 minutes."}"""))
        assertTrue(delegated.queued)
        assertEquals(482L, delegated.task)

        val attached = Decode.attached(Fixtures.json("""
            {"result":"opened","mr_iid":12,"web_url":"w","source_branch":"codeweir/482-x","target_branch":"master",
             "base_sha":"a","head_sha":"b","files":1,"added":9,"removed":4,
             "review_gate":{"gate":5,"name":"Code review (human)","role":"senior_backend","holders":["Tural H."],"status":"waiting"},
             "draft_step":"pending","url":"u","next":"G5 Code review (human) is waiting on Tural H. in the console."}
        """))
        assertEquals("opened", attached.result)
        assertEquals(9, attached.added)
        assertEquals("waiting", attached.reviewGate?.status)
        assertEquals("pending", attached.draftStep)
    }

    @Test
    fun `compliance null, a missing key and an older console all mean no record`() {
        assertNull(Decode.taskDetail(Fixtures.json(Fixtures.GET_TASK)).compliance)
        assertNull(Decode.taskDetail(Fixtures.taskWithCompliance(null)).compliance)
    }

    @Test
    fun `compliance with obligations decodes every part the Regulations section shows`() {
        val c = Decode.taskDetail(Fixtures.taskWithCompliance(Fixtures.COMPLIANCE)).compliance!!

        assertEquals(ComplianceState.OBLIGATIONS, c.state)
        assertEquals(listOf("GDPR · 2016/679", "HIPAA"), c.frameworks.map { it.label })
        assertEquals(listOf("personal_data", "health_data"), c.dataCategories)
        assertEquals("approved", c.g10?.status)
        assertEquals("Aysel K.", c.g10?.decidedBy)

        assertEquals(listOf("[gdpr:Art. 32(1)(b)]", "[hipaa:§164.312(b)]", "[gdpr:Art. 25]"), c.obligations.map { it.tag })
        val first = c.obligations[0]
        assertEquals("gdpr", first.framework)
        assertEquals("Art. 32(1)(b)", first.ref)
        assertEquals("Security of processing", first.title)
        assertEquals("Check access on every export.", first.guidance)
        assertTrue(first.acceptance!!.startsWith("The refund export refuses"))
        assertEquals("must", first.severity)
        assertEquals("accepted", first.status)
        assertEquals("should", c.obligations[1].severity)
        assertNull("a blank guidance reads as none", c.obligations[1].guidance)
        assertEquals("Data protection by design", c.obligations[2].title)
        assertNull("nothing is invented for a field the console left out", c.obligations[2].acceptance)

        assertEquals(1, c.gaps.size)
        assertEquals("[hipaa:§164.312(b)]", c.gaps[0].tag)
        assertEquals("no story covers the audit log", c.gaps[0].note)
        assertNull(c.notApplicable)
    }

    @Test
    fun `an empty list of obligations is two answers - nothing applies, or all were removed`() {
        val nothing = Decode.compliance(Fixtures.json("""
            {"frameworks":[{"id":"gdpr","name":"GDPR","version":"2016/679"}],"data_categories":[],"g10":null,
             "obligations":[],"gaps":[],"not_applicable":"The change renames a log field and touches no personal data."}
        """))
        assertEquals(ComplianceState.NOT_APPLICABLE, nothing.state)
        assertEquals("The change renames a log field and touches no personal data.", nothing.notApplicable)
        assertNull(nothing.g10)

        val removed = Decode.compliance(Fixtures.json("""
            {"frameworks":[{"id":"soc2","name":"SOC 2","version":"2017"}],"data_categories":["personal_data"],
             "g10":{"status":"approved","decided_by":"Aysel K.","decided_at":"2026-10-14T09:00:00Z"},
             "obligations":[],"gaps":[],"not_applicable":null}
        """))
        assertEquals(ComplianceState.ALL_REMOVED, removed.state)
        assertTrue(removed.obligations.isEmpty())
        assertNull(removed.notApplicable)
    }

    @Test
    fun `the draft carries its compliance summary`() {
        val o = Fixtures.json(Fixtures.GET_TASK)
        o.getAsJsonObject("draft").addProperty("compliance_summary", "Compliance: [gdpr:Art. 32(1)(b)] addressed in api/Refunds.java")
        assertEquals("Compliance: [gdpr:Art. 32(1)(b)] addressed in api/Refunds.java", Decode.taskDetail(o).draft?.complianceSummary)
        assertNull(Decode.taskDetail(Fixtures.json(Fixtures.GET_TASK)).draft?.complianceSummary)
    }
}
