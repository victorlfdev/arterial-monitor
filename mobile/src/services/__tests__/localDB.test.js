const { openDevice, DatabaseSync } = require('./support/device');

const LEGACY_FULL = `CREATE TABLE readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER UNIQUE, systolic INTEGER NOT NULL, diastolic INTEGER NOT NULL,
  heart_rate INTEGER, medication_used INTEGER DEFAULT 0, medication_name TEXT, symptoms TEXT, notes TEXT, arm TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, synced_at TEXT, client_id TEXT, deleted_at TEXT)`;

describe('migração', () => {
  test('banco novo nasce na versão atual e reabrir não refaz nada', async () => {
    const device = openDevice();
    await device.local.saveReading({ systolic: 120, diastolic: 80 });
    expect(device.database.prepare('PRAGMA user_version').get().user_version).toBe(5);
    const again = openDevice(device.database);
    expect(await again.local.getAllReadings()).toHaveLength(1);
  });

  test('primeira versão, sem server_id, client_id nem arm', async () => {
    const database = new DatabaseSync(':memory:');
    database.exec(`CREATE TABLE readings (id INTEGER PRIMARY KEY, systolic INTEGER, diastolic INTEGER, created_at TEXT);
      INSERT INTO readings VALUES (41, 120, 80, '2025-01-01T12:00:00Z'), (42, 130, 85, '2025-01-02 09:30:00')`);
    const { local, rows } = openDevice(database);
    expect(await local.getAllReadings()).toEqual([
      expect.objectContaining({ id: 42, systolic: 130, created_at: '2025-01-02T09:30:00.000Z', medication_used: null, arm: null }),
      expect.objectContaining({ id: 41, systolic: 120, created_at: '2025-01-01T12:00:00.000Z' }),
    ]);
    expect(new Set(rows().map(row => row.client_id)).size).toBe(2);
    expect(rows().every(row => row.synced_at === null)).toBe(true);
  });

  test('sem arm e sem client_id preserva valores 0/1, vínculo e textos sem entidades HTML', async () => {
    const database = new DatabaseSync(':memory:');
    database.exec(`CREATE TABLE readings (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER UNIQUE, systolic INTEGER NOT NULL,
      diastolic INTEGER NOT NULL, heart_rate INTEGER, medication_used INTEGER DEFAULT 0, medication_name TEXT, symptoms TEXT,
      notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, synced_at TEXT);
      INSERT INTO readings VALUES
      (1, 900, 120, 80, 70, 1, 'A &amp; B', 'dor &quot;leve&quot;', '&amp;amp;lt;b&amp;amp;gt; d&#x27;água', '2025-01-01T10:00:00.000Z', '2025-01-01T10:00:00.000Z', '2025-01-01T10:00:01.000Z'),
      (2, NULL, 125, 82, NULL, 0, NULL, '', NULL, '2025-01-02T10:00:00.000Z', '2025-01-02T10:00:00.000Z', NULL);`);
    const { local } = openDevice(database);
    expect(await local.getReading(1)).toMatchObject({
      server_id: 900, medication_used: 1, medication_name: 'A & B', symptoms: 'dor "leve"', notes: "<b> d'água", synced_at: '2025-01-01T10:00:01.000Z',
    });
    expect(await local.getReading(2)).toMatchObject({ medication_used: 0, symptoms: null, synced_at: null });
  });

  test('client_id repetido ou vazio vira único, e exclusões pendentes continuam pendentes', async () => {
    const database = new DatabaseSync(':memory:');
    database.exec(`${LEGACY_FULL};
      INSERT INTO readings (id, systolic, diastolic, created_at, updated_at, client_id, deleted_at) VALUES
      (1, 120, 80, '2025-01-01', '2025-01-01', 'abc', NULL), (2, 121, 80, '2025-01-01', '2025-01-01', 'abc', NULL),
      (3, 122, 80, '2025-01-01', '2025-01-01', '', NULL), (4, 123, 80, '2025-01-01', '2025-01-01', 'x', '2025-02-01')`);
    const { local, rows } = openDevice(database);
    expect(await local.getAllReadings()).toHaveLength(3);
    expect(rows()[0].client_id).toBe('abc');
    expect(new Set(rows().map(row => row.client_id)).size).toBe(4);
    expect(rows()[3].deleted_at).toBe('2025-02-01');
    expect(() => database.exec("INSERT INTO readings (systolic, diastolic, created_at, updated_at, client_id) VALUES (1,1,'','','abc')")).toThrow(/UNIQUE/);
  });

  test('recupera a cópia deixada por uma migração antiga interrompida', async () => {
    const database = new DatabaseSync(':memory:');
    database.exec("CREATE TABLE readings_backup AS SELECT 7 AS id, 120 AS systolic, 80 AS diastolic, '2025-01-01T12:00:00Z' AS created_at");
    const { local } = openDevice(database);
    expect(await local.getAllReadings()).toEqual([expect.objectContaining({ id: 7, systolic: 120 })]);
  });

  test('falha no meio desfaz tudo, e a próxima abertura conclui', async () => {
    const database = new DatabaseSync(':memory:');
    database.exec(`${LEGACY_FULL}; INSERT INTO readings (id, systolic, diastolic, created_at, updated_at) VALUES (42, 120, 80, '2025-01-01', '2025-01-01')`);
    const device = openDevice(database);
    const run = device.adapter.runAsync;
    device.adapter.runAsync = async () => { throw new Error('disk full'); };
    await expect(device.local.getAllReadings()).rejects.toThrow('disk full');
    expect(database.prepare('SELECT id FROM readings').all()).toHaveLength(1);
    expect(database.prepare('PRAGMA user_version').get().user_version).toBe(0);
    device.adapter.runAsync = run;
    expect(await device.local.getAllReadings()).toHaveLength(1);
  });

  test('chamadas simultâneas abrem uma única conexão', async () => {
    const { local } = openDevice();
    await Promise.all([local.getAllReadings(), local.getPendingCount(), local.getReminders()]);
    expect(require('expo-sqlite').openDatabaseAsync).toHaveBeenCalledTimes(1);
  });
});

