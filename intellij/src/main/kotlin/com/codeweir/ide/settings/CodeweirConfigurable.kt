package com.codeweir.ide.settings

import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.options.Configurable
import com.intellij.openapi.progress.ProgressManager
import com.intellij.openapi.util.ThrowableComputable
import com.intellij.ui.JBColor
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBPasswordField
import com.intellij.ui.components.JBTextField
import com.intellij.ui.dsl.builder.AlignX
import com.intellij.ui.dsl.builder.panel
import com.codeweir.ide.CodeweirService
import com.codeweir.ide.userMessage
import javax.swing.JComponent

/** Settings › Tools › Codeweir: the MCP URL, the token, and "Test connection" (§128.4). */
class CodeweirConfigurable : Configurable {
    private val urlField = JBTextField()
    private val tokenField = JBPasswordField()
    private val result = JBLabel()

    /** The token as the password safe holds it; null until it has been read. */
    private var storedToken: String? = null
    private var tokenLoaded = false

    override fun getDisplayName() = "Codeweir"

    override fun createComponent(): JComponent = panel {
        row("MCP URL:") {
            cell(urlField).align(AlignX.FILL)
                .comment("The Codeweir MCP endpoint, for example https://mcp.example.com/mcp")
        }
        row("Token:") {
            cell(tokenField).align(AlignX.FILL)
                .comment("An nxm_… token issued on the console's Users page. It is kept in the IDE's password safe. " +
                    "Creating tasks, delegating and attaching drafts need the scope tasks.write.")
        }
        row {
            button("Test Connection") { testConnection() }
            cell(result)
        }
    }

    override fun isModified(): Boolean =
        urlField.text.trim() != CodeweirSettings.getInstance().mcpUrl || tokenModified()

    /** Before the stored token has been read, only a typed one counts: an empty field must not erase it. */
    private fun tokenModified() =
        if (tokenLoaded) typedToken() != storedToken.orEmpty() else typedToken().isNotEmpty()

    override fun apply() {
        CodeweirSettings.getInstance().mcpUrl = urlField.text
        if (tokenModified()) {
            CodeweirSettings.writeToken(typedToken())
            storedToken = typedToken()
        }
        CodeweirService.getInstance().settingsChanged()
    }

    override fun reset() {
        urlField.text = CodeweirSettings.getInstance().mcpUrl
        result.text = ""
        // The password safe may be the OS keychain: read it off the EDT.
        ApplicationManager.getApplication().executeOnPooledThread {
            val token = CodeweirSettings.readToken()
            ApplicationManager.getApplication().invokeLater({
                storedToken = token
                tokenLoaded = true
                if (tokenField.password.isEmpty()) tokenField.text = token.orEmpty()
            }, ModalityState.any())
        }
    }

    private fun typedToken() = String(tokenField.password).trim()

    /** `initialize` + `tools/list` with what is typed, saved or not. */
    private fun testConnection() {
        val url = urlField.text.trim()
        val token = typedToken()
        if (url.isEmpty() || token.isEmpty()) {
            show("Enter the MCP URL and the token first.", ok = false)
            return
        }
        val outcome = runCatching {
            ProgressManager.getInstance().runProcessWithProgressSynchronously(ThrowableComputable<String, Exception> {
                val api = CodeweirService.getInstance().client(url, token)
                val server = api.server()
                val tools = api.toolNames()
                "Connected to ${server.name} ${server.version}".trimEnd() + ": ${tools.size} tools."
            }, "Testing the Codeweir connection…", true, null)
        }
        outcome.fold({ show(it, ok = true) }, { show(it.userMessage, ok = false) })
    }

    private fun show(text: String, ok: Boolean) {
        result.text = text
        result.foreground = if (ok) JBColor.namedColor("Label.successForeground", JBColor(0x1a7f52, 0x4fd18b))
        else JBColor.namedColor("Label.errorForeground", JBColor.RED)
    }
}
