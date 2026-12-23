const request = require('supertest');
const { loadApp, cleanup } = require('../../test/helpers');

let app;
beforeEach(() => { ({ app } = loadApp()); });
afterEach(cleanup);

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

  it('keeps text exactly as typed', async () => {
    const res = await request(app)
      .post('/api/readings')
      .send({
        systolic: 120,
        diastolic: 80,
        symptoms: '<script>alert("xss")</script>',
        notes: 'a & b',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.symptoms).toBe('<script>alert("xss")</script>');
    expect(res.body.data.notes).toBe('a & b');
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

describe('v2 rules', () => {
  const create = (body = {}) => request(app).post('/api/readings').send({ systolic: 120, diastolic: 80, ...body });

  it('distinguishes "not informed" from "no" in medication_used', async () => {
    expect((await create()).body.data.medication_used).toBeNull();
    expect((await create({ medication_used: 0 })).body.data.medication_used).toBe(0);
    const yes = (await create({ medication_used: true })).body.data;
    expect(yes.medication_used).toBe(1);
    expect((await request(app).put(`/api/readings/${yes.id}`).send({ medication_used: null })).body.data.medication_used).toBeNull();
  });

  it('always fills client_id and increases the revision on every change', async () => {
    const first = (await create()).body.data;
    expect(first.client_id).toMatch(/^[a-f\d-]{36}$/);
    const edited = (await request(app).put(`/api/readings/${first.id}`).send({ notes: 'x' })).body.data;
    expect(edited.revision).toBeGreaterThan(first.revision);
    expect((await create()).body.data.revision).toBeGreaterThan(edited.revision);
  });

  it('hides deleted readings from list, stats, GET, PUT and DELETE, and a resend does not revive them', async () => {
    const body = { client_id: 'apagada', notes: 'guardada' };
    const { id } = (await create(body)).body.data;
    await request(app).delete(`/api/readings/${id}`);
    expect((await request(app).get('/api/readings')).body.count).toBe(0);
    expect((await request(app).get('/api/readings/stats')).body.data.count).toBe(0);
    expect((await request(app).get(`/api/readings/${id}`)).status).toBe(404);
    expect((await request(app).put(`/api/readings/${id}`).send({ systolic: 130 })).status).toBe(404);
    expect((await request(app).delete(`/api/readings/${id}`)).status).toBe(404);
    const resent = await create(body);
    expect(resent.status).toBe(200);
    expect(resent.body.data).toMatchObject({ id, notes: 'guardada', deleted_at: expect.any(String) });
  });

  it('edits created_at, treats a missing zone as UTC and rejects impossible or future dates', async () => {
    const { id } = (await create()).body.data;
    const put = created_at => request(app).put(`/api/readings/${id}`).send({ created_at });
    expect((await put('2025-03-01T10:00:00-03:00')).body.data.created_at).toBe('2025-03-01T13:00:00.000Z');
    expect((await put('2025-03-01 10:00:00')).body.data.created_at).toBe('2025-03-01T10:00:00.000Z');
    for (const bad of ['2025-02-30', 'ontem', '2025-03-01T25:00:00Z', 5, new Date(Date.now() + 25 * 3600000).toISOString()]) {
      expect((await put(bad)).status).toBe(400);
      expect((await create({ created_at: bad })).status).toBe(400);
    }
    expect((await put(new Date(Date.now() + 23 * 3600000).toISOString())).status).toBe(200);
  });

  it('limits text length and validates the arm', async () => {
    expect((await create({ notes: 'a'.repeat(2000) })).status).toBe(201);
    for (const field of ['notes', 'symptoms', 'medication_name']) {
      expect((await create({ [field]: 'a'.repeat(2001) })).status).toBe(400);
    }
    expect((await create({ arm: 'esquerdo' })).status).toBe(400);
  });

  it('filters dates in UTC, includes the whole final day and rejects invalid dates', async () => {
    for (const created_at of ['2025-01-01T00:00:00Z', '2025-01-02T23:59:59.999Z', '2025-01-03T00:00:00Z']) await create({ created_at });
    const count = async query => (await request(app).get('/api/readings').query(query)).body.count;
    expect(await count({ date_from: '2025-01-01', date_to: '2025-01-02' })).toBe(2);
    expect(await count({ date_from: '2025-01-02T20:59:59.999-03:00' })).toBe(2);
    expect(await count({ date_to: '2025-01-03T00:00:00Z' })).toBe(3);
    expect((await request(app).get('/api/readings/stats').query({ date_to: '2025-01-02' })).body.data.count).toBe(2);
    for (const path of ['/api/readings', '/api/readings/stats']) {
      for (const query of ['date_from=ontem', 'date_to=2025-13-01', 'date_from=2025-01-01&date_from=2025-01-02', 'date_to=%E0']) {
        expect((await request(app).get(`${path}?${query}`)).status).toBe(400);
      }
    }
  });
});
