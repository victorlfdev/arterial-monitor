import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { UserError, toUserError } from '../lib/errors';
import type { Reading } from '../types';
import { getDataVersion, usingData } from './data-gate';
import {
  deleteHealthLinks, getAllReadings, getHealthLinks, getHealthLinksFor, getMeta, insertImportedReadings, saveHealthLink, setMeta,
  validateReading, type ImportedReading,
} from './localDB';

export type HealthAvailability = 'available' | 'unavailable' | 'needs-update';

/** Medição vinda do app de saúde do sistema, já em mmHg e bpm. */
interface ExternalReading {
  id: string;
  systolic: number;
  diastolic: number;
  time: Date;
  /** Identificador dado por quem gravou; se for nosso, é o client_id. */
  clientId: string | null;
  arm: Reading['arm'];
  /** Busca o pulso gravado junto pela mesma origem. */
  heartRate: () => Promise<number | null>;
}

interface HealthProvider {
  availability(): Promise<HealthAvailability>;
  requestAccess(): Promise<boolean>;
  hasAccess(): Promise<boolean>;
  /** Grava ou substitui; devolve o id externo. */
  write(reading: Reading): Promise<string>;
  /** Apaga o que este app gravou: a medição inteira ou só o pulso. */
  remove(clientId: string, only?: 'pulse'): Promise<void>;
  /** Medições gravadas por outros apps. */
  read(): Promise<ExternalReading[]>;
}

const PULSE_WINDOW_MS = 60_000;

/** O pulso só vale se foi gravado pela mesma origem, junto com a pressão. */
function nearestPulse(samples: { time: number; value: number }[], time: number): number | null {
  const [nearest] = samples
    .filter(sample => Math.abs(sample.time - time) <= PULSE_WINDOW_MS)
    .sort((a, b) => Math.abs(a.time - time) - Math.abs(b.time - time));
  const value = nearest && Math.round(nearest.value);
  return value && value >= 20 && value <= 300 ? value : null;
}

// ---------------------------------------------------------------- Android: Health Connect

