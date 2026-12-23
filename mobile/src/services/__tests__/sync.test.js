const { openDevice, DatabaseSync } = require('./support/device');
const { FakeServer, serve } = require('./support/fake-server');

const A = 'http://servidor-a';
const B = 'http://servidor-b';
const originalFetch = global.fetch;
let server;

beforeEach(() => {
  server = new FakeServer();
  serve({ [A]: server });
});
afterEach(() => { global.fetch = originalFetch; });

const measure = (device, systolic, extra = {}) => device.local.saveReading({ systolic, diastolic: 80, ...extra });
const values = async device => (await device.local.getAllReadings()).map(reading => reading.systolic).sort();

/** Banco deixado por uma versão antiga do app. */
function legacyDatabase(rows) {
  const database = new DatabaseSync(':memory:');
  database.exec(`CREATE TABLE readings (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER UNIQUE, systolic INTEGER NOT NULL,
    diastolic INTEGER NOT NULL, heart_rate INTEGER, medication_used INTEGER DEFAULT 0, medication_name TEXT, symptoms TEXT, notes TEXT,
    arm TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, synced_at TEXT, client_id TEXT, deleted_at TEXT)`);
  for (const row of rows) {
    const full = { diastolic: 80, medication_used: 0, updated_at: row.created_at, ...row };
    const names = Object.keys(full);
    database.prepare(`INSERT INTO readings (${names}) VALUES (${names.map(() => '?')})`).run(...Object.values(full));
  }
  return database;
}

describe('envio e recebimento', () => {
  test('envia em lotes de 100, recebe por páginas e o segundo sync não relê o histórico', async () => {
    const device = openDevice();
    for (let i = 0; i < 230; i++) await measure(device, 100 + (i % 80), { diastolic: 60 });
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 0 });
    expect(server.requests.filter(item => item.method === 'POST').map(item => item.body.changes.length)).toEqual([100, 100, 30]);
    expect(await device.local.getPendingCount()).toBe(0);

    const other = openDevice();
    await other.sync.fullSync();
    expect(await other.local.getAllReadings()).toHaveLength(230);

    server.requests = [];
    server.insert({ systolic: 150, diastolic: 90 });
    await other.sync.fullSync();
    expect(server.requests.map(item => item.path)).toEqual(['/api/sync?after=230&limit=500']);
    expect(await other.local.getAllReadings()).toHaveLength(231);
  });

  test('um item recusado não trava os demais nem o pull, guarda o motivo e volta ao ser corrigido', async () => {
    const device = openDevice();
    const bad = await measure(device, 111, { notes: 'RECUSAR' });
    await measure(device, 122);
    server.insert({ systolic: 133, diastolic: 80 });
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 1 });
    expect(await values(device)).toEqual([111, 122, 133]);
    expect(server.live()).toHaveLength(2);
    expect(await device.local.getReading(bad.id)).toMatchObject({ sync_error: 'Observação recusada', synced_at: null });
    await device.local.saveReading({ id: bad.id, systolic: 111, diastolic: 80, notes: 'ok' });
    await device.sync.fullSync();
    expect(await device.local.getReading(bad.id)).toMatchObject({ sync_error: null, synced_at: expect.any(String) });
  });

  test('se o servidor recusar o lote inteiro, só o item culpado fica de fora', async () => {
    const device = openDevice();
    for (const systolic of [110, 120, 130, 140, 150]) await measure(device, systolic);
    server.before = ({ method, body }) =>
      method === 'POST' && body.changes?.some(change => change.reading.systolic === 130) ? { status: 400, body: { error: 'ruim' } } : null;
    expect(await device.sync.fullSync()).toMatchObject({ status: 'ok', rejected: 1 });
    expect(server.live().map(row => row.systolic).sort()).toEqual([110, 120, 140, 150]);
  });

  test('texto com símbolos vai e volta sem alteração', async () => {
    const device = openDevice();
    const notes = `<b>"d'água" & 5 > 3</b> &amp;`;
    const { id } = await measure(device, 120, { notes });
    await device.sync.fullSync();
    server.edit(server.rows[0].client_id, { heart_rate: 70 });
    await device.sync.fullSync();
    expect(await device.local.getReading(id)).toMatchObject({ notes, heart_rate: 70 });
  });

  test('resposta perdida: o reenvio não duplica', async () => {
    const device = openDevice();
    await measure(device, 120);
    server.after = ({ method }) => { if (method === 'POST') { server.after = null; throw new TypeError('Network request failed'); } };
    expect((await device.sync.fullSync()).status).toBe('offline');
    expect(server.rows).toHaveLength(1);
    expect(await device.local.getPendingCount()).toBe(1);
    expect((await device.sync.fullSync()).status).toBe('ok');
    expect(server.rows).toHaveLength(1);
    expect(await values(device)).toEqual([120]);
  });
});

