package com.pressaoarterial.alarme

import com.pressaoarterial.alarme.core.Codec
import com.pressaoarterial.alarme.core.Engine
import com.pressaoarterial.alarme.core.Entry
import com.pressaoarterial.alarme.core.Kind
import com.pressaoarterial.alarme.core.Phase
import com.pressaoarterial.alarme.core.Plan
import com.pressaoarterial.alarme.core.Line
import com.pressaoarterial.alarme.core.Schedule
import com.pressaoarterial.alarme.core.Speech
import com.pressaoarterial.alarme.core.State
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

class EngineTest {
  private val zone = ZoneId.of("America/Sao_Paulo")
  private val monday = LocalDate.of(2026, 3, 2)

  private fun at(text: String, zone: ZoneId = this.zone) = LocalDateTime.parse(text).atZone(zone).toInstant().toEpochMilli()
  private fun entry(id: String = "a", hour: Int = 8, minute: Int = 0, weekdays: Int = 127, endsOn: LocalDate? = null,
    alarm: Boolean = true, done: Set<LocalDate> = emptySet(), kind: Kind = Kind.MEDICATION,
    every: Int? = null, from: LocalDate? = null) =
    Entry(id, kind, hour, minute, weekdays, endsOn, alarm, done, every, from)
  private fun plan(vararg entries: Entry, owner: String = "ana", snooze: Int = 10) = Plan(owner, entries.toList(), false, snooze)
  private fun start(vararg entries: Entry, now: String = "2026-03-02T07:00") =
    Engine.setPlan(State(), plan(*entries), at(now), zone)
  private fun State.tick(now: String, restarted: Boolean = false) = Engine.tick(this, at(now), zone, restarted)
  private fun State.phases() = live.associate { it.id to it.phase }

  // Horário

  @Test fun `o proximo disparo e o de hoje e depois o de amanha`() {
    val state = start(entry())
    assertEquals(at("2026-03-02T08:00"), Engine.nextWakes(state, at("2026-03-02T07:00"), zone).clock)
    val rung = Engine.take(state.tick("2026-03-02T08:00").state, setOf("a|$monday"), at("2026-03-02T08:00:10"))
    assertEquals(Engine.Wakes(at("2026-03-03T08:00"), null), Engine.nextWakes(rung, at("2026-03-02T08:00:10"), zone))
  }

  @Test fun `respeita dias da semana, ultimo dia e dias marcados`() {
    val wednesdayAndSunday = (1 shl 3) or 1
    val now = at("2026-03-02T07:00")
    assertEquals(at("2026-03-04T08:00"), Engine.nextWakes(start(entry(weekdays = wednesdayAndSunday)), now, zone).clock)
    assertEquals(at("2026-03-08T08:00"),
      Engine.nextWakes(start(entry(weekdays = wednesdayAndSunday, done = setOf(LocalDate.of(2026, 3, 4)))), now, zone).clock)
    assertNull(Engine.nextWakes(start(entry(weekdays = wednesdayAndSunday, endsOn = LocalDate.of(2026, 3, 3))), now, zone).clock)
    assertEquals(now + 3_600_000, Engine.nextWakes(start(entry(endsOn = monday)), now, zone).clock)
  }

  @Test fun `muitos dias marcados em lembrete semanal nao escondem o proximo`() {
    val mondays = (0L..9L).map { monday.plusWeeks(it) }.toSet()
    val state = start(entry(weekdays = 2, done = mondays))
    assertEquals(at("2026-05-11T08:00"), Engine.nextWakes(state, at("2026-03-02T07:00"), zone).clock)
  }

  @Test fun `toca todo dia por um ano sem o app abrir`() {
    var state = start(entry(), entry("b", 20, alarm = false))
    var now = at("2026-03-02T07:00")
    var rings = 0
    var posts = 0
    repeat(5_000) {
      val wakes = Engine.nextWakes(state, now, zone)
      val next = listOfNotNull(wakes.clock, wakes.exact).min()
      assertTrue(next > now)
      if (next >= at("2027-03-02T07:00")) return@repeat
      now = next
      val tick = Engine.tick(state, now, zone)
      state = tick.state
      tick.fired.forEach { if (it.startsWith("a")) rings++ else posts++ }
    }
    assertEquals(365 * 3, rings)
    assertEquals(365, posts)
    assertTrue(state.handled.size < 10)
  }

