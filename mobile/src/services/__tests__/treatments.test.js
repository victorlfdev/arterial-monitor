// Um remédio com vários horários, estoque compartilhado e correção de doses, com o banco real.
const { openDevice } = require('./support/device');

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute); // 21/12/2026 é segunda
const time = (hour, extra) => ({ hour, minute: 0, ...extra });
const create = (local, input, now = at(21, 7)) => local.saveTreatment({ reminders: [], name: 'Amoxicilina', times: [time(8), time(20)], ...input }, now);
const plansOf = async local => (await local.getReminders()).map(({ hour, plan }) => ({ hour, ...plan }));
const idsOf = async local => (await local.getReminders()).map(({ id }) => id);

describe('gravar o tratamento', () => {
  test('de 8 em 8 horas por 7 dias, começando à tarde: 21 doses em um grupo só', async () => {
    const { local } = openDevice();
    const { groupReminders } = require('../../lib/treatments');
    await create(local, { times: [time(7), time(15), time(23)], days: 7, plan: { dose: '1 cápsula', stock: 21 } }, at(21, 14));
    const reminders = await local.getReminders();
    expect(reminders.map(({ hour, enabled, plan }) => [hour, enabled, plan.since, plan.endsOn, plan.stock])).toEqual([
      [7, true, '2026-12-22', '2026-12-28', 21], [15, true, '2026-12-21', '2026-12-27', null], [23, true, '2026-12-21', '2026-12-27', null],
    ]);
    expect(groupReminders(reminders)).toHaveLength(1);
    let doses = 0;
    // A cada dia, marca as que aparecem; a contagem do estoque acompanha até a última.
    for (let day = 21; day <= 30; day++) {
      for (const dose of await local.getDoses(at(day, 23, 30))) {
        if (dose.plan.since > `2026-12-${day}`) continue;
        await local.markDose(dose.id, 'taken', at(day, 23, 30));
        doses++;
      }
    }
    expect([doses, (await local.getPastDoses(at(28, 12)))[0].left]).toEqual([21, 0]);
  });

  test('acrescenta copiando o plano, muda e tira horários de uma vez; o que não foi dito fica', async () => {
    const { local } = openDevice();
    await create(local, { plan: { dose: 'meio', everyDays: 3, cycleStart: '2026-12-20', endsOn: '2027-01-10', alarm: false } }, at(1, 7));
    const [first] = await idsOf(local);
    await local.saveTreatment({ reminders: await idsOf(local), times: [{ id: first, hour: 9, minute: 30 }, time(16)] }, at(21, 12));
    const reminders = await local.getReminders();
    expect(reminders.map(({ id, hour, minute, name }) => [id === first, hour, minute, name])).toEqual([[true, 9, 30, 'Amoxicilina'], [false, 16, 0, 'Amoxicilina']]);
    expect(reminders.map(({ plan }) => plan)).toEqual([
      expect.objectContaining({ dose: 'meio', everyDays: 3, cycleStart: '2026-12-20', endsOn: '2027-01-10', alarm: false, since: '2026-12-20' }),
      expect.objectContaining({ dose: 'meio', everyDays: 3, cycleStart: '2026-12-20', endsOn: '2027-01-10', alarm: false, since: '2026-12-21' }),
    ]);
    await local.saveTreatment({ reminders: await idsOf(local), name: 'Outro', enabled: false }, at(21, 13));
    expect((await local.getReminders()).map(({ name, enabled, hour }) => [name, enabled, hour])).toEqual([['Outro', false, 9], ['Outro', false, 16]]);
  });

  test('mudar o ciclo recomeça o esquema; um que começa depois só vale de lá', async () => {
    const { local } = openDevice();
    await create(local, {}, at(1, 7));
    const save = async (plan, now) => { await local.saveTreatment({ reminders: await idsOf(local), plan }, now); return (await plansOf(local)).map(({ since }) => since); };
    expect(await save({ everyDays: 2, cycleStart: '2026-12-10', weekdays: 1 }, at(10, 12))).toEqual(['2026-12-11', '2026-12-10']);
    expect((await plansOf(local))[0].weekdays).toBe(127);
    expect(await save({ dose: 'meio' }, at(12, 7))).toEqual(['2026-12-11', '2026-12-10']);
    expect(await save({ cycleStart: '2026-12-20' }, at(12, 7))).toEqual(['2026-12-20', '2026-12-20']);
    expect(await save({ everyDays: null, cycleStart: null }, at(13, 7))).toEqual(['2026-12-13', '2026-12-13']);
    // Já tomou a de hoje: hoje continua valendo.
    await local.markDose((await idsOf(local))[0], 'taken', at(14, 9));
    expect(await save({ everyDays: 3, cycleStart: '2026-12-14' }, at(14, 12))).toEqual(['2026-12-14', '2026-12-14']);
  });

  test('a lista de hoje segue o ciclo, inclusive de madrugada', async () => {
    const { local } = openDevice();
    await create(local, { times: [time(1), time(23)], plan: { everyDays: 2, cycleStart: '2026-12-21' } }, at(20, 12));
    const hours = async (...now) => (await local.getDoses(at(...now))).map(({ hour }) => hour);
    expect([await hours(21, 12), await hours(21, 21), await hours(22, 3, 59), await hours(22, 4)]).toEqual([[1, 23], [23], [23], []]);
    expect([await hours(22, 21), await hours(23, 2)]).toEqual([[1], [1]]);
  });

  test('recusa em português, e nada muda, nem os horários que estavam certos', async () => {
    const { local } = openDevice();
    await create(local);
    const before = await local.getReminders();
    const reminders = before.map(({ id }) => id);
    for (const [input, message] of [
      [{ reminders: [], times: undefined }, 'pelo menos um horário'], [{ reminders: [], name: ' ' }, 'Digite o nome'], [{ times: [time(8), time(8)] }, 'dois horários iguais'],
      [{ times: [time(8), time(24)] }, 'Horário de lembrete inválido'], [{ times: [time(8, { id: 99 })] }, 'Lembrete não encontrado'], [{ reminders: [1, 99] }, 'em outro aparelho'],
      [{ times: [time(9), time(10)], plan: { everyDays: 1, cycleStart: '2026-12-21' } }, 'de 2 a 90'], [{ plan: { everyDays: 3 } }, 'primeira dose'],
      [{ days: 0 }, 'duração'], [{ name: 'Mudou', times: [{ ...time(9), id: reminders[0] }, time(10)], plan: { units: 99 } }, 'por dose'],
    ]) await expect(local.saveTreatment({ name: 'X', times: [time(9)], reminders, ...input }, at(21, 7))).rejects.toThrow(message);
    expect(await local.getReminders()).toEqual(before);
  });
});

