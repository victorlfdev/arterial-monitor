const {
  classifyPressure, isHighReading, guidanceFor, assessHomeAverage, HOME_AVERAGE_THRESHOLD, REFERENCE_NOTE,
} = require('../bpClassification');

test.each([
  [119, 79, 'normal', 'Normal', 'normal'],
  [120, 79, 'pre', 'Pré-hipertensão', 'elevated'],
  [119, 80, 'pre', 'Pré-hipertensão', 'elevated'],
  [139, 89, 'pre', 'Pré-hipertensão', 'elevated'],
  [140, 70, 'stage1', 'Estágio 1', 'high'],
  [110, 90, 'stage1', 'Estágio 1', 'high'],
  [159, 99, 'stage1', 'Estágio 1', 'high'],
  [160, 80, 'stage2', 'Estágio 2', 'high'],
  [130, 100, 'stage2', 'Estágio 2', 'high'],
  [179, 109, 'stage2', 'Estágio 2', 'high'],
  [180, 70, 'stage3', 'Estágio 3', 'high'],
  [120, 110, 'stage3', 'Estágio 3', 'high'],
])('%i/%i é %s: vale a faixa mais alta', (sys, dia, key, label, tone) => {
  expect(classifyPressure(sys, dia)).toEqual({ key, label, tone });
});

test('alta a partir de 140 ou 90', () => {
  expect([[139, 89], [140, 60], [120, 90]].map(([sys, dia]) => isHighReading(sys, dia))).toEqual([false, true, true]);
});

test.each([
  [180, 80, 'urgent'], [150, 120, 'urgent'], [179, 119, 'attention'], [140, 80, 'attention'], [130, 90, 'attention'],
  [89, 60, 'attention'], [100, 59, 'attention'], [90, 60, 'info'], [139, 89, 'info'],
])('orientação para %i/%i é %s', (sys, dia, level) => {
  expect(guidanceFor(sys, dia).level).toBe(level);
});

test('a orientação urgente traz o 192 e nenhuma sugere mudar remédio ou dose', () => {
  expect(guidanceFor(185, 100)).toMatchObject({ message: expect.stringContaining('192'), actions: ['repeat', 'call192'] });
  for (const [sys, dia] of [[190, 125], [150, 95], [85, 50], [118, 75]]) {
    expect(JSON.stringify(guidanceFor(sys, dia))).not.toMatch(/remédio|dose|medicament|hipertens/i);
  }
});

test('média residencial usa 130/80', () => {
  expect(HOME_AVERAGE_THRESHOLD).toEqual({ systolic: 130, diastolic: 80 });
  expect(assessHomeAverage(129.9, 79.9)).toEqual({ above: false, label: 'Média abaixo da referência residencial (130/80)' });
  expect(assessHomeAverage(130, 70)).toEqual({ above: true, label: 'Média igual ou acima da referência residencial (130/80)' });
  expect(assessHomeAverage(110, 80).above).toBe(true);
  expect(REFERENCE_NOTE).toContain('não fecha diagnóstico');
});
