package com.pressaoarterial.alarme

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.widget.RemoteViews
import com.pressaoarterial.alarme.core.Engine
import com.pressaoarterial.alarme.core.Kind
import java.time.ZoneId

/** Widget: próximo aviso de hoje, quantos remédios faltam marcar e o botão "Medir". */
class NextAlertWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = guard {
    update(context, Central.of(context).view())
  }

  companion object {
    internal fun update(context: Context, view: Central.View) {
      if (!view.unlocked) return
      val manager = AppWidgetManager.getInstance(context) ?: return
      val widget = ComponentName(context, NextAlertWidget::class.java)
      if (manager.getAppWidgetIds(widget).isEmpty()) return
      manager.updateAppWidget(widget, build(context, view))
    }

    private fun build(context: Context, view: Central.View): RemoteViews {
      val today = Engine.today(view.state, System.currentTimeMillis(), ZoneId.systemDefault())
      val labels = Labels(context, view, view.hideNames)
      val next = today.next
      val what = next?.let {
        val medications = it.ids.filterNot { id -> id.startsWith("measure-") }
        when {
          it.kinds == setOf(Kind.MEASUREMENT) -> context.getString(R.string.alarme_medir_pressao)
          medications.size == 1 -> labels.name(medications.single(), Kind.MEDICATION)
          else -> context.resources.getQuantityString(R.plurals.alarme_remedios, medications.size, medications.size)
        }
      }
      val left = when {
        today.scheduled == 0 -> context.getString(R.string.alarme_widget_sem_remedio)
        today.unmarked == 0 -> context.getString(R.string.alarme_widget_tudo_marcado)
        else -> context.resources.getQuantityString(R.plurals.alarme_widget_faltam, today.unmarked, today.unmarked)
      }
      return RemoteViews(context.packageName, R.layout.alarme_widget).apply {
        setTextViewText(
          R.id.alarme_widget_proximo,
          if (next == null) context.getString(R.string.alarme_widget_nada) else "${labels.clockAt(next.at)} · $what"
        )
        setTextViewText(R.id.alarme_widget_faltam, left)
        setOnClickPendingIntent(R.id.alarme_widget_raiz, Links.app(context))
        setOnClickPendingIntent(R.id.alarme_widget_medir, Links.pending(context, Links.measureUrl(context, view.names)))
      }
    }
  }
}