describe('edições concorrentes', () => {
  async function shared() {
    const device = openDevice();
    const reading = await measure(device, 120, { notes: 'original' });
    await device.sync.fullSync();
    return { device, id: reading.id, clientId: reading.client_id };
  }

  test('conflito junta campo a campo: o que mudou aqui vence, o resto vem do servidor', async () => {
    const { device, id, clientId } = await shared();
    await device.local.saveReading({ id, systolic: 125, diastolic: 80 });
    server.edit(clientId, { notes: 'do outro celular', systolic: 140 });
    await device.sync.fullSync();
    for (const row of [server.find(clientId), await device.local.getReading(id)]) {
      expect(row).toMatchObject({ systolic: 125, notes: 'do outro celular' });
    }
    expect(await device.local.getPendingCount()).toBe(0);
  });

  test('conflito descoberto só no envio também é mesclado e reenviado', async () => {
    const { device, id, clientId } = await shared();
    await device.local.saveReading({ id, systolic: 125, diastolic: 80 });
    server.before = ({ method }) => {
      if (method !== 'POST') return;
      server.before = null;
      server.edit(clientId, { heart_rate: 66 });
    };
    expect((await device.sync.fullSync()).status).toBe('ok');
    expect(server.find(clientId)).toMatchObject({ systolic: 125, heart_rate: 66 });
    expect(await device.local.getReading(id)).toMatchObject({ systolic: 125, heart_rate: 66 });
  });

  test('o merge nunca cria uma sistólica menor que a diastólica', async () => {
    const { device, id, clientId } = await shared();
    await device.local.saveReading({ id, systolic: 95, diastolic: 80 });
    server.edit(clientId, { systolic: 150, diastolic: 100 });
    await device.sync.fullSync();
    expect(server.find(clientId)).toMatchObject({ systolic: 95, diastolic: 80 });
  });

  test('tombstone apaga a linha sem edição e perde para a edição pendente', async () => {
    const { device, id, clientId } = await shared();
    const other = await measure(device, 133);
    await device.sync.fullSync();
    server.remove(other.client_id);
    server.remove(clientId);
    await device.local.saveReading({ id, systolic: 126, diastolic: 80 });
    await device.sync.fullSync();
    expect(await values(device)).toEqual([126]);
    expect(server.find(clientId)).toMatchObject({ systolic: 126, deleted_at: null });
    expect(server.requests.filter(item => item.method === 'POST').at(-1).body.changes[0]).toMatchObject({ restore: true });
  });

  test('edição durante o envio continua pendente e sobe na mesma chamada', async () => {
    const { device, id, clientId } = await shared();
    await device.local.saveReading({ id, systolic: 125, diastolic: 80 });
    server.after = async ({ method }) => {
      if (method !== 'POST') return;
      server.after = null;
      await device.local.saveReading({ id, systolic: 131, diastolic: 80 });
    };
    await device.sync.fullSync();
    expect(server.find(clientId).systolic).toBe(131);
    expect(await device.local.getReading(id)).toMatchObject({ systolic: 131, synced_at: expect.any(String) });
  });

  test('exclusão durante o envio não ressuscita', async () => {
    const { device, id, clientId } = await shared();
    await device.local.saveReading({ id, systolic: 125, diastolic: 80 });
    server.after = async ({ method }) => {
      if (method !== 'POST') return;
      server.after = null;
      await device.local.deleteReading(id);
    };
    await device.sync.fullSync();
    expect(await values(device)).toEqual([]);
    expect(device.rows()).toEqual([]);
    expect(server.find(clientId).deleted_at).not.toBeNull();
  });

  test('medição salva durante um sync sobe sem novo gatilho', async () => {
    const device = openDevice();
    server.before = async ({ path }) => {
      if (!path.startsWith('/api/medications')) return;
      server.before = null;
      await measure(device, 144);
    };
    await device.sync.fullSync();
    expect(server.live().map(row => row.systolic)).toEqual([144]);
  });

  test('exclusão offline sobrevive ao pull e vence uma edição remota', async () => {
    const { device, id, clientId } = await shared();
    await device.local.deleteReading(id);
    server.edit(clientId, { systolic: 150 });
    await device.sync.fullSync();
    expect(await values(device)).toEqual([]);
    expect(server.find(clientId).deleted_at).not.toBeNull();
  });
});

