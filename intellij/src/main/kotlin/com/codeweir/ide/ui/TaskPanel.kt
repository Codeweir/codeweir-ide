package com.codeweir.ide.ui

import com.intellij.ide.ActivityTracker
import com.intellij.ide.BrowserUtil
import com.intellij.openapi.Disposable
import com.intellij.openapi.actionSystem.ActionGroup
import com.intellij.openapi.actionSystem.ActionManager
import com.intellij.openapi.actionSystem.DataSink
import com.intellij.openapi.options.ShowSettingsUtil
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.ComboBox
import com.intellij.openapi.ui.SimpleToolWindowPanel
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.openapi.wm.ToolWindowManager
import com.intellij.openapi.wm.ex.ToolWindowManagerListener
import com.intellij.ui.CollectionListModel
import com.intellij.ui.OnePixelSplitter
import com.intellij.ui.SimpleTextAttributes
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBList
import com.intellij.ui.components.JBScrollPane
import com.intellij.ui.content.ContentFactory
import com.intellij.util.ui.HTMLEditorKitBuilder
import com.intellij.util.ui.JBUI
import com.codeweir.ide.CodeweirListener
import com.codeweir.ide.CodeweirService
import com.codeweir.ide.SETTINGS_CODES
import com.codeweir.ide.core.CodeweirException
import com.codeweir.ide.core.TaskDetail
import com.codeweir.ide.core.TaskFilter
import com.codeweir.ide.core.TaskRow
import com.codeweir.ide.inBackground
import com.codeweir.ide.publishCodeweir
import com.codeweir.ide.settings.CodeweirConfigurable
import com.codeweir.ide.userMessage
import java.awt.BorderLayout
import java.awt.FlowLayout
import javax.swing.JEditorPane
import javax.swing.JPanel
import javax.swing.ListSelectionModel
import javax.swing.Timer
import javax.swing.event.HyperlinkEvent
import javax.swing.text.DefaultCaret

class CodeweirToolWindowFactory : ToolWindowFactory, DumbAware {
    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val panel = TaskPanel(project, toolWindow)
        val content = ContentFactory.getInstance().createContent(panel, null, false)
        content.setDisposer(panel)
        toolWindow.contentManager.addContent(content)
    }

    companion object {
        const val ID = "Codeweir"

        /** Opens the tool window and shows task [id] in it. */
        fun showTask(project: Project, id: Long) {
            val toolWindow = ToolWindowManager.getInstance(project).getToolWindow(ID) ?: return
            toolWindow.show { panel(toolWindow)?.showTask(id) }
        }

        private fun panel(toolWindow: ToolWindow) = toolWindow.contentManager.contents.firstOrNull()?.component as? TaskPanel
    }
}

/**
 * The "Codeweir" tool window (§128.4): the toolbar with Refresh, New task and the
 * two filters; the `list_tasks` rows; the `get_task` detail with the task
 * actions above it. The selected task refreshes every 30 s while the tool
 * window is visible; nothing polls while it is hidden.
 */