  @Test fun `hora que nao existe no horario de verao toca no instante em que o relogio pula, uma vez`() {
    // Em 4/11/2018, São Paulo pulou de 0:00 para 1:00. Usa 2026 em Nova York, com o pulo das 2:00 às 3:00.
    val gapDay = LocalDate.of(2018, 11, 4)
    assertEquals(at("2018-11-04T01:00"), Schedule.instantOf(gapDay, 30, zone))
    val newYork = ZoneId.of("America/New_York")
    val before = at("2026-03-08T01:00", newYork)
    val state = Engine.setPlan(State(), plan(entry(hour = 2, minute = 30)), before, newYork)
    val jump = at("2026-03-08T03:00", newYork)
    assertEquals(jump, Engine.nextWakes(state, before, newYork).clock)
    val tick = Engine.tick(state, jump, newYork)
    assertEquals(setOf("a|2026-03-08"), tick.fired)
    val quiet = Engine.silence(tick.state, tick.fired, jump)
    assertEquals(at("2026-03-09T02:30", newYork), Engine.nextWakes(quiet, jump, newYork).clock)
  }

  @Test fun `hora que existe duas vezes toca so na primeira`() {
    val newYork = ZoneId.of("America/New_York")
    val first = Schedule.instantOf(LocalDate.of(2026, 11, 1), 90, newYork)
    val state = Engine.setPlan(State(), plan(entry(hour = 1, minute = 30, alarm = false)), first - 3_600_000, newYork)
    val tick = Engine.tick(state, first, newYork)
    assertEquals(1, tick.fired.size)
    assertTrue(Engine.tick(tick.state, first + 3_600_000, newYork).fired.isEmpty())
  }

  // Ciclo

  /** Dias em que toca, só com os disparos do AlarmManager, sem o app abrir. */
  private fun ringDays(entry: Entry, from: String, until: String, zone: ZoneId = this.zone): List<String> {
    var now = at(from, zone)
    var state = Engine.setPlan(State(), plan(entry), now, zone)
    val days = mutableListOf<String>()
    while (true) {
      val next = Engine.nextWakes(state, now, zone).clock ?: return days
      if (next >= at(until, zone)) return days
      assertTrue(next > now)
      now = next
      val tick = Engine.tick(state, now, zone)
      days += tick.fired.map { it.substringAfter("|") }
      state = Engine.silence(tick.state, tick.fired, now)
    }
  }

  @Test fun `dia sim, dia nao passa pela virada do mes e do ano`() {
    assertEquals(listOf("2026-12-28", "2026-12-30", "2027-01-01", "2027-01-03"),
      ringDays(entry(every = 2, from = LocalDate.of(2026, 12, 28)), "2026-12-27T07:00", "2027-01-05T07:00"))
    // Fevereiro de 28 e de 29 dias.
    assertEquals(listOf("2026-02-27", "2026-03-01"),
      ringDays(entry(every = 2, from = LocalDate.of(2026, 2, 27)), "2026-02-27T07:00", "2026-03-03T07:00"))
    assertEquals(listOf("2028-02-27", "2028-02-29", "2028-03-02"),
      ringDays(entry(every = 2, from = LocalDate.of(2028, 2, 27)), "2028-02-27T07:00", "2028-03-04T07:00"))
  }

  @Test fun `a cada 90 dias toca por dois anos sem o app abrir`() {
    val expected = (0L..8L).map { monday.plusDays(it * 90).toString() }
    assertEquals(expected, ringDays(entry(every = 90, from = monday), "2026-03-02T07:00", "2028-03-01T07:00"))
  }

