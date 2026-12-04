package com.codeweir.ide

import com.intellij.ide.BrowserUtil
import com.intellij.notification.Notification
import com.intellij.notification.NotificationAction
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.options.ShowSettingsUtil
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.text.StringUtil
import com.codeweir.ide.core.CodeweirException
import com.codeweir.ide.core.obj
import com.codeweir.ide.core.str
import com.codeweir.ide.settings.CodeweirConfigurable

/** Balloons in the "Codeweir" group. Text is escaped: what the console wrote is what the developer reads. */
object Notify {
    fun info(project: Project?, title: String, text: String, vararg actions: AnAction) =
        show(project, title, text, NotificationType.INFORMATION, actions.toList())

    fun warn(project: Project?, title: String, text: String, vararg actions: AnAction) =
        show(project, title, text, NotificationType.WARNING, actions.toList())

    /**
     * The tool's text is shown as it came: the MCP server already renders the
     * console's message and its extra fields (a `secret_found`'s findings, an
     * open draft) in prose. The code only decides which buttons to offer.
     */
    fun error(project: Project?, title: String, error: Throwable) {
        val actions = mutableListOf<AnAction>()
        if (error is CodeweirException) {
            if (error.code in SETTINGS_CODES) {
                actions += action("Open settings") {
                    ShowSettingsUtil.getInstance().showSettingsDialog(project, CodeweirConfigurable::class.java)
                }
            }
            error.details?.obj("draft")?.str("web_url")?.let { url -> actions += link("Open the draft", url) }
        }
        show(project, title, error.userMessage, NotificationType.ERROR, actions)
    }

    fun action(text: String, run: () -> Unit): AnAction = NotificationAction.createSimpleExpiring(text, run)

    fun link(text: String, url: String): AnAction = NotificationAction.createSimple(text) { BrowserUtil.browse(url) }

    private fun show(project: Project?, title: String, text: String, type: NotificationType, actions: List<AnAction>) {
        val content = StringUtil.escapeXmlEntities(text).replace("\n", "<br>")
        val notification: Notification = NotificationGroupManager.getInstance()
            .getNotificationGroup("Codeweir")
            .createNotification(title, content, type)
        actions.forEach(notification::addAction)
        notification.notify(project)
    }
}
