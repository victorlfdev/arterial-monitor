const { randomUUID } = require('node:crypto');
const { loadApp, signIn, cleanup, upsert } = require('../../test/helpers');

let api;
let db;
beforeEach(async () => { ({ api, db } = await signIn(loadApp())); });
afterEach(cleanup);

const put = (kind, key, data) => ({ op: 'upsert', kind, key, data });
const remove = (kind, key) => ({ op: 'delete', kind, key });
const reminder = (data, key = randomUUID()) => put('reminder', key, { name: 'Losartana', hour: 8, minute: 0, enabled: true, ...data });
const plan = (data, key = randomUUID()) => put('plan', key,
  { dose: null, weekdays: 127, since: null, ends_on: null, alarm: true, stock: null, stock_at: null, units: 1, ...data });
const about = data => put('about', 'about', { birth_date: null, purpose: null, pregnant: null, ...data });
const cycle = (data, key = randomUUID()) => put('cycle', key, { every_days: 2, start: '2026-01-02', ...data });
const asNeeded = (data, key = randomUUID()) => put('as_needed', key, { name: 'Dipirona', dose: null, min_hours: null, ...data });
const intake = (data, key = randomUUID()) => put('intake', key,
  { medication_key: randomUUID(), name: 'Dipirona', dose: null, taken_at: '2026-01-02T10:00:00.000Z', ...data });
const push = (changes, database_id = null) => api.post('/api/items').send({ database_id, changes });
const pushOne = async change => (await push([change])).body.results[0];
const pull = async query => (await api.get('/api/items').query(query)).body;
const pushReadings = async changes => (await api.post('/api/sync').send({ changes })).body.results;
const pullReadings = async query => (await api.get('/api/sync').query(query)).body;

test('saves every kind and returns the items in the order sent', async () => {
  const id = randomUUID();
  const changes = [
    put('profile', 'profile', { name: 'Ana <3 & "Zé"' }),
    reminder({ name: '💊 Ômega', hour: 23, minute: 59, enabled: false }, id),
    put('dose', `${id}|2026-02-28`, { name: 'Ômega', taken_at: '2026-03-01T01:30:00.123Z' }),
    put('week', randomUUID(), { started_on: '2026-02-01', ended_on: null }),
    put('week', randomUUID(), { started_on: '2026-02-01', ended_on: '2026-02-06' }),
    put('pause', '2024-02-29', {}),
    about({ birth_date: '1960-02-29', purpose: 'medication', pregnant: false }),
    plan({ dose: '50 mg', weekdays: 62, since: '2026-02-01', ends_on: '2026-03-01', alarm: false, stock: 30, stock_at: '2026-02-01T10:00:00.000Z', units: 2 }, id),
    put('skip', `${id}|2026-02-27`, { name: 'Ômega', reason: 'Acabou "tudo"', skipped_at: '2026-02-27T10:00:00.000Z' }),
    put('sex', 'sex', { sex: 'undisclosed' }),
    cycle({ every_days: 3, start: '2026-02-28' }, id),
    asNeeded({ name: 'Dipirona "gotas"', dose: '40 gotas', min_hours: 6 }, id),
    intake({ medication_key: id, dose: '40 gotas' }),
  ];
  const res = await push(changes);
  expect(res.status).toBe(200);
  const items = changes.map(({ kind, key, data }, i) => ({ kind, key, data, deleted: false, updated_at: expect.any(String), revision: i + 1 }));
  expect(res.body).toEqual({
    success: true, database_id: expect.any(String),
    results: items.map(item => ({ kind: item.kind, key: item.key, status: 'ok', item })),
  });
  expect(await pull()).toEqual({ success: true, database_id: res.body.database_id, latest_revision: 13, data: items, next: 13, has_more: false });
});

