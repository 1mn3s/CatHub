package com.cathub.mobile.sync

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URI
import java.util.UUID
import java.io.ByteArrayOutputStream

/** Manual exchange lets the phone transfer its copy incrementally or to a replacement server. */
object SyncClient {
    private const val BATCH_SIZE = 50

    fun normalize(raw: String): String {
        val url = URI(if (raw.trim().contains("://")) raw.trim() else "http://${raw.trim()}")
        require(url.scheme in setOf("http", "https") && !url.host.isNullOrBlank() &&
            url.rawUserInfo == null && url.rawQuery == null && url.rawFragment == null &&
            url.path.orEmpty() in setOf("", "/")) { "Informe apenas http(s)://servidor:porta." }
        val port = if (url.port >= 0) url.port else if (url.scheme == "http") 8787 else 443
        return URI(url.scheme, null, url.host, port, null, null, null).toString()
    }
    private class HttpError(val status: Int, message: String) : IllegalArgumentException(message)
    private fun post(base: String, path: String, body: JSONObject, token: String? = null): JSONObject {
        val connection = URI(base + path).toURL().openConnection() as HttpURLConnection
        try {
            connection.requestMethod = "POST"
            connection.connectTimeout = 15_000; connection.readTimeout = 60_000
            connection.instanceFollowRedirects = false
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            val bytes = body.toString().toByteArray(Charsets.UTF_8)
            connection.setFixedLengthStreamingMode(bytes.size)
            connection.outputStream.use { it.write(bytes) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val data = stream?.use {
                val response = ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    val count = it.read(buffer)
                    if (count < 0) break
                    require(response.size() + count <= 46 * 1024 * 1024) { "Resposta excede 46 MB." }
                    response.write(buffer, 0, count)
                }
                JSONObject(response.toString("UTF-8"))
            } ?: JSONObject()
            if (status !in 200..299) throw HttpError(status, data.optString("error", "Servidor respondeu HTTP $status"))
            return data
        } finally { connection.disconnect() }
    }

    fun sync(store: SyncStore, rawUrl: String, password: String): String {
        val base = normalize(rawUrl)
        val deviceId = "android-${UUID.randomUUID()}"
        val useVault = store.hasVaultItems()
        var mode = if (useVault) "e2e" else "standard"
        var handshake = try {
            post(
                base,
                "/api/sync/handshake",
                JSONObject()
                    .put("password", password)
                    .put("deviceId", deviceId)
                    .put("mode", mode)
                    .put("vaultProtocol", if (mode == "e2e") 1 else 0)
            )
        } catch (err: HttpError) {
            if (!useVault && err.status == 409) {
                mode = "e2e"
                post(
                    base,
                    "/api/sync/handshake",
                    JSONObject()
                        .put("password", password)
                        .put("deviceId", deviceId)
                        .put("mode", "e2e")
                        .put("vaultProtocol", 1)
                )
            } else {
                throw err
            }
        }
        if (mode == "standard" && handshake.optBoolean("vaultRequired", false)) {
            mode = "e2e"
            handshake = post(
                base,
                "/api/sync/handshake",
                JSONObject()
                    .put("password", password)
                    .put("deviceId", deviceId)
                    .put("mode", "e2e")
                    .put("vaultProtocol", 1)
            )
        }
        require(handshake.optInt("protocol") == 1 && handshake.optString("mode") == mode) {
            "Protocolo de sincronização incompatível."
        }
        if (mode == "e2e" && store.requiresVault()) {
            require(handshake.optInt("vaultProtocol") == 1) {
                "Atualize o servidor remoto para sincronizar as notas do cofre."
            }
        }
        val token = handshake.getString("token")
        val supportsSeq = handshake.optBoolean("supportsSeqCursor", false)

        if (mode == "e2e") {
            val outgoingItems = store.vaultSnapshot().optJSONArray("vaultItems") ?: JSONArray()
            var totalPulled = 0
            if (supportsSeq) {
                var afterSeq = 0L
                for (guard in 0 until 500) {
                    val res = post(base, "/api/sync/pull", JSONObject().put("afterSeq", afterSeq).put("limit", 100), token)
                    totalPulled += store.applyVault(res, 1).optInt("applied")
                    afterSeq = res.optLong("nextSeq", afterSeq)
                    if (!res.optBoolean("hasMore", false)) break
                }
            } else {
                totalPulled += store.applyVault(post(base, "/api/sync/pull", JSONObject(), token), 1).optInt("applied")
            }
            var totalPushed = 0
            var offset = 0
            while (offset < outgoingItems.length()) {
                val batch = JSONArray()
                val end = minOf(offset + BATCH_SIZE, outgoingItems.length())
                for (i in offset until end) batch.put(outgoingItems.getJSONObject(i))
                val res = post(base, "/api/sync/push", JSONObject().put("vaultItems", batch), token)
                totalPushed += res.optInt("applied")
                offset = end
            }
            return "$totalPushed enviada(s), $totalPulled recebida(s) (E2E). ${store.count()} notas no celular."
        } else {
            val outgoing = store.snapshot()
            val outPages = outgoing.optJSONArray("pages") ?: JSONArray()
            val outTombs = outgoing.optJSONArray("tombstones") ?: JSONArray()
            val outMeta = outgoing.optJSONObject("libraryMeta") ?: JSONObject()

            var totalPulled = 0
            if (supportsSeq) {
                var afterSeq = 0L
                for (guard in 0 until 500) {
                    val res = post(base, "/api/sync/pull", JSONObject().put("afterSeq", afterSeq).put("limit", 100), token)
                    totalPulled += store.apply(res).optInt("applied")
                    afterSeq = res.optLong("nextSeq", afterSeq)
                    if (!res.optBoolean("hasMore", false)) break
                }
            } else {
                totalPulled += store.apply(post(base, "/api/sync/pull", JSONObject(), token)).optInt("applied")
            }

            var totalPushed = 0
            var offset = 0
            do {
                val batchPages = JSONArray()
                val batchMeta = JSONObject()
                val end = minOf(offset + BATCH_SIZE, outPages.length())
                for (i in offset until end) {
                    val page = outPages.getJSONObject(i)
                    batchPages.put(page)
                    val id = page.optString("id")
                    if (id.isNotEmpty() && outMeta.has(id)) batchMeta.put(id, outMeta.get(id))
                }
                val isLast = end >= outPages.length()
                val payload = JSONObject()
                    .put("pages", batchPages)
                    .put("tombstones", if (isLast) outTombs else JSONArray())
                    .put("libraryMeta", batchMeta)
                if (batchPages.length() > 0 || (isLast && outTombs.length() > 0)) {
                    val res = post(base, "/api/sync/push", payload, token)
                    totalPushed += res.optInt("applied")
                }
                offset = end
            } while (offset < outPages.length())

            return "$totalPushed enviada(s), $totalPulled recebida(s). ${store.count()} notas no celular."
        }
    }
}
