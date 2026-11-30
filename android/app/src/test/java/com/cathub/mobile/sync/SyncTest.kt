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
    @Test fun imagesAndFolderMetadataSurviveExchange() {
        store().use { source -> store().use { target ->
            val image = JSONObject().put("id", "image-1234").put("mime", "image/png")
                .put("originalName", "image.png").put("base64", "iVBORw0KGgo=").put("createdAt", "2026-11-30T10:00:00Z")
            val meta = JSONObject().put("kind", "folder").put("icon", "📚")
            source.apply(delta(page()).put("uploads", JSONArray().put(image)).put("libraryMeta", JSONObject().put("note-1234", meta)))
            target.apply(source.snapshot())
            assertEquals("image/png", target.snapshot().getJSONArray("uploads").getJSONObject(0).getString("mime"))
            assertEquals("folder", target.snapshot().getJSONObject("libraryMeta").getJSONObject("note-1234").getString("kind"))
        } }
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
                assertEquals(400, request(port, "handshake", JSONObject().put("password", "sync-password").put("mode", "e2e")).first)
                phone.apply(delta(page()))
                SyncClient.sync(phone, "http://127.0.0.1:$port", "sync-password")
                assertEquals(1, serverStore.count())
                serverStore.apply(delta(page("2026-11-30T11:00:00Z", "No servidor novo")))
                SyncClient.sync(phone, "http://127.0.0.1:$port", "sync-password")
                assertEquals("No servidor novo", phone.snapshot().getJSONArray("pages").getJSONObject(0).getString("title"))
            } finally { server.stop() }
        } }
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
