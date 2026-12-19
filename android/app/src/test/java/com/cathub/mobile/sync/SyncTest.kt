package com.cathub.mobile.sync

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.net.HttpURLConnection
import java.net.ServerSocket
import java.net.URL
import java.util.UUID
import java.io.File
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
class SyncTest {
    private val context: android.app.Application get() = RuntimeEnvironment.getApplication()
    private fun store() = SyncStore(context, "test-${UUID.randomUUID()}.db")
    private fun page(stamp: String = "2026-11-30T10:00:00.000Z", title: String = "Nota") = JSONObject()
        .put("id", "note-1234").put("title", title).put("parentId", JSONObject.NULL)
        .put("content", JSONObject().put("type", "doc").put("content", JSONArray()))
        .put("tags", JSONArray()).put("pinned", false)
        .put("createdAt", "2026-11-30T10:00:00.000Z").put("updatedAt", stamp)
    private fun delta(page: JSONObject) = JSONObject().put("pages", JSONArray().put(page))

    @Test fun persistenceConflictsDeletionsAndStaleResurrection() {
        val name = "persist-${UUID.randomUUID()}.db"
        SyncStore(context, name).use { it.apply(delta(page())) }
        SyncStore(context, name).use {
            assertEquals(1, it.count())
            it.apply(delta(page("2026-11-30T11:00:00.000Z", "Alterada")))
            assertEquals(1, it.backup().getJSONArray("revisions").length())
            val tomb = JSONObject().put("entityType", "page").put("entityId", "note-1234").put("deletedAt", "2026-11-30T12:00:00.000Z")
            it.apply(JSONObject().put("tombstones", JSONArray().put(tomb)))
            it.apply(delta(page()))
            assertEquals(0, it.count())
            assertEquals(1, it.snapshot().getJSONArray("tombstones").length())
            it.apply(delta(page("2026-11-30T13:00:00.000Z", "Restaurada")))
            assertEquals(1, it.count())
            assertEquals(0, it.snapshot().getJSONArray("tombstones").length())
        }
    }
    @Test fun invalidBatchRollsBackAndRepeatDoesNotCreateConflict() {
        store().use {
            it.apply(delta(page()))
            it.apply(delta(page()))
            assertEquals(0, it.backup().getJSONArray("revisions").length())
            try {
                it.apply(JSONObject().put("pages", JSONArray().put(page("2026-11-30T11:00:00Z", "Changed"))
                    .put(page().put("id", "../../escape"))))
                fail("Invalid batch accepted")
            } catch (_: IllegalArgumentException) { }
            assertEquals("Nota", it.snapshot().getJSONArray("pages").getJSONObject(0).getString("title"))
            assertEquals(0, it.backup().getJSONArray("revisions").length())
        }
    }
    @Test fun attachmentsAreRejectedAndFolderMetadataSurvivesExchange() {
        store().use { source -> store().use { target ->
            val image = JSONObject().put("id", "image-1234").put("mime", "image/png")
                .put("originalName", "image.png").put("base64", "iVBORw0KGgo=").put("createdAt", "2026-11-30T10:00:00Z")
            val meta = JSONObject().put("kind", "folder").put("icon", "📚")
            try {
                source.apply(delta(page()).put("uploads", JSONArray().put(image)))
                fail("Image accepted by notes-only sync")
            } catch (_: IllegalArgumentException) { }
            assertEquals(0, source.count())
            source.apply(delta(page()).put("libraryMeta", JSONObject().put("note-1234", meta)))
            target.apply(source.snapshot())
            assertEquals(0, target.snapshot().getJSONArray("uploads").length())
            assertEquals(0, target.snapshot().getJSONArray("assets").length())
            assertEquals("folder", target.snapshot().getJSONObject("libraryMeta").getJSONObject("note-1234").getString("kind"))
        } }
    }
    @Test fun legacyEncryptedAttachmentsStayLocalAndNewOnesAreRejected() {
        store().use { relay ->
            for (kind in listOf("upload", "asset")) {
                val item = JSONObject().put("entityType", kind).put("entityId", "legacy-$kind")
                    .put("ciphertextJson", "binary").put("updatedAt", "2026-12-01T10:00:00Z")
                relay.writableDatabase.execSQL("INSERT INTO items(kind,id,payload) VALUES(?,?,?)",
                    arrayOf("vault:$kind", "legacy-$kind", item.toString()))
                try {
                    relay.applyVault(JSONObject().put("vaultItems", JSONArray().put(item)), 1)
                    fail("Encrypted attachment accepted")
                } catch (_: IllegalArgumentException) { }
            }
            assertEquals(0, relay.vaultSnapshot().getJSONArray("vaultItems").length())
            assertEquals(2, relay.backup().getJSONArray("vaultItems").length())
        }
    }
    private fun request(port: Int, path: String, body: JSONObject, token: String? = null): Pair<Int, JSONObject> {
        val connection = URL("http://127.0.0.1:$port/api/sync/$path").openConnection() as HttpURLConnection
        try {
            connection.requestMethod = "POST"; connection.doOutput = true
            connection.connectTimeout = 5000; connection.readTimeout = 5000
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            val bytes = body.toString().toByteArray()
            connection.setFixedLengthStreamingMode(bytes.size)
            connection.outputStream.use { it.write(bytes) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            return code to (stream?.bufferedReader()?.use { JSONObject(it.readText()) } ?: JSONObject())
        } finally { connection.disconnect() }
    }
    @Test fun realHttpAuthenticationAndManualMigrationToAnotherServer() {
        val password = SyncPassword(context).apply { set("sync-password") }
        store().use { serverStore -> store().use { phone ->
            val port = ServerSocket(0).use { it.localPort }
            val server = SyncHttpServer("127.0.0.1", port, serverStore, password)
            server.start(5000, true)
            try {
                assertEquals(401, request(port, "pull", JSONObject(), "invalid").first)
                assertEquals(401, request(port, "handshake", JSONObject().put("password", "wrong")).first)
                val e2eHandshake = request(port, "handshake", JSONObject().put("password", "sync-password").put("mode", "e2e").put("vaultProtocol", 1))
                assertEquals(200, e2eHandshake.first)
                assertEquals("e2e", e2eHandshake.second.getString("mode"))
                assertEquals(1, e2eHandshake.second.getInt("vaultProtocol"))
                phone.apply(delta(page()))
                SyncClient.sync(phone, "http://127.0.0.1:$port", "sync-password")
                assertEquals(1, serverStore.count())
                serverStore.apply(delta(page("2026-11-30T11:00:00Z", "No servidor novo")))
                SyncClient.sync(phone, "http://127.0.0.1:$port", "sync-password")
                assertEquals("No servidor novo", phone.snapshot().getJSONArray("pages").getJSONObject(0).getString("title"))
            } finally { server.stop() }
        } }
    }
    @Test fun vaultE2ePolicyEnforcementAndRelayBetweenDevices() {
        val password = SyncPassword(context).apply { set("vault-master-pass-2026") }
        store().use { serverStore -> store().use { phone ->
            val port = ServerSocket(0).use { it.localPort }
            val server = SyncHttpServer("127.0.0.1", port, serverStore, password)
            server.start(5000, true)
            try {
                // Push vault policy + encrypted page via E2E
                val hs = request(port, "handshake", JSONObject().put("password", "vault-master-pass-2026").put("mode", "e2e").put("vaultProtocol", 1))
                assertEquals(200, hs.first)
                val token = hs.second.getString("token")
                val vaultItems = JSONArray()
                    .put(JSONObject().put("entityType", "meta").put("entityId", SyncStore.VAULT_POLICY_ID).put("ciphertextJson", "{\"v\":1}").put("updatedAt", "2026-12-01T10:00:00.000Z").put("deletedAt", JSONObject.NULL))
                    .put(JSONObject().put("entityType", "page").put("entityId", "vault-note-1").put("ciphertextJson", "{\"v\":1,\"data\":\"abc\"}").put("updatedAt", "2026-12-01T10:00:00.000Z").put("deletedAt", JSONObject.NULL))
                val pushRes = request(port, "push", JSONObject().put("vaultItems", vaultItems), token)
                assertEquals(200, pushRes.first)
                assertEquals(1, serverStore.count())
                assertTrue(serverStore.requiresVault())

                // Standard mode must now be rejected with HTTP 409
                val stdHs = request(port, "handshake", JSONObject().put("password", "vault-master-pass-2026").put("mode", "standard"))
                assertEquals(409, stdHs.first)
                assertTrue(stdHs.second.optBoolean("vaultSetupRequired"))

                // Android SyncClient automatically negotiates E2E when remote requires vault
                SyncClient.sync(phone, "http://127.0.0.1:$port", "vault-master-pass-2026")
                assertEquals(1, phone.count())
                assertTrue(phone.requiresVault())
            } finally { server.stop() }
        } }
    }
    @Test fun existingNodeVaultClientCanSyncWithAndroidRelay() {
        val root = generateSequence(File(requireNotNull(System.getProperty("user.dir")))) { it.parentFile }
            .first { File(it, "server/package.json").exists() }
        val masterPassword = "VaultMasterPassword!2026"
        val password = SyncPassword(context).apply { set(masterPassword) }
        store().use { database ->
            val port = ServerSocket(0).use { it.localPort }
            val server = SyncHttpServer("127.0.0.1", port, database, password)
            server.start(10000, true)
            try {
                fun runNodeFixture(role: String) {
                    val output = File.createTempFile("cathub-android-vault-$role", ".txt")
                    try {
                        val process = ProcessBuilder("node", "--import", "tsx", "scripts/android-vault-sync-fixture.mjs", role, "http://127.0.0.1:$port", masterPassword)
                            .directory(root).redirectErrorStream(true).redirectOutput(output).start()
                        if (!process.waitFor(45, TimeUnit.SECONDS)) { process.destroyForcibly(); fail("Node vault $role timed out: ${output.readText()}") }
                        assertEquals(output.readText(), 0, process.exitValue())
                    } finally { output.delete() }
                }
                // PC #1 (vault enabled) pushes encrypted note to Android relay
                runNodeFixture("push")
                assertTrue(database.requiresVault())
                assertEquals(1, database.count())
                // Ensure plaintext note title is NOT stored in clear on Android relay
                assertFalse(database.vaultSnapshot().toString().contains("Nota secreta do cofre"))
                // PC #2 (clean install, vault enabled with same master password) pulls and decrypts from Android relay
                runNodeFixture("pull")
            } finally { server.stop() }
        }
    }
    @Test fun existingNodeClientCanSyncWithAndroidRelay() {
        val root = generateSequence(File(requireNotNull(System.getProperty("user.dir")))) { it.parentFile }
            .first { File(it, "server/package.json").exists() }
        val password = SyncPassword(context).apply { set("sync-password") }
        store().use { database ->
            database.apply(delta(page()))
            val port = ServerSocket(0).use { it.localPort }
            val server = SyncHttpServer("127.0.0.1", port, database, password)
            server.start(10000, true)
            try {
                val output = File.createTempFile("cathub-android-test", ".txt")
                try {
                    val process = ProcessBuilder("node", "--import", "tsx", "scripts/android-sync-fixture.mjs", "http://127.0.0.1:$port", "sync-password")
                        .directory(root).redirectErrorStream(true).redirectOutput(output).start()
                    if (!process.waitFor(40, TimeUnit.SECONDS)) { process.destroyForcibly(); fail("Node sync timed out: ${output.readText()}") }
                    assertEquals(output.readText(), 0, process.exitValue())
                    assertTrue(database.snapshot().getJSONArray("pages").toString().contains("Nota enviada pelo cliente Node"))
                } finally { output.delete() }
            } finally { server.stop() }
        }
    }
}
