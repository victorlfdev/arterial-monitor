const fs = require('fs');
const { randomUUID } = require('node:crypto');
const { loadApp, signIn, cleanup, upsert } = require('../../test/helpers');
const { run } = require('../utils/db-helpers');

const BIA = 'bia@example.com';
const people = Array.from({ length: 12 }, (_, i) => `p${i}@example.com`);
const ALLOWED_EMAILS = ['ana@example.com', BIA, 'caio@example.com', ...people].join(',');

let context;
let ana;
let bia;
let caio;
async function load(env) {
  context = loadApp({ ALLOWED_EMAILS, ...env });
  ana = await signIn(context);
  bia = await signIn(context, BIA);
  caio = await signIn(context, 'caio@example.com');
}
beforeEach(() => load());
afterEach(cleanup);

const invite = (from, data) => from.api.post('/api/family').send({ email: BIA, share_names: true, share_readings: true, ...data });
const family = async ({ api }) => { const { sharing, following } = (await api.get('/api/family')).body; return { sharing, following }; };
const summary = ({ api }, id) => api.get(`/api/family/${id}/summary`);
const accept = ({ api }, id) => api.post(`/api/family/${id}/accept`);
async function follow(data) {
  const { id } = (await invite(ana, data)).body.link;
  expect((await accept(bia, id)).status).toBe(200);
  return id;
}

const day = offset => new Date(Date.now() + offset * 24 * 3600000).toISOString().slice(0, 10);
const put = (kind, key, data) => ({ op: 'upsert', kind, key, data });
const reminder = (key, data) => put('reminder', key, { name: 'Losartana', hour: 8, minute: 0, enabled: true, ...data });
const plan = (key, data) => put('plan', key,
  { dose: '50 mg', weekdays: 127, since: null, ends_on: null, alarm: true, stock: null, stock_at: null, units: 1, ...data });
const AT = '2026-01-02T10:00:00.000Z';
const dose = (key, date) => put('dose', `${key}|${date}`, { name: 'Losartana', taken_at: AT });
const skip = (key, date) => put('skip', `${key}|${date}`, { name: 'Losartana', reason: 'motivo secreto', skipped_at: AT });
async function push({ api }, ...changes) {
  const { results } = (await api.post('/api/items').send({ changes })).body;
  expect(results.every(result => result.status === 'ok')).toBe(true);
}