  @Test fun `a cada 90 dias arma o proximo no dia seguinte a dose, mesmo com dias marcados`() {
    val next = at("2026-05-31T08:00")
    val now = at("2026-03-03T07:00")
    assertEquals(next, Engine.nextWakes(start(entry(every = 90, from = monday), now = "2026-03-03T07:00"), now, zone).clock)
    assertEquals(next, Engine.nextWakes(start(entry(every = 90, from = monday, alarm = false), now = "2026-03-03T07:00"), now, zone).exact)
    val done = setOf(monday, monday.plusDays(90), monday.plusDays(180))
    assertEquals(at("2026-11-27T08:00"),
      Engine.nextWakes(start(entry(every = 90, from = monday, done = done), now = "2026-03-03T07:00"), now, zone).clock)
  }

  @Test fun `ciclo so comeca no primeiro dia, por mais longe que esteja`() {
    val early = entry(every = 3, from = LocalDate.of(2027, 6, 10))
    assertFalse(Schedule.isScheduled(early, LocalDate.of(2027, 6, 7)))
    assertEquals(at("2027-06-10T08:00"), Engine.nextWakes(start(early), at("2026-03-02T07:00"), zone).clock)
    assertEquals(0, Engine.today(start(early), at("2026-03-02T07:00"), zone).scheduled)
  }

  @Test fun `ciclo respeita o ultimo dia, inclusive`() {
    val from = "2026-03-02T07:00"
    assertEquals(listOf("2026-03-02", "2026-03-05", "2026-03-08"),
      ringDays(entry(every = 3, from = monday, endsOn = LocalDate.of(2026, 3, 8)), from, "2027-03-02T07:00"))
    assertEquals(listOf("2026-03-02", "2026-03-05"),
      ringDays(entry(every = 3, from = monday, endsOn = LocalDate.of(2026, 3, 7)), from, "2027-03-02T07:00"))
    assertNull(Engine.nextWakes(start(entry(every = 3, from = monday, endsOn = monday.minusDays(1))), at(from), zone).clock)
  }

  @Test fun `ciclo ignora os dias da semana`() {
    assertEquals(at("2026-03-04T08:00"),
      Engine.nextWakes(start(entry(weekdays = 2, every = 2, from = monday, done = setOf(monday))), at("2026-03-02T07:00"), zone).clock)
  }

  @Test fun `ciclo conta dias de calendario no horario de verao`() {
    val newYork = ZoneId.of("America/New_York")
    // Os relógios mudam em 8/3 (o dia tem 23 horas, e 2:30 não existe) e em 1/11 (25 horas, e 1:30 existe duas vezes).
    assertEquals(listOf("2026-03-06", "2026-03-08", "2026-03-10"),
      ringDays(entry(hour = 2, minute = 30, every = 2, from = LocalDate.of(2026, 3, 6)), "2026-03-06T00:00", "2026-03-12T00:00", newYork))
    assertEquals(listOf("2026-10-30", "2026-11-01", "2026-11-03"),
      ringDays(entry(hour = 1, minute = 30, every = 2, from = LocalDate.of(2026, 10, 30)), "2026-10-30T00:00", "2026-11-05T00:00", newYork))
  }

  @Test fun `atraso de ciclo que passa da meia-noite ainda avisa`() {
    val state = start(entry(hour = 23, minute = 30, every = 90, from = monday))
    val late = state.tick("2026-03-03T00:30", restarted = true)
    assertEquals(setOf("a|$monday"), late.fired)
    assertTrue(late.state.live.single().late)
  }

  @Test fun `mudar o ciclo tira o aviso de um dia que saiu do esquema`() {
    val rung = start(entry(every = 2, from = monday)).tick("2026-03-02T08:00").state
    val key = setOf("a|$monday")
    val now = at("2026-03-02T08:00:10")
    val tomorrow = entry(every = 3, from = monday.plusDays(1))
    // Tocando, adiado e silencioso.
    for (state in listOf(rung, Engine.snooze(rung, key, now), Engine.silence(rung, key, now))) {
      assertEquals(state.live, Engine.setPlan(state, plan(entry(every = 5, from = monday)), now, zone).live)
      val moved = Engine.setPlan(state, plan(tomorrow), now, zone)
      assertTrue(moved.live.isEmpty())
      assertEquals(Engine.Wakes(at("2026-03-03T08:00"), null), Engine.nextWakes(moved, now, zone))
      assertTrue(Engine.remind(moved, setOf("a"), monday, now).live.isEmpty())
    }
    // Com o disparo ainda a caminho.
    val coming = Engine.setPlan(start(entry(every = 2, from = monday)), plan(tomorrow), at("2026-03-02T08:00:01"), zone)
    assertTrue(coming.live.isEmpty())
    assertTrue(coming.tick("2026-03-02T08:00:02").fired.isEmpty())
  }

