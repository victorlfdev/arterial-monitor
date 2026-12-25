package com.pressaoarterial.visor.core

import kotlin.math.max

/** Pedaço contínuo de traço. `bottom` e `right` ficam de fora. */
class Blob(val id: Int, val top: Int, val bottom: Int, val left: Int, val right: Int)

/** Os traços escuros do visor, isolados do fundo para dígitos de altura próxima de `size`. */
class Strokes(val size: Double, val contrast: Gray, val labels: IntArray, val blobs: List<Blob>) {
  val width get() = contrast.width

  companion object {
    fun find(image: Gray, size: Double): Strokes {
      val soft = image.blur(max(.8, size * .02))
      val box = max(5, (size * .28).toInt()) or 1
      val background = soft.closing(box, box)
      // Só na horizontal: a sombra da borda de cima não esconde o traço que encosta nela.
      val beside = soft.closing((size * .8).toInt() or 1, 1)
      val contrast = Gray(image.width, image.height, FloatArray(image.data.size) {
        max(
          (background.data[it] - soft.data[it]) / max(background.data[it], 20f),
          (beside.data[it] - soft.data[it]) / max(beside.data[it], 20f),
        )
      })
      val window = (size * .9).toInt() or 1
      val strongest = contrast.maximum(window, window)
      val dark = BooleanArray(contrast.data.size) { contrast.data[it] > max(.05f, .42f * strongest.data[it]) }
      val labels = IntArray(dark.size)
      return Strokes(size, contrast, labels, label(dark, labels, image.width, image.height, .004 * size * size))
    }

    /** Numera os pedaços ligados, também pela diagonal, e devolve os maiores que `minimum` pixels. */
    private fun label(dark: BooleanArray, labels: IntArray, width: Int, height: Int, minimum: Double): List<Blob> {
      val blobs = mutableListOf<Blob>()
      val stack = IntArray(dark.size)
      var id = 0
      for (start in dark.indices) {
        if (!dark[start] || labels[start] != 0) continue
        id++
        var used = 0
        var area = 0
        var top = height; var bottom = 0; var left = width; var right = 0
        stack[used++] = start
        labels[start] = id
        while (used > 0) {
          val at = stack[--used]
          val x = at % width
          val y = at / width
          area++
          if (y < top) top = y
          if (y >= bottom) bottom = y + 1
          if (x < left) left = x
          if (x >= right) right = x + 1
          for (ny in max(0, y - 1)..minOf(height - 1, y + 1)) for (nx in max(0, x - 1)..minOf(width - 1, x + 1)) {
            val next = ny * width + nx
            if (dark[next] && labels[next] == 0) {
              labels[next] = id
              stack[used++] = next
            }
          }
        }
        if (area > minimum) blobs += Blob(id, top, bottom, left, right)
      }
      return blobs
    }
  }
}

/** Pedaços um acima do outro, que devem ser do mesmo dígito. */
class Glyph(val top: Int, val bottom: Int, val left: Int, val right: Int, val ids: Set<Int>) {
  val height get() = bottom - top
  val width get() = right - left

  fun plus(blob: Blob) =
    Glyph(minOf(top, blob.top), max(bottom, blob.bottom), left, max(right, blob.right), ids + blob.id)
}

/** Os dígitos possíveis na faixa que começa em `top`, da esquerda para a direita. */
fun Strokes.glyphs(top: Int, height: Double): List<Glyph> {
  val glyphs = mutableListOf<Glyph>()
  for (blob in blobs.filter { it.top >= top - .1 * height && it.bottom <= top + 1.14 * height }.sortedBy { it.left }) {
    val last = glyphs.lastOrNull()
    if (last != null && blob.left <= last.right + .05 * height) glyphs[glyphs.lastIndex] = last.plus(blob)
    else glyphs += Glyph(blob.top, blob.bottom, blob.left, blob.right, setOf(blob.id))
  }
  return glyphs
}
