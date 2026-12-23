const { parseMonitorText } = require('../ocr');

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
