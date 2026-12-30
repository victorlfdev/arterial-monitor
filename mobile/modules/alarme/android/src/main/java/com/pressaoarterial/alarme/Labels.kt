package com.pressaoarterial.alarme

import android.content.Context
import com.pressaoarterial.alarme.core.Kind
import com.pressaoarterial.alarme.core.Occurrence
import com.pressaoarterial.alarme.core.Schedule
import com.pressaoarterial.alarme.core.Line
import com.pressaoarterial.alarme.core.Speech
import java.time.ZoneId
import java.util.Locale

/** Textos montados a partir do estado. */
internal class Labels(private val context: Context, private val view: Central.View, private val hide: Boolean) {
  private val res = context.resources

  fun clock(minuteOfDay: Int): String = String.format(Locale.ROOT, "%02d:%02d", minuteOfDay / 60, minuteOfDay % 60)

  fun clockAt(instant: Long): String =
    Schedule.localOf(instant, ZoneId.systemDefault()).let { clock(it.hour * 60 + it.minute) }

  fun name(item: Occurrence): String = when {
    item.test -> res.getString(R.string.alarme_teste)
    else -> name(item.id, item.kind)
  }

  fun name(id: String, kind: Kind): String =
    if (kind == Kind.MEASUREMENT) res.getString(R.string.alarme_medir_pressao)
    else view.names[id]?.title?.takeUnless { hide } ?: res.getString(R.string.alarme_remedio)

  fun detail(item: Occurrence): String? = if (item.test) res.getString(R.string.alarme_teste_detalhe)
    else view.names[item.id]?.detail?.takeUnless { hide || item.kind == Kind.MEASUREMENT }

  /** "8:00 · Losartana (50 mg), Anlodipino"; escondido, "8:00 · 2 remédios". */
  fun summary(items: List<Occurrence>): String {
    val (tests, real) = items.partition { it.test }
    val (medications, measurements) = real.partition { it.kind == Kind.MEDICATION }
    val named = medications.filter { !hide && view.names[it.id] != null }
    val parts = tests.map(::name) +
      named.map { item -> detail(item)?.let { "${name(item)} ($it)" } ?: name(item) } +
      listOfNotNull((medications.size - named.size).takeIf { it > 0 }?.let { count ->
        if (count == 1) res.getString(R.string.alarme_remedio) else res.getQuantityString(R.plurals.alarme_remedios, count, count)
      }) +
      measurements.map(::name).distinct()
    return items.map { it.minuteOfDay }.distinct().sorted().joinToString(", ") { clock(it) } + " · " + parts.joinToString(", ")
  }

  fun heading(items: List<Occurrence>): String {
    val medications = items.count { it.kind == Kind.MEDICATION && !it.test }
    val measures = items.any { it.kind == Kind.MEASUREMENT }
    return res.getString(when {
      medications == 0 && !measures -> R.string.alarme_teste
      medications == 0 -> R.string.alarme_hora_medir
      measures -> R.string.alarme_hora_ambos
      medications == 1 -> R.string.alarme_hora_remedio
      else -> R.string.alarme_hora_remedios
    })
  }

  /** O mesmo que a tela mostra, em falas. */
  fun speech(items: List<Occurrence>): List<Line> =
    if (items.all { it.test }) listOf(testLine()) else Speech.announce(heading(items) + ".", medicationLines(items), hide)

  fun confirmation(items: List<Occurrence>): List<Line> =
    Speech.announce(res.getString(R.string.alarme_voz_marcado), medicationLines(items), hide)

  /** Tudo o que o alarme pode precisar dizer com este plano. */
  fun allSpeech(): Set<Line> {
    val headings = listOf(R.string.alarme_hora_remedio, R.string.alarme_hora_remedios, R.string.alarme_hora_medir, R.string.alarme_hora_ambos)
      .map { Line(res.getString(it) + ".") }
    val medications = view.state.plan?.entries.orEmpty().filter { it.alarm && it.kind == Kind.MEDICATION }
      .mapNotNull { entry -> view.names[entry.id]?.let { Speech.medication(it.title, it.detail) } }
    return (headings + testLine() + Line(res.getString(R.string.alarme_voz_marcado)) + medications).toSet()
  }

  private fun testLine() = Line("${res.getString(R.string.alarme_teste)}. ${res.getString(R.string.alarme_teste_detalhe)}")

  private fun medicationLines(items: List<Occurrence>) = items.filter { it.kind == Kind.MEDICATION && !it.test }
    .sortedBy { it.minuteOfDay }
    .mapNotNull { item -> view.names[item.id]?.let { Speech.medication(it.title, it.detail) } }

  fun unmarked(items: List<Occurrence>): String =
    if (items.first().kind == Kind.MEASUREMENT) res.getString(R.string.alarme_medicao_nao_registrada)
    else res.getQuantityString(R.plurals.alarme_nao_marcados, items.size, items.size)

  fun take(count: Int): String = res.getString(if (count > 1) R.string.alarme_tomei_todos else R.string.alarme_tomei)

  fun snooze(): String = res.getString(R.string.alarme_lembrar_em, view.snoozeMinutes)
}
