package com.pressaoarterial.alarme

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import kotlin.math.ceil

/** Som crescente em repetição e vibração. Durante uma ligação, só vibra. */
internal class Ringer(private val context: Context, private val onSoundFailed: () -> Unit) {
  private val handler = Handler(Looper.getMainLooper())
  private val audio = context.getSystemService(AudioManager::class.java)
  private val prefs = context.createDeviceProtectedStorageContext().getSharedPreferences("alarme-volume", Context.MODE_PRIVATE)
  private val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    .setAudioAttributes(attributes).setOnAudioFocusChangeListener { }.build()

  private val sounds: List<Uri> = listOfNotNull(
    RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
    Uri.parse("android.resource://${context.packageName}/${R.raw.alarme_som}")
  )

  private var player: MediaPlayer? = null
  private var ready = false
  private var next = 0
  private var openedAt = 0L
  private var soundingSince = 0L
  private var failed = false
  private val beat = Runnable { step() }

  fun start() {
    restoreVolume()
    vibrate()
    step()
  }

  fun stop() {
    handler.removeCallbacks(beat)
    drop()
    guard { vibrator()?.cancel() }
    guard { audio.abandonAudioFocusRequest(focus) }
    restoreVolume()
  }

  /** Uma vez por segundo: sobe o volume, cala em ligação e troca de som se um não abrir. */
  private fun step() {
    handler.removeCallbacks(beat)
    val now = SystemClock.elapsedRealtime()
    val current = player
    when {
      failed -> return
      Notices.inCall(context) -> {
        drop()
        next = 0
        soundingSince = 0
      }
      current == null -> open(now)
      ready -> guard {
        val elapsed = now - soundingSince
        val volume = (FIRST_VOLUME + (1 - FIRST_VOLUME) * elapsed / RISE_MILLIS).coerceAtMost(1f)
        current.setVolume(volume, volume)
      }
      now - openedAt > OPEN_TIMEOUT_MILLIS -> {
        drop()
        open(now)
      }
    }
    if (!failed) handler.postDelayed(beat, 1_000)
  }

  private fun open(now: Long) {
    val uri = sounds.getOrNull(next++)
    if (uri == null) {
      failed = true
      onSoundFailed()
      return
    }
    openedAt = now
    val created = MediaPlayer()
    player = created
    // O som padrão pode ser "nenhum" ou estar em um arquivo ainda bloqueado: passa ao próximo.
    fun fallBack() {
      if (player === created) {
        drop()
        open(SystemClock.elapsedRealtime())
      }
    }
    try {
      created.setAudioAttributes(attributes)
      created.setDataSource(context, uri)
      created.isLooping = true
      created.setVolume(FIRST_VOLUME, FIRST_VOLUME)
      created.setOnErrorListener { _, _, _ -> fallBack(); true }
      created.setOnPreparedListener {
        if (player !== created) return@setOnPreparedListener
        try {
          raiseVolume()
          guard { audio.requestAudioFocus(focus) }
          created.start()
          ready = true
          soundingSince = SystemClock.elapsedRealtime()
        } catch (_: Exception) {
          fallBack()
        }
      }
      created.prepareAsync()
    } catch (_: Exception) {
      fallBack()
    }
  }

  private fun drop() {
    val old = player
    player = null
    ready = false
    guard { old?.release() }
  }

  // Volume do alarme da pessoa, com um mínimo audível

  private fun raiseVolume() = guard {
    val current = audio.getStreamVolume(AudioManager.STREAM_ALARM)
    val floor = ceil(audio.getStreamMaxVolume(AudioManager.STREAM_ALARM) * MIN_VOLUME).toInt()
    if (current >= floor) return@guard
    // Em disco, para devolver o volume mesmo se o processo morrer durante o toque.
    prefs.edit().putInt("before", current).putInt("raised", floor).commit()
    audio.setStreamVolume(AudioManager.STREAM_ALARM, floor, 0)
  }

  private fun restoreVolume() = guard {
    val before = prefs.getInt("before", -1)
    if (before < 0) return@guard
    // Se a pessoa mexeu no volume durante o toque, vale o que ela escolheu.
    if (audio.getStreamVolume(AudioManager.STREAM_ALARM) == prefs.getInt("raised", -1)) {
      audio.setStreamVolume(AudioManager.STREAM_ALARM, before, 0)
    }
    prefs.edit().clear().apply()
  }

  // Vibração

  private fun vibrator(): Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    context.getSystemService(VibratorManager::class.java)?.defaultVibrator
  } else {
    @Suppress("DEPRECATION")
    context.getSystemService(Vibrator::class.java)
  }

  private fun vibrate() = guard {
    val effect = VibrationEffect.createWaveform(longArrayOf(0, 700, 800), 0)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      vibrator()?.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM))
    } else {
      @Suppress("DEPRECATION")
      vibrator()?.vibrate(effect, attributes)
    }
  }

  private companion object {
    const val FIRST_VOLUME = 0.25f
    const val RISE_MILLIS = 20_000f
    const val MIN_VOLUME = 0.4f
    const val OPEN_TIMEOUT_MILLIS = 4_000L
  }
}
