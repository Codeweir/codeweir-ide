package com.codeweir.ide.ui

import com.intellij.openapi.actionSystem.DataKey
import com.intellij.openapi.util.IconLoader
import com.codeweir.ide.core.TaskDetail

object CodeweirIcons {
    /** 13×13, the tool window stripe; `codeweir_dark.svg` is picked up for dark themes. */
    @JvmField
    val ToolWindow = IconLoader.getIcon("/icons/codeweir.svg", CodeweirIcons::class.java)

    /** 16×16, for actions and the status bar. */
    @JvmField
    val Logo = IconLoader.getIcon("/icons/codeweir16.svg", CodeweirIcons::class.java)
}

object CodeweirKeys {
    /** The task shown in the detail pane, for the task actions. */
    val TASK: DataKey<TaskDetail> = DataKey.create("Codeweir.Task")

    /** The tool window's panel, for Refresh and New task. */
    val PANEL: DataKey<TaskPanel> = DataKey.create("Codeweir.Panel")
}
