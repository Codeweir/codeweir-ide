package com.codeweir.ide.ui

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import com.codeweir.ide.core.Decode
import com.codeweir.ide.core.Fixtures

/** §127.13.4: the task detail's "Regulations" section. */
class TaskHtmlTest {
    private val plain = Decode.taskDetail(Fixtures.json(Fixtures.GET_TASK))
    private val regulated = Decode.taskDetail(Fixtures.taskWithCompliance(Fixtures.COMPLIANCE))

    @Test
    fun `no record, no section`() {
        val html = TaskHtml.render(plain)
        assertFalse(html, html.contains("Regulations"))
        assertTrue(html.contains("<h4>Stories</h4>") && html.contains("<h4>Gates</h4>"))
    }

    @Test
    fun `the section sits after the stories, with chips, tags, badges, acceptance, gaps and G10`() {
        val html = TaskHtml.render(regulated)

        val stories = html.indexOf("<h4>Stories</h4>")
        val regulations = html.indexOf("<h4>Regulations</h4>")
        val gates = html.indexOf("<h4>Gates</h4>")
        assertTrue(html, stories in 0 until regulations && regulations < gates)

        assertTrue(html, html.contains("&nbsp;GDPR · 2016/679&nbsp;</span>"))
        assertTrue(html, html.contains("&nbsp;HIPAA&nbsp;</span>"))
        assertTrue(html, html.contains("Data: personal data, health data"))
        assertTrue(html, html.contains("G10 approved by Aysel K."))
        assertTrue(html, html.contains("<code>[gdpr:Art. 32(1)(b)]</code> <b>Security of processing</b>"))
        assertTrue(html, html.contains("&nbsp;must&nbsp;</span>"))
        assertTrue(html, html.contains("&nbsp;should&nbsp;</span>"))
        assertTrue(html, html.contains("Acceptance: The refund export refuses a caller without the refunds:read scope"))
        assertTrue(html, html.contains("<b>Gaps</b>"))
        assertTrue(html, html.contains("<li><code>[hipaa:§164.312(b)]</code> no story covers the audit log</li>"))
        assertFalse("no draft summary yet", html.contains("The draft says"))
    }

    @Test
    fun `nothing applies shows the sentence, and the draft's summary shows when there is one`() {
        val na = regulated.compliance!!.copy(obligations = emptyList(), gaps = emptyList(), notApplicable = "No personal data is touched.")
        val html = TaskHtml.render(regulated.copy(compliance = na))
        assertTrue(html, html.contains("<h4>Regulations</h4>"))
        assertTrue(html, html.contains("No obligation applies: No personal data is touched."))
        assertFalse(html.contains("<code>["))

        val removed = TaskHtml.render(regulated.copy(compliance = na.copy(notApplicable = null)))
        assertTrue(removed, removed.contains("Every obligation on this task was removed"))

        val drafted = regulated.copy(draft = regulated.draft!!.copy(complianceSummary = "Compliance: [gdpr:Art. 32(1)(b)] addressed in api/Refunds.java"))
        val withSummary = TaskHtml.render(drafted)
        assertTrue(withSummary, withSummary.contains("<b>The draft says</b><br>Compliance: [gdpr:Art. 32(1)(b)] addressed in api/Refunds.java"))
    }
}