describe('medições', () => {
  test('edição parcial preserva os demais campos, a hora e o vínculo', async () => {
    const { local, rows } = openDevice();
    const { id, created_at } = await local.saveReading({ systolic: 120, diastolic: 80, notes: 'preservar', medication_used: 1, created_at: '2025-01-01T08:00:00Z' });
    await local.saveReading({ id, systolic: 125, diastolic: 80, notes: undefined });
    expect(rows()[0]).toMatchObject({ systolic: 125, notes: 'preservar', medication_used: 1, created_at });
  });

  test('medication_used não informado fica NULL, diferente de "não"', async () => {
    const { local } = openDevice();
    expect((await local.saveReading({ systolic: 120, diastolic: 80 })).medication_used).toBeNull();
    expect((await local.saveReading({ systolic: 120, diastolic: 80, medication_used: 0 })).medication_used).toBe(0);
  });

  test('valores inválidos nunca entram no banco', async () => {
    const { local } = openDevice();
    for (const systolic of [NaN, null, '120', 120.5, 700, 70]) {
      await expect(local.saveReading({ systolic, diastolic: 80 })).rejects.toThrow(/sistólica/);
    }
    await expect(local.saveReading({ systolic: 120, diastolic: 80, created_at: 'ontem' })).rejects.toThrow(/Data/);
    await expect(local.saveReading({ systolic: 120, diastolic: 80, created_at: '2999-01-01T00:00:00Z' })).rejects.toThrow(/futuro/);
    await expect(local.saveReading({ id: 99, systolic: 120, diastolic: 80 })).rejects.toThrow('Medição não encontrada.');
    expect(await local.getAllReadings()).toEqual([]);
  });

  test('gravação simultânea a uma transação que falha não é desfeita junto', async () => {
    const { local, adapter } = openDevice();
    await local.getAllReadings();
    const run = adapter.runAsync;
    adapter.runAsync = async (sql, params) => {
      if (params?.includes(131)) throw new Error('disk full');
      return run(sql, params);
    };
    const results = await Promise.allSettled([
      local.saveReading({ systolic: 131, diastolic: 80 }), local.saveReading({ systolic: 120, diastolic: 80 }),
    ]);
    expect(results.map(result => result.status)).toEqual(['rejected', 'fulfilled']);
    expect(await local.getAllReadings()).toEqual([expect.objectContaining({ systolic: 120 })]);
  });
});

test('remédios funcionam sem rede, sem repetir por maiúsculas, com "Outro" no fim', async () => {
  const { local } = openDevice();
  await local.addMedicationName('  losartana ');
  await local.addMedicationName('Ácido  acetilsalicílico');
  const names = await local.getMedicationNames();
  expect(names[0]).toBe('Ácido acetilsalicílico');
  expect(names.filter(name => /losartana/i.test(name))).toHaveLength(1);
  expect(names.at(-1)).toBe('Outro');
  await expect(local.addMedicationName('  ')).rejects.toThrow('Digite o nome do remédio.');
  await local.cacheMedications(['Outro', 'Captopril']);
  expect(await local.getMedicationNames()).toEqual(expect.arrayContaining(['Ácido acetilsalicílico', 'Captopril']));
});

