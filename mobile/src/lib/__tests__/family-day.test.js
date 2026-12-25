const { dosesToday } = require('../family-day');

const now = new Date(2026, 11, 24, 12); // quinta-feira
const reminder = (key, hour, extra) => ({ key, name: null, hour, minute: 0, weekdays: 127, since: null, endsOn: null, ...extra });
const dose = (reminderKey, day, status = 'taken') => ({ reminderKey, day, status, at: '2026-12-24T11:00:00Z' });

test('só o dia de hoje neste aparelho, por horário, sem afirmar que não tomou', () => {
  const doses = dosesToday({
    reminders: [reminder('noite', 20), reminder('b', 9), reminder('a', 8), reminder('p', 10)],
    doses: [dose('a', '2026-12-24'), dose('b', '2026-12-23'), dose('noite', '2026-12-25'), dose('p', '2026-12-24', 'skipped')],
  }, now);
  expect(doses.map(({ key, status, at }) => [key, status, at !== null])).toEqual([['a', 'taken', true], ['b', 'unmarked', false], ['p', 'skipped', true], ['noite', 'later', false]]);
});

test('fora do esquema de hoje não aparece, a não ser que tenha sido marcada', () => {
  const reminders = [reminder('ciclo', 8, { everyDays: 2, cycleStart: '2026-12-23' }), reminder('sexta', 8, { weekdays: 1 << 5 }), reminder('acabou', 8, { endsOn: '2026-12-23' }), reminder('amanha', 8, { since: '2026-12-25' }), reminder('marcada', 8, { weekdays: 1 }), reminder('do ciclo', 9, { everyDays: 2, cycleStart: '2026-12-22' })];
  expect(dosesToday({ reminders, doses: [dose('marcada', '2026-12-24')] }, now).map(item => item.key)).toEqual(['marcada', 'do ciclo']);
});
