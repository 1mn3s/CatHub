package com.cathub.mobile.sync

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

/** A notes relay, separate from the remote WebView. No study/finance/account data. */
class SyncStore(context: Context, databaseName: String = "notes-sync.db") : SQLiteOpenHelper(context, databaseName, null, 1), java.io.Closeable {
    companion object {
        const val VAULT_POLICY_ID = "cathub-local-vault-policy-v1"
        private val VAULT_ENTITY_TYPES = setOf("page", "upload", "asset", "meta")
    }
    private fun canonical(value: Any?): String = when (value) {
        is JSONObject -> value.keys().asSequence().toList().sorted().joinToString(prefix = "{", postfix = "}") {
            JSONObject.quote(it) + ":" + canonical(value.get(it))
        }
        is JSONArray -> (0 until value.length()).joinToString(prefix = "[", postfix = "]") { canonical(value.get(it)) }
        else -> JSONArray().put(value).toString().drop(1).dropLast(1)
    }
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE items (kind TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(kind,id))")
        db.execSQL("CREATE TABLE revisions (seq INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL, saved_at TEXT NOT NULL)")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    private fun get(kind: String, id: String): JSONObject? = readableDatabase.rawQuery(
        "SELECT payload FROM items WHERE kind=? AND id=?", arrayOf(kind, id)
    ).use { if (it.moveToFirst()) JSONObject(it.getString(0)) else null }

    private fun put(kind: String, id: String, payload: JSONObject) {
        writableDatabase.insertWithOnConflict("items", null, ContentValues().apply {
            put("kind", kind); put("id", id); put("payload", payload.toString())
        }, SQLiteDatabase.CONFLICT_REPLACE)
    }
    private fun remove(kind: String, id: String) {
        writableDatabase.delete("items", "kind=? AND id=?", arrayOf(kind, id))
    }
    private fun archive(page: JSONObject) {
        writableDatabase.insertOrThrow("revisions", null, ContentValues().apply {
            put("payload", page.toString()); put("saved_at", Instant.now().toString())
        })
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
        // Full snapshots intentionally avoid relying on clocks shared across phones and PCs.
        return JSONObject().put("mode", "standard").put("pages", pages)
            .put("tombstones", all("tombstone")).put("uploads", all("upload"))
            .put("assets", all("asset"))
            .put("libraryMeta", meta).put("serverTime", Instant.now().toString())
    }
    private fun allVaultItems(): JSONArray = JSONArray().also { out ->
        readableDatabase.rawQuery("SELECT payload FROM items WHERE kind LIKE 'vault:%' ORDER BY kind, id", null).use {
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
        .put("vaultItems", allVaultItems())
        .put("serverTime", Instant.now().toString())
    @Synchronized fun backup(): JSONObject = snapshot().put("format", "cathub-notes-relay-v1").apply {
        put("vaultItems", allVaultItems())
        val revisions = JSONArray()
        readableDatabase.rawQuery("SELECT payload,saved_at FROM revisions ORDER BY seq", null).use {
            while (it.moveToNext()) revisions.put(JSONObject().put("page", JSONObject(it.getString(0))).put("savedAt", it.getString(1)))
        }
        put("revisions", revisions)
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
                        archive(existing!!)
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
            .put("serverTime", Instant.now().toString())
    }
    @Synchronized fun apply(input: JSONObject): JSONObject {
        if (requiresVault()) {
            throw IllegalStateException("Estas notas usam um cofre. Atualize o aplicativo e ative o cofre local com a mesma senha mestra antes de sincronizar.")
        }
        require(!input.has("vaultItems")) { "Payload E2E não permitido no modo Padrão." }
        var applied = 0; var deleted = 0; var conflicts = 0; var uploadsSynced = 0
        val db = writableDatabase
        db.beginTransaction()
        try {
            val uploads = input.optJSONArray("uploads") ?: JSONArray()
            for (i in 0 until uploads.length()) {
                val up = uploads.getJSONObject(i)
                val key = id(up.getString("id"))
                require(up.getString("base64").length <= 8_000_000) { "Imagem muito grande." }
                require(up.getString("mime") in setOf("image/png", "image/jpeg", "image/gif", "image/webp", "image/avif")) { "Formato de imagem inválido." }
                if (get("upload", key) == null) { put("upload", key, up); uploadsSynced++ }
            }
            val assets = input.optJSONArray("assets") ?: JSONArray()
            for (i in 0 until assets.length()) {
                val asset = assets.getJSONObject(i)
                val key = id(asset.getString("id"))
                require(asset.getString("name").length in 1..250) { "Nome do anexo inválido." }
                require(asset.getString("base64").length <= 34_000_000) { "Anexo muito grande." }
                if (get("asset", key) == null) { put("asset", key, asset); uploadsSynced++ }
            }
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
                val newer = local == null || compare(stamp, local.getString("updatedAt")) >= 0
                val same = local != null && canonical(local) == canonical(page)
                if (local != null && !same) {
                    // Preserve both versions, including ties, in the exportable local history.
                    archive(if (newer) local else page); conflicts++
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
            .put("deleted", deleted).put("conflicts", conflicts).put("uploadsSynced", uploadsSynced)
            .put("serverTime", Instant.now().toString())
    }
}
