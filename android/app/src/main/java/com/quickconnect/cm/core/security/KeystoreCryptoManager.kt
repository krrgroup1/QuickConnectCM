package com.quickconnect.cm.core.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.wireguard.crypto.KeyPair
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.first
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.inject.Inject
import javax.inject.Singleton

private val Context.secureKeyStore by preferencesDataStore(name = "quickconnect_keystore_vault")

/**
 * Protects WireGuard Curve25519 private keys and session tokens at rest using
 * an AES-256-GCM wrapping key stored inside Android Hardware/TEE Keystore.
 *
 * Note: Android Keystore does not natively perform Curve25519 WireGuard operations,
 * so WireGuard's official KeyPair generates the Curve25519 keypair and its private
 * key bytes are immediately sealed with Android Keystore AES-GCM before persistence.
 */
@Singleton
class KeystoreCryptoManager @Inject constructor(
    @ApplicationContext private val context: Context
) {
    private val keyAlias = "quickconnect_cm_aes_master_v1"
    private val encryptedWgPrivateKeyPref = stringPreferencesKey("wg_priv_sealed")
    private val wgPublicKeyPref = stringPreferencesKey("wg_pub_plain")
    private val encryptedRefreshTokenPref = stringPreferencesKey("auth_refresh_sealed")
    private val encryptedAccessTokenPref = stringPreferencesKey("auth_access_sealed")
    private val savedEmailPref = stringPreferencesKey("auth_email_plain")

    private fun getOrCreateMasterKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = ks.getKey(keyAlias, null) as? SecretKey
        if (existing != null) return existing

        val spec = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()

        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(spec)
            generateKey()
        }
    }

    private fun seal(plaintext: ByteArray): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateMasterKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext)
        val combined = ByteArray(1 + iv.size + ciphertext.size)
        combined[0] = iv.size.toByte()
        System.arraycopy(iv, 0, combined, 1, iv.size)
        System.arraycopy(ciphertext, 0, combined, 1 + iv.size, ciphertext.size)
        return Base64.encodeToString(combined, Base64.NO_WRAP)
    }

    private fun unseal(encoded: String): ByteArray {
        val combined = Base64.decode(encoded, Base64.NO_WRAP)
        val ivLen = combined[0].toInt() and 0xFF
        val iv = combined.copyOfRange(1, 1 + ivLen)
        val ciphertext = combined.copyOfRange(1 + ivLen, combined.size)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateMasterKey(), GCMParameterSpec(128, iv))
        return cipher.doFinal(ciphertext)
    }

    suspend fun getOrCreateWireGuardKeyPair(): KeyPair {
        val prefs = context.secureKeyStore.data.first()
        val sealedPriv = prefs[encryptedWgPrivateKeyPref]
        if (sealedPriv != null) {
            val privBase64 = String(unseal(sealedPriv), Charsets.UTF_8)
            return KeyPair(com.wireguard.crypto.Key.fromBase64(privBase64))
        }
        val fresh = KeyPair()
        val sealed = seal(fresh.privateKey.toBase64().toByteArray(Charsets.UTF_8))
        context.secureKeyStore.edit { mutable ->
            mutable[encryptedWgPrivateKeyPref] = sealed
            mutable[wgPublicKeyPref] = fresh.publicKey.toBase64()
        }
        return fresh
    }

    suspend fun saveRefreshToken(token: String) {
        val sealed = seal(token.toByteArray(Charsets.UTF_8))
        context.secureKeyStore.edit { it[encryptedRefreshTokenPref] = sealed }
    }

    suspend fun getRefreshToken(): String? {
        val sealed = context.secureKeyStore.data.first()[encryptedRefreshTokenPref] ?: return null
        return runCatching { String(unseal(sealed), Charsets.UTF_8) }.getOrNull()
    }

    suspend fun saveAuthSession(accessToken: String, refreshToken: String, email: String?) {
        val sealedAccess = seal(accessToken.toByteArray(Charsets.UTF_8))
        val sealedRefresh = seal(refreshToken.toByteArray(Charsets.UTF_8))
        context.secureKeyStore.edit { prefs ->
            prefs[encryptedAccessTokenPref] = sealedAccess
            prefs[encryptedRefreshTokenPref] = sealedRefresh
            if (!email.isNullOrBlank()) {
                prefs[savedEmailPref] = email
            }
        }
    }

    suspend fun getAccessToken(): String? {
        val sealed = context.secureKeyStore.data.first()[encryptedAccessTokenPref] ?: return null
        return runCatching { String(unseal(sealed), Charsets.UTF_8) }.getOrNull()
    }

    suspend fun getSavedEmail(): String? {
        return context.secureKeyStore.data.first()[savedEmailPref]
    }

    suspend fun clearAuthTokens() {
        context.secureKeyStore.edit {
            it.remove(encryptedRefreshTokenPref)
            it.remove(encryptedAccessTokenPref)
            it.remove(savedEmailPref)
        }
    }

    suspend fun getOrCreateDeviceFingerprint(): String {
        val fpKey = stringPreferencesKey("device_fingerprint_v1")
        val existing = context.secureKeyStore.data.first()[fpKey]
        if (!existing.isNullOrBlank()) return existing
        val generated = java.util.UUID.randomUUID().toString()
        context.secureKeyStore.edit { it[fpKey] = generated }
        return generated
    }
}
