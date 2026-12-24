const {
  initialValues, isUnusual, maskDate, maskTime, needsEmergencyNotice, readForm, readNumberInput, splitSymptoms,
} = require('@/components/home/reading-form-model');
const { greeting, longMoment, weekStep } = require('@/components/home/texts');
const { weekProgress } = require('@/lib/measurementWeek');

const NOW = new Date(2026, 11, 22, 9, 0);
const filled = extra => ({ ...initialValues(null, 'left'), systolic: '128', diastolic: '82', ...extra });
const typeAll = (mask, keys) => [...keys].reduce((text, key) => mask(text + key, text), '');
const original = {
  id: 7, systolic: 131, diastolic: 79, heart_rate: null, medication_used: 0, medication_name: 'Losartana', symptoms: 'tontura, Zumbido, no ouvido',
  notes: null, arm: 'right', created_at: '2026-12-20T10:11:12.345Z',
};

test.each([
  ['140', '14', true], ['14', '1', false], ['9', '', false], ['90', '9', true], ['40', '4', true], ['39', '3', false],
  ['14', '140', false], ['130', '10', false], ['14 ', '14', true],
])('digitar "%s" depois de "%s": avança = %s', (text, previous, advance) => {
  expect(readNumberInput(text, previous).advance).toBe(advance);
});

test('colar "120/80 72" distribui os números sem emendá-los', () => {
  expect(readNumberInput('120/80 72', '').values).toEqual(['120', '80', '72']);
  expect(readNumberInput('14 por 9', '').values).toEqual(['14', '9']);
});

test('14 por 9 pede o número completo', () => {
  expect(readForm(filled({ systolic: '14', diastolic: '9' }), null, NOW)).toEqual({
    errors: { systolic: 'Digite o número completo, como 140.', diastolic: 'Digite o número completo, como 90.' }, input: null,
  });
});

test('confere campos vazios, trocados e pulso', () => {
  expect(readForm(filled({ systolic: '', diastolic: '' }), null, NOW).errors).toEqual({ systolic: 'Digite a máxima.', diastolic: 'Digite a mínima.' });
  expect(readForm(filled({ systolic: '80', diastolic: '120' }), null, NOW).errors.diastolic).toMatch(/menor que a máxima/);
  expect(readForm(filled({ heartRate: '7' }), null, NOW).errors.heartRate).toBeTruthy();
});

test('remédio sem resposta fica null, e sem data vale a hora de agora', () => {
  expect(readForm(filled(), null, NOW).input).toEqual({
    systolic: 128, diastolic: 82, heart_rate: null, arm: 'left', medication_used: null, medication_name: null,
    symptoms: null, notes: null, created_at: NOW.toISOString(),
  });
});

test('data e hora: máscara, validade e futuro', () => {
  expect(typeAll(maskDate, '22122026')).toBe('22/12/2026');
  expect(typeAll(maskTime, '0730')).toBe('07:30');
  expect(maskDate('2/12/2026', '22/12/2026')).toBe('2/12/2026');
  const when = (date, time) => readForm(filled({ when: { date, time } }), null, NOW);
  expect(when('21/12/2026', '07:30').input.created_at).toBe(new Date(2026, 11, 21, 7, 30).toISOString());
  expect(when('31/02/2026', '07:30').errors.date).toMatch(/válida/);
  expect(when('23/12/2026', '07:30').errors.date).toMatch(/futuro/);
  expect(when('22/12/2026', '09:01').errors.time).toMatch(/não chegou/);
  expect(when('22/12/2026', '24:00').errors.time).toMatch(/válida/);
});

test('editar só um campo preserva sintomas, remédio e o instante originais', () => {
  const values = initialValues(original, null);
  expect(values).toMatchObject({ symptoms: ['Tontura'], otherSymptoms: 'Zumbido, no ouvido' });
  const { input } = readForm({ ...values, notes: 'nova' }, original, NOW);
  expect(input).toMatchObject({ symptoms: original.symptoms, medication_used: 0, medication_name: 'Losartana', notes: 'nova', created_at: undefined });
  expect(readForm({ ...values, symptoms: ['Tontura', 'Cansaço'] }, original, NOW).input.symptoms).toBe('Tontura, Cansaço, Zumbido, no ouvido');
  expect(readForm({ ...values, when: null }, original, NOW).input.created_at).toBe(NOW.toISOString());
});

