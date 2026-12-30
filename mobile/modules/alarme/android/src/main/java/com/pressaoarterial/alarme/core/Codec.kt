package com.pressaoarterial.alarme.core

import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalDateTime

/** Estado em JSON. Não guarda nome de remédio: este arquivo pode ser lido antes do desbloqueio. */
object Codec {
  fun encode(state: State): String = JSONObject()
    .put("plan", state.plan?.let(::plan))
    .put("live", array(state.live, ::occurrence))
    .put("handled", array(state.handled) {
      JSONObject().put("id", it.id).put("day", it.day.toString()).put("minute", it.minuteOfDay)
    })
    .put("since", state.since?.toString())
    .put("actions", array(state.actions) {
      JSONObject().put("seq", it.seq).put("owner", it.owner).put("id", it.id).put("day", it.day.toString()).put("at", it.at)
    })
    .put("lastSeq", state.lastSeq)
    .put("bootCount", state.bootCount)
    .toString()

  fun decode(text: String): State {
    val json = JSONObject(text)
    return State(
      plan = json.optJSONObject("plan")?.let { plan ->
        Plan(
          owner = plan.getString("owner"),
          hideNames = plan.getBoolean("hideNames"),
          snoozeMinutes = plan.getInt("snooze"),
          voice = plan.optBoolean("voice"), // Falta no estado gravado por versões sem voz.
          entries = list(plan, "entries") {
            Entry(
              id = it.getString("id"), kind = Kind.valueOf(it.getString("kind")),
              hour = it.getInt("hour"), minute = it.getInt("minute"), weekdays = it.getInt("weekdays"),
              endsOn = text(it, "endsOn")?.let(LocalDate::parse), alarm = it.getBoolean("alarm"),
              doneDays = it.getJSONArray("done").let { days ->
                (0 until days.length()).mapTo(mutableSetOf()) { index -> LocalDate.parse(days.getString(index)) }
              },
              // Faltam no estado gravado por versões sem ciclo.
              everyDays = if (it.isNull("everyDays")) null else it.getInt("everyDays"),
              cycleStart = text(it, "cycleStart")?.let(LocalDate::parse)
            )
          }
        )
      },
      live = list(json, "live") {
        Occurrence(
          id = it.getString("id"), day = LocalDate.parse(it.getString("day")), minuteOfDay = it.getInt("minute"),
          kind = Kind.valueOf(it.getString("kind")), alarm = it.getBoolean("alarm"),
          phase = Phase.valueOf(it.getString("phase")), at = it.getLong("at"), round = it.getInt("round"),
          seen = it.getBoolean("seen"), late = it.getBoolean("late"), test = it.getBoolean("test")
        )
      },
      handled = list(json, "handled") {
        Handled(it.getString("id"), LocalDate.parse(it.getString("day")), it.getInt("minute"))
      }.toSet(),
      since = text(json, "since")?.let(LocalDateTime::parse),
      actions = list(json, "actions") {
        Action(it.getLong("seq"), it.getString("owner"), it.getString("id"), LocalDate.parse(it.getString("day")), it.getLong("at"))
      },
      lastSeq = json.getLong("lastSeq"),
      bootCount = json.getInt("bootCount")
    )
  }

  private fun plan(plan: Plan) = JSONObject()
    .put("owner", plan.owner)
    .put("hideNames", plan.hideNames)
    .put("snooze", plan.snoozeMinutes)
    .put("voice", plan.voice)
    .put("entries", array(plan.entries) { entry ->
      JSONObject()
        .put("id", entry.id).put("kind", entry.kind.name).put("hour", entry.hour).put("minute", entry.minute)
        .put("weekdays", entry.weekdays).put("endsOn", entry.endsOn?.toString()).put("alarm", entry.alarm)
        .put("done", JSONArray(entry.doneDays.map { it.toString() }))
        .put("everyDays", entry.everyDays).put("cycleStart", entry.cycleStart?.toString())
    })

  private fun occurrence(it: Occurrence) = JSONObject()
    .put("id", it.id).put("day", it.day.toString()).put("minute", it.minuteOfDay).put("kind", it.kind.name)
    .put("alarm", it.alarm).put("phase", it.phase.name).put("at", it.at).put("round", it.round)
    .put("seen", it.seen).put("late", it.late).put("test", it.test)

  private fun text(json: JSONObject, name: String) = if (json.isNull(name)) null else json.getString(name)
  private fun <T> array(items: Collection<T>, encode: (T) -> JSONObject) = JSONArray(items.map(encode))
  private fun <T> list(json: JSONObject, name: String, decode: (JSONObject) -> T): List<T> =
    json.getJSONArray(name).let { array -> (0 until array.length()).map { decode(array.getJSONObject(it)) } }
}
