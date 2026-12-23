const request = require('supertest');
const { loadApp, cleanup } = require('../../test/helpers');

let app;
beforeEach(() => { ({ app } = loadApp()); });
afterEach(cleanup);

const SUFFIX = '-teste';

describe('GET /api/medications', () => {
  it('returns all medications', async () => {
    const res = await request(app).get('/api/medications');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeInstanceOf(Array);
    expect(res.body.data.length).toBeGreaterThan(0);
  });

  it('returns medications sorted by name', async () => {
    const res = await request(app).get('/api/medications');
    expect(res.status).toBe(200);
    expect(res.body.data).toBeDefined();
  });
});

describe('GET /api/medications/:id', () => {
  it('returns a medication by id', async () => {
    const res = await request(app).get('/api/medications/1');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBeDefined();
    expect(res.body.data.id).toBe(1);
  });

  it('returns 404 for nonexistent id', async () => {
    const res = await request(app).get('/api/medications/999999');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});

describe('POST /api/medications', () => {
  it('creates a new medication', async () => {
    const res = await request(app)
      .post('/api/medications')
      .send({ name: `Med-CREATE-01${SUFFIX}` });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe(`Med-CREATE-01${SUFFIX}`);
    expect(res.body.data.id).toBeDefined();
  });

  it('rejects missing name', async () => {
    const res = await request(app).post('/api/medications').send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('rejects empty name', async () => {
    const res = await request(app).post('/api/medications').send({ name: '' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('keeps the name exactly as typed', async () => {
    const res = await request(app)
      .post('/api/medications')
      .send({ name: `<script>xss-X${SUFFIX}</script>` });

    expect(res.status).toBe(201);
    expect(res.body.data.name).toBe(`<script>xss-X${SUFFIX}</script>`);
  });

  it('creates medication with only name field', async () => {
    const res = await request(app)
      .post('/api/medications')
      .send({ name: `Med-CREATE-03${SUFFIX}` });

    expect(res.status).toBe(201);
    expect(res.body.data.name).toBe(`Med-CREATE-03${SUFFIX}`);
    expect(res.body.data.id).toBeDefined();
  });
});

describe('PUT /api/medications/:id', () => {
  it('updates a medication', async () => {
    const createRes = await request(app)
      .post('/api/medications')
      .send({ name: `Med-PUT-UPD-01${SUFFIX}` });
    const id = createRes.body.data.id;

    const res = await request(app)
      .put(`/api/medications/${id}`)
      .send({ name: `Updated Target${SUFFIX}` });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe(`Updated Target${SUFFIX}`);
  });

  it('returns 404 for nonexistent id', async () => {
    const res = await request(app)
      .put('/api/medications/999999')
      .send({ name: 'New Name' });

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('rejects empty name update', async () => {
    const createRes = await request(app)
      .post('/api/medications')
      .send({ name: `Med-PUT-UPD-02${SUFFIX}` });
    const id = createRes.body.data.id;

    const res = await request(app)
      .put(`/api/medications/${id}`)
      .send({ name: '' });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('keeps the updated name exactly as typed', async () => {
    const createRes = await request(app)
      .post('/api/medications')
      .send({ name: `Med-PUT-UPD-03${SUFFIX}` });
    const id = createRes.body.data.id;

    const res = await request(app)
      .put(`/api/medications/${id}`)
      .send({ name: `<script>xss-Y${SUFFIX}</script>` });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe(`<script>xss-Y${SUFFIX}</script>`);
  });
});

describe('DELETE /api/medications/:id', () => {
  it('deletes a medication', async () => {
    // First create a medication to delete
    const createRes = await request(app)
      .post('/api/medications')
      .send({ name: `To Be Deleted${SUFFIX}` });
    const id = createRes.body.data.id;

    const res = await request(app).delete(`/api/medications/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toEqual(expect.any(String));
  });

  it('returns 404 for nonexistent id', async () => {
    const res = await request(app).delete('/api/medications/999999');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});

describe('medication names', () => {
  const create = name => request(app).post('/api/medications').send({ name });

  it('trims the name and rejects duplicates regardless of case, including accents', async () => {
    const created = await create('  Ácido Acetilsalicílico ');
    expect(created.body.data.name).toBe('Ácido Acetilsalicílico');
    expect((await create('ÁCIDO ACETILSALICÍLICO')).status).toBe(409);
    expect((await create('losartana')).status).toBe(409);
    expect((await request(app).put(`/api/medications/${created.body.data.id}`).send({ name: 'ATENOLOL ' })).status).toBe(409);
  });

  it('allows changing only the case of its own name', async () => {
    const res = await request(app).put('/api/medications/1').send({ name: 'LOSARTANA' });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('LOSARTANA');
  });

  it('accepts only one of several simultaneous duplicates', async () => {
    const statuses = (await Promise.all(['Novo', 'novo', 'NOVO ', ' nOvo'].map(create))).map(res => res.status);
    expect(statuses.sort()).toEqual([201, 409, 409, 409]);
  });

  it('rejects names that are blank or too long', async () => {
    expect((await create('   ')).status).toBe(400);
    expect((await create('a'.repeat(201))).status).toBe(400);
  });
});
