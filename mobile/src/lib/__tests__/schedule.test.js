const { describeWeekdays, firstDay, isScheduledOn, nextOccurrence, slotOn, toggleWeekday } = require('../schedule');
const { daysUntilOut, stockLeft } = require('../stock');
const { ageOn, isRealDay } = require('../age');

const MON_WED_FRI = 0b0101010;
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute); // 21/12/2026 é segunda

test('vale no dia: dias da semana e último dia, inclusive', () => {
  expect([20, 21, 22, 23].map(day => isScheduledOn({ weekdays: MON_WED_FRI, endsOn: null }, `2026-12-${day}`))).toEqual([false, true, false, true]);
  expect(isScheduledOn({ weekdays: 127, endsOn: '2026-12-21' }, '2026-12-21')).toBe(true);
  expect(isScheduledOn({ weekdays: 127, endsOn: '2026-12-21' }, '2026-12-22')).toBe(false);
  expect(isScheduledOn({ weekdays: 1, endsOn: null }, '2026-12-20')).toBe(true);
});

test('próxima vez: hoje se ainda não passou, no próximo dia certo, ou na outra semana', () => {
  const next = (weekdays, now, endsOn = null) => nextOccurrence({ hour: 8, minute: 30, plan: { weekdays, endsOn } }, now);
  expect(next(127, at(21, 8))).toEqual(at(21, 8, 30));
  expect(next(127, at(21, 8, 30))).toEqual(at(22, 8, 30));
  expect(next(MON_WED_FRI, at(21, 9))).toEqual(at(23, 8, 30));
  expect(next(0b10, at(21, 9))).toEqual(at(28, 8, 30));
  expect(next(127, at(21, 9), '2026-12-21')).toBeNull();
  expect(slotOn('2026-12-21', { hour: 0, minute: 5 })).toEqual(at(21, 0, 5));
});

test('um lembrete feito depois do horário só vale a partir de amanhã', () => {
  expect([firstDay({ hour: 20, minute: 0 }, at(21, 15)), firstDay({ hour: 8, minute: 0 }, at(21, 15))]).toEqual(['2026-12-21', '2026-12-22']);
});

test.each([
  [127, 'Todos os dias'], [0b0111110, 'De segunda a sexta'], [MON_WED_FRI, 'Seg., qua. e sex.'], [1, 'Só domingo'], [0b1000001, 'Sáb. e dom.'], [0, 'Nenhum dia'],
])('dias em palavras: %i', (weekdays, text) => expect(describeWeekdays(weekdays)).toBe(text));

test('ligar e desligar um dia', () => {
  expect([toggleWeekday(127, 0), toggleWeekday(126, 0)]).toEqual([126, 127]);
});

test('estoque: o que resta e em quantos dias falta', () => {
  const plan = { stock: 10, units: 2, weekdays: 127, endsOn: null };
  expect([stockLeft(plan, 0), stockLeft(plan, 3), stockLeft(plan, 9), stockLeft({ ...plan, stock: null }, 3)]).toEqual([10, 4, 0, null]);
  const days = (left, extra, done = false) => daysUntilOut({ ...plan, ...extra }, left, '2026-12-21', done);
  expect([days(10), days(10, {}, true), days(1), days(0, {}, true), days(null)]).toEqual([5, 6, 0, 1, null]);
  // Segunda e quarta cobertas: falta na sexta.
  expect(days(4, { weekdays: MON_WED_FRI })).toBe(4);
  expect(days(6, { weekdays: MON_WED_FRI })).toBe(7);
  // O tratamento termina antes do comprimido.
  expect([days(10, { endsOn: '2026-12-25' }), days(8, { endsOn: '2026-12-25' })]).toEqual([null, 4]);
  expect(days(9999, { units: 1, weekdays: 1 })).toBe(69999);
});

test('idade em anos completos', () => {
  const now = at(21, 12);
  expect(['2008-12-21', '2008-12-22', '1940-01-01', '2026-12-21'].map(day => ageOn(day, now))).toEqual([18, 17, 86, 0]);
  expect([null, '2027-01-01', '1800-01-01', '2020-02-30', 'x'].map(day => ageOn(day, now))).toEqual([null, null, null, null, null]);
  expect([isRealDay('2024-02-29'), isRealDay('2023-02-29')]).toEqual([true, false]);
  expect([ageOn('2008-02-29', new Date(2026, 1, 28)), ageOn('2008-02-29', new Date(2026, 2, 1))]).toEqual([17, 18]);
});
