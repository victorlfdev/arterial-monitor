import { Platform } from 'react-native';
import { BACKUP_FORMAT, parseBackup } from '../lib/backup';
import { dayKey, parseInstant, toIsoInstant } from '../lib/dates';
import { UserError, toUserError } from '../lib/errors';
import { isValidItem } from './api';
import { usingData } from './data-gate';
import { exportData, importData, validateReading, type BackupItem, type BackupReading } from './localDB';

const MAX_SIZE = 50 * 1024 * 1024;
const MIME = 'application/json';
const TOO_BIG = 'Este arquivo é grande demais para ser uma cópia do PressãoViva.';

/** Texto da cópia de tudo o que há no arquivo em uso. */
export async function createBackup(now = new Date()): Promise<string> {
  const data = await usingData(exportData);
  return JSON.stringify({ app: 'pressaoviva', format: BACKUP_FORMAT, exported_at: now.toISOString(), data });
}

function downloadOnWeb(name: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: MIME }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // O navegador ainda pode estar lendo o endereço quando click() volta.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Apaga as cópias geradas para compartilhar, que têm dados de saúde e não têm senha. Não logo depois de
 * compartilhar: o outro aplicativo ainda pode estar lendo. Ao abrir o app, sair da conta ou excluí-la.
 */
export async function clearBackupCopies(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const { Directory, Paths } = await import('expo-file-system');
    const folder = new Directory(Paths.cache, 'copia');
    if (folder.exists) folder.delete();
  } catch (error) {
    console.warn('Cópias compartilhadas não apagadas:', error);
  }
}

/** Gera a cópia e abre o compartilhamento do sistema. Na web, baixa o arquivo. */
export async function shareBackup(): Promise<void> {
  try {
    const now = new Date();
    const name = `pressaoviva-${dayKey(now)}.json`;
    const content = await createBackup(now);
    if (Platform.OS === 'web') return downloadOnWeb(name, content);

    const { Directory, File, Paths } = await import('expo-file-system');
    const Sharing = await import('expo-sharing');
    if (!await Sharing.isAvailableAsync()) throw new UserError('Este aparelho não tem como compartilhar arquivos.');
    // Sobrescrever a pasta evita que cópias antigas, com dados de saúde, se acumulem no aparelho.
    const folder = new Directory(Paths.cache, 'copia');
    if (folder.exists) folder.delete();
    folder.create();
    const file = new File(folder, name);
    file.create();
    file.write(content);
    await Sharing.shareAsync(file.uri, { mimeType: MIME, UTI: 'public.json', dialogTitle: 'Guardar cópia dos dados' });
  } catch (error) {
    throw toUserError(error, 'Não foi possível gerar a cópia. Tente de novo.');
  }
}

/** Escolhe um arquivo e devolve o conteúdo, para `restoreFromBackup` do store. null se a pessoa desistir. */
export async function pickBackup(): Promise<string | null> {
  try {
    const DocumentPicker = await import('expo-document-picker');
    // Muitos aplicativos de arquivos não reconhecem JSON: filtrar pelo tipo esconderia a cópia.
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false, base64: false });
    if (result.canceled) return null;
    const [asset] = result.assets;
    if (asset.size && asset.size > MAX_SIZE) throw new UserError(TOO_BIG);
    if (Platform.OS === 'web') return await asset.file!.text();
    const { File } = await import('expo-file-system');
    const file = new File(asset.uri);
    try {
      return await file.text();
    } finally {
      try {
        file.delete(); // A cópia temporária também tem dados de saúde.
      } catch {
        // O sistema limpa o cache depois.
      }
    }
  } catch (error) {
    throw toUserError(error, 'Não foi possível abrir o arquivo. Tente de novo.');
  }
}

const isTextOrNull = (value: unknown) => value == null || typeof value === 'string';

function isReading(value: unknown): value is BackupReading {
  const row = value as BackupReading | null;
  if (!row || typeof row !== 'object' || typeof row.client_id !== 'string' || !row.client_id.trim() || row.client_id.length > 128) return false;
  if (![row.medication_name, row.symptoms, row.notes].every(isTextOrNull) || ![null, undefined, 'left', 'right'].includes(row.arm)) return false;
  if (typeof row.created_at !== 'string' || !(parseInstant(row.created_at) <= Date.now() + 5 * 60_000)) return false;
  try {
    validateReading(row);
    return true;
  } catch {
    return false;
  }
}

/** O servidor só aceita UTC, e o app compara horas como texto: um arquivo mexido à mão pode ter outro formato. */
function withUtcInstants(item: BackupItem): BackupItem {
  const data = { ...item.data };
  for (const field of ['taken_at', 'skipped_at', 'stock_at']) if (typeof data[field] === 'string') data[field] = toIsoInstant(data[field]);
  return { ...item, data };
}

function isItem(value: unknown): value is BackupItem {
  const item = value as BackupItem | null;
  return !!item && typeof item === 'object' && isValidItem(item.kind, item.key, item.data);
}

/**
 * Junta uma cópia aos dados em uso, sem apagar nem repetir nada. Linhas com problema ficam de fora.
 * Só o store chama, dentro de `usingData`: ele também atualiza a tela, o sync e os avisos.
 */
export async function importBackup(content: string): Promise<{ readings: number; items: number }> {
  if (content.length > MAX_SIZE) throw new UserError(TOO_BIG);
  const backup = parseBackup(content);
  const readings = backup.readings.filter(isReading);
  const items = backup.items.filter(isItem).map(withUtcInstants);
  const medications = backup.medications.filter((name): name is string => typeof name === 'string' && !!name.trim() && name.length <= 100);
  if (backup.readings.length + backup.items.length > 0 && readings.length + items.length === 0) {
    throw new UserError('Esta cópia está danificada: nenhuma linha pôde ser lida. Nada foi alterado.');
  }
  return importData({ readings, items, medications });
}
