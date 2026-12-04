package com.codeweir.ide.core

import com.google.gson.JsonElement
import com.google.gson.JsonObject

// Null-tolerant readers over Gson's tree. The console's answers use JSON null
// freely (§127.3); a missing key and a null read the same.

internal fun JsonObject.value(key: String): JsonElement? = get(key)?.takeUnless { it.isJsonNull }

internal fun JsonObject.str(key: String): String? =
    value(key)?.let { if (it.isJsonPrimitive) it.asString else it.toString() }

/** [str], with a blank string read as absent: for free text that is shown or quoted. */
internal fun JsonObject.text(key: String): String? = str(key)?.takeIf { it.isNotBlank() }

internal fun JsonObject.long(key: String): Long? =
    value(key)?.takeIf { it.isJsonPrimitive }?.let { runCatching { it.asLong }.getOrNull() }

internal fun JsonObject.int(key: String): Int? = long(key)?.toInt()

internal fun JsonObject.double(key: String): Double? =
    value(key)?.takeIf { it.isJsonPrimitive }?.let { runCatching { it.asDouble }.getOrNull() }

internal fun JsonObject.bool(key: String): Boolean? =
    value(key)?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isBoolean }?.asBoolean

internal fun JsonObject.obj(key: String): JsonObject? = value(key) as? JsonObject

internal fun JsonObject.arr(key: String): List<JsonElement> = value(key)?.takeIf { it.isJsonArray }?.asJsonArray?.toList().orEmpty()

internal fun JsonObject.objects(key: String): List<JsonObject> = arr(key).filterIsInstance<JsonObject>()

internal fun JsonObject.strings(key: String): List<String> =
    arr(key).filter { it.isJsonPrimitive }.map { it.asString }
