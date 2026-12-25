const { combineReadings: combinePasses, parseMonitorText, sawPulse } = require('../ocr');

/** Leituras só com o texto da foto, sem os leitores de dígitos. */
const combineReadings = texts => combinePasses(texts.map(lines => ({ lines, readings: [] })));

const ok = (systolic, diastolic, heartRate = null) => ({ systolic, diastolic, heartRate, confident: true });
const nothing = { systolic: null, diastolic: null, heartRate: null, confident: false };

describe('lê com confiança', () => {
  test.each([
    ['rótulo e número na mesma linha', ['SYS 128', 'DIA 82', 'PUL 71'], ok(128, 82, 71)],
    ['unidades junto', ['SYS mmHg 128', 'DIA mmHg 82', 'PULSE /min 71'], ok(128, 82, 71)],
    ['rótulo colado ao número', ['SYS128', 'DIA82', 'PUL71'], ok(128, 82, 71)],
    ['número antes do rótulo', ['128 SYS', '82 DIA', '71 PUL'], ok(128, 82, 71)],
    ['SIS em português', ['SIS. 135', 'DIA. 88', 'PULSO 64 bpm'], ok(135, 88, 64)],
    ['rótulo e número em linhas alternadas', ['SYS', '128', 'DIA', '82', 'PUL', '71'], ok(128, 82, 71)],
    ['colunas separadas', ['SYS', 'mmHg', 'DIA', 'mmHg', 'PUL', '/min', '128', '82', '71'], ok(128, 82, 71)],
    ['tudo em uma linha', ['SYS 128 DIA 82 PUL 71'], ok(128, 82, 71)],
    ['só os números, na ordem do visor', ['128', '82', '71'], ok(128, 82, 71)],
    ['dígitos separados', ['1 2 8', '8 2', '7 1'], ok(128, 82, 71)],
    ['data e hora no visor', ['12/10 10:45 AM', 'SYS 128', 'DIA 82', 'PUL 71', '2026-10-12'], ok(128, 82, 71)],
    ['data e hora, sem rótulos', ['23/10/2026', '7:05', '128', '82', '71'], ok(128, 82, 71)],
    ['posição de memória', ['M 12', '128', '82', '71', 'USER 2'], ok(128, 82, 71)],
    ['barra', ['128/82 mmHg', '71 bpm'], ok(128, 82, 71)],
    ['barra com pressão baixa', ['98/62'], ok(98, 62)],
    ['sem pulso', ['SYS 128', 'DIA 82'], ok(128, 82)],
    ['texto em um bloco só', ['SYS 128\nDIA 82\nPUL 71'], ok(128, 82, 71)],
    ['ordem trocada, mas rotulada', ['PUL 71', 'DIA 82', 'SYS 128'], ok(128, 82, 71)],
  ])('%s', (_, lines, expected) => expect(parseMonitorText(lines)).toEqual(expected));
});

describe('nunca inventa', () => {
  test.each([
    ['nada', [], nothing],
    ['texto sem números', ['OMRON', 'Memory'], nothing],
    ['tela de erro', ['Err 2', 'SYS 128', 'DIA 82'], nothing],
    ['dois números sem rótulo podem ser diastólica e pulso', ['82', '71'], nothing],
    ['números grudados entre si', ['12882', '71'], nothing],
    ['quatro números sem rótulo', ['128', '82', '71', '45'], nothing],
    ['sistólica menor que diastólica', ['SYS 82', 'DIA 128'], nothing],
    ['fora de ordem sem rótulo', ['71', '128', '82'], nothing],
    ['só a hora', ['10:45', '12/10'], nothing],
    ['kPa', ['SYS 17.1', 'DIA 10.9'], nothing],
  ])('%s', (_, lines, expected) => expect(parseMonitorText(lines)).toEqual(expected));

  test('o que faltou fica null e a leitura não é confiável', () => {
    expect(parseMonitorText(['SYS 128', 'DIA', 'PUL 71'])).toEqual({ systolic: 128, diastolic: null, heartRate: 71, confident: false });
    expect(parseMonitorText(['SYS 128', 'DIA 82', 'PUL'])).toEqual({ systolic: 128, diastolic: 82, heartRate: null, confident: false });
    expect(parseMonitorText(['SYS 128', 'DIA 82', 'PUL 999'])).toMatchObject({ heartRate: null, confident: false });
    expect(parseMonitorText(['SYS 128', 'SYS 138', 'DIA 82'])).toMatchObject({ systolic: null, confident: false });
  });
});

test('números em linhas de tamanhos diferentes não têm ordem garantida', () => {
  expect(parseMonitorText(['128 72', '82']).confident).toBe(false);
  expect(parseMonitorText(['SYS PUL', 'DIA', '128 72', '82']).confident).toBe(false);
  expect(parseMonitorText(['128', '82', '72'])).toEqual({ systolic: 128, diastolic: 82, heartRate: 72, confident: true });
});

