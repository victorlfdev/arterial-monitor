package com.pressaoarterial.alarme

import android.content.Context
import android.os.Build
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import expo.modules.backgroundtask.BackgroundTaskConsumer
import expo.modules.interfaces.taskManager.TaskServiceProviderHelper
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.TimeUnit

/**
 * Leva ao servidor a dose marcada no alarme com o app fechado. A fila só é lida pelo JavaScript: aqui
 * ele é aberto sem telas, para rodar as tarefas de segundo plano do app (src/services/background-sync.ts).
 */
internal class EnviarWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    val sent = try {
      runTasks()
    } catch (error: Exception) {
      if (error is kotlinx.coroutines.CancellationException) throw error
      false
    }
    // Depois da última tentativa, a tarefa periódica e a abertura do app ainda enviam.
    return if (sent) Result.success() else if (runAttemptCount < MAX_RETRIES) Result.retry() else Result.failure()
  }

  /** true também se não houver tarefa registrada: quem usa sem conta não tem para onde enviar. */
  private suspend fun runTasks(): Boolean {
    val service = TaskServiceProviderHelper.getTaskServiceImpl(applicationContext) ?: return false
    val results = service.getTaskConsumers(applicationContext.packageName).filterIsInstance<BackgroundTaskConsumer>().map { task ->
      CompletableDeferred<Boolean>().also { done ->
        task.executeTask { response -> done.complete((response["result"] as? Number)?.toInt() == SUCCESS) }
      }
    }
    return withTimeoutOrNull(TIMEOUT_MS) { results.awaitAll().all { it } } ?: false
  }

  companion object {
    private const val NAME = "pressaoviva-enviar"
    private const val MAX_RETRIES = 8
    private const val TIMEOUT_MS = 3 * 60_000L

    /** BackgroundTaskResult.Success, do expo-background-task. */
    private const val SUCCESS = 1

    /** Assim que houver internet. `now`: há dose nova, e uma tentativa antiga em espera não pode atrasá-la. */
    fun schedule(context: Context, now: Boolean) {
      val request = OneTimeWorkRequestBuilder<EnviarWorker>()
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
        // Antes do Android 12, a urgência exigiria mostrar uma notificação.
        .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST) }
        .build()
      WorkManager.getInstance(context).enqueueUniqueWork(NAME, if (now) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP, request)
    }
  }
}
