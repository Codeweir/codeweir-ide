package com.codeweir.ide.core

import com.google.gson.JsonObject

/**
 * The six task tools of §127.5, typed. Every method blocks on the network:
 * call it off the EDT.
 *
 * A tool answer with `isError` becomes a [CodeweirException] whose message is the
 * tool's text — the console's `message`, verbatim — and whose code is
 * `structuredContent.error` (`scope_missing`, `gates_open`, `draft_open`, …).
 */
class CodeweirApi(private val mcp: McpClient) {

    fun server(): ServerInfo = mcp.initialize()

    fun toolNames(): List<String> = mcp.listTools()

    fun listTasks(project: String?, filter: TaskFilter, limit: Int? = null): TaskList =
        Decode.taskList(call("list_tasks", JsonObject().apply {
            project?.let { addProperty("project", it) }
            addProperty("state", filter.wire)
            limit?.let { addProperty("limit", it) }
        }))

    fun getTask(id: Long): TaskDetail =
        Decode.taskDetail(call("get_task", JsonObject().apply { addProperty("task", id) }))

    fun createTask(project: String, request: String): CreatedTask =
        Decode.created(call("create_task", JsonObject().apply {
            addProperty("project", project)
            addProperty("request", request)
        }))

    fun delegateTask(id: Long, note: String?): Delegated =
        Decode.delegated(call("delegate_task", JsonObject().apply {
            addProperty("task", id)
            note?.takeIf { it.isNotBlank() }?.let { addProperty("note", it.trim()) }
        }))

    fun attachDraft(id: Long, branch: String): Attached =
        Decode.attached(call("attach_draft", JsonObject().apply {
            addProperty("task", id)
            addProperty("branch", branch)
        }))

    private fun call(tool: String, arguments: JsonObject): JsonObject {
        val result = mcp.callTool(tool, arguments)
        val structured = result.structured
        if (result.isError) {
            val message = result.text.ifBlank { structured?.str("message") ?: structured?.str("error") ?: "$tool failed." }
            throw CodeweirException(message, structured?.str("error"), structured)
        }
        return structured ?: throw CodeweirException(
            "The Codeweir MCP server answered $tool without structured content. It may predate the task tools (Wave 105).")
    }
}