  @Test fun `trocar entre todo dia e ciclo vale nos dois sentidos`() {
    val rung = start(entry()).tick("2026-03-02T08:00").state
    val now = at("2026-03-02T08:00:10")
    val cycle = Engine.setPlan(rung, plan(entry(every = 90, from = monday.minusDays(1))), now, zone)
    assertTrue(cycle.live.isEmpty())
    assertEquals(at("2026-05-30T08:00"), Engine.nextWakes(cycle, now, zone).clock)
    // De volta a todo dia, o que já tocou hoje não repete.
    val daily = Engine.setPlan(cycle, plan(entry()), at("2026-03-02T08:00:20"), zone)
    assertEquals(at("2026-03-03T08:00"), Engine.nextWakes(daily, now, zone).clock)
  }

  // Agrupamento

  @Test fun `mesmo horario toca junto e o segundo horario entra no mesmo toque`() {
    val state = start(entry("a"), entry("b"), entry("c", 8, 1), entry("n", alarm = false))
    val first = state.tick("2026-03-02T08:00")
    assertEquals(setOf("a", "b"), first.state.ringing.map { it.id }.toSet())
    assertEquals(Phase.POSTED, first.state.phases()["n"])
    val second = first.state.tick("2026-03-02T08:00:58")
    assertTrue(second.fired.isEmpty())
    val joined = first.state.copy(live = first.state.live.map { if (it.phase == Phase.RINGING) it.copy(at = it.at + 30_000) else it })
      .tick("2026-03-02T08:01")
    assertEquals(setOf("a", "b", "c"), joined.state.ringing.map { it.id }.toSet())
    assertEquals(setOf(at("2026-03-02T08:02")), joined.state.ringing.map { it.at }.toSet())
    assertEquals(setOf("c|$monday"), joined.fired)
  }

  // Insistência

  @Test fun `sem resposta toca tres vezes e deixa o aviso silencioso`() {
    var state = start(entry()).tick("2026-03-02T08:00").state
    state = state.tick("2026-03-02T08:01").state
    assertEquals(Phase.WAITING, state.live.single().phase)
    assertEquals(at("2026-03-02T08:11"), Engine.nextWakes(state, at("2026-03-02T08:01"), zone).clock)
    state = state.tick("2026-03-02T08:11").state
    assertEquals(Phase.RINGING, state.live.single().phase)
    state = state.tick("2026-03-02T08:12").state.tick("2026-03-02T08:22").state
    assertEquals(Phase.RINGING, state.live.single().phase)
    state = state.tick("2026-03-02T08:23").state
    assertEquals(Phase.UNMARKED, state.live.single().phase)
    assertEquals(at("2026-03-03T08:00"), Engine.nextWakes(state, at("2026-03-02T08:23"), zone).clock)
    assertEquals(listOf(Phase.UNMARKED), Engine.notes(state).map { it.phase })
  }

  @Test fun `parar o som nao insiste mas deixa o aviso`() {
    val rung = start(entry()).tick("2026-03-02T08:00")
    val state = Engine.silence(rung.state, rung.fired, at("2026-03-02T08:00:05"))
    assertEquals(Phase.UNMARKED, state.live.single().phase)
    assertTrue(state.tick("2026-03-02T08:30").fired.isEmpty())
  }

