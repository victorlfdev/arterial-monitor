import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { UserError, toUserError } from '../lib/errors';
import { combineReadings, parseMonitorText, sawPulse, type MonitorReading, type PhotoPass } from '../lib/ocr';
import Visor from '../../modules/visor';

/** O reconhecimento é feito no próprio aparelho; a web e o Expo Go não têm o módulo. */
export function isOcrAvailable(): boolean {
  if (Platform.OS === 'web') return false;
  if (Visor) return true;
  return requireOptionalNativeModule<{ isSupported?: boolean }>('ExpoTextExtractor')?.isSupported === true;
}

/**
 * Lado maior da foto e inclinação de cada leitura, das que mais acertam para as que menos acertam.
 * Menor que isso, os leitores começam a trocar dígitos (um 0 vira 8).
 */
const PASSES: [longSide: number, rotation: number][] = [
  [3264, 0], [1800, 5], [1800, 0], [2400, 5], [2400, 0], [3264, 5], [3264, -5], [2400, -5], [1800, -5],
];
/** Há aparelhos que não mostram o pulso junto com a pressão: depois destas leituras, para de procurar. */
const PASSES_WITHOUT_PULSE = 3;

/** Lê a mesma foto de formas um pouco diferentes até os três números se confirmarem. */
async function readPhoto(uri: string): Promise<MonitorReading> {
  if (!Visor) {
    const { extractTextFromImage } = await import('expo-text-extractor');
    return parseMonitorText(await extractTextFromImage(uri));
  }
  const passes: PhotoPass[] = [];
  let reading = combineReadings(passes);
  for (const [longSide, rotation] of PASSES) {
    passes.push(await Visor.read(uri, longSide, rotation));
    reading = combineReadings(passes);
    if (reading.confident) break;
    const pressure = reading.systolic !== null && reading.diastolic !== null;
    if (pressure && passes.length >= PASSES_WITHOUT_PULSE && !sawPulse(passes)) break;
  }
  return reading;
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
    return await readPhoto(result.assets[0].uri);
  } catch (error) {
    throw toUserError(error, 'Não foi possível ler a foto. Digite os números do visor.');
  }
}
