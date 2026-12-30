const { planAlerts } = require('../alarm-plan');

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
const off = { enabled: false, hour: 8, minute: 0 };
const settings = { morning: off, evening: off, measurementAlarm: false, hideNames: true, voice: true, snoozeMinutes: 15 };
const data = { owner: 'guest', reminders: [], marks: [], readings: [] };
const plan = (extra, change = {}, now = at(24, 12)) => planAlerts({ ...data, ...extra }, { ...settings, ...change }, path => `app://${path}`, now);

test('remédios ligados viram alarme ou notificação, com as doses recentes já marcadas', () => {
  const reminder = (key, extra) => ({ id: 1, key, name: `R-${key}`, hour: 8, minute: 5, enabled: true, plan: { dose: '1 comprimido', weekdays: 42, endsOn: '2026-12-30', everyDays: null, cycleStart: null, alarm: true }, ...extra });
  const mark = (reminderKey, day) => ({ reminderKey, day });
  const result = plan({
    reminders: [reminder('b', { plan: { dose: null, weekdays: 127, endsOn: null, everyDays: 3, cycleStart: '2026-12-20', alarm: false } }), reminder('a'), reminder('c', { enabled: false })],
    marks: [mark('a', '2026-12-24'), mark('a', '2026-12-23'), mark('a', '2026-12-01'), mark('c', '2026-12-24')],
  });
  expect(result).toMatchObject({ owner: 'guest', hideNames: true, voice: true, snoozeMinutes: 15 });
  expect(result.entries).toEqual([
    { id: 'a', kind: 'medication', title: 'R-a', detail: '1 comprimido', hour: 8, minute: 5, weekdays: 42, endsOn: '2026-12-30', everyDays: null, cycleStart: null, mode: 'alarm', doneDays: ['2026-12-23', '2026-12-24'], openUrl: 'app://' },
    { id: 'b', kind: 'medication', title: 'R-b', detail: null, hour: 8, minute: 5, weekdays: 127, endsOn: null, everyDays: 3, cycleStart: '2026-12-20', mode: 'notification', doneDays: [], openUrl: 'app://' },
  ]);
});

test('medição: pronta nos dias em que já se mediu naquele período', () => {
  const on = (hour, minute = 0) => ({ enabled: true, hour, minute });
  const readings = [at(24, 7), at(23, 15), at(24, 1)].map(date => date.toISOString());
  const [evening, morning] = plan({ readings }, { morning: on(8), evening: on(20), measurementAlarm: true }).entries;
  expect(morning).toMatchObject({ id: 'measure-morning', kind: 'measurement', mode: 'alarm', openUrl: 'app://new-reading', weekdays: 127, everyDays: null, cycleStart: null, doneDays: ['2026-12-24'] });
  // A medição da 1h pertence à noite do dia 23; a das 15h não é de nenhum período.
  expect(evening).toMatchObject({ id: 'measure-evening', doneDays: ['2026-12-23'] });
  // Um aviso à 1h é da noite anterior, mas o dia dele é o do calendário.
  expect(plan({ readings: [at(23, 21).toISOString()] }, { evening: on(1) }).entries[0].doneDays).toEqual(['2026-12-24']);
});

test('quem já mediu à noite não é acordado pelo aviso da madrugada seguinte', () => {
  const evening = { enabled: true, hour: 1, minute: 0 };
  const [entry] = plan({ readings: [at(24, 22).toISOString()] }, { evening }, at(24, 22, 5)).entries;
  expect(entry.doneDays).toContain('2026-12-25');
});
