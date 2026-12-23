const request = require('supertest');
const { loadApp, cleanup, upsert } = require('../../test/helpers');

let app;
let database;
beforeEach(() => { ({ app, database } = loadApp()); });
afterEach(cleanup);

const push = (changes, database_id = null) => request(app).post('/api/sync').send({ database_id, changes });
const pull = async query => (await request(app).get('/api/sync').query(query)).body;
const pushOne = async change => (await push([change])).body.results[0];

test('creates, edits and returns full rows in the order sent', async () => {
  const a = upsert({ notes: 'Tom & Jerry <3', medication_used: null, arm: 'left', created_at: '2025-01-01T10:00:00Z' });
  const b = upsert({ systolic: 150, diastolic: 95, medication_used: 0 });
  const res = await push([a, b]);
  expect(res.status).toBe(200);
  expect(res.body.results.map(r => [r.client_id, r.status])).toEqual([[a.client_id, 'ok'], [b.client_id, 'ok']]);
  expect(res.body.results[0].reading).toEqual({
    id: 1, client_id: a.client_id, systolic: 120, diastolic: 80, heart_rate: null, medication_used: null, medication_name: null,
    symptoms: null, notes: 'Tom & Jerry <3', arm: 'left', created_at: '2025-01-01T10:00:00.000Z',
    updated_at: expect.any(String), deleted_at: null, revision: 1,
  });
  const edited = await pushOne({ ...a, base_revision: 1, reading: { ...a.reading, systolic: 131 } });
  expect(edited).toMatchObject({ status: 'ok', reading: { id: 1, systolic: 131, revision: 3 } });
});

test('an identical resend is ok and writes nothing, even with an old base', async () => {
  const change = upsert({ created_at: '2025-01-01T10:00:00Z', symptoms: '' });
  const first = await pushOne(change);
  const again = await pushOne(change);
  expect(again).toEqual(first);
  expect((await pull()).latest_revision).toBe(1);
});

test('reports a conflict with the server row and writes nothing', async () => {
  const change = upsert();
  const { reading } = await pushOne(change);
  await request(app).put(`/api/readings/${reading.id}`).send({ systolic: 140 });
  for (const base_revision of [reading.revision, null, 99]) {
    const result = await pushOne({ ...change, base_revision, reading: { systolic: 125, diastolic: 80 } });
    expect(result).toMatchObject({ status: 'conflict', reading: { systolic: 140, revision: 2 } });
  }
  expect((await pull()).latest_revision).toBe(2);
});

test('deletes with an old base, keeps the content and restores only on request', async () => {
  const change = upsert({ notes: 'importante' });
  await pushOne(change);
  await pushOne({ ...change, base_revision: 1, reading: { notes: 'mais nova' } });
  const removal = { op: 'delete', client_id: change.client_id, base_revision: 1 };
  const removed = await pushOne(removal);
  expect(removed).toMatchObject({ status: 'ok', reading: { deleted_at: expect.any(String), notes: 'mais nova', revision: 3 } });
  expect(await pushOne(removal)).toEqual(removed);
  expect(await pushOne({ ...removal, client_id: 'nunca-existiu' })).toEqual({ client_id: 'nunca-existiu', status: 'ok' });

  expect(await pushOne(change)).toMatchObject({ status: 'deleted', reading: { deleted_at: expect.any(String), revision: 3 } });
  const restore = { ...change, restore: true, reading: { ...change.reading, systolic: 133 } };
  const restored = await pushOne(restore);
  expect(restored).toMatchObject({ status: 'ok', reading: { id: 1, deleted_at: null, systolic: 133, notes: 'importante', revision: 4 } });
  expect(await pushOne(restore)).toEqual(restored);
  expect((await request(app).get('/api/readings')).body.count).toBe(1);
});

test('an invalid item does not affect the others', async () => {
  const good = [upsert(), upsert()];
  const bad = [
    upsert({ systolic: 70 }), upsert({ notes: 'a'.repeat(2001) }), upsert({ arm: 'x' }), upsert({ created_at: '2999-01-01' }),
    upsert({}, { op: 'outra' }), upsert({}, { base_revision: 'x' }), upsert({}, { client_id: '' }), { op: 'upsert', client_id: 'sem-leitura' }, null,
  ];
  const { results } = (await push([good[0], ...bad, good[1]])).body;
  expect(results.map(r => r.status)).toEqual(['ok', ...bad.map(() => 'invalid'), 'ok']);
  for (const result of results.slice(1, -1)) expect(result.error).toEqual(expect.any(String));
  expect((await pull()).data).toHaveLength(2);
});

