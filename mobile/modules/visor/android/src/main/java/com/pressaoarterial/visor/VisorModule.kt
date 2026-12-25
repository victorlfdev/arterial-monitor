package com.pressaoarterial.visor

import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private class InvalidPhotoException : CodedException("Não foi possível abrir a foto")

class VisorModule : Module() {
  private var reader: PhotoReader? = null

  override fun definition() = ModuleDefinition {
    Name("Visor")

    AsyncFunction("read") { uri: String, longSide: Int, rotation: Float ->
      val path = Uri.parse(uri).path ?: throw InvalidPhotoException()
      val pass = synchronized(this@VisorModule) {
        val current = reader ?: PhotoReader(appContext.reactContext ?: throw Exceptions.ReactContextLost()).also { reader = it }
        current.read(path, longSide, rotation)
      }
      mapOf(
        "lines" to pass.lines.map {
          mapOf("text" to it.text, "left" to it.left, "top" to it.top, "right" to it.right, "bottom" to it.bottom)
        },
        "readings" to pass.readings.map {
          mapOf("systolic" to it.systolic, "diastolic" to it.diastolic, "heartRate" to it.heartRate)
        },
      )
    }

    OnDestroy {
      synchronized(this@VisorModule) {
        reader?.close()
        reader = null
      }
    }
  }
}
