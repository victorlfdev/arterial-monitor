const request = require('supertest');
const fs = require('fs');
const path = require('path');
const { loadApp, cleanup, tempDir, upsert } = require('../test/helpers');

afterEach(cleanup);

const silenceErrors = () => jest.spyOn(console, 'error').mockImplementation(() => {});

describe('health', () => {
  test('returns the database id and a correlation ID', async () => {
    const { app } = loadApp();
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', timestamp: expect.any(String), database_id: expect.stringMatching(/^[a-f\d-]{36}$/) });
    expect(response.headers['x-request-id']).toMatch(/^[a-f\d-]{36}$/);
    expect((await request(app).get('/api/sync')).body.database_id).toBe(response.body.database_id);
  });

  test('is 503 when the database cannot be opened, and recovers', async () => {
    const log = silenceErrors();
    const { app, dataDir } = loadApp();
    fs.writeFileSync(path.join(dataDir, 'readings.db'), 'isto não é um banco SQLite'.repeat(100));
    expect((await request(app).get('/health')).status).toBe(503);
    expect((await request(app).get('/api/readings')).status).toBe(500);
    fs.rmSync(path.join(dataDir, 'readings.db'));
    expect((await request(app).get('/health')).status).toBe(200);
    log.mockRestore();
  });

  test('is 503 when an open connection stops working', async () => {
    const log = silenceErrors();
    const { app, database } = loadApp();
    const db = await database.getDb();
    await new Promise(resolve => db.close(resolve));
    expect((await request(app).get('/health')).status).toBe(503);
    log.mockRestore();
  });
});

describe('token', () => {
  test('protects everything under /api but not /health', async () => {
    const { app } = loadApp({ API_TOKEN: ' segredo ' });
    for (const call of [request(app).get('/api/readings'), request(app).post('/api/sync').send({ changes: [upsert()] }),
      request(app).get('/api/medications').set('Authorization', 'Bearer errado'), request(app).get('/api/nada')]) {
      const res = await call;
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('unauthorized');
    }
    expect((await request(app).get('/health')).status).toBe(200);
    expect((await request(app).get('/api/readings').set('Authorization', 'Bearer segredo')).status).toBe(200);
  });
});

test('the public root reveals neither version nor routes', async () => {
  const { app } = loadApp();
  expect((await request(app).get('/')).body).toEqual({ name: 'BP API' });
  expect((await request(app).get('/docs')).status).toBe(404);
});

describe('rate limit', () => {
  test('answers 429 with Retry-After, CORS headers and exempts /health', async () => {
    const { app } = loadApp({ RATE_LIMIT_MAX_REQUESTS: '2', CORS_ORIGINS: 'http://casa.local' });
    for (let i = 0; i < 5; i++) expect((await request(app).get('/health')).status).toBe(200);
    await request(app).get('/api/medications');
    await request(app).get('/api/medications');
    const res = await request(app).get('/api/medications').set('Origin', 'http://casa.local');
    expect(res.status).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(res.headers['access-control-allow-origin']).toBe('http://casa.local');
    expect((await request(app).get('/health')).status).toBe(200);
  });

  test('uses the forwarded address only when TRUST_PROXY is set', async () => {
    const third = async env => {
      const { app } = loadApp({ RATE_LIMIT_MAX_REQUESTS: '1', ...env });
      await request(app).get('/').set('X-Forwarded-For', '10.0.0.1');
      return (await request(app).get('/').set('X-Forwarded-For', '10.0.0.2')).status;
    };
    expect(await third({})).toBe(429);
    expect(await third({ TRUST_PROXY: 'true' })).toBe(200);
  });
});

test('CORS allows no origin by default and only the listed ones', async () => {
  const origin = 'http://localhost:8081';
  const closed = await request(loadApp().app).get('/').set('Origin', origin);
  expect(closed.headers['access-control-allow-origin']).toBeUndefined();
  const { app } = loadApp({ CORS_ORIGINS: `http://outro, ${origin}`, API_TOKEN: 'x' });
  const preflight = await request(app).options('/api/sync').set('Origin', origin)
    .set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', 'authorization,content-type');
  expect(preflight.status).toBe(204);
  expect(preflight.headers['access-control-allow-origin']).toBe(origin);
  const other = await request(app).get('/').set('Origin', 'http://malicioso');
  expect(other.headers['access-control-allow-origin']).toBeUndefined();
});

test('the access log has neither query string nor full IP', async () => {
  const { app } = loadApp();
  const write = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  await request(app).get('/api/readings?medication_name=Losartana');
  const lines = write.mock.calls.map(([text]) => String(text)).join('');
  write.mockRestore();
  expect(lines).toContain('GET /api/readings 200');
  expect(lines).not.toContain('Losartana');
  expect(lines).not.toContain('127.0.0.1');
  const { maskIp } = require('./middleware/request-log');
  expect(['::ffff:192.168.0.15', '10.1.2.3', 'fd7a:115c:a1e0::1', undefined].map(maskIp))
    .toEqual(['192.168.0.x', '10.1.2.x', 'fd7a:115c::x', '-']);
});

test('client errors keep their status', async () => {
  const { app } = loadApp();
  const invalid = await request(app).post('/api/readings').set('Content-Type', 'application/json').send('{invalid');
  expect(invalid.status).toBe(400);
  const large = await request(app).post('/api/readings').send({ notes: 'a'.repeat(1100000) });
  expect(large.status).toBe(413);
  const huge = await request(app).post('/api/sync').send({ changes: ['a'.repeat(5300000)] });
  expect(huge.status).toBe(413);
  for (const url of ['/api/readings/%E0%A4%A', '/%']) expect((await request(app).get(url)).status).toBe(400);
  expect((await request(app).get('/api/nada')).status).toBe(404);
  for (const res of [invalid, large, huge]) expect(res.body).toEqual({ success: false, error: expect.any(String) });
});

const itAsUser = process.getuid?.() === 0 ? test.skip : test;
itAsUser('explains how to fix a data folder without write permission', async () => {
  const dataDir = tempDir();
  fs.chmodSync(dataDir, 0o555);
  try {
    await expect(loadApp({ DATA_DIR: dataDir }).database.getDb()).rejects.toThrow(/sudo chown -R 1000:1000 \.\/data/);
  } finally {
    fs.chmodSync(dataDir, 0o755);
  }
});
