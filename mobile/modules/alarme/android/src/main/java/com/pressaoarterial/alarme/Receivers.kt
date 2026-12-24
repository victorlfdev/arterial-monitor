package com.pressaoarterial.alarme

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri

/** Disparos do AlarmManager e botões das notificações. */
class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = guard {
    val central = Central.of(context)
    val keys = intent.getStringArrayExtra(KEYS)?.toSet().orEmpty()
    when (intent.action) {
      ALARM, NOTICE, DAY -> central.tick()
      TAKE -> central.take(keys)
      SNOOZE -> central.snooze(keys)
      SILENCE -> central.silence(keys)
      DISMISS -> central.dismiss(keys)
    }
  }

  companion object {
    const val ALARM = "com.pressaoarterial.alarme.ALARM"
    const val NOTICE = "com.pressaoarterial.alarme.NOTICE"
    const val DAY = "com.pressaoarterial.alarme.DAY"
    const val TAKE = "com.pressaoarterial.alarme.TAKE"
    const val SNOOZE = "com.pressaoarterial.alarme.SNOOZE"
    const val SILENCE = "com.pressaoarterial.alarme.SILENCE"
    const val DISMISS = "com.pressaoarterial.alarme.DISMISS"
    const val KEYS = "keys"

    fun pending(context: Context, action: String): PendingIntent = PendingIntent.getBroadcast(
      context, 0, Intent(context, AlarmReceiver::class.java).setAction(action).addFlags(Intent.FLAG_RECEIVER_FOREGROUND), IMMUTABLE
    )

    /** Ação e conjunto de chaves formam a identidade: botões de avisos diferentes nunca se misturam. */
    fun pending(context: Context, action: String, keys: Set<String>): PendingIntent = PendingIntent.getBroadcast(
      context, 0,
      Intent(context, AlarmReceiver::class.java).setAction(action).setData(dataOf(keys))
        .putExtra(KEYS, keys.toTypedArray()).addFlags(Intent.FLAG_RECEIVER_FOREGROUND),
      IMMUTABLE
    )

    fun dataOf(keys: Set<String>): Uri = Uri.fromParts("alarme", keys.sorted().joinToString(","), null)
  }
}

/** O AlarmManager esquece tudo ao reiniciar, e guarda instantes, não horas locais. */
class SystemReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = guard {
    when (intent.action) {
      Intent.ACTION_LOCKED_BOOT_COMPLETED,
      Intent.ACTION_BOOT_COMPLETED,
      Intent.ACTION_TIME_CHANGED,
      Intent.ACTION_TIMEZONE_CHANGED,
      "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" -> Central.of(context).tick()
      Intent.ACTION_MY_PACKAGE_REPLACED -> Central.of(context).tick(replaced = true)
    }
  }
}
