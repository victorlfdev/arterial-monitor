/* global __dirname */
import fs from 'node:fs';
import path from 'node:path';

// Duas abas com index disputam a rota "/", e o app pode abrir na aba errada.
test('só a aba Início responde pela rota "/"', () => {
  const app = path.resolve(__dirname, '../app');
  const groups = fs.readdirSync(app).filter(name => name.startsWith('('));
  expect(groups.length).toBeGreaterThan(1);
  expect(groups.filter(group => fs.existsSync(path.join(app, group, 'index.tsx')))).toEqual(['(home)']);
});
