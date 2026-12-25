package com.pressaoarterial.visor.core

import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

class Line(val text: String, val left: Double, val top: Double, val right: Double, val bottom: Double)

/** Como a foto foi vista em uma leitura: girada em torno do centro e ampliada em `scale`. */
class View(val centerX: Double, val centerY: Double, val scale: Double, val degrees: Double)

/**
 * O visor ao lado dos rótulos SYS, DIA e PUL. Um ponto (x, y) da imagem endireitada fica na foto em
 * `origin + x * across + y * down`.
 */
class Frame(
  val onRight: Boolean, val originX: Double, val originY: Double, val acrossX: Double, val acrossY: Double, val downX: Double, val downY: Double,
  val labels: List<Double>,
) {
  /** O mesmo lugar da foto, visto em outra leitura e inclinado mais `tilt` graus. */
  fun seenIn(from: View, to: View, tilt: Double): Frame {
    val scale = to.scale / from.scale
    val turn = Math.toRadians(to.degrees - from.degrees)
    val x = originX - from.centerX
    val y = originY - from.centerY
    fun turnedX(x: Double, y: Double, angle: Double) = x * cos(angle) - y * sin(angle)
    fun turnedY(x: Double, y: Double, angle: Double) = x * sin(angle) + y * cos(angle)
    // Inclina em torno do rótulo do meio, para que os rótulos continuem no lugar.
    val pivotX = if (onRight) .0 else WIDTH.toDouble()
    val pivotY = labels[1]
    val px = x + pivotX * acrossX + pivotY * downX
    val py = y + pivotX * acrossY + pivotY * downY
    val angle = turn + Math.toRadians(tilt)
    val ax = scale * turnedX(acrossX, acrossY, angle)
    val ay = scale * turnedY(acrossX, acrossY, angle)
    val dx = scale * turnedX(downX, downY, angle)
    val dy = scale * turnedY(downX, downY, angle)
    return Frame(
      onRight,
      to.centerX + scale * turnedX(px, py, turn) - pivotX * ax - pivotY * dx,
      to.centerY + scale * turnedY(px, py, turn) - pivotX * ay - pivotY * dy,
      ax, ay, dx, dy, labels,
    )
  }

  companion object {
    const val WIDTH = (2.7 * DisplayReader.UNIT).toInt()
    const val HEIGHT = (3.1 * DisplayReader.UNIT).toInt()
    private val LABELS = listOf("SYS|SIS", "DIA", "PUL|PULSE|PULSO").map { Regex("($it)\\.?", RegexOption.IGNORE_CASE) }

    /** Os dois lados possíveis: cada aparelho põe os rótulos de um lado do visor. */
    fun find(lines: List<Line>): List<Frame> {
      // Nenhum ou mais de um de cada: não dá para saber onde está o visor.
      val labels = LABELS.map { pattern -> lines.singleOrNull { pattern.matches(it.text.trim()) } ?: return emptyList() }
      return listOfNotNull(beside(labels, onRight = true), beside(labels, onRight = false))
    }

    private fun beside(labels: List<Line>, onRight: Boolean): Frame? {
      val points = labels.map { (if (onRight) it.right else it.left) to (it.top + it.bottom) / 2 }
      val (x0, y0) = points.first()
      val (x2, y2) = points.last()
      val length = hypot(x2 - x0, y2 - y0)
      if (length < 20) return null
      val ux = (x2 - x0) / length
      val uy = (y2 - y0) / length
      // Rótulos deitados ou de cabeça para baixo.
      if (uy < .7) return null
      val scale = length / DisplayReader.UNIT
      val above = -.8 * DisplayReader.UNIT
      val start = if (onRight) .0 else -WIDTH.toDouble()
      return Frame(
        onRight,
        x0 + start * scale * uy + above * scale * ux, y0 - start * scale * ux + above * scale * uy,
        scale * uy, -scale * ux, scale * ux, scale * uy,
        points.map { (x, y) -> ((y - y0) * uy + (x - x0) * ux) / scale - above },
      ).takeIf { frame -> frame.labels[0] < frame.labels[1] && frame.labels[1] < frame.labels[2] }
    }
  }
}