describe('estoque do tratamento', () => {
  const left = async (local, now = at(24, 12)) => [...new Set((await local.getDoses(now)).map(dose => dose.left))];

  test('fica em um só horário, e as doses de todos descontam', async () => {
    const { local } = openDevice();
    await create(local, { plan: { stock: 30, units: 2 } });
    const [a, b] = await idsOf(local);
    await local.markDose(a, 'taken', at(21, 8));
    await local.markDose(b, 'taken', at(21, 20));
    expect([await left(local), (await plansOf(local)).map(({ stock }) => stock)]).toEqual([[26], [30, null]]);
    // Um horário novo entra na mesma conta.
    await local.saveTreatment({ reminders: [a, b], times: [time(8, { id: a }), time(14), time(20, { id: b })] }, at(22, 7));
    await local.markDose((await idsOf(local))[1], 'taken', at(22, 14));
    expect(await left(local)).toEqual([24]);
    // Outra quantidade por dose vale daqui para a frente.
    await local.saveTreatment({ reminders: await idsOf(local), plan: { units: 1 } }, at(22, 15));
    await local.markDose(b, 'taken', at(22, 20));
    expect(await left(local)).toEqual([23]);
    await local.saveTreatment({ reminders: await idsOf(local), plan: { stock: null } }, at(23, 7));
    expect(await left(local)).toEqual([null]);
  });

  test('um por horário, como o app antigo gravava: soma certa, e contar de novo deixa um só', async () => {
    const { local } = openDevice();
    for (const [hour, stock] of [[8, 10], [20, 5]]) await local.saveReminder({ name: 'Losartana', hour, minute: 0, enabled: true, plan: { stock } }, at(20, 7));
    const [a, b] = await idsOf(local);
    await local.markDose(a, 'taken', at(20, 8));
    await local.markDose(b, 'taken', at(20, 20));
    await local.markDose(b, 'taken', at(21, 20));
    expect(await left(local)).toEqual([12]);
    await local.saveTreatment({ reminders: [a, b], plan: { stock: 40 } }, at(22, 7));
    expect([await left(local), (await plansOf(local)).map(({ stock }) => stock)]).toEqual([[40], [40, null]]);
  });

  test.each([['que guarda o estoque', 0], ['que não guarda', 1]])('tirar o horário %s não perde nem devolve comprimidos', async (_, gone) => {
    for (const remove of [
      (local, ids) => local.saveTreatment({ reminders: ids, times: [time(gone ? 8 : 20, { id: ids[1 - gone] })] }, at(23, 7)),
      (local, ids) => local.deleteReminders([ids[gone]], at(23, 7)),
    ]) {
      const { local } = openDevice();
      await create(local, { plan: { stock: 30 } });
      const ids = await idsOf(local);
      for (const id of ids) await local.markDose(id, 'taken', at(21, 21));
      await remove(local, ids);
      expect(await plansOf(local)).toEqual([expect.objectContaining({ stock: 28, stockAt: at(23, 7).toISOString() })]);
      await local.markDose(ids[1 - gone], 'taken', at(23, 21));
      expect(await left(local)).toEqual([27]);
      await local.deleteReminders(ids);
      expect(await local.getReminders()).toEqual([]);
    }
  });
});

