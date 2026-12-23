const { openDevice } = require('./support/device');

const constants = {
  SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2, SDK_AVAILABLE: 3 },
  HealthConnectFeature: { READ_HEALTH_DATA_HISTORY: 4 },
  FeatureStatus: { UNAVAILABLE: 1, AVAILABLE: 2 },
  RecordingMethod: { RECORDING_METHOD_MANUAL_ENTRY: 3 },
  BloodPressureBodyPosition: { UNKNOWN: 0 },
  BloodPressureMeasurementLocation: { UNKNOWN: 0, LEFT_WRIST: 1, RIGHT_WRIST: 2, LEFT_UPPER_ARM: 3, RIGHT_UPPER_ARM: 4 },
};
const OWN = 'com.pressaoarterial.app';

/** Health Connect em memória: clientRecordId igual com versão maior substitui, como no sistema. */
function fakeHealthConnect() {
  const store = [];
  let status = 3;
  return {
    ...constants,
    store,
    setStatus: value => { status = value; },
    getSdkStatus: async () => status,
    initialize: async () => true,
    getFeatureStatus: jest.fn(async () => 2),
    requestPermission: jest.fn(async permissions => permissions),
    getGrantedPermissions: async () => ['BloodPressure', 'HeartRate'].flatMap(recordType => ['read', 'write'].map(accessType => ({ recordType, accessType }))),
    insertRecords: async records => records.map(record => {
      const { clientRecordId } = record.metadata;
      const existing = store.find(item => item.metadata.dataOrigin === OWN && item.metadata.clientRecordId === clientRecordId);
      const id = existing?.metadata.id ?? `own-${store.length}`;
      const saved = { ...record, metadata: { ...record.metadata, id, dataOrigin: OWN } };
      if (existing) store[store.indexOf(existing)] = saved;
      else store.push(saved);
      return id;
    }),
    deleteRecordsByUuids: async (type, _ids, clientRecordIds) => {
      const kept = store.filter(item => !(item.recordType === type && clientRecordIds.includes(item.metadata.clientRecordId)));
      store.splice(0, store.length, ...kept);
    },
    readRecords: jest.fn(async (type, { pageToken, dataOriginFilter, timeRangeFilter }) => {
      const matches = store.filter(item => item.recordType === type &&
        (!dataOriginFilter || dataOriginFilter.includes(item.metadata.dataOrigin)) &&
        (type !== 'HeartRate' || (item.startTime >= timeRangeFilter.startTime && item.startTime <= timeRangeFilter.endTime)));
      const page = Number(pageToken ?? 0);
      return {
        records: matches.slice(page, page + 1).map(item => (type === 'BloodPressure' ? {
          ...item, systolic: { inMillimetersOfMercury: item.systolic.value }, diastolic: { inMillimetersOfMercury: item.diastolic.value },
        } : item)),
        pageToken: page + 1 < matches.length ? String(page + 1) : undefined,
      };
    }),
  };
}

const outside = (id, time, systolic, diastolic, extra = {}) => ({
  recordType: 'BloodPressure', time, systolic: { value: systolic }, diastolic: { value: diastolic }, measurementLocation: 3,
  metadata: { id, dataOrigin: 'com.omron' }, ...extra,
});

function open(platform, mockModule, name, database) {
  const device = openDevice(database);
  require('react-native').Platform.OS = platform;
  if (name) jest.doMock(name, () => mockModule);
  device.health = require('../health');
  return device;
}

