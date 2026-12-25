const { adherence } = require('../adherence');

const now = new Date(2026, 11, 24, 15);
const reminder = (key, extra = {}, plan = {}) => ({
  id: 1, key, name: 'Losartana', hour: 8, minute: 0, enabled: true, ...extra, plan: { weekdays: 127, since: null, endsOn: null, ...plan },
});
const mark = (reminderKey, day, status = 'taken', extra = {}) => ({ reminderKey, day: `2026-12-${day}`, name: 'Losartana', status, at: '', reason: null, ...extra });
const period = (reminders, marks, extra = {}) => adherence({ reminders, marks, from: '2026-12-18', to: '2026-12-24', now, ...extra });

test('conta previstas, marcadas, puladas e sem marcação; a de hoje só depois da hora', () => {
  const marks = [mark('a', '18'), mark('a', '19'), mark('a', '20', 'skipped', { reason: 'Enjoo' }), mark('b', '18')];
  const { rows, total } = period([
    reminder('a', {}, { since: '2026-12-01' }), reminder('b', { name: 'Metformina', hour: 20 }, { since: '2026-12-01' }),
  ], marks);
  expect(rows).toEqual([
    { id: 'a', name: 'Losartana', time: { hour: 8, minute: 0 }, planned: 7, taken: 2, skipped: 1, unmarked: 4, skips: [{ day: '2026-12-20', reason: 'Enjoo' }] },
    { id: 'b', name: 'Metformina', time: { hour: 20, minute: 0 }, planned: 6, taken: 1, skipped: 0, unmarked: 5, skips: [] },
  ]);
  expect(total).toEqual({ planned: 13, taken: 3, skipped: 1, unmarked: 9 });
});

test('começa em since ou, no lembrete antigo, na primeira marca de todas', () => {
  const planned = (plan, marks) => period([reminder('a', {}, plan)], marks).rows[0]?.planned;
  expect(planned({ since: '2026-12-22' }, [mark('a', '19')])).toBe(3);
  expect(planned({}, [mark('a', '21')])).toBe(4);
  expect(planned({}, [mark('a', '02')])).toBe(7);
  // Sem nada que diga desde quando existe, não se afirma nada.
  expect(period([reminder('a')], [])).toEqual({ rows: [], total: null });
});

test('dias da semana, último dia e dose marcada fora do esquema', () => {
  const [row] = period([reminder('a', {}, { since: '2026-12-01', weekdays: 0b0101010, endsOn: '2026-12-22' })], [mark('a', '18'), mark('a', '19')]).rows;
  expect(row).toMatchObject({ planned: 3, taken: 2, unmarked: 1 }); // sexta 18, segunda 21 e o sábado marcado
});

test('dose de hoje marcada antes da hora conta; 100% não passa de 100%', () => {
  const marks = ['18', '19', '20', '21', '22', '23', '24'].map(day => mark('a', day));
  expect(period([reminder('a', { hour: 22 }, { since: '2026-12-01' })], marks).total).toEqual({ planned: 7, taken: 7, skipped: 0, unmarked: 0 });
});

test('desligado ou excluído mostra só o que foi marcado, fora do total', () => {
  const { rows, total } = period(
    [reminder('a', { enabled: false }, { since: '2026-12-01' })],
    [mark('a', '18'), mark('x', '19', 'taken', { name: 'Atenolol' }), mark('y', '20', 'skipped', { name: ' atenolol' }), mark('x', '01', 'taken', { name: 'Atenolol' })]);
  expect(rows).toEqual([
    { id: 'atenolol', name: 'Atenolol', time: null, planned: null, taken: 1, skipped: 1, unmarked: null, skips: [{ day: '2026-12-20', reason: null }] },
    { id: 'a', name: 'Losartana', time: { hour: 8, minute: 0 }, planned: null, taken: 1, skipped: 0, unmarked: null, skips: [] },
  ]);
  expect(total).toBeNull();
});

test('mudar o lembrete no meio do período não some com o que foi marcado antes', () => {
  const marks = [mark('a', '18'), mark('a', '19', 'skipped', { reason: 'Passei mal' }), mark('a', '22')];
  const { rows, total } = period([reminder('a', {}, { since: '2026-12-22' })], marks);
  expect(rows).toMatchObject([
    { id: 'a', planned: 3, taken: 1 },
    { id: 'a|antes', before: '2026-12-22', planned: null, taken: 1, skipped: 1, unmarked: null, skips: [{ day: '2026-12-19', reason: 'Passei mal' }] },
  ]);
  expect(total.planned).toBe(3);
});

test('a cada 3 dias: só os dias do ciclo eram previstos', () => {
  const [row] = period([reminder('a', {}, { since: '2026-12-01', everyDays: 3, cycleStart: '2026-12-01' })], [mark('a', '19')]).rows;
  expect(row).toMatchObject({ planned: 2, taken: 1, unmarked: 1 }); // 19 e 22
});
