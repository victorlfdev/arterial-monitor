package com.pressaoarterial.alarme

import android.app.Activity
import android.app.KeyguardManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri

/** Links que abrem o app. Só saem intents para o próprio pacote. */
internal object Links {
  /** Esquemas do app e da variante de teste, para quando não há lembrete de medição com link. */
  private val SCHEMES = listOf("pressaoarterial", "pressaoarterialteste")

  private fun launch(context: Context): Intent =
    context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?: Intent(Intent.ACTION_MAIN).setPackage(context.packageName)

  fun intent(context: Context, url: String?): Intent {
    val view = url?.let { Intent(Intent.ACTION_VIEW, Uri.parse(it)).setPackage(context.packageName) }
    val usable = view?.takeIf { it.resolveActivity(context.packageManager) != null }
    return (usable ?: launch(context)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  }

  /** O link faz parte da identidade do PendingIntent: um não sobrescreve o outro. */
  fun pending(context: Context, url: String?): PendingIntent =
    PendingIntent.getActivity(context, 1, intent(context, url), IMMUTABLE)

  fun app(context: Context) = pending(context, null)

  fun measureUrl(context: Context, names: Map<String, Private>): String? =
    names.entries.firstOrNull { it.key.startsWith("measure-") }?.value?.openUrl
      ?: SCHEMES.map { "$it://new-reading" }.firstOrNull {
        Intent(Intent.ACTION_VIEW, Uri.parse(it)).setPackage(context.packageName)
          .resolveActivity(context.packageManager) != null
      }

  /** Pede o desbloqueio, se preciso, e abre. O link só é lido depois: antes disso pode não estar acessível. */
  fun openUnlocked(activity: Activity, url: () -> String?, onEnd: (opened: Boolean) -> Unit) {
    val open = {
      val opened = runCatching { activity.startActivity(intent(activity, url())) }.isSuccess
      onEnd(opened)
    }
    val keyguard = activity.getSystemService(KeyguardManager::class.java)
    if (!keyguard.isKeyguardLocked) return open()
    keyguard.requestDismissKeyguard(activity, object : KeyguardManager.KeyguardDismissCallback() {
      override fun onDismissSucceeded() = open()
      override fun onDismissCancelled() = onEnd(false)
      override fun onDismissError() = onEnd(false)
    })
  }
}
