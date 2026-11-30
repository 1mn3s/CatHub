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
            require(status in 200..299) { data.optString("error", "Servidor respondeu HTTP $status") }
            return data
        } finally { connection.disconnect() }
    }
    fun sync(store: SyncStore, rawUrl: String, password: String): String {
        val base = normalize(rawUrl)
        val handshake = post(base, "/api/sync/handshake", JSONObject().put("password", password)
            .put("deviceId", "android-${UUID.randomUUID()}").put("mode", "standard"))
        require(handshake.optInt("protocol") == 1 && handshake.optString("mode") == "standard") { "Protocolo de sincronização incompatível." }
        val token = handshake.getString("token")
        val outgoing = store.snapshot()
        val pulled = store.apply(post(base, "/api/sync/pull", JSONObject(), token))
        val pushed = post(base, "/api/sync/push", outgoing, token)
        store.apply(post(base, "/api/sync/pull", JSONObject(), token))
        return "${pushed.optInt("applied")} enviada(s), ${pulled.optInt("applied")} recebida(s). ${store.count()} notas no celular."
    }
}
