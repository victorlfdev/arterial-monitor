package com.pressaoarterial.alarme

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.os.Build
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationCompat.Action
import com.pressaoarterial.alarme.core.Engine
import com.pressaoarterial.alarme.core.Kind
import com.pressaoarterial.alarme.core.Occurrence
import com.pressaoarterial.alarme.core.Phase

internal class Notices(private val context: Context) {
  private val manager = context.getSystemService(NotificationManager::class.java)

  /** Último conteúdo de cada aviso. Só na memória: contém nomes. */
  private val posted = mutableMapOf<String, String>()
  private var reserved: String? = null

  /** Deixa a barra igual ao estado. Só o que acabou de disparar faz som. */
  fun sync(view: Central.View, fired: Set<String>) {
    channels()
    val labels = Labels(context, view, view.hideNames)
    val wanted = Engine.notes(view.state).associateBy { it.tag }
    for ((tag, note) in wanted) guard {
      val sounds = note.phase == Phase.POSTED && note.items.any { it.key in fired }
      val title = title(note, labels)
      val text = labels.summary(note.items)
      val signature = "$title|$text|${note.items.keys.sorted()}|${view.snoozeMinutes}"
      if (!sounds && posted[tag] == signature) return@guard
      manager.notify(tag, NOTE_ID, build(view, note, labels, title, text, sounds))
      posted[tag] = signature
    }
    val shown = manager.activeNotifications.filter { it.id == NOTE_ID }.mapNotNull { it.tag }
    for (tag in (shown + posted.keys).toSet() - wanted.keys) {
      manager.cancel(tag, NOTE_ID)
      posted -= tag
    }
  }

  private fun title(note: Engine.Note, labels: Labels) = when (note.phase) {
    Phase.WAITING -> context.getString(R.string.alarme_de_novo_as, labels.clockAt(note.items.minOf { it.at }))
    Phase.UNMARKED -> labels.unmarked(note.items)
    else -> if (note.items.first().late) context.getString(R.string.alarme_atrasado, labels.clock(note.items.first().minuteOfDay))
      else labels.heading(note.items)
  }

  private fun build(
    view: Central.View, note: Engine.Note, labels: Labels, title: String, text: String, sounds: Boolean
  ): Notification {
    val keys = note.items.keys
    val alerts = note.phase == Phase.POSTED
    val url = view.names[note.items.first().id]?.openUrl
    return base(if (alerts) NOTICES else QUIET, title, text, labels, note.items)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(if (alerts) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_LOW)
      .setSilent(!sounds)
      .setContentIntent(Links.pending(context, url))
      .addAction(respond(note.items, labels))
      .apply {
        if (alerts) addAction(button(labels.snooze(), AlarmReceiver.SNOOZE, keys))
        if (note.phase == Phase.WAITING) {
          addAction(button(context.getString(R.string.alarme_nao_lembrar), AlarmReceiver.SILENCE, keys))
        } else {
          setDeleteIntent(AlarmReceiver.pending(context, AlarmReceiver.DISMISS, keys))
        }
      }
      .build()
  }

  // Tocando

  /** Aviso do serviço: sem som próprio, abre a tela cheia. */
  fun ringing(view: Central.View): Notification {
    channels()
    return ringing(view, RINGING).build()
  }

  /** O serviço pode ser chamado quando o toque já acabou, e mesmo assim precisa mostrar algo por um instante. */
  fun placeholder(): Notification {
    channels()
    return NotificationCompat.Builder(context, QUIET).setSmallIcon(R.drawable.alarme_icone)
      .setContentTitle(context.getString(R.string.alarme_tela)).setSilent(true).build()
  }

  /** Reserva: a própria notificação toca, em repetição, com o som de alarme. */
  fun reserve(view: Central.View) {
    channels()
    val signature = view.state.ringing.keys.sorted().toString()
    if (signature == reserved) return
    // Em ligação, o canal comum só dá o bipe discreto do sistema.
    val channel = if (inCall(context)) NOTICES else RESERVE
    val notification = ringing(view, channel).build()
    if (channel == RESERVE) notification.flags = notification.flags or Notification.FLAG_INSISTENT
    manager.notify(RESERVE_ID, notification)
    reserved = signature
  }

  fun cancelReserve() {
    reserved = null
    manager.cancel(RESERVE_ID)
  }