  @Test fun `adiar passa da meia-noite com o dia previsto e recomeca a insistencia`() {
    val rung = start(entry(hour = 23, minute = 55), now = "2026-03-02T12:00").tick("2026-03-02T23:55")
    var state = Engine.snooze(rung.state, rung.fired, at("2026-03-02T23:55:30"))
    val again = state.tick("2026-03-03T00:05:30")
    assertEquals(rung.fired, again.fired)
    state = Engine.take(again.state, again.fired, at("2026-03-03T00:06"))
    assertEquals(monday, state.actions.single().day)
    assertEquals(at("2026-03-03T23:55"), Engine.nextWakes(state, at("2026-03-03T00:06"), zone).clock)
  }

  @Test fun `o aviso de ontem sai quando chega o de hoje`() {
    val old = start(entry()).tick("2026-03-02T08:00").let { Engine.silence(it.state, it.fired, at("2026-03-02T08:01")) }
    val state = old.tick("2026-03-03T08:00").state
    assertEquals(listOf(LocalDate.of(2026, 3, 3)), state.live.map { it.day })
  }

  // setPlan

  @Test fun `setPlan durante o toque nao cala nem repete`() {
    var state = start(entry(), entry("b")).tick("2026-03-02T08:00").state
    val before = state.ringing
    repeat(5) { state = Engine.setPlan(state, plan(entry(), entry("b")), at("2026-03-02T08:00:0$it"), zone) }
    assertEquals(before, state.ringing)
    assertTrue(state.tick("2026-03-02T08:00:10").fired.isEmpty())
  }

  @Test fun `setPlan durante o toque tira o que foi marcado ou removido`() {
    val state = start(entry(), entry("b"), entry("c")).tick("2026-03-02T08:00").state
    val next = Engine.setPlan(state, plan(entry(done = setOf(monday)), entry("c")), at("2026-03-02T08:00:05"), zone)
    assertEquals(listOf("c"), next.ringing.map { it.id })
  }

  @Test fun `setPlan entre a hora e o disparo nao perde o alarme`() {
    var state = start(entry())
    // Várias trocas, inclusive depois da folga de um minuto.
    for (time in listOf("08:00:00", "08:00:01", "08:01:30", "08:03:00")) {
      state = Engine.setPlan(state, plan(entry()), at("2026-03-02T$time"), zone)
      assertTrue(Engine.nextWakes(state, at("2026-03-02T$time"), zone).clock!! <= at("2026-03-02T$time"))
    }
    assertTrue(Engine.notes(state).isEmpty())
    val tick = state.tick("2026-03-02T08:03:01")
    assertEquals(setOf("a|$monday"), tick.fired)
    assertEquals(1, tick.state.ringing.size)
    assertTrue(Engine.setPlan(tick.state, plan(entry()), at("2026-03-02T08:03:02"), zone).tick("2026-03-02T08:03:03").fired.isEmpty())
  }

  @Test fun `setPlan entre a hora e o disparo respeita marcado, removido e horario trocado`() {
    val state = start(entry(), entry("b"), entry("c"))
    val next = Engine.setPlan(state, plan(entry(done = setOf(monday)), entry("c", 9)), at("2026-03-02T08:00:01"), zone)
    assertTrue(next.live.isEmpty())
    assertTrue(next.tick("2026-03-02T08:00:02").fired.isEmpty())
    assertEquals(setOf("c|$monday"), next.tick("2026-03-02T09:00").fired)
  }

  @Test fun `limpar e refazer no mesmo minuto nao repete`() {
    val rung = start(entry()).tick("2026-03-02T08:00")
    val marked = Engine.clear(rung.state)
    assertTrue(marked.live.isEmpty())
    val back = Engine.setPlan(marked, plan(entry()), at("2026-03-02T08:00:30"), zone)
    assertTrue(back.tick("2026-03-02T08:00:31").fired.isEmpty())
  }

  @Test fun `lembrete novo com hora passada espera amanha, salvo no proprio minuto`() {
    assertTrue(start(entry(), now = "2026-03-02T09:00").tick("2026-03-02T09:00:01").fired.isEmpty())
    assertEquals(1, start(entry(), now = "2026-03-02T08:00:20").tick("2026-03-02T08:00:21").fired.size)
  }

