package com.pressaoarterial.alarme

import android.content.Context
import android.media.AudioManager
import kotlin.math.ceil

/** Garante um volume mínimo de alarme enquanto alguém o segura, e depois devolve o da pessoa. Só na thread principal. */
internal class AlarmVolume(context: Context) {
  private val audio = context.getSystemService(AudioManager::class.java)
  private val prefs = context.createDeviceProtectedStorageContext().getSharedPreferences("alarme-volume", Context.MODE_PRIVATE)
  private val holders = mutableSetOf<Any>()

  fun hold(holder: Any) {
    val first = holders.isEmpty()
    if (first) restore() // Sobrou de um processo que morreu tocando.
    holders += holder
    if (first) raise()
  }

  fun release(holder: Any) {
    holders -= holder
    if (holders.isEmpty()) restore()
  }

  private fun raise() = guard {
    val current = audio.getStreamVolume(AudioManager.STREAM_ALARM)
    val floor = ceil(audio.getStreamMaxVolume(AudioManager.STREAM_ALARM) * MIN_VOLUME).toInt()
    if (current >= floor) return@guard
    // Em disco, para devolver o volume mesmo se o processo morrer durante o toque.
    prefs.edit().putInt("before", current).putInt("raised", floor).commit()
    audio.setStreamVolume(AudioManager.STREAM_ALARM, floor, 0)
  }

  private fun restore() = guard {
    val before = prefs.getInt("before", -1)
    if (before < 0) return@guard
    // Se a pessoa mexeu no volume durante o toque, vale o que ela escolheu.
    if (audio.getStreamVolume(AudioManager.STREAM_ALARM) == prefs.getInt("raised", -1)) {
      audio.setStreamVolume(AudioManager.STREAM_ALARM, before, 0)
    }
    prefs.edit().clear().apply()
  }

  private companion object {
    const val MIN_VOLUME = 0.4f
  }
}