test('refuses everything when database_id does not match', async () => {
  const { database_id } = await pull();
  const refused = await push([upsert()], 'outro-banco');
  expect(refused.status).toBe(409);
  expect(refused.body).toMatchObject({ success: false, code: 'database_changed', database_id });
  expect((await pull()).data).toEqual([]);
  expect((await push([upsert()], database_id)).status).toBe(200);
});

test('pages by revision including deleted readings', async () => {
  await push([upsert(), upsert(), upsert()]);
  await request(app).delete('/api/readings/1');
  const first = await pull({ after: 0, limit: 2 });
  expect(first).toMatchObject({ success: true, latest_revision: 4, next: 3, has_more: true });
  expect(first.data.map(r => r.revision)).toEqual([2, 3]);
  const second = await pull({ after: first.next, limit: 2 });
  expect(second).toMatchObject({ next: 4, has_more: false, data: [{ id: 1, deleted_at: expect.any(String) }] });
  expect(await pull({ after: 4 })).toMatchObject({ data: [], next: 4, has_more: false });
});

test('rejects malformed requests', async () => {
  for (const query of ['after=x', 'after=-1', 'after=1.5', 'limit=abc', 'after=1&after=2']) {
    expect((await request(app).get(`/api/sync?${query}`)).status).toBe(400);
  }
  for (const body of [{}, { changes: {} }, { changes: Array(101).fill(upsert()) }, { database_id: 1, changes: [] }, []]) {
    expect((await request(app).post('/api/sync').send(body)).status).toBe(400);
  }
});

test('accepts a full batch with texts at the limit', async () => {
  const text = 'ã'.repeat(2000);
  const res = await push(Array.from({ length: 100 }, () => upsert({ notes: text, symptoms: text, medication_name: text })));
  expect(res.status).toBe(200);
  expect(res.body.results.every(r => r.status === 'ok')).toBe(true);
});

test('simultaneous syncs and legacy writes get unique, gapless revisions', async () => {
  const shared = upsert({ systolic: 111 });
  const responses = await Promise.all(Array.from({ length: 12 }, (_, i) => [
    push([upsert(), upsert(), shared]),
    request(app).post('/api/readings').send({ systolic: 130 + i, diastolic: 80 }),
  ]).flat());
  expect(responses.every(res => res.status < 300)).toBe(true);
  const { data, latest_revision } = await pull();
  expect(data).toHaveLength(12 * 3 + 1);
  expect(data.map(r => r.revision)).toEqual(data.map((_, i) => i + 1));
  expect(latest_revision).toBe(data.length);
});

test('only one of two simultaneous edits from the same base wins', async () => {
  const change = upsert();
  await push([change]);
  const edits = [131, 132].map(systolic => pushOne({ ...change, base_revision: 1, reading: { systolic, diastolic: 80 } }));
  expect((await Promise.all(edits)).map(r => r.status).sort()).toEqual(['conflict', 'ok']);
});

test('a batch that fails midway is undone without taking other requests with it', async () => {
  await database.writeDb(db => new Promise((resolve, reject) => db.exec(
    "CREATE TRIGGER falha BEFORE INSERT ON readings WHEN NEW.systolic = 499 BEGIN SELECT RAISE(ABORT, 'falha simulada'); END",
    error => (error ? reject(error) : resolve()))));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const failing = push([...Array.from({ length: 30 }, () => upsert({ systolic: 111 })), upsert({ systolic: 499 })]);
  const legacy = Array.from({ length: 10 }, () => request(app).post('/api/readings').send({ systolic: 122, diastolic: 80 }));
  const [failed, ...saved] = await Promise.all([failing, ...legacy]);
  log.mockRestore();
  expect(failed.status).toBe(500);
  expect(JSON.stringify(failed.body)).not.toContain('falha simulada');
  expect(saved.every(res => res.status === 201)).toBe(true);
  const { data, latest_revision } = await pull();
  expect(data.map(r => r.systolic)).toEqual(Array(10).fill(122));
  expect(latest_revision).toBe(10);
});