  @Test fun `mudar para mais tarde no mesmo dia toca de novo e substitui o anterior`() {
    val rung = start(entry()).tick("2026-03-02T08:00")
    val edited = Engine.setPlan(Engine.silence(rung.state, rung.fired, at("2026-03-02T08:01")), plan(entry(hour = 9)), at("2026-03-02T08:02"), zone)
    val tick = edited.tick("2026-03-02T09:00")
    assertEquals(1, tick.state.live.size)
    assertEquals(9 * 60, tick.state.ringing.single().minuteOfDay)
  }

  @Test fun `trocar de dono com o mesmo lembrete nao cala`() {
    val rung = start(entry()).tick("2026-03-02T08:00")
    val state = Engine.setPlan(rung.state, plan(entry(), owner = "bia"), at("2026-03-02T08:00:05"), zone)
    assertEquals(1, state.ringing.size)
    assertEquals("bia", Engine.take(state, rung.fired, at("2026-03-02T08:00:06")).actions.single().owner)
  }

  // Marcar

  @Test fun `tomei entra na fila uma vez e so sai com ack`() {
    val rung = start(entry(), entry("b")).tick("2026-03-02T08:00")
    var state = Engine.take(rung.state, setOf("a|$monday"), at("2026-03-02T08:00:05"))
    state = Engine.take(state, setOf("a|$monday"), at("2026-03-02T08:00:06"))
    assertEquals(listOf(1L), state.actions.map { it.seq })
    assertEquals(listOf("b"), state.ringing.map { it.id })
    state = Engine.take(Engine.ack(state, 1), rung.fired, at("2026-03-02T08:00:09"))
    assertEquals(listOf(2L to "b"), state.actions.map { it.seq to it.id })
    assertEquals(0, Engine.today(state, at("2026-03-02T08:01"), zone).unmarked)
    assertEquals(state.actions, Engine.clear(state).actions)
  }

  @Test fun `medicao nao gera tomei`() {
    val rung = start(entry("measure-morning", kind = Kind.MEASUREMENT, alarm = false)).tick("2026-03-02T08:00")
    assertTrue(Engine.take(rung.state, rung.fired, 0).actions.isEmpty())
    assertTrue(Engine.open(rung.state, rung.fired, 0).live.isEmpty())
  }

  @Test fun `arrastar o aviso o dispensa, e o que toca vira silencioso`() {
    val rung = start(entry(), entry("n", alarm = false)).tick("2026-03-02T08:00")
    val state = Engine.dismiss(rung.state, rung.fired, at("2026-03-02T08:00:05"))
    assertEquals(mapOf("a" to Phase.UNMARKED), state.phases())
  }

  // Reinício, relógio e fuso

  @Test fun `perdido com o aparelho desligado avisa ate duas horas`() {
    val state = start(entry())
    val soon = state.tick("2026-03-02T09:30", restarted = true).state.live.single()
    assertEquals(Phase.POSTED, soon.phase)
    assertTrue(soon.late)
    assertTrue(state.tick("2026-03-02T10:01", restarted = true).state.live.isEmpty())
  }

  @Test fun `reinicio na hora exata toca de verdade`() {
    assertEquals(1, start(entry()).tick("2026-03-02T08:00:20", restarted = true).state.ringing.size)
  }

  @Test fun `reinicio durante o toque continua a insistencia e o aviso comum fica silencioso`() {
    val rung = start(entry(), entry("n", alarm = false)).tick("2026-03-02T08:00").state
    val state = rung.tick("2026-03-02T08:00:40", restarted = true).state
    assertEquals(mapOf("a" to Phase.WAITING, "n" to Phase.UNMARKED), state.phases())
    assertEquals(1, state.tick("2026-03-02T08:11").state.ringing.size)
  }

  @Test fun `oito horas continua oito horas no novo fuso, sem repetir`() {
    val manaus = ZoneId.of("America/Manaus") // uma hora a menos
    val state = start(entry())
    assertEquals(at("2026-03-02T08:00", manaus), Engine.nextWakes(state, at("2026-03-02T07:10"), manaus).clock)
    val rung = state.tick("2026-03-02T08:00").let { Engine.silence(it.state, it.fired, at("2026-03-02T08:01")) }
    val again = Engine.tick(rung, at("2026-03-02T08:00", manaus), manaus)
    assertTrue(again.fired.isEmpty())
    assertEquals(at("2026-03-03T08:00", manaus), Engine.nextWakes(again.state, at("2026-03-02T08:00", manaus), manaus).clock)
  }

