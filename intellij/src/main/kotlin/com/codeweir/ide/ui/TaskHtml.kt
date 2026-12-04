package com.codeweir.ide.ui

import com.intellij.openapi.util.text.StringUtil
import com.intellij.ui.ColorUtil
import com.intellij.ui.JBColor
import com.codeweir.ide.core.ComplianceState
import com.codeweir.ide.core.Draft
import com.codeweir.ide.core.Prompts
import com.codeweir.ide.core.StoriesState
import com.codeweir.ide.core.TaskDetail

/**
 * The detail pane (§128.4): request, stories with their criteria, the
 * regulations (§127.13.4), gates, draft, review-gate card.
 */
object TaskHtml {
    private fun esc(s: String?) = StringUtil.escapeXmlEntities(s.orEmpty())
    private fun multiline(s: String?) = esc(s).replace("\n", "<br>")
    private fun color(c: JBColor) = "#" + ColorUtil.toHex(c)

    fun riskColor(risk: String?): JBColor = when (risk?.uppercase()) {
        "HIGH", "CRITICAL" -> JBColor(0xC62828, 0xFF6B68)
        "MEDIUM" -> JBColor(0xB26A00, 0xF0A732)
        "LOW" -> JBColor(0x1A7F52, 0x4FD18B)
        else -> JBColor(0x6C707E, 0x9DA0A8)
    }

    private val MUTED = JBColor(0x6C707E, 0x9DA0A8)
    private val CHIP = JBColor(0xEBECF0, 0x393B40)
    private val MUST_BG = JBColor(0xFDE7E9, 0x5E3838)
    private val MUST_FG = JBColor(0xC62828, 0xFF9C9A)

    fun message(text: String) = "<html><body style='padding:8px'><p>${multiline(text)}</p></body></html>"

    fun render(t: TaskDetail): String = buildString {
        val muted = color(MUTED)
        append("<html><body style='padding:8px'>")
        append("<h3 style='margin-top:0'>#${t.id} ${esc(t.title)}</h3>")
        append("<p>")
        t.risk?.let { append("<b style='color:${color(riskColor(it))}'>${esc(it)}</b> · ") }
        append(esc(t.status?.replace('_', ' ') ?: "unknown"))
        t.project?.let { append(" · ${esc(it.name)}") }
        t.createdBy?.let { append("<br><span style='color:$muted'>created by ${esc(it)}</span>") }
        append("</p>")

        t.reviewGate?.let { gate ->
            val border = color(JBColor(0xC9CCD6, 0x4E5157))
            append("<table width='100%' cellpadding='6' style='border:1px solid $border; margin:4px 0'><tr><td>")
            append("<b>Review gate</b><br>${esc(Prompts.reviewCard(gate))}")
            append("</td></tr></table>")
        }
        t.waitingOn?.takeIf { it.gate != t.reviewGate?.gate }?.let {
            append("<p><b>Waiting on</b> G${it.gate} ${esc(it.name)} — ${esc(it.who)}</p>")
        }

        append("<p><b>Draft</b> ")
        append(draft(t.draft) ?: "none yet")
        append(" <span style='color:$muted'>· draft step ${esc(t.draftStep)}</span>")
        t.draftStepNote?.let { append("<br><span style='color:$muted'>${esc(it)}</span>") }
        append("</p>")
        unavailable("Let Codeweir write it", t.canDelegate.ok, t.canDelegate.message)
        unavailable("Attach current branch", t.canAttach.ok, t.canAttach.message)

        append("<h4>Request</h4><p>${multiline(t.request)}</p>")

        append("<h4>Stories</h4>")
        when (t.stories.state) {
            StoriesState.ABSENT -> append("<p>No stories yet: G2 (BA story review) has not been reached.</p>")
            StoriesState.UNPARSED -> {
                append("<p>The stories exist but did not parse; this is the analyst's text.</p>")
                t.spec?.let { append("<pre>${esc(it.text)}</pre>") }
            }
            else -> {
                t.stories.summary?.let { append("<p>${multiline(it)}</p>") }
                if (t.stories.items.isEmpty()) append("<p>The analysis lists no stories.</p>")
                for (s in t.stories.items) {
                    append("<p><b>${s.n}. ${esc(s.title)}</b></p>")
                    if (s.ac.isNotEmpty()) append("<ul>${s.ac.joinToString("") { "<li>${esc(it)}</li>" }}</ul>")
                    s.note?.let { append("<p style='color:$muted'>${esc(it)}</p>") }
                }
                if (t.spec?.truncated == true) append("<p style='color:$muted'>The spec is cut at 32 KiB; the console has all of it.</p>")
            }
        }

        regulations(t)

        if (t.gates.isNotEmpty()) {
            append("<h4>Gates</h4><table cellpadding='2'>")
            for (g in t.gates) {
                val decided = g.decidedBy?.let { " by ${esc(it)}" }.orEmpty()
                append("<tr><td valign='top'>G${g.gate}</td><td valign='top'>${esc(g.name)}</td>")
                append("<td valign='top'><b>${esc(g.status)}</b>$decided</td>")
                append("<td valign='top' style='color:$muted'>${esc(g.holders.joinToString(", "))}</td></tr>")
                g.note?.let { append("<tr><td></td><td colspan='3' style='color:$muted'>${multiline(it)}</td></tr>") }
            }
            append("</table>")
        }
        t.url?.let { append("<p><a href='${esc(it)}'>Open in the console</a></p>") }
        append("</body></html>")
    }

