const { buildReportHtml, groupReminders, limitsNote, reportRange, skipReasons, summarizeReport } = require('../report');
const { DEFAULT_PLAN } = require('../schedule');

const reading = (day, hour, systolic, diastolic, extra = {}) => ({
  id: day, client_id: `c${day}-${hour}`, server_id: null, systolic, diastolic, heart_rate: 70, medication_used: null, medication_name: null,
  symptoms: null, notes: null, arm: null, created_at: new Date(2026, 9, day, hour).toISOString(), updated_at: '', synced_at: null, sync_error: null, ...extra,
});
const reminder = (fields, plan) => ({ id: 1, key: 'k', name: 'Losartana', hour: 8, minute: 0, enabled: true, ...fields, plan: { ...DEFAULT_PLAN, ...plan } });
const mark = (day, extra) => ({ reminderKey: 'k', day, name: 'Losartana', status: 'taken', at: `${day}T11:00:00Z`, reason: null, ...extra });
const range = { from: new Date(2026, 9, 1), to: new Date(2026, 9, 31, 23), now: new Date(2026, 9, 31, 22, 5) };

test('traz período, médias, comparação, tabela, remédios e avisos', () => {
  const html = buildReportHtml({
    ...range, name: 'Maria',
    readings: [reading(2, 8, 135, 85, { arm: 'left', medication_used: 1, medication_name: 'Losartana' }), reading(1, 20, 120, 70, { medication_used: 0 }), reading(40, 8, 199, 99)],
    reminders: [reminder({ hour: 8, minute: 5 })],
  });
  expect(html).toContain('01/10/2026 a 31/10/2026');
  expect(html).toContain('31/10/2026 às 22:05');
  expect(html).toContain('<th scope="row">Geral</th><td class="value">128/78</td><td>2</td><td>Média abaixo da referência residencial (130/80)</td>');
  expect(html).toContain('<td class="value">135/85</td><td>1</td><td>Média igual ou acima da referência residencial (130/80)</td>');
  expect(html.indexOf('01/10/2026 20:00')).toBeLessThan(html.indexOf('02/10/2026 08:00'));
  expect(html).toContain('Esquerdo');
  expect(html).toContain('08:05');
  expect(html).toContain('<svg');
  expect(html).not.toContain('199');
  expect(html).toContain('não é um diagnóstico');
  expect(html).not.toMatch(/NaN|undefined|Infinity/);
});

