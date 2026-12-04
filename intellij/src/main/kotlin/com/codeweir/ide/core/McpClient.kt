package com.codeweir.ide.core

import com.google.gson.JsonObject
import com.google.gson.JsonParseException
import com.google.gson.JsonParser
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.concurrent.atomic.AtomicLong

/**
 * Something the developer must read: the console's or the server's message,
 * shown verbatim. [code] is the console's error code (`scope_missing`,
 * `gates_open`, …) when there is one, and [details] the tool's
 * `structuredContent` (extra fields such as `draft` or `findings`).
 */
class CodeweirException(
    message: String,
    val code: String? = null,
    val details: JsonObject? = null,
) : Exception(message)

/** One `tools/call` answer: the text a model would read and the JSON a client reads. */
data class ToolResult(val isError: Boolean, val text: String, val structured: JsonObject?)

/** What `initialize` told us about the server. */
data class ServerInfo(val name: String, val version: String, val protocolVersion: String)

/**
 * A JSON-RPC 2.0 client for the Codeweir MCP server's Streamable HTTP endpoint
 * (CONTRACTS.md §39.1, §128.3).
 *
 * The server is stateless and answers with plain JSON, so every call is one
 * POST carrying the bearer token; there is no session to keep. [initialize]
 * runs once per client and fixes the protocol version sent on later calls.
 * No MCP SDK: the protocol surface used here is four methods.
 */
class McpClient(
    private val url: String,
    private val token: String,
    private val http: HttpClient = defaultHttpClient(),
    private val clientVersion: String = "dev",
    private val timeout: Duration = Duration.ofSeconds(90),
) {
    private val ids = AtomicLong()

    @Volatile
    private var server: ServerInfo? = null

    fun initialize(): ServerInfo {
        server?.let { return it }
        val params = JsonObject().apply {
            addProperty("protocolVersion", PROTOCOL_VERSION)
            add("capabilities", JsonObject())
            add("clientInfo", JsonObject().apply {
                addProperty("name", "codeweir-intellij")
                addProperty("version", clientVersion)
            })
        }
        val result = request("initialize", params)
        val info = result.obj("serverInfo")
        val negotiated = result.str("protocolVersion") ?: PROTOCOL_VERSION
        val answer = ServerInfo(info?.str("name") ?: "MCP server", info?.str("version") ?: "", negotiated)
        server = answer
        // The stateless server needs no handshake; the notification is sent
        // because the protocol asks for it, and its failure changes nothing.
        runCatching { notify("notifications/initialized") }
        return answer
    }

    /** The names of the tools this token may call. */
    fun listTools(): List<String> {
        initialize()
        return request("tools/list", JsonObject()).arr("tools")
            .mapNotNull { (it as? JsonObject)?.str("name") }
    }

    fun callTool(name: String, arguments: JsonObject): ToolResult {
        initialize()
        val params = JsonObject().apply {
            addProperty("name", name)
            add("arguments", arguments)
        }
        val result = request("tools/call", params)
        val text = result.arr("content")
            .mapNotNull { (it as? JsonObject)?.takeIf { c -> c.str("type") == "text" }?.str("text") }
            .joinToString("\n")
        return ToolResult(result.bool("isError") == true, text, result.obj("structuredContent"))
    }

    private fun request(method: String, params: JsonObject): JsonObject {
        val id = ids.incrementAndGet()
        val body = JsonObject().apply {
            addProperty("jsonrpc", "2.0")
            addProperty("id", id)
            addProperty("method", method)
            add("params", params)
        }
        val response = post(body)
        val message = when {
            response.isSse -> sseMessage(response.body, id)
            else -> parseObject(response.body)
        }
        message.obj("error")?.let { error ->
            throw CodeweirException(error.str("message") ?: "The MCP server refused $method.", "rpc_${error.str("code")}")
        }
        return message.obj("result") ?: throw CodeweirException("The MCP server answered $method without a result.")
    }

    private fun notify(method: String) {
        post(JsonObject().apply {
            addProperty("jsonrpc", "2.0")
            addProperty("method", method)
        })
    }

    private class Response(val body: String, val isSse: Boolean)

    private fun post(body: JsonObject): Response {
        val uri = try {
            URI.create(url).also { require(it.scheme == "http" || it.scheme == "https") }
        } catch (e: IllegalArgumentException) {
            throw CodeweirException("The MCP URL \"$url\" is not an http(s) URL.", "bad_url")
        }
        val builder = HttpRequest.newBuilder(uri)
            .timeout(timeout)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json, text/event-stream")
            .header("Authorization", "Bearer $token")
            .POST(HttpRequest.BodyPublishers.ofString(body.toString()))
        server?.let { builder.header("MCP-Protocol-Version", it.protocolVersion) }
        val response = try {
            http.send(builder.build(), HttpResponse.BodyHandlers.ofString())
        } catch (e: IOException) {
            throw CodeweirException("The Codeweir MCP server at $url is unreachable: ${e.message ?: e.javaClass.simpleName}", "unreachable")
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
            throw CodeweirException("The request to the Codeweir MCP server was interrupted.", "interrupted")
        }
        val status = response.statusCode()
        when {
            status == 401 -> throw CodeweirException(
                "The Codeweir MCP server refused the token (HTTP 401). Check it in Settings › Tools › Codeweir.", "unauthorized")
            status in 300..399 -> throw CodeweirException(
                "The MCP URL redirects to ${response.headers().firstValue("Location").orElse("another address")}; put that URL in Settings › Tools › Codeweir.",
                "redirect")
            status !in 200..299 -> throw CodeweirException(
                "The Codeweir MCP server answered HTTP $status: ${response.body().trim().take(300)}", "http_$status")
        }
        val type = response.headers().firstValue("Content-Type").orElse("")
        return Response(response.body(), type.startsWith("text/event-stream"))
    }

    /** A server may answer a POST with an SSE stream; the answer is the event whose `id` is ours. */
    private fun sseMessage(stream: String, id: Long): JsonObject {
        val events = stream.replace("\r\n", "\n").split("\n\n")
        for (event in events) {
            val data = event.lines().filter { it.startsWith("data:") }.joinToString("\n") { it.removePrefix("data:").trim() }
            if (data.isBlank()) continue
            val message = runCatching { parseObject(data) }.getOrNull() ?: continue
            if (message.long("id") == id) return message
        }
        throw CodeweirException("The MCP server's event stream carried no answer.")
    }

    private fun parseObject(text: String): JsonObject = try {
        JsonParser.parseString(text) as? JsonObject
    } catch (e: JsonParseException) {
        null
    } ?: throw CodeweirException("The MCP server answered something that is not JSON: ${text.trim().take(200)}")

    companion object {
        /** The first revision with `structuredContent`; the Codeweir server supports it. */
        const val PROTOCOL_VERSION = "2025-06-18"

        fun defaultHttpClient(): HttpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build()
    }
}
