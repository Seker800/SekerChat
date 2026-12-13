package com.sekerchat.android.core.data

import android.content.Context
import android.util.Base64
import com.sekerchat.android.core.network.SessionStore
import java.security.KeyStore
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Token storage backed by the Android Keystore.
 *
 * Only ciphertext touches disk; the key never leaves the keystore. If the key is invalidated
 * (restore to a new device, user resets credentials) the stored session is dropped rather than
 * failing forever.
 */
class SecureTokenStore(context: Context) : SessionStore {
    @Volatile
    override var generation = 0L
        private set


    private val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    override fun accessToken(): String? = read(KEY_ACCESS)
    override fun refreshToken(): String? = read(KEY_REFRESH)
    override fun appDeviceToken(): String? = read(KEY_DEVICE)

    @Synchronized
    override fun saveTokens(accessToken: String, refreshToken: String) {
        val editor = prefs.edit()
            .putString(KEY_ACCESS, encrypt(accessToken))
            .putString(KEY_REFRESH, encrypt(refreshToken))
        check(editor.commit()) { "无法安全保存登录凭据。" }
    }

    @Synchronized
    override fun saveAppDeviceToken(deviceToken: String) {
        write(KEY_DEVICE, deviceToken)
    }

    @Synchronized
    override fun clear() {
        generation++
        prefs.edit().clear().apply()
    }

    @Synchronized
    private fun read(name: String): String? {
        val stored = prefs.getString(name, null) ?: return null
        return runCatching { decrypt(stored) }.getOrElse {
            prefs.edit().remove(name).apply()
            null
        }
    }

    private fun write(name: String, value: String): Boolean = runCatching {
        prefs.edit().putString(name, encrypt(value)).commit()
    }.getOrElse { false }

    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }

        // The keystore requires an explicit purpose spec; an unspecced key cannot encrypt.
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        generator.init(spec)
        return generator.generateKey()
    }

    private fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        val packed = ByteArray(iv.size + ciphertext.size)
        iv.copyInto(packed, 0)
        ciphertext.copyInto(packed, iv.size)
        return Base64.encodeToString(packed, Base64.NO_WRAP)
    }

    private fun decrypt(encoded: String): String {
        val packed = Base64.decode(encoded, Base64.NO_WRAP)
        val iv = packed.copyOfRange(0, IV_LENGTH)
        val ciphertext = packed.copyOfRange(IV_LENGTH, packed.size)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(TAG_BITS, iv))
        return String(cipher.doFinal(ciphertext), Charsets.UTF_8)
    }

    private companion object {
        const val PREFS = "sekerchat.session"
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "sekerchat.token.key"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_LENGTH = 12
        const val TAG_BITS = 128
        const val KEY_ACCESS = "access"
        const val KEY_REFRESH = "refresh"
        const val KEY_DEVICE = "device"
    }
}