test('escapa todo texto digitado', () => {
  const evil = '<script>alert("x")</script>';
  const html = buildReportHtml({
    ...range, name: evil, readings: [reading(2, 8, 120, 80, { notes: evil, symptoms: evil, medication_used: 1, medication_name: evil })],
    reminders: [reminder({ name: evil }, { dose: evil, since: '2026-10-01' })],
    marks: [mark('2026-10-02', { status: 'skipped', reason: evil, name: evil }), mark('2026-10-03', { reminderKey: 'sumiu', name: evil })],
  });
  expect(html).not.toContain('<script');
  expect(html.match(/&#60;script&#62;/g)).toHaveLength(9);
});

test('sem medições continua um documento válido', () => {
  const html = buildReportHtml({ ...range, readings: [] });
  expect(html).toContain('Nenhuma medição neste período.');
  expect(html).not.toMatch(/<svg|NaN|undefined|null/);
});

test('o período termina hoje, mesmo gerado perto da meia-noite', () => {
  const now = new Date(2026, 9, 31, 23, 58);
  expect(buildReportHtml({ ...reportRange({ days: 7 }, now), readings: [], now })).toContain('25/10/2026 a 31/10/2026');
});

test('semana guiada vai das 4h às 4h e deixa a tarde fora da média, não da lista', () => {
  const now = new Date(2026, 9, 31);
  const range = reportRange({ week: { started_on: '2026-10-05', ended_on: '2026-10-09' } }, now);
  const readings = [
    reading(5, 3, 200, 100), reading(5, 8, 120, 70), reading(6, 14, 171, 99), reading(9, 20, 130, 80),
    reading(10, 2, 125, 75), reading(10, 8, 201, 100),
  ];
  expect(summarizeReport({ ...range, readings })).toMatchObject({
    count: 4, outside: 1, overall: { count: 3, systolic: 125, diastolic: 75 }, morning: { count: 1 }, evening: { count: 2 },
  });
  const html = buildReportHtml({ ...range, readings, now });
  expect(html).toContain('Semana de medição guiada:</b> 05/10/2026 a 09/10/2026');
  expect(html).toContain('171/99');
  expect(html).toContain('Uma medição feita à tarde está na lista, mas não entra');
  expect(html).not.toMatch(/200\/100|201\/100/);
});

test('com muitas medições o gráfico usa a média do dia e a tabela traz todas', () => {
  const readings = Array.from({ length: 30 }, (_, day) => [7, 20].map(hour => reading(day + 1, hour, 130, 80))).flat();
  const html = buildReportHtml({ ...range, readings });
  expect(html.match(/<circle/g)).toHaveLength(30);
  expect(html).toContain('média do dia');
  expect(html).toContain('Todas as medições (60)');
});

test('duas medições no mesmo instante não quebram o gráfico', () => {
  expect(buildReportHtml({ ...range, readings: [reading(2, 8, 120, 80), reading(2, 8, 122, 81)] })).not.toMatch(/NaN|Infinity/);
});

test('junta os horários do mesmo remédio', () => {
  const at = (name, hour, plan, enabled = true) => reminder({ name, hour, enabled }, plan);
  const every = { dose: null, days: 'Todos os dias' };
  expect(groupReminders([at('B', 20), at('A', 9), at('B', 8)])).toEqual([{ name: 'B', ...every, times: ['08:00', '20:00'] }, { name: 'A', ...every, times: ['09:00'] }]);
  // Doses ou dias diferentes não podem parecer o mesmo esquema.
  expect(groupReminders([at('B', 8, { dose: '1 comprimido', weekdays: 0b0001010, endsOn: '2027-01-10' }), at('B', 20, { dose: 'meio comprimido' }, false)])).toEqual([
    { name: 'B', dose: '1 comprimido', days: 'Seg. e qua., até 10/01/2027', times: ['08:00'] },
    { name: 'B', dose: 'meio comprimido', days: 'Todos os dias (lembrete desligado)', times: ['20:00'] },
  ]);
  // Oito em oito horas por 7 dias, começando à tarde: um horário termina um dia depois, e é um remédio só.
  expect(groupReminders([at('C', 7, { endsOn: '2026-10-08' }), at('C', 15, { endsOn: '2026-10-07' }), at('C', 23, { endsOn: '2026-10-07' })])).toEqual([
    { name: 'C', dose: null, days: 'Todos os dias, até 08/10/2026', times: ['07:00', '15:00', '23:00'] }]);
  expect(groupReminders([at('D', 8, { everyDays: 2, cycleStart: '2026-10-01' }), at('D', 20, { everyDays: 2, cycleStart: '2026-10-01', alarm: false })])).toEqual([
    { name: 'D', dose: null, days: 'Dia sim, dia não', times: ['08:00', '20:00'] }]);
  // Dias trocados: juntos, pareceriam duas doses no mesmo dia.
  expect(groupReminders([at('E', 8, { everyDays: 2, cycleStart: '2026-10-01' }), at('E', 20, { everyDays: 2, cycleStart: '2026-10-02' })]).map(({ times }) => times))
    .toEqual([['08:00'], ['20:00']]);
});

test('o "Não" que a versão antiga gravava sozinha vem com ressalva', () => {
  const old = buildReportHtml({ ...range, readings: [reading(2, 8, 120, 80, { medication_used: 0 })] });
  expect(old).toContain('Não*');
  expect(old).toContain('versão antiga do aplicativo');
  const current = { ...reading(2, 8, 120, 80, { medication_used: 0 }), created_at: new Date(2027, 0, 5, 8).toISOString() };
  const html = buildReportHtml({ from: new Date(2027, 0, 1), to: new Date(2027, 0, 9), now: new Date(2027, 0, 9), readings: [current] });
  expect(html).toContain('<td>Não</td>');
  expect(html).not.toContain('versão antiga');
});

describe('doses marcadas', () => {
  const day = number => `2026-10-${String(number).padStart(2, '0')}`;
  const skipped = (number, reason) => mark(day(number), { status: 'skipped', reason });
  const marks = [
    ...Array.from({ length: 26 }, (_, index) => mark(day(index + 1))), skipped(27, 'Acabou o remédio'), skipped(28, 'acabou o remédio.'), skipped(29, null),
    mark(day(4), { reminderKey: 'x', name: 'Antigo' }), mark('2026-09-30'),
  ];
  const input = { ...range, readings: [reading(2, 8, 135, 85)], reminders: [reminder({}, { since: '2026-09-01' })], marks };

  test('conta tomadas, puladas com motivo e sem marcação, depois do resumo da pressão', () => {
    const html = buildReportHtml(input);
    expect(html).toContain('<td>08:00</td><td><b>26 de 31 doses</b></td><td>3 (2 por acabou o remédio, 1 sem motivo informado)</td><td>2</td>');
    expect(html).toContain('marcou <b>26 de 31 doses</b> como tomadas: 3 puladas, 2 sem marcação');
    expect(html).toContain('<td>Lembrete excluído</td><td><b>1 dose</b></td><td>0</td><td>Não se sabe</td>');
    expect(html).toContain('não quer dizer que ela não tomou');
    expect(html.indexOf('<h2>Resumo')).toBeLessThan(html.indexOf('<h2>Doses marcadas'));
    expect(html).not.toMatch(/NaN|undefined|null/);
  });

  test('sem as marcações, a seção não aparece', () => {
    expect(buildReportHtml({ ...input, marks: undefined })).not.toContain('Doses marcadas');
    expect(buildReportHtml({ ...input, reminders: [], marks: [] })).not.toContain('Doses marcadas');
  });

  test('motivos juntos, sem mexer em siglas', () => {
    expect(skipReasons([])).toBe('');
    expect(skipReasons([{ day: day(1), reason: ' ' }, { day: day(2), reason: 'AAS acabou' }])).toBe('1 por AAS acabou, 1 sem motivo informado');
  });
});

test('idade e ressalva para gravidez e menores de 18', () => {
  const now = range.now;
  const about = change => ({ birthDate: null, purpose: null, pregnant: null, ...change });
  const html = about => buildReportHtml({ ...range, readings: [reading(2, 8, 120, 80)], about });
  expect(html(about({ birthDate: '1960-11-01' }))).toContain('<b>Idade:</b> 65 anos');
  expect(html(about({ birthDate: '1960-11-01' }))).not.toContain('Atenção');
  expect(html(about({ pregnant: true }))).toMatch(/informou que está grávida\..*adultos não grávidas/);
  expect(html(about({}))).not.toMatch(/Idade|Atenção/);
  expect(limitsNote(about({ birthDate: '2010-01-01', pregnant: true }), now)).toContain('está grávida e tem menos de 18 anos');
  expect(limitsNote(about({ pregnant: false }), now)).toBeNull();
});

describe('remédios se necessário', () => {
  const intake = (day, hour, extra) => ({ key: `${day}${hour}`, medicationKey: 'd', name: 'Dipirona', dose: '1 comprimido', takenAt: new Date(2026, 9, day, hour).toISOString(), ...extra });
  const medications = [{ key: 'd', name: 'Dipirona', dose: '1 comprimido', minHours: 6 }, { key: 'e', name: 'Antiácido', dose: null, minHours: null }];
  const html = asNeeded => buildReportHtml({ ...range, readings: [reading(2, 8, 120, 80)], asNeeded });

  test('lista as tomadas do período em ordem, inclusive as de um remédio excluído', () => {
    const text = html({ medications, intakes: [intake(3, 15), intake(2, 9), intake(40, 9), intake(5, 10, { medicationKey: 'x', name: '<b>Antigo</b>', dose: null })] });
    expect(text).toContain('<td>Dipirona</td><td>1 comprimido</td><td><b>2 vezes</b></td><td><span class="fixed">02/10/2026 09:00</span>, <span class="fixed">03/10/2026 15:00</span></td>');
    expect(text).toContain('<td>&#60;b&#62;Antigo&#60;/b&#62;</td><td>–</td><td><b>1 vez</b></td>');
    expect(text).toContain('<td>Antiácido</td><td>–</td><td>Nenhuma vez</td><td>–</td>');
    expect(text).not.toMatch(/NaN|undefined|null/);
  });

  test('sem dados, a seção não aparece', () => {
    for (const data of [undefined, { medications: [], intakes: [] }, { medications: [], intakes: [intake(40, 9)] }]) expect(html(data)).not.toContain('se necessário');
  });
});
