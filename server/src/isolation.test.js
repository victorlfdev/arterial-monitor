const { randomUUID } = require('node:crypto');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { loadApp, signIn, cleanup, upsert } = require('../test/helpers');

let context;
let ana;
let bia;
beforeEach(async () => {
  context = loadApp();
  ana = await signIn(context);
  bia = await signIn(context, 'bia@example.com');
});
afterEach(cleanup);

const systolics = async api => (await api.get('/api/readings')).body.data.map(row => row.systolic);

test('the same client_id in two accounts is two separate readings', async () => {
  const change = upsert({ systolic: 131 });
  const push = (api, extra) => api.post('/api/sync').send({ changes: [{ ...change, ...extra }] });
  await push(ana.api);
  expect((await push(bia.api, { reading: { systolic: 152, diastolic: 90 } })).body.results[0])
    .toMatchObject({ status: 'ok', reading: { id: 1, systolic: 152, revision: 1 } });
  await push(bia.api, { op: 'delete' });
  expect((await ana.api.get('/api/sync')).body).toMatchObject({ latest_revision: 1, data: [{ systolic: 131, deleted_at: null }] });
  expect((await bia.api.get('/api/sync')).body).toMatchObject({ latest_revision: 2, data: [{ systolic: 152, deleted_at: expect.any(String) }] });
});

test('each account has its own database_id, and the one of another is refused', async () => {
  const { database_id: ofAna } = (await ana.api.get('/api/sync')).body;
  const { database_id: ofBia } = (await bia.api.get('/api/sync')).body;
  expect(ofAna).not.toBe(ofBia);
  expect((await bia.api.post('/api/sync').send({ database_id: ofAna, changes: [upsert()] })).status).toBe(409);
  expect(await systolics(bia.api)).toEqual([]);
});

test('ids, lists and statistics never reach the readings of another account', async () => {
  await ana.api.post('/api/readings').send({ systolic: 130, diastolic: 80 });
  await ana.api.post('/api/readings').send({ systolic: 131, diastolic: 80 });
  await bia.api.post('/api/readings').send({ systolic: 150, diastolic: 90 });
  expect((await bia.api.get('/api/readings/1')).body.data.systolic).toBe(150);
  for (const res of [await bia.api.get('/api/readings/2'), await bia.api.put('/api/readings/2').send({ systolic: 200 }), await bia.api.delete('/api/readings/2')]) {
    expect(res.status).toBe(404);
  }
  expect((await bia.api.put('/api/readings/1').send({ systolic: 151 })).status).toBe(200);
  expect((await bia.api.get('/api/readings/stats')).body.data).toMatchObject({ count: 1, systolic: { max: 151 } });
  expect((await systolics(ana.api)).sort()).toEqual([130, 131]);
});

test('items are separate, even with the same key', async () => {
  const send = (api, op, name) => api.post('/api/items').send({ changes: [{ op, kind: 'profile', key: 'profile', data: { name } }] });
  const items = async api => (await api.get('/api/items')).body;
  await send(ana.api, 'upsert', 'Ana');
  expect(await items(bia.api)).toMatchObject({ latest_revision: 0, data: [] });
  await send(bia.api, 'upsert', 'Bia');
  await send(bia.api, 'delete');
  expect(await items(ana.api)).toMatchObject({ latest_revision: 1, data: [{ data: { name: 'Ana' } }] });
  expect(await items(bia.api)).toMatchObject({ latest_revision: 2, data: [{ deleted: true, data: null }] });

  const { database_id: ofAna } = await items(ana.api);
  const change = { op: 'upsert', kind: 'pause', key: '2026-01-02', data: {} };
  expect((await bia.api.post('/api/items').send({ database_id: ofAna, changes: [change] })).status).toBe(409);
  expect((await items(bia.api)).data).toHaveLength(1);
});

test.each([
  ['cycle', { every_days: 2, start: '2026-01-02' }],
  ['as_needed', { name: 'Só da Ana', dose: null, min_hours: 6 }],
  ['intake', { medication_key: randomUUID(), name: 'Só da Ana', dose: null, taken_at: '2026-01-02T10:00:00.000Z' }],
])('%s of one account is not seen or removed by another with the same key', async (kind, data) => {
  const key = randomUUID();
  const send = (api, change) => api.post('/api/items').send({ changes: [{ kind, key, ...change }] });
  const items = async api => (await api.get('/api/items')).body.data;
  await send(ana.api, { op: 'upsert', data });
  expect((await send(bia.api, { op: 'delete' })).body.results).toEqual([{ kind, key, status: 'ok' }]);
  expect(await items(bia.api)).toEqual([]);
  expect(await items(ana.api)).toMatchObject([{ kind, key, data, deleted: false }]);
});