test('the last write replaces the whole item, and an identical one writes nothing', async () => {
  const change = reminder();
  const first = await pushOne(change);
  const { name, hour, minute, enabled } = change.data;
  expect(await pushOne({ ...change, data: { enabled, minute, hour, name } })).toEqual(first);
  expect((await pull()).latest_revision).toBe(1);

  await pushOne({ ...change, data: { ...change.data, hour: 9 } });
  expect(await pushOne(change)).toMatchObject({ status: 'ok', item: { data: change.data, revision: 3 } });
  expect((await pull()).data).toHaveLength(1);

  const dose = taken_at => put('dose', `${change.key}|2026-01-02`, { name, taken_at });
  const taken = await pushOne(dose('2026-01-02T10:00:00Z'));
  expect(taken.item.data.taken_at).toBe('2026-01-02T10:00:00.000Z');
  expect(await pushOne(dose('2026-01-02T10:00:00Z'))).toEqual(taken);
});

test('plans, skipped doses, cycles and medicines taken as needed are normalized, so a resend writes nothing', async () => {
  const key = randomUUID();
  for (const [change, field] of [[plan({ stock: 0, stock_at: '2026-01-02T10:00:00Z' }, key), 'stock_at'],
    [put('skip', `${key}|2026-01-02`, { name: 'a', reason: null, skipped_at: '2026-01-02T10:00:00Z' }), 'skipped_at'],
    [intake({ taken_at: '2026-01-02T10:00:00Z' }, key), 'taken_at'], [cycle({}, key)], [asNeeded({}, key)]]) {
    const first = await pushOne(change);
    expect(first.item.data).toEqual({ ...change.data, ...(field && { [field]: '2026-01-02T10:00:00.000Z' }) });
    expect(Object.keys(first.item.data)).toEqual(Object.keys(change.data));
    expect(await pushOne(change)).toEqual(first);
  }
});

test('a deletion keeps only the mark, can be repeated and is undone by an upsert', async () => {
  const change = reminder({ name: 'Segredo' });
  await pushOne(change);
  const removal = remove('reminder', change.key);
  const removed = await pushOne(removal);
  expect(removed).toEqual({
    kind: 'reminder', key: change.key, status: 'ok',
    item: { kind: 'reminder', key: change.key, data: null, deleted: true, updated_at: expect.any(String), revision: 2 },
  });
  expect(await pushOne(removal)).toEqual(removed);
  expect((await pull()).data).toEqual([removed.item]);
  const rows = await db.read(connection => new Promise((resolve, reject) =>
    connection.all('SELECT * FROM items', (error, all) => (error ? reject(error) : resolve(all)))));
  expect(JSON.stringify(rows)).not.toContain('Segredo');

  const unknown = randomUUID();
  expect(await pushOne(remove('week', unknown))).toEqual({ kind: 'week', key: unknown, status: 'ok' });
  expect((await pull()).latest_revision).toBe(2);
  expect(await pushOne(change)).toMatchObject({ status: 'ok', item: { deleted: false, data: change.data, revision: 3 } });
});

test.each([['cycle', cycle], ['as_needed', asNeeded], ['intake', intake]])('%s: a new write replaces it, and a deletion leaves only the mark', async (kind, build) => {
  const change = build();
  await pushOne(change);
  const other = { ...change, data: { ...change.data, ...(kind === 'cycle' ? { every_days: 5 } : { name: 'Segredo' }) } };
  expect(await pushOne(other)).toMatchObject({ status: 'ok', item: { data: other.data, revision: 2 } });
  const removed = await pushOne(remove(kind, change.key));
  expect(removed.item).toEqual({ kind, key: change.key, data: null, deleted: true, updated_at: expect.any(String), revision: 3 });
  expect(await pushOne(remove(kind, change.key))).toEqual(removed);
  expect((await pull()).data).toEqual([removed.item]);
  expect(await pushOne(change)).toMatchObject({ item: { deleted: false, data: change.data, revision: 4 } });
});