class TaskPanel(private val project: Project, private val toolWindow: ToolWindow) :
    SimpleToolWindowPanel(true, true), Disposable {

    private val rows = CollectionListModel<TaskRow>()
    private val list = JBList(rows)
    private val truncatedHint = JBLabel("Showing the newest tasks only. Narrow the filters to see others.").apply {
        isVisible = false
        foreground = JBUI.CurrentTheme.ContextHelp.FOREGROUND
        border = JBUI.Borders.empty(4, 8)
    }
    private val detail = JEditorPane()
    private val projectBox = ComboBox<String>()
    private val filterBox = ComboBox(TaskFilter.entries.toTypedArray())
    private val knownProjects = sortedSetOf<String>(String.CASE_INSENSITIVE_ORDER)
    private var updatingProjects = false

    /** The task in the detail pane, once `get_task` answered. The task actions act on it. */
    var task: TaskDetail? = null
        private set
    private var selectedId: Long? = null
    private var listCall = 0
    private var taskCall = 0
    private var visible = false
    private val poll = Timer(REFRESH_MS) { refreshTask() }

    val projects: List<String> get() = knownProjects.toList()
    val projectFilter: String? get() = (projectBox.selectedItem as? String)?.takeIf { projectBox.selectedIndex > 0 }

    init {
        list.cellRenderer = TaskRowRenderer()
        list.selectionMode = ListSelectionModel.SINGLE_SELECTION
        list.addListSelectionListener { e -> if (!e.valueIsAdjusting) list.selectedValue?.let { select(it.id) } }

        detail.editorKit = HTMLEditorKitBuilder().build()
        detail.isEditable = false
        (detail.caret as? DefaultCaret)?.updatePolicy = DefaultCaret.NEVER_UPDATE
        detail.addHyperlinkListener { e ->
            if (e.eventType == HyperlinkEvent.EventType.ACTIVATED) e.url?.let { BrowserUtil.browse(it) }
        }
        detail.text = TaskHtml.message("Select a task to see its stories, gates and draft.")

        projectBox.addItem(ALL_PROJECTS)
        projectBox.addActionListener { if (!updatingProjects) reloadList() }
        filterBox.addActionListener { reloadList() }

        val actions = ActionManager.getInstance()
        val mainToolbar = actions.createActionToolbar("Codeweir.Toolbar", actions.getAction("Codeweir.Toolbar") as ActionGroup, true)
        mainToolbar.targetComponent = this
        val filters = JPanel(FlowLayout(FlowLayout.LEFT, JBUI.scale(4), 0)).apply {
            add(projectBox)
            add(filterBox)
        }
        toolbar = JPanel(BorderLayout()).apply {
            add(mainToolbar.component, BorderLayout.WEST)
            add(filters, BorderLayout.CENTER)
        }

        val taskToolbar = actions.createActionToolbar("Codeweir.TaskToolbar", actions.getAction("Codeweir.TaskActions") as ActionGroup, true)
        taskToolbar.targetComponent = this
        val listPane = JPanel(BorderLayout()).apply {
            add(JBScrollPane(list), BorderLayout.CENTER)
            add(truncatedHint, BorderLayout.SOUTH)
        }
        val detailPane = JPanel(BorderLayout()).apply {
            add(taskToolbar.component, BorderLayout.NORTH)
            add(JBScrollPane(detail), BorderLayout.CENTER)
        }
        setContent(OnePixelSplitter(true, 0.4f).apply {
            firstComponent = listPane
            secondComponent = detailPane
        })

        val bus = project.messageBus.connect(this)
        bus.subscribe(ToolWindowManagerListener.TOPIC, object : ToolWindowManagerListener {
            override fun stateChanged(toolWindowManager: ToolWindowManager) = visibilityChanged()
        })
        bus.subscribe(CodeweirListener.TOPIC, object : CodeweirListener {
            override fun settingsChanged() = refresh()

            override fun taskChanged(id: Long) {
                reloadList()
                if (id == selectedId) refreshTask()
            }
        })
        visible = toolWindow.isVisible
        if (visible) poll.start()
        reloadList()
    }

    override fun uiDataSnapshot(sink: DataSink) {
        super.uiDataSnapshot(sink)
        sink[CodeweirKeys.PANEL] = this
        sink[CodeweirKeys.TASK] = task
    }

    /** Refresh: the list and the selected task. */
    fun refresh() {
        reloadList()
        refreshTask()
    }

    /** Selects [id], even when the current filters hide it (a click on the status bar). */
    fun showTask(id: Long) {
        val index = rows.items.indexOfFirst { it.id == id }
        if (index >= 0) {
            list.selectedIndex = index
            list.ensureIndexIsVisible(index)
        } else {
            list.clearSelection()
            select(id)
        }
    }

    private fun select(id: Long) {
        if (id == selectedId) return
        selectedId = id
        task = null
        detail.text = TaskHtml.message("Loading #$id…")
        ActivityTracker.getInstance().inc()
        refreshTask()
    }

    private fun reloadList() {
        val call = ++listCall
        val projectName = projectFilter
        val filter = filterBox.selectedItem as? TaskFilter ?: TaskFilter.OPEN
        list.emptyText.text = "Loading…"
        project.inBackground({ CodeweirService.getInstance().api().listTasks(projectName, filter) }) { result ->
            if (call != listCall) return@inBackground
            result.onSuccess { answer ->
                rows.replaceAll(answer.tasks)
                truncatedHint.isVisible = answer.truncated
                list.emptyText.text = if (filter == TaskFilter.OPEN) "No open tasks." else "No tasks."
                rememberProjects(answer.tasks.mapNotNull { it.project })
                selectedId?.let { id -> rows.items.indexOfFirst { it.id == id }.takeIf { it >= 0 }?.let { list.selectedIndex = it } }
            }.onFailure { error ->
                rows.removeAll()
                truncatedHint.isVisible = false
                list.emptyText.clear()
                list.emptyText.appendLine("Could not load the tasks.")
                if ((error as? CodeweirException)?.code in SETTINGS_CODES) {
                    list.emptyText.appendLine("Open settings", SimpleTextAttributes.LINK_PLAIN_ATTRIBUTES) {
                        ShowSettingsUtil.getInstance().showSettingsDialog(project, CodeweirConfigurable::class.java)
                    }
                }
                if (task == null) detail.text = TaskHtml.message(error.userMessage)
            }
        }
    }

    private fun refreshTask() {
        val id = selectedId ?: return
        val call = ++taskCall
        project.inBackground({ CodeweirService.getInstance().api().getTask(id) }) { result ->
            if (call != taskCall || id != selectedId) return@inBackground
            result.onSuccess { fresh ->
                task = fresh
                fresh.project?.name?.let { rememberProjects(listOf(it)) }
                detail.text = TaskHtml.render(fresh)
                project.publishCodeweir().taskLoaded(fresh)
            }.onFailure { error ->
                // A failed poll keeps what is on screen; a failed first load says why.
                if (task?.id != id) detail.text = TaskHtml.message(error.userMessage)
            }
            ActivityTracker.getInstance().inc()
        }
    }

    private fun rememberProjects(names: Collection<String>) {
        if (!knownProjects.addAll(names)) return
        updatingProjects = true
        try {
            val selected = projectBox.selectedItem
            projectBox.removeAllItems()
            projectBox.addItem(ALL_PROJECTS)
            knownProjects.forEach(projectBox::addItem)
            projectBox.selectedItem = selected
        } finally {
            updatingProjects = false
        }
    }

    private fun visibilityChanged() {
        if (project.isDisposed) return
        val now = toolWindow.isVisible
        if (now == visible) return
        visible = now
        if (now) {
            poll.start()
            refresh()
        } else {
            poll.stop()
        }
    }

    override fun dispose() {
        poll.stop()
    }

    private companion object {
        const val REFRESH_MS = 30_000
        const val ALL_PROJECTS = "All projects"
    }
}
