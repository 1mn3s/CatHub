package com.cathub.mobile.sync

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject
import java.io.Writer
import java.time.Instant

/** A notes relay, separate from the remote WebView. No study/finance/account data. */
class SyncStore(context: Context, databaseName: String = "notes-sync.db") :
    SQLiteOpenHelper(context.applicationContext, databaseName, null, 2), java.io.Closeable {

    companion object {
        const val VAULT_POLICY_ID = "cathub-local-vault-policy-v1"
        private const val MAX_REVISIONS = 500
        private val VAULT_ENTITY_TYPES = setOf("page", "upload", "asset", "meta")
        @Volatile private var sharedInstance: SyncStore? = null

        fun shared(context: Context): SyncStore {
            return sharedInstance ?: synchronized(this) {
                sharedInstance ?: SyncStore(context.applicationContext).also { sharedInstance = it }
            }
        }
    }

    init {
        setWriteAheadLoggingEnabled(true)
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.enableWriteAheadLogging()
        db.rawQuery("PRAGMA busy_timeout = 5000", null).close()
    }

    private fun canonical(value: Any?): String = when (value) {
        is JSONObject -> value.keys().asSequence().toList().sorted().joinToString(prefix = "{", postfix = "}") {
            JSONObject.quote(it) + ":" + canonical(value.get(it))
        }
        is JSONArray -> (0 until value.length()).joinToString(prefix = "[", postfix = "]") { canonical(value.get(it)) }
        else -> JSONArray().put(value).toString().drop(1).dropLast(1)
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE items (kind TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, seq INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(kind,id))")
        db.execSQL("CREATE INDEX idx_items_kind_seq ON items(kind, seq)")
        db.execSQL("CREATE TABLE revisions (seq INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL, saved_at TEXT NOT NULL)")
        db.execSQL("CREATE TABLE sync_meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)")
        db.execSQL("INSERT OR IGNORE INTO sync_meta(k, v) VALUES('seq', 0)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            db.execSQL("ALTER TABLE items ADD COLUMN seq INTEGER NOT NULL DEFAULT 0")
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_items_kind_seq ON items(kind, seq)")
            db.execSQL("CREATE TABLE IF NOT EXISTS sync_meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)")
            var seq = 0L
            db.rawQuery("SELECT kind, id FROM items ORDER BY kind, id", null).use { cursor ->
                while (cursor.moveToNext()) {
                    seq++
                    db.execSQL(
                        "UPDATE items SET seq=? WHERE kind=? AND id=?",
                        arrayOf<Any>(seq, cursor.getString(0), cursor.getString(1))
                    )
                }
            }
            db.execSQL("INSERT OR REPLACE INTO sync_meta(k, v) VALUES('seq', ?)", arrayOf<Any>(seq))
        }
    }

    private fun nextSeq(db: SQLiteDatabase): Long {
        val current = db.rawQuery("SELECT v FROM sync_meta WHERE k='seq'", null).use {
            if (it.moveToFirst()) it.getLong(0) else 0L
        }
        val next = current + 1L
        db.execSQL("INSERT OR REPLACE INTO sync_meta(k, v) VALUES('seq', ?)", arrayOf<Any>(next))
        return next
    }

    private fun currentSeq(): Long = readableDatabase.rawQuery("SELECT v FROM sync_meta WHERE k='seq'", null).use {
        if (it.moveToFirst()) it.getLong(0) else 0L
    }

    private fun get(kind: String, id: String): JSONObject? = readableDatabase.rawQuery(
        "SELECT payload FROM items WHERE kind=? AND id=?", arrayOf(kind, id)
    ).use { if (it.moveToFirst()) JSONObject(it.getString(0)) else null }

    private fun put(kind: String, id: String, payload: JSONObject) {
        val db = writableDatabase
        val seq = nextSeq(db)
        db.insertWithOnConflict("items", null, ContentValues().apply {
            put("kind", kind)
            put("id", id)
            put("payload", payload.toString())
            put("seq", seq)
        }, SQLiteDatabase.CONFLICT_REPLACE)
    }

    private fun remove(kind: String, id: String) {
        writableDatabase.delete("items", "kind=? AND id=?", arrayOf(kind, id))
    }

    private fun archive(page: JSONObject) {
        val db = writableDatabase
        db.insertOrThrow("revisions", null, ContentValues().apply {
            put("payload", page.toString())
            put("saved_at", Instant.now().toString())
        })
        // Bound revision history so long-running Android relays never OOM or fill storage.
        db.execSQL(
            "DELETE FROM revisions WHERE seq NOT IN (SELECT seq FROM revisions ORDER BY seq DESC LIMIT ?)",
            arrayOf<Any>(MAX_REVISIONS)
        )
    }

    private fun all(kind: String): JSONArray = JSONArray().also { out ->
        readableDatabase.rawQuery("SELECT payload FROM items WHERE kind=? ORDER BY id", arrayOf(kind)).use {
            while (it.moveToNext()) out.put(JSONObject(it.getString(0)))
        }
    }

    @Synchronized fun snapshot(): JSONObject {
        val meta = JSONObject()
        val pages = all("page")
        for (i in 0 until pages.length()) {
            val id = pages.getJSONObject(i).getString("id")
            get("meta", id)?.let { meta.put(id, it) }
        }
        return JSONObject().put("mode", "standard").put("pages", pages)
            .put("tombstones", all("tombstone")).put("uploads", JSONArray())
            .put("assets", JSONArray())
            .put("libraryMeta", meta)
            .put("nextSeq", currentSeq())
            .put("hasMore", false)
            .put("serverTime", Instant.now().toString())
    }

    @Synchronized fun snapshotAfter(afterSeq: Long, limit: Int = 100): JSONObject {
        val clamped = limit.coerceIn(1, 200)
        val pages = JSONArray()
        val tombstones = JSONArray()
        val meta = JSONObject()
        var nextSeq = afterSeq
        var count = 0
        var hasMore = false
        readableDatabase.rawQuery(
            "SELECT kind, id, payload, seq FROM items WHERE kind IN ('page','tombstone') AND seq > ? ORDER BY seq ASC LIMIT ?",
            arrayOf(afterSeq.toString(), (clamped + 1).toString())
        ).use { cursor ->
            while (cursor.moveToNext()) {
                if (count >= clamped) {
                    hasMore = true
                    break
                }
                val kind = cursor.getString(0)
                val id = cursor.getString(1)
                val payload = JSONObject(cursor.getString(2))
                val seq = cursor.getLong(3)
                if (kind == "page") {
                    pages.put(payload)
                    get("meta", id)?.let { meta.put(id, it) }
                } else {
                    tombstones.put(payload)
                }
                if (seq > nextSeq) nextSeq = seq
                count++
            }
        }
        return JSONObject()
            .put("mode", "standard")
            .put("pages", pages)
            .put("tombstones", tombstones)
            .put("uploads", JSONArray())
            .put("assets", JSONArray())
            .put("libraryMeta", meta)
            .put("nextSeq", nextSeq)
            .put("hasMore", hasMore)
            .put("serverTime", Instant.now().toString())
    }

    private fun allVaultItems(notesOnly: Boolean = false): JSONArray = JSONArray().also { out ->
        val query = if (notesOnly) {
            "SELECT payload FROM items WHERE kind='vault:page' OR (kind='vault:meta' AND id=?) ORDER BY kind, id"
        } else "SELECT payload FROM items WHERE kind LIKE 'vault:%' ORDER BY kind, id"
        readableDatabase.rawQuery(query, if (notesOnly) arrayOf(VAULT_POLICY_ID) else null).use {
            while (it.moveToNext()) out.put(JSONObject(it.getString(0)))
        }
    }

    @Synchronized fun hasVaultItems(): Boolean = readableDatabase.rawQuery(
        "SELECT 1 FROM items WHERE kind LIKE 'vault:%' LIMIT 1", null
    ).use { it.moveToFirst() }

    @Synchronized fun requiresVault(): Boolean {
        val policy = get("vault:meta", VAULT_POLICY_ID) ?: return false
        return policy.isNull("deletedAt") || policy.optString("deletedAt").isEmpty()
    }

    @Synchronized fun vaultSnapshot(): JSONObject = JSONObject()
        .put("mode", "e2e")
        .put("vaultItems", allVaultItems(notesOnly = true))
        .put("nextSeq", currentSeq())
        .put("hasMore", false)
        .put("serverTime", Instant.now().toString())

    @Synchronized fun vaultSnapshotAfter(afterSeq: Long, limit: Int = 100): JSONObject {
        val clamped = limit.coerceIn(1, 200)
        val items = JSONArray()
        var nextSeq = afterSeq
        var count = 0
        var hasMore = false
        readableDatabase.rawQuery(
            "SELECT payload, seq FROM items WHERE (kind='vault:page' OR (kind='vault:meta' AND id=?)) AND seq > ? ORDER BY seq ASC LIMIT ?",
            arrayOf(VAULT_POLICY_ID, afterSeq.toString(), (clamped + 1).toString())
        ).use { cursor ->
            while (cursor.moveToNext()) {
                if (count >= clamped) {
                    hasMore = true
                    break
                }
                items.put(JSONObject(cursor.getString(0)))
                val seq = cursor.getLong(1)
                if (seq > nextSeq) nextSeq = seq
                count++
            }
        }
        return JSONObject()
            .put("mode", "e2e")
            .put("vaultItems", items)
            .put("nextSeq", nextSeq)
            .put("hasMore", hasMore)
            .put("serverTime", Instant.now().toString())
    }

    @Synchronized fun backup(): JSONObject = snapshot().put("format", "cathub-notes-relay-v1").apply {
        put("vaultItems", allVaultItems())
        val revisions = JSONArray()
        readableDatabase.rawQuery("SELECT payload,saved_at FROM revisions ORDER BY seq", null).use {
            while (it.moveToNext()) revisions.put(JSONObject().put("page", JSONObject(it.getString(0))).put("savedAt", it.getString(1)))
        }
        put("revisions", revisions)
    }

    /** Stream backup directly to disk without materializing the entire DB as a single JSON String in RAM. */
    @Synchronized fun writeBackupTo(writer: Writer) {
        fun writeRawArray(out: Writer, query: String, args: Array<String>? = null) {
            out.write("[")
            var first = true
            readableDatabase.rawQuery(query, args).use { cursor ->
                while (cursor.moveToNext()) {
                    if (!first) out.write(",")
                    out.write(cursor.getString(0))
                    first = false
                }
            }
            out.write("]")
        }
        writer.write("{\"format\":\"cathub-notes-relay-v1\",\"mode\":\"standard\",\"serverTime\":")
        writer.write(JSONObject.quote(Instant.now().toString()))
        writer.write(",\"uploads\":[],\"assets\":[],\"pages\":")
        writeRawArray(writer, "SELECT payload FROM items WHERE kind='page' ORDER BY id")
        writer.write(",\"tombstones\":")
        writeRawArray(writer, "SELECT payload FROM items WHERE kind='tombstone' ORDER BY id")
        writer.write(",\"libraryMeta\":{")
        var firstMeta = true
        readableDatabase.rawQuery("SELECT id, payload FROM items WHERE kind='meta' ORDER BY id", null).use { cursor ->
            while (cursor.moveToNext()) {
                if (!firstMeta) writer.write(",")
                writer.write(JSONObject.quote(cursor.getString(0)))
                writer.write(":")
                writer.write(cursor.getString(1))
                firstMeta = false
            }
        }
        writer.write("},\"vaultItems\":")
        writeRawArray(writer, "SELECT payload FROM items WHERE kind LIKE 'vault:%' ORDER BY kind, id")
        writer.write(",\"revisions\":[")
        var firstRev = true
        readableDatabase.rawQuery("SELECT payload, saved_at FROM revisions ORDER BY seq", null).use { cursor ->
            while (cursor.moveToNext()) {
                if (!firstRev) writer.write(",")
                writer.write("{\"page\":")
                writer.write(cursor.getString(0))
                writer.write(",\"savedAt\":")
                writer.write(JSONObject.quote(cursor.getString(1)))
                writer.write("}")
                firstRev = false
            }
        }
        writer.write("]}")
        writer.flush()
    }

    @Synchronized fun count(): Int {
        val standard = readableDatabase.rawQuery("SELECT COUNT(*) FROM items WHERE kind='page'", null).use {
            it.moveToFirst(); it.getInt(0)
        }
        var vaultPages = 0
        readableDatabase.rawQuery("SELECT payload FROM items WHERE kind='vault:page'", null).use {
            while (it.moveToNext()) {
                val item = JSONObject(it.getString(0))
                if (item.isNull("deletedAt") || item.optString("deletedAt").isEmpty()) vaultPages++
            }
        }
        return standard + vaultPages
    }

    private fun timestamp(value: String): String {
        require(value.isNotEmpty()) { "Data da nota ausente." }
        return Instant.parse(value).toString()
    }
    private fun compare(a: String, b: String) = Instant.parse(a).compareTo(Instant.parse(b))
    private fun id(value: String): String {
        require(Regex("^[a-zA-Z0-9_-]{4,80}$").matches(value)) { "Identificador inválido." }
        return value
    }

    @Synchronized fun applyVault(input: JSONObject, vaultProtocol: Int): JSONObject {
        val items = input.optJSONArray("vaultItems") ?: JSONArray()
        for (i in 0 until items.length()) {
            val item = items.getJSONObject(i)
            val entityType = item.optString("entityType")
            val entityId = item.optString("entityId")
            require(entityType == "page" || (entityType == "meta" && entityId == VAULT_POLICY_ID)) {
                "Sincronização aceita somente notas e links. Anexos estão pausados; atualize o aplicativo."
            }
            val deletedAt = if (item.isNull("deletedAt")) null else item.optString("deletedAt").ifEmpty { null }
            val ciphertext = item.optString("ciphertextJson")
            if (entityType == "meta" && entityId == VAULT_POLICY_ID &&
                (vaultProtocol != 1 || deletedAt != null || ciphertext.isEmpty())
            ) {
                throw IllegalStateException("Política de cofre inválida. Atualize todos os dispositivos.")
            }
        }
        var applied = 0; var conflicts = 0
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (i in 0 until items.length()) {
                val item = items.getJSONObject(i)
                val entityType = item.getString("entityType")
                require(entityType in VAULT_ENTITY_TYPES) { "Tipo de item E2E inválido." }
                val entityId = id(item.getString("entityId"))
                val stamp = timestamp(item.optString("updatedAt").ifEmpty { Instant.now().toString() })
                val deletedAt = if (item.isNull("deletedAt")) null else item.optString("deletedAt").ifEmpty { null }?.let { timestamp(it) }
                val ciphertext = item.optString("ciphertextJson")
                require(ciphertext.length <= 36_000_000) { "Item criptografado muito grande." }
                if (deletedAt == null) require(ciphertext.isNotEmpty()) { "Conteúdo criptografado ausente." }
                val normalized = JSONObject()
                    .put("entityType", entityType)
                    .put("entityId", entityId)
                    .put("ciphertextJson", ciphertext)
                    .put("updatedAt", stamp)
                    .put("deletedAt", deletedAt ?: JSONObject.NULL)
                val kind = "vault:$entityType"
                val existing = get(kind, entityId)
                val existingStamp = existing?.optString("updatedAt")
                val existingCipher = existing?.optString("ciphertextJson")
                val existingDeleted = existing?.let { if (it.isNull("deletedAt")) null else it.optString("deletedAt").ifEmpty { null } }
                if (existing == null || compare(stamp, existingStamp!!) >= 0) {
                    val differs = existing != null && (existingCipher != ciphertext || existingDeleted != deletedAt)
                    if (differs) {
                        if (entityType != "meta") archive(existing!!)
                        if (compare(stamp, existingStamp!!) == 0) conflicts++
                    }
                    put(kind, entityId, normalized)
                    applied++
                }
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
        return JSONObject().put("ok", true).put("mode", "e2e").put("applied", applied)
            .put("conflicts", conflicts).put("deleted", 0).put("uploadsSynced", 0)
            .put("nextSeq", currentSeq())
            .put("serverTime", Instant.now().toString())
    }

    @Synchronized fun apply(input: JSONObject): JSONObject {
        if (requiresVault()) {
            throw IllegalStateException("Estas notas usam um cofre. Atualize o aplicativo e ative o cofre local com a mesma senha mestra antes de sincronizar.")
        }
        require(!input.has("vaultItems")) { "Payload E2E não permitido no modo Padrão." }
        require((input.optJSONArray("uploads")?.length() ?: 0) == 0 && (input.optJSONArray("assets")?.length() ?: 0) == 0) {
            "Sincronização aceita somente notas e links. Anexos estão pausados; atualize o aplicativo."
        }
        var applied = 0; var deleted = 0; var conflicts = 0
        val db = writableDatabase
        db.beginTransaction()
        try {
            val meta = input.optJSONObject("libraryMeta") ?: JSONObject()
            val pages = input.optJSONArray("pages") ?: JSONArray()
            for (i in 0 until pages.length()) {
                val page = pages.getJSONObject(i)
                val key = id(page.getString("id"))
                val stamp = timestamp(page.getString("updatedAt"))
                timestamp(page.getString("createdAt"))
                require(page.getJSONObject("content").optString("type") == "doc") { "Conteúdo da nota inválido." }
                require(page.getString("title").length <= 10000) { "Título muito grande." }
                page.getJSONArray("tags")
                val tomb = get("tombstone", key)
                if (tomb != null && compare(tomb.getString("deletedAt"), stamp) >= 0) continue
                val local = get("page", key)
                val cmp = if (local != null) compare(stamp, local.getString("updatedAt")) else 1
                val newer = local == null || cmp >= 0
                val same = local != null && canonical(local) == canonical(page)
                if (local != null && !same) {
                    // Always preserve previous version in bounded revisions; only count tie/out-of-order as conflict.
                    archive(if (newer) local else page)
                    if (cmp <= 0) conflicts++
                }
                if (newer) {
                    if (!same) { put("page", key, page); applied++ }
                    remove("tombstone", key)
                    meta.optJSONObject(key)?.let { put("meta", key, it) }
                }
            }
            val tombs = input.optJSONArray("tombstones") ?: JSONArray()
            for (i in 0 until tombs.length()) {
                val tomb = tombs.getJSONObject(i)
                require(tomb.getString("entityType") == "page") { "Tipo de exclusão inválido." }
                val key = id(tomb.getString("entityId"))
                val stamp = timestamp(tomb.getString("deletedAt"))
                val local = get("page", key)
                val previous = get("tombstone", key)
                if (local != null && compare(stamp, local.getString("updatedAt")) < 0) continue
                if (previous != null && compare(stamp, previous.getString("deletedAt")) < 0) continue
                if (local != null) { archive(local); remove("page", key); remove("meta", key); deleted++ }
                put("tombstone", key, tomb)
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
        return JSONObject().put("ok", true).put("mode", "standard").put("applied", applied)
            .put("deleted", deleted).put("conflicts", conflicts).put("uploadsSynced", 0)
            .put("nextSeq", currentSeq())
            .put("serverTime", Instant.now().toString())
    }
}