test('deleting a medicine taken as needed keeps what was taken', async () => {
  const medication = asNeeded();
  const taken = intake({ medication_key: medication.key });
  await push([medication, taken, remove('as_needed', medication.key)]);
  expect((await pull()).data).toMatchObject([{ kind: 'intake', data: taken.data, deleted: false }, { kind: 'as_needed', deleted: true }]);
});

test('a pause, whose content is empty, is not taken for a deleted item', async () => {
  const pause = put('pause', '2026-01-02', {});
  await pushOne(pause);
  await pushOne(remove('pause', pause.key));
  expect(await pushOne(pause)).toMatchObject({ item: { deleted: false, data: {}, revision: 3 } });
});

test('changes to the same item in one batch are applied in order', async () => {
  const change = reminder();
  const { results } = (await push([change, remove('reminder', change.key), { ...change, data: { ...change.data, hour: 10 } }])).body;
  expect(results.map(result => result.item.revision)).toEqual([1, 2, 3]);
  expect((await pull()).data).toEqual([results[2].item]);
});

describe('validation', () => {
  const id = randomUUID();
  const dose = data => put('dose', `${id}|2026-01-02`, { name: 'Losartana', taken_at: '2026-01-02T10:00:00.000Z', ...data });
  const week = data => put('week', id, { started_on: '2026-01-02', ended_on: null, ...data });

  const skip = data => put('skip', `${id}|2026-01-02`, { name: 'Losartana', reason: null, skipped_at: '2026-01-02T10:00:00.000Z', ...data });
  const stockAt = '2026-01-02T10:00:00.000Z';

  test('accepts the limits', async () => {
    const changes = [
      about(), about({ purpose: 'pressure', pregnant: true }), about({ purpose: 'appointment' }),
      plan(), plan({ dose: 'ã'.repeat(60), weekdays: 1, stock: 0, stock_at: stockAt, units: 20 }), plan({ stock: 9999, stock_at: stockAt }),
      skip(), skip({ reason: 'ã'.repeat(200) }),
      cycle(), cycle({ every_days: 90, start: '2024-02-29' }),
      asNeeded({ name: 'a', dose: 'a', min_hours: 1 }), asNeeded({ name: 'ã'.repeat(100), dose: 'ã'.repeat(60), min_hours: 72 }),
      intake({ name: 'a', dose: 'a' }), intake({ name: 'ã'.repeat(100), dose: 'ã'.repeat(60) }),
      put('profile', 'profile', { name: '' }), put('profile', 'profile', { name: 'ã'.repeat(80) }),
      reminder({ name: 'ã'.repeat(100), hour: 0, minute: 0 }), reminder({ name: 'a', hour: 23, minute: 59 }),
    ];
    expect((await push(changes)).body.results.map(result => result.status)).toEqual(changes.map(() => 'ok'));
  });

  test.each([
    ['não é um objeto', [null, 'x', [], {}]],
    ['operação', [{ ...reminder(), op: 'outra' }, { ...reminder(), op: undefined }]],
    ['tipo', ['reading', 'constructor', '__proto__', null, 1, ['profile']].map(kind => put(kind, 'profile', { name: 'a' }))],
    ['chave de nome', [put('profile', 'outra', { name: 'a' }), put('profile', undefined, { name: 'a' })]],
    ['chave de lembrete', ['', 'x', `${id} `, `${id}\n`, id.toUpperCase(), [id], 1, null].map(key => ({ ...reminder(), key }))],
    ['chave de dose', [id, `${id}|`, `${id}|2026-02-30`, `${id}|2026-1-2`, `${id}| 2026-01-02`, `${id}|2026-01-02T10:00:00Z`, 'x|2026-01-02', `${id}|2026-01-02|`]
      .map(key => ({ ...dose(), key }))],
    ['chave de semana', [{ ...week(), key: '2026-01-02' }]],
    ['chave de pausa', ['2026-02-29', '2026-13-01', '02/01/2026', '2026-01-02 '].map(key => put('pause', key, {}))],
    ['conteúdo ausente', [undefined, null, [], 'x'].flatMap(data => [put('pause', '2026-01-02', data), put('profile', 'profile', data)])],
    ['campo desconhecido', [put('pause', '2026-01-02', { a: 1 }), reminder({ id: 1 }), reminder({ toString: 1 }), week({ notes: null })]],
    ['nome', [put('profile', 'profile', {}), put('profile', 'profile', { name: null }), put('profile', 'profile', { name: 'a'.repeat(81) }),
      ...['', '   ', 'a'.repeat(101), null, 1, undefined].flatMap(name => [reminder({ name }), dose({ name })])]],
    ['horário do lembrete', [...[-1, 24, 8.5, '8', null, undefined].map(hour => reminder({ hour })), ...[-1, 60, 0.5, '0', null].map(minute => reminder({ minute }))]],
    ['ligado', [1, 'true', null, undefined].map(enabled => reminder({ enabled }))],
    ['horário da dose', ['2026-02-30T10:00:00Z', '2026-01-02', '2026-01-02T10:00:00', '2026-01-02T10:00:00-03:00', '2026-01-02T24:00:00Z', 1, null]
      .map(taken_at => dose({ taken_at }))],
    ['datas da semana', [week({ started_on: '2026-02-30' }), week({ started_on: null }), week({ ended_on: '2026-02-30' }), week({ ended_on: '' }), week({ ended_on: undefined })]],
    ['chave de sobre você', [{ ...about(), key: 'profile' }, { ...about(), key: id }]],
    ['nascimento', ['2026-02-30', '1960-1-2', '1960-01-02T00:00:00Z', '', 1960, undefined].map(birth_date => about({ birth_date }))],
    ['motivo de uso', ['', 'outro', ['pressure'], 1, undefined].map(purpose => about({ purpose }))],
    ['gravidez', [0, 'true', undefined].map(pregnant => about({ pregnant }))],
    ['sexo', [...['', 'outro', null, undefined, true].map(sex => put('sex', 'sex', { sex })), put('sex', 'about', { sex: 'male' }), about({ sex: 'male' })]],
    ['chave de plano', [{ ...plan(), key: `${id}|2026-01-02` }, { ...plan(), key: 'plan' }]],
    ['dose do plano', ['', ' ', 'a'.repeat(61), 5, undefined].map(value => plan({ dose: value }))],
    ['dias da semana', [0, 128, -1, 1.5, '127', null, undefined].map(weekdays => plan({ weekdays }))],
    ['datas do plano', ['2026-02-30', '', undefined].flatMap(day => [plan({ since: day }), plan({ ends_on: day })])],
    ['alarme', [1, 'true', null, undefined].map(alarm => plan({ alarm }))],
    ['estoque', [...[-1, 10000, 1.5, '3', undefined].map(stock => plan({ stock, stock_at: stockAt })), plan({ stock: 3 }), plan({ stock_at: stockAt }),
      ...['2026-01-02', '2026-01-02T10:00:00-03:00', undefined].map(stock_at => plan({ stock: 3, stock_at }))]],
    ['comprimidos por dose', [0, 21, 0.5, '1', null, undefined].map(units => plan({ units }))],
    ['chave de dose pulada', [id, `${id}|2026-02-30`, `${id}|`].map(key => ({ ...skip(), key }))],
    ['dose pulada', [...['', ' ', 'a'.repeat(201), 1, undefined].map(reason => skip({ reason })), skip({ name: '' }), skip({ taken_at: stockAt }),
      ...['2026-01-02', '2026-01-02T10:00:00', null, undefined].map(skipped_at => skip({ skipped_at }))]],
    ['chave de ciclo', ['x', `${id}|2026-01-02`, id.toUpperCase(), [id], null].map(key => ({ ...cycle(), key }))],
    ['intervalo do ciclo', [0, 1, 91, -2, 2.5, '2', null, undefined].map(every_days => cycle({ every_days }))],
    ['início do ciclo', ['2026-02-30', '2026-1-2', '2026-01-02T00:00:00Z', '', 20260102, null, undefined].map(start => cycle({ start }))],
    ['chave de se necessário', ['x', `${id}|2026-01-02`, id.toUpperCase(), [id], null].flatMap(key => [{ ...asNeeded(), key }, { ...intake(), key }])],
    ['nome de se necessário', ['', '   ', 'a'.repeat(101), null, 1, undefined].flatMap(name => [asNeeded({ name }), intake({ name })])],
    ['dose de se necessário', ['', ' ', 'a'.repeat(61), 5, undefined].flatMap(value => [asNeeded({ dose: value }), intake({ dose: value })])],
    ['intervalo mínimo', [0, 73, -1, 1.5, '6', undefined].map(min_hours => asNeeded({ min_hours }))],
    ['remédio da tomada', ['', 'x', `${id} `, id.toUpperCase(), [id], 1, null, undefined].map(medication_key => intake({ medication_key }))],
    ['horário da tomada', ['2026-02-30T10:00:00Z', '2026-01-02', '2026-01-02T10:00:00', '2026-01-02T10:00:00-03:00', 1, null, undefined]
      .map(taken_at => intake({ taken_at }))],
    ['campo desconhecido nos tipos novos', [cycle({ weekdays: 127 }), asNeeded({ stock: 1 }), intake({ reason: null })]],
    ['campos novos em tipos já publicados', [reminder({ weekdays: 127 }), plan({ every_days: 2 }), dose({ reason: null }), put('profile', 'profile', { name: 'a', birth_date: null })]],
  ])('refuses what is wrong without affecting the others: %s', async (_, bad) => {
    const good = [reminder(), reminder()];
    const { results } = (await push([good[0], ...bad, good[1]])).body;
    expect(results.map(result => result.status)).toEqual(['ok', ...bad.map(() => 'invalid'), 'ok']);
    for (const result of results.slice(1, -1)) {
      expect(result).toEqual({ kind: result.kind, key: result.key, status: 'invalid', error: expect.any(String) });
    }
    expect((await pull()).data.map(item => item.key)).toEqual(good.map(change => change.key));
  });

  test('a deletion also needs a valid kind and key', async () => {
    for (const change of [remove('outro', id), remove('reminder', 'x'), remove('pause', '2026-02-30')]) {
      expect((await pushOne(change)).status).toBe('invalid');
    }
  });
});