describe('servidor trocado, recriado ou restaurado', () => {
  test('trocar de servidor não sobrescreve medições de mesmo ID numérico e reenvia tudo', async () => {
    const device = openDevice();
    await measure(device, 111);
    await measure(device, 112);
    await device.sync.fullSync();
    const other = new FakeServer();
    other.insert({ systolic: 190, diastolic: 100 });
    other.insert({ systolic: 191, diastolic: 100 });
    serve({ [A]: server, [B]: other });
    await device.server.setServerUrl(B);
    await device.sync.fullSync();
    expect(await values(device)).toEqual([111, 112, 190, 191]);
    expect(other.live()).toHaveLength(4);
    expect(server.live()).toHaveLength(2);
  });

  test('exclusão pendente não é enviada a um banco diferente', async () => {
    const device = openDevice();
    const { id, client_id: clientId } = await measure(device, 111);
    await device.sync.fullSync();
    await device.local.deleteReading(id);
    const other = new FakeServer();
    other.insert({ systolic: 111, diastolic: 80 }, { client_id: clientId });
    serve({ [A]: other });
    await device.sync.fullSync();
    expect(other.find(clientId).deleted_at).toBeNull();
    expect(other.requests.flatMap(item => item.body?.changes ?? []).filter(change => change.op === 'delete')).toEqual([]);
  });

  test('banco trocado entre o pull e o push (409) religa tudo na mesma chamada', async () => {
    const device = openDevice();
    await measure(device, 111);
    await device.sync.fullSync();
    await measure(device, 112);
    const other = new FakeServer();
    server.before = ({ method }) => {
      if (method !== 'POST') return;
      server.before = null;
      server.restore({ rows: [], revision: 0, nextId: 1, databaseId: other.databaseId });
    };
    expect((await device.sync.fullSync()).status).toBe('ok');
    expect(server.live().map(row => row.systolic).sort()).toEqual([111, 112]);
    expect(await device.local.getPendingCount()).toBe(0);
  });

  test('servidor restaurado de backup recebe de volta o que perdeu, sem reverter edições', async () => {
    const device = openDevice();
    const first = await measure(device, 111);
    await device.sync.fullSync();
    const backup = server.snapshot();
    await new Promise(resolve => setTimeout(resolve, 5));
    await device.local.saveReading({ id: first.id, systolic: 119, diastolic: 80 });
    await measure(device, 122);
    await device.sync.fullSync();
    server.restore(backup);
    await device.sync.fullSync();
    expect(await values(device)).toEqual([119, 122]);
    expect(server.live().map(row => row.systolic).sort()).toEqual([119, 122]);
  });
});

