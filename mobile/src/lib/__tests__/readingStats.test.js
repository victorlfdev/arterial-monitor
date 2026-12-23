// O fuso não pode mudar dentro do Jest: este arquivo se executa de novo em outros fusos (ver o último teste).
const { spawnSync } = require('node:child_process');
const {
  readingStreaks, summarizeReadings, periodOf, filterByDays, periodAverages, weeklyGoal, todayStatus,
} = require('../readingStats');
const { weekProgress, countCompletedWeeks } = require('../measurementWeek');
const { achievements } = require('../achievements');
const { addDays, dayKey, dayNumber } = require('../dates');

const today = new Date(2026, 9, 28, 18); // quarta-feira
const at = (day, hour = 8, minute = 0) => ({ systolic: 120, diastolic: 80, created_at: new Date(2026, 9, day, hour, minute).toISOString() });

describe('períodos', () => {
  test.each([
    [28, 4, 0, 'morning', '2026-10-28'], [28, 11, 59, 'morning', '2026-10-28'], [28, 12, 0, null, '2026-10-28'],
    [28, 16, 59, null, '2026-10-28'], [28, 17, 0, 'evening', '2026-10-28'], [28, 23, 59, 'evening', '2026-10-28'],
    [28, 0, 0, 'evening', '2026-10-27'], [28, 3, 59, 'evening', '2026-10-27'], [1, 1, 0, 'evening', '2026-09-30'],
  ])('dia %i às %i:%i', (day, hour, minute, period, expected) => {
    expect(periodOf(new Date(2026, 9, day, hour, minute))).toEqual({ period, day: expected });
  });

  test('situação de hoje, inclusive de madrugada', () => {
    expect(todayStatus([at(28), at(27, 20)], today)).toEqual({ morning: true, evening: false });
    expect(todayStatus([at(27, 8), at(28, 0, 10)], new Date(2026, 9, 28, 0, 30))).toEqual({ morning: true, evening: true });
  });

  test('médias por período ignoram a tarde e valem null sem medições', () => {
    const readings = [{ ...at(27), systolic: 121 }, { ...at(28), systolic: 130 }, { ...at(28, 14), systolic: 200 }];
    expect(periodAverages(readings)).toEqual({ morning: { count: 2, systolic: 125.5, diastolic: 80 }, evening: null });
  });
});

describe('sequências', () => {
  test('sete medições em um dia não valem sete dias', () => {
    expect(readingStreaks(Array.from({ length: 7 }, () => at(28)), today)).toEqual({ current: 1, longest: 1 });
  });
  test('a maior sequência permanece depois de um dia perdido', () => {
    expect(readingStreaks(Array.from({ length: 7 }, (_, i) => at(10 + i)), today)).toEqual({ current: 0, longest: 7 });
  });
  test('a de ontem continua viva hoje e acaba amanhã, sem medição nova', () => {
    const readings = [at(27), at(26), at(25)];
    expect(readingStreaks(readings, today).current).toBe(3);
    expect(readingStreaks(readings, new Date(2026, 9, 29, 8)).current).toBe(0);
  });
  test('dia pausado não quebra nem soma', () => {
    expect(readingStreaks([at(28), at(25), at(24)], today, ['2026-10-26', '2026-10-27'])).toEqual({ current: 3, longest: 3 });
    expect(readingStreaks([at(28), at(25), at(24)], today, ['2026-10-26'])).toEqual({ current: 1, longest: 2 });
    expect(readingStreaks([at(26), at(25)], today, ['2026-10-27', '2026-10-28']).current).toBe(2);
    expect(readingStreaks([at(28), at(27)], today, ['2026-10-27']).current).toBe(2);
    expect(readingStreaks([], today, ['2026-10-28'])).toEqual({ current: 0, longest: 0 });
  });
  test('datas inválidas e futuras não contam', () => {
    expect(readingStreaks([{ created_at: 'invalid' }, at(29)], today)).toEqual({ current: 0, longest: 0 });
  });
  test('atravessa mudanças de horário de verão', () => {
    // Nova Zelândia: 27/09/2026 e 05/04/2026. São Paulo: 04/11/2018, quando a meia-noite não existiu.
    for (const [year, month, day] of [[2026, 8, 20], [2026, 2, 30], [2018, 9, 30]]) {
      const readings = Array.from({ length: 14 }, (_, i) => ({ created_at: new Date(year, month, day + i, 23, 30).toISOString() }));
      expect(readingStreaks(readings, new Date(year, month, day + 13, 23, 45))).toEqual({ current: 14, longest: 14 });
    }
  });
});

test('resumo ignora pulso ausente', () => {
  const readings = [{ systolic: 120, diastolic: 80, heart_rate: null }, { systolic: 130, diastolic: 90, heart_rate: 60 }];
  expect(summarizeReadings(readings)).toEqual({
    count: 2, systolic: { avg: 125, min: 120, max: 130 }, diastolic: { avg: 85, min: 80, max: 90 }, heart_rate: { avg: 60, min: 60, max: 60 },
  });
  expect(summarizeReadings([]).heart_rate).toEqual({ avg: null, min: null, max: null });
});

test('últimos dias contam dias inteiros do calendário, com hoje', () => {
  expect(filterByDays([at(28), at(22, 0, 1), at(21, 23, 59)], 7, today)).toHaveLength(2);
  expect(filterByDays([at(28), at(27)], 1, today)).toHaveLength(1);
});