test('refuses everything when database_id does not match', async () => {
  const { database_id } = await pull();
  expect(database_id).toBe((await pullReadings()).database_id);
  const refused = await push([reminder()], 'outro-banco');
  expect(refused.status).toBe(409);
  expect(refused.body).toEqual({ success: false, code: 'database_changed', database_id, error: expect.any(String) });
  expect(await pull()).toMatchObject({ data: [], latest_revision: 0 });
  expect((await push([reminder()], database_id)).status).toBe(200);
});

test('rejects malformed requests', async () => {
  for (const query of ['after=x', 'after=-1', 'after=1.5', 'limit=abc', 'after=1&after=2']) {
    expect((await api.get(`/api/items?${query}`)).status).toBe(400);
  }
  for (const body of [{}, { changes: {} }, { changes: Array(101).fill(reminder()) }, { database_id: 1, changes: [] }, []]) {
    expect((await api.post('/api/items').send(body)).status).toBe(400);
  }
  expect((await pull()).data).toEqual([]);
});

test('pages by revision, 500 at most, including deleted items', async () => {
  const batches = Array.from({ length: 6 }, () => Array.from({ length: 100 }, () => reminder({ name: 'ã'.repeat(100) })));
  for (const batch of batches) expect((await push(batch)).status).toBe(200);
  await pushOne(remove('reminder', batches[0][0].key));
  const first = await pull({ limit: 9999 });
  expect(first).toMatchObject({ latest_revision: 601, next: 501, has_more: true });
  expect(first.data.map(item => item.revision)).toEqual(Array.from({ length: 500 }, (_, i) => i + 2));
  const second = await pull({ after: first.next });
  expect(second).toMatchObject({ next: 601, has_more: false });
  expect(second.data).toHaveLength(100);
  expect(second.data.at(-1)).toMatchObject({ key: batches[0][0].key, deleted: true, data: null });
  expect(await pull({ after: 601 })).toMatchObject({ data: [], next: 601, has_more: false });
});