describe('desfazer', () => {
  test('volta exatamente como era, com ids e keys, e sem exclusões para enviar', async () => {
    const { local, database } = openDevice();
    await create(local, { times: [time(8), time(14), time(20)], plan: { stock: 30, everyDays: 3, cycleStart: '2026-12-21' } });
    // Um lembrete antigo, sem plano, também volta sem plano.
    const old = database.prepare("INSERT INTO medication_reminders (name, hour, minute, enabled, key) VALUES ('Antigo', 9, 0, 1, '33333333-3333-4333-8333-333333333333')").run();
    const dump = () => ['medication_reminders', 'reminder_plans', 'reminder_cycles', 'item_base'].map(table => database.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all().map(row => ({ ...row })));
    const [before, pending] = [dump(), await local.getPendingCount()];
    const ids = (await local.getReminders()).filter(({ name }) => name !== 'Antigo').map(({ id }) => id);
    await (await local.saveTreatment({ reminders: ids, name: 'Outro', times: [time(9, { id: ids[1] })], plan: { everyDays: null, cycleStart: null } }, at(22, 7)))();
    expect(dump()).toEqual(before);
    await (await local.saveTreatment({ reminders: [Number(old.lastInsertRowid)], plan: { dose: 'meio' } }))();
    expect([dump().slice(0, 3), await local.getPendingCount()]).toEqual([before.slice(0, 3), pending]);
    // O plano criado e desfeito pode ter subido no meio: a exclusão dele é a única coisa a mais.
    expect(dump()[3]).toEqual([expect.objectContaining({ kind: 'plan', data: '' })]);
    await (await create(local, { name: 'Novo' }))();
    expect(await local.getReminders()).toHaveLength(4);
  });
});