  @Test fun `fuso que pula o horario avisa como atrasado`() {
    val noronha = ZoneId.of("America/Noronha") // uma hora a mais
    val state = start(entry(), now = "2026-03-02T07:20")
    val tick = Engine.tick(state, at("2026-03-02T07:30"), noronha)
    assertEquals(Phase.POSTED, tick.state.live.single().phase)
  }

  @Test fun `relogio adiantado por engano e corrigido nao cala os proximos dias`() {
    val ahead = start(entry()).tick("2027-06-01T08:00").state
    val snoozed = Engine.snooze(ahead, ahead.live.map { it.key }.toSet(), at("2027-06-01T08:00:10"))
    val back = snoozed.tick("2026-03-02T07:30").state
    assertTrue(Engine.nextWakes(back, at("2026-03-02T07:30"), zone).clock!! <= at("2026-03-02T08:00"))
    assertTrue("a|$monday" in back.tick("2026-03-02T08:00").fired)
  }

  @Test fun `relogio zerado nao altera nada`() {
    val state = start(entry())
    assertEquals(state, Engine.tick(state, 0, zone, true).state)
    assertEquals(Engine.Wakes(null, null), Engine.nextWakes(state, 0, zone))
  }

  // Teste, widget e disco

  @Test fun `alarme de teste sobrevive ao setPlan, toca uma vez e nao gera acao`() {
    val now = at("2026-03-02T12:00")
    var state = Engine.ringTest(start(entry()), 5, now, zone)
    state = Engine.setPlan(state, plan(entry()), now + 1_000, zone)
    assertEquals(now + 5_000, Engine.nextWakes(state, now, zone).clock)
    val rung = Engine.tick(state, now + 5_000, zone)
    assertEquals(1, rung.state.ringing.size)
    assertTrue(Engine.tick(rung.state, now + 65_000, zone).state.live.isEmpty())
    assertTrue(Engine.take(rung.state, rung.fired, now).actions.isEmpty())
  }

  @Test fun `resumo de hoje`() {
    val state = start(entry(done = setOf(monday)), entry("b", 9), entry("c", 9), entry("m", 7, 30, kind = Kind.MEASUREMENT), entry("d", 6))
    val today = Engine.today(state, at("2026-03-02T07:20"), zone)
    assertEquals(4, today.scheduled)
    assertEquals(3, today.unmarked)
    assertEquals(null, Engine.today(state, at("2026-03-02T12:00"), zone).next)
    assertEquals(listOf("m"), today.next!!.ids)
  }

  @Test fun `estado vai e volta do disco`() {
    val rung = start(entry(endsOn = monday, done = setOf(monday.minusDays(1))), entry("b"), entry("c", every = 90, from = monday)).tick("2026-03-02T08:00")
    val state = Engine.take(rung.state, setOf("b|$monday"), at("2026-03-02T08:00:05")).copy(bootCount = 7)
    assertEquals(state, Codec.decode(Codec.encode(state)))
    assertEquals(State(), Codec.decode(Codec.encode(State())))
    assertFalse(Codec.encode(state).contains("title"))
  }

  @Test fun `a voz sobrevive a gravacao e fica desligada no estado de versoes sem ela`() {
    val state = Engine.setPlan(State(), plan(entry()).copy(voice = true), at("2026-03-02T07:00"), zone)
    val text = Codec.encode(state)
    assertTrue(Codec.decode(text).plan!!.voice)
    assertFalse(Codec.decode(text.replace("\"voice\":true,", "").replace(",\"voice\":true", "")).plan!!.voice)
  }

