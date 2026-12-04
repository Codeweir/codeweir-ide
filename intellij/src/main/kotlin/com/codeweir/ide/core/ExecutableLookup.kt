package com.codeweir.ide.core

import java.io.File

/**
 * Whether a command is on PATH, without the IDE's own lookup
 * (`PathEnvironmentVariableUtil.findExecutableInPathOnAnyOS` is scheduled for
 * removal, JetBrains Plugin Verifier on 2026.3). Plain JVM, so it is tested here.
 *
 * On Windows a bare name is also tried with each PATHEXT extension
 * (`claude.cmd` from npm, `claude.exe` from the installer).
 */
object ExecutableLookup {
    fun find(name: String, path: String?, windows: Boolean, pathExt: String? = null, isExecutable: (File) -> Boolean = ::runnable): File? {
        if (name.isBlank() || path.isNullOrBlank()) return null
        val separator = if (windows) ";" else ":"
        val extensions = if (windows) listOf("") + (pathExt ?: ".COM;.EXE;.BAT;.CMD").split(';').filter { it.isNotBlank() }.map { it.lowercase() } else listOf("")
        for (dir in path.split(separator)) {
            if (dir.isBlank()) continue
            for (ext in extensions) {
                val candidate = File(dir.trim().trim('"'), name + ext)
                if (isExecutable(candidate)) return candidate
            }
        }
        return null
    }

    private fun runnable(f: File) = f.isFile && f.canExecute()
}
