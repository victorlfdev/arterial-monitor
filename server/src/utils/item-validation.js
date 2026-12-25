const { parseTimestamp } = require('./dates');

const UUID = '[a-f\\d]{8}(?:-[a-f\\d]{4}){3}-[a-f\\d]{12}';
const UUID_KEY = new RegExp(`^${UUID}$`);
const DOSE_KEY = new RegExp(`^${UUID}\\|(.+)$`);

const isDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && parseTimestamp(value) !== null;
const isUtcInstant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value)
  && parseTimestamp(value) !== null;
const isIntegerBetween = (min, max) => value => Number.isInteger(value) && value >= min && value <= max;
const isTextUpTo = max => value => typeof value === 'string' && value.trim() !== '' && value.length <= max;
const isBoolean = value => typeof value === 'boolean';
const orNull = isValid => value => value === null || isValid(value);
const isUuidKey = key => typeof key === 'string' && UUID_KEY.test(key);

const requiredName = [isTextUpTo(100), 'O nome do remédio deve ser um texto de 1 a 100 caracteres.'];
const optionalDose = [orNull(isTextUpTo(60)), 'A dose deve ser um texto de 1 a 60 caracteres ou nula.'];
const takenAt = [isUtcInstant, 'O horário da dose deve ser uma data real em ISO 8601, no fuso UTC.'];

const isDoseKey = key => isDay(DOSE_KEY.exec(key)?.[1]);
const INSTANTS = ['taken_at', 'stock_at', 'skipped_at'];

// Cada campo traz o teste e a mensagem de erro. Todos são obrigatórios e nenhum outro é aceito.
// Os tipos já publicados não mudam: apps e servidores antigos recusam campos que não conhecem.
const KINDS = new Map(Object.entries({
  profile: {
    isKey: key => key === 'profile',
    fields: { name: [value => typeof value === 'string' && value.length <= 80, 'O nome deve ser um texto de até 80 caracteres.'] },
  },
  reminder: {
    isKey: isUuidKey,
    fields: {
      name: requiredName,
      hour: [isIntegerBetween(0, 23), 'A hora do lembrete deve ser um número inteiro de 0 a 23.'],
      minute: [isIntegerBetween(0, 59), 'O minuto do lembrete deve ser um número inteiro de 0 a 59.'],
      enabled: [isBoolean, 'O lembrete deve estar ligado (true) ou desligado (false).'],
    },
  },
  dose: {
    isKey: isDoseKey,
    fields: { name: requiredName, taken_at: takenAt },
  },
  week: {
    isKey: isUuidKey,
    fields: {
      started_on: [isDay, 'O início da semana deve ser uma data real, no formato AAAA-MM-DD.'],
      ended_on: [orNull(isDay), 'O fim da semana deve ser uma data real, no formato AAAA-MM-DD, ou nulo.'],
    },
  },
  pause: { isKey: isDay, fields: {} },
  about: {
    isKey: key => key === 'about',
    fields: {
      birth_date: [orNull(isDay), 'A data de nascimento deve ser uma data real, no formato AAAA-MM-DD, ou nula.'],
      purpose: [orNull(value => ['pressure', 'medication', 'appointment'].includes(value)), 'O motivo de uso deve ser pressure, medication, appointment ou nulo.'],
      pregnant: [orNull(isBoolean), 'A gravidez deve ser true, false ou nula.'],
    },
  },
  sex: {
    isKey: key => key === 'sex',
    fields: { sex: [value => ['female', 'male', 'undisclosed'].includes(value), 'O sexo deve ser female, male ou undisclosed.'] },
  },
  plan: {
    isKey: isUuidKey,
    fields: {
      dose: optionalDose,
      weekdays: [isIntegerBetween(1, 127), 'Os dias da semana devem ser um número inteiro de 1 a 127.'],
      since: [orNull(isDay), 'O início do esquema deve ser uma data real, no formato AAAA-MM-DD, ou nulo.'],
      ends_on: [orNull(isDay), 'O último dia deve ser uma data real, no formato AAAA-MM-DD, ou nulo.'],
      alarm: [isBoolean, 'O alarme deve estar ligado (true) ou desligado (false).'],
      stock: [orNull(isIntegerBetween(0, 9999)), 'O estoque deve ser um número inteiro de 0 a 9999 ou nulo.'],
      stock_at: [orNull(isUtcInstant), 'O horário do estoque deve ser uma data real em ISO 8601, no fuso UTC, ou nulo.'],
      units: [isIntegerBetween(1, 20), 'Os comprimidos por dose devem ser um número inteiro de 1 a 20.'],
    },
    check: ({ stock, stock_at }) => ((stock === null) === (stock_at === null) ? null : 'O estoque e o horário dele devem vir juntos.'),
  },
  skip: {
    isKey: isDoseKey,
    fields: {
      name: requiredName,
      reason: [orNull(isTextUpTo(200)), 'O motivo deve ser um texto de 1 a 200 caracteres ou nulo.'],
      skipped_at: [isUtcInstant, 'O horário em que a dose foi pulada deve ser uma data real em ISO 8601, no fuso UTC.'],
    },
  },
  // O ciclo de um lembrete, com a mesma chave dele: fica fora de `plan` porque aquele tipo já foi publicado.
  cycle: {
    isKey: isUuidKey,
    fields: {
      every_days: [isIntegerBetween(2, 90), 'O intervalo entre os dias deve ser um número inteiro de 2 a 90.'],
      start: [isDay, 'O primeiro dia do ciclo deve ser uma data real, no formato AAAA-MM-DD.'],
    },
  },
  as_needed: {
    isKey: isUuidKey,
    fields: {
      name: requiredName,
      dose: optionalDose,
      min_hours: [orNull(isIntegerBetween(1, 72)), 'O intervalo mínimo deve ser um número inteiro de 1 a 72 horas ou nulo.'],
    },
  },
  // Repete nome e dose porque a tomada continua no histórico depois que o remédio é excluído.
  intake: {
    isKey: isUuidKey,
    fields: {
      medication_key: [isUuidKey, 'O identificador do remédio tomado é inválido.'],
      name: requiredName,
      dose: optionalDose,
      taken_at: takenAt,
    },
  },
}));

/** Devolve o erro do tipo ou da chave, ou null. */
function itemKeyError(kind, key) {
  if (!KINDS.has(kind)) return 'Tipo de item desconhecido.';
  return typeof key === 'string' && KINDS.get(kind).isKey(key) ? null : 'A chave do item é inválida.';
}

/** Devolve o erro do conteúdo de um item de tipo já conferido, ou null. */
function itemDataError(kind, data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'O conteúdo do item é inválido.';
  const { fields, check } = KINDS.get(kind);
  if (Object.keys(data).some(name => !Object.hasOwn(fields, name))) return 'O item tem um campo desconhecido.';
  for (const [name, [isValid, error]] of Object.entries(fields)) {
    if (!isValid(data[name])) return error;
  }
  return check?.(data) ?? null;
}

/** Texto gravado no banco. A ordem fixa dos campos permite reconhecer um reenvio comparando textos. */
function serializeItem(kind, data) {
  const values = Object.keys(KINDS.get(kind).fields)
    .map(name => [name, INSTANTS.includes(name) && data[name] !== null ? parseTimestamp(data[name]).toISOString() : data[name]]);
  return JSON.stringify(Object.fromEntries(values));
}

module.exports = { itemKeyError, itemDataError, serializeItem };