  @Test fun `a fala diz nome e dose, sem repetir o remedio nem revelar nomes escondidos`() {
    val losartana = Speech.medication(" Losartana ", "50 mg.")
    assertEquals(Line("Losartana, 50 mg.", private = true), losartana)
    assertEquals("Anlodipino.", Speech.medication("Anlodipino", " ").text)
    assertEquals(listOf(Line("Hora."), losartana), Speech.announce("Hora.", listOf(losartana, losartana), hide = false))
    assertEquals(listOf(Line("Hora.")), Speech.announce("Hora.", listOf(losartana), hide = true))
  }

  @Test fun `estado gravado por versao sem ciclo continua tocando`() {
    val old = """{"plan":{"owner":"ana","hideNames":false,"snooze":10,"entries":[{"id":"a","kind":"MEDICATION","hour":8,"minute":0,
      "weekdays":127,"endsOn":"2026-03-05","alarm":true,"done":["2026-03-01"]}]},"live":[],"handled":[],"since":"2026-03-02T06:59",
      "actions":[],"lastSeq":0,"bootCount":3}"""
    val state = Codec.decode(old)
    assertEquals(entry(endsOn = LocalDate.of(2026, 3, 5), done = setOf(monday.minusDays(1))), state.plan!!.entries.single())
    assertEquals(setOf("a|$monday"), state.tick("2026-03-02T08:00", restarted = true).fired)
  }

  @Test fun `lembrete editado nao toca na hora, no dia nem do jeito antigos`() {
    val rung = start(entry()).tick("2026-03-02T08:00").state
    val snoozed = Engine.snooze(rung, setOf("a|$monday"), at("2026-03-02T08:00:10"))
    fun edit(entry: Entry) = Engine.setPlan(snoozed, plan(entry), at("2026-03-02T08:03"), zone)
    val later = edit(entry(hour = 20))
    assertTrue(later.live.isEmpty())
    assertEquals(at("2026-03-02T20:00"), Engine.nextWakes(later, at("2026-03-02T08:03"), zone).clock)
    assertTrue(edit(entry(weekdays = 127 and 2.inv())).live.isEmpty())
    assertFalse(edit(entry(alarm = false)).live.single().alarm)
    assertEquals(snoozed.live, edit(entry()).live)
  }

  // "Lembrar em 10 min" de dentro do app

  @Test fun `lembrar de novo pelo app toca depois da soneca, mesmo sem aviso na barra`() {
    val quiet = Engine.silence(start(entry()).tick("2026-03-02T08:00").state, setOf("a|$monday"), at("2026-03-02T08:00:10"))
    val dismissed = Engine.dismiss(quiet, setOf("a|$monday"), at("2026-03-02T08:01"))
    assertTrue(dismissed.live.isEmpty())
    val again = Engine.remind(dismissed, setOf("a"), monday, at("2026-03-02T11:00"))
    assertEquals(at("2026-03-02T11:10"), Engine.nextWakes(again, at("2026-03-02T11:00"), zone).clock)
    val rung = again.tick("2026-03-02T11:10").state
    assertEquals(mapOf("a" to Phase.RINGING), rung.phases())
    assertEquals(monday, Engine.take(rung, setOf("a|$monday"), at("2026-03-02T11:10:05")).actions.single().day)
  }

  @Test fun `lembrar de novo cala o que toca e ignora o que ja foi marcado, desligado ou nao vale no dia`() {
    val ringing = start(entry(), entry("b", done = setOf(monday)), entry("c", weekdays = 1), entry("m", kind = Kind.MEASUREMENT)).tick("2026-03-02T08:00").state
    val state = Engine.remind(ringing, setOf("a", "b", "c", "m", "x"), monday, at("2026-03-02T08:00:20"))
    assertEquals(listOf("a"), state.live.filter { it.phase == Phase.WAITING }.map { it.id })
    assertEquals(State(), Engine.remind(State(), setOf("a"), monday, at("2026-03-02T08:00")))
  }

  @Test fun `lembrar de novo na hora exata nao avisa em dobro`() {
    val state = Engine.remind(start(entry()), setOf("a"), monday, at("2026-03-02T08:00"))
    val tick = state.tick("2026-03-02T08:00:01")
    assertTrue(tick.fired.isEmpty())
    assertEquals(1, tick.state.live.size)
  }
}
