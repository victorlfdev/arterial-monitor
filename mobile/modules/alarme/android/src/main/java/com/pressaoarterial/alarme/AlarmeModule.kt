package com.pressaoarterial.alarme

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.pressaoarterial.alarme.core.Entry
import com.pressaoarterial.alarme.core.Kind
import com.pressaoarterial.alarme.core.Plan
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.records.Required
import java.time.Instant
import java.time.LocalDate

class AlarmEntryRecord : Record {
  @Field @Required val id: String = ""
  @Field @Required val kind: String = ""
  @Field @Required val title: String = ""
  @Field val detail: String? = null
  @Field @Required val hour: Int = 0
  @Field @Required val minute: Int = 0
  @Field @Required val weekdays: Int = 0
  @Field val everyDays: Int? = null
  @Field val cycleStart: String? = null
  @Field val endsOn: String? = null
  @Field @Required val mode: String = ""
  @Field @Required val doneDays: List<String> = emptyList()
  @Field @Required val openUrl: String = ""
}

class AlarmPlanRecord : Record {
  @Field @Required val owner: String = ""
  @Field @Required val entries: List<AlarmEntryRecord> = emptyList()
  @Field @Required val hideNames: Boolean = false
  @Field @Required val snoozeMinutes: Int = 0
  @Field val voice: Boolean = false
}

private class InvalidPlanException(field: String) : CodedException("Plano de avisos inválido: $field")
private class NoSettingsException : CodedException("Este aparelho não tem essa tela de ajustes.")

class AlarmeModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val central get() = Central.of(context)
  private val notify: () -> Unit = { sendEvent("onAction") }

  override fun definition() = ModuleDefinition {
    Name("Alarme")
    Events("onAction")

    OnCreate { central.onAction = notify }
    OnDestroy {
      // Ao recarregar, o módulo novo pode já ter assumido.
      if (central.onAction === notify) central.onAction = null
    }
    OnActivityEntersForeground { appContext.currentActivity?.let { central.showScreenIfRinging(it) } }

    AsyncFunction("setPlan") { plan: AlarmPlanRecord ->
      central.setPlan(read(plan), plan.entries.associate { it.id to Private(it.title, it.detail, it.openUrl) })
    }
    AsyncFunction("clearPlan") { central.clearPlan() }
    AsyncFunction("getActions") {
      central.view().state.actions.map {
        mapOf(
          "seq" to it.seq.toDouble(), "owner" to it.owner, "id" to it.id, "day" to it.day.toString(),
          "action" to "taken", "at" to Instant.ofEpochMilli(it.at).toString()
        )
      }
    }
    AsyncFunction("ackActions") { upToSeq: Double -> central.ack(upToSeq.toLong()) }
    AsyncFunction("remindAgain") { ids: List<String>, day: String -> central.remind(ids.toSet(), day(day, "day")) }
    AsyncFunction("getStatus") { central.status() }
    AsyncFunction("ringTest") { seconds: Double -> central.ringTest(seconds.toInt()) }

    AsyncFunction("checkVoice") { promise: Promise -> central.checkVoice { promise.resolve(it) } }
    AsyncFunction("openVoiceSettings") { openSettings(Intent("com.android.settings.TTS_SETTINGS")) }

    // Não é do alarme, mas é o único módulo nativo do app. Antes do Android 13 não existe.
    AsyncFunction("setRecentsHidden") { hidden: Boolean ->
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        appContext.currentActivity?.let { activity -> activity.runOnUiThread { activity.setRecentsScreenshotEnabled(!hidden) } }
      }
    }

    AsyncFunction("openFullScreenSettings") {
      openSettings(
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
          Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, ownPackage())
        } else {
          null
        }
      )
    }
    AsyncFunction("openExactAlarmSettings") {
      openSettings(
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, ownPackage())
        } else {
          null
        }
      )
    }
    AsyncFunction("requestBatteryExemption") {
      @SuppressLint("BatteryLife") // Lembrete de remédio com hora certa: uso previsto para o pedido direto.
      val request = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, ownPackage())
      openSettings(request, Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
    }
  }

  private fun ownPackage() = Uri.fromParts("package", context.packageName, null)

  /** Abre a primeira tela que existir; por último, a do próprio app. */
  private fun openSettings(vararg intents: Intent?) {
    val candidates = intents.filterNotNull() + Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, ownPackage())
    val origin = appContext.currentActivity ?: context
    for (intent in candidates) {
      if (runCatching { origin.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) return
    }
    throw NoSettingsException()
  }

  /** Um plano inválido é recusado inteiro, e o anterior continua valendo. */
  private fun read(plan: AlarmPlanRecord): Plan {
    if (plan.snoozeMinutes !in 1..60) throw InvalidPlanException("snoozeMinutes")
    if (plan.entries.distinctBy { it.id }.size != plan.entries.size) throw InvalidPlanException("id")
    return Plan(plan.owner, plan.entries.map(::read), plan.hideNames, plan.snoozeMinutes, plan.voice)
  }

  private fun read(entry: AlarmEntryRecord): Entry {
    if (entry.id.isEmpty()) throw InvalidPlanException("id")
    if (entry.hour !in 0..23 || entry.minute !in 0..59) throw InvalidPlanException("hour")
    if (entry.weekdays !in 1..127) throw InvalidPlanException("weekdays")
    if (entry.everyDays != null && entry.everyDays !in 2..90) throw InvalidPlanException("everyDays")
    if ((entry.everyDays == null) != (entry.cycleStart == null)) throw InvalidPlanException("cycleStart")
    return Entry(
      id = entry.id,
      kind = when (entry.kind) {
        "medication" -> Kind.MEDICATION
        "measurement" -> Kind.MEASUREMENT
        else -> throw InvalidPlanException("kind")
      },
      hour = entry.hour, minute = entry.minute, weekdays = entry.weekdays,
      endsOn = entry.endsOn?.let { day(it, "endsOn") },
      alarm = when (entry.mode) {
        "alarm" -> true
        "notification" -> false
        else -> throw InvalidPlanException("mode")
      },
      doneDays = entry.doneDays.mapTo(mutableSetOf()) { day(it, "doneDays") },
      everyDays = entry.everyDays,
      // Um ano de mais de quatro dígitos estouraria a conta do instante e impediria todos os avisos.
      cycleStart = entry.cycleStart?.let { text ->
        day(text, "cycleStart").also { if (it.year !in 1..9999) throw InvalidPlanException("cycleStart") }
      }
    )
  }

  private fun day(text: String, field: String): LocalDate =
    runCatching { LocalDate.parse(text) }.getOrNull() ?: throw InvalidPlanException(field)
}
