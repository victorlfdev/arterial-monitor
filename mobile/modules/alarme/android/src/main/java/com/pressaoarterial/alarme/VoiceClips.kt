package com.pressaoarterial.alarme

import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import com.pressaoarterial.alarme.core.Line
import java.io.File
import java.security.MessageDigest
import java.util.Locale

/**
 * As falas do alarme, gravadas em arquivo quando o plano chega: na hora de tocar, nada depende da voz
 * do aparelho. Só na thread principal.
 */
internal class VoiceClips(private val context: Context, private val unlocked: () -> Boolean, private val onChange: () -> Unit) {
  private val main = Handler(Looper.getMainLooper())

  /** Frases sem nome de remédio podem tocar antes do primeiro desbloqueio; as outras, não. */
  private val openFolder by lazy { File(context.createDeviceProtectedStorageContext().noBackupFilesDir, FOLDER) }
  private val privateFolder by lazy { File(context.noBackupFilesDir, FOLDER) }

  private var wanted = emptySet<Line>()
  private val queue = ArrayDeque<Line>()
  private val checks = mutableListOf<(Boolean) -> Unit>()
  private var engine: TextToSpeech? = null
  private var ready = false
  private var current: Line? = null
  private val giveUp = Runnable { close(ready) }

  /** Grava o que falta e apaga o que não se usa mais. */
  fun prepare(lines: Set<Line>) {
    wanted = lines
    clean()
    queue.clear()
    queue += lines.filter { it != current && (!it.private || unlocked()) && file(it) == null }
    if (queue.isNotEmpty()) open()
  }

  /** O aparelho consegue falar português sem internet? */
  fun check(result: (Boolean) -> Unit) {
    checks += result
    open()
  }

  /** null se a fala ainda não foi gravada. */
  fun file(line: Line): File? = if (line.private && !unlocked()) null else target(line).takeIf { it.isFile }

  private fun target(line: Line) = File(if (line.private) privateFolder else openFolder, name(line))

  private fun name(line: Line) = MessageDigest.getInstance("SHA-256").digest("$VERSION|${line.text}".toByteArray())
    .take(16).joinToString("") { "%02x".format(it) } + ".wav"

  private fun clean() = guard {
    val keep = wanted.mapTo(mutableSetOf(), ::name)
    val folders = if (unlocked()) listOf(openFolder, privateFolder) else listOf(openFolder)
    for (folder in folders) folder.listFiles()?.filter { it.name !in keep && it.name != PARTIAL }?.forEach { it.delete() }
  }

  // Voz do aparelho

  private fun open() {
    if (engine != null) {
      if (ready) next()
      return
    }
    watch()
    var created: TextToSpeech? = null
    guard {
      created = TextToSpeech(context) { status ->
        // Uma falha chega antes de o construtor terminar.
        main.post { if (engine === created && created != null) started(status == TextToSpeech.SUCCESS) }
      }
    }
    engine = created
    if (created == null) close(false)
  }

  private fun started(success: Boolean) {
    val engine = engine ?: return
    var able = false
    if (success) guard { able = choosePortuguese(engine) }
    if (!able) return close(false)
    guard {
      engine.setSpeechRate(RATE)
      engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(id: String) = Unit
        override fun onDone(id: String) { main.post { if (this@VoiceClips.engine === engine) finished(id, true) } }
        @Deprecated("Deprecated in Java")
        override fun onError(id: String) { main.post { if (this@VoiceClips.engine === engine) finished(id, false) } }
      })
    }
    ready = true
    answer(true)
    next()
  }

  /** Uma voz que usa a internet mandaria o nome do remédio para fora do aparelho: nunca serve. */
  private fun choosePortuguese(engine: TextToSpeech): Boolean {
    fun local(voice: Voice) = !voice.isNetworkConnectionRequired &&
      TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in voice.features.orEmpty()
    fun portuguese(voice: Voice) = voice.locale.language in setOf("pt", "por")
    if (engine.setLanguage(Locale.forLanguageTag("pt-BR")) >= TextToSpeech.LANG_AVAILABLE) {
      val chosen = engine.voice
      if (chosen != null && local(chosen) && portuguese(chosen)) return true
    }
    val best = engine.voices.orEmpty().filter { portuguese(it) && local(it) }
      .maxWithOrNull(compareBy({ it.locale.country in setOf("BR", "BRA") }, { it.quality })) ?: return false
    return engine.setVoice(best) == TextToSpeech.SUCCESS
  }

  private fun next() {
    val engine = engine ?: return
    if (current != null) return
    val line = queue.removeFirstOrNull() ?: return close(true)
    current = line
    watch()
    var started = false
    guard {
      val target = target(line)
      target.parentFile?.mkdirs()
      started = engine.synthesizeToFile(line.text, Bundle(), File(target.parentFile, PARTIAL), name(line)) == TextToSpeech.SUCCESS
    }
    if (!started) finished(name(line), false)
  }

  private fun finished(id: String, success: Boolean) {
    val line = current?.takeIf { name(it) == id } ?: return
    current = null
    val target = target(line)
    val partial = File(target.parentFile, PARTIAL)
    // Durante a gravação, a conta pode ter mudado; e há vozes que "terminam" com um arquivo vazio.
    if (success && line in wanted && partial.length() > WAV_HEADER) partial.renameTo(target) else partial.delete()
    onChange()
    next()
  }

  private fun watch() {
    main.removeCallbacks(giveUp)
    main.postDelayed(giveUp, TIMEOUT_MILLIS)
  }

  /** O que ficou sem gravar é tentado de novo no próximo plano ou no próximo toque. */
  private fun close(able: Boolean) {
    main.removeCallbacks(giveUp)
    val old = engine
    engine = null
    ready = false
    current?.let { line -> guard { File(target(line).parentFile, PARTIAL).delete() } }
    current = null
    queue.clear()
    guard { old?.shutdown() }
    answer(able)
  }

  private fun answer(able: Boolean) {
    val waiting = checks.toList()
    checks.clear()
    waiting.forEach { guard { it(able) } }
  }

  private companion object {
    const val FOLDER = "alarme-voz"
    const val PARTIAL = "gravando.tmp"
    /** Mude ao mudar a voz ou o ritmo: as falas antigas são refeitas. */
    const val VERSION = 1
    /** Idosos entendem menos a fala rápida. */
    const val RATE = 0.85f
    const val TIMEOUT_MILLIS = 20_000L
    const val WAV_HEADER = 44L
  }
}
