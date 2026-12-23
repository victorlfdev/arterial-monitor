const { parseTimestamp } = require('./dates');

const UUID = '[a-f\\d]{8}(?:-[a-f\\d]{4}){3}-[a-f\\d]{12}';
const UUID_KEY = new RegExp(`^${UUID}$`);
const DOSE_KEY = new RegExp(`^${UUID}\\|(.+)$`);

const isDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && parseTimestamp(value) !== null;
const isUtcInstant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value)
  && parseTimestamp(value) !== null;
const isIntegerUpTo = max => value => Number.isInteger(value) && value >= 0 && value <= max;
const isUuidKey = key => UUID_KEY.test(key);

const requiredName = [value => typeof value === 'string' && value.trim() !== '' && value.length <= 100,
  'O nome do remédio deve ser um texto de 1 a 100 caracteres.'];

// Cada campo traz o teste e a mensagem de erro. Todos são obrigatórios e nenhum outro é aceito.
const KINDS = new Map(Object.entries({
  profile: {
    isKey: key => key === 'profile',
    fields: { name: [value => typeof value === 'string' && value.length <= 80, 'O nome deve ser um texto de até 80 caracteres.'] },
  },
  reminder: {
    isKey: isUuidKey,
    fields: {
      name: requiredName,
      hour: [isIntegerUpTo(23), 'A hora do lembrete deve ser um número inteiro de 0 a 23.'],
      minute: [isIntegerUpTo(59), 'O minuto do lembrete deve ser um número inteiro de 0 a 59.'],
      enabled: [value => typeof value === 'boolean', 'O lembrete deve estar ligado (true) ou desligado (false).'],
    },
  },
  dose: {
    isKey: key => isDay(DOSE_KEY.exec(key)?.[1]),
    fields: { name: requiredName, taken_at: [isUtcInstant, 'O horário da dose deve ser uma data real em ISO 8601, no fuso UTC.'] },
  },
  week: {
    isKey: isUuidKey,
    fields: {
      started_on: [isDay, 'O início da semana deve ser uma data real, no formato AAAA-MM-DD.'],
      ended_on: [value => value === null || isDay(value), 'O fim da semana deve ser uma data real, no formato AAAA-MM-DD, ou nulo.'],
    },
  },
  pause: { isKey: isDay, fields: {} },
}));

/** Devolve o erro do tipo ou da chave, ou null. */
function itemKeyError(kind, key) {
  if (!KINDS.has(kind)) return 'Tipo de item desconhecido.';
  return typeof key === 'string' && KINDS.get(kind).isKey(key) ? null : 'A chave do item é inválida.';
}

/** Devolve o erro do conteúdo de um item de tipo já conferido, ou null. */
function itemDataError(kind, data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'O conteúdo do item é inválido.';
  const { fields } = KINDS.get(kind);
  if (Object.keys(data).some(name => !Object.hasOwn(fields, name))) return 'O item tem um campo desconhecido.';
  for (const [name, [isValid, error]] of Object.entries(fields)) {
    if (!isValid(data[name])) return error;
  }
  return null;
}

/** Texto gravado no banco. A ordem fixa dos campos permite reconhecer um reenvio comparando textos. */
function serializeItem(kind, data) {
  const values = Object.keys(KINDS.get(kind).fields)
    .map(name => [name, name === 'taken_at' ? parseTimestamp(data[name]).toISOString() : data[name]]);
  return JSON.stringify(Object.fromEntries(values));
}

module.exports = { itemKeyError, itemDataError, serializeItem };
