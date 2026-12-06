package com.cathub.mobile.sync

import fi.iki.elonen.NanoHTTPD
import org.json.JSONObject
import java.security.SecureRandom
import android.util.Base64
import java.time.Instant

/** Only the existing CatHub sync protocol is exposed; no WebView or management endpoints. */
class SyncHttpServer(
    host: String, port: Int, private val store: SyncStore,
    private val password: SyncPassword, private val onSync: (String) -> Unit = {}
) : NanoHTTPD(host, port) {
    private data class TokenSession(val mode: String, val vaultProtocol: Int, val expiresAt: Long)
    private val tokens = mutableMapOf<String, TokenSession>()
    private var failures = 0
    private var failureWindow = 0L

    @Synchronized override fun serve(session: IHTTPSession): Response {
        fun reply(status: Response.Status, value: JSONObject) = newFixedLengthResponse(status, "application/json; charset=utf-8", value.toString())
        fun error(status: Response.Status, message: String) = reply(status, JSONObject().put("error", message))
        fun vaultRequiredError() = reply(
            Response.Status.CONFLICT,
            JSONObject()
                .put("error", "Estas notas usam um cofre. Atualize o aplicativo e ative o cofre local com a mesma senha mestra antes de sincronizar.")
                .put("vaultSetupRequired", true)
        )
        try {
            // Native clients have no Origin. Refuse browser requests to this private API.
            if (session.headers.containsKey("origin")) return error(Response.Status.FORBIDDEN, "Use o cliente de sincronização CatHub.")
            if (session.uri == "/api/health" && session.method == Method.GET) {
                return reply(Response.Status.OK, JSONObject().put("ok", true).put("version", com.cathub.mobile.BuildConfig.CATHUB_VERSION).put("service", "notes-sync"))
            }
            if (session.uri !in setOf("/api/sync/handshake", "/api/sync/pull", "/api/sync/push")) return error(Response.Status.NOT_FOUND, "Rota não encontrada.")
            if (session.method != Method.POST) return error(Response.Status.METHOD_NOT_ALLOWED, "Use POST.")
            val now = System.currentTimeMillis()
            tokens.entries.removeAll { it.value.expiresAt <= now }
            var activeSession: TokenSession? = null
            if (session.uri != "/api/sync/handshake") {
                val token = session.headers["authorization"]?.removePrefix("Bearer ") ?: ""
                activeSession = tokens[token]
                    ?: return error(Response.Status.UNAUTHORIZED, "Token inválido ou expirado.")
            } else {
                if (now - failureWindow >= 900_000) { failures = 0; failureWindow = now }
                if (failures >= 30) return error(Response.Status.TOO_MANY_REQUESTS, "Aguarde 15 minutos para tentar novamente.")
            }
            val max = if (session.uri == "/api/sync/push") 45 * 1024 * 1024 else 2 * 1024 * 1024
            val length = session.headers["content-length"]?.toIntOrNull()
                ?: return error(Response.Status.BAD_REQUEST, "Content-Length obrigatório.")
            if (length !in 1..max) return error(Response.Status.PAYLOAD_TOO_LARGE, "Payload muito grande.")
            val bytes = ByteArray(length)
            var offset = 0
            while (offset < length) {
                val read = session.inputStream.read(bytes, offset, length - offset)
                if (read < 0) return error(Response.Status.BAD_REQUEST, "Corpo incompleto.")
                offset += read
            }
            val body = JSONObject(String(bytes, Charsets.UTF_8))
            return when (session.uri) {
                "/api/sync/handshake" -> {
                    if (!password.verify(body.optString("password"))) {
                        failures++
                        error(Response.Status.UNAUTHORIZED, "Senha de sincronização incorreta.")
                    } else {
                        val mode = if (body.optString("mode", "standard") == "e2e") "e2e" else "standard"
                        val vaultProtocol = body.optInt("vaultProtocol", 0)
                        val vaultRequired = store.requiresVault()
                        if (vaultRequired && (mode != "e2e" || vaultProtocol != 1)) {
                            vaultRequiredError()
                        } else {
                            if (tokens.size >= 200) tokens.clear()
                            val token = Base64.encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) }, Base64.NO_WRAP or Base64.URL_SAFE)
                            tokens[token] = TokenSession(mode, vaultProtocol, now + 900_000)
                            reply(
                                Response.Status.OK,
                                JSONObject()
                                    .put("ok", true)
                                    .put("protocol", 1)
                                    .put("vaultProtocol", 1)
                                    .put("vaultRequired", vaultRequired)
                                    .put("mode", mode)
                                    .put("token", token)
                                    .put("serverTime", Instant.now().toString())
                            )
                        }
                    }
                }
                "/api/sync/pull" -> {
                    val tokenSession = activeSession!!
                    if (store.requiresVault() && (tokenSession.mode != "e2e" || tokenSession.vaultProtocol != 1)) {
                        vaultRequiredError()
                    } else if (tokenSession.mode == "e2e") {
                        reply(Response.Status.OK, store.vaultSnapshot())
                    } else {
                        reply(Response.Status.OK, store.snapshot())
                    }
                }
                else -> {
                    val tokenSession = activeSession!!
                    if (store.requiresVault() && (tokenSession.mode != "e2e" || tokenSession.vaultProtocol != 1)) {
                        vaultRequiredError()
                    } else if (tokenSession.mode == "e2e") {
                        val result = store.applyVault(body, tokenSession.vaultProtocol)
                        onSync("${store.count()} notas (E2E) · última sincronização: ${Instant.now()}")
                        reply(Response.Status.OK, result)
                    } else {
                        val result = store.apply(body)
                        onSync("${store.count()} notas · última sincronização: ${Instant.now()}")
                        reply(Response.Status.OK, result)
                    }
                }
            }
        } catch (e: IllegalStateException) {
            return error(Response.Status.CONFLICT, e.message ?: "Conflito de protocolo.")
        } catch (e: IllegalArgumentException) {
            return error(Response.Status.BAD_REQUEST, e.message ?: "Dados inválidos.")
        } catch (e: org.json.JSONException) {
            return error(Response.Status.BAD_REQUEST, "JSON inválido ou incompleto.")
        } catch (_: Exception) {
            return error(Response.Status.INTERNAL_ERROR, "Não foi possível concluir a sincronização. Tente novamente.")
        }
    }
}
