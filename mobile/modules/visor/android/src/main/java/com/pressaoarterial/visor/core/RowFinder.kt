package com.pressaoarterial.visor.core

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Lugar do visor que parece um número de `digits` dígitos. */
class Candidate(val digits: Int, val left: Double, val top: Double, val right: Double, val bottom: Double, val votes: Int)

/** Localiza os números para a rede ler; não decide nenhum dígito. */
class RowFinder {
  private val found = LinkedHashMap<List<Int>, Candidate>()
  val candidates get() = found.values.toList()

  /** Um pixel de `strokes` vale `scale` da imagem em que a rede vai ler. */
  fun add(strokes: Strokes, height: Double, scale: Double) {
    for (top in strokes.blobs.map { it.top }.distinct()) {
      val glyphs = strokes.glyphs(top, height)
      val full = glyphs.map { it.height >= .72 * height && it.height <= 1.16 * height && it.width <= .85 * height }
      var first = 0
      while (first < glyphs.size) {
        if (!full[first]) { first++; continue }
        var last = first
        while (last + 1 < glyphs.size && full[last + 1] &&
          (glyphs[last + 1].right - glyphs[last].right).let { it > .4 * height && it < .95 * height }) last++
        val row = glyphs.subList(first, last + 1)
        if (row.size in 2..3) {
          val box = listOf(row.first().left, row.minOf { it.top }, row.last().right, row.maxOf { it.bottom }).map { it * scale }
          val key = listOf(row.size) + box.map { (it / SAME_PLACE).roundToInt() }
          val known = found[key]
          found[key] = if (known != null) known.run { Candidate(digits, left, this.top, right, bottom, votes + 1) }
          else Candidate(row.size, box[0], box[1], box[2], box[3], 1)
        }
        first = last + 1
      }
    }
  }

  private companion object {
    /** Caixas que caem no mesmo quadrado deste lado são a mesma. */
    const val SAME_PLACE = 8.0
  }
}

/** Texto que a rede leu e a menor confiança entre os caracteres. */
class Recognized(val text: String, val confidence: Float)

/** A entrada da rede: 48 de altura, BGR, de -1 a 1, um canal depois do outro. */
class NetworkInput(val width: Int, val data: FloatArray) {
  companion object {
    const val HEIGHT = 48

    fun from(picture: Picture, candidate: Candidate): NetworkInput? {
      val margin = .14 * (candidate.bottom - candidate.top)
      val left = max(0, (candidate.left - margin).toInt())
      val top = max(0, (candidate.top - margin).toInt())
      val cropWidth = min(picture.width, (candidate.right + margin).toInt()) - left
      val cropHeight = min(picture.height, (candidate.bottom + margin).toInt()) - top
      if (cropWidth < 2 || cropHeight < 2) return null
      val width = (cropWidth * HEIGHT / cropHeight).coerceIn(HEIGHT, 960)
      val data = FloatArray(3 * HEIGHT * width)
      for (y in 0 until HEIGHT) for (x in 0 until width) {
        val sourceX = ((x + .5) * cropWidth / width - .5).coerceIn(.0, cropWidth - 1.0)
        val sourceY = ((y + .5) * cropHeight / HEIGHT - .5).coerceIn(.0, cropHeight - 1.0)
        val x0 = sourceX.toInt(); val y0 = sourceY.toInt()
        val x1 = min(x0 + 1, cropWidth - 1); val y1 = min(y0 + 1, cropHeight - 1)
        val fx = sourceX - x0; val fy = sourceY - y0
        for (channel in 0..2) {
          fun at(px: Int, py: Int) = picture.argb[(top + py) * picture.width + left + px] shr (8 * channel) and 255
          val value = (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy
          data[(channel * HEIGHT + y) * width + x] = (value / 127.5 - 1).toFloat()
        }
      }
      return NetworkInput(width, data)
    }
  }
}
