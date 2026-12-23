import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { UserError, toUserError } from '../lib/errors';
import { parseMonitorText, type MonitorReading } from '../lib/ocr';

/** O reconhecimento é feito no próprio aparelho; a web e o Expo Go não têm o módulo. */
export function isOcrAvailable(): boolean {
  if (Platform.OS === 'web') return false;
  return requireOptionalNativeModule<{ isSupported?: boolean }>('ExpoTextExtractor')?.isSupported === true;
}

/** Lê o visor por uma foto. null = a pessoa cancelou. Os números sempre devem ser conferidos na tela. */
export async function readMonitor(source: 'camera' | 'library'): Promise<MonitorReading | null> {
  if (!isOcrAvailable()) throw new UserError('A leitura por foto não está disponível neste aparelho.');
  try {
    const ImagePicker = await import('expo-image-picker');
    if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
      throw new UserError('Permita o uso da câmera nas configurações do aparelho para ler o visor.');
    }
    const options = { mediaTypes: ['images' as const], quality: 1 };
    const result = source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled || !result.assets?.length) return null;
    const { extractTextFromImage } = await import('expo-text-extractor');
    return parseMonitorText(await extractTextFromImage(result.assets[0].uri));
  } catch (error) {
    throw toUserError(error, 'Não foi possível ler a foto. Digite os números do visor.');
  }
}