async function healthConnect(): Promise<HealthProvider> {
  const hc = await import('react-native-health-connect');
  const ownPackage = Constants.expoConfig?.android?.package ?? 'com.pressaoarterial.app';
  const has = (granted: { accessType: string; recordType: string }[], accessType: string) =>
    granted.some(item => item.recordType === 'BloodPressure' && item.accessType === accessType);

  async function readAll<T>(readPage: (pageToken?: string) => Promise<{ records: T[]; pageToken?: string }>): Promise<T[]> {
    const records: T[] = [];
    let pageToken: string | undefined;
    do {
      const page = await readPage(pageToken);
      records.push(...page.records);
      pageToken = page.pageToken || undefined;
    } while (pageToken);
    return records;
  }

  return {
    async availability() {
      const status = await hc.getSdkStatus();
      if (status === hc.SdkAvailabilityStatus.SDK_AVAILABLE) return 'available';
      return status === hc.SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ? 'needs-update' : 'unavailable';
    },
    async requestAccess() {
      if (!await hc.initialize()) return false;
      // Sem ela, só dá para ler os últimos 30 dias. É opcional: versões antigas não a têm e a pessoa pode negar.
      const history = await hc.getFeatureStatus(hc.HealthConnectFeature.READ_HEALTH_DATA_HISTORY)
        .then(status => status === hc.FeatureStatus.AVAILABLE, () => false);
      const granted = await hc.requestPermission([
        { accessType: 'read', recordType: 'BloodPressure' },
        { accessType: 'write', recordType: 'BloodPressure' },
        { accessType: 'read', recordType: 'HeartRate' },
        { accessType: 'write', recordType: 'HeartRate' },
        ...(history ? [{ accessType: 'read', recordType: 'ReadHealthDataHistory' } as const] : []),
      ]);
      return has(granted, 'read') || has(granted, 'write');
    },
    async hasAccess() {
      if (!await hc.initialize()) return false;
      const granted = await hc.getGrantedPermissions();
      return has(granted, 'read') || has(granted, 'write');
    },
    async write(reading) {
      const granted = await hc.getGrantedPermissions();
      if (!has(granted, 'write')) throw new UserError('Permita gravar a pressão arterial no Health Connect.');
      const time = new Date(reading.created_at).toISOString();
      // Mesmo clientRecordId com versão maior: o Health Connect atualiza em vez de duplicar.
      const metadata = (suffix: string) => ({
        clientRecordId: `${reading.client_id}${suffix}`,
        clientRecordVersion: Date.parse(reading.updated_at),
        recordingMethod: hc.RecordingMethod.RECORDING_METHOD_MANUAL_ENTRY,
      });
      const { LEFT_UPPER_ARM, RIGHT_UPPER_ARM, UNKNOWN } = hc.BloodPressureMeasurementLocation;
      const [id] = await hc.insertRecords([{
        recordType: 'BloodPressure',
        time,
        systolic: { value: reading.systolic, unit: 'millimetersOfMercury' },
        diastolic: { value: reading.diastolic, unit: 'millimetersOfMercury' },
        bodyPosition: hc.BloodPressureBodyPosition.UNKNOWN,
        measurementLocation: reading.arm === 'left' ? LEFT_UPPER_ARM : reading.arm === 'right' ? RIGHT_UPPER_ARM : UNKNOWN,
        metadata: metadata(''),
      }]);
      if (reading.heart_rate !== null && granted.some(item => item.recordType === 'HeartRate' && item.accessType === 'write')) {
        await hc.insertRecords([{
          recordType: 'HeartRate',
          startTime: time,
          // O intervalo não pode ter duração zero.
          endTime: new Date(Date.parse(time) + 1000).toISOString(),
          samples: [{ time, beatsPerMinute: reading.heart_rate }],
          metadata: metadata(':hr'),
        }]);
      }
      return id;
    },
    async remove(clientId, only) {
      await hc.deleteRecordsByUuids('HeartRate', [], [`${clientId}:hr`]);
      if (!only) await hc.deleteRecordsByUuids('BloodPressure', [], [clientId]);
    },
    async read() {
      const granted = await hc.getGrantedPermissions();
      if (!has(granted, 'read')) throw new UserError('Permita ler a pressão arterial no Health Connect.');
      const canReadPulse = granted.some(item => item.recordType === 'HeartRate' && item.accessType === 'read');
      const since = (startTime: string) => readAll(pageToken => hc.readRecords('BloodPressure', {
        timeRangeFilter: { operator: 'after', startTime }, pageSize: 1000, ...(pageToken ? { pageToken } : {}),
      }));
      // Sem a permissão de histórico, o sistema pode recusar períodos com mais de 30 dias.
      const records = await since('2000-01-01T00:00:00Z')
        .catch(() => since(new Date(Date.now() - 29 * 86_400_000).toISOString()));
      const { LEFT_UPPER_ARM, LEFT_WRIST, RIGHT_UPPER_ARM, RIGHT_WRIST } = hc.BloodPressureMeasurementLocation;
      return records.flatMap((record): ExternalReading[] => {
        const { id, dataOrigin, clientRecordId } = record.metadata ?? {};
        if (!id || dataOrigin === ownPackage) return [];
        const time = new Date(record.time);
        const place = record.measurementLocation;
        return [{
          id, time, clientId: clientRecordId ?? null,
          systolic: record.systolic.inMillimetersOfMercury,
          diastolic: record.diastolic.inMillimetersOfMercury,
          arm: place === LEFT_UPPER_ARM || place === LEFT_WRIST ? 'left'
            : place === RIGHT_UPPER_ARM || place === RIGHT_WRIST ? 'right' : null,
          heartRate: async () => {
            if (!canReadPulse || !dataOrigin) return null;
            const { records: pulses } = await hc.readRecords('HeartRate', {
              timeRangeFilter: {
                operator: 'between',
                startTime: new Date(time.getTime() - PULSE_WINDOW_MS).toISOString(),
                endTime: new Date(time.getTime() + PULSE_WINDOW_MS).toISOString(),
              },
              dataOriginFilter: [dataOrigin],
            });
            return nearestPulse(pulses.flatMap(pulse => pulse.samples.map(
              sample => ({ time: Date.parse(sample.time), value: sample.beatsPerMinute }))), time.getTime());
          },
        }];
      });
    },
  };
}

// ---------------------------------------------------------------- iOS: HealthKit

const HK_PRESSURE = 'HKCorrelationTypeIdentifierBloodPressure';
const HK_SYSTOLIC = 'HKQuantityTypeIdentifierBloodPressureSystolic';
const HK_DIASTOLIC = 'HKQuantityTypeIdentifierBloodPressureDiastolic';
const HK_HEART_RATE = 'HKQuantityTypeIdentifierHeartRate';
const MMHG_PER_KPA = 7.500616827;

/** O HealthKit devolve a pressão na unidade preferida da pessoa, que pode ser kPa. */
function toMmHg(quantity: number, unit: string): number | null {
  if (unit === 'mmHg') return quantity;
  if (unit === 'kPa') return quantity * MMHG_PER_KPA;
  return null;
}

