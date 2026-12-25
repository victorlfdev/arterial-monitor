package com.pressaoarterial.visor.core

import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Imagem em tons de cinza, de 0 a 255. */
class Gray(val width: Int, val height: Int, val data: FloatArray = FloatArray(width * height))

/** Imagem colorida, em ARGB. */
class Picture(val width: Int, val height: Int, val argb: IntArray)

fun Picture.toGray() = Gray(width, height, FloatArray(width * height) {
  val p = argb[it]
  .299f * (p shr 16 and 255) + .587f * (p shr 8 and 255) + .114f * (p and 255)
})

/** Divide o tamanho por `scale` pela média da área: não cria serrilhado nos traços finos. */
fun Gray.shrink(scale: Double): Gray {
  val width = (this.width / scale).toInt()
  val height = (this.height / scale).toInt()
  val rows = shrink(data, this.width, this.height, width, horizontal = true)
  return Gray(width, height, shrink(rows, width, this.height, height, horizontal = false))
}

private fun shrink(source: FloatArray, width: Int, height: Int, size: Int, horizontal: Boolean): FloatArray {
  val from = if (horizontal) width else height
  val ratio = from.toDouble() / size
  val out = FloatArray(if (horizontal) size * height else width * size)
  for (index in 0 until size) {
    val start = index * ratio
    val end = min(from.toDouble(), start + ratio)
    for (at in floor(start).toInt() until min(from, ceil(end).toInt())) {
      val weight = ((min(end, at + 1.0) - max(start, at.toDouble())) / ratio).toFloat()
      if (horizontal) for (y in 0 until height) out[y * size + index] += weight * source[y * width + at]
      else for (x in 0 until width) out[index * width + x] += weight * source[at * width + x]
    }
  }
  return out
}

fun Gray.blur(sigma: Double): Gray {
  val radius = (4 * sigma + .5).toInt()
  if (radius == 0) return this
  val kernel = FloatArray(2 * radius + 1) { exp(-.5 * (it - radius) * (it - radius) / (sigma * sigma)).toFloat() }
  val sum = kernel.sum()
  for (i in kernel.indices) kernel[i] /= sum
  val middle = FloatArray(data.size)
  for (y in 0 until height) for (x in 0 until width) {
    var value = 0f
    for (k in -radius..radius) value += kernel[k + radius] * data[y * width + (x + k).coerceIn(0, width - 1)]
    middle[y * width + x] = value
  }
  val out = Gray(width, height)
  for (y in 0 until height) for (k in -radius..radius) {
    val row = (y + k).coerceIn(0, height - 1) * width
    val weight = kernel[k + radius]
    for (x in 0 until width) out.data[y * width + x] += weight * middle[row + x]
  }
  return out
}

/** Maior valor em uma janela de `sizeX` x `sizeY` (ímpares), em tempo que não depende do tamanho da janela. */
fun Gray.maximum(sizeX: Int, sizeY: Int): Gray = extreme(sizeX, sizeY, 1f)

/** Fecha o que é escuro e mais estreito que a janela: sobra o fundo por trás dos traços. */
fun Gray.closing(sizeX: Int, sizeY: Int): Gray = extreme(sizeX, sizeY, 1f).extreme(sizeX, sizeY, -1f)

private fun Gray.extreme(sizeX: Int, sizeY: Int, sign: Float): Gray {
  val out = Gray(width, height, FloatArray(data.size) { sign * data[it] })
  if (sizeX > 1) slide(out.data, sizeX, width, height, step = 1, lineStep = width)
  if (sizeY > 1) slide(out.data, sizeY, height, width, step = width, lineStep = 1)
  if (sign < 0) for (i in out.data.indices) out.data[i] = -out.data[i]
  return out
}

/** Algoritmo de van Herk: máximos acumulados para a frente e para trás em blocos do tamanho da janela. */
private fun slide(data: FloatArray, size: Int, length: Int, lines: Int, step: Int, lineStep: Int) {
  val radius = size / 2
  val padded = length + 2 * radius
  val source = FloatArray(padded)
  val forward = FloatArray(padded)
  val backward = FloatArray(padded)
  for (line in 0 until lines) {
    val base = line * lineStep
    source.fill(Float.NEGATIVE_INFINITY)
    for (i in 0 until length) source[i + radius] = data[base + i * step]
    for (i in 0 until padded) forward[i] = if (i % size == 0) source[i] else max(forward[i - 1], source[i])
    for (i in padded - 1 downTo 0) {
      backward[i] = if (i == padded - 1 || i % size == size - 1) source[i] else max(backward[i + 1], source[i])
    }
    for (i in 0 until length) data[base + i * step] = max(backward[i], forward[i + 2 * radius])
  }
}
