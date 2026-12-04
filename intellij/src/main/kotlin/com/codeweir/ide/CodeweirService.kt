package com.codeweir.ide

import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.service
import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.project.Project
import com.intellij.openapi.project.ProjectManager
import com.intellij.openapi.util.Condition
import com.intellij.util.messages.Topic
import com.intellij.util.net.ssl.CertificateManager
import com.codeweir.ide.core.McpClient
import com.codeweir.ide.core.CodeweirApi
import com.codeweir.ide.core.CodeweirException
import com.codeweir.ide.core.TaskDetail
import com.codeweir.ide.settings.CodeweirSettings
import java.net.Authenticator
import java.net.ProxySelector
import java.net.http.HttpClient
import java.time.Duration

const val NOT_CONFIGURED = "not_configured"

/** Failures a different URL or token fixes: these offer "Open settings". `scope_missing` needs a token with tasks.write. */
val SETTINGS_CODES = setOf(NOT_CONFIGURED, "unauthorized", "bad_url", "scope_missing")

/** Builds the MCP client from Settings › Tools › Codeweir and keeps it until the settings change. */
@Service(Service.Level.APP)
class CodeweirService {
    @Volatile
    private var cached: CodeweirApi? = null

    /** Blocks (password safe, then network on first use): call it off the EDT. */
    fun api(): CodeweirApi {
        cached?.let { return it }
        val url = CodeweirSettings.getInstance().mcpUrl
        val token = CodeweirSettings.readToken()
        if (url.isBlank() || token == null) {
            throw CodeweirException("Codeweir is not set up: add the MCP URL and token in Settings › Tools › Codeweir.", NOT_CONFIGURED)
        }
        return client(url, token).also { cached = it }
    }

    fun client(url: String, token: String) = CodeweirApi(McpClient(url.trim(), token.trim(), http, pluginVersion()))

    /** Settings changed: drop the client and tell every open project. */
    fun settingsChanged() {
        cached = null
        for (project in ProjectManager.getInstance().openProjects) {
            project.messageBus.syncPublisher(CodeweirListener.TOPIC).settingsChanged()
        }
    }

    // The IDE's proxy settings and its trusted certificates (a bank's own CA
    // is usually added there), so the plugin connects wherever the IDE does.
    private val http: HttpClient by lazy {
        HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NEVER)
            .sslContext(CertificateManager.getInstance().sslContext)
            .apply { ProxySelector.getDefault()?.let { proxy(it) } }
            .apply { Authenticator.getDefault()?.let { authenticator(it) } }
            .build()
    }

    // The version the build stamps into codeweir.properties (build.gradle.kts), so no
    // internal IDE API is needed for it (PluginManagerCore.getPlugin is internal).
    private fun pluginVersion(): String = runCatching {
        CodeweirService::class.java.getResourceAsStream("/codeweir.properties")?.use { input ->
            java.util.Properties().apply { load(input) }.getProperty("version")
        }
    }.getOrNull()?.takeIf { it.isNotBlank() && !it.contains('$') } ?: "dev"

    companion object {
        const val PLUGIN_ID = "com.codeweir.ide"

        fun getInstance(): CodeweirService = service()
    }
}

/** What happened in Codeweir, per project. */
interface CodeweirListener {
    fun settingsChanged() {}

    /** A task changed on the server (created, delegated, a draft attached): reload it. */
    fun taskChanged(id: Long) {}

    /** A fresh `get_task` arrived; the status bar reuses it instead of asking again. */
    fun taskLoaded(task: TaskDetail) {}

    companion object {
        @Topic.ProjectLevel
        val TOPIC: Topic<CodeweirListener> = Topic.create("Codeweir", CodeweirListener::class.java)
    }
}

private val log = logger<CodeweirService>()

/**
 * Runs [work] on a pooled thread — never the EDT — and hands the result to
 * [done] on the EDT, unless the project is gone by then.
 */
fun <T> Project.inBackground(work: () -> T, done: (Result<T>) -> Unit) {
    val project = this
    ApplicationManager.getApplication().executeOnPooledThread {
        val result = runCatching(work)
        result.exceptionOrNull()?.takeIf { it !is CodeweirException }?.let { log.warn("Codeweir call failed", it) }
        ApplicationManager.getApplication().invokeLater({ done(result) }, ModalityState.any(), Condition<Any?> { project.isDisposed })
    }
}

/** The text a developer reads for a failure: the console's message verbatim, or what broke. */
val Throwable.userMessage: String
    get() = if (this is CodeweirException) message.orEmpty() else "Codeweir failed unexpectedly: ${message ?: javaClass.simpleName}"

fun Project.publishCodeweir(): CodeweirListener = messageBus.syncPublisher(CodeweirListener.TOPIC)
