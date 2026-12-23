// Um "aparelho" de teste: SQLite real em memória e módulos do app recém-carregados.
const { DatabaseSync } = require('node:sqlite');
const nodeCrypto = require('node:crypto');

function createAdapter(database) {
  const wait = () => new Promise(resolve => setImmediate(resolve));
  return {
    execAsync: async sql => { await wait(); database.exec(sql); },
    getAllAsync: async (sql, params = []) => { await wait(); return database.prepare(sql).all(...params).map(row => ({ ...row })); },
    runAsync: async (sql, params = []) => {
      await wait();
      const result = database.prepare(sql).run(...params);
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    closeAsync: async () => {},
  };
}

/** Abre o app sobre um banco. Chamar de novo com o mesmo banco simula fechar e abrir o app. */
function openDevice(database = new DatabaseSync(':memory:'), { storage = new Map(), url = 'http://servidor-a', token = null } = {}) {
  const device = { database, storage, adapter: createAdapter(database) };
  if (!storage.has('@pressao_arterial_server_url')) storage.set('@pressao_arterial_server_url', url);
  if (token) storage.set('@pressao_arterial_server_token', token);
  jest.resetModules();
  jest.doMock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn(async () => device.adapter) }));
  jest.doMock('expo-crypto', () => ({ getRandomValues: array => nodeCrypto.getRandomValues(array) }));
  jest.doMock('@react-native-async-storage/async-storage', () => ({
    getItem: async key => storage.get(key) ?? null,
    setItem: async (key, value) => { storage.set(key, value); },
    removeItem: async key => { storage.delete(key); },
  }));
  device.local = require('../../localDB');
  device.sync = require('../../sync');
  device.server = require('../../../constants/server');
  device.rows = () => database.prepare('SELECT * FROM readings ORDER BY id').all().map(row => ({ ...row }));
  return device;
}

module.exports = { openDevice, DatabaseSync };
