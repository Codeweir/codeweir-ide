package com.codeweir.ide.actions

import com.codeweir.ide.core.ExecutableLookup
import com.intellij.util.EnvironmentUtil
import com.intellij.ide.BrowserUtil
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.Presentation
import com.intellij.openapi.actionSystem.ex.ActionUtil
import com.intellij.openapi.ide.CopyPasteManager
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.Task
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.Messages
import org.jetbrains.plugins.terminal.TerminalToolWindowManager
import com.codeweir.ide.CodeweirService
import com.codeweir.ide.Notify
import com.codeweir.ide.core.Prompts
import com.codeweir.ide.core.TaskDetail
import com.codeweir.ide.publishCodeweir
import com.codeweir.ide.ui.CodeweirIcons
import com.codeweir.ide.ui.CodeweirKeys
import java.awt.datatransfer.StringSelection

/** An action on the task in the detail pane. Disabled, with the reason as its tooltip, when the console says no. */
abstract class TaskAction(private val textInToolbar: Boolean = true) : AnAction(), DumbAware {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT

    override fun update(e: AnActionEvent) {
        val task = e.getData(CodeweirKeys.TASK)
        e.presentation.putClientProperty(ActionUtil.SHOW_TEXT_IN_TOOLBAR, textInToolbar)
        e.presentation.description = templatePresentation.description
        e.presentation.isEnabled = e.project != null && task != null && isAvailable(task, e.presentation)
    }

    /** False greys the action out; set [Presentation.setDescription] to say why. */
    protected open fun isAvailable(task: TaskDetail, presentation: Presentation) = true

    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val task = e.getData(CodeweirKeys.TASK) ?: return
        perform(project, task, e)
    }

    protected abstract fun perform(project: Project, task: TaskDetail, e: AnActionEvent)
}

/** A terminal tab in the project root running `claude "/codeweir:implement <id>"`. */
class ImplementWithClaudeAction : TaskAction() {
    override fun perform(project: Project, task: TaskDetail, e: AnActionEvent) {
        val windows = System.getProperty("os.name").orEmpty().lowercase().startsWith("windows")
        // The shell's PATH (the IDE loads it at start), else the process's own.
        val path = EnvironmentUtil.getValue("PATH") ?: System.getenv("PATH")
        if (ExecutableLookup.find("claude", path, windows, System.getenv("PATHEXT")) == null) {
            Notify.warn(
                project, "Claude Code is not on PATH",
                "The IDE cannot find the claude command. Install Claude Code, or copy the prompt for another assistant.",
                Notify.link("Install Claude Code", CLAUDE_CODE_INSTALL),
                Notify.action("Copy prompt") { copyPrompt(project, task) },
            )
            return
        }
        TerminalToolWindowManager.getInstance(project)
            .createShellWidget(project.basePath, "Codeweir #${task.id}", true, true)
            .sendCommandToExecute(Prompts.claudeCommand(task.id))
    }

    private companion object {
        const val CLAUDE_CODE_INSTALL = "https://code.claude.com/docs/en/setup"
    }
}

/** The prompt for Junie, AI Assistant or Copilot, which reach Codeweir through its MCP server. */
class CopyPromptAction : TaskAction(textInToolbar = false) {
    override fun perform(project: Project, task: TaskDetail, e: AnActionEvent) = copyPrompt(project, task)
}

private fun copyPrompt(project: Project, task: TaskDetail) {
    CopyPasteManager.getInstance().setContents(StringSelection(Prompts.forAssistant(task)))
    Notify.info(
        project, "Prompt for #${task.id} copied",
        "Paste it into Junie, AI Assistant or Copilot. The assistant needs the Codeweir MCP server in its MCP settings.",
    )
}

/** `delegate_task`: Codeweir's ai-coder writes the draft on the server. */
class DelegateAction : TaskAction() {
    override fun isAvailable(task: TaskDetail, presentation: Presentation): Boolean {
        if (!task.canDelegate.ok) task.canDelegate.message?.let { presentation.description = it }
        return task.canDelegate.ok
    }

    override fun perform(project: Project, task: TaskDetail, e: AnActionEvent) {
        val note = Messages.showMultilineInputDialog(
            project,
            "Codeweir's ai-coder writes the draft on the server; it usually takes 2–5 minutes. Do not also write it yourself.\n\n" +
                "A note for ai-coder (optional):",
            "Let Codeweir Write #${task.id}", "", CodeweirIcons.Logo, null,
        ) ?: return
        object : Task.Backgroundable(project, "Asking Codeweir to write #${task.id}…", false) {
            private var next: String? = null

            override fun run(indicator: ProgressIndicator) {
                next = CodeweirService.getInstance().api().delegateTask(task.id, note).next
            }

            override fun onSuccess() {
                Notify.info(project, "Codeweir is writing #${task.id}", next ?: "ai-coder is writing the draft.")
                project.publishCodeweir().taskChanged(task.id)
            }

            override fun onThrowable(error: Throwable) = Notify.error(project, "Let Codeweir write #${task.id}", error)
        }.queue()
    }
}

class OpenInConsoleAction : TaskAction(textInToolbar = false) {
    override fun isAvailable(task: TaskDetail, presentation: Presentation): Boolean {
        if (task.url == null) presentation.description = "The console has no public URL configured."
        return task.url != null
    }

    override fun perform(project: Project, task: TaskDetail, e: AnActionEvent) {
        task.url?.let(BrowserUtil::browse)
    }
}

class RefreshAction : AnAction(), DumbAware {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT

    override fun update(e: AnActionEvent) {
        e.presentation.isEnabled = e.getData(CodeweirKeys.PANEL) != null
    }

    override fun actionPerformed(e: AnActionEvent) {
        e.getData(CodeweirKeys.PANEL)?.refresh()
    }
}
