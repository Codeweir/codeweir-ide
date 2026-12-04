package com.codeweir.ide.actions

import com.intellij.dvcs.push.ui.VcsPushDialog
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.Presentation
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.Task
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.Messages
import com.intellij.util.TimeoutUtil
import git4idea.branch.GitBranchUtil
import git4idea.commands.Git
import git4idea.commands.GitCommand
import git4idea.commands.GitCommandResult
import git4idea.commands.GitLineHandler
import git4idea.repo.GitRepository
import git4idea.repo.GitRepositoryManager
import com.codeweir.ide.CodeweirService
import com.codeweir.ide.Notify
import com.codeweir.ide.core.Attached
import com.codeweir.ide.core.CodeweirException
import com.codeweir.ide.core.Prompts
import com.codeweir.ide.core.TaskDetail
import com.codeweir.ide.publishCodeweir

/**
 * "Attach current branch" (§128.4): the current branch of the project's Git
 * repository becomes the task's Draft MR through `attach_draft`. Codeweir links
 * what GitLab has, so an unpushed branch (no upstream, or commits ahead) is
 * offered "Push first", which opens the IDE's push dialog and attaches once the
 * push has landed.
 */
class AttachBranchAction : TaskAction() {
    override fun isAvailable(task: TaskDetail, presentation: Presentation): Boolean {
        if (!task.canAttach.ok) task.canAttach.message?.let { presentation.description = it }
        return task.canAttach.ok
    }

    override fun perform(project: Project, task: TaskDetail, e: AnActionEvent) {
        val title = "Attach to #${task.id}"
        val repo = GitBranchUtil.guessRepositoryForOperation(project, e.dataContext)
            ?: GitRepositoryManager.getInstance(project).repositories.firstOrNull()
        if (repo == null) {
            Notify.warn(project, title, "This project has no Git repository.")
            return
        }
        val branch = repo.currentBranchName
        if (branch == null) {
            Notify.warn(project, title, "HEAD is detached. Check out the branch you want to attach.")
            return
        }
        object : Task.Backgroundable(project, "Checking whether $branch is pushed…", true) {
            private var state: PushState = PushState.Pushed

            override fun run(indicator: ProgressIndicator) {
                state = pushState(project, repo)
            }

            override fun onSuccess() = when (val s = state) {
                PushState.Pushed -> attach(project, task, branch)
                else -> offerPush(project, task, repo, branch, s)
            }

            override fun onThrowable(error: Throwable) = Notify.error(project, title, error)
        }.queue()
    }

    private sealed class PushState {
        data object Pushed : PushState()
        data object NoUpstream : PushState()
        data class Ahead(val commits: Int, val upstream: String) : PushState()
    }

    /** Asks git itself, not the IDE's cached repository state, so a push that just finished counts. */
    private fun pushState(project: Project, repo: GitRepository): PushState {
        val upstream = git(project, repo, GitCommand.REV_PARSE, "--abbrev-ref", "--symbolic-full-name", "@{upstream}")
        if (!upstream.success()) return PushState.NoUpstream
        val ahead = git(project, repo, GitCommand.REV_LIST, "--count", "@{upstream}..HEAD")
        if (!ahead.success()) throw CodeweirException("git rev-list failed: ${ahead.errorOutputAsJoinedString}")
        val commits = ahead.outputAsJoinedString.trim().toIntOrNull() ?: 0
        return if (commits > 0) PushState.Ahead(commits, upstream.outputAsJoinedString.trim()) else PushState.Pushed
    }

    private fun git(project: Project, repo: GitRepository, command: GitCommand, vararg parameters: String): GitCommandResult {
        val handler = GitLineHandler(project, repo.root, command)
        handler.addParameters(*parameters)
        handler.setSilent(true)
        return Git.getInstance().runCommand(handler)
    }

    private fun offerPush(project: Project, task: TaskDetail, repo: GitRepository, branch: String, state: PushState) {
        val why = when (state) {
            is PushState.Ahead -> "$branch has ${state.commits} commit(s) that are not pushed to ${state.upstream}."
            else -> "$branch has not been pushed: it has no upstream branch."
        }
        val choice = Messages.showOkCancelDialog(
            project, "$why\n\nCodeweir attaches what GitLab has, so push the branch first.",
            "Attach to #${task.id}", "Push First…", Messages.getCancelButton(), Messages.getQuestionIcon(),
        )
        if (choice != Messages.OK) return
        if (!VcsPushDialog(project, listOf(repo), repo).showAndGet()) return

        // The push runs in the background once the dialog closes: wait for it, then attach.
        object : Task.Backgroundable(project, "Waiting for $branch to be pushed…", true) {
            private var pushed = false

            override fun run(indicator: ProgressIndicator) {
                val deadline = System.currentTimeMillis() + PUSH_WAIT_MS
                while (System.currentTimeMillis() < deadline) {
                    indicator.checkCanceled()
                    if (pushState(project, repo) == PushState.Pushed) {
                        pushed = true
                        return
                    }
                    TimeoutUtil.sleep(2_000)
                }
            }

            override fun onSuccess() {
                if (pushed) attach(project, task, branch)
                else Notify.warn(project, "Attach to #${task.id}", "$branch is still not pushed. Attach it once the push has finished.")
            }

            override fun onThrowable(error: Throwable) = Notify.error(project, "Attach to #${task.id}", error)
        }.queue()
    }

    private fun attach(project: Project, task: TaskDetail, branch: String) {
        object : Task.Backgroundable(project, "Attaching $branch to #${task.id}…", false) {
            private var answer: Attached? = null

            override fun run(indicator: ProgressIndicator) {
                answer = CodeweirService.getInstance().api().attachDraft(task.id, branch)
            }

            override fun onSuccess() {
                val a = answer ?: return
                val mr = a.mrIid?.let { "!$it" } ?: "The draft"
                val headline = when (a.result) {
                    "opened" -> "Draft $mr opened for #${task.id}"
                    "already_attached" -> "$mr was already attached to #${task.id}"
                    else -> "Draft $mr linked to #${task.id}"
                }
                val text = a.next ?: a.reviewGate?.let(Prompts::reviewCard) ?: ""
                val actions = listOfNotNull(a.webUrl?.let { Notify.link("Open the draft", it) })
                Notify.info(project, headline, text, *actions.toTypedArray())
                project.publishCodeweir().taskChanged(task.id)
            }

            override fun onThrowable(error: Throwable) = Notify.error(project, "Attach to #${task.id}", error)
        }.queue()
    }

    private companion object {
        const val PUSH_WAIT_MS = 120_000L
    }
}
