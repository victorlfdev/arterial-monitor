package com.pressaoarterial.visor

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import com.pressaoarterial.visor.core.NetworkInput
import com.pressaoarterial.visor.core.Recognized
import java.nio.FloatBuffer
import kotlin.math.min

/** Rede que lê uma linha de texto. Roda no aparelho, sem internet. */
class DigitRecognizer(context: Context) : AutoCloseable {
  private val environment = OrtEnvironment.getEnvironment()
  private val characters = context.assets.open("visor/caracteres.txt").bufferedReader().use { it.readLines() }
  private val session: OrtSession = OrtSession.SessionOptions().use { options ->
    options.setIntraOpNumThreads(min(4, Runtime.getRuntime().availableProcessors()))
    environment.createSession(context.assets.open("visor/digitos.onnx").use { it.readBytes() }, options)
  }
  private val inputName = session.inputNames.first()

  fun recognize(input: NetworkInput): Recognized {
    val shape = longArrayOf(1, 3, NetworkInput.HEIGHT.toLong(), input.width.toLong())
    return OnnxTensor.createTensor(environment, FloatBuffer.wrap(input.data), shape).use { tensor ->
      session.run(mapOf(inputName to tensor)).use { result ->
        @Suppress("UNCHECKED_CAST")
        decode((result[0].value as Array<Array<FloatArray>>)[0])
      }
    }
  }

  /** Cada passo escolhe um caractere. O 0 separa caracteres, e o repetido sem separação é o mesmo. */
  private fun decode(steps: Array<FloatArray>): Recognized {
    val text = StringBuilder()
    var confidence = 1f
    var last = 0
    for (scores in steps) {
      var best = 0
      for (i in scores.indices) if (scores[i] > scores[best]) best = i
      if (best != 0 && best != last) {
        text.append(characters.getOrElse(best - 1) { " " })
        confidence = min(confidence, scores[best])
      }
      last = best
    }
    return Recognized(text.toString(), if (text.isEmpty()) 0f else confidence)
  }

  override fun close() = session.close()
}
