/**
 * Classificação da pressão arterial: faixas de consultório da Diretriz
 * Brasileira de Hipertensão 2025. Vale a faixa mais alta entre as duas pressões.
 */

export type PressureCategory = 'normal' | 'pre' | 'stage1' | 'stage2' | 'stage3';
export type PressureTone = 'normal' | 'elevated' | 'high';

export interface PressureResult {
  key: PressureCategory;
  label: string;
  tone: PressureTone;
}

export function classifyPressure(sys: number, dia: number): PressureResult {
  if (sys >= 180 || dia >= 110) return { key: 'stage3', label: 'Estágio 3', tone: 'high' };
  if (sys >= 160 || dia >= 100) return { key: 'stage2', label: 'Estágio 2', tone: 'high' };
  if (sys >= 140 || dia >= 90) return { key: 'stage1', label: 'Estágio 1', tone: 'high' };
  if (sys >= 120 || dia >= 80) return { key: 'pre', label: 'Pré-hipertensão', tone: 'elevated' };
  return { key: 'normal', label: 'Normal', tone: 'normal' };
}

export function isHighReading(sys: number, dia: number): boolean {
  return sys >= 140 || dia >= 90;
}

export type Guidance = {
  level: 'info' | 'attention' | 'urgent';
  title: string;
  message: string;
  actions: ('repeat' | 'call192')[];
};

/** Orientação geral após uma medida. Nunca diagnostica nem sugere mudar remédio ou dose. */
export function guidanceFor(sys: number, dia: number): Guidance {
  if (sys >= 180 || dia >= 120) {
    return {
      level: 'urgent',
      title: 'Pressão muito alta',
      message:
        'Descanse sentado e meça de novo em alguns minutos. ' +
        'Se tiver dor no peito, falta de ar, fraqueza, confusão ou alteração na fala ou na visão, ligue 192 agora. ' +
        'Se continuar alta, mesmo sem sintomas, procure atendimento hoje.',
      actions: ['repeat', 'call192'],
    };
  }
  if (isHighReading(sys, dia)) {
    return {
      level: 'attention',
      title: 'Pressão acima do esperado',
      message:
        'Descanse alguns minutos e meça de novo. Uma medida isolada não fecha diagnóstico. ' +
        'Se as próximas medidas continuarem altas, converse com seu médico.',
      actions: ['repeat'],
    };
  }
  if (sys < 90 || dia < 60) {
    return {
      level: 'attention',
      title: 'Pressão baixa',
      message:
        'Para algumas pessoas, este valor é normal. ' +
        'Se sentir tontura, desmaio ou mal-estar, procure atendimento.',
      actions: ['repeat'],
    };
  }
  return {
    level: 'info',
    title: 'Medição registrada',
    message: 'Continue medindo nos horários combinados. O conjunto das medidas ajuda seu médico a acompanhar você.',
    actions: [],
  };
}

/** Referência para a média de medidas feitas em casa (MRPA), SBC 2025. */
export const HOME_AVERAGE_THRESHOLD = { systolic: 130, diastolic: 80 };

export function assessHomeAverage(sys: number, dia: number): { above: boolean; label: string } {
  const above = sys >= HOME_AVERAGE_THRESHOLD.systolic || dia >= HOME_AVERAGE_THRESHOLD.diastolic;
  return {
    above,
    label: above ? 'Média igual ou acima da referência residencial (130/80)' : 'Média abaixo da referência residencial (130/80)',
  };
}

export const REFERENCE_NOTE =
  'Faixas de consultório da Diretriz Brasileira de Hipertensão 2025. Uma medida isolada não fecha diagnóstico.';
