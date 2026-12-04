package com.codeweir.ide.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ExecutableLookupTest {
    private fun exists(vararg paths: String): (File) -> Boolean = { f -> f.path in paths.toSet() }

    @Test
    fun `finds the first directory on PATH that holds the command`() {
        val found = ExecutableLookup.find("claude", "/usr/bin:/opt/homebrew/bin:/home/a/.local/bin", false,
            isExecutable = exists("/opt/homebrew/bin/claude", "/home/a/.local/bin/claude"))
        assertEquals("/opt/homebrew/bin/claude", found?.path)
    }

    @Test
    fun `none, empty PATH, blank name`() {
        assertNull(ExecutableLookup.find("claude", "/usr/bin:/bin", false, isExecutable = exists()))
        assertNull(ExecutableLookup.find("claude", "", false, isExecutable = exists("/claude")))
        assertNull(ExecutableLookup.find("claude", null, false, isExecutable = exists("/claude")))
        assertNull(ExecutableLookup.find(" ", "/usr/bin", false, isExecutable = exists("/usr/bin/ ")))
    }

    @Test
    fun `Windows tries PATHEXT and the semicolon separator`() {
        val sep = File.separator
        val dir = "C:${sep}Users${sep}a${sep}AppData${sep}Roaming${sep}npm"
        val found = ExecutableLookup.find("claude", "C:${sep}Windows;\"$dir\"", true, ".COM;.EXE;.BAT;.CMD",
            isExecutable = exists(File(dir, "claude.cmd").path))
        assertEquals(File(dir, "claude.cmd").path, found?.path)
    }

    @Test
    fun `a real lookup on this machine finds sh and not a made-up name`() {
        if (System.getProperty("os.name").lowercase().startsWith("windows")) return
        val path = System.getenv("PATH")
        assertEquals(true, ExecutableLookup.find("sh", path, false) != null)
        assertNull(ExecutableLookup.find("codeweir-no-such-command-4f2a", path, false))
    }
}
