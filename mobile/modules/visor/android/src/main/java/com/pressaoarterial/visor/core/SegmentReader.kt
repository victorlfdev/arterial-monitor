package com.pressaoarterial.visor.core

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Um número lido no visor: centro vertical, borda direita e altura, em pixels da imagem do visor. */
data class NumberRow(val value: Int, val y: Double, val right: Double, val height: Double, val votes: Int = 1)

/** Lê os dígitos conferindo, um a um, quais dos sete segmentos estão acesos. Na dúvida, não lê. */
object SegmentReader {
  // Segmentos a b c d e f g, do bit mais alto ao mais baixo.
  private val DIGITS = mapOf(
    0b1111110 to 0, 0b0110000 to 1, 0b1101101 to 2, 0b1111001 to 3, 0b0110011 to 4, 0b1011011 to 5,
    0b1011111 to 6, 0b1110000 to 7, 0b1110010 to 7, 0b1111111 to 8, 0b1111011 to 9,
  )

  fun rows(strokes: Strokes, height: Double): List<NumberRow> {
    val found = LinkedHashMap<Pair<Int, Int>, NumberRow>()
    for (top in strokes.blobs.map { it.top }.distinct().sorted()) {
      val outside = strokes.blobs
        .filter { (it.top < top - .1 * height || it.bottom > top + 1.14 * height) && it.bottom > top + .15 * height && it.top < top + .85 * height }
        .mapTo(HashSet()) { it.id }
      val glyphs = strokes.glyphs(top, height)
      val digits = glyphs.map { digit(strokes, it, outside, height) }
      var first = 0
      while (first < glyphs.size) {
        if (digits[first] == null) { first++; continue }
        var last = first
        while (last + 1 < glyphs.size && digits[last + 1] != null &&
          (glyphs[last + 1].right - glyphs[last].right).let { it > .45 * height && it < .9 * height }) last++
        if (complete(glyphs, digits, first, last, height)) {
          val row = glyphs.subList(first, last + 1)
          val value = digits.subList(first, last + 1).fold(0) { sum, digit -> sum * 10 + digit!! }
          val y = row.sumOf { (it.top + it.bottom) / 2.0 } / row.size
          found[value to (y / (.1 * height)).roundToInt()] =
            NumberRow(value, y, row.last().right.toDouble(), row.maxOf { it.height }.toDouble())
        }
        first = last + 1
      }
    }
    return found.values.toList()
  }

  /** Dois ou três dígitos, sem um pedaço ao lado que possa ser mais um. */
  private fun complete(glyphs: List<Glyph>, digits: List<Int?>, first: Int, last: Int, height: Double): Boolean {
    val count = last - first + 1
    if (count !in 2..3 || digits[first] == 0 || (count == 3 && digits[first]!! > 2)) return false
    if (first > 0 && count == 2) {
      val before = glyphs[first - 1]
      val pitch = (glyphs[last].right - glyphs[first].right).toDouble()
      val distance = glyphs[first].right - before.right
      if (distance > .75 * pitch && distance < 1.25 * pitch &&
        (before.height > .6 * height || (before.height > .25 * height && before.width < .3 * height))) return false
    }
    val after = glyphs.getOrNull(last + 1) ?: return true
    return !(after.height > .25 * height && after.left - glyphs[last].right < .5 * height)
  }

  private fun digit(strokes: Strokes, glyph: Glyph, outside: Set<Int>, height: Double): Int? {
    if (glyph.height < .8 * height || glyph.height > 1.14 * height || glyph.width > .85 * height) return null
    val width = strokes.width
    val levels = ArrayList<Float>()
    var stray = 0
    var rowsWithStroke = 0
    for (y in glyph.top until glyph.bottom) {
      var any = false
      for (x in glyph.left until glyph.right) {
        val id = strokes.labels[y * width + x]
        if (id == 0) continue
        if (id in outside) stray++
        if (id in glyph.ids) { levels += strokes.contrast.data[y * width + x]; any = true }
      }
      if (any) rowsWithStroke++
    }
    if (stray >= .002 * height * height) return null
    val level = median(levels.toFloatArray())
    if (level <= 0) return null

    val tall = glyph.height
    val one = glyph.width.toDouble() / tall < .36
    if (one && rowsWithStroke < .8 * tall) return null
    // O "1" é estreito: olha também o lugar dos segmentos que deveriam estar apagados.
    val left = if (one) (glyph.right - .56 * tall).toInt() else glyph.left
    if (left < 0) return null
    val cell = Cell(strokes.contrast, level, left, glyph.top, glyph.right - left, tall)
    val lit = floatArrayOf(
      cell.horizontal(.08), cell.vertical(.62, 1.0, .27), cell.vertical(.62, 1.0, .73), cell.horizontal(.92),
      cell.vertical(.0, .38, .73), cell.vertical(.0, .38, .27), cell.horizontal(.5),
    )
    if (lit.any { it > .36f && it < .6f }) return null
    val digit = DIGITS[lit.fold(0) { bits, value -> bits * 2 + if (value > .5f) 1 else 0 }]
    return digit?.takeIf { (it == 1) == one }
  }

  /** O retângulo de um dígito. Cada medida é o contraste típico ao longo do segmento, relativo ao do dígito. */
  private class Cell(val contrast: Gray, val level: Float, val left: Int, val top: Int, val width: Int, val height: Int) {
    fun horizontal(center: Double) = measure(
      (.36 * width).toInt()..(.64 * width).toInt(), ((center - .09) * height).toInt()..((center + .09) * height).toInt(), acrossRows = false)

    fun vertical(from: Double, to: Double, center: Double) = measure(
      (from * width).toInt()..(to * width).toInt(), ((center - .1) * height).toInt()..((center + .1) * height).toInt(), acrossRows = true)

    private fun measure(columns: IntRange, rows: IntRange, acrossRows: Boolean): Float {
      val xs = max(0, columns.first)..min(width - 1, columns.last)
      val ys = max(0, rows.first)..min(height - 1, rows.last)
      val along = if (acrossRows) ys else xs
      val across = if (acrossRows) xs else ys
      return median(FloatArray(along.count()) { index ->
        across.maxOf { other ->
          val x = if (acrossRows) other else along.first + index
          val y = if (acrossRows) along.first + index else other
          contrast.data[(top + y) * contrast.width + left + x]
        }
      }) / level
    }
  }

  private fun median(values: FloatArray): Float {
    if (values.isEmpty()) return 0f
    values.sort()
    val middle = values.size / 2
    return if (values.size % 2 == 1) values[middle] else (values[middle - 1] + values[middle]) / 2
  }
}

/** Só vale o número que dois tamanhos confirmam e que tem o dobro de votos de qualquer outro no mesmo lugar. */
fun List<NumberRow>.confirmed(): List<NumberRow> = filter { row ->
  val votes = HashMap<Int, Int>()
  for (other in this) {
    if (abs(row.y - other.y) < .35 * row.height && abs(row.right - other.right) < .35 * row.height) {
      votes.merge(other.value, other.votes, Int::plus)
    }
  }
  val own = votes.remove(row.value) ?: 0
  own >= 2 && own >= 2 * (votes.values.maxOrNull() ?: 0)
}
