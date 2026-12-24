package com.pressaoarterial.alarme

import android.content.Context
import android.os.UserManager
import android.util.AtomicFile
import com.pressaoarterial.alarme.core.Codec
import com.pressaoarterial.alarme.core.State
import org.json.JSONObject
import java.io.File

/** O que não pode ser lido antes do primeiro desbloqueio. */
internal data class Private(val title: String, val detail: String?, val openUrl: String)

/**
 * Dois arquivos fora do backup: horários e fila no armazenamento que abre com o aparelho ainda
 * bloqueado; nomes e links no protegido pela senha. O chamador garante um acesso por vez.
 */
internal class Store(private val context: Context) {
  private var state: State? = null
  private var names: Map<String, Private>? = null

  private val stateFile by lazy { AtomicFile(File(context.createDeviceProtectedStorageContext().noBackupFilesDir, "alarme.json")) }
  private val namesFile by lazy { AtomicFile(File(context.noBackupFilesDir, "alarme-nomes.json")) }

  val unlocked get() = context.getSystemService(UserManager::class.java)?.isUserUnlocked != false

  fun load(): State = state ?: runCatching { Codec.decode(read(stateFile)) }.getOrDefault(State()).also { state = it }

  /** A memória vale mesmo se o disco falhar: o alarme de agora não depende dele. */
  fun save(next: State) {
    if (next == state) return
    state = next
    write(stateFile, Codec.encode(next))
  }

  fun names(): Map<String, Private> {
    names?.let { return it }
    if (!unlocked) return emptyMap()
    return runCatching {
      val json = JSONObject(read(namesFile))
      json.keys().asSequence().associateWith { id ->
        val item = json.getJSONObject(id)
        Private(item.getString("title"), if (item.isNull("detail")) null else item.getString("detail"), item.getString("url"))
      }
    }.getOrDefault(emptyMap()).also { names = it }
  }

  fun saveNames(next: Map<String, Private>) {
    if (next == names) return
    val json = JSONObject()
    next.forEach { (id, item) ->
      json.put(id, JSONObject().put("title", item.title).put("detail", item.detail).put("url", item.openUrl))
    }
    write(namesFile, json.toString())
    names = next
  }

  private fun read(file: AtomicFile) = file.readFully().toString(Charsets.UTF_8)

  private fun write(file: AtomicFile, text: String) {
    val stream = file.startWrite()
    try {
      stream.write(text.toByteArray())
      file.finishWrite(stream)
    } catch (error: Exception) {
      file.failWrite(stream)
      throw error
    }
  }
}