    /**
     * "Regulations": the frameworks as chips, then the obligations (tag, title,
     * a must/should badge, the acceptance criterion), the gaps and G10's state;
     * or the sentence saying nothing applies. No section without a record.
     */
    private fun StringBuilder.regulations(t: TaskDetail) {
        val c = t.compliance ?: return
        val muted = color(MUTED)
        append("<h4>Regulations</h4>")
        if (c.frameworks.isNotEmpty()) {
            append("<p>")
            append(c.frameworks.joinToString(" ") { "<span style='background-color:${color(CHIP)}'>&nbsp;${esc(it.label)}&nbsp;</span>" })
            append("</p>")
        }
        if (c.dataCategories.isNotEmpty()) {
            append("<p style='color:$muted'>Data: ${esc(c.dataCategories.joinToString(", ") { it.replace('_', ' ') })}</p>")
        }
        when (c.state) {
            ComplianceState.NOT_APPLICABLE -> append("<p>No obligation applies: ${multiline(c.notApplicable)}</p>")
            ComplianceState.ALL_REMOVED -> append("<p>Every obligation on this task was removed; none is to be met.</p>")
            ComplianceState.OBLIGATIONS -> {
                append("<p>${esc(Prompts.g10Line(c, t.gates))}</p>")
                for (o in c.obligations) {
                    append("<p><code>${esc(o.tag)}</code> <b>${esc(o.title)}</b> ")
                    o.severity?.let { append(badge(it)) }
                    o.acceptance?.let { append("<br>Acceptance: ${multiline(it)}") }
                    append("</p>")
                }
                if (c.gaps.isNotEmpty()) {
                    append("<p><b>Gaps</b> <span style='color:$muted'>no story covers these yet</span></p><ul>")
                    c.gaps.forEach { append("<li><code>${esc(it.tag)}</code> ${esc(it.note)}</li>") }
                    append("</ul>")
                }
            }
        }
        t.draft?.complianceSummary?.let { append("<p><b>The draft says</b><br>${multiline(it)}</p>") }
    }

    private fun badge(severity: String): String {
        val (bg, fg) = if (severity == "must") MUST_BG to MUST_FG else CHIP to MUTED
        return "<span style='background-color:${color(bg)}; color:${color(fg)}'>&nbsp;${esc(severity)}&nbsp;</span>"
    }

    private fun draft(d: Draft?): String? {
        if (d == null) return null
        val label = d.mrIid?.let { "!$it" } ?: "draft"
        val link = d.webUrl?.let { "<a href='${esc(it)}'>$label</a>" } ?: label
        val facts = listOfNotNull(d.state, d.origin?.let { if (it == "developer") "from a developer" else "by ai-coder" },
            d.sourceBranch, d.attachedBy?.let { "attached by $it" })
        return link + facts.joinToString(", ", " (", ")") { esc(it) }.takeIf { facts.isNotEmpty() }.orEmpty()
    }

    private fun StringBuilder.unavailable(what: String, ok: Boolean, message: String?) {
        if (!ok && message != null) append("<p><i>$what: ${esc(message)}</i></p>")
    }
}
