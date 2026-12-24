package com.pressaoarterial.alarme

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager

/** Mantém o toque no ar. Não decide nada: mostra o que [Central] diz que está tocando. */
class RingService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private lateinit var central: Central
  private lateinit var notices: Notices
  private var ringer: Ringer? = null
  private var wakeLock: PowerManager.WakeLock? = null
  private val end = Runnable { guard { central.tick(force = false) } }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    central = Central.of(this)
    notices = Notices(this)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val ringing = central.view().state.ringing.isNotEmpty()
    try {
      // Obrigatório depois de startForegroundService, mesmo que o toque já tenha acabado.
      val notification = if (ringing) notices.ringing(central.view()) else notices.placeholder()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startForeground(Notices.RINGING_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED)
      } else {
        startForeground(Notices.RINGING_ID, notification)
      }
    } catch (_: Exception) {
      // ForegroundServiceStartNotAllowedException, SecurityException ou variação do fabricante.
      // A reserva vem antes: em alguns casos o sistema encerra o processo de um serviço que não subiu.
      central.useReserve()
      finish()
      return START_NOT_STICKY
    }
    if (!ringing) {
      finish()
      return START_NOT_STICKY
    }
    running = this
    central.serviceReady()
    guard {
      wakeLock = wakeLock ?: getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "pressaoviva:toque").apply { setReferenceCounted(false) }
    }
    if (ringer == null) ringer = Ringer(this) { central.useReserve() }.also { it.start() }
    schedule()
    return START_STICKY
  }

  /** Mudou quem está tocando. O som continua o mesmo: nunca há dois. */
  fun refresh() {
    val view = central.view()
    if (view.state.ringing.isEmpty()) return finish()
    guard { getSystemService(NotificationManager::class.java).notify(Notices.RINGING_ID, notices.ringing(view)) }
    schedule()
  }

  private fun schedule() {
    val left = (central.view().state.ringing.maxOfOrNull { it.at } ?: 0) - System.currentTimeMillis()
    handler.removeCallbacks(end)
    handler.postDelayed(end, left.coerceIn(0, 60_000))
    guard { wakeLock?.acquire(left.coerceIn(0, 60_000) + 10_000) }
  }

  fun finish() {
    release()
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun release() {
    if (running === this) running = null
    handler.removeCallbacks(end)
    ringer?.stop()
    ringer = null
    guard { wakeLock?.takeIf { it.isHeld }?.release() }
  }

  override fun onDestroy() {
    release()
    super.onDestroy()
  }

  companion object {
    /** Só há uma instância, sempre na thread principal. */
    @Volatile internal var running: RingService? = null
      private set

    /** false se o sistema recusar o serviço em segundo plano. */
    internal fun start(context: Context): Boolean = try {
      context.startForegroundService(Intent(context, RingService::class.java)) != null
    } catch (_: Exception) {
      false
    }
  }
}
