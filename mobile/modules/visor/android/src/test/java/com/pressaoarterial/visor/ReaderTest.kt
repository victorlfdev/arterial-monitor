package com.pressaoarterial.visor

import com.pressaoarterial.visor.core.DisplayReader
import com.pressaoarterial.visor.core.Frame
import com.pressaoarterial.visor.core.Line
import com.pressaoarterial.visor.core.NetworkInput
import com.pressaoarterial.visor.core.Picture
import com.pressaoarterial.visor.core.Reading
import com.pressaoarterial.visor.core.Recognized
import com.pressaoarterial.visor.core.View
import kotlin.math.cos
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ReaderTest {
  /** Visor desenhado, com fundo claro e os rótulos SYS, DIA e PUL na borda da esquerda. */
  private class Display(private val ink: Int = 40) {
    private val pixels = IntArray(Frame.WIDTH * Frame.HEIGHT) { gray(190) }
    val picture get() = Picture(Frame.WIDTH, Frame.HEIGHT, pixels)

    private fun gray(level: Int) = (0xff shl 24) or (level shl 16) or (level shl 8) or level

    fun box(x0: Int, y0: Int, x1: Int, y1: Int) = apply {
      for (y in y0 until y1) for (x in x0 until x1) pixels[y * Frame.WIDTH + x] = gray(ink)
    }

    /** Escreve com a borda direita em `right`, centrado em `y`. `off` apaga um segmento do último dígito. */
    fun number(text: String, y: Int, height: Int = 140, right: Int = 520, off: Char? = null) = apply {
      val width = height * 55 / 100
      val stroke = height / 8
      text.reversed().forEachIndexed { index, digit ->
        val x1 = right - index * height * 72 / 100
        val x0 = x1 - width
        val top = y - height / 2
        for (segment in SEGMENTS.getValue(digit)) {
          if (index == 0 && segment == off) continue
          val half = height / 2
          when (segment) {
            'a' -> box(x0, top, x1, top + stroke)
            'g' -> box(x0, top + half - stroke / 2, x1, top + half + stroke / 2)
            'd' -> box(x0, top + height - stroke, x1, top + height)
            'b' -> box(x1 - stroke, top, x1, top + half)
            'c' -> box(x1 - stroke, top + half, x1, top + height)
            'f' -> box(x0, top, x0 + stroke, top + half)
            'e' -> box(x0, top + half, x0 + stroke, top + height)
          }
        }
      }
    }
  }

  private val labels = listOf(320.0, 520.0, 720.0)
  private val blind = DisplayReader { Recognized("", 0f) }

  @Test fun `le os segmentos sem a rede`() {
    val display = Display().number("128", 320).number("96", 520).number("73", 720)
    assertEquals(listOf(Reading(128, 96, 73)), blind.read(display.picture, labels))
    val other = Display().number("145", 320).number("70", 520).number("82", 720)
    assertEquals(listOf(Reading(145, 70, 82)), blind.read(other.picture, labels))
  }

  @Test fun `le com pouco contraste`() {
    val display = Display(ink = 160).number("126", 320).number("67", 520).number("64", 720)
    assertEquals(listOf(Reading(126, 67, 64)), blind.read(display.picture, labels))
  }

  @Test fun `numero que nao fica ao lado do rotulo nao vira pulso`() {
    // Como no aparelho de pulso: a pressão em cima, e embaixo a hora.
    val display = Display().number("126", 290).number("67", 490).number("59", 720, height = 80)
    assertEquals(null, blind.read(display.picture, listOf(320.0, 640.0, 720.0)).firstOrNull()?.heartRate)
  }

  @Test fun `sem a minima nao adivinha`() {
    val display = Display().number("128", 320).number("73", 720)
    assertTrue(blind.read(display.picture, labels).isEmpty())
    assertTrue(blind.read(Display().picture, labels).isEmpty())
  }

  @Test fun `segmento apagado que nao forma digito nao e lido`() {
    // Um 6 sem o traço de baixo não é número nenhum.
    val display = Display().number("128", 320).number("76", 520, off = 'd').number("73", 720)
    assertTrue(blind.read(display.picture, labels).isEmpty())
  }

  @Test fun `a rede so vale com confianca e com a quantidade certa de digitos`() {
    val display = Display().number("128", 320).number("96", 520).number("73", 720).picture
    // Responde pela largura do recorte: o número de três dígitos é o mais largo.
    fun network(two: String, three: String, confidence: Float) = DisplayReader { input ->
      Recognized(if (input.width > 1.35 * NetworkInput.HEIGHT) three else two, confidence)
    }
    assertEquals(1, network("80", "128", .5f).read(display, labels).size)
    assertEquals(1, network("800", "28", .99f).read(display, labels).size)
    val both = network("80", "128", .99f).read(display, labels)
    assertEquals(2, both.size)
    assertEquals(Reading(128, 96, 73), both[0])
    assertEquals(80, both[1].diastolic)
  }

  private fun line(text: String, left: Double, y: Double) = Line(text, left, y - 20, left + 90, y + 20)

  @Test fun `acha o visor dos dois lados dos rotulos`() {
    val frames = Frame.find(listOf(line("SYS", 500.0, 100.0), line("DIA.", 500.0, 200.0), line("pul", 500.0, 300.0), line("7:59", 0.0, 0.0)))
    assertEquals(listOf(true, false), frames.map { it.onRight })
    val right = frames[0]
    assertEquals(590.0, right.originX, .01)
    assertEquals(100.0 - .8 * 200, right.originY, .01)
    assertEquals(200 / DisplayReader.UNIT, right.acrossX, 1e-6)
    assertEquals(labels, right.labels.map { Math.round(it * 10) / 10.0 })
    assertEquals(500.0, frames[1].originX + Frame.WIDTH * frames[1].acrossX, .01)
  }

  @Test fun `sem os tres rotulos, ou deitado, nao supoe onde esta o visor`() {
    val sys = line("SYS", 500.0, 100.0)
    val dia = line("DIA", 500.0, 200.0)
    val pul = line("PUL", 500.0, 300.0)
    assertTrue(Frame.find(listOf(sys, dia)).isEmpty())
    assertTrue(Frame.find(listOf(sys, sys, dia, pul)).isEmpty())
    assertTrue(Frame.find(listOf(line("SYS", 0.0, 100.0), line("DIA", 200.0, 100.0), line("PUL", 400.0, 100.0))).isEmpty())
    assertTrue(Frame.find(listOf(sys, line("DIA", 500.0, 400.0), pul)).isEmpty())
  }

  @Test fun `reencontra o visor em outra leitura da mesma foto`() {
    val from = View(1000.0, 1500.0, 1.0, .0)
    val to = View(700.0, 900.0, .5, 5.0)
    val angle = Math.toRadians(5.0)
    fun moved(x: Double, y: Double) = Pair(
      to.centerX + .5 * ((x - 1000) * cos(angle) - (y - 1500) * sin(angle)),
      to.centerY + .5 * ((x - 1000) * sin(angle) + (y - 1500) * cos(angle)))
    for (frame in Frame.find(listOf(line("SYS", 500.0, 900.0), line("DIA", 500.0, 1000.0), line("PUL", 500.0, 1100.0)))) {
      fun Frame.at(x: Double, y: Double) = Pair(originX + x * acrossX + y * downX, originY + x * acrossY + y * downY)
      val same = frame.seenIn(from, to, .0)
      for ((x, y) in listOf(0.0 to 0.0, 1000.0 to 0.0, 300.0 to 900.0)) {
        val expected = frame.at(x, y).let { moved(it.first, it.second) }
        assertEquals(expected.first, same.at(x, y).first, .01)
        assertEquals(expected.second, same.at(x, y).second, .01)
      }
      // Inclinar não tira o rótulo do meio do lugar.
      val edge = if (frame.onRight) .0 else Frame.WIDTH.toDouble()
      val tilted = frame.seenIn(from, to, 2.0)
      assertEquals(same.at(edge, frame.labels[1]).first, tilted.at(edge, frame.labels[1]).first, .01)
      assertEquals(same.at(edge, frame.labels[1]).second, tilted.at(edge, frame.labels[1]).second, .01)
    }
  }

  private companion object {
    val SEGMENTS = mapOf(
      '0' to "abcdef", '1' to "bc", '2' to "abdeg", '3' to "abcdg", '4' to "bcfg",
      '5' to "acdfg", '6' to "acdefg", '7' to "abc", '8' to "abcdefg", '9' to "abcdfg",
    )
  }
}
