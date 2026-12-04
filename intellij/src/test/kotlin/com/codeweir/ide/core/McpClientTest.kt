package com.codeweir.ide.core

import com.google.gson.JsonObject
import com.sun.net.httpserver.HttpServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.util.concurrent.CopyOnWriteArrayList

/** The JSON-RPC client against a fake of the stateless MCP endpoint (mcp/internal/server, JSONResponse). */
class McpClientTest {
    private class Seen(val method: String, val headers: Map<String, String>, val body: JsonObject)

    private lateinit var server: HttpServer
    private val seen = CopyOnWriteArrayList<Seen>()

    /** What the fake answers to `tools/call`, by tool name: (content type, body) or an HTTP status. */
    private val toolAnswers = mutableMapOf<String, (Long) -> Pair<String, String>>()

    private val url get() = "http://127.0.0.1:${server.address.port}/mcp"

    @Before
    fun start() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/mcp") { ex ->
            val body = Fixtures.json(ex.requestBody.readAllBytes().decodeToString())
            val headers = ex.requestHeaders.mapValues { it.value.joinToString(",") }.mapKeys { it.key.lowercase() }
            val method = body.str("method").orEmpty()
            seen += Seen(method, headers, body)
            val id = body.long("id") ?: 0
            val (status, type, answer) = when {
                headers["authorization"] != "Bearer nxm_test" -> Triple(401, "text/plain", "invalid token")
                method == "notifications/initialized" -> Triple(202, "", "")
                method == "initialize" -> Triple(200, "application/json", rpc(id, """
                    {"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"codeweir-knowledge","version":"1.7.0"}}"""))
                method == "tools/list" -> Triple(200, "application/json", rpc(id, """
                    {"tools":[{"name":"list_tasks"},{"name":"get_task"},{"name":"create_task"}]}"""))
                method == "tools/call" -> {
                    val tool = body.obj("params")?.str("name").orEmpty()
                    val (t, b) = toolAnswers[tool]?.invoke(id) ?: ("application/json" to """{"jsonrpc":"2.0","id":$id,"error":{"code":-32602,"message":"unknown tool \"$tool\""}}""")
                    Triple(200, t, b)
                }
                else -> Triple(400, "text/plain", "bad request")
            }
            if (type.isNotEmpty()) ex.responseHeaders.add("Content-Type", type)
            val bytes = answer.toByteArray()
            ex.sendResponseHeaders(status, if (bytes.isEmpty()) -1 else bytes.size.toLong())
            ex.responseBody.use { if (bytes.isNotEmpty()) it.write(bytes) }
        }
        server.start()
    }

    @After
    fun stop() = server.stop(0)

    private fun rpc(id: Long, result: String) = """{"jsonrpc":"2.0","id":$id,"result":$result}"""

    private fun toolResult(id: Long, isError: Boolean, text: String, structured: String) =
        rpc(id, """{"content":[{"type":"text","text":${com.google.gson.JsonPrimitive(text)}}],"structuredContent":$structured,"isError":$isError}""")

    private fun api(token: String = "nxm_test") = CodeweirApi(McpClient(url, token, clientVersion = "test"))

    @Test
    fun `initialize comes first, then tools-call with the token, both Accept types and the negotiated version`() {
        toolAnswers["get_task"] = { id -> "application/json" to toolResult(id, false, "# Partial refunds", Fixtures.GET_TASK) }

        val task = api().getTask(482)

        assertEquals(482L, task.id)
        assertEquals(listOf("initialize", "notifications/initialized", "tools/call"), seen.map { it.method })
        for (request in seen) {
            assertEquals("Bearer nxm_test", request.headers["authorization"])
            assertTrue(request.headers["accept"]!!.contains("application/json"))
            assertTrue(request.headers["accept"]!!.contains("text/event-stream"))
            assertTrue(request.headers["content-type"]!!.startsWith("application/json"))
        }
        val init = seen[0].body.obj("params")!!
        assertEquals("2025-06-18", init.str("protocolVersion"))
        assertEquals("codeweir-intellij", init.obj("clientInfo")?.str("name"))
        assertNull(seen[0].headers["mcp-protocol-version"])
        assertEquals("2025-06-18", seen[2].headers["mcp-protocol-version"])
        val call = seen[2].body.obj("params")!!
        assertEquals("get_task", call.str("name"))
        assertEquals(482L, call.obj("arguments")?.long("task"))
    }

    @Test
    fun `initialize runs once per client`() {
        toolAnswers["list_tasks"] = { id -> "application/json" to toolResult(id, false, "", Fixtures.LIST_TASKS) }
        val api = api()

        api.listTasks("payments-api", TaskFilter.NEEDS_DRAFT)
        api.listTasks(null, TaskFilter.OPEN, limit = 5)

        assertEquals(1, seen.count { it.method == "initialize" })
        val calls = seen.filter { it.method == "tools/call" }.map { it.body.obj("params")!!.obj("arguments")!! }
        assertEquals("payments-api", calls[0].str("project"))
        assertEquals("needs_draft", calls[0].str("state"))
        assertNull(calls[1].str("project"))
        assertEquals(5, calls[1].int("limit"))
    }

    @Test
    fun `tools-list gives the tool count for Test connection`() {
        assertEquals(3, api().toolNames().size)
        assertEquals("codeweir-knowledge", api().server().name)
    }

    @Test
    fun `an isError result carries the console's message verbatim and its code`() {
        val message = "ai-coder writes the draft automatically when BA story review is decided."
        toolAnswers["delegate_task"] = { id ->
            "application/json" to toolResult(id, true, message,
                """{"error":"gates_open","waiting_on":{"gate":2,"name":"BA story review","holders":["Aysel K."]}}""")
        }

        val error = expectFailure { api().delegateTask(482, "  use the new ledger  ") }

        assertEquals(message, error.message)
        assertEquals("gates_open", error.code)
        assertEquals(2, error.details?.obj("waiting_on")?.int("gate"))
        val args = seen.last().body.obj("params")!!.obj("arguments")!!
        assertEquals("use the new ledger", args.str("note"))
    }

    @Test
    fun `scope_missing is an error the developer can act on`() {
        val message = "Your Codeweir token can read but not change tasks. An admin can issue you a token with " +
            "“Create tasks and attach drafts” on the Users page."
        toolAnswers["create_task"] = { id ->
            "application/json" to toolResult(id, true, message, """{"error":"scope_missing","scope":"tasks.write"}""")
        }

        val error = expectFailure { api().createTask("payments-api", "Partial refunds") }

        assertEquals(message, error.message)
        assertEquals("scope_missing", error.code)
        assertEquals("tasks.write", error.details?.str("scope"))
    }

    @Test
    fun `an event-stream answer is read too`() {
        toolAnswers["attach_draft"] = { id ->
            val result = rpc(id, """{"content":[],"structuredContent":{"result":"opened","mr_iid":12,"next":"G5 Code review (human) is waiting on Tural H. in the console."},"isError":false}""")
            "text/event-stream" to "event: message\ndata: $result\n\n"
        }

        val attached = api().attachDraft(482, "codeweir/482-partial-refunds")

        assertEquals("opened", attached.result)
        assertEquals(12L, attached.mrIid)
        val args = seen.last().body.obj("params")!!.obj("arguments")!!
        assertEquals("codeweir/482-partial-refunds", args.str("branch"))
    }

    @Test
    fun `a JSON-RPC error is reported with its message`() {
        val error = expectFailure { api().getTask(1) }
        assertEquals("unknown tool \"get_task\"", error.message)
        assertEquals("rpc_-32602", error.code)
    }

    @Test
    fun `a refused token is a 401 the settings page explains`() {
        val error = expectFailure { api(token = "nxm_wrong").getTask(1) }
        assertEquals("unauthorized", error.code)
        assertTrue(error.message!!.contains("Settings › Tools › Codeweir"))
    }

    @Test
    fun `an unreachable server says so`() {
        val port = ServerSocket(0).use { it.localPort }
        val error = expectFailure { CodeweirApi(McpClient("http://127.0.0.1:$port/mcp", "nxm_test")).getTask(1) }
        assertEquals("unreachable", error.code)
    }

    @Test
    fun `a URL that is not http is refused before any request`() {
        val error = expectFailure { CodeweirApi(McpClient("mcp.example/mcp", "nxm_test")).getTask(1) }
        assertEquals("bad_url", error.code)
        assertFalse(seen.isNotEmpty())
    }

    private fun expectFailure(block: () -> Unit): CodeweirException {
        try {
            block()
        } catch (e: CodeweirException) {
            return e
        }
        fail("expected a CodeweirException")
        throw AssertionError()
    }
}