describe('primeiro sync depois de atualizar o app', () => {
  const at = '2025-03-01T10:00:00.000Z';

  test('adota por server_id + hora, sem duplicar, e fica com o client_id do servidor', async () => {
    const remote = server.insert({ systolic: 120, diastolic: 80, created_at: at });
    const device = openDevice(legacyDatabase([{ server_id: remote.id, systolic: 120, created_at: '2025-03-01 10:00:00', synced_at: at }]));
    await device.sync.fullSync();
    expect(device.rows()).toEqual([expect.objectContaining({ id: 1, client_id: remote.client_id, server_id: remote.id, base_revision: remote.revision })]);
    expect(server.rows).toHaveLength(1);
    expect(server.count('POST')).toBe(0);
  });

  test('mesmo server_id com outra hora é outra medição: as duas ficam', async () => {
    server.insert({ systolic: 180, diastolic: 100, created_at: '2025-04-01T10:00:00Z' });
    const device = openDevice(legacyDatabase([{ server_id: 1, systolic: 120, created_at: at, synced_at: at }]));
    await device.sync.fullSync();
    expect(await values(device)).toEqual([120, 180]);
    expect(server.live().map(row => row.systolic).sort()).toEqual([120, 180]);
  });

  test('edição e exclusão feitas antes de atualizar chegam à linha certa', async () => {
    const edited = server.insert({ systolic: 120, diastolic: 80, created_at: at });
    const removed = server.insert({ systolic: 140, diastolic: 90, created_at: at });
    const device = openDevice(legacyDatabase([
      { server_id: edited.id, systolic: 127, created_at: at },
      { server_id: removed.id, systolic: 140, created_at: at, client_id: 'antigo', deleted_at: at },
    ]));
    await device.sync.fullSync();
    expect(server.rows).toHaveLength(2);
    expect(server.find(edited.client_id)).toMatchObject({ systolic: 127, deleted_at: null });
    expect(server.find(removed.client_id).deleted_at).not.toBeNull();
    expect(await values(device)).toEqual([127]);
  });

  test('queda no meio da primeira baixa continua de onde parou, sem duplicar', async () => {
    const legacy = [];
    for (let i = 0; i < 700; i++) {
      const created = new Date(Date.parse(at) + i * 60_000).toISOString();
      const row = server.insert({ systolic: 120, diastolic: 80, created_at: created });
      legacy.push({ server_id: row.id, systolic: 120, created_at: created, synced_at: created });
    }
    legacy.push({ systolic: 135, created_at: at });
    const database = legacyDatabase(legacy);
    let device = openDevice(database);
    server.before = ({ path }) => { if (path.includes('after=500')) throw new TypeError('Network request failed'); };
    expect((await device.sync.fullSync()).status).toBe('offline');
    expect(server.count('POST')).toBe(0);
    server.before = null;
    device = openDevice(database);
    await device.sync.fullSync();
    expect(await device.local.getAllReadings()).toHaveLength(701);
    expect(server.rows).toHaveLength(701);
  });

  test('servidor antigo, sem /api/sync: avisa e não mexe em nada', async () => {
    server.hasSync = false;
    const device = openDevice(legacyDatabase([{ server_id: 1, systolic: 120, created_at: at, synced_at: at }]));
    await device.local.getAllReadings();
    const before = device.rows();
    expect(await device.sync.fullSync()).toMatchObject({ status: 'error', message: expect.stringContaining('precisa ser atualizado') });
    expect(device.rows()).toEqual(before);
  });
});

describe('falhas', () => {
  test('erro no meio de uma página desfaz a página e o cursor', async () => {
    for (let i = 0; i < 3; i++) server.insert({ systolic: 120 + i, diastolic: 80 });
    const device = openDevice();
    await device.local.getAllReadings();
    const run = device.adapter.runAsync;
    device.adapter.runAsync = async (sql, params) => {
      if (params?.[0] === 'cursor') throw new Error('disk full');
      return run(sql, params);
    };
    expect((await device.sync.fullSync()).status).toBe('error');
    expect(await values(device)).toEqual([]);
    device.adapter.runAsync = run;
    await device.sync.fullSync();
    expect(await values(device)).toEqual([120, 121, 122]);
  });

  test('sem rede, token recusado e resposta que não é do servidor', async () => {
    const device = openDevice();
    await measure(device, 120);
    server.before = () => ({ status: 200, body: '<html>Entre no Wi-Fi</html>' });
    expect((await device.sync.fullSync()).status).toBe('error');
    server.before = null;
    server.token = 'segredo';
    expect((await device.sync.fullSync()).status).toBe('unauthorized');
    await device.server.setServerToken(' segredo ');
    expect((await device.sync.fullSync()).status).toBe('ok');
    serve({});
    expect((await device.sync.fullSync()).status).toBe('offline');
    expect(await values(device)).toEqual([120]);
  });

  test('dado malformado do servidor não altera nada', async () => {
    const device = openDevice();
    server.insert({ systolic: 120, diastolic: 80 }, { client_id: null });
    expect((await device.sync.fullSync()).status).toBe('error');
    expect(await values(device)).toEqual([]);
  });

  test('respeita o Retry-After sem insistir', async () => {
    const device = openDevice();
    server.before = () => ({ status: 429, body: {}, headers: { 'Retry-After': '60' } });
    expect(await device.sync.fullSync()).toMatchObject({ status: 'error', retryAfterMs: 60_000 });
    server.before = null;
    expect((await device.sync.fullSync()).retryAfterMs).toBeGreaterThan(50_000);
    expect(server.requests).toHaveLength(1);
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
    expect((await device.sync.fullSync()).status).toBe('ok');
    now.mockRestore();
  });

  test('servidor que não responde é abortado', async () => {
    const device = openDevice();
    const realSetTimeout = global.setTimeout;
    global.setTimeout = (callback, delay) => realSetTimeout(callback, delay === 15_000 ? 5 : delay);
    global.fetch = (_, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Aborted')));
    });
    try {
      expect((await device.sync.fullSync()).status).toBe('offline');
    } finally {
      global.setTimeout = realSetTimeout;
    }
  });

  test('trocar o endereço durante um sync sem resposta já tenta o novo', async () => {
    const device = openDevice();
    await measure(device, 120);
    const other = new FakeServer();
    serve({ [A]: server, [B]: other });
    server.before = async () => { await device.server.setServerUrl(B); throw new TypeError('Network request failed'); };
    expect((await device.sync.fullSync()).status).toBe('ok');
    expect(other.live()).toHaveLength(1);
  });

  test('chamadas simultâneas não rodam em paralelo', async () => {
    const device = openDevice();
    let active = 0;
    let peak = 0;
    server.before = async () => { peak = Math.max(peak, ++active); await new Promise(resolve => setImmediate(resolve)); active--; };
    await Promise.all([device.sync.fullSync(), device.sync.fullSync(), device.sync.fullSync()]);
    expect(peak).toBe(1);
    expect(server.count('GET')).toBe(1);
  });
});

