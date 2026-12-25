const { overdueDoses, recentNotices } = require('../family-watch');

const summary = (reminder = {}, extra = {}) => ({
  person: { name: 'Ana', email: 'ana@example.com' }, updatedAt: null, doses: [], lastReading: null,
  reminders: [{ key: 'k', name: 'Losartana', hour: 8, minute: 0, weekdays: 127, since: null, endsOn: null, ...reminder }], ...extra,
});
const at = (hour, minute = 0, day = 24) => new Date(2026, 11, day, hour, minute);
const check = (data, now, notified = [], hideNames) => overdueDoses('v', data, { now, notified: new Set(notified), hideNames });

test('avisa depois de 2 horas, uma vez, com nome, hora e pessoa', () => {
  expect(check(summary(), at(10))).toEqual([]);
  const [dose] = check(summary(), at(10, 1));
  expect(dose).toEqual({ id: 'v|k|2026-12-24', message: 'Losartana das 8h ainda não foi marcada por Ana.' });
  expect(check(summary(), at(10, 1), [dose.id])).toEqual([]);
  expect(check(summary(), at(20, 1))).toEqual([]); // tarde demais para ajudar
});

test('sem nome, porque a pessoa não compartilha ou porque este aparelho esconde', () => {
  const text = 'A dose das 8h30 ainda não foi marcada por Ana.';
  expect(check(summary({ name: null, minute: 30 }), at(11))[0].message).toBe(text);
  expect(check(summary({ minute: 30 }), at(11), [], true)[0].message).toBe(text);
  expect(check(summary({}, { person: { name: null, email: 'ana@example.com' } }), at(11))[0].message).toContain('por ana@example.com');
});

test('a de ontem à noite também conta; tomada ou pulada não avisa', () => {
  expect(check(summary({ hour: 23 }), at(1, 30))[0].id).toBe('v|k|2026-12-23');
  for (const status of ['taken', 'skipped']) {
    expect(check(summary({}, { doses: [{ reminderKey: 'k', day: '2026-12-24', status, at: '' }] }), at(11))).toEqual([]);
  }
});

test('respeita dias da semana, começo e fim', () => {
  expect(check(summary({ weekdays: 1 }), at(11))).toEqual([]); // 24/12/2026 é quinta
  expect(check(summary({ since: '2026-12-25' }), at(11))).toEqual([]);
  expect(check(summary({ endsOn: '2026-12-23' }), at(11))).toEqual([]);
  expect(check(summary({ everyDays: 3, cycleStart: '2026-12-22' }), at(11))).toEqual([]);
  expect(check(summary({ everyDays: 3, cycleStart: '2026-12-21' }), at(11))).toHaveLength(1);
});

test('esquece avisos antigos', () => {
  expect(recentNotices(['v|k|2026-12-20', 'v|k|2026-12-21', 'v|k|2026-12-24'], at(11))).toEqual(['v|k|2026-12-21', 'v|k|2026-12-24']);
});