test('medications are separate, even with the same name', async () => {
  const names = async api => (await api.get('/api/medications')).body.data.map(item => item.name);
  const before = await names(bia.api);
  const { id } = (await ana.api.post('/api/medications').send({ name: 'Só da Ana' })).body.data;
  expect((await bia.api.get(`/api/medications/${id}`)).status).toBe(404);
  expect((await bia.api.delete(`/api/medications/${id}`)).status).toBe(404);
  expect(await names(bia.api)).toEqual(before);
  expect((await bia.api.post('/api/medications').send({ name: 'Só da Ana' })).status).toBe(201);
});

test('the client cannot choose the account', async () => {
  await ana.api.post('/api/readings').send({ systolic: 130, diastolic: 80 });
  const { id } = ana.account;
  const res = await bia.api.get(`/api/readings?account=${id}&account_id=${id}`).set('X-Account-Id', id).set('Cookie', `account=${id}`);
  expect(res.body.data).toEqual([]);
  await bia.api.post('/api/sync').send({ account: { id }, account_id: id, changes: [upsert({ systolic: 160 })] });
  expect(await systolics(ana.api)).toEqual([130]);
});

test('two devices of the same person share the readings', async () => {
  const tablet = await signIn(context);
  expect(tablet.account.id).toBe(ana.account.id);
  await ana.api.post('/api/readings').send({ systolic: 130, diastolic: 80 });
  expect(await systolics(tablet.api)).toEqual([130]);
});

test('simultaneous first requests open one connection per account and do not mix', async () => {
  const sends = Array.from({ length: 10 }, (_, i) => [
    ana.api.post('/api/readings').send({ systolic: 130 + i, diastolic: 80 }),
    bia.api.post('/api/readings').send({ systolic: 170 + i, diastolic: 80 }),
  ]).flat();
  expect((await Promise.all(sends)).every(res => res.status === 201)).toBe(true);
  expect((await systolics(ana.api)).sort()).toEqual(Array.from({ length: 10 }, (_, i) => 130 + i));
  expect((await systolics(bia.api)).sort()).toEqual(Array.from({ length: 10 }, (_, i) => 170 + i));
  const { personDb } = context.database;
  expect(personDb(ana.account.id)).toBe(ana.db);
  const [first, second] = await Promise.all([ana.db.getDb(), ana.db.getDb()]);
  expect(first).toBe(second);
  expect(await bia.db.getDb()).not.toBe(first);
});

test('a broken database affects only its owner', async () => {
  fs.mkdirSync(path.dirname(ana.db.file), { recursive: true });
  fs.writeFileSync(ana.db.file, 'não é um banco'.repeat(100));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect((await ana.api.get('/api/readings')).status).toBe(500);
  log.mockRestore();
  expect((await bia.api.get('/api/readings')).status).toBe(200);
});

test('no route works without a session, and the path accepts only a UUID', async () => {
  const { app, dataDir, database } = context;
  for (const url of ['/api/readings', '/API/Readings/', '/api/readings/stats', '/api/medications', '/api/sync', '/api/items', '/api/account', '/api/account/sessions', '/api/family', '/api/family/x/summary', '//api/sync']) {
    expect([401, 404]).toContain((await request(app).get(url)).status);
  }
  for (const id of [undefined, null, '', '..', '../..', `${ana.account.id}/../x`, ana.account.id.toUpperCase(), [ana.account.id]]) {
    expect(() => database.personDb(id)).toThrow('inválido');
  }
  // As rotas montadas sem a sessão falham em vez de cair em um banco padrão.
  const express = require('express');
  const bare = express().use(require('./routes/readings')).use((err, req, res, next) => res.status(500).end()); // eslint-disable-line no-unused-vars
  expect((await request(bare).get('/')).status).toBe(500);
  expect(fs.existsSync(path.join(dataDir, 'readings.db'))).toBe(false);
});

test('an old readings.db in the data folder is ignored and kept', async () => {
  const file = path.join(context.dataDir, 'readings.db');
  fs.writeFileSync(file, 'antigo');
  expect(await systolics(ana.api)).toEqual([]);
  expect(fs.readFileSync(file, 'utf8')).toBe('antigo');
});
