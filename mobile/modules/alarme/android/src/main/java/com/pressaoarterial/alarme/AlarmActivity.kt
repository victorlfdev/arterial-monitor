package com.pressaoarterial.alarme

import android.app.Activity
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.graphics.Insets
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import com.pressaoarterial.alarme.core.Kind
import com.pressaoarterial.alarme.core.Occurrence
import com.pressaoarterial.alarme.core.Phase
import com.pressaoarterial.alarme.core.Schedule
import java.time.ZoneId

/** Tela do alarme, por cima do bloqueio. Mostra o que tocou desde que abriu até ser respondido. */
class AlarmActivity : Activity() {
  private lateinit var central: Central
  private var shown = setOf<String>()
  private var opening = false
  private val observer = { refresh() }

  private val clock = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = refresh()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    central = Central.of(this)
    shown = savedInstanceState?.getStringArray(SHOWN)?.toSet().orEmpty()
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O_MR1) {
      @Suppress("DEPRECATION")
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    volumeControlStream = AudioManager.STREAM_ALARM
    setContentView(R.layout.alarme_tela)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      findViewById<View>(R.id.alarme_titulo).isAccessibilityHeading = true
    }
    fitSystemBars()
    refresh()
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putStringArray(SHOWN, shown.toTypedArray())
  }

  override fun onStart() {
    super.onStart()
    central.observe(observer)
    val filter = IntentFilter(Intent.ACTION_USER_PRESENT).apply { addAction(Intent.ACTION_TIME_TICK) }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(clock, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      registerReceiver(clock, filter)
    }
    refresh()
  }

  override fun onStop() {
    central.forget(observer)
    unregisterReceiver(clock)
    // Já em silêncio, sai ao apagar a tela: o próximo toque abre uma nova, que volta a acendê-la.
    if (!isChangingConfigurations && !opening && !isRinging()) finish()
    super.onStop()
  }

  @Deprecated("Deprecated in Java")
  @Suppress("DEPRECATION")
  @android.annotation.SuppressLint("GestureBackNavigation", "MissingSuperCall")
  override fun onBackPressed() {
    // Tocando, um gesto sem querer não pode esconder os botões.
    if (!isRinging()) finish()
  }

  private fun isRinging() = central.view().state.ringing.isNotEmpty()

  private fun refresh() {
    if (isFinishing) return
    val view = central.view()
    shown = shown + view.state.ringing.keys
    val items = view.state.live.filter { it.key in shown }.sortedBy { it.minuteOfDay }
    shown = items.keys
    if (items.isEmpty()) {
      if (!opening) finish()
      return
    }
    render(view, items)
  }

  private fun render(view: Central.View, items: List<Occurrence>) {
    val ringing = items.any { it.phase == Phase.RINGING }
    val hidden = view.hidden(this)
    val labels = Labels(this, view, hidden)
    val medications = items.filter { it.kind == Kind.MEDICATION && !it.test }
    val keys = items.keys

    if (ringing) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

    title = labels.heading(items)
    text(R.id.alarme_hora, labels.clockAt(System.currentTimeMillis()))
    text(R.id.alarme_titulo, labels.heading(items))
    val again = items.filter { it.phase == Phase.WAITING }.minOfOrNull { it.at }
    text(R.id.alarme_situacao, when {
      ringing -> null
      again != null -> getString(R.string.alarme_parou_volta, labels.clockAt(again))
      else -> getString(R.string.alarme_parou)
    })
    button(R.id.alarme_desbloquear, hidden && medications.isNotEmpty()) {
      getSystemService(KeyguardManager::class.java).requestDismissKeyguard(this, null)
    }

    rows(items, labels, hidden, medications.size)
    // Sem os nomes, ouvir não diria nada que a tela já não mostre: primeiro, desbloquear.
    button(R.id.alarme_ouvir, !(hidden && medications.isNotEmpty()) && central.canListen(items)) { central.listen(items) }
    button(R.id.alarme_tomei_todos, medications.size > 1) { central.take(medications.keys) }
    button(R.id.alarme_lembrar, items.any { !it.test }, labels.snooze()) { central.snooze(keys) }
    button(R.id.alarme_parar, ringing) { central.silence(keys) }
    button(R.id.alarme_nao_tocar, !ringing && again != null) { central.silence(keys) }
    button(R.id.alarme_fechar, !ringing) { finish() }
  }

  private fun rows(items: List<Occurrence>, labels: Labels, hidden: Boolean, medications: Int) {
    val list = findViewById<LinearLayout>(R.id.alarme_lista)
    val signature = items.map { listOf(it.key, labels.name(it), labels.detail(it), it.minuteOfDay) }
    // Refazer a lista a cada minuto tiraria o foco do leitor de tela.
    if (list.tag == signature) return
    list.tag = signature
    list.removeAllViews()
    var number = 0
    for (item in items) {
      val row = layoutInflater.inflate(R.layout.alarme_linha, list, false)
      val base = labels.name(item)
      val isMedication = item.kind == Kind.MEDICATION && !item.test
      if (isMedication) number++
      val name = if (isMedication && hidden && medications > 1) getString(R.string.alarme_remedio_numero, number) else base
      row.findViewById<TextView>(R.id.alarme_nome).apply {
        text = name
        // Com vários, letra menor: os botões precisam ficar perto.
        if (items.size > 1) setTextSize(TypedValue.COMPLEX_UNIT_SP, NAME_IN_LIST_SP)
        fitWords()
      }
      row.findViewById<TextView>(R.id.alarme_detalhe).show(labels.detail(item))
      row.findViewById<TextView>(R.id.alarme_previsto).text = getString(R.string.alarme_previsto, labels.clock(item.minuteOfDay))
      row.findViewById<Button>(R.id.alarme_acao).apply {
        visibility = if (item.test) View.GONE else View.VISIBLE
        if (isMedication) {
          setText(R.string.alarme_tomei)
          contentDescription = getString(R.string.alarme_tomei_qual, name)
          setOnClickListener { central.take(setOf(item.key)) }
        } else {
          setText(R.string.alarme_medir_agora)
          setOnClickListener { measure(item) }
        }
      }
      list.addView(row)
    }
  }

  /** Encolhe só o bastante para nenhuma palavra ser cortada ao meio: um nome partido se lê errado. */
  private fun TextView.fitWords() {
    val room = resources.displayMetrics.widthPixels - resources.getDimensionPixelSize(R.dimen.alarme_margens)
    val longest = text.split(' ', '-').maxOf { paint.measureText(it) }
    if (longest > room) setTextSize(TypedValue.COMPLEX_UNIT_PX, textSize * room / longest * 0.98f)
  }

  private fun measure(item: Occurrence) {
    opening = true
    // Cala tudo: ninguém mede a pressão com o alarme tocando.
    central.open(shown)
    Links.openUnlocked(this, { central.view().names[item.id]?.openUrl }) { opened ->
      opening = false
      if (opened) finish() else refresh()
    }
  }

  private fun text(id: Int, value: String?) = findViewById<TextView>(id).show(value)

  private fun TextView.show(value: String?) {
    visibility = if (value == null) View.GONE else View.VISIBLE
    // Reescrever o mesmo texto faria uma região viva ser lida de novo.
    if (value != null && text.toString() != value) text = value
  }

  private fun button(id: Int, visible: Boolean, label: String? = null, onClick: () -> Unit) {
    findViewById<Button>(id).apply {
      visibility = if (visible) View.VISIBLE else View.GONE
      label?.let { text = it }
      setOnClickListener { onClick() }
    }
  }

  private fun fitSystemBars() {
    val root = findViewById<View>(R.id.alarme_raiz)
    val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      @Suppress("DEPRECATION")
      if (!night) root.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
      return
    }
    val light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
      android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
    window.insetsController?.setSystemBarsAppearance(if (night) 0 else light, light)
    @Suppress("DEPRECATION") // Só o Android 15+ já faz isso sozinho.
    window.setDecorFitsSystemWindows(false)
    root.setOnApplyWindowInsetsListener { view, insets ->
      val bars: Insets = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsets.CONSUMED
    }
  }

  private companion object {
    const val SHOWN = "shown"
    const val NAME_IN_LIST_SP = 28f
  }
}