describe('corrigir doses', () => {
  const setup = async (input, now = at(10, 7)) => {
    const { local } = openDevice();
    await create(local, { times: [time(8)], ...input }, now);
    const [id] = await idsOf(local);
    return { local, id, marks: async () => (await local.getDoseMarks()).map(mark => [mark.day.slice(-2), mark.status, mark.at]) };
  };

  test('a hora: marcar de novo com a hora muda; sem ela, não', async () => {
    const { local, id, marks } = await setup();
    await local.markDose(id, 'taken', at(21, 12));
    await local.markDose(id, 'taken', at(21, 13), null, { at: at(21, 8, 10) });
    await local.markDose(id, 'taken', at(21, 14));
    expect(await marks()).toEqual([['21', 'taken', at(21, 8, 10).toISOString()]]);
    const mark = (when, now = at(21, 14)) => local.markDose(id, 'taken', now, null, { at: when });
    await expect(mark(at(21, 14, 1))).rejects.toThrow('futuro');
    await expect(mark(at(20, 7, 59))).rejects.toThrow('longe demais');
    await expect(mark(new Date(NaN))).rejects.toThrow('inválida');
    await expect(local.markDose(id, 'taken', at(25, 7), null, { day: '2026-12-21', at: at(23, 8, 1) })).rejects.toThrow('longe demais');
    expect(await marks()).toEqual([['21', 'taken', at(21, 8, 10).toISOString()]]);
  });

  test('outro dia: até 7 atrás, só o previsto ou já marcado; sem a hora, vale a do horário', async () => {
    const { local, id, marks } = await setup({ plan: { everyDays: 2, cycleStart: '2026-12-10' } });
    const mark = (day, status = 'taken', when = {}) => local.markDose(id, status, at(21, 12), 'Enjoo', { day: `2026-12-${day}`, ...when });
    await mark(20);
    await mark(18, 'skipped');
    await mark(16, 'taken', { at: at(16, 9) });
    expect(await marks()).toEqual([['16', 'taken', at(16, 9).toISOString()], ['18', 'skipped', at(21, 12).toISOString()], ['20', 'taken', at(20, 8).toISOString()]]);
    await mark(18);
    await mark(20, null);
    expect((await marks()).map(([day, status]) => [day, status])).toEqual([['16', 'taken'], ['18', 'taken']]);
    await expect(mark(19)).rejects.toThrow('não estava previsto');
    for (const day of ['12', '22', '40']) await expect(mark(day)).rejects.toThrow('últimos 7 dias');
    // Os dias mudaram depois de marcar: a marca antiga ainda pode ser corrigida; as outras de antes, não.
    await local.saveReminder({ id, plan: { everyDays: null, cycleStart: null } }, at(21, 7));
    await mark(18, null);
    expect((await marks()).map(([day]) => day)).toEqual(['16']);
    await expect(mark(20)).rejects.toThrow('não estava previsto');
  });

  test('a de hoje, cadastrada depois da hora, traz o começo para hoje', async () => {
    const { local, id } = await setup({}, at(21, 15));
    await local.markDose(id, 'taken', at(21, 15), null, { day: '2026-12-21', at: at(21, 9) });
    expect((await plansOf(local))[0].since).toBe('2026-12-21');
  });

  test('o estoque acompanha a hora em que tomou, não a de quando marcou', async () => {
    const { local, id } = await setup({ plan: { stock: 10 } }, at(20, 12));
    const left = async () => (await local.getDoses(at(23, 12)))[0].left;
    await local.markDose(id, 'taken', at(23, 12), null, { day: '2026-12-21' });
    expect(await left()).toBe(9);
    await local.saveTreatment({ reminders: [id], plan: { stock: 9 } }, at(22, 12));
    expect(await left()).toBe(9); // Contou depois de tomar.
    await local.markDose(id, 'taken', at(23, 12), null, { day: '2026-12-22' });
    expect(await left()).toBe(9);
    await local.markDose(id, 'taken', at(23, 12), null, { day: '2026-12-22', at: at(22, 13) });
    expect(await left()).toBe(8);
  });

  test('a da 1h, cadastrada à 1h30, também traz o começo para hoje, no app e no alarme', async () => {
    const { local } = openDevice();
    await create(local, { times: [time(1)] }, at(25, 1, 30));
    const [{ id, key, plan }] = await local.getReminders();
    const since = async () => (await local.getReminders())[0].plan.since;
    expect(plan.since).toBe('2026-12-26');
    await local.markDose(id, 'taken', at(25, 1, 35));
    expect(await since()).toBe('2026-12-25');

    await local.deleteReminders([id]);
    await create(local, { times: [time(1)] }, at(25, 1, 30));
    const [again] = await local.getReminders();
    expect([again.key === key, again.plan.since]).toEqual([false, '2026-12-26']);
    const action = { seq: 1, owner: '11111111-1111-4111-8111-111111111111', id: again.key, day: '2026-12-25', at: at(25, 1, 35).toISOString() };
    expect((await local.applyDoseActions([action])).changed).toBe(true);
    expect(await since()).toBe('2026-12-25');
  });

  test('o alarme não desfaz uma correção feita no app', async () => {
    const { local, id } = await setup();
    const [{ key }] = await local.getReminders();
    await local.markDose(id, 'taken', at(21, 12), null, { day: '2026-12-20', at: at(20, 9) });
    await local.markDose(id, 'skipped', at(21, 12), null, { day: '2026-12-19' });
    const action = (seq, day) => ({ seq, owner: '11111111-1111-4111-8111-111111111111', id: key, day: `2026-12-${day}`, at: at(day, 8).toISOString() });
    expect(await local.applyDoseActions([action(1, 20), action(2, 19)])).toEqual({ changed: false, settledUpTo: 2 });
  });

  test('a lista: do mais recente ao mais antigo, sem o que não chegou nem o que não era previsto', async () => {
    const { local } = openDevice();
    await create(local, { times: [time(1), time(8), time(23)] }, at(19, 7));
    const ids = await idsOf(local);
    const list = async (...now) => (await local.getPastDoses(at(...now))).map(({ day, hour }) => `${day.slice(-2)} ${hour}`);
    expect(await list(21, 12)).toEqual(['21 8', '21 1', '20 23', '20 8', '20 1', '19 23', '19 8']);
    // De madrugada, até 4h, a das 23h ainda é a de ontem.
    expect(await list(20, 0, 30)).toEqual(['19 23', '19 8']);
    await local.markDose(ids[2], 'taken', at(20, 0, 30), null, { day: '2026-12-19' });
    await local.markDose(ids[2], 'taken', at(20, 2));
    expect((await local.getDoseMarks()).map(mark => [mark.day, mark.at])).toEqual([['2026-12-19', at(20, 0, 30).toISOString()]]);
    // Às 21h, a de 1h de amanhã já pode ser marcada; a de hoje vira correção.
    await local.markDose(ids[0], 'taken', at(20, 21));
    await local.markDose(ids[0], 'taken', at(20, 21), null, { day: '2026-12-20' });
    expect((await local.getDoseMarks()).filter(mark => mark.reminderKey !== undefined).map(mark => [mark.day.slice(-2), mark.at])).toEqual(expect.arrayContaining([
      ['21', at(20, 21).toISOString()], ['20', at(20, 1).toISOString()],
    ]));
    const [first] = await local.getPastDoses(at(21, 1, 30));
    expect(first).toMatchObject({ day: '2026-12-21', hour: 1, takenAt: at(20, 21).toISOString() });
    expect((await list(31, 12)).at(-1)).toBe('24 1');
  });
});

