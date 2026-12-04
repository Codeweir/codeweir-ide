package com.codeweir.ide.core

/**
 * The task a branch name refers to (§128.4).
 *
 * The console's rule for linking a merge request to a task (§87.7,
 * `reviewLinkRE` in intent-console/internal/store/conversation.go), verbatim:
 * `#482`, `nx-482`, `feature-482` or `task-482`, not glued to a preceding
 * letter or digit; plus this plugin's own `codeweir/482-…`. The leftmost
 * match with an id above zero wins.
 */
object BranchTask {
    private val rule = Regex("""(?i)(?:^|[^a-z0-9])(?:(?:#|nx-|feature-|task-)(\d{1,9})\b|codeweir/(\d{1,9})-)""")

    fun taskId(branch: String?): Long? {
        if (branch.isNullOrBlank()) return null
        return rule.findAll(branch)
            .mapNotNull { m -> m.groupValues[1].ifEmpty { m.groupValues[2] }.toLongOrNull() }
            .firstOrNull { it > 0 }
    }
}
