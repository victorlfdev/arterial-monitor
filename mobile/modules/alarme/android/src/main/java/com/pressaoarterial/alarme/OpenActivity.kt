package com.pressaoarterial.alarme

import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle

/**
 * "Medir agora" de uma notificação: cala, pede o desbloqueio e abre a medição. É uma tela sem
 * conteúdo porque o Android 12+ não deixa um receptor abrir telas.
 */
class OpenActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val central = Central.of(this)
    val keys = intent.getStringArrayExtra(AlarmReceiver.KEYS)?.toSet().orEmpty()
    guard { central.open(keys) }
    Links.openUnlocked(this, { keys.firstNotNullOfOrNull { central.view().names[it.substringBeforeLast('|')]?.openUrl } }) { finish() }
  }

  companion object {
    fun pending(context: Context, keys: Set<String>): PendingIntent = PendingIntent.getActivity(
      context, 3,
      Intent(context, OpenActivity::class.java).setData(AlarmReceiver.dataOf(keys))
        .putExtra(AlarmReceiver.KEYS, keys.toTypedArray()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      IMMUTABLE
    )
  }
}
