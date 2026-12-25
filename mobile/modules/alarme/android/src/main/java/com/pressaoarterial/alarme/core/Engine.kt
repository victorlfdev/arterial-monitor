package com.pressaoarterial.alarme.core

import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * Máquina de estados dos avisos. Só [tick] faz algo tocar, e ele só é chamado pelo disparo do
 * AlarmManager (ou por um reinício): é essa origem que dá ao app o direito de iniciar o serviço.
 */
object Engine {
  const val RING_MILLIS = 60_000L
  const val INSISTENCES = 2
  const val MAX_TEST_SECONDS = 600
  private const val MINUTE = 60_000L

  /** Atraso até o qual ainda toca de verdade; depois disso, só avisa. */
  const val RING_LATE_MILLIS = 10 * MINUTE
  const val NOTIFY_LATE_MILLIS = 120 * MINUTE

  /** Folga para um disparo que chega alguns milissegundos antes da hora. */
  private const val TOLERANCE = 1_000L

  /** O disparo que encerra o toque se o serviço não o fizer. */
  private const val RING_BACKUP_MILLIS = 2_000L

  /** Relógio do aparelho ainda não acertado (volta a 1970 sem bateria): não avalia nada. */
  private const val MIN_VALID_NOW = 1_735_689_600_000L // 2025-01-01

  data class Tick(val state: State, /** Chaves que passaram a avisar agora. */ val fired: Set<String>)

  data class Wakes(/** setAlarmClock. */ val clock: Long?, /** setExactAndAllowWhileIdle. */ val exact: Long?)

  // Plano

  /**
   * Troca o plano. O que já devia ter avisado e ainda não avisou (disparo a caminho) vira uma
   * ocorrência pendente; o que está tocando ou adiado continua, a menos que tenha sido marcado ou removido,
   * ou que o lembrete tenha mudado de hora ou de dia.
   */
  fun setPlan(state: State, plan: Plan, now: Long, zone: ZoneId): State {
    val entries = plan.entries.associateBy { it.id }
    val due = due(state, now, zone)
    val live = supersede(state.live, due.filter { entries[it.id]?.minuteOfDay == it.minuteOfDay }).mapNotNull { occurrence ->
      if (occurrence.test) return@mapNotNull occurrence
      val entry = entries[occurrence.id]?.takeIf { it.minuteOfDay == occurrence.minuteOfDay } ?: return@mapNotNull null
      if (!Schedule.isScheduled(entry, occurrence.day) || isDone(entry, occurrence.day, plan.owner, state.actions)) null
      else occurrence.copy(alarm = entry.alarm)
    }
    return state.copy(
      plan = plan,
      live = live,
      handled = state.handled + due.map(::handledOf),
      // Um minuto de folga: quem cria às 8:00:20 um lembrete das 8:00 ainda é avisado.
      since = Schedule.localOf(now - MINUTE, zone)
    )
  }

  /** A fila de ações e o que já avisou ficam: a mesma conta pode voltar no mesmo minuto. */
  fun clear(state: State): State = state.copy(plan = null, live = emptyList(), since = null)

  fun ringTest(state: State, seconds: Int, now: Long, zone: ZoneId): State {
    val at = now + seconds.coerceIn(1, MAX_TEST_SECONDS) * 1_000L
    val local = Schedule.localOf(at, zone)
    val test = Occurrence(
      id = TEST_ID, day = local.toLocalDate(), minuteOfDay = local.hour * 60 + local.minute,
      kind = Kind.MEDICATION, alarm = true, phase = Phase.WAITING, at = at, test = true
    )
    return state.copy(live = state.live.filterNot { it.test } + test)
  }

  // Tempo

