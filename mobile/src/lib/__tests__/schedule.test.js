const {
  countDoses, describeSchedule, describeWeekdays, detectInterval, firstDay, intervalTimes, isScheduledOn, lastDayFor, nextOccurrence, slotOn, toggleWeekday,
} = require('../schedule');
const { daysUntilNone } = require('../stock');

/** Um horário só. `done`: a dose de hoje já foi marcada. */
const daysUntilOut = (plan, left, today, done) => daysUntilNone([{ key: 'a', plan }], left, today, new Set(done ? [`a|${today}`] : []));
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

describe('a cada N dias', () => {
  const cycle = (everyDays, cycleStart, endsOn = null) => ({ weekdays: 127, endsOn, everyDays, cycleStart });

  test('vale de N em N dias desde o começo, na virada do mês e até o último dia', () => {
    const days = plan => ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'].filter(day => isScheduledOn(plan, day));
    expect(days(cycle(3, '2026-12-29'))).toEqual(['2026-12-29', '2027-01-01']);
    expect(days(cycle(2, '2026-12-01'))).toEqual(['2026-12-29', '2026-12-31', '2027-01-02']);
    expect(days(cycle(2, '2026-12-01', '2026-12-31'))).toEqual(['2026-12-29', '2026-12-31']);
    // Com ciclo, os dias da semana não contam.
    expect(isScheduledOn({ ...cycle(3, '2026-12-29'), weekdays: 1 }, '2026-12-29')).toBe(true);
  });

  test('próxima vez: até 90 dias adiante, e no primeiro dia de um ciclo que ainda vai começar', () => {
    const next = (plan, now) => nextOccurrence({ hour: 8, minute: 0, plan }, now);
    expect(next(cycle(3, '2026-12-21'), at(21, 7))).toEqual(at(21, 8));
    expect(next(cycle(3, '2026-12-21'), at(21, 9))).toEqual(at(24, 8));
    expect(next(cycle(90, '2026-12-21'), at(21, 9))).toEqual(at(21 + 90, 8));
    expect(next(cycle(2, '2027-06-01'), at(21, 9))).toEqual(new Date(2027, 5, 1, 8));
    expect(next(cycle(3, '2026-12-21', '2026-12-23'), at(21, 9))).toBeNull();
  });

  test('em palavras', () => {
    expect([describeSchedule(cycle(2, 'x')), describeSchedule(cycle(3, 'x')), describeSchedule({ weekdays: 127, everyDays: null }), describeSchedule({ weekdays: MON_WED_FRI, everyDays: null })])
      .toEqual(['Dia sim, dia não', 'A cada 3 dias', 'Todos os dias', 'Seg., qua. e sex.']);
  });

  test('um ciclo que começa depois só conta de lá; o que já começou, de hoje ou de amanhã', () => {
    const time = { hour: 8, minute: 0 };
    expect([firstDay(time, at(21, 15), cycle(3, '2026-12-28')), firstDay(time, at(21, 15), cycle(3, '2026-12-01'))]).toEqual(['2026-12-28', '2026-12-22']);
    expect(lastDayFor(time, 7, at(21, 15), cycle(3, '2026-12-28'))).toBe('2027-01-03');
  });

  test('estoque: conta só os dias do ciclo, mesmo com muitos comprimidos', () => {
    const days = (left, plan, done = false) => daysUntilOut({ units: 1, ...plan }, left, '2026-12-21', done);
    expect([days(0, cycle(3, '2026-12-21')), days(2, cycle(3, '2026-12-21')), days(2, cycle(3, '2026-12-21'), true)]).toEqual([0, 6, 9]);
    expect(days(1, cycle(3, '2026-12-30'))).toBe(12);
    expect(days(9999, cycle(90, '2026-12-21'))).toBe(9999 * 90);
    expect(days(2, cycle(3, '2026-12-21', '2026-12-26'))).toBeNull();
  });
});

describe('de tantas em tantas horas', () => {
  const clock = times => times.map(({ hour, minute }) => hour * 100 + minute);

  test('preenche os horários em ordem do relógio e reconhece o intervalo de volta', () => {
    expect(clock(intervalTimes({ hour: 15, minute: 30 }, 8))).toEqual([730, 1530, 2330]);
    expect(clock(intervalTimes({ hour: 6, minute: 0 }, 24))).toEqual([600]);
    for (const hours of [4, 6, 8, 12]) expect(detectInterval(intervalTimes({ hour: 22, minute: 15 }, hours).reverse())).toBe(hours);
    expect(detectInterval(intervalTimes({ hour: 6, minute: 0 }, 24))).toBeNull();
    const at = (...hours) => hours.map(hour => ({ hour, minute: 0 }));
    expect([detectInterval([]), detectInterval(at(8, 21)), detectInterval(at(8, 8)), detectInterval(at(0, 5, 10, 14, 19))]).toEqual([null, null, null, null]);
  });

  test('7 dias de 8 em 8 horas são 21 doses, a qualquer hora que comece', () => {
    const plan = { weekdays: 127, everyDays: null, cycleStart: null };
    const times = intervalTimes({ hour: 15, minute: 0 }, 8);
    for (let hour = 0; hour < 24; hour++) expect(countDoses(times, plan, 7, at(21, hour, 30))).toBe(21);
    expect(times.map(time => lastDayFor(time, 7, at(21, 14)))).toEqual(['2026-12-28', '2026-12-27', '2026-12-27']);
    // Só os dias que valem contam.
    expect(countDoses([{ hour: 8, minute: 0 }], { ...plan, weekdays: MON_WED_FRI }, 7, at(21, 7))).toBe(3);
    expect(countDoses([{ hour: 8, minute: 0 }], { weekdays: 127, everyDays: 3, cycleStart: '2026-12-25' }, 7, at(21, 7))).toBe(3);
  });
});
