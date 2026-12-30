package com.pressaoarterial.alarme.core

import java.time.LocalDate
import java.time.LocalDateTime

/** Regras puras do alarme: nada aqui depende do Android. */

enum class Kind { MEDICATION, MEASUREMENT }

data class Entry(
  val id: String,
  val kind: Kind,
  val hour: Int,
  val minute: Int,
  /** Bit 0 = domingo … bit 6 = sábado. Com ciclo, é ignorado. */
  val weekdays: Int,
  val endsOn: LocalDate?,
  val alarm: Boolean,
  val doneDays: Set<LocalDate>,
  /** Ciclo: vale em [cycleStart] e a cada tantos dias. Os dois nulos ou os dois preenchidos. */
  val everyDays: Int? = null,
  val cycleStart: LocalDate? = null
) {
  val minuteOfDay get() = hour * 60 + minute
}

data class Plan(
  val owner: String,
  val entries: List<Entry>,
  val hideNames: Boolean,
  val snoozeMinutes: Int,
  /** O alarme fala o que está tocando. */
  val voice: Boolean = false
)

enum class Phase {
  /** Vai avisar em [Occurrence.at]: adiado, insistindo ou prestes a tocar. */
  WAITING,
  /** Tocando até [Occurrence.at]. */
  RINGING,
  /** Aviso comum na barra. */
  POSTED,
  /** Aviso silencioso de "ainda não marcado". */
  UNMARKED
}

/** Uma entrada em um dia, do momento em que avisa até ser marcada ou dispensada. */
data class Occurrence(
  val id: String,
  /** Dia do horário previsto; adiar para depois da meia-noite não o muda. */
  val day: LocalDate,
  val minuteOfDay: Int,
  val kind: Kind,
  val alarm: Boolean,
  val phase: Phase,
  val at: Long,
  /** Quantas vezes já insistiu. */
  val round: Int = 0,
  /** A pessoa já foi avisada dela ao menos uma vez. */
  val seen: Boolean = false,
  val late: Boolean = false,
  val test: Boolean = false
) {
  val key get() = "$id|$day"
}

/** Horário já avisado: impede repetição quando o relógio ou o fuso volta. */
data class Handled(val id: String, val day: LocalDate, val minuteOfDay: Int)

data class Action(val seq: Long, val owner: String, val id: String, val day: LocalDate, val at: Long)

data class State(
  val plan: Plan? = null,
  val live: List<Occurrence> = emptyList(),
  val handled: Set<Handled> = emptySet(),
  /** Horários anteriores a este, na hora local, não são deste plano. */
  val since: LocalDateTime? = null,
  val actions: List<Action> = emptyList(),
  val lastSeq: Long = 0,
  /** Contador de inicializações do aparelho quando o estado foi avaliado. */
  val bootCount: Int = -1
) {
  val ringing get() = live.filter { it.phase == Phase.RINGING }
}
