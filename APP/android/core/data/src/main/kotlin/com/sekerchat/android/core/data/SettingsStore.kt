package com.sekerchat.android.core.data

import android.content.Context
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.sekerchat.android.core.model.ThemeMode
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.map
import java.io.IOException

private val Context.settingsDataStore by preferencesDataStore(name = "sekerchat.settings")

/** User-visible app preferences. Server address lives here so it survives process death. */
class SettingsStore(private val context: Context) {

    val serverUrl: Flow<String> = preferences().map { it[SERVER_URL] ?: "" }
    val themeMode: Flow<ThemeMode> = preferences().map { prefs ->
        when (prefs[THEME_MODE]) {
            "light" -> ThemeMode.Light
            "system" -> ThemeMode.System
            "dark" -> ThemeMode.Dark
            // Dark is the product default; anything unset or unrecognised lands here.
            else -> ThemeMode.Dark
        }
    }
    val notificationsEnabled: Flow<Boolean> = preferences().map { it[NOTIFICATIONS_ENABLED] ?: true }

    suspend fun currentServerUrl(): String = serverUrl.firstOrNull() ?: ""

    suspend fun setServerUrl(raw: String) {
        context.settingsDataStore.edit { it[SERVER_URL] = raw }
    }

    suspend fun setThemeMode(mode: ThemeMode) {
        context.settingsDataStore.edit {
            it[THEME_MODE] = when (mode) {
                ThemeMode.System -> "system"
                ThemeMode.Light -> "light"
                ThemeMode.Dark -> "dark"
            }
        }
    }

    suspend fun setNotificationsEnabled(enabled: Boolean) {
        context.settingsDataStore.edit { it[NOTIFICATIONS_ENABLED] = enabled }
    }

    private fun preferences(): Flow<Preferences> =
        context.settingsDataStore.data.catch { error ->
            if (error is IOException) emit(emptyPreferences()) else throw error
        }

    private companion object {
        val SERVER_URL = stringPreferencesKey("server_url")
        val THEME_MODE = stringPreferencesKey("theme_mode")
        val NOTIFICATIONS_ENABLED = booleanPreferencesKey("notifications_enabled")
    }
}