describe('Health Connect', () => {
  const NAME = 'react-native-health-connect';

  test('apagar o pulso ou a medição também apaga a cópia gravada lá', async () => {
    const hc = fakeHealthConnect();
    const device = open('android', hc, NAME);
    await device.health.connectHealth();
    const first = await device.local.saveReading({ systolic: 128, diastolic: 82, heart_rate: 71 });
    await device.health.exportReading(first);
    const edited = await device.local.saveReading({ id: first.id, heart_rate: null });
    await device.health.exportReading(edited);
    expect(hc.store.map(item => item.recordType)).toEqual(['BloodPressure']);
    await device.health.removeFromHealth(edited);
    expect(hc.store).toEqual([]);
    expect(await device.local.getHealthLinks()).toEqual([]);
  });

  test('excluir uma medição importada não mexe no registro do outro app', async () => {
    const hc = fakeHealthConnect();
    hc.store.push(outside('o1', '2026-01-01T10:00:00Z', 130, 80));
    const device = open('android', hc, NAME);
    await device.health.connectHealth();
    await device.health.importReadings();
    await device.health.removeFromHealth((await device.local.getAllReadings())[0]);
    expect(hc.store).toHaveLength(1);
    expect(await device.health.importReadings()).toBe(0);
  });

  test('exporta com data e unidades certas; repetir não duplica e editar atualiza', async () => {
    const hc = fakeHealthConnect();
    const device = open('android', hc, NAME);
    const first = await device.local.saveReading({ systolic: 128, diastolic: 82, heart_rate: 71, arm: 'left', created_at: '2026-01-02T10:30:00Z' });
    await device.health.exportReading(first);
    expect(hc.store).toEqual([]); // ainda não conectado
    expect(await device.health.connectHealth()).toBe(true);
    await Promise.all([device.health.exportReading(first), device.health.exportReading(first)]);
    expect(hc.store).toHaveLength(2);
    expect(hc.store[0]).toMatchObject({
      time: '2026-01-02T10:30:00.000Z', measurementLocation: 3,
      systolic: { value: 128, unit: 'millimetersOfMercury' }, diastolic: { value: 82, unit: 'millimetersOfMercury' },
      metadata: { clientRecordId: first.client_id },
    });
    expect(hc.store[1]).toMatchObject({ startTime: '2026-01-02T10:30:00.000Z', samples: [{ time: '2026-01-02T10:30:00.000Z', beatsPerMinute: 71 }] });
    const edited = await device.local.saveReading({ id: first.id, systolic: 130, diastolic: 82 });
    await device.health.exportReading(edited);
    expect(hc.store).toHaveLength(2);
    expect(hc.store[0].systolic.value).toBe(130);
    expect(hc.store[0].metadata.clientRecordVersion).toBe(Date.parse(edited.updated_at));
    expect(await device.health.importReadings()).toBe(0);
    expect(await device.local.getAllReadings()).toHaveLength(1);
  });

  test('importa todas as páginas uma única vez, com o pulso da mesma origem', async () => {
    const hc = fakeHealthConnect();
    const pulse = (time, value, dataOrigin) => ({ recordType: 'HeartRate', startTime: time, samples: [{ time, beatsPerMinute: value }], metadata: { id: `${value}`, dataOrigin } });
    hc.store.push(
      outside('A', '2026-01-02T10:00:00.000Z', 121.6, 79.4), pulse('2026-01-02T10:00:20.000Z', 66, 'com.omron'), pulse('2026-01-02T10:00:01.000Z', 99, 'com.relogio'),
      outside('B', '2026-01-03T10:00:00.000Z', 80, 120), // impossível
      outside('C', '2026-01-04T10:00:00.000Z', 140, 90),
      outside('D', '2026-01-05T10:00:15.000Z', 118, 76),
    );
    const device = open('android', hc, NAME);
    // Já digitada à mão neste app.
    await device.local.saveReading({ systolic: 118, diastolic: 76, created_at: '2026-01-05T10:00:40Z' });
    await device.health.connectHealth();
    expect(await Promise.all([device.health.importReadings(), device.health.importReadings()])).toEqual([2, 0]);
    const readings = await device.local.getAllReadings();
    expect(readings).toHaveLength(3);
    expect(readings[2]).toMatchObject({ systolic: 122, diastolic: 79, heart_rate: 66, arm: 'left', created_at: '2026-01-02T10:00:00.000Z', client_id: 'health-a', synced_at: null });
    expect(readings[1]).toMatchObject({ systolic: 140, heart_rate: null });
    // Importada não volta para lá, e excluída aqui não reaparece.
    const before = hc.store.length;
    await device.health.exportReading(readings[2]);
    expect(hc.store).toHaveLength(before);
    await device.local.deleteReading(readings[2].id);
    expect(await device.health.importReadings()).toBe(0);
  });

  test('pede a permissão de histórico só onde ela existe, e negá-la não impede conectar', async () => {
    const hc = fakeHealthConnect();
    const device = open('android', hc, NAME);
    const history = { accessType: 'read', recordType: 'ReadHealthDataHistory' };
    hc.requestPermission.mockImplementationOnce(async permissions => permissions.filter(item => item.recordType !== history.recordType));
    expect(await device.health.connectHealth()).toBe(true);
    expect(hc.getFeatureStatus).toHaveBeenCalledWith(4);
    expect(hc.requestPermission.mock.lastCall[0]).toContainEqual(history);

    hc.getFeatureStatus.mockResolvedValueOnce(1);
    expect(await device.health.connectHealth()).toBe(true);
    expect(hc.requestPermission.mock.lastCall[0]).not.toContainEqual(history);
    hc.getFeatureStatus.mockRejectedValueOnce(new Error('versão antiga'));
    expect(await device.health.connectHealth()).toBe(true);
    expect(hc.requestPermission.mock.lastCall[0]).not.toContainEqual(history);

    // Só o histórico, sem a pressão, não é uma conexão.
    hc.requestPermission.mockResolvedValueOnce([history]);
    expect(await device.health.connectHealth()).toBe(false);
  });

  test('sem permissão de histórico, tenta de novo só com os últimos 30 dias', async () => {
    const hc = fakeHealthConnect();
    hc.store.push(outside('A', new Date().toISOString(), 120, 80));
    const device = open('android', hc, NAME);
    await device.health.connectHealth();
    hc.readRecords.mockRejectedValueOnce(new Error('SecurityException'));
    expect(await device.health.importReadings()).toBe(1);
  });

  test('disponibilidade e desconexão', async () => {
    const hc = fakeHealthConnect();
    const device = open('android', hc, NAME);
    expect(await device.health.healthAvailability()).toBe('available');
    await device.health.connectHealth();
    expect(await device.health.isHealthConnected()).toBe(true);
    await device.health.disconnectHealth();
    expect(await device.health.isHealthConnected()).toBe(false);
    hc.setStatus(2);
    expect(await device.health.healthAvailability()).toBe('needs-update');
    expect(await device.health.connectHealth()).toBe(false);
    hc.setStatus(1);
    expect(await device.health.healthAvailability()).toBe('unavailable');
  });
});

