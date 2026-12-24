package com.pressaoarterial.alarme

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.os.Build
import com.pressaoarterial.alarme.core.Engine
import com.pressaoarterial.alarme.core.Schedule
import java.time.ZoneId

/** Os três disparos do módulo no AlarmManager: o próximo alarme, o próximo aviso e a virada do dia. */
internal class Alarms(private val context: Context) {
  private class Armed(val at: Long, val since: Long)

  private val manager = context.getSystemService(AlarmManager::class.java)
  private val armed = mutableMapOf<String, Armed?>()

  fun canBeExact() = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager.canScheduleExactAlarms()

  /** @param force refaz mesmo o que parece igual: depois de um disparo, reinício ou troca de relógio. */
  fun arm(wakes: Engine.Wakes, now: Long, zone: ZoneId, force: Boolean) {
    if (force) armed.clear()
    guard { set(AlarmReceiver.ALARM, wakes.clock, now) }
    guard { set(AlarmReceiver.NOTICE, wakes.exact, now) }
    val midnight = Schedule.instantOf(Schedule.localOf(now, zone).toLocalDate().plusDays(1), 0, zone)
    guard { set(AlarmReceiver.DAY, midnight + 1_000, now) }
  }

  @SuppressLint("MissingPermission") // canBeExact() e o catch cobrem a falta dela.
  private fun set(action: String, at: Long?, now: Long) {
    val last = armed[action]
    // O sistema atrasa em até 5 s um disparo já vencido: refazê-lo a cada sync o empurraria para sempre.
    if (armed.containsKey(action) && last?.at == at && (at == null || at > now || now - last!!.since in 0..15_000)) return
    val intent = AlarmReceiver.pending(context, action)
    if (at == null) {
      manager.cancel(intent)
    } else if (action == AlarmReceiver.DAY) {
      manager.set(AlarmManager.RTC, at, intent)
    } else {
      try {
        if (!canBeExact()) throw SecurityException()
        if (action == AlarmReceiver.ALARM) {
          manager.setAlarmClock(AlarmManager.AlarmClockInfo(at, Links.app(context)), intent)
        } else {
          manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
        }
      } catch (_: SecurityException) {
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
      }
    }
    armed[action] = at?.let { Armed(it, now) }
  }
}

/** Uma falha em uma parte do aviso não pode impedir as outras. Não registra a mensagem: ela poderia citar um remédio. */
internal inline fun guard(block: () -> Unit) {
  try {
    block()
  } catch (error: Exception) {
    android.util.Log.w("Alarme", "Falha: ${error.javaClass.simpleName}")
  }
}

internal const val IMMUTABLE = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
