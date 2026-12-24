const fs = require('fs');
const path = require('path');
const { randomUUID } = require('node:crypto');
const sqlite3 = require('sqlite3');
const { run, getSingle } = require('../utils/db-helpers');

const DAY_MS = 24 * 60 * 60 * 1000;

function openDatabase(file, mode) {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(file, mode, error => (error ? reject(error) : resolve(db)));
  });
}

function closeDatabase(db) {
  return new Promise((resolve, reject) => db.close(error => (error ? reject(error) : resolve())));
}

// O nome começa pelo tipo e segue com a data ISO: a ordem alfabética é a cronológica.
function listBackups(dir, kind, name = 'readings') {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(entry => entry.startsWith(`${name}-${kind}-`) && entry.endsWith('.db'))
    .sort()
    .map(entry => path.join(dir, entry));
}

/**
 * Confere a cópia e troca o database_id dela. Se um dia for restaurada, os
 * celulares percebem que o banco mudou e reenviam o que foi medido depois dela.
 * A cópia das contas fica sem sessões nem vínculos de família, para não reviver um acesso já encerrado.
 */
async function finishCopy(file) {
  const copy = await openDatabase(file, sqlite3.OPEN_READWRITE);
  try {
    const { quick_check } = await getSingle(copy, 'PRAGMA quick_check');
    if (quick_check !== 'ok') throw new Error(`A cópia de segurança está corrompida: ${quick_check}`);
    const has = table => getSingle(copy, "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [table]);
    if (await has('sync_state')) await run(copy, 'UPDATE sync_state SET database_id = ?', [randomUUID()]);
    let emptied = false;
    for (const table of ['sessions', 'family_links']) {
      if (!await has(table)) continue;
      await run(copy, `DELETE FROM ${table}`);
      emptied = true;
    }
    // Sem isto, as linhas apagadas continuam legíveis nas páginas livres do arquivo.
    if (emptied) await run(copy, 'VACUUM');
  } finally {
    await closeDatabase(copy);
  }
}

/**
 * Copia o banco com VACUUM INTO. Não pode rodar dentro de uma transação.
 * Com `keep`, apaga as cópias mais antigas do mesmo tipo, só depois de a nova estar pronta.
 */
async function createBackup(db, dir, { name = 'readings', kind, keep, now = new Date() }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}-${kind}-${now.toISOString().replace(/[:.]/g, '-')}.db`);
  const temporary = `${file}.tmp`;
  fs.rmSync(temporary, { force: true });
  try {
    await run(db, 'VACUUM INTO ?', [temporary]);
    await finishCopy(temporary);
    fs.renameSync(temporary, file);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
  if (keep) {
    for (const old of listBackups(dir, kind, name).slice(0, -keep)) fs.rmSync(old, { force: true });
  }
  return file;
}

function isBackupDue(dir, name = 'readings', now = Date.now()) {
  const latest = listBackups(dir, 'auto', name).at(-1);
  return !latest || now - fs.statSync(latest).mtimeMs >= DAY_MS;
}

module.exports = { createBackup, listBackups, isBackupDue, openDatabase, closeDatabase };
