package com.cathub.mobile.sync

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URI
import java.util.UUID
import java.io.ByteArrayOutputStream

/** Manual full exchange also lets the phone transfer its copy to a replacement server. */
object SyncClient {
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
            connection.connectTimeout = 15_000; connection.readTimeout = 30_000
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
        require(handshake.optInt("protocol") == 1 && handshake.optString("mode") == mode) { "Protocolo de sincronização incompatível." }
        if (mode == "e2e" && store.requiresVault()) {
            require(handshake.optInt("vaultProtocol") == 1) { "Atualize o servidor remoto para sincronizar as notas do cofre." }
        }
        val token = handshake.getString("token")
        return if (mode == "e2e") {
            val outgoing = store.vaultSnapshot()
            val pulled = store.applyVault(post(base, "/api/sync/pull", JSONObject(), token), 1)
            val pushed = post(base, "/api/sync/push", outgoing, token)
            store.applyVault(post(base, "/api/sync/pull", JSONObject(), token), 1)
            "${pushed.optInt("applied")} enviada(s), ${pulled.optInt("applied")} recebida(s) (E2E). ${store.count()} notas no celular."
        } else {
            val outgoing = store.snapshot()
            val pulled = store.apply(post(base, "/api/sync/pull", JSONObject(), token))
            val pushed = post(base, "/api/sync/push", outgoing, token)
            store.apply(post(base, "/api/sync/pull", JSONObject(), token))
            "${pushed.optInt("applied")} enviada(s), ${pulled.optInt("applied")} recebida(s). ${store.count()} notas no celular."
        }
    }
}
