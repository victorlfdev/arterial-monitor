const { lightColors, darkColors } = require('../colors');

const channel = value => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => channel(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (a, b, t) => '#' + [1, 3, 5].map(i => {
  const [x, y] = [a, b].map(h => parseInt(h.slice(i, i + 2), 16));
  return Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
}).join('');

const surfaces = c => ({ cartão: c.systemBackground, tela: c.secondarySystemBackground, neutro: c.tertiarySystemBackground });
const softs = c => ({
  accentSoft: c.accentSoft, coralSoft: c.coralSoft, tealSoft: c.tealSoft, normalSoft: c.pressure.normal.soft,
  elevatedSoft: c.pressure.elevated.soft, highSoft: c.pressure.high.soft,
  successSoft: c.success.soft, warningSoft: c.warning.soft, dangerSoft: c.danger.soft,
});

// [descrição, cor, fundo] de cada par que os componentes desenham.
function textPairs(c) {
  const pairs = [];
  const on = (name, color, grounds) => Object.entries(grounds).forEach(([g, bg]) => pairs.push([`${name} sobre ${g}`, color, bg]));
  on('label', c.label, { ...surfaces(c), ...softs(c) });
  on('secondaryLabel', c.secondaryLabel, surfaces(c));
  on('tertiaryLabel', c.tertiaryLabel, surfaces(c));
  on('accent', c.accent, { ...surfaces(c), accentSoft: c.accentSoft });
  on('onAccent', c.onAccent, { accent: c.accent });
  for (const tone of ['normal', 'elevated', 'high']) {
    on(`pressure.${tone}.text`, c.pressure[tone].text, { soft: c.pressure[tone].soft, ...surfaces(c) });
  }
  for (const tone of ['success', 'warning', 'danger']) {
    on(`${tone}.text`, c[tone].text, { soft: c[tone].soft, ...surfaces(c) });
  }
  for (const name of ['systemBlue', 'systemGreen', 'systemOrange', 'systemRed']) on(name, c[name], surfaces(c));
  on('headerTintColor', c.headerTintColor, { cabeçalho: c.headerBackgroundColor });
  const stops = [c.gradientStart, c.gradientMiddle, c.gradientEnd];
  for (let i = 0; i <= 20; i++) {
    const t = i / 10;
    const color = t <= 1 ? mix(stops[0], stops[1], t) : mix(stops[1], stops[2], t - 1);
    on('onGradient', c.onGradient, { [`gradiente ${i * 5}%`]: color });
  }
  return pairs;
}

function graphicPairs(c) {
  return [
    ...['coralStrong', 'tealStrong', 'controlBorder'].flatMap(name =>
      [['cartão', c.systemBackground], ['tela', c.secondarySystemBackground]].map(([g, bg]) => [`${name} sobre ${g}`, c[name], bg])),
    ['barra de progresso sobre o trilho', c.tealStrong, c.tertiarySystemBackground],
    ['ícone da aba ativa', c.coralStrong, c.coralSoft],
    ['✓ sobre teal', c.onGradient, c.teal],
    ...['normal', 'elevated', 'high'].map(t => [`símbolo sobre ${t}.fill`, c.onGradient, c.pressure[t].fill]),
  ];
}

describe.each([['claro', lightColors], ['escuro', darkColors]])('contraste no modo %s', (_, c) => {
  test('todas as cores são hexadecimais sem alfa', () => {
    const walk = value => Object.values(value).flatMap(v => (typeof v === 'object' ? walk(v) : typeof v === 'string' ? [v] : []));
    expect(walk(c).filter(v => !/^#[0-9A-F]{6}$/i.test(v))).toEqual([]);
  });

  test('texto tem pelo menos 4,5:1', () => {
    expect(textPairs(c).filter(([, a, b]) => contrast(a, b) < 4.5).map(([n, a, b]) => `${n}: ${contrast(a, b).toFixed(2)}`)).toEqual([]);
  });

  test('elementos gráficos têm pelo menos 3:1', () => {
    expect(graphicPairs(c).filter(([, a, b]) => contrast(a, b) < 3).map(([n, a, b]) => `${n}: ${contrast(a, b).toFixed(2)}`)).toEqual([]);
  });
});

test('o cálculo reprova os pares que motivaram o sistema novo', () => {
  expect(contrast('#FFD166', '#FFFFFF')).toBeLessThan(1.5);
  expect(contrast('#FFFFFF', '#2EC4B6')).toBeLessThan(2.2);
  expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21);
});