describe('links', () => {
  test('invite, accept, change and undo, as each side sees it', async () => {
    const res = await invite(ana, { email: ' BIA@Example.com ', share_readings: false });
    expect(res.status).toBe(201);
    const { link } = res.body;
    expect(link).toEqual({ id: expect.stringMatching(/^[a-f\d-]{36}$/), email: BIA, name: null, status: 'pending', share_names: true, share_readings: false });
    const seen = { ...link, email: 'ana@example.com' };
    expect(await family(ana)).toEqual({ sharing: [link], following: [] });
    expect(await family(bia)).toEqual({ sharing: [], following: [seen] });
    expect(await family(caio)).toEqual({ sharing: [], following: [] });

    for (let i = 0; i < 2; i++) expect((await accept(bia, link.id)).body).toEqual({ success: true, link: { ...seen, status: 'accepted' } });
    const changed = await ana.api.patch(`/api/family/${link.id}`).send({ share_names: false });
    expect(changed.body).toEqual({ success: true, link: { ...link, status: 'accepted', share_names: false } });
    expect((await family(bia)).following).toEqual([{ ...seen, status: 'accepted', share_names: false }]);

    expect((await bia.api.delete(`/api/family/${link.id}`)).body).toEqual({ success: true });
    expect([await family(ana), await family(bia)]).toEqual(Array(2).fill({ sharing: [], following: [] }));
  });

  test('the invited person sees their name only after accepting it, and names come from the accounts', async () => {
    const { signIn: open } = require('../db/accounts');
    await open({ sub: `teste:${BIA}`, email: BIA, name: 'Bia Souza' });
    const { id } = (await invite(ana)).body.link;
    expect((await family(ana)).sharing[0].name).toBeNull();
    await accept(bia, id);
    expect((await family(ana)).sharing[0].name).toBe('Bia Souza');
  });

  test('repeating an invitation returns the existing one without changing it', async () => {
    const id = await follow({ share_names: false });
    const res = await invite(ana);
    expect(res.status).toBe(200);
    expect(res.body.link).toMatchObject({ id, status: 'accepted', share_names: false });
    const both = await Promise.all([invite(ana, { email: people[0] }), invite(ana, { email: people[0] })]);
    expect(both[0].body.link.id).toBe(both[1].body.link.id);
  });

  test('refuses wrong invitations', async () => {
    expect((await invite(ana, { email: 'fora@example.com' })).body).toEqual({ success: false, code: 'not_allowed', error: expect.any(String) });
    expect((await invite(ana, { email: 'Ana@example.com' })).body.code).toBe('own_email');
    for (const data of [{ email: undefined }, { email: ' ' }, { email: [BIA] }, { share_names: 1 }, { share_names: undefined }, { share_readings: 'true' }, { share_readings: null }]) {
      expect((await invite(ana, data)).status).toBe(400);
    }
    expect(await family(ana)).toEqual({ sharing: [], following: [] });
  });

  test('allows 10 people for each owner', async () => {
    for (const email of people.slice(0, 10)) expect((await invite(ana, { email })).status).toBe(201);
    const res = await invite(ana, { email: people[10] });
    expect([res.status, res.body.code]).toEqual([400, 'limit_reached']);
    expect((await invite(ana, { email: people[0] })).status).toBe(200);
    expect((await invite(bia, { email: people[0] })).status).toBe(201);
    await ana.api.delete(`/api/family/${(await family(ana)).sharing[0].id}`);
    expect((await invite(ana, { email: people[10] })).status).toBe(201);
  });

  test('each action belongs to one side, and a stranger sees only 404', async () => {
    const { id } = (await invite(ana)).body.link;
    const patch = ({ api }, link = id) => api.patch(`/api/family/${link}`).send({ share_names: false });
    for (const call of [accept(ana, id), accept(caio, id), patch(bia), patch(caio), caio.api.delete(`/api/family/${id}`), summary(ana, id), summary(caio, id),
      accept(bia, randomUUID()), patch(ana, 'x'), ana.api.delete('/api/family/x'), summary(bia, 'x')]) {
      expect((await call).status).toBe(404);
    }
    for (const body of [{}, { share_names: 'x' }, { share_readings: null }]) expect((await ana.api.patch(`/api/family/${id}`).send(body)).status).toBe(400);
    expect((await family(bia)).following).toMatchObject([{ id, status: 'pending', share_names: true }]);
  });

  test('a new account with the same e-mail does not inherit an accepted link', async () => {
    const id = await follow();
    const { token } = await require('../db/accounts').signIn({ sub: 'outra-pessoa', email: BIA });
    const get = url => require('supertest')(context.app).get(url).set('Authorization', `Bearer ${token}`);
    expect((await get('/api/family')).body.following).toEqual([]);
    expect((await get(`/api/family/${id}/summary`)).status).toBe(404);
    expect((await summary(bia, id)).status).toBe(200);
  });

  test('a backup copy has no links, so restoring it does not bring back an access', async () => {
    await follow();
    const [file] = await require('../daily-backup').backupAllIfDue(1);
    await context.database.accountsDb.close();
    fs.copyFileSync(file, context.database.accountsDb.file);
    ana = await signIn(context);
    expect(await family(ana)).toEqual({ sharing: [], following: [] });
  });
});

