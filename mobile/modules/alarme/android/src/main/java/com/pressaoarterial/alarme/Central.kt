package com.pressaoarterial.alarme

import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import com.pressaoarterial.alarme.core.Engine
import com.pressaoarterial.alarme.core.Line
import com.pressaoarterial.alarme.core.Occurrence
import com.pressaoarterial.alarme.core.Plan
import com.pressaoarterial.alarme.core.State
import java.time.LocalDate
import java.time.ZoneId

/**
 * Dono do estado. Toda mudança passa por [change], que grava, rearma o AlarmManager e só então
 * mostra: se mostrar falhar, o próximo disparo já está garantido.
 */
@SuppressLint("StaticFieldLeak") // Só o contexto do aplicativo.
internal class Central private constructor(private val context: Context) {
  private val store = Store(context)
  private val alarms = Alarms(context)
  private val notices = Notices(context)
  private val main = Handler(Looper.getMainLooper())
  private val observers = mutableSetOf<() -> Unit>()

  private val volume = AlarmVolume(context)
  private val speaker = Speaker(context, volume)
  private val clips = VoiceClips(context, { store.unlocked }) { observers.toList().forEach { guard(it) } }

  private var serviceStartedAt = 0L

  /** O serviço não pôde tocar: quem faz o som é a notificação. */
  private var reserve = false

  @Volatile var onAction: (() -> Unit)? = null

  data class View(val state: State, val names: Map<String, Private>, val unlocked: Boolean) {
    val snoozeMinutes get() = state.plan?.snoozeMinutes ?: 10
    val hideNames get() = state.plan?.hideNames ?: false
    val voice get() = state.plan?.voice ?: false

    /** Agora, na tela e na voz, os nomes não aparecem. */
    fun hidden(context: Context) = !unlocked || (hideNames && context.getSystemService(KeyguardManager::class.java).isKeyguardLocked)
  }

  fun view(): View = synchronized(this) { View(store.load(), store.names(), store.unlocked) }

  // Entradas do JS

  fun setPlan(plan: Plan, names: Map<String, Private>) {
    change(durable = true) { state, now, zone ->
      store.saveNames(names)
      Engine.setPlan(state, plan, now, zone)
    }
    prepareVoice()
  }

  fun clearPlan() {
    change(durable = true) { state, _, _ ->
      store.saveNames(emptyMap())
      Engine.clear(state)
    }
    prepareVoice()
  }

  fun ringTest(seconds: Int) = change { state, now, zone -> Engine.ringTest(state, seconds, now, zone) }
  fun remind(ids: Set<String>, day: LocalDate) = change(durable = true) { state, now, _ -> Engine.remind(state, ids, day, now) }
  fun ack(upToSeq: Long) = change(durable = true) { state, _, _ -> Engine.ack(state, upToSeq) }

  // Respostas

  fun take(keys: Set<String>) {
    val shown = view()
    val before = shown.state.lastSeq
    change { state, now, _ -> Engine.take(state, keys, now) }
    if (view().state.lastSeq == before) return
    guard { onAction?.invoke() }
    // Depois de o toque parar, senão ele calaria a confirmação.
    if (shown.voice) onMain { say(Labels(context, shown, shown.hidden(context)).confirmation(shown.state.live.filter { it.key in keys })) }
    // Mesmo com o app aberto: o sistema pode congelá-lo antes de ele enviar.
    send(now = true)
  }

  /** Antes do primeiro desbloqueio não há como abrir os dados; o BOOT_COMPLETED, que vem depois dele, tenta de novo. */
  private fun send(now: Boolean) = guard {
    val view = view()
    if (view.unlocked && view.state.actions.isNotEmpty()) EnviarWorker.schedule(context, now)
  }

  fun snooze(keys: Set<String>) = change { state, now, _ -> Engine.snooze(state, keys, now) }
  fun silence(keys: Set<String>) = change { state, now, _ -> Engine.silence(state, keys, now) }
  fun open(keys: Set<String>) = change { state, now, _ -> Engine.open(state, keys, now) }
  fun dismiss(keys: Set<String>) = change { state, now, _ -> Engine.dismiss(state, keys, now) }

  // Voz

  /** Grava antes as falas do plano. Sem voz no aparelho, tudo segue como antes, só com o som. */
  private fun prepareVoice() = onMain { clips.prepare(view().let { Labels(context, it, false).allSpeech() }) }

  fun ringer(): Ringer {
    prepareVoice() // O que faltou ainda pode ficar pronto antes da primeira fala.
    return Ringer(context, volume, speaker, ::announce, ::useReserve)
  }

  private fun announce() {
    val view = view()
    if (view.voice) say(speech(view, view.state.ringing))
  }

  /** "Ouvir", na tela do alarme: vale mesmo com a voz automática desligada. */
  fun listen(items: List<Occurrence>) = say(speech(view(), items))

  /** Só quando diz tudo: um remédio sem fala gravada passaria despercebido. */
  fun canListen(items: List<Occurrence>): Boolean = speech(view(), items).all { clips.file(it) != null }

