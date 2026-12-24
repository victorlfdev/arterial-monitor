// Arquivos da cópia: gerar, compartilhar e escolher. O que entra no banco é testado no store.
const { openDevice } = require('./support/device');

let files;
let picked;
let Sharing;
function open(os = 'android') {
  const device = openDevice();
  files = new Map();
  Sharing = { isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => {}) };
  class File {
    constructor(...parts) { this.uri = parts.map(part => part.uri ?? part).join('/'); }
    create() { files.set(this.uri, ''); }
    write(text) { files.set(this.uri, text); }
    async text() { return files.get(this.uri); }
    delete() { files.delete(this.uri); }
  }
  class Directory {
    constructor(...parts) { this.uri = parts.map(part => part.uri ?? part).join('/'); }
    get exists() { return [...files.keys()].some(uri => uri.startsWith(this.uri)); }
    create() {}
    delete() { for (const uri of files.keys()) if (uri.startsWith(this.uri)) files.delete(uri); }
  }
  jest.doMock('expo-file-system', () => ({ File, Directory, Paths: { cache: 'cache' } }));
  jest.doMock('expo-sharing', () => Sharing);
  jest.doMock('expo-document-picker', () => ({ getDocumentAsync: async () => picked }));
  require('react-native').Platform.OS = os;
  return { ...device, backup: require('../backup') };
}

test('gera um arquivo com data no nome, compartilha e não acumula cópias', async () => {
  const { backup, local } = open();
  await local.saveReading({ systolic: 120, diastolic: 80 });
  files.set('cache/copia/antiga.json', 'x');
  await backup.shareBackup();
  const [[uri, content]] = [...files];
  expect([files.size, uri]).toEqual([1, expect.stringMatching(/^cache\/copia\/pressaoviva-\d{4}-\d\d-\d\d\.json$/)]);
  expect(JSON.parse(content).data.readings).toHaveLength(1);
  expect(Sharing.shareAsync).toHaveBeenCalledWith(uri, expect.objectContaining({ mimeType: 'application/json' }));
  Sharing.shareAsync.mockRejectedValueOnce(new Error('nativo'));
  await expect(backup.shareBackup()).rejects.toThrow('Não foi possível gerar a cópia');
});

test('escolher devolve o conteúdo e apaga a cópia temporária; desistir devolve null', async () => {
  const { backup } = open();
  files.set('cache/escolhido', 'conteúdo');
  picked = { canceled: false, assets: [{ uri: 'cache/escolhido', size: 10 }] };
  expect(await backup.pickBackup()).toBe('conteúdo');
  expect(files.size).toBe(0);
  picked = { canceled: false, assets: [{ uri: 'x', size: 60 * 1024 * 1024 }] };
  await expect(backup.pickBackup()).rejects.toThrow('grande demais');
  picked = { canceled: true, assets: null };
  expect(await backup.pickBackup()).toBeNull();
});

test('na web, escolhe pelo navegador e baixa com um link', async () => {
  const { backup } = open('web');
  picked = { canceled: false, assets: [{ uri: 'blob:x', file: { text: async () => 'da web' } }] };
  expect(await backup.pickBackup()).toBe('da web');
  const link = { click: jest.fn() };
  const { createObjectURL, revokeObjectURL } = URL;
  global.document = { createElement: () => link };
  Object.assign(URL, { createObjectURL: () => 'blob:copia', revokeObjectURL: jest.fn() });
  const timer = jest.spyOn(global, 'setTimeout').mockImplementation(() => 0);
  await backup.shareBackup().finally(() => {
    timer.mockRestore();
    delete global.document;
    Object.assign(URL, { createObjectURL, revokeObjectURL });
  });
  expect([link.href, link.download, link.click.mock.calls.length]).toEqual(['blob:copia', expect.stringMatching(/^pressaoviva-.*\.json$/), 1]);
});