test('meta semanal vai de segunda a domingo e pede 5 dias', () => {
  const goal = weeklyGoal([at(25), at(26), at(26, 20), at(27, 14), at(28)], today);
  expect(goal.days.map(day => day.day)).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
  expect(goal.days[0]).toMatchObject({ morning: true, evening: true, any: true, isToday: false, isFuture: false });
  expect(goal.days[1]).toMatchObject({ morning: false, evening: false, any: true });
  expect(goal.days[2].isToday).toBe(true);
  expect(goal.days[3].isFuture).toBe(true);
  expect(goal.days[0].date.getDay()).toBe(1);
  expect(goal).toMatchObject({ measuredDays: 3, goal: 5, reached: false });
  expect(weeklyGoal([26, 27, 28, 29, 30].map(day => at(day)), new Date(2026, 10, 1, 12))).toMatchObject({ measuredDays: 5, reached: true });
});

describe('semana guiada', () => {
  const week = { id: 1, started_on: '2026-10-20', ended_on: null };
  const fullDay = day => [6, 7, 8, 19, 20, 21].map(hour => at(day, hour));
  const days = (...list) => list.flatMap(fullDay);

  test('em andamento diz o que falta agora', () => {
    expect(weekProgress(week, [at(20, 7)], new Date(2026, 9, 20, 9))).toMatchObject({ status: 'active', totalReadings: 1, next: { period: 'morning', remaining: 2 } });
    expect(weekProgress(week, [at(20, 7)], new Date(2026, 9, 20, 14)).next).toEqual({ period: 'evening', remaining: 3 });
    expect(weekProgress(week, fullDay(20), new Date(2026, 9, 20, 22)).next).toEqual({ period: 'morning', remaining: 3 });
    // 00:30 ainda é a noite do dia anterior.
    expect(weekProgress(week, [at(21, 0, 20)], new Date(2026, 9, 21, 0, 30))).toMatchObject({ next: { period: 'evening', remaining: 2 }, days: [{ evening: 1 }, {}, {}, {}, {}, {}, {}] });
  });
  test('estados: pronta com 4 dias, completa com 6, vencida depois de 7', () => {
    expect(weekProgress(week, days(20, 21, 22, 23), new Date(2026, 9, 24, 9))).toMatchObject({ status: 'ready', completeDays: 4, average: { systolic: 120, diastolic: 80 }, next: { period: 'morning' } });
    expect(weekProgress(week, days(20, 21, 22, 23, 24, 25), new Date(2026, 9, 25, 22))).toMatchObject({ status: 'complete', next: null });
    expect(weekProgress(week, days(20), new Date(2026, 9, 26, 22))).toMatchObject({ status: 'active' });
    expect(weekProgress(week, days(20), new Date(2026, 9, 27, 9))).toMatchObject({ status: 'expired', next: null });
    expect(weekProgress(week, days(20, 21, 22, 23), new Date(2026, 10, 9))).toMatchObject({ status: 'ready', next: null });
  });
  test('medições fora da janela, da tarde ou depois de encerrada não contam', () => {
    expect(weekProgress(week, [at(19, 20), at(27), at(20, 14)], today)).toMatchObject({ totalReadings: 0, average: null });
    expect(weekProgress({ ...week, ended_on: '2026-10-21' }, days(20, 21, 22), today)).toMatchObject({ completeDays: 2, status: 'expired' });
    expect(countCompletedWeeks([week, { id: 2, started_on: '2026-10-01', ended_on: '2026-10-07' }], days(20, 21, 22, 23), today)).toBe(1);
  });
});

test('conquistas são todas atingíveis e não olham o valor da pressão', () => {
  const input = { pauses: [], weeksCompleted: 0, dosesTaken: 0, today };
  const none = achievements({ ...input, readings: [] });
  expect(none.every(item => !item.unlocked && item.progress === 0)).toBe(true);
  const readings = Array.from({ length: 30 }, (_, i) => [at(28 - i), at(27 - i, 20)]).flat();
  const all = achievements({ ...input, readings, weeksCompleted: 2, dosesTaken: 31 });
  expect(all.filter(item => !item.unlocked)).toEqual([]);
  expect(all.every(item => item.progress === 1 && item.current === item.target)).toBe(true);
  expect(achievements({ ...input, readings: readings.map(item => ({ ...item, systolic: 200 })), weeksCompleted: 2, dosesTaken: 31 })).toEqual(all);
  expect(new Set(all.map(item => item.id)).size).toBe(all.length);
});

test('contas de dias', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(dayNumber('2026-03-01') - dayNumber('2026-02-28')).toBe(1);
  expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
});

test('10 mil leituras calculadas rapidamente', () => {
  const readings = Array.from({ length: 10_000 }, (_, i) => ({ systolic: 120, diastolic: 80, heart_rate: 70, created_at: new Date(today.getTime() - i * 3.6e6).toISOString() }));
  const start = performance.now();
  readingStreaks(readings, today);
  weeklyGoal(readings, today);
  periodAverages(readings);
  summarizeReadings(readings);
  achievements({ readings, pauses: [], weeksCompleted: 0, dosesTaken: 0, today });
  const elapsed = performance.now() - start;
  console.log(`10 mil leituras: estatísticas em ${elapsed.toFixed(0)} ms`);
  expect(elapsed).toBeLessThan(1000);
});

if (!process.env.TIMEZONE_RUN) {
  test.each(['America/Sao_Paulo', 'Pacific/Auckland', 'UTC'])('tudo acima também passa em %s', timezone => {
    const result = spawnSync(process.execPath, [require.resolve('jest/bin/jest'), '--runTestsByPath', expect.getState().testPath], {
      env: { ...process.env, TZ: timezone, TIMEZONE_RUN: '1' }, encoding: 'utf8',
    });
    expect(result.stderr).toContain('Tests:');
    expect(result.status === 0 ? '' : result.stderr).toBe('');
  }, 60_000);
}
