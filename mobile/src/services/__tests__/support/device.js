// Um "aparelho" de teste: SQLite real em memória e módulos do app recém-carregados.
const { DatabaseSync } = require('node:sqlite');
const nodeCrypto = require('node:crypto');

const GUEST_FILE = 'bp-monitor.db';
const SESSION_KEY = 'pressaoviva_sessao';
const REGISTRY_KEY = '@pressao_arterial_arquivos';
const ANA = { id: '11111111-1111-4111-8111-111111111111', email: 'ana@example.com', name: 'Ana' };

function createAdapter(database) {
  const wait = () => new Promise(resolve => setImmediate(resolve));
  const adapter = { closed: false };
  const check = async () => { await wait(); if (adapter.closed) throw new Error('banco fechado'); };
  return Object.assign(adapter, {
    execAsync: async sql => { await check(); database.exec(sql); },
    getAllAsync: async (sql, params = []) => { await check(); return database.prepare(sql).all(...params).map(row => ({ ...row })); },
    runAsync: async (sql, params = []) => {
      await check();
      const result = database.prepare(sql).run(...params);
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    closeAsync: async () => { await wait(); adapter.closed = true; },
  });
}

/**
 * Abre o app sobre os arquivos de um aparelho. Passar `previous` simula fechar e abrir o app.
 * Sem `guest`, já há uma conta com sessão e o arquivo `database` é dela.
 */
function openDevice(database = new DatabaseSync(':memory:'), {
  storage = new Map(), secure = new Map(), files = new Map([[GUEST_FILE, database]]),
  url = 'http://servidor-a', token = 'token-ana', account = ANA, guest = false, previous = null,
  alarm = null,
} = {}) {
  if (previous) ({ storage, secure, files, database } = previous);
  const device = { database, storage, secure, files, adapter: createAdapter(database), failSecure: false };
  if (!previous) {
    if (!storage.has('@pressao_arterial_server_url')) storage.set('@pressao_arterial_server_url', url);
    if (!guest) {
      storage.set(REGISTRY_KEY, JSON.stringify({
        active: GUEST_FILE, guest: 'bp-monitor-visitante.db', accounts: { [account.id]: { file: GUEST_FILE, email: account.email, name: account.name } },
      }));
    }
  }
  device.connect = (nextUrl, nextToken = token) => { secure.set(SESSION_KEY, JSON.stringify({ url: nextUrl, token: nextToken, account })); };
  if (!previous && !guest) device.connect(url);

  jest.resetModules();
  jest.doMock('expo-sqlite', () => ({
    openDatabaseAsync: jest.fn(async name => {
      if (device.failOpen?.(name)) throw new Error('disk I/O error');
      if (!files.has(name)) files.set(name, new DatabaseSync(':memory:'));
      return name === GUEST_FILE && !device.adapter.closed ? device.adapter : createAdapter(files.get(name));
    }),
    deleteDatabaseAsync: jest.fn(async name => {
      if (device.failDelete) throw new Error('arquivo em uso');
      if (!files.delete(name)) throw new Error('arquivo não encontrado');
    }),
  }));
  jest.doMock('../../alarm-module', () => ({ alarm }));
  // O pacote real troca o fetch global, que aqui é o servidor de teste.
  jest.doMock('expo', () => ({ requireOptionalNativeModule: () => null }));
  jest.doMock('expo-crypto', () => ({ getRandomValues: array => nodeCrypto.getRandomValues(array) }));
  jest.doMock('expo-constants', () => ({ __esModule: true, default: { deviceName: 'Celular de teste', expoConfig: {} } }));
  jest.doMock('@react-native-async-storage/async-storage', () => ({
    getItem: async key => storage.get(key) ?? null,
    setItem: async (key, value) => {
      if (device.failStorage?.(key)) throw new Error('disco cheio');
      storage.set(key, value);
    },
    removeItem: async key => { storage.delete(key); },
  }));
  const secureCall = task => async (...args) => {
    if (device.failSecure) throw new Error('cofre indisponível');
    return task(...args);
  };
  jest.doMock('expo-secure-store', () => ({
    isAvailableAsync: async () => true,
    getItemAsync: secureCall(key => secure.get(key) ?? null),
    setItemAsync: secureCall((key, value) => { secure.set(key, value); }),
    deleteItemAsync: secureCall(key => { secure.delete(key); }),
  }));
  device.local = require('../../localDB');
  device.sync = require('../../sync');
  // O cofre é carregado sob demanda: sem isto, um aparelho usaria o do próximo que o teste abrisse.
  // Abra aparelhos de contas diferentes com ao menos uma espera entre eles.
  void require('../../session').readSession().catch(() => {});
  device.server = require('../../../constants/server');
  device.registry = () => JSON.parse(storage.get(REGISTRY_KEY) ?? 'null');
  device.session = () => JSON.parse(secure.get(SESSION_KEY) ?? 'null');
  device.rows = (file = GUEST_FILE) => (files.has(file)
    ? files.get(file).prepare('SELECT * FROM readings ORDER BY id').all().map(row => ({ ...row })) : []);
  return device;
}

module.exports = { openDevice, DatabaseSync, ANA, GUEST_FILE, REGISTRY_KEY, SESSION_KEY };
