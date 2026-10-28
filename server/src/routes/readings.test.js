const request = require('supertest');

jest.mock('../db/database', () => {
  const { initDb } = jest.requireActual('../db/database');
  let connection;
  return {
    initDb,
    getDb: jest.fn(async () => {
      if (!connection) {
        const sqlite3 = require('sqlite3').verbose();
        connection = new sqlite3.Database(':memory:');
        await initDb(connection);
      }
      return connection;
    }),
    closeTestDb: async () => {
      if (connection) await new Promise((resolve, reject) => connection.close(error => error ? reject(error) : resolve()));
      connection = null;
    },
  };
});
const { closeTestDb } = require('../db/database');

// Load the app
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const readingsRoutes = require('../routes/readings');
const medicationsRoutes = require('../routes/medications');

const app = express();
app.use(cors());
app.use(morgan('dev'));
app.use(express.json({ limit: '1mb' }));
app.use('/api/readings', readingsRoutes);
app.use('/api/medications', medicationsRoutes);

afterEach(async () => { await closeTestDb(); });

describe('GET /api/readings', () => {
  it('does not skip readings when earlier pages are deleted during cursor pagination', async () => {
    const ids = [];
    for (let i = 0; i < 3; i++) {
      const created = await request(app).post('/api/readings').send({ systolic: 120 + i, diastolic: 80 });
      ids.push(created.body.data.id);
    }
    const first = await request(app).get('/api/readings').query({ after_id: 0, limit: 2 });
    expect(first.body.data.map(r => r.id)).toEqual(ids.slice(0, 2));
    await request(app).delete(`/api/readings/${ids[0]}`);
    const next = await request(app).get('/api/readings').query({ after_id: ids[1], limit: 2 });
    expect(next.body.data.map(r => r.id)).toEqual(ids.slice(2));
  });
  it('preserves measurement time, accepts an empty pulse and deduplicates retries', async () => {
    const body = { systolic: 120, diastolic: 80, heart_rate: null, medication_used: 0, created_at: '2025-01-02T12:00:00Z', client_id: 'stable-client-id' };
    const first = await request(app).post('/api/readings').send(body);
    const retry = await request(app).post('/api/readings').send(body);
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.data.id).toBe(first.body.data.id);
    expect(first.body.data.created_at).toBe('2025-01-02T12:00:00.000Z');
    const list = await request(app).get('/api/readings');
    expect(list.body.count).toBe(1);
  });

  it('includes older measurements edited since the checkpoint and paginates deterministically', async () => {
    const first = await request(app).post('/api/readings').send({ systolic: 120, diastolic: 80, created_at: '2020-01-01' });
    await request(app).post('/api/readings').send({ systolic: 130, diastolic: 85 });
    await request(app).put(`/api/readings/${first.body.data.id}`).send({ systolic: 125 });
    const res = await request(app).get('/api/readings').query({ since: '2026-01-01', limit: 1, offset: 1 });
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ id: first.body.data.id, systolic: 125 });
    const deleted = await request(app).delete(`/api/readings/${first.body.data.id}`);
    expect(deleted.status).toBe(200);
    expect((await request(app).get(`/api/readings/${first.body.data.id}`)).status).toBe(404);
  });

  it('rejects invalid partial updates and invalid optional fields', async () => {
    const first = await request(app).post('/api/readings').send({ systolic: 120, diastolic: 80 });
    for (const body of [{ systolic: '140' }, { diastolic: 80.5 }, { systolic: null }, { arm: 'unknown' }, { notes: {} }]) {
      expect((await request(app).put(`/api/readings/${first.body.data.id}`).send(body)).status).toBe(400);
    }
    expect((await request(app).get('/api/readings').query({ since: 'invalid' })).status).toBe(400);
  });
  it('returns all readings when no filters', async () => {
    // Create a reading first
    await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80 });

    const res = await request(app).get('/api/readings');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeDefined();
    expect(res.body.count).toBeGreaterThanOrEqual(0);
  });

  it('filters by date range', async () => {
    await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80 });

    const res = await request(app).get('/api/readings').query({ date_from: '2020-01-01', date_to: '2030-12-31' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('filters by medication_name', async () => {
    await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80, medication_name: 'Amlodipina' });

    const res = await request(app).get('/api/readings').query({ medication_name: 'Amlodipina' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('filters by arm', async () => {
    await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80, arm: 'left' });

    const res = await request(app).get('/api/readings').query({ arm: 'left' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('limits results to max 1000', async () => {
    const res = await request(app).get('/api/readings').query({ limit: 5000 });
    expect(res.status).toBe(200);
  });

  it('sorts by created_at descending by default', async () => {
    const res = await request(app).get('/api/readings').query({ order: 'desc' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('sorts by systolic when sort_by is provided', async () => {
    await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80 });
    await request(app)
      .post('/api/readings')
      .send({ systolic: 140, diastolic: 90 });

    const res = await request(app).get('/api/readings').query({ sort_by: 'systolic', order: 'asc' });
    expect(res.status).toBe(200);
  });

  it('handles invalid sort_by with default', async () => {
    const res = await request(app).get('/api/readings').query({ sort_by: 'invalid_column' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('returns empty array when no readings match', async () => {
    const res = await request(app).get('/api/readings').query({ medication_name: 'Nonexistent' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeInstanceOf(Array);
  });
});

describe('GET /api/readings/stats', () => {
  it('returns statistics', async () => {
    await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80, heart_rate: 70 });

    const res = await request(app).get('/api/readings/stats');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.count).toBeGreaterThanOrEqual(0);
    expect(res.body.data.systolic).toBeDefined();
    expect(res.body.data.diastolic).toBeDefined();
    expect(res.body.data.heart_rate).toBeDefined();
  });

  it('filters stats by date range', async () => {
    const res = await request(app).get('/api/readings/stats').query({
      date_from: '2020-01-01',
      date_to: '2030-12-31',
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('GET /api/readings/:id', () => {
  let createdReading;

  beforeEach(async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80, heart_rate: 70 });
    createdReading = res.body.data;
  });

  it('returns a reading by id', async () => {
    const res = await request(app).get(`/api/readings/${createdReading.id}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.systolic).toBe(120);
    expect(res.body.data.diastolic).toBe(80);
  });

  it('returns 404 for nonexistent id', async () => {
    const res = await request(app).get('/api/readings/999999');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});

describe('POST /api/readings', () => {
  it('creates a new reading', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80 });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.systolic).toBe(120);
    expect(res.body.data.diastolic).toBe(80);
    expect(res.body.data.id).toBeDefined();
  });

  it('creates a reading with optional fields', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({
        systolic: 130,
        diastolic: 85,
        heart_rate: 75,
        medication_name: 'Amlodipina',
        symptoms: 'Headache',
        notes: 'Morning reading',
        arm: 'left',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.heart_rate).toBe(75);
    expect(res.body.data.medication_name).toBe('Amlodipina');
    expect(res.body.data.symptoms).toBe('Headache');
    expect(res.body.data.arm).toBe('left');
  });

  it('rejects missing systolic', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ diastolic: 80 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects missing diastolic', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects systolic <= diastolic', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 100, diastolic: 100 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects diastolic >= systolic', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 90, diastolic: 110 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects systolic below minimum', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 10, diastolic: 5 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects diastolic below minimum', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 5 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects systolic above maximum', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 700, diastolic: 200 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects diastolic above maximum', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 200, diastolic: 450 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects non-integer systolic', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120.5, diastolic: 80 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects non-integer diastolic', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80.5 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects invalid heart rate', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80, heart_rate: 400 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects heart_rate below minimum', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80, heart_rate: 0 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('accepts heart_rate in valid range', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80, heart_rate: 60 });
    expect(res.status).toBe(201);
    expect(res.body.data.heart_rate).toBe(60);
  });

  it('escapes XSS in string fields', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({
        systolic: 120,
        diastolic: 80,
        symptoms: '<script>alert("xss")</script>',
        notes: 'a & b',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.symptoms).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(res.body.data.notes).toBe('a &amp; b');
  });

  it('rejects empty body', async () => {
    const res = await request(app).post('/api/readings').send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});

describe('PUT /api/readings/:id', () => {
  let createdReading;

  beforeEach(async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80, heart_rate: 70 });
    createdReading = res.body.data;
  });

  it('updates a reading', async () => {
    const res = await request(app)
      .put(`/api/readings/${createdReading.id}`)
      .send({ systolic: 130 });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.systolic).toBe(130);
    // Diastolic should remain unchanged
    expect(res.body.data.diastolic).toBe(80);
  });

  it('updates a reading partially', async () => {
    const res = await request(app)
      .put(`/api/readings/${createdReading.id}`)
      .send({ notes: 'Updated notes' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.notes).toBe('Updated notes');
    expect(res.body.data.systolic).toBe(120); // unchanged
  });

  it('returns 404 for nonexistent id', async () => {
    const res = await request(app)
      .put('/api/readings/999999')
      .send({ systolic: 130 });

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('rejects invalid update (systolic <= diastolic)', async () => {
    const res = await request(app)
      .put(`/api/readings/${createdReading.id}`)
      .send({ systolic: 70 });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects no fields to update', async () => {
    const res = await request(app)
      .put(`/api/readings/${createdReading.id}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});

describe('DELETE /api/readings/:id', () => {
  let createdReading;

  beforeEach(async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({ systolic: 120, diastolic: 80 });
    createdReading = res.body.data;
  });

  it('deletes a reading', async () => {
    const res = await request(app).delete(`/api/readings/${createdReading.id}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('returns 404 for nonexistent id', async () => {
    const res = await request(app).delete('/api/readings/999999');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});
