package com.pressaoarterial.alarme.core

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

object Schedule {
  /**
   * Instante de um horário local. No horário de verão, a hora que não existe vira o instante em que
   * o relógio pula; a que existe duas vezes vale só na primeira.
   */
  fun instantOf(day: LocalDate, minuteOfDay: Int, zone: ZoneId): Long {
    val local = day.atTime(minuteOfDay / 60, minuteOfDay % 60)
    val transition = zone.rules.getTransition(local)
    if (transition != null && transition.isGap) return transition.instant.toEpochMilli()
    return local.atZone(zone).toInstant().toEpochMilli()
  }

  fun localOf(now: Long, zone: ZoneId): LocalDateTime = LocalDateTime.ofInstant(Instant.ofEpochMilli(now), zone)

  fun isScheduled(entry: Entry, day: LocalDate): Boolean {
    // DayOfWeek vai de 1 (segunda) a 7 (domingo).
    val bit = day.dayOfWeek.value % 7
    return entry.weekdays shr bit and 1 == 1 && (entry.endsOn == null || !day.isAfter(entry.endsOn))
  }
}
