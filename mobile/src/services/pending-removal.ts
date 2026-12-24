import AsyncStorage from '@react-native-async-storage/async-storage';
import { readRegistry, withoutAccount, writeRegistry } from './account-files';
import { deleteFile } from './localDB';

const STORAGE_KEY = '@pressaoviva_exclusao';

/** Conta já excluída no servidor cujos dados ainda precisam sair deste aparelho. */
interface PendingRemoval { accountId: string; file: string }

/** Anote antes de começar a apagar: se o app fechar no meio, a próxima abertura termina. */
export async function planRemoval(removal: PendingRemoval): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(removal));
}

/** Tira a conta do registro, se ainda estiver nele, e apaga o arquivo. Chame com ele fora de uso ou antes de abrir o banco. */
export async function finishRemoval(): Promise<void> {
  const saved = await AsyncStorage.getItem(STORAGE_KEY);
  if (!saved) return;
  const { accountId, file } = JSON.parse(saved) as PendingRemoval;
  const registry = await readRegistry();
  const owned = registry.accounts[accountId]?.file === file;
  if (owned) await writeRegistry(withoutAccount(registry, accountId));
  // Se o arquivo hoje é de outra pessoa, não é mais o que se queria apagar.
  else if ([registry.guest, ...Object.values(registry.accounts).map(entry => entry.file)].includes(file)) return AsyncStorage.removeItem(STORAGE_KEY);
  await deleteFile(file);
  await AsyncStorage.removeItem(STORAGE_KEY);
}
