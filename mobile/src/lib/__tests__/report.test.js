const { buildReportHtml } = require('../report');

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
  expect(html).toContain('<td>Geral</td><td>2</td><td>127,5/77,5 mmHg</td><td>Média na referência residencial (130/80)</td>');
  expect(html).toContain('<td>135/85 mmHg</td><td>Média acima da referência residencial (130/80)</td>');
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