test('valores raros pedem conferência; os comuns não', () => {
  const unusual = (systolic, diastolic, heart_rate) => isUnusual({ systolic, diastolic, heart_rate });
  expect([unusual(250, 100), unusual(200, 150), unusual(100, 90), unusual(120, 80, 210)]).toEqual([true, true, true, true]);
  expect([unusual(190, 120, 80), unusual(95, 60, null), unusual(120, 105)]).toEqual([false, false, false]);
});

test('sintoma grave só alerta com pressão alterada', () => {
  expect(needsEmergencyNotice(142, 88, 'Dor no peito')).toBe(true);
  expect(needsEmergencyNotice(85, 55, 'visão embaçada')).toBe(true);
  expect(needsEmergencyNotice(142, 88, 'Dor de cabeça')).toBe(false);
  // Dor no peito e falta de ar pedem socorro com qualquer pressão, ou sem ela.
  expect(needsEmergencyNotice(118, 76, 'Falta de ar')).toBe(true);
  expect(needsEmergencyNotice(NaN, NaN, 'Dor no peito')).toBe(true);
  expect(needsEmergencyNotice(118, 76, 'Visão embaçada')).toBe(false);
  expect(needsEmergencyNotice(NaN, NaN, 'Visão embaçada')).toBe(false);
  expect(splitSymptoms(null)).toEqual({ symptoms: [], otherSymptoms: '' });
});

test('o que a pessoa contou sobre si nunca tira um alerta', () => {
  for (const context of [{ age: 9 }, { pregnant: true }, { pregnant: null, age: null }]) {
    expect(needsEmergencyNotice(85, 55, 'confusão', context)).toBe(true);
    expect(needsEmergencyNotice(165, 95, 'visão turva', context)).toBe(true);
    expect(needsEmergencyNotice(118, 76, 'visão turva', context)).toBe(false);
  }
});

test('saudação e data por extenso', () => {
  expect(greeting(NOW, '')).toBe('Bom dia');
  expect(greeting(new Date(2026, 11, 22, 19), 'Ana')).toBe('Boa noite, Ana');
  expect(longMoment(new Date(2026, 11, 22, 7, 5).toISOString(), NOW)).toBe('Hoje, às 07:05');
  expect(longMoment(new Date(2026, 11, 21, 21, 10).toISOString(), NOW)).toBe('Ontem, às 21:10');
  expect(longMoment(new Date(2026, 11, 18, 7, 30).toISOString(), NOW)).toBe('Sexta-feira, 18 de dezembro, às 07:30');
});

test('próximo passo da semana guiada', () => {
  const week = { id: 1, started_on: '2026-12-22', ended_on: null };
  const at = (hour, minute = 0) => new Date(2026, 11, 22, hour, minute);
  const taken = (...times) => times.map(time => ({ systolic: 120, diastolic: 80, created_at: time.toISOString() }));
  const step = (readings, now) => weekStep(weekProgress(week, readings, now), now);
  const morning = taken(at(7), at(7, 1), at(7, 2));
  expect(step([], at(8))).toEqual({ now: true, text: 'Faça 3 medidas de manhã, com 1 minuto entre elas.' });
  expect(step(morning.slice(0, 1), at(8))).toEqual({ now: true, text: 'Faltam 2 medidas de manhã. Espere 1 minuto antes de medir.' });
  expect(step(morning, at(8))).toEqual({ now: false, text: 'Medidas da manhã completas. Próximas medidas: hoje à noite, a partir das 17h.' });
  expect(step([], at(14))).toEqual({ now: false, text: 'Próximas medidas: hoje à noite, a partir das 17h.' });
  expect(step(taken(at(18), at(18, 1), at(18, 2)), at(19))).toEqual({ now: false, text: 'Medidas da noite completas. Próximas medidas: amanhã de manhã.' });
});