  /** @param restarted o aparelho ou o app acabou de reiniciar: nada mais está tocando nem na barra. */
  fun tick(state: State, now: Long, zone: ZoneId, restarted: Boolean = false): Tick {
    if (now < MIN_VALID_NOW) return Tick(state, emptySet())
    val snooze = snoozeMillis(state)
    val local = Schedule.localOf(now, zone)
    val due = due(state, now, zone)
    val fired = mutableSetOf<String>()

    val live = supersede(state.live.mapNotNull { settle(it, now, snooze, local.toLocalDate(), restarted) }, due)
      .mapNotNull { occurrence ->
        if (occurrence.phase != Phase.WAITING || occurrence.at > now + TOLERANCE) return@mapNotNull occurrence
        fire(occurrence, now, restarted)?.also { if (it.phase != Phase.UNMARKED) fired += it.key }
      }
    val rings = live.any { it.key in fired && it.phase == Phase.RINGING }

    return Tick(
      state.copy(
        // Quem já tocava segue junto do que chegou: uma tela, um som, um fim.
        live = live.map { if (rings && it.phase == Phase.RINGING) it.copy(at = now + RING_MILLIS) else it },
        handled = (state.handled + due.map(::handledOf)).filterTo(mutableSetOf()) {
          it.day in local.toLocalDate().minusDays(2)..local.toLocalDate().plusDays(1)
        },
        since = state.since?.let { minOf(it, local) }
      ),
      fired
    )
  }

  /** O aviso anterior do mesmo lembrete (de ontem, ou do horário antigo) sai quando chega o novo. */
  private fun supersede(live: List<Occurrence>, due: List<Occurrence>): List<Occurrence> {
    val ids = due.mapTo(mutableSetOf()) { it.id }
    return live.filterNot { it.id in ids } + due
  }

  /** Leva ao presente o que ficou para trás: toque vencido, relógio que voltou, reinício. */
  private fun settle(occurrence: Occurrence, now: Long, snooze: Long, today: LocalDate, restarted: Boolean): Occurrence? {
    if (occurrence.test && restarted) return null
    return when (occurrence.phase) {
      Phase.WAITING -> {
        val limit = if (occurrence.test) MAX_TEST_SECONDS * 1_000L else maxOf(snooze, MAX_SNOOZE_MILLIS)
        if (occurrence.at - now > limit) occurrence.copy(at = now + minOf(snooze, limit)) else occurrence
      }
      Phase.RINGING -> {
        val end = if (restarted) minOf(occurrence.at, now) else minOf(occurrence.at, now + RING_MILLIS)
        when {
          end > now + TOLERANCE -> occurrence.copy(at = end)
          occurrence.test -> null
          occurrence.round < INSISTENCES ->
            occurrence.copy(phase = Phase.WAITING, at = end + snooze, round = occurrence.round + 1)
          else -> occurrence.copy(phase = Phase.UNMARKED, at = now)
        }
      }
      Phase.POSTED, Phase.UNMARKED -> when {
        occurrence.day.isBefore(today.minusDays(1)) -> null
        restarted -> occurrence.copy(phase = Phase.UNMARKED)
        else -> occurrence
      }
    }
  }

  private fun fire(occurrence: Occurrence, now: Long, restarted: Boolean): Occurrence? {
    val late = now - occurrence.at
    return when {
      late > NOTIFY_LATE_MILLIS -> if (occurrence.seen) occurrence.copy(phase = Phase.UNMARKED, at = now) else null
      late > (if (restarted) MINUTE else RING_LATE_MILLIS) ->
        if (occurrence.test) null else occurrence.copy(phase = Phase.POSTED, at = now, seen = true, late = true)
      occurrence.alarm -> occurrence.copy(phase = Phase.RINGING, at = now + RING_MILLIS, seen = true)
      else -> occurrence.copy(phase = Phase.POSTED, at = now, seen = true)
    }
  }

  /** Ocorrências do plano que já deviam ter avisado e ainda não avisaram. */
  private fun due(state: State, now: Long, zone: ZoneId): List<Occurrence> {
    val plan = state.plan ?: return emptyList()
    if (now < MIN_VALID_NOW) return emptyList()
    return plan.entries.mapNotNull { entry ->
      pending(state, plan, entry, now, zone).firstOrNull()?.takeIf { it.second <= now + TOLERANCE }?.let { (day, at) ->
        Occurrence(entry.id, day, entry.minuteOfDay, entry.kind, entry.alarm, Phase.WAITING, at)
      }
    }
  }

