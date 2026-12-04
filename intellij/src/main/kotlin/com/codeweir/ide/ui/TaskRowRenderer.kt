package com.codeweir.ide.ui

import com.intellij.ui.SimpleColoredComponent
import com.intellij.ui.SimpleTextAttributes
import com.intellij.util.ui.JBUI
import com.intellij.util.ui.UIUtil
import com.codeweir.ide.core.TaskRow
import java.awt.BorderLayout
import java.awt.Component
import javax.swing.JList
import javax.swing.JPanel
import javax.swing.ListCellRenderer

/** A `list_tasks` row: id, title and risk on the first line; who it waits on and the draft below. */
class TaskRowRenderer : ListCellRenderer<TaskRow> {
    private val title = SimpleColoredComponent()
    private val facts = SimpleColoredComponent()
    private val panel = JPanel(BorderLayout()).apply {
        border = JBUI.Borders.empty(4, 8)
        add(title, BorderLayout.NORTH)
        add(facts, BorderLayout.SOUTH)
    }

    override fun getListCellRendererComponent(
        list: JList<out TaskRow>, row: TaskRow, index: Int, selected: Boolean, focused: Boolean,
    ): Component {
        val background = UIUtil.getListBackground(selected, list.hasFocus())
        val foreground = UIUtil.getListForeground(selected, list.hasFocus())
        panel.background = background
        for (line in listOf(title, facts)) {
            line.clear()
            line.background = background
            line.isOpaque = false
        }

        title.append("#${row.id}  ", SimpleTextAttributes(SimpleTextAttributes.STYLE_PLAIN, if (selected) foreground else UIUtil.getContextHelpForeground()))
        title.append(row.title, SimpleTextAttributes(SimpleTextAttributes.STYLE_PLAIN, foreground))
        row.risk?.let { title.append("  $it", SimpleTextAttributes(SimpleTextAttributes.STYLE_BOLD, TaskHtml.riskColor(it))) }

        val muted = SimpleTextAttributes(SimpleTextAttributes.STYLE_SMALLER, if (selected) foreground else UIUtil.getContextHelpForeground())
        val parts = buildList {
            row.waitingOn?.let { add("G${it.gate} waits on ${it.who}") } ?: row.status?.let { add(it.replace('_', ' ')) }
            row.draft?.let { d -> add("draft " + (d.mrIid?.let { "!$it" } ?: "") + (d.state?.let { " $it" } ?: "")) }
            row.project?.let { add(it) }
        }
        facts.append(parts.joinToString(" · "), muted)
        return panel
    }
}