async function healthKit(): Promise<HealthProvider> {
  const hk = await import('@kingstinct/react-native-healthkit');
  const types = [HK_SYSTOLIC, HK_DIASTOLIC, HK_HEART_RATE] as const;
  const canWrite = (type: (typeof types)[number]) => hk.authorizationStatusFor(type) === hk.AuthorizationStatus.sharingAuthorized;

  return {
    async availability() {
      return hk.isHealthDataAvailable() ? 'available' : 'unavailable';
    },
    async requestAccess() {
      // O HealthKit não aceita pedir acesso à correlação, só às grandezas que a formam.
      return hk.requestAuthorization({ toShare: types, toRead: types });
    },
    async hasAccess() {
      // Por privacidade, o iOS nunca informa se a leitura foi negada; basta já ter perguntado.
      return hk.authorizationStatusFor(HK_SYSTOLIC) !== hk.AuthorizationStatus.notDetermined;
    },
    async write(reading) {
      if (!canWrite(HK_SYSTOLIC) || !canWrite(HK_DIASTOLIC)) {
        throw new UserError('Permita gravar a pressão arterial no app Saúde.');
      }
      const date = new Date(reading.created_at);
      // Mesmo identificador com versão maior: o HealthKit substitui em vez de duplicar.
      const metadata = (suffix: string) => ({
        HKSyncIdentifier: `${reading.client_id}${suffix}`, HKSyncVersion: Date.parse(reading.updated_at), HKWasUserEntered: true,
      });
      const quantity = (quantityType: typeof HK_SYSTOLIC | typeof HK_DIASTOLIC, value: number, suffix: string) => ({
        quantityType, quantity: value, unit: 'mmHg', startDate: date, endDate: date, metadata: metadata(suffix),
      });
      const saved = await hk.saveCorrelationSample(HK_PRESSURE, [
        quantity(HK_SYSTOLIC, reading.systolic, ':sys'), quantity(HK_DIASTOLIC, reading.diastolic, ':dia'),
      ], date, date, metadata(''));
      if (!saved) throw new Error('HealthKit não gravou a medição');
      if (reading.heart_rate !== null && canWrite(HK_HEART_RATE)) {
        await hk.saveQuantitySample(HK_HEART_RATE, 'count/min', reading.heart_rate, date, date, metadata(':hr'));
      }
      return saved.uuid;
    },
    async remove(clientId, only) {
      const erase = (type: Parameters<typeof hk.deleteObjects>[0], suffix: string) => hk.deleteObjects(type, {
        metadata: { withMetadataKey: 'HKSyncIdentifier', operatorType: hk.ComparisonPredicateOperator.equalTo, value: `${clientId}${suffix}` },
      });
      await erase(HK_HEART_RATE, ':hr');
      if (only) return;
      // Apagar a correlação não apaga as duas grandezas que a formam.
      await erase(HK_PRESSURE, '');
      await erase(HK_SYSTOLIC, ':sys');
      await erase(HK_DIASTOLIC, ':dia');
    },
    async read() {
      const own = hk.currentAppSource().bundleIdentifier;
      const samples = await hk.queryCorrelationSamples(HK_PRESSURE, { limit: 0, ascending: true });
      return samples.flatMap((sample): ExternalReading[] => {
        const origin = sample.sourceRevision.source.bundleIdentifier;
        if (origin === own) return [];
        const value = (type: string) => {
          const object = sample.objects.find(item => 'quantityType' in item && item.quantityType === type);
          return object && 'quantity' in object ? toMmHg(object.quantity, object.unit) : null;
        };
        const systolic = value(HK_SYSTOLIC);
        const diastolic = value(HK_DIASTOLIC);
        if (systolic === null || diastolic === null) return [];
        const syncId = sample.metadata.HKSyncIdentifier;
        return [{
          id: sample.uuid, systolic, diastolic, time: sample.startDate, arm: null,
          clientId: typeof syncId === 'string' ? syncId : null,
          heartRate: async () => {
            const time = sample.startDate.getTime();
            const pulses = await hk.queryQuantitySamples(HK_HEART_RATE, {
              limit: 0, unit: 'count/min',
              filter: { date: { startDate: new Date(time - PULSE_WINDOW_MS), endDate: new Date(time + PULSE_WINDOW_MS) } },
            });
            return nearestPulse(pulses
              .filter(pulse => pulse.sourceRevision.source.bundleIdentifier === origin)
              .map(pulse => ({ time: pulse.startDate.getTime(), value: pulse.quantity })), time);
          },
        }];
      });
    },
  };
}

// ---------------------------------------------------------------- Parte comum

/** null na web, no Expo Go e em qualquer build sem o módulo nativo. */
async function loadProvider(): Promise<HealthProvider | null> {
  try {
    if (Platform.OS === 'android') return await healthConnect();
    if (Platform.OS === 'ios') return await healthKit();
  } catch {
    // Módulo nativo ausente.
  }
  return null;
}

