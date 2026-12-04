package com.codeweir.ide.status

import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.project.Project
import com.intellij.openapi.wm.StatusBar
import com.intellij.openapi.wm.StatusBarWidget
import com.intellij.openapi.wm.StatusBarWidgetFactory
import com.intellij.util.Consumer
import git4idea.repo.GitRepository
import git4idea.repo.GitRepositoryChangeListener
import git4idea.repo.GitRepositoryManager
import com.codeweir.ide.CodeweirListener
import com.codeweir.ide.CodeweirService
import com.codeweir.ide.core.BranchTask
import com.codeweir.ide.core.Prompts
import com.codeweir.ide.core.TaskDetail
import com.codeweir.ide.inBackground
import com.codeweir.ide.ui.CodeweirToolWindowFactory
import java.awt.Component
import java.awt.event.MouseEvent

class CodeweirStatusWidgetFactory : StatusBarWidgetFactory {
    override fun getId() = CodeweirStatusWidget.ID

    override fun getDisplayName() = "Codeweir task"

    override fun createWidget(project: Project): StatusBarWidget = CodeweirStatusWidget(project)
}

/**
 * "Codeweir #482 · G5 waits on Tural H." for the task the current branch names
 * (the rule is [BranchTask]); empty when the branch names none. A click opens
 * the tool window on that task. It asks the server when the branch changes and
 * otherwise reuses what the tool window loads: it never polls by itself.
 */
class CodeweirStatusWidget(private val project: Project) : StatusBarWidget, StatusBarWidget.TextPresentation {
    private var statusBar: StatusBar? = null
    private var branch: String? = null
    private var taskId: Long? = null
    private var task: TaskDetail? = null

    override fun ID() = ID

    override fun getPresentation() = this

    override fun install(statusBar: StatusBar) {
        this.statusBar = statusBar
        val bus = project.messageBus.connect(this)
        bus.subscribe(GitRepository.GIT_REPO_CHANGE, GitRepositoryChangeListener {
            ApplicationManager.getApplication().invokeLater({ branchChanged(force = false) }, project.disposed)
        })
        bus.subscribe(CodeweirListener.TOPIC, object : CodeweirListener {
            override fun settingsChanged() = branchChanged(force = true)

            override fun taskLoaded(task: TaskDetail) {
                if (task.id == taskId) show(task)
            }
        })
        branchChanged(force = false)
    }

    private fun branchChanged(force: Boolean) {
        val manager = GitRepositoryManager.getInstance(project)
        val current = manager.repositories.firstOrNull()?.currentBranchName
        if (current == branch && !force) return
        branch = current
        val id = BranchTask.taskId(current)
        if (id != taskId || force) {
            taskId = id
            task = null
            update()
        }
        if (id == null) return
        project.inBackground({ CodeweirService.getInstance().api().getTask(id) }) { result ->
            result.onSuccess { if (it.id == taskId) show(it) }
        }
    }

    private fun show(fresh: TaskDetail) {
        task = fresh
        update()
    }

    private fun update() = statusBar?.updateWidget(ID)

    override fun getText(): String = taskId?.let { Prompts.statusLine(it, task) }.orEmpty()

    override fun getTooltipText(): String? = taskId?.let { "Branch $branch names Codeweir task #$it. Click to open it." }

    override fun getAlignment() = Component.LEFT_ALIGNMENT

    override fun getClickConsumer() = Consumer<MouseEvent> { taskId?.let { CodeweirToolWindowFactory.showTask(project, it) } }

    override fun dispose() {
        statusBar = null
    }

    companion object {
        const val ID = "Codeweir.Task"
    }
}
