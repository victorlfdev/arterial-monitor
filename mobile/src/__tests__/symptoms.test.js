import { needsEmergencyNotice } from '@/components/home/reading-form-model';

test.each([
  'Dor no peito', 'muita dor no peito', 'dor forte no peito', 'meu peito dói', 'aperto no peito', 'sinto falta de ar', 'dificuldade para falar',
  'fala enrolada', 'desmaio', 'desmaiei', 'fraqueza em um lado do corpo', 'boca torta',
])('"%s" pede socorro com qualquer pressão', text => {
  expect(needsEmergencyNotice(118, 76, text)).toBe(true);
});

test.each(['confusão', 'fraqueza', 'vista embaçada', 'dormência no braço'])('"%s" pede socorro só com a pressão alterada', text => {
  expect(needsEmergencyNotice(118, 76, text)).toBe(false);
  expect(needsEmergencyNotice(170, 105, text)).toBe(true);
});

test.each(['Dor de cabeça', 'Cansaço', 'tosse', null])('"%s" não gera alarme', text => {
  expect(needsEmergencyNotice(170, 105, text)).toBe(false);
});