test('doses, semanas e pausas são por dia', async () => {
  const { local } = openDevice();
  const { id } = await local.saveReminder({ name: 'Losartana', hour: 8, minute: 0, enabled: true });
  await local.markDose(id, 'taken', new Date(2026, 0, 1, 12));
  expect((await local.getDoses(new Date(2026, 0, 1, 12)))[0].takenAt).toEqual(expect.any(String));
  expect((await local.getDoses(new Date(2026, 0, 2, 12)))[0].takenAt).toBeNull();
  await local.markDose(id, 'taken', new Date(2026, 0, 2, 12));
  await local.markDose(id, null, new Date(2026, 0, 2, 12));
  await local.deleteReminder(id);
  expect(await local.getDosesTaken()).toBe(1);
  await expect(local.markDose(99, 'taken', new Date(2026, 0, 1, 12))).rejects.toThrow('Lembrete não encontrado.');
  await expect(local.saveReminder({ name: 'X', hour: 24, minute: 0, enabled: true })).rejects.toThrow('Horário');
  await local.setStreakPause('2026-01-01', true);
  expect(await local.getStreakPauses()).toEqual(['2026-01-01']);
  await local.setStreakPause('2026-01-01', false);
  expect(await local.getStreakPauses()).toEqual([]);
});

test('a dose da noite tomada depois da meia-noite conta para o dia do horário dela', async () => {
  const { local } = openDevice();
  const night = await local.saveReminder({ name: 'Losartana', hour: 23, minute: 0, enabled: true });
  const late = await local.saveReminder({ name: 'Outro', hour: 0, minute: 30, enabled: true });
  const taken = async (...when) => Object.fromEntries((await local.getDoses(new Date(2026, 11, ...when))).map(dose => [dose.name, !!dose.takenAt]));
  await local.markDose(night.id, 'taken', new Date(2026, 11, 23, 0, 10));
  expect(await taken(22, 23, 30)).toMatchObject({ Losartana: true });
  expect(await taken(23, 22)).toMatchObject({ Losartana: false });
  await local.markDose(late.id, 'taken', new Date(2026, 11, 22, 23, 50));
  expect(await taken(23, 1)).toMatchObject({ Outro: true });
  expect(await taken(23, 21)).toMatchObject({ Outro: false });
});

test('uma medição antiga gravada como texto não impede o banco de abrir', async () => {
  const database = new DatabaseSync(':memory:');
  database.exec(`CREATE TABLE readings (id INTEGER PRIMARY KEY, systolic INTEGER NOT NULL, diastolic INTEGER NOT NULL, created_at TEXT, updated_at TEXT);
    INSERT INTO readings VALUES (1, 120, 80, '2025-01-01 10:00:00', '2025-01-01 10:00:00'), (2, '130mmHg', 85, '2025-01-02 10:00:00', '2025-01-02 10:00:00')`);
  expect((await openDevice(database).local.getAllReadings()).map(item => item.systolic)).toEqual([130, 120]);
});

