package com.pressaoarterial.alarme.core

/** Um trecho falado. [private]: diz o nome de um remédio, que não pode ser lido antes do desbloqueio. */
data class Line(val text: String, val private: Boolean = false)

object Speech {
  /** "Losartana, 50 mg." A vírgula e o ponto fazem a voz respirar entre o nome, a dose e o próximo remédio. */
  fun medication(title: String, detail: String?): Line {
    val parts = listOfNotNull(title, detail).map { it.trim().trimEnd('.', ',', ';') }.filter { it.isNotEmpty() }
    return Line(parts.joinToString(", ") + ".", private = true)
  }

  /**
   * O que dizer de uma vez. Sem nomes (escondidos), só o título. Com dois horários do mesmo remédio,
   * o nome é dito uma vez.
   */
  fun announce(heading: String, medications: List<Line>, hide: Boolean): List<Line> =
    listOf(Line(heading)) + if (hide) emptyList() else medications.distinct()
}
