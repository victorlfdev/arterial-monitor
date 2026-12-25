const { DEFAULT_PLAN } = require('../schedule');
const { groupReminders, treatmentDaysUntilOut, treatmentStock } = require('../treatments');

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
const reminder = (key, hour, plan, extra) => ({ id: hour, key, name: 'Amoxicilina', hour, minute: 0, enabled: true, plan: { ...DEFAULT_PLAN, ...plan }, ...extra });
const taken = (reminderKey, day, hour = 8, status = 'taken') => ({ reminderKey, day: `2026-12-${day}`, name: '', status, at: at(day, hour).toISOString(), reason: null });
const keys = reminders => groupReminders(reminders).map(treatment => treatment.reminders.map(item => item.key).join(''));

describe('juntar os horários', () => {
  test('um grupo por hora, mesmo com o nome escrito diferente e o fim a 1 dia', () => {
    const [treatment, ...others] = groupReminders([
      reminder('b', 16, { endsOn: '2026-12-27' }), reminder('a', 8, { endsOn: '2026-12-28', stock: 3, stockAt: 'x' }, { name: ' amoxicilina ' }), reminder('c', 0, { endsOn: '2026-12-28' }),
    ]);
    expect(others).toEqual([]);
    expect(treatment).toMatchObject({ id: 'c', name: 'Amoxicilina', enabled: true, plan: { endsOn: '2026-12-28', stock: null, stockAt: null } });
    expect(treatment.reminders.map(item => item.key)).toEqual(['c', 'a', 'b']);
  });

  test.each([
    ['dose', { dose: 'meio' }], ['dias', { weekdays: 1 }], ['ciclo', { everyDays: 2, cycleStart: '2026-12-01' }], ['quantidade', { units: 2 }],
    ['alarme', { alarm: false }], ['fim', { endsOn: '2026-12-28' }],
  ])('%s diferente é outro tratamento', (_, plan) => expect(keys([reminder('a', 8), reminder('b', 20, plan)])).toEqual(['a', 'b']));

  test('desligado, outro nome, outro começo de ciclo e fim a 2 dias também separam', () => {
    expect(keys([reminder('a', 8), reminder('b', 20, {}, { enabled: false }), reminder('c', 21, {}, { name: 'Outro' })])).toEqual(['a', 'b', 'c']);
    expect(keys([reminder('a', 8, { everyDays: 2, cycleStart: '2026-12-01' }), reminder('b', 20, { everyDays: 2, cycleStart: '2026-12-02' })])).toEqual(['a', 'b']);
    // Um dia de folga em relação ao primeiro, sem emendar um no outro.
    expect(keys([reminder('a', 8, { endsOn: '2026-12-20' }), reminder('b', 9, { endsOn: '2026-12-21' }), reminder('c', 10, { endsOn: '2026-12-22' })])).toEqual(['ab', 'c']);
  });
});

describe('estoque', () => {
  const stockAt = at(21, 0).toISOString();
  const left = (reminders, marks) => treatmentStock({ reminders }, marks);

  test('em um só horário, desconta as doses de todos desde a contagem', () => {
    const reminders = [reminder('a', 8, { stock: 30, stockAt, units: 2 }), reminder('b', 20, { units: 2 })];
    expect(left(reminders, [taken('a', 21), taken('b', 21), taken('b', 20), taken('a', 22, 8, 'skipped'), taken('outro', 22)])).toBe(26);
    expect(left(reminders, Array.from({ length: 20 }, () => taken('b', 22)))).toBe(0);
    expect(left([reminder('a', 8)], [taken('a', 21)])).toBeNull();
  });

  test('um por horário, como nos dados antigos: soma, e cada um conta desde a própria contagem', () => {
    const reminders = [reminder('a', 8, { stock: 10, stockAt }), reminder('b', 20, { stock: 5, stockAt: at(23, 0).toISOString() }), reminder('c', 22)];
    expect(left(reminders, [taken('a', 21), taken('b', 22), taken('b', 23), taken('c', 20), taken('c', 22)])).toBe(12);
  });

  test('em quantos dias falta para alguma dose', () => {
    const of = (stock, extra) => groupReminders([reminder('a', 8, { stock, stockAt, ...extra }), reminder('b', 20, extra)])[0];
    const days = (treatment, marks = [], now = at(21, 7)) => treatmentDaysUntilOut(treatment, marks, now);
    expect([days(of(1)), days(of(2)), days(of(4)), days(of(5)), days(of(null))]).toEqual([0, 1, 2, 2, null]);
    // A da manhã já saiu do estoque; falta a da noite.
    expect([days(of(2), [taken('a', 21)]), days(of(1), [taken('a', 21)]), days(of(2), [taken('a', 21, 8, 'skipped')])]).toEqual([1, 0, 1]);
    expect([days(of(4, { endsOn: '2026-12-22' })), days(of(3, { endsOn: '2026-12-22' }))]).toEqual([null, 1]);
    // O horário da manhã só vale a partir de amanhã, e termina um dia depois.
    const late = groupReminders([reminder('a', 8, { stock: 14, stockAt, since: '2026-12-22', endsOn: '2026-12-28' }), reminder('b', 20, { since: '2026-12-21', endsOn: '2026-12-27' })])[0];
    expect(days(late, [], at(21, 15))).toBeNull();
    late.reminders[0].plan.stock = 13;
    expect(days(late, [], at(21, 15))).toBe(7);
    // De madrugada ainda é a noite de ontem.
    expect(days(of(1), [taken('a', 21)], at(22, 2))).toBe(0);
  });
});