  fun checkVoice(result: (Boolean) -> Unit) = onMain {
    clips.check(result)
    prepareVoice() // A pessoa pode ter acabado de instalar a voz.
  }

  private fun speech(view: View, items: List<Occurrence>) = Labels(context, view, view.hidden(context)).speech(items)

  private fun say(lines: List<Line>) {
    val files = lines.map { clips.file(it) }
    // Dizer só parte dos nomes faria a pessoa esquecer os outros: fica só a primeira frase.
    speaker.play(if (null in files) listOfNotNull(files.firstOrNull()) else files.filterNotNull())
  }

  // Tempo

  /** Disparo do AlarmManager ou fim do toque. */
  fun tick(force: Boolean = true, replaced: Boolean = false) {
    var fired = emptySet<String>()
    // Entre o fim do disparo e o serviço no ar, nada mais segura o aparelho acordado.
    guard {
      context.getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "pressaoviva:disparo").acquire(10_000)
    }
    change(force, fired = { fired }) { state, now, zone ->
      Engine.tick(state, now, zone, restarted = replaced).also { fired = it.fired }.state
    }
    send(now = false) // O que ainda estiver na fila.
  }

  /**
   * @param durable falha ao gravar vai para quem chamou, em vez de só valer na memória.
   */
  private fun change(
    force: Boolean = false,
    durable: Boolean = false,
    fired: () -> Set<String> = { emptySet() },
    block: (State, Long, ZoneId) -> State
  ) {
    synchronized(this) {
      val now = System.currentTimeMillis()
      val zone = ZoneId.systemDefault()
      // Quem chegar primeiro depois de ligar o aparelho (até o app, antes do BOOT_COMPLETED) trata o reinício.
      val boot = bootCount()
      var restartFired = emptySet<String>()
      var state = store.load()
      val restarted = boot != state.bootCount
      if (restarted) {
        val known = state.bootCount != -1
        state = Engine.tick(state, now, zone, restarted = known).also { restartFired = it.fired }.state.copy(bootCount = boot)
      }
      val next = block(state, now, zone)
      var failure: Exception? = null
      try {
        store.save(next)
      } catch (error: Exception) {
        failure = error
      }
      guard { alarms.arm(Engine.nextWakes(next, now, zone), now, zone, force || restarted) }
      show(View(next, store.names(), store.unlocked), restartFired + fired(), now)
      if (durable) failure?.let { throw it }
    }
    main.post { observers.toList().forEach { guard(it) } }
  }

  private fun show(view: View, fired: Set<String>, now: Long) {
    guard { notices.sync(view, fired) }
    guard { ring(view, fired, now) }
    guard { NextAlertWidget.update(context, view) }
  }

  // Toque

  private fun ring(view: View, fired: Set<String>, now: Long) {
    val ringing = view.state.ringing
    if (ringing.isEmpty()) {
      reserve = false
      notices.cancelReserve()
      onMain { RingService.running?.finish() }
      return
    }
    val isNew = ringing.any { it.key in fired }
    val starting = now - serviceStartedAt in 0..10_000
    if (RingService.running != null) {
      onMain { RingService.running?.refresh() }
    } else if (isNew || (!reserve && !starting)) {
      serviceStartedAt = now
      reserve = !RingService.start(context)
    }
    if (reserve) notices.reserve(view)
    // Com o aparelho em uso, a tela cheia da notificação vira só uma faixa; dentro do app, dá para abrir direto.
    if (isNew && inForeground()) {
      guard { context.startActivity(Intent(context, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
  }

  private fun inForeground() = ActivityManager.RunningAppProcessInfo().also(ActivityManager::getMyMemoryState)
    .importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND

  /** Chamado pelo serviço quando ele não conseguiu ir ao primeiro plano ou emitir som. */
  fun useReserve() = synchronized(this) {
    if (store.load().ringing.isEmpty()) return@synchronized
    reserve = true
    guard { notices.reserve(view()) }
  }

  fun serviceReady() = synchronized(this) {
    reserve = false
    guard { notices.cancelReserve() }
  }

  /** Sem notificações ou sem tela cheia, abrir o app ainda leva à tela do alarme. */
  fun showScreenIfRinging(activity: Activity) {
    if (view().state.ringing.isNotEmpty()) guard { activity.startActivity(Intent(activity, AlarmActivity::class.java)) }
  }

  fun observe(observer: () -> Unit) { observers += observer }
  fun forget(observer: () -> Unit) { observers -= observer }

  private fun onMain(block: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post { guard(block) }
  }

  private fun bootCount() = Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, 0)

  fun status() = notices.status() + mapOf("exact" to alarms.canBeExact())

  companion object {
    @SuppressLint("StaticFieldLeak")
    @Volatile private var instance: Central? = null

    fun of(context: Context): Central = instance ?: synchronized(this) {
      instance ?: Central(context.applicationContext).also { instance = it }
    }
  }
}

internal val Collection<Occurrence>.keys get() = mapTo(mutableSetOf()) { it.key }
