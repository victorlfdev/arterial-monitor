const { buildReportHtml, groupReminders, reportRange, summarizeReport } = require('../report');

const reading = (day, hour, systolic, diastolic, extra = {}) => ({
  id: day, client_id: `c${day}-${hour}`, server_id: null, systolic, diastolic, heart_rate: 70, medication_used: null, medication_name: null,
  symptoms: null, notes: null, arm: null, created_at: new Date(2026, 9, day, hour).toISOString(), updated_at: '', synced_at: null, sync_error: null, ...extra,
});
const range = { from: new Date(2026, 9, 1), to: new Date(2026, 9, 31, 23), now: new Date(2026, 9, 31, 22, 5) };

test('traz período, médias, comparação, tabela, remédios e avisos', () => {
  const html = buildReportHtml({
    ...range, name: 'Maria',
    readings: [reading(2, 8, 135, 85, { arm: 'left', medication_used: 1, medication_name: 'Losartana' }), reading(1, 20, 120, 70, { medication_used: 0 }), reading(40, 8, 199, 99)],
    reminders: [{ id: 1, name: 'Losartana', hour: 8, minute: 5, enabled: true }],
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
    reminders: [{ id: 1, name: evil, hour: 8, minute: 0, enabled: true }],
  });
  expect(html).not.toContain('<script');
  expect(html.match(/&#60;script&#62;/g)).toHaveLength(5);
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
  const at = (id, name, hour) => ({ id, name, hour, minute: 0, enabled: true });
  expect(groupReminders([at(1, 'B', 20), at(2, 'A', 9), at(3, 'B', 8)])).toEqual([{ name: 'B', times: ['08:00', '20:00'] }, { name: 'A', times: ['09:00'] }]);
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
