const { openDevice } = require('./support/device');

function open(platform = 'android') {
  const device = openDevice();
  require('react-native').Platform.OS = platform;
  return device;
}

describe('leitura por foto', () => {
  const picker = result => ({
    requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
    launchCameraAsync: jest.fn(async () => result), launchImageLibraryAsync: jest.fn(async () => result),
  });
  function load(platform, imagePicker, extract = async () => [], visor = null) {
    open(platform);
    jest.doMock('expo', () => ({ requireOptionalNativeModule: name => (name === 'Visor' ? visor : { isSupported: true }) }));
    jest.doMock('expo-image-picker', () => imagePicker);
    jest.doMock('expo-text-extractor', () => ({ extractTextFromImage: extract }));
    return require('../ocr');
  }

  test('lê, cancela e explica as falhas', async () => {
    const photo = picker({ canceled: false, assets: [{ uri: 'file:///foto.jpg' }] });
    expect(await load('android', photo, async () => ['SYS 128', 'DIA 82', 'PUL 71']).readMonitor('camera')).toEqual({ systolic: 128, diastolic: 82, heartRate: 71, confident: true });
    expect(await load('ios', picker({ canceled: true, assets: null })).readMonitor('library')).toBeNull();
    photo.requestCameraPermissionsAsync.mockResolvedValue({ granted: false });
    await expect(load('android', photo).readMonitor('camera')).rejects.toThrow('Permita o uso da câmera');
    await expect(load('android', photo, async () => { throw new Error('ML Kit'); }).readMonitor('library')).rejects.toThrow('Digite os números');
  });

  test('com o módulo próprio, repete a leitura só até os números se confirmarem', async () => {
    const line = (text, left, top) => ({ text, left, top, right: left + 100, bottom: top + 80 });
    const labels = [line('SYS', 500, 0), line('DIA', 500, 200), line('PUL', 500, 400)];
    const [systolic, diastolic, pulse] = [line('136', 200, 0), line('84', 200, 200), line('67', 200, 400)];
    const photo = picker({ canceled: false, assets: [{ uri: 'file:///foto.jpg' }] });
    const pass = (lines, ...readings) => ({ lines, readings });
    const read = jest.fn(async () => pass([...labels, systolic, diastolic, pulse]))
      .mockResolvedValueOnce(pass([...labels, systolic, pulse]));
    const ocr = load('android', photo, undefined, { read });
    expect(await ocr.readMonitor('library')).toEqual({ systolic: 136, diastolic: 84, heartRate: 67, confident: true });
    expect(read).toHaveBeenCalledTimes(3);
    read.mockReset().mockResolvedValue(pass([...labels, systolic, pulse]));
    expect(await ocr.readMonitor('library')).toEqual({ systolic: 136, diastolic: null, heartRate: 67, confident: false });
    expect(read).toHaveBeenCalledTimes(9);
    // Aparelho que não mostra o pulso: não repete todas as leituras à procura dele.
    read.mockReset().mockResolvedValue(pass(labels, { systolic: 126, diastolic: 67, heartRate: null }));
    expect(await ocr.readMonitor('library')).toEqual({ systolic: 126, diastolic: 67, heartRate: null, confident: false });
    expect(read).toHaveBeenCalledTimes(3);
  });

  test('indisponível na web', async () => {
    const ocr = load('web', picker({ canceled: true }));
    expect(ocr.isOcrAvailable()).toBe(false);
    await expect(ocr.readMonitor('camera')).rejects.toThrow('não está disponível');
  });
});

describe('relatório', () => {
  test('gera o PDF só com o período pedido e compartilha', async () => {
    const device = open();
    const print = { printToFileAsync: jest.fn(async () => ({ uri: 'file:///r.pdf' })), printAsync: jest.fn() };
    const sharing = { isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn() };
    jest.doMock('expo-print', () => print);
    jest.doMock('expo-sharing', () => sharing);
    const { shareReport } = require('../report');
    await expect(shareReport({ days: 7 })).rejects.toThrow('Não há medições neste período');
    await device.local.saveReading({ systolic: 131, diastolic: 81 });
    await device.local.saveReading({ systolic: 177, diastolic: 81, created_at: '2020-01-01T16:00:00Z' });
    await shareReport({ days: 7, name: 'Maria' });
    const [{ html }] = print.printToFileAsync.mock.calls[0];
    expect(html).toContain('131/81');
    expect(html).not.toContain('177');
    expect(sharing.shareAsync).toHaveBeenCalledWith('file:///r.pdf', expect.objectContaining({ mimeType: 'application/pdf' }));
    // No iOS só esta opção dá margem à página.
    expect(print.printToFileAsync.mock.calls[0][0].margins.left).toBeGreaterThan(30);
    await shareReport({ week: { started_on: '2020-01-01', ended_on: null } });
    expect(print.printToFileAsync.mock.calls[1][0].html).toContain('177/81');
    const { id } = await device.local.saveReminder({ name: 'Losartana', hour: 12, minute: 0, enabled: true });
    await device.local.markDose(id, 'taken', new Date());
    await shareReport({ days: 7 });
    expect(print.printToFileAsync.mock.lastCall[0].html).not.toContain('Doses marcadas');
    await shareReport({ days: 7, includeDoses: true });
    expect(print.printToFileAsync.mock.lastCall[0].html).toContain('Doses marcadas');
    sharing.isAvailableAsync.mockResolvedValue(false);
    await shareReport({ days: 7 });
    expect(print.printAsync).toHaveBeenCalledWith({ uri: 'file:///r.pdf' });
  });
});