describe('HealthKit', () => {
  const NAME = '@kingstinct/react-native-healthkit';
  const source = bundleIdentifier => ({ source: { bundleIdentifier, name: '' } });

  function fakeHealthKit(samples = []) {
    return {
      AuthorizationStatus: { notDetermined: 0, sharingDenied: 1, sharingAuthorized: 2 },
      isHealthDataAvailable: () => true,
      requestAuthorization: jest.fn(async () => true),
      authorizationStatusFor: () => 2,
      currentAppSource: () => ({ bundleIdentifier: OWN }),
      saveCorrelationSample: jest.fn(async () => ({ uuid: 'NOVO' })),
      saveQuantitySample: jest.fn(async () => ({})),
      queryCorrelationSamples: async () => samples,
      queryQuantitySamples: async () => [],
    };
  }

  test('grava a correlação em mmHg na hora da medição, com identificador de sync', async () => {
    const hk = fakeHealthKit();
    const device = open('ios', hk, NAME);
    await device.health.connectHealth();
    // Pedir a correlação lançaria uma exceção nativa.
    expect(JSON.stringify(hk.requestAuthorization.mock.calls)).not.toContain('CorrelationType');
    const reading = await device.local.saveReading({ systolic: 128, diastolic: 82, heart_rate: 71, created_at: '2026-01-02T10:30:00Z' });
    await device.health.exportReading(reading);
    await device.health.exportReading(reading);
    expect(hk.saveCorrelationSample).toHaveBeenCalledTimes(1);
    const [type, samples, start, end, metadata] = hk.saveCorrelationSample.mock.calls[0];
    expect(type).toBe('HKCorrelationTypeIdentifierBloodPressure');
    expect(samples.map(sample => [sample.quantityType, sample.quantity, sample.unit])).toEqual([
      ['HKQuantityTypeIdentifierBloodPressureSystolic', 128, 'mmHg'], ['HKQuantityTypeIdentifierBloodPressureDiastolic', 82, 'mmHg'],
    ]);
    expect([start, end]).toEqual([new Date('2026-01-02T10:30:00Z'), new Date('2026-01-02T10:30:00Z')]);
    expect(metadata).toMatchObject({ HKSyncIdentifier: reading.client_id, HKSyncVersion: Date.parse(reading.updated_at) });
    expect(hk.saveQuantitySample).toHaveBeenCalledWith('HKQuantityTypeIdentifierHeartRate', 'count/min', 71, start, end, expect.anything());
  });

  test('excluir apaga a correlação, as duas pressões e o pulso', async () => {
    const hk = { ...fakeHealthKit(), ComparisonPredicateOperator: { equalTo: 4 }, deleteObjects: jest.fn(async () => 1) };
    const device = open('ios', hk, NAME);
    await device.health.connectHealth();
    const reading = await device.local.saveReading({ systolic: 128, diastolic: 82, heart_rate: 71 });
    await device.health.exportReading(reading);
    await device.health.removeFromHealth(reading);
    expect(hk.deleteObjects.mock.calls.map(([, filter]) => filter.metadata.value.replace(reading.client_id, '')).sort()).toEqual(['', ':dia', ':hr', ':sys']);
  });

  test('importa convertendo kPa e ignora o que o próprio app gravou', async () => {
    const sample = (uuid, origin, systolic, diastolic, unit) => ({
      uuid, startDate: new Date('2026-01-02T10:00:00Z'), metadata: {}, sourceRevision: source(origin),
      objects: [
        { quantityType: 'HKQuantityTypeIdentifierBloodPressureSystolic', quantity: systolic, unit },
        { quantityType: 'HKQuantityTypeIdentifierBloodPressureDiastolic', quantity: diastolic, unit },
      ],
    });
    const device = open('ios', fakeHealthKit([sample('K', 'com.omron', 16, 10.7, 'kPa'), sample('P', OWN, 125, 80, 'mmHg'), sample('X', 'com.omron', 1.2, 0.8, 'atm')]), NAME);
    await device.health.connectHealth();
    expect(await device.health.importReadings()).toBe(1);
    expect(await device.health.importReadings()).toBe(0);
    expect((await device.local.getAllReadings())[0]).toMatchObject({ systolic: 120, diastolic: 80 });
  });
});

test('na web e sem o módulo nativo tudo degrada sem lançar erro', async () => {
  for (const platform of ['web', 'android']) {
    const device = openDevice();
    require('react-native').Platform.OS = platform;
    jest.doMock('react-native-health-connect', () => { throw new Error('não está no Expo Go'); });
    const health = require('../health');
    expect(await health.healthAvailability()).toBe('unavailable');
    expect(await health.connectHealth()).toBe(false);
    expect(await health.isHealthConnected()).toBe(false);
    expect(await health.importReadings()).toBe(0);
    await health.exportReading(await device.local.saveReading({ systolic: 120, diastolic: 80 }));
  }
});
