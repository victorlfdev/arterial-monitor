jest.mock('@/lib/bpClassification', () => ({ HOME_AVERAGE_THRESHOLD: { systolic: 130, diastolic: 80 } }));

const React = require('react');
const { act, fireEvent, render } = require('@testing-library/react-native');
// `screen` é trocado a cada render: precisa ser lido do módulo, não desestruturado.
const rntl = require('@testing-library/react-native');
const { buildPoints, dateTicks, inWindow, timeDomain, valueDomain } = require('../chart-geometry');
const { PressureTrendChart } = require('../pressure-trend-chart');

const at = (daysAgo, hour, systolic, diastolic) => {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, 0, 0, 0);
  return { id: daysAgo * 100 + hour, systolic, diastolic, created_at: date.toISOString() };
};
const draw = async (readings, days = 30) => {
  const view = await render(React.createElement(PressureTrendChart, { readings, days }));
  const chart = rntl.screen.queryByTestId('pressure-chart');
  if (chart) await fireEvent(chart, 'layout', { nativeEvent: { layout: { width: 340, height: 280 } } });
  return view;
};

describe('geometria', () => {
  test('poucas medições ficam intactas, em ordem e no horário real', () => {
    const readings = [at(1, 20, 150, 95), at(3, 7, 120, 70)];
    const { points, grouping } = buildPoints(inWindow(readings, 30));
    expect(grouping).toBe('reading');
    expect(points.map(p => [p.time, p.systolic])).toEqual([[Date.parse(readings[1].created_at), 120], [Date.parse(readings[0].created_at), 150]]);
  });

  test('muitas viram média do dia e, em períodos longos, da semana', () => {
    const daily = Array.from({ length: 20 }, (_, i) => [at(i, 7, 120, 70), at(i, 20, 140, 90)]).flat();
    const byDay = buildPoints(inWindow(daily, 30));
    expect([byDay.grouping, byDay.points.length]).toEqual(['day', 20]);
    expect(byDay.points[0]).toMatchObject({ systolic: 130, diastolic: 80, count: 2 });
    const byWeek = buildPoints(inWindow(Array.from({ length: 100 }, (_, i) => at(i, 7, 120, 70)), 120));
    expect(byWeek.grouping).toBe('week');
    expect(byWeek.points.reduce((sum, p) => sum + p.count, 0)).toBe(100);
  });

  test('o período corta medições antigas', () => {
    expect(inWindow([at(0, 0, 120, 80), at(40, 7, 120, 80)], 30)).toHaveLength(1);
  });

  test('o eixo Y tem folga e inclui a referência', () => {
    const { min, max } = valueDomain([{ systolic: 118, diastolic: 76 }], [130, 80]);
    expect(min).toBeLessThanOrEqual(71);
    expect(max).toBeGreaterThanOrEqual(135);
  });

  test('as datas vão do primeiro ao último dia, sem repetir', () => {
    const { points } = buildPoints(inWindow([at(9, 7, 120, 80), at(0, 0, 130, 80)], 30));
    const ticks = dateTicks(timeDomain(points), 4);
    expect(new Set(ticks.map(t => t.label)).size).toBe(4);
    expect(ticks[0].label).toBe(points[0].label.slice(0, 5));
    expect(ticks[3].label).toBe(points[1].label.slice(0, 5));
    expect(dateTicks(timeDomain(points.slice(0, 1)), 4)).toHaveLength(1);
  });
});

describe('PressureTrendChart', () => {
  test('sem medições mostra uma explicação', async () => {
    await draw([]);
    expect(rntl.screen.getByText(/Nenhuma medição neste período/)).toBeTruthy();
    expect(rntl.screen.queryByTestId('pressure-chart')).toBeNull();
  });

  test('uma medição mostra o valor e avisa que falta a próxima', async () => {
    await draw([at(0, 0, 142, 88)]);
    expect(rntl.screen.getByText('142/88')).toBeTruthy();
    expect(rntl.screen.getByText(/Só uma medição/)).toBeTruthy();
    expect(JSON.stringify(rntl.screen.toJSON())).not.toMatch(/NaN|Infinity/);
  });

  test('resume média e quantidade e rotula séries e referência', async () => {
    await draw([at(1, 7, 140, 90), at(2, 7, 120, 80)]);
    expect(rntl.screen.getByTestId('pressure-chart').props.accessibilityLabel)
      .toBe('Gráfico da pressão dos últimos 30 dias. Média 130 por 85, em 2 medições. Referência para medidas em casa: 130 por 80.');
    for (const text of ['Sistólica', 'Diastólica', '130', '80']) {
      expect(rntl.screen.getAllByText(text, { includeHiddenElements: true }).length).toBeGreaterThan(0);
    }
  });

  test('tocar mostra o valor mais próximo; tocar de novo volta à média', async () => {
    await draw([at(1, 7, 140, 90), at(9, 7, 120, 80)]);
    const chart = rntl.screen.getByTestId('pressure-chart');
    await fireEvent.press(chart, { nativeEvent: { locationX: 60 } });
    expect(rntl.screen.getByText('120/80')).toBeTruthy();
    await fireEvent.press(chart, { nativeEvent: { locationX: 320 } });
    expect(rntl.screen.getByText('140/90')).toBeTruthy();
    await fireEvent.press(chart, { nativeEvent: { locationX: 320 } });
    expect(rntl.screen.getByText('130/85')).toBeTruthy();
  });

  test('leitor de tela percorre os pontos', async () => {
    await draw([at(1, 7, 140, 90), at(9, 7, 120, 80)]);
    const move = actionName => act(async () => rntl.screen.getByTestId('pressure-chart').props.onAccessibilityAction({ nativeEvent: { actionName } }));
    await move('increment');
    expect(rntl.screen.getByTestId('pressure-chart').props.accessibilityValue.text).toMatch(/140 por 90$/);
    await move('decrement');
    expect(rntl.screen.getByTestId('pressure-chart').props.accessibilityValue.text).toMatch(/120 por 80$/);
  });
});
