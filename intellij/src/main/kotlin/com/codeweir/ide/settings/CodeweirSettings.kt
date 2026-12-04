package com.codeweir.ide.settings

import com.intellij.credentialStore.CredentialAttributes
import com.intellij.credentialStore.generateServiceName
import com.intellij.ide.passwordSafe.PasswordSafe
import com.intellij.openapi.components.BaseState
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.SimplePersistentStateComponent
import com.intellij.openapi.components.State
import com.intellij.openapi.components.Storage
import com.intellij.openapi.components.service

/**
 * Settings › Tools › Codeweir. The MCP URL lives in `codeweir.xml`; the token never
 * does: it is kept in the IDE's password safe (the OS keychain by default).
 */
@Service(Service.Level.APP)
@State(name = "CodeweirSettings", storages = [Storage("codeweir.xml")])
class CodeweirSettings : SimplePersistentStateComponent<CodeweirSettings.UrlState>(UrlState()) {

    class UrlState : BaseState() {
        var mcpUrl by string()
    }

    var mcpUrl: String
        get() = state.mcpUrl.orEmpty()
        set(value) {
            state.mcpUrl = value.trim().ifEmpty { null }
        }

    companion object {
        private val tokenKey = CredentialAttributes(generateServiceName("Codeweir", "MCP token"))

        fun getInstance(): CodeweirSettings = service()

        /** Blocks on the password safe: call it off the EDT. */
        fun readToken(): String? = PasswordSafe.instance.getPassword(tokenKey)?.takeIf { it.isNotBlank() }

        fun writeToken(token: String?) = PasswordSafe.instance.setPassword(tokenKey, token?.trim()?.ifEmpty { null })
    }
}