test('remédios: envia o que foi criado offline e uma falha não estraga o sync', async () => {
  const device = openDevice();
  await device.local.addMedicationName('Captopril');
  server.before = ({ path }) => (path.startsWith('/api/medications') ? { status: 500, body: {} } : null);
  expect((await device.sync.fullSync()).status).toBe('ok');
  server.before = null;
  server.medications.push('Valsartana');
  await device.sync.fullSync();
  expect(server.medications).toContain('Captopril');
  expect(await device.local.getMedicationNames()).toEqual(expect.arrayContaining(['Captopril', 'Valsartana']));
  expect(await device.local.getPendingMedications()).toEqual([]);
});

test('dois aparelhos com edições, exclusões e falhas aleatórias terminam iguais e sem perder medição', async () => {
  let seed = 7;
  const random = max => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % max; };
  const devices = [openDevice(), openDevice()];
  let created = 0;
  let removed = 0;
  for (let step = 0; step < 150; step++) {
    const device = devices[random(2)];
    const readings = await device.local.getAllReadings();
    const reading = readings[random(readings.length || 1)];
    const action = random(6);
    if (action <= 1 || !reading) { await measure(device, 100 + random(100), { diastolic: 60 }); created++; }
    else if (action <= 3) await device.local.saveReading({ id: reading.id, systolic: 100 + random(100), diastolic: reading.diastolic, notes: `n${step}` });
    else if (action === 4 && random(3) === 0) { await device.local.deleteReading(reading.id); removed++; }
    else {
      server.after = random(3) === 0 ? () => { server.after = null; throw new TypeError('Network request failed'); } : null;
      await device.sync.fullSync();
    }
  }
  server.after = null;
  for (let i = 0; i < 2; i++) for (const device of devices) expect((await device.sync.fullSync()).status).toBe('ok');
  const view = async device => (await device.local.getAllReadings())
    .map(({ client_id, systolic, diastolic, notes }) => ({ client_id, systolic, diastolic, notes }))
    .sort((a, b) => a.client_id.localeCompare(b.client_id));
  const first = await view(devices[0]);
  expect(await view(devices[1])).toEqual(first);
  expect(first).toHaveLength(server.live().length);
  // Sem duplicatas; o que foi criado e excluído antes de subir nunca chega ao servidor.
  expect(server.rows.length).toBeLessThanOrEqual(created);
  expect(first.length).toBeGreaterThanOrEqual(created - removed);
});

test('10 mil leituras: baixa inicial e sync seguinte em tempo aceitável', async () => {
  for (let i = 0; i < 10_000; i++) {
    server.insert({ systolic: 120, diastolic: 80, created_at: new Date(1.7e12 + i * 3.6e6).toISOString() });
  }
  const device = openDevice();
  let start = performance.now();
  expect((await device.sync.fullSync()).status).toBe('ok');
  const first = performance.now() - start;
  expect(await device.local.getAllReadings()).toHaveLength(10_000);
  server.requests = [];
  start = performance.now();
  await measure(device, 130);
  await device.sync.fullSync();
  const second = performance.now() - start;
  console.log(`10 mil leituras: primeiro sync ${first.toFixed(0)} ms, seguinte ${second.toFixed(0)} ms`);
  expect(server.count('GET') + server.count('POST')).toBe(3);
  expect(first).toBeLessThan(10_000);
  expect(second).toBeLessThan(500);
});
