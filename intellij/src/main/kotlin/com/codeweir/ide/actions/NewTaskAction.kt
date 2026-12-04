package com.codeweir.ide.actions

import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.Task
import com.intellij.openapi.project.DumbAwareAction
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.ComboBox
import com.intellij.openapi.ui.DialogWrapper
import com.intellij.openapi.ui.ValidationInfo
import com.intellij.ui.components.JBTextArea
import com.intellij.ui.dsl.builder.Align
import com.intellij.ui.dsl.builder.AlignX
import com.intellij.ui.dsl.builder.LabelPosition
import com.intellij.ui.dsl.builder.panel
import com.codeweir.ide.CodeweirService
import com.codeweir.ide.Notify
import com.codeweir.ide.core.CreatedTask
import com.codeweir.ide.publishCodeweir
import com.codeweir.ide.ui.CodeweirKeys
import com.codeweir.ide.ui.CodeweirToolWindowFactory
import javax.swing.JComponent

/** "New task": a project and a request, sent to `create_task`. The task then goes through intake and G1. */
class NewTaskAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT

    override fun update(e: AnActionEvent) {
        e.presentation.isEnabled = e.project != null
    }

    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val panel = e.getData(CodeweirKeys.PANEL)
        val preselected = panel?.projectFilter ?: e.getData(CodeweirKeys.TASK)?.project?.name
        val dialog = NewTaskDialog(project, panel?.projects.orEmpty(), preselected)
        if (!dialog.showAndGet()) return
        create(project, dialog.projectName, dialog.request)
    }

    private fun create(project: Project, projectName: String, request: String) {
        object : Task.Backgroundable(project, "Creating the Codeweir task…", false) {
            private var created: CreatedTask? = null

            override fun run(indicator: ProgressIndicator) {
                created = CodeweirService.getInstance().api().createTask(projectName, request)
            }

            override fun onSuccess() {
                val task = created ?: return
                val actions = listOfNotNull(task.url?.let { Notify.link("Open in console", it) })
                Notify.info(project, "Task #${task.id} created", task.next.orEmpty(), *actions.toTypedArray())
                project.publishCodeweir().taskChanged(task.id)
                CodeweirToolWindowFactory.showTask(project, task.id)
            }

            override fun onThrowable(error: Throwable) = Notify.error(project, "New Codeweir task", error)
        }.queue()
    }
}

private class NewTaskDialog(project: Project, projects: List<String>, preselected: String?) : DialogWrapper(project) {
    private val projectBox = ComboBox(projects.toTypedArray()).apply {
        isEditable = true
        selectedItem = preselected ?: projects.singleOrNull() ?: ""
    }
    private val requestArea = JBTextArea(10, 60).apply {
        lineWrap = true
        wrapStyleWord = true
    }

    val projectName: String get() = (projectBox.editor.item as? String ?: projectBox.selectedItem as? String).orEmpty().trim()
    val request: String get() = requestArea.text.trim()

    init {
        title = "New Codeweir Task"
        setOKButtonText("Create Task")
        init()
    }

    override fun createCenterPanel(): JComponent = panel {
        row("Project:") {
            cell(projectBox).align(AlignX.FILL)
                .comment("The console's project name, for example payments-api.")
        }
        row {
            scrollCell(requestArea).align(Align.FILL)
                .label("Request:", LabelPosition.TOP)
                .comment("What the business needs, in plain words. Intake sets the risk and the gates; G1 (PO approval) comes before any code.")
        }.resizableRow()
    }

    override fun getPreferredFocusedComponent(): JComponent = if (projectName.isEmpty()) projectBox else requestArea

    override fun doValidate(): ValidationInfo? = when {
        projectName.isEmpty() -> ValidationInfo("Name the project.", projectBox)
        request.isEmpty() -> ValidationInfo("Describe the request.", requestArea)
        request.length > MAX_REQUEST -> ValidationInfo("The request is ${request.length} characters; the console takes at most $MAX_REQUEST.", requestArea)
        else -> null
    }

    private companion object {
        const val MAX_REQUEST = 8000
    }
}