test('/api/sync keeps working for app 2.0.0 with revisions of items in between', async () => {
  const [a, b, c] = [upsert({ systolic: 121 }), upsert({ systolic: 122 }), upsert({ systolic: 123 })];
  await pushReadings([a]);
  await push([reminder(), reminder()]);
  await pushReadings([b]);
  await push([reminder()]);
  const first = await pullReadings({ after: 0, limit: 1 });
  expect(first).toMatchObject({ data: [{ client_id: a.client_id, revision: 1 }], next: 1, has_more: true });
  const second = await pullReadings({ after: first.next, limit: 1 });
  expect(second).toMatchObject({ data: [{ client_id: b.client_id, revision: 4 }], next: 4, has_more: false });
  expect(Object.keys(second).sort()).toEqual(['data', 'database_id', 'has_more', 'latest_revision', 'next', 'success']);
  expect(Object.keys(second.data[0])).not.toContain('kind');

  // O app 2.0.0 entende latest_revision menor que o cursor dele como banco restaurado.
  for (const page of [first, second, await pullReadings({ after: 4 }), await pull({ after: 5 })]) {
    expect(page.latest_revision).toBe(5);
    expect(page.latest_revision).toBeGreaterThanOrEqual(page.next);
  }

  // Uma edição com a base antiga continua valendo: itens não mudam a revisão das medições.
  const [edited] = await pushReadings([{ ...a, base_revision: 1, reading: { systolic: 131, diastolic: 80 } }]);
  expect(edited).toMatchObject({ status: 'ok', reading: { systolic: 131, revision: 6 } });
  await pushReadings([c]);
  expect((await pullReadings({ after: 4 })).data.map(row => row.revision)).toEqual([6, 7]);
  expect((await pull()).data.map(item => item.revision)).toEqual([2, 3, 5]);
});

