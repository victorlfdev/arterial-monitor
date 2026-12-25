package com.pressaoarterial.visor.core

import java.util.stream.Collectors
import java.util.stream.IntStream
import kotlin.math.abs
import kotlin.math.max

data class Reading(val systolic: Int, val diastolic: Int, val heartRate: Int?)

/** Folga aceita entre as linhas: as caixas que a rede lê são menos exatas que as dos segmentos. */
private class Tolerance(val height: Double, val gap: ClosedFloatingPointRange<Double>, val right: Double, val pulse: Double)

/**
 * Lê o visor já endireitado, por dois caminhos independentes: os segmentos, um a um, e uma rede de reconhecimento.
 * `labels` é a altura de SYS, DIA e PUL na imagem, em que a distância entre SYS e PUL vale `UNIT` pixels.
 */
class DisplayReader(private val recognize: (NetworkInput) -> Recognized) {
  /** Os traços do visor vistos em um tamanho de dígito. Um pixel daqui vale `scale` da imagem recebida. */
  private class Level(val strokes: Strokes, val scale: Double) {
    val heights = listOf(strokes.size, strokes.size * HALF_STEP)
  }

  /** No máximo uma leitura por caminho. */
  fun read(picture: Picture, labels: List<Double>): List<Reading> {
    val gray = picture.toGray()
    val levels = IntStream.range(0, SIZES).parallel().mapToObj {
      val size = SMALLEST * UNIT * Math.pow(STEP, it.toDouble())
      // Dígitos grandes são procurados em uma imagem menor: lê igual e muito mais rápido.
      val scale = max(FINEST, size / DIGIT)
      Level(Strokes.find(gray.shrink(scale), size / scale), scale)
    }.collect(Collectors.toList())
    return listOfNotNull(bySegments(levels, labels), byNetwork(levels, picture, labels))
  }

  private fun bySegments(levels: List<Level>, labels: List<Double>): Reading? {
    val rows = levels.flatMap { level ->
      level.heights.flatMap { SegmentReader.rows(level.strokes, it) }
        .map { it.copy(y = it.y * level.scale, right = it.right * level.scale, height = it.height * level.scale) }
    }
    return single(match(rows.confirmed(), labels, SEGMENTS))
  }

  private fun byNetwork(levels: List<Level>, picture: Picture, labels: List<Double>): Reading? {
    val finder = RowFinder()
    for (level in levels) for (height in level.heights) finder.add(level.strokes, height, level.scale)
    val rows = finder.candidates.mapNotNull { candidate ->
      val result = NetworkInput.from(picture, candidate)?.let(recognize) ?: return@mapNotNull null
      val text = result.text.replace(" ", "")
      val plausible = text.length == candidate.digits && text.all { it in '0'..'9' } && text[0] != '0' && (text.length == 2 || text[0] in "12")
      if (!plausible || result.confidence < MIN_CONFIDENCE) null
      else NumberRow(text.toInt(), (candidate.top + candidate.bottom) / 2, candidate.right, candidate.bottom - candidate.top, candidate.votes)
    }
    return single(match(rows.confirmed(), labels, NETWORK))
  }

  companion object {
    /** Distância entre SYS e PUL na imagem recebida. */
    const val UNIT = 400.0
    private const val FINEST = UNIT / 260
    /** Altura de dígito que basta para ler, em pixels. */
    private const val DIGIT = 100.0
    private const val SMALLEST = .25
    private const val STEP = 1.09
    private const val HALF_STEP = 1.045
    private const val SIZES = 20
    private const val MIN_CONFIDENCE = .9f
    private val SEGMENTS = Tolerance(.15, 1.0..1.7, .4, .8)
    private val NETWORK = Tolerance(.35, .7..1.8, .6, .6)

    private fun match(rows: List<NumberRow>, labels: List<Double>, tolerance: Tolerance): Set<Reading> {
      val found = LinkedHashSet<Reading>()
      val spacing = minOf(labels[1] - labels[0], labels[2] - labels[1])
      val beside = { row: NumberRow, label: Int -> abs(row.y - labels[label]) < .4 * spacing }
      for (top in rows) {
        // A linha perto de DIA ou PUL não pode ser a máxima, mesmo que a de cima não tenha sido lida.
        if (top.value !in 60..280 || labels.indices.minByOrNull { abs(top.y - labels[it]) } != 0 || abs(top.y - labels[0]) > .45 * UNIT) continue
        for (below in rows) {
          if (below.value !in 30..180 || top.value - below.value < 10) continue
          val gap = (below.y - top.y) / top.height
          if (abs(top.height - below.height) > tolerance.height * top.height || gap <= tolerance.gap.start || gap >= tolerance.gap.endInclusive ||
            abs(top.right - below.right) > tolerance.right * top.height) continue
          // O pulso só vale nos aparelhos em que cada número fica ao lado do rótulo: em outros, essa linha é hora ou data.
          val pulses = if (!beside(top, 0) || !beside(below, 1)) emptySet() else rows
            .filter { beside(it, 2) && it.value in 30..220 && abs(it.right - below.right) < tolerance.right * top.height && it.y > below.y + tolerance.pulse * top.height }
            .mapTo(HashSet()) { it.value }
          found += Reading(top.value, below.value, pulses.singleOrNull())
        }
      }
      return found
    }

    private fun single(readings: Set<Reading>): Reading? {
      val first = readings.firstOrNull() ?: return null
      if (readings.any { it.systolic != first.systolic || it.diastolic != first.diastolic }) return null
      return if (readings.size == 1) first else first.copy(heartRate = null)
    }
  }
}
