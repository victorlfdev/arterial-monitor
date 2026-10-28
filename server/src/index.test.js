const request = require('supertest');
const app = require('./index');

test('the application can be imported without listening and returns a correlation ID', async () => {
  const response = await request(app).get('/health');
  expect(response.status).toBe(200);
  expect(response.body.status).toBe('ok');
  expect(response.headers['x-request-id']).toMatch(/^[a-f\d-]{36}$/);
});

test('malformed JSON is a client error', async () => {
  const response = await request(app).post('/api/readings').set('Content-Type', 'application/json').send('{invalid');
  expect(response.status).toBe(400);
  expect(response.body.success).toBe(false);
});