test('simultaneous readings and items never share a revision', async () => {
  const responses = await Promise.all(Array.from({ length: 12 }, () => [
    push([reminder(), reminder()]), api.post('/api/sync').send({ changes: [upsert()] }),
  ]).flat());
  expect(responses.every(res => res.status === 200)).toBe(true);
  const revisions = [...(await pull()).data, ...(await pullReadings()).data].map(row => row.revision).sort((x, y) => x - y);
  expect(revisions).toEqual(Array.from({ length: 36 }, (_, i) => i + 1));
});

test('a batch that fails midway is undone', async () => {
  await db.write(connection => new Promise((resolve, reject) => connection.exec(
    "CREATE TRIGGER falha BEFORE INSERT ON items WHEN NEW.kind = 'pause' BEGIN SELECT RAISE(ABORT, 'falha simulada'); END",
    error => (error ? reject(error) : resolve()))));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const failed = await push([reminder(), put('pause', '2026-01-02', {})]);
  log.mockRestore();
  expect(failed.status).toBe(500);
  expect(JSON.stringify(failed.body)).not.toContain('falha simulada');
  expect(await pull()).toMatchObject({ data: [], latest_revision: 0 });
});

test('a dose taken in an app that does not know skips removes the old skip', async () => {
  const key = `${randomUUID()}|2026-01-02`;
  await pushOne(put('skip', key, { name: 'Losartana', reason: 'Esqueci', skipped_at: '2026-01-02T10:00:00.000Z' }));
  await pushOne(put('dose', key, { name: 'Losartana', taken_at: '2026-01-02T12:00:00.000Z' }));
  await pushOne(remove('dose', key));
  expect((await pull()).data.map(({ kind, deleted }) => [kind, deleted]).sort()).toEqual([['dose', true], ['skip', true]]);
});