  /** Dia e instante das ocorrências que ainda vão avisar, da mais antiga à mais nova. */
  private fun pending(state: State, plan: Plan, entry: Entry, now: Long, zone: ZoneId): Sequence<Pair<LocalDate, Long>> {
    val local = Schedule.localOf(now, zone)
    val since: LocalDateTime = state.since?.let { minOf(it, local) } ?: local
    // Com ciclo, vai direto de um dia dele ao outro: o próximo pode estar a meses daqui.
    val first = Schedule.cycleDay(entry, local.toLocalDate().minusDays(1))
    val step = (entry.everyDays ?: 1).toLong()
    // Cada dia já marcado ou avisado adia a busca em no máximo uma semana, ou um passo do ciclo.
    val limit = 9L + 7L * (entry.doneDays.size + 4)
    return (0L..limit).asSequence()
      .map { first.plusDays(it * step) }
      .filter { day ->
        Schedule.isScheduled(entry, day) &&
          !day.atTime(entry.hour, entry.minute).isBefore(since) &&
          Handled(entry.id, day, entry.minuteOfDay) !in state.handled &&
          !isDone(entry, day, plan.owner, state.actions)
      }
      .map { it to Schedule.instantOf(it, entry.minuteOfDay, zone) }
      .filter { (_, at) -> now - at <= NOTIFY_LATE_MILLIS }
  }

  fun nextWakes(state: State, now: Long, zone: ZoneId): Wakes {
    if (now < MIN_VALID_NOW) return Wakes(null, null)
    val waiting = state.live.filter { it.phase == Phase.WAITING }
    val plan = state.plan
    val next = plan?.entries.orEmpty().mapNotNull { entry ->
      pending(state, plan!!, entry, now, zone).firstOrNull()?.let { entry.alarm to it.second }
    }
    return Wakes(
      clock = (waiting.filter { it.alarm }.map { it.at } + next.filter { it.first }.map { it.second }).minOrNull(),
      exact = (
        waiting.filterNot { it.alarm }.map { it.at } + next.filterNot { it.first }.map { it.second } +
          state.ringing.map { it.at + RING_BACKUP_MILLIS }
        ).minOrNull()
    )
  }

  // Respostas da pessoa. As chaves vêm do que estava na tela ou no aviso em que ela tocou.

  fun take(state: State, keys: Set<String>, now: Long): State {
    val taken = state.live.filter { it.key in keys && it.kind == Kind.MEDICATION }
    val owner = state.plan?.owner
    val new = if (owner == null) emptyList() else taken.filter { occurrence ->
      !occurrence.test && state.actions.none { it.owner == owner && it.id == occurrence.id && it.day == occurrence.day }
    }.mapIndexed { index, it -> Action(state.lastSeq + index + 1, owner, it.id, it.day, now) }
    return state.copy(live = state.live - taken.toSet(), actions = state.actions + new, lastSeq = state.lastSeq + new.size)
  }

  /** Quem pede para lembrar está presente: a insistência recomeça do zero. */
  fun snooze(state: State, keys: Set<String>, now: Long): State = answer(state, keys) {
    it.copy(phase = Phase.WAITING, at = now + snoozeMillis(state), round = 0, late = false)
  }

  /**
   * "Lembrar em 10 min" tocado dentro do app, onde o aviso pode já ter saído da barra ou nem ter tocado.
   * Só para remédios do plano que valem no dia e ainda não foram marcados.
   */
  fun remind(state: State, ids: Set<String>, day: LocalDate, now: Long): State {
    val plan = state.plan ?: return state
    val again = plan.entries.filter {
      it.id in ids && it.kind == Kind.MEDICATION && Schedule.isScheduled(it, day) && !isDone(it, day, plan.owner, state.actions)
    }.map { Occurrence(it.id, day, it.minuteOfDay, it.kind, it.alarm, Phase.WAITING, now + snoozeMillis(state), seen = true) }
    val replaced = again.mapTo(mutableSetOf()) { it.id }
    return state.copy(live = state.live.filterNot { it.id in replaced } + again, handled = state.handled + again.map(::handledOf))
  }