  private fun ringing(view: Central.View, channel: String): NotificationCompat.Builder {
    val items = view.state.ringing
    val keys = items.keys
    val labels = Labels(context, view, view.hideNames)
    val screen = PendingIntent.getActivity(
      context, 2, Intent(context, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), IMMUTABLE
    )
    return base(channel, labels.heading(items), labels.summary(items), labels, items)
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setOngoing(true)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setContentIntent(screen)
      .setFullScreenIntent(screen, true)
      // No Android 14+, dá para arrastar até o aviso de um serviço: vale como "Parar o som".
      .setDeleteIntent(AlarmReceiver.pending(context, AlarmReceiver.DISMISS, keys))
      .apply {
        if (items.any { !it.test }) {
          addAction(respond(items, labels))
          addAction(button(labels.snooze(), AlarmReceiver.SNOOZE, keys))
        }
        addAction(button(context.getString(R.string.alarme_parar_som), AlarmReceiver.SILENCE, keys))
      }
  }

  // Peças

  private fun base(channel: String, title: String, text: String, labels: Labels, items: List<Occurrence>) =
    NotificationCompat.Builder(context, channel)
      .setSmallIcon(R.drawable.alarme_icone)
      .setColor(context.getColor(R.color.alarme_accent))
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setShowWhen(false)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(
        NotificationCompat.Builder(context, channel)
          .setSmallIcon(R.drawable.alarme_icone)
          .setContentTitle(title)
          .setContentText(items.map { it.minuteOfDay }.distinct().sorted().joinToString(", ") { labels.clock(it) })
          .build()
      )

  /** "Tomei" se houver remédio; senão, "Medir agora". */
  private fun respond(items: List<Occurrence>, labels: Labels): Action {
    val medications = items.filter { it.kind == Kind.MEDICATION && !it.test }
    if (medications.isNotEmpty()) return button(labels.take(medications.size), AlarmReceiver.TAKE, medications.keys)
    return Action(0, context.getString(R.string.alarme_medir_agora), OpenActivity.pending(context, items.keys))
  }

  private fun button(label: String, action: String, keys: Set<String>) =
    Action(0, label, AlarmReceiver.pending(context, action, keys))

  private fun channels() {
    fun channel(id: String, name: Int, about: Int, importance: Int, change: NotificationChannel.() -> Unit = {}) =
      NotificationChannel(id, context.getString(name), importance).apply {
        description = context.getString(about)
        change()
      }
    val alarmSound = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    manager.createNotificationChannels(listOf(
      channel(RINGING, R.string.alarme_canal_tela, R.string.alarme_canal_tela_sobre, NotificationManager.IMPORTANCE_HIGH) {
        setSound(null, null)
        enableVibration(false)
      },
      channel(RESERVE, R.string.alarme_canal_reserva, R.string.alarme_canal_reserva_sobre, NotificationManager.IMPORTANCE_HIGH) {
        setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), alarmSound)
        enableVibration(true)
      },
      channel(NOTICES, R.string.alarme_canal_avisos, R.string.alarme_canal_avisos_sobre, NotificationManager.IMPORTANCE_HIGH) {
        enableVibration(true)
      },
      channel(QUIET, R.string.alarme_canal_silencioso, R.string.alarme_canal_silencioso_sobre, NotificationManager.IMPORTANCE_LOW)
    ))
  }

  fun status(): Map<String, Boolean> {
    channels()
    val open = listOf(RINGING, NOTICES).all {
      manager.getNotificationChannel(it)?.importance != NotificationManager.IMPORTANCE_NONE
    }
    return mapOf(
      "notifications" to (manager.areNotificationsEnabled() && open),
      "fullScreen" to (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || manager.canUseFullScreenIntent()),
      "batteryFree" to (context.getSystemService(PowerManager::class.java)
        .isIgnoringBatteryOptimizations(context.packageName))
    )
  }

  companion object {
    const val RINGING_ID = 4201
    private const val RESERVE_ID = 4202
    private const val NOTE_ID = 4203
    private const val RINGING = "alarme-tela"
    private const val RESERVE = "alarme-reserva"
    private const val NOTICES = "alarme-avisos"
    private const val QUIET = "alarme-silencioso"

    fun inCall(context: Context) =
      context.getSystemService(AudioManager::class.java).mode != AudioManager.MODE_NORMAL
  }
}
