package com.cathub.mobile.sync

import android.content.Context
import android.util.Base64
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

class SyncPassword(context: Context) {
    private val prefs = context.getSharedPreferences("notes_sync", Context.MODE_PRIVATE)
    fun exists() = prefs.contains("password_hash")
    fun set(password: String) {
        require(password.length >= 4) { "A senha precisa ter pelo menos 4 caracteres." }
        val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
        prefs.edit().putString("password_salt", encode(salt))
            .putString("password_hash", encode(derive(password, salt))).commit()
    }
    fun verify(password: String): Boolean {
        if (!exists() || password.length > 1024) return false
        val salt = Base64.decode(prefs.getString("password_salt", ""), Base64.NO_WRAP)
        val hash = Base64.decode(prefs.getString("password_hash", ""), Base64.NO_WRAP)
        return MessageDigest.isEqual(hash, derive(password, salt))
    }
    private fun derive(password: String, salt: ByteArray): ByteArray {
        val spec = PBEKeySpec(password.toCharArray(), salt, 120_000, 256)
        return try { SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded }
        finally { spec.clearPassword() }
    }
    private fun encode(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)
}