  /** "Parar o som": não toca mais nesta ocorrência, mas deixa o aviso silencioso. */
  fun silence(state: State, keys: Set<String>, now: Long): State = answer(state, keys) {
    if (it.phase == Phase.RINGING || it.phase == Phase.WAITING) it.copy(phase = Phase.UNMARKED, at = now) else it
  }

  /** "Medir agora": cala; o aviso comum já cumpriu seu papel e sai. */
  fun open(state: State, keys: Set<String>, now: Long): State = silence(
    state.copy(live = state.live.filterNot { it.key in keys && it.phase == Phase.POSTED }), keys, now
  )

  /** Aviso arrastado para fora da barra. */
  fun dismiss(state: State, keys: Set<String>, now: Long): State = silence(
    state.copy(live = state.live.filterNot { it.key in keys && (it.phase == Phase.POSTED || it.phase == Phase.UNMARKED) }),
    keys, now
  )

  fun ack(state: State, upToSeq: Long): State {
    val acked = state.actions.filter { it.seq <= upToSeq }
    if (acked.isEmpty()) return state
    // Entre a confirmação e o próximo setPlan, o plano daqui ainda não sabe que o dia foi marcado.
    val plan = state.plan?.let { plan ->
      plan.copy(entries = plan.entries.map { entry ->
        val days = acked.filter { it.owner == plan.owner && it.id == entry.id }.map { it.day }
        if (days.isEmpty()) entry else entry.copy(doneDays = entry.doneDays + days)
      })
    }
    return state.copy(plan = plan, actions = state.actions - acked.toSet())
  }

  private inline fun answer(state: State, keys: Set<String>, change: (Occurrence) -> Occurrence) = state.copy(
    live = state.live.mapNotNull { if (it.key !in keys) it else if (it.test) null else change(it) }
  )

  // O que mostrar

  /** Um aviso na barra. O que está tocando não entra: é do serviço. */
  data class Note(val tag: String, val phase: Phase, val items: List<Occurrence>)

  fun notes(state: State): List<Note> = state.live
    .filter { it.phase != Phase.RINGING && it.seen }
    .groupBy { "${it.day}|${it.minuteOfDay}|${it.alarm}|${it.kind}|${it.phase}|${it.late}" }
    .map { (tag, items) -> Note(tag, items.first().phase, items) }

  data class Today(val scheduled: Int, val unmarked: Int, /** Próximo aviso de hoje. */ val next: Next?)
  data class Next(val at: Long, val ids: List<String>, val kinds: Set<Kind>)

  fun today(state: State, now: Long, zone: ZoneId): Today {
    val plan = state.plan ?: return Today(0, 0, null)
    val day = Schedule.localOf(now, zone).toLocalDate()
    val medications = plan.entries.filter { it.kind == Kind.MEDICATION && Schedule.isScheduled(it, day) }
    val upcoming = plan.entries.mapNotNull { entry ->
      pending(state, plan, entry, now, zone).firstOrNull()?.takeIf { it.first == day }
        ?.let { Triple(it.second, entry.id, entry.kind) }
    } + state.live.filter { it.phase == Phase.WAITING && !it.test && Schedule.localOf(it.at, zone).toLocalDate() == day }
      .map { Triple(it.at, it.id, it.kind) }
    val first = upcoming.minOfOrNull { it.first }
    return Today(
      scheduled = medications.size,
      unmarked = medications.count { !isDone(it, day, plan.owner, state.actions) },
      next = first?.let { at ->
        val together = upcoming.filter { it.first == at }
        Next(at, together.map { it.second }, together.mapTo(mutableSetOf()) { it.third })
      }
    )
  }

  private fun isDone(entry: Entry, day: LocalDate, owner: String, actions: List<Action>) =
    day in entry.doneDays || actions.any { it.owner == owner && it.id == entry.id && it.day == day }

  private fun handledOf(it: Occurrence) = Handled(it.id, it.day, it.minuteOfDay)
  private fun snoozeMillis(state: State) = (state.plan?.snoozeMinutes ?: 10).coerceIn(1, 60) * MINUTE

  private const val MAX_SNOOZE_MILLIS = 30 * MINUTE
  private const val TEST_ID = "teste"
}