describe('plano dos lembretes', () => {
  const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute); // 21/12/2026 é segunda
  const input = (plan, extra) => ({ name: 'Losartana', hour: 8, minute: 0, enabled: true, ...extra, ...(plan ? { plan } : {}) });

  test('novo: padrão com alarme, e vale a partir de hoje ou de amanhã', async () => {
    const { local } = openDevice();
    const early = await local.saveReminder(input({ dose: ' 1  comprimido ' }), at(21, 7));
    expect(early).toMatchObject({
      key: expect.any(String), plan: { dose: '1 comprimido', weekdays: 127, since: '2026-12-21', endsOn: null, alarm: true, stock: null, stockAt: null, units: 1, everyDays: null, cycleStart: null },
    });
    const late = await local.saveReminder(input(), at(21, 15));
    expect(late.plan.since).toBe('2026-12-22');
    expect(await local.getReminder(late.id)).toEqual(late);
    // Tomou hoje mesmo assim: hoje passa a valer.
    await local.markDose(late.id, 'taken', at(21, 15));
    expect((await local.getReminder(late.id)).plan.since).toBe('2026-12-21');
  });

  test('since recomeça ao mudar os dias, religar ou reabrir um tratamento terminado, e só então', async () => {
    const { local } = openDevice();
    const { id } = await local.saveReminder(input({ endsOn: '2026-12-10' }), at(1, 7));
    const since = async (change, now) => (await local.saveReminder({ id, ...change }, now)).plan.since;
    expect(await since({ name: 'Outra', hour: 9, plan: { dose: 'meio', alarm: false } }, at(5, 7))).toBe('2026-12-01');
    expect(await since({ plan: { weekdays: 62 } }, at(6, 7))).toBe('2026-12-06');
    expect(await since({ enabled: false }, at(7, 7))).toBe('2026-12-06');
    expect(await since({ enabled: true }, at(8, 7))).toBe('2026-12-08');
    expect(await since({ plan: { endsOn: null } }, at(20, 7))).toBe('2026-12-20');
  });

  test('a lista de hoje segue os dias da semana e o último dia; a de todos não', async () => {
    const { local } = openDevice();
    await local.saveReminder(input({ weekdays: 0b10, endsOn: '2026-12-28' }), at(1, 7));
    const today = async (...now) => (await local.getDoses(at(...now))).length;
    expect([await today(21, 12), await today(22, 2), await today(22, 12), await today(28, 12)]).toEqual([1, 1, 0, 1]);
    expect([await today(29, 12), (await local.getReminders()).length]).toEqual([0, 1]);
  });

  test('estoque: desconta as marcadas desde a contagem, e mudar a quantidade por dose não refaz o passado', async () => {
    const { local } = openDevice();
    const { id } = await local.saveReminder(input({ stock: 30, units: 2 }), at(21, 7));
    const left = async (...now) => (await local.getDoses(at(...now)))[0].left;
    await local.markDose(id, 'taken', at(21, 8));
    await local.markDose(id, 'taken', at(22, 8));
    await local.markDose(id, 'skipped', at(23, 8));
    expect(await left(23, 9)).toBe(26);
    expect((await local.saveReminder({ id, plan: { units: 1 } }, at(23, 9))).plan).toMatchObject({ stock: 26, units: 1 });
    await local.markDose(id, 'taken', at(24, 8));
    expect(await left(24, 9)).toBe(25);
    await local.saveReminder({ id, plan: { stock: 26 } }, at(24, 10)); // comprou mais: recomeça agora
    expect(await left(24, 11)).toBe(26);
    expect((await local.saveReminder({ id, plan: { stock: null } }, at(24, 12))).plan).toMatchObject({ stock: null, stockAt: null });
    expect(await left(24, 13)).toBeNull();
  });

  test('valores impossíveis são recusados em português e nada muda', async () => {
    const { local } = openDevice();
    for (const [plan, message] of [
      [{ weekdays: 0 }, 'dia da semana'], [{ endsOn: '2026-02-30' }, 'último dia'], [{ units: 0 }, 'por dose'], [{ stock: 1.5 }, 'que você tem'],
      [{ dose: 'x'.repeat(61) }, '60 caracteres'],
    ]) await expect(local.saveReminder(input(plan))).rejects.toThrow(message);
    expect(await local.getReminders()).toEqual([]);
  });

  test('tomada e pulada se excluem; repetir mantém a hora; desfazer limpa as duas', async () => {
    const { local } = openDevice();
    const { id, key } = await local.saveReminder(input(), at(21, 7));
    const now = async () => (await local.getDoses(at(21, 12)))[0];
    await local.markDose(id, 'skipped', at(21, 9), ' Enjoo ');
    expect(await now()).toMatchObject({ takenAt: null, skippedAt: at(21, 9).toISOString(), skipReason: 'Enjoo' });
    await local.markDose(id, 'taken', at(21, 10));
    await local.markDose(id, 'taken', at(21, 11));
    expect(await now()).toMatchObject({ takenAt: at(21, 10).toISOString(), skippedAt: null, skipReason: null });
    expect(await local.getDoseMarks()).toEqual([{ reminderKey: key, day: '2026-12-21', name: 'Losartana', status: 'taken', at: at(21, 10).toISOString(), reason: null }]);
    await local.markDose(id, null, at(21, 12));
    expect([await local.getDoseMarks(), await local.getDosesTaken()]).toEqual([[], 0]);
    await expect(local.markDose(id, 'skipped', at(21, 12), 'x'.repeat(201))).rejects.toThrow('200 caracteres');
  });

  test('os dados da pessoa: só o informado muda', async () => {
    const { local } = openDevice();
    expect(await local.getAbout()).toEqual({ birthDate: null, purpose: null, pregnant: null, sex: null });
    await local.setAbout({ birthDate: '1990-05-04', pregnant: false });
    await local.setAbout({ purpose: 'pressure', birthDate: undefined });
    expect(await local.getAbout()).toEqual({ birthDate: '1990-05-04', purpose: 'pressure', pregnant: false, sex: null });
    await local.setAbout({ sex: 'female' });
    await local.setAbout({ pregnant: true });
    expect(await local.getAbout()).toEqual({ birthDate: '1990-05-04', purpose: 'pressure', pregnant: true, sex: 'female' });
  });
});