describe('summary', () => {
  test('has only the active reminders, recent doses and the last reading', async () => {
    const [a, b, off, removed] = Array.from({ length: 4 }, () => randomUUID());
    await push(ana, reminder(a, { hour: 20 }), reminder(b, { name: 'Ômega' }), reminder(off, { name: 'Desligado', enabled: false }), reminder(removed),
      plan(b, { weekdays: 62, since: '2026-01-01', ends_on: '2027-01-01', stock: 7, stock_at: AT }),
      dose(a, day(0)), skip(a, day(0)), skip(b, day(-1)), dose(b, day(-2)), dose(a, day(-4)), dose(off, day(0)), dose(removed, day(0)),
      { op: 'delete', kind: 'reminder', key: removed }, put('profile', 'profile', { name: 'apelido secreto' }),
      put('about', 'about', { birth_date: '1960-01-01', purpose: 'pressure', pregnant: false }));
    await ana.api.post('/api/sync').send({ changes: [
      upsert({ systolic: 150, diastolic: 95, notes: 'nota secreta', symptoms: 'sintoma secreto', created_at: '2026-01-03T10:00:00Z' }),
      upsert({ systolic: 111, created_at: '2026-01-02T10:00:00Z' })] });
    const { client_id } = (await ana.api.get('/api/sync')).body.data[0];
    const id = await follow();
    const res = await summary(bia, id);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      person: { name: null, email: 'ana@example.com' },
      updated_at: expect.stringMatching(/^\d{4}-.*Z$/),
      reminders: [
        { key: b, name: 'Ômega', hour: 8, minute: 0, weekdays: 62, since: '2026-01-01', ends_on: '2027-01-01', every_days: null, cycle_start: null },
        { key: a, name: 'Losartana', hour: 20, minute: 0, weekdays: 127, since: null, ends_on: null, every_days: null, cycle_start: null },
      ],
      doses: [
        { reminder_key: b, day: day(-2), status: 'taken', at: AT },
        { reminder_key: b, day: day(-1), status: 'skipped', at: AT },
        { reminder_key: a, day: day(0), status: 'taken', at: AT },
      ],
      last_reading: { created_at: '2026-01-03T10:00:00.000Z', systolic: 150, diastolic: 95 },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/secret|Desligado|"1960|50 mg/);

    // Uma medição excluída deixa de ser a última.
    await ana.api.post('/api/sync').send({ changes: [{ op: 'delete', client_id }] });
    expect((await summary(bia, id)).body.last_reading.systolic).toBe(111);
  });

  test('shows the cycle of each reminder, with or without a plan, until it is removed', async () => {
    const [a, b, c] = Array.from({ length: 3 }, () => randomUUID());
    const cycle = (key, every_days, start) => put('cycle', key, { every_days, start });
    await push(ana, reminder(a, { hour: 6 }), reminder(b, { hour: 7 }), reminder(c), plan(a, { ends_on: '2027-01-01' }),
      cycle(a, 2, '2026-01-02'), cycle(b, 90, '2026-01-03'), cycle(randomUUID(), 5, '2026-01-04'));
    const id = await follow({ share_names: false });
    const cycles = async () => (await summary(bia, id)).body.reminders.map(({ key, ends_on, every_days, cycle_start }) => [key, ends_on, every_days, cycle_start]);
    expect(await cycles()).toEqual([[a, '2027-01-01', 2, '2026-01-02'], [b, null, 90, '2026-01-03'], [c, null, null, null]]);
    await push(ana, { op: 'delete', kind: 'cycle', key: a });
    expect((await cycles())[0]).toEqual([a, '2027-01-01', null, null]);
  });

  test('medicines taken as needed leave no trace, not even in updated_at', async () => {
    const id = await follow();
    const key = randomUUID();
    const medication = put('as_needed', key, { name: 'Remédio secreto', dose: '1 secreta', min_hours: 6 });
    const intake = put('intake', randomUUID(), { medication_key: key, name: 'Remédio secreto', dose: '1 secreta', taken_at: AT });
    const nothing = (await summary(bia, id)).body;
    await push(ana, medication, intake);
    expect((await summary(bia, id)).body).toEqual(nothing);

    // A mesma chave de um lembrete também não mistura os dois.
    await push(ana, reminder(key));
    const before = (await summary(bia, id)).body;
    expect(before).toMatchObject({ updated_at: expect.any(String), reminders: [{ key, name: 'Losartana' }], doses: [] });
    await new Promise(resolve => setTimeout(resolve, 5));
    await push(ana, { ...medication, data: { ...medication.data, min_hours: 8 } }, { op: 'delete', kind: 'intake', key: intake.key });
    expect((await summary(bia, id)).body).toEqual(before);
  });

  test('hides names and values that are not shared, as soon as that changes', async () => {
    await push(ana, reminder(randomUUID()));
    await ana.api.post('/api/readings').send({ systolic: 150, diastolic: 95 });
    const id = await follow({ share_names: false, share_readings: false });
    const hidden = (await summary(bia, id)).body;
    expect(hidden).toMatchObject({ reminders: [{ name: null, hour: 8 }], last_reading: { created_at: expect.any(String), systolic: null, diastolic: null } });
    expect(JSON.stringify(hidden)).not.toMatch(/Losartana|\b(150|95)\b/);
    await ana.api.patch(`/api/family/${id}`).send({ share_readings: true });
    expect((await summary(bia, id)).body).toMatchObject({ reminders: [{ name: null }], last_reading: { systolic: 150, diastolic: 95 } });
  });

  test('of someone who never synchronized is empty and creates no database', async () => {
    const id = await follow();
    expect((await summary(bia, id)).body).toMatchObject({ updated_at: null, reminders: [], doses: [], last_reading: null });
    expect(fs.existsSync(ana.db.file)).toBe(false);
  });

  test('needs an accepted invitation and ends with it', async () => {
    const { id } = (await invite(ana)).body.link;
    expect((await summary(bia, id)).status).toBe(404);
    await accept(bia, id);
    expect((await summary(bia, id)).status).toBe(200);
    await ana.api.delete(`/api/family/${id}`);
    expect((await summary(bia, id)).status).toBe(404);
    // Um convite novo precisa ser aceito de novo.
    const again = (await invite(ana)).body.link.id;
    expect([again === id, (await summary(bia, again)).status]).toEqual([false, 404]);
  });

  test('a link undone during the reading is not answered', async () => {
    await push(ana, reminder(randomUUID()));
    const id = await follow();
    let release;
    let started;
    const held = new Promise(resolve => { started = resolve; });
    const holding = ana.db.read(() => { started(); return new Promise(resolve => { release = resolve; }); });
    await held;
    const pending = summary(bia, id).then(res => res);
    await new Promise(resolve => setTimeout(resolve, 50));
    await ana.api.delete(`/api/family/${id}`);
    release();
    await holding;
    expect((await pending).status).toBe(404);
  });

  test('the guest reaches nothing else, and the link works in one direction', async () => {
    await push(ana, reminder(randomUUID()));
    await ana.api.post('/api/readings').send({ systolic: 150, diastolic: 95 });
    const id = await follow();
    for (const url of ['/api/readings', '/api/sync', '/api/items']) expect((await bia.api.get(`${url}?account=${ana.account.id}`)).body.data).toEqual([]);
    for (const url of [`/api/family/${id}`, `/api/family/${id}/items`, `/api/family/${ana.account.id}/summary`, `/api/pessoas/${ana.account.id}`]) {
      expect((await bia.api.get(url)).status).toBe(404);
    }
    expect((await summary(ana, id)).status).toBe(404);
  });

  test('when either account is deleted the link is gone, and the guest stays signed in', async () => {
    const id = await follow();
    await push(ana, reminder(randomUUID()));
    await ana.api.delete('/api/account').send({ email: 'ana@example.com' });
    expect((await summary(bia, id)).status).toBe(404);
    expect(await family(bia)).toEqual({ sharing: [], following: [] });

    await invite(caio);
    await bia.api.delete('/api/account').send({ email: BIA });
    expect((await family(caio)).sharing).toEqual([]);
  });

  test('an account deleted during the reading is 404 for the guest, never the 401 that would sign them out', async () => {
    const id = await follow();
    await push(ana, reminder(randomUUID()));
    let release;
    const removing = context.database.removePerson(ana.account.id, () => new Promise(resolve => { release = resolve; }));
    const { getSummary } = require('../db/family');
    jest.spyOn(fs, 'existsSync').mockReturnValueOnce(true);
    await expect(getSummary(bia.account, id, () => true)).rejects.toMatchObject({ status: 404 });
    while (!release) await new Promise(resolve => setTimeout(resolve, 5));
    release();
    await removing;
  });

  test.each([['ana@example.com', 404], [BIA, 401]])('leaving ALLOWED_EMAILS ends the access: %s', async (email, status) => {
    const id = await follow();
    await context.database.closeAll();
    const guest = bia.account;
    context = loadApp({ DATA_DIR: context.dataDir, ALLOWED_EMAILS: ALLOWED_EMAILS.replace(`${email},`, '') });
    bia = await signIn(context, BIA);
    expect(bia.account).toEqual(guest);
    expect((await summary(bia, id)).status).toBe(status);
    if (status === 404) expect(await family(bia)).toEqual({ sharing: [], following: [] });
  });
});

test('a session that outlived its account creates no link', async () => {
  const { id } = (await invite(ana)).body.link;
  await context.database.accountsDb.write(db => run(db, 'DELETE FROM accounts WHERE id = ?', [bia.account.id]));
  const { invite: create, acceptLink } = require('../db/family');
  await expect(create(bia.account, { email: people[0], shareNames: true, shareReadings: true })).rejects.toMatchObject({ status: 401 });
  await expect(acceptLink(bia.account, id, () => true)).rejects.toMatchObject({ status: 401 });
});