describe('várias leituras da mesma foto', () => {
  const line = (text, left, top, right, bottom) => ({ text, left, top, right, bottom });
  // Caixas no formato que o reconhecedor devolve em duas fotos do mesmo visor (136/84, pulso 67): em cada uma o reconhecedor perdeu uma linha.
  const without84 = [
    line('WHO', 901, 1338, 1080, 1437), line('S', 1051, 1682, 1153, 1819), line('0O525 DATE', 1289, 501, 2107, 648),
    line('136', 1443, 630, 1858, 902), line('67', 1717, 1183, 1850, 1401), line('SYS', 1918, 678, 2087, 770),
    line('mmHg', 1919, 775, 2104, 850), line('DIA', 1959, 940, 2101, 1033), line('mmHg', 1950, 1034, 2133, 1113),
    line('PUL', 1980, 1229, 2149, 1330), line('/MIN', 2014, 1333, 2139, 1389), line('M', 2003, 1568, 2113, 1704),
  ];
  const labels = [line('SYS', 1870, 640, 2024, 723), line('DIA', 1905, 877, 2029, 960), line('PUL', 1918, 1137, 2067, 1225)];
  const n136 = line('136', 1454, 606, 1787, 828);
  const n84 = line('84', 1604, 835, 1794, 1071);
  const n67 = line('67', 1697, 1095, 1811, 1286);
  const without136 = [line('1/02 DATE', 1613, 482, 2039, 581), n84, line('G', 1468, 1336, 1629, 1492), n67, ...labels];

  test('uma completa a outra, pela posição ao lado do rótulo', () => {
    expect(combineReadings([without84, without136, [n136, n84, ...labels]])).toEqual(ok(136, 84, 67));
  });

  test('o que só apareceu uma vez não vale', () => {
    expect(combineReadings([])).toEqual(nothing);
    expect(combineReadings([[n136, n84, n67, ...labels]])).toEqual(nothing);
    expect(combineReadings([without84, without84])).toEqual({ systolic: 136, diastolic: null, heartRate: 67, confident: false });
  });

  test('leituras que discordam ficam sem valor, até uma ter o dobro da outra', () => {
    const wrong = [{ ...n136, text: '146' }, n84, n67, ...labels];
    const right = [n136, n84, n67, ...labels];
    expect(combineReadings([right, right, wrong, wrong])).toMatchObject({ systolic: null, diastolic: 84, confident: false });
    expect(combineReadings([right, wrong, right])).toEqual(ok(136, 84, 67));
  });

  test('foto inclinada', () => {
    const turn = ({ text, left, top, right, bottom }) => {
      const [x, y, angle] = [(left + right) / 2, (top + bottom) / 2, Math.PI / 9];
      const [u, v] = [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
      return line(text, u - 60, v - 50, u + 60, v + 50);
    };
    const turned = [n136, n67, ...labels].map(turn);
    expect(combineReadings([turned, turned])).toMatchObject({ systolic: 136, diastolic: null, heartRate: 67 });
  });

  test('sem saber de quem é o número, não escolhe', () => {
    const twice = lines => combineReadings([lines, lines]);
    // Sem o 84 e sem o rótulo PUL, o pulso não pode virar diastólica.
    expect(twice([n136, n67, labels[0], labels[1]])).toEqual(nothing);
    // Rótulo em cima do número: o 136 está mais perto de DIA.
    expect(twice([line('SYS', 0, 0, 100, 40), line('136', 0, 60, 100, 120), line('DIA', 0, 120, 100, 160), line('PUL', 0, 240, 100, 280)])).toEqual(nothing);
    // Tela de erro.
    expect(twice([line('Err 2', 0, 0, 90, 40), n136, n67, ...labels])).toEqual(nothing);
  });

  describe('leitores de dígitos', () => {
    const pass = (...readings) => ({ lines: [], readings });
    const read = (systolic, diastolic, heartRate = null) => ({ systolic, diastolic, heartRate });

    test('dois leitores na mesma leitura valem um voto só', () => {
      expect(combinePasses([pass(read(126, 67), read(126, 67))])).toEqual(nothing);
      expect(combinePasses([pass(read(126, 67)), pass(), pass(read(126, 67))])).toEqual({ ...read(126, 67), confident: false });
    });

    test('quando discordam, o campo fica vazio até um ter o dobro de votos', () => {
      const doubt = pass(read(125, 79, 72), read(129, 79, 72));
      expect(combinePasses([doubt, doubt])).toMatchObject({ systolic: null, diastolic: 79, heartRate: 72 });
      const sure = pass(read(129, 79, 72));
      expect(combinePasses([doubt, sure])).toEqual(ok(129, 79, 72));
    });

    test('somam-se ao texto, e a tela de erro anula todos', () => {
      expect(combinePasses([{ lines: [n136, n84, n67, ...labels], readings: [] }, pass(read(136, 84, 67))])).toEqual(ok(136, 84, 67));
      const error = { lines: [line('Err 2', 0, 0, 90, 40)], readings: [read(136, 84, 67)] };
      expect(combinePasses([error, error])).toEqual(nothing);
      expect(sawPulse([error])).toBe(false);
    });

    test('fora da faixa não vale', () => {
      expect(combinePasses([pass(read(136, 84, 10)), pass(read(136, 84, 10))])).toEqual({ ...read(136, 84), confident: false });
      expect(sawPulse([pass(read(136, 84, 10))])).toBe(false);
      expect(sawPulse([pass(read(136, 84)), pass(read(136, 84, 67))])).toBe(true);
    });
  });
});
