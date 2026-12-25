package com.pressaoarterial.visor

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.media.ExifInterface
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.pressaoarterial.visor.core.DisplayReader
import com.pressaoarterial.visor.core.Frame
import com.pressaoarterial.visor.core.Line
import com.pressaoarterial.visor.core.Picture
import com.pressaoarterial.visor.core.Reading
import com.pressaoarterial.visor.core.View
import java.io.IOException
import kotlin.math.max
import kotlin.math.min

/** O texto que o ML Kit viu na foto e o que os leitores de dígitos viram no visor. */
class PhotoPass(val lines: List<Line>, val readings: List<Reading>)

class PhotoReader(context: Context) : AutoCloseable {
  private val text = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
  private val digits = lazy { DigitRecognizer(context) }
  private val display = DisplayReader { digits.value.recognize(it) }

  /** Onde o visor da última foto foi visto. Os rótulos nem sempre são reconhecidos, mas não saem do lugar. */
  private class Place(val path: String, val view: View, val frames: List<Frame>)
  private var place: Place? = null

  /** Chamar fora da thread principal, uma leitura por vez: cada uma leva alguns segundos. */
  fun read(path: String, longSide: Int, rotation: Float): PhotoPass {
    if (place?.path != path) place = null
    val (photo, view) = open(path, longSide, rotation)
    try {
      val lines = Tasks.await(text.process(InputImage.fromBitmap(photo, 0))).textBlocks.flatMap { it.lines }.mapNotNull { line ->
        line.boundingBox?.let { Line(line.text, it.left.toDouble(), it.top.toDouble(), it.right.toDouble(), it.bottom.toDouble()) }
      }
      return PhotoPass(lines, frames(path, lines, view, rotation).flatMap { frame ->
        display.read(crop(photo, frame), frame.labels).also { readings ->
          // O aparelho só tem visor de um lado dos rótulos.
          if (readings.isNotEmpty()) place = Place(path, view, listOf(frame))
        }
      })
    } finally {
      photo.recycle()
    }
  }

  private fun frames(path: String, lines: List<Line>, view: View, rotation: Float): List<Frame> {
    val known = place
    val found = Frame.find(lines)
    if (known == null) {
      if (found.isNotEmpty()) place = Place(path, view, found)
      return found
    }
    val sides = known.frames.map { it.onRight }
    return found.filter { it.onRight in sides }.ifEmpty {
      // Um pouco inclinado, para não ser só a repetição da leitura anterior.
      known.frames.map { it.seenIn(known.view, view, rotation * .4) }
    }
  }

  override fun close() {
    text.close()
    if (digits.isInitialized()) digits.value.close()
  }

  /** O visor endireitado. O que cairia fora da foto fica cinza. */
  private fun crop(photo: Bitmap, frame: Frame): Picture {
    val toPhoto = Matrix().apply {
      setValues(floatArrayOf(
        frame.acrossX.toFloat(), frame.downX.toFloat(), frame.originX.toFloat(),
        frame.acrossY.toFloat(), frame.downY.toFloat(), frame.originY.toFloat(),
        0f, 0f, 1f,
      ))
    }
    val fromPhoto = Matrix().also { toPhoto.invert(it) }
    val crop = Bitmap.createBitmap(Frame.WIDTH, Frame.HEIGHT, Bitmap.Config.ARGB_8888)
    crop.eraseColor(Color.GRAY)
    Canvas(crop).drawBitmap(photo, fromPhoto, Paint(Paint.FILTER_BITMAP_FLAG))
    val pixels = IntArray(crop.width * crop.height)
    crop.getPixels(pixels, 0, crop.width, 0, 0, crop.width, crop.height)
    crop.recycle()
    return Picture(Frame.WIDTH, Frame.HEIGHT, pixels)
  }

  /** A foto em pé, girada mais `rotation` graus, com o lado maior de até `longSide`. Nunca amplia. */
  private fun open(path: String, longSide: Int, rotation: Float): Pair<Bitmap, View> {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, size)
    val original = max(size.outWidth, size.outHeight)
    if (original <= 0) throw IOException("A foto não pôde ser aberta")

    val options = BitmapFactory.Options().apply { inSampleSize = 1 }
    while (original / (options.inSampleSize * 2) >= longSide) options.inSampleSize *= 2
    val decoded = BitmapFactory.decodeFile(path, options) ?: throw IOException("A foto não pôde ser aberta")

    val decodedSide = max(decoded.width, decoded.height)
    val scale = min(1f, longSide.toFloat() / decodedSide)
    val matrix = Matrix().apply {
      postScale(scale, scale)
      postRotate(uprightDegrees(path) + rotation)
    }
    val photo = if (matrix.isIdentity) decoded else {
      Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true).also { if (it !== decoded) decoded.recycle() }
    }
    val seen = scale.toDouble() * decodedSide / original
    return photo to View(photo.width / 2.0, photo.height / 2.0, seen, rotation.toDouble())
  }

  private fun uprightDegrees(path: String): Float {
    val orientation = runCatching {
      ExifInterface(path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
    return when (orientation) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90f
      ExifInterface.ORIENTATION_ROTATE_180 -> 180f
      ExifInterface.ORIENTATION_ROTATE_270 -> 270f
      else -> 0f
    }
  }
}
