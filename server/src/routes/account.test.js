const fs = require('fs');
const path = require('path');
const { loadApp, signIn, cleanup, upsert } = require('../../test/helpers');
const { runQuery, run } = require('../utils/db-helpers');

let context;
let ana;
let bia;
beforeEach(async () => {
  context = loadApp();
  ana = await signIn(context);
  bia = await signIn(context, 'bia@example.com');
});
afterEach(async () => {
  jest.restoreAllMocks();
  await cleanup();
});

const accountsQuery = (sql, params) => context.database.accountsDb.read(db => runQuery(db, sql, params));
const sync = api => api.post('/api/sync').send({ changes: [upsert()] });
const removeAccount = (api, email = 'ana@example.com') => api.delete('/api/account').send({ email });
const folders = id => ['pessoas', 'backups'].map(name => path.join(context.dataDir, name, id));
const existing = id => folders(id).filter(folder => fs.existsSync(folder));

describe('sessions', () => {
  const list = async api => (await api.get('/api/account/sessions')).body.sessions;

  test('lists only the sessions of the account, without the hash', async () => {
    const tablet = await signIn(context);
    const res = await ana.api.get('/api/account/sessions');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.sessions).toHaveLength(2);
    for (const session of res.body.sessions) {
      expect(session).toEqual({ id: expect.stringMatching(/^[a-f\d-]{36}$/), device_name: null, created_at: expect.any(String), last_used_at: expect.any(String), current: expect.any(Boolean) });
    }
    const current = async api => (await list(api)).filter(session => session.current).map(session => session.id);
    const [[ofAna], [ofTablet]] = [await current(ana.api), await current(tablet.api)];
    expect(ofAna).not.toBe(ofTablet);
    expect((await list(bia.api)).map(session => session.id)).not.toContain(ofAna);
    expect(await list(bia.api)).toHaveLength(1);
  });

  test('leaves out the ones that expired', async () => {
    await signIn(context);
    const { id } = (await list(ana.api)).find(session => !session.current);
    await context.database.accountsDb.write(db => run(db, "UPDATE sessions SET last_used_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [id]));
    expect((await list(ana.api)).map(session => session.current)).toEqual([true]);
  });

  test('ends one session, and never that of another account', async () => {
    const tablet = await signIn(context);
    const [{ id }] = (await list(tablet.api)).filter(session => session.current);
    for (const wrong of [id, 'x']) expect((await bia.api.delete(`/api/account/sessions/${wrong}`)).status).toBe(404);
    expect((await tablet.api.get('/api/account')).status).toBe(200);
    expect((await ana.api.delete(`/api/account/sessions/${id}`)).body).toEqual({ success: true });
    expect((await tablet.api.get('/api/account')).status).toBe(401);
    expect((await ana.api.get('/api/account')).status).toBe(200);
    expect((await ana.api.delete(`/api/account/sessions/${id}`)).status).toBe(404);
  });
});

describe('deleting the account', () => {
  test('needs the e-mail of the account', async () => {
    await sync(ana.api);
    for (const body of [undefined, {}, { email: 'bia@example.com' }, { email: '' }, { email: null }, { email: ['ana@example.com'] }]) {
      const res = await ana.api.delete('/api/account').send(body);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ success: false, code: 'email_mismatch', error: expect.any(String) });
    }
    expect((await ana.api.get('/api/sync')).body.data).toHaveLength(1);
  });

  test('erases the data, copies, sessions and links of that account only', async () => {
    const tablet = await signIn(context);
    await sync(ana.api);
    await sync(bia.api);
    await require('../daily-backup').backupAllIfDue(1);
    const share = { share_names: true, share_readings: true };
    await ana.api.post('/api/family').send({ email: 'bia@example.com', ...share });
    await bia.api.post('/api/family').send({ email: 'ana@example.com', ...share });
    expect([existing(ana.account.id), existing(bia.account.id)].map(list => list.length)).toEqual([2, 2]);

    expect((await removeAccount(ana.api, ' ANA@Example.com ')).body).toEqual({ success: true });
    expect(existing(ana.account.id)).toEqual([]);
    expect(await accountsQuery('SELECT email FROM accounts')).toEqual([{ email: 'bia@example.com' }]);
    expect(await accountsQuery('SELECT DISTINCT account_id FROM sessions')).toEqual([{ account_id: bia.account.id }]);
    expect(await accountsQuery('SELECT * FROM family_links')).toEqual([]);
    for (const { api } of [ana, tablet]) {
      const res = await sync(api);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('unauthorized');
    }
    expect(existing(ana.account.id)).toEqual([]);
    expect(existing(bia.account.id)).toHaveLength(2);
    expect((await bia.api.get('/api/sync')).body.data).toHaveLength(1);
    expect(fs.readdirSync(path.join(context.dataDir, 'backups', 'contas'))).toHaveLength(1);

    const again = await signIn(context);
    expect(again.account.id).not.toBe(ana.account.id);
    expect((await again.api.get('/api/sync')).body.data).toEqual([]);
  });

  test('works without any data and with a damaged database', async () => {
    expect((await removeAccount(ana.api)).status).toBe(200);
    fs.mkdirSync(path.dirname(bia.db.file), { recursive: true });
    fs.writeFileSync(bia.db.file, 'não é um banco'.repeat(100));
    expect((await removeAccount(bia.api, 'bia@example.com')).status).toBe(200);
    expect(existing(bia.account.id)).toEqual([]);
  });

  test('simultaneous requests of the same account never bring the folder back', async () => {
    const tablet = await signIn(context);
    for (let i = 0; i < 3; i++) await sync(bia.api);
    // Sem nenhum acesso antes: a exclusão também cruza com a primeira abertura do banco.
    const requests = Array.from({ length: 40 }, (_, i) => (i === 15 || i === 25 ? removeAccount(i === 15 ? ana.api : tablet.api) : sync(i % 2 ? ana.api : tablet.api)));
    const statuses = (await Promise.all(requests)).map(res => res.status);
    expect(statuses.every(status => status === 200 || status === 401)).toBe(true);
    expect(statuses).toContain(200);
    expect(existing(ana.account.id)).toEqual([]);
    expect(await accountsQuery('SELECT id FROM accounts')).toEqual([{ id: bia.account.id }]);
    expect((await bia.api.get('/api/sync')).body.data).toHaveLength(3);
  });

  test('waits for the write in course and refuses the ones already past the session', async () => {
    const { removePerson, personDb } = context.database;
    let finish;
    let started;
    const inCourse = new Promise(resolve => { started = resolve; });
    const writing = ana.db.write(async db => {
      started();
      await new Promise(resolve => { finish = resolve; });
      await run(db, "INSERT INTO medications (name) VALUES ('Última')");
      expect(existing(ana.account.id)).toHaveLength(2);
      return 'gravou';
    });
    await inCourse;
    const queued = ana.db.write(async () => 'não deve rodar');
    const afterwards = jest.fn(async () => { expect(existing(ana.account.id)).toEqual([]); });
    const removing = removePerson(ana.account.id, afterwards);
    const late = ana.db.read(async () => 'não deve rodar');
    const refused = [queued, late].map(promise => expect(promise).rejects.toMatchObject({ status: 401, code: 'unauthorized' }));
    expect(removePerson(ana.account.id, afterwards)).toBe(removing);
    finish();
    expect(await writing).toBe('gravou');
    await removing;
    await Promise.all(refused);
    expect(afterwards).toHaveBeenCalledTimes(1);
    await expect(personDb(ana.account.id).getDb()).rejects.toMatchObject({ status: 401 });
    expect(existing(ana.account.id)).toEqual([]);
    await context.database.closeAll();
  });

  test('a failure answers 500 and can be repeated', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await sync(ana.api);
    jest.spyOn(fs.promises, 'rm').mockRejectedValueOnce(new Error('disco com defeito'));
    expect((await removeAccount(ana.api)).status).toBe(500);
    expect((await ana.api.get('/api/sync')).body.data).toHaveLength(1);
    expect((await removeAccount(ana.api)).status).toBe(200);
    expect(existing(ana.account.id)).toEqual([]);
  });

  test('never accepts a path in place of the id', () => {
    for (const id of ['..', '', undefined, `${ana.account.id}/..`]) {
      expect(() => context.database.removePerson(id, async () => {})).toThrow('inválido');
    }
  });
});