test('se necessário: recusa em português, e só o visitante com dados conta como tendo algo', async () => {
  const { local } = openDevice();
  const input = { name: 'Dipirona', dose: null, minHours: null };
  for (const [change, message] of [[{ name: ' ' }, 'Digite o nome'], [{ minHours: 0 }, '1 a 72'], [{ dose: 'x'.repeat(61) }, '60 caracteres'], [{ key: 'sumiu' }, 'não encontrado']]) {
    await expect(local.saveAsNeeded({ ...input, ...change })).rejects.toThrow(message);
  }
  expect((await local.summarizeFile('bp-monitor.db')).other).toBe(false);
  await local.saveAsNeeded(input);
  await local.saveAsNeeded({ ...input, name: 'Ácido' });
  expect([(await local.getAsNeeded()).map(({ name }) => name), (await local.summarizeFile('bp-monitor.db')).other]).toEqual([['Ácido', 'Dipirona'], true]);
  await expect(local.addIntake((await local.getAsNeeded())[0].key, at(21, 9), at(21, 8))).rejects.toThrow('futuro');
});

test('corrigir a hora de uma tomada mantém a marcação, com o nome e a dose de quando foi feita', async () => {
  const { local } = openDevice();
  await local.saveAsNeeded({ name: 'Dipirona', dose: '1 comprimido', minHours: null });
  const [{ key }] = await local.getAsNeeded();
  await local.addIntake(key, at(21, 9), at(21, 10));
  const [before] = await local.getIntakes();
  await local.saveAsNeeded({ key, name: 'Dipirona 1 g', dose: null, minHours: null });
  await local.updateIntake(before.key, at(21, 8), at(21, 10));
  expect(await local.getIntakes()).toEqual([{ ...before, takenAt: at(21, 8).toISOString() }]);
  await expect(local.updateIntake(before.key, at(21, 11), at(21, 10))).rejects.toThrow('futuro');
  await expect(local.updateIntake('outra', at(21, 8), at(21, 10))).rejects.toThrow('não existe mais');
});
