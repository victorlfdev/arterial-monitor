package com.pressaoarterial.alarme

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import java.io.File

/** Toca as falas, uma depois da outra, no volume do alarme. Só na thread principal. */
internal class Speaker(context: Context, private val volume: AlarmVolume) {
  private val handler = Handler(Looper.getMainLooper())
  private val audio = context.getSystemService(AudioManager::class.java)
  private val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    .setAudioAttributes(attributes).setOnAudioFocusChangeListener { }.build()

  private var player: MediaPlayer? = null
  private var queue = emptyList<File>()
  private val giveUp = Runnable { stop() }

  var speaking = false
    private set

  /** Começou ou parou de falar: quem toca o alarme abre espaço para a voz. */
  var onChange: (() -> Unit)? = null

  fun play(files: List<File>) {
    stop()
    if (files.isEmpty()) return
    queue = files
    speaking = true
    volume.hold(this)
    guard { audio.requestAudioFocus(focus) }
    // Uma fala presa não pode deixar o alarme mudo.
    handler.postDelayed(giveUp, MAX_MILLIS)
    onChange?.invoke()
    next()
  }

  fun stop() {
    handler.removeCallbacks(giveUp)
    drop()
    queue = emptyList()
    if (!speaking) return
    speaking = false
    guard { audio.abandonAudioFocusRequest(focus) }
    volume.release(this)
    onChange?.invoke()
  }

  private fun next() {
    drop()
    val file = queue.firstOrNull() ?: return stop()
    queue = queue.drop(1)
    val created = MediaPlayer()
    player = created
    try {
      created.setAudioAttributes(attributes)
      created.setDataSource(file.path)
      created.setOnCompletionListener { if (player === created) next() }
      created.setOnErrorListener { _, _, _ -> if (player === created) next(); true }
      created.prepare()
      created.start()
    } catch (_: Exception) {
      next()
    }
  }

  private fun drop() {
    val old = player
    player = null
    guard { old?.release() }
  }

  private companion object {
    const val MAX_MILLIS = 45_000L
  }
}