export async function healthAvailability(): Promise<HealthAvailability> {
  try {
    return await (await loadProvider())?.availability() ?? 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export async function connectHealth(): Promise<boolean> {
  const version = getDataVersion();
  const provider = await loadProvider();
  try {
    if (!provider || await provider.availability() !== 'available' || !await provider.requestAccess()) return false;
    await usingData(async () => {
      // A permissão pode demorar: a ligação vale só para quem a pediu.
      if (version !== getDataVersion()) throw new UserError('A conta mudou. Toque em Conectar de novo.');
      await setMeta('health_connected', '1');
    });
    return true;
  } catch (error) {
    throw toUserError(error, 'Não foi possível conectar ao app de saúde.');
  }
}

/** Para de usar o app de saúde. As permissões e os dados já gravados ficam como estão. */
export async function disconnectHealth(): Promise<void> {
  await usingData(() => setMeta('health_connected', null));
}

export async function isHealthConnected(): Promise<boolean> {
  try {
    if (Platform.OS === 'web' || !await getMeta('health_connected')) return false;
    return await (await loadProvider())?.hasAccess() ?? false;
  } catch {
    return false;
  }
}

let work: Promise<unknown> = Promise.resolve();

/** Uma operação por vez, para duas chamadas seguidas não gravarem a mesma medição. A troca de conta espera por ela. */
function exclusive<T>(task: () => Promise<T>, continuing = false): Promise<T> {
  return usingData(() => {
    const result = work.then(task);
    work = result.catch(() => {});
    return result;
  }, continuing);
}

/** Grava a medição no app de saúde. Não faz nada se não estiver conectado ou se nada mudou desde a última vez. */
export function exportReading(reading: Reading): Promise<void> {
  return exclusive(async () => {
    if (!await isHealthConnected()) return;
    const links = await getHealthLinksFor(reading.client_id);
    // Importada de lá: exportar criaria uma cópia. Mesma versão: já está lá.
    if (links.some(link => link.version === 'import' || link.version === reading.updated_at)) return;
    const provider = await loadProvider();
    if (!provider) return;
    try {
      const externalId = await provider.write(reading);
      // Pulso apagado numa edição: o valor antigo não pode continuar lá.
      if (reading.heart_rate === null && links.length) await provider.remove(reading.client_id, 'pulse');
      await saveHealthLink({ external_id: externalId, client_id: reading.client_id, version: reading.updated_at });
    } catch (error) {
      throw toUserError(error, 'Não foi possível gravar a medição no app de saúde.');
    }
  }, true);
}

/** Medição excluída aqui: apaga a cópia que este app gravou. O que veio de outros apps fica como está. */
export function removeFromHealth(reading: Reading): Promise<void> {
  return exclusive(async () => {
    const links = await getHealthLinksFor(reading.client_id);
    if (!links.length || links.some(link => link.version === 'import') || !await isHealthConnected()) return;
    await (await loadProvider())?.remove(reading.client_id);
    await deleteHealthLinks(reading.client_id);
  }, true);
}

const minuteKey = (time: number, systolic: number, diastolic: number) => `${Math.floor(time / 60_000)}|${systolic}|${diastolic}`;

/** Importa as medições de outros apps e devolve quantas são novas. Repetir não duplica. */
export function importReadings(): Promise<number> {
  return exclusive(async () => {
    if (!await isHealthConnected()) return 0;
    const provider = await loadProvider();
    if (!provider) return 0;
    try {
      const [external, links, local] = await Promise.all([provider.read(), getHealthLinks(), getAllReadings()]);
      const linked = new Set(links.map(link => link.external_id));
      const clientIds = new Set(local.map(reading => reading.client_id));
      // A mesma medição digitada nos dois apps também não entra de novo.
      const measured = new Set(local.map(reading => minuteKey(Date.parse(reading.created_at), reading.systolic, reading.diastolic)));
      const items: ImportedReading[] = [];
      for (const item of external) {
        const systolic = Math.round(item.systolic);
        const diastolic = Math.round(item.diastolic);
        const time = item.time.getTime();
        if (linked.has(item.id) || (item.clientId && clientIds.has(item.clientId))) continue;
        if (!Number.isFinite(time) || measured.has(minuteKey(time, systolic, diastolic))) continue;
        try {
          validateReading({ systolic, diastolic });
        } catch {
          continue; // Valor impossível gravado por outro app: não entra no histórico.
        }
        linked.add(item.id);
        measured.add(minuteKey(time, systolic, diastolic));
        items.push({
          external_id: item.id,
          // Derivado do id externo: outro aparelho que importe a mesma medição chega ao mesmo client_id.
          client_id: `health-${item.id.toLowerCase()}`,
          systolic, diastolic, heart_rate: await item.heartRate().catch(() => null),
          medication_used: null, medication_name: null, symptoms: null, notes: null, arm: item.arm,
          created_at: item.time.toISOString(),
        });
      }
      return items.length ? await insertImportedReadings(items) : 0;
    } catch (error) {
      throw toUserError(error, 'Não foi possível importar as medições do app de saúde.');
    }
  });
}
