const { parseTimestamp, DAY_MS } = require('./dates');

const MAX_TEXT_LENGTH = 2000;
const MAX_MEDICATION_NAME_LENGTH = 200;
const MAX_CLIENT_ID_LENGTH = 128;
const TEXT_FIELDS = { medication_name: 'O nome do medicamento', symptoms: 'O campo de sintomas', notes: 'O campo de observações' };
const READING_FIELDS = ['systolic', 'diastolic', 'heart_rate', 'medication_used', 'medication_name', 'symptoms', 'notes', 'arm', 'created_at'];

const invalid = error => ({ valid: false, error });

function isValidClientId(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_CLIENT_ID_LENGTH;
}

function validatePressure({ systolic, diastolic }) {
  if (systolic == null || diastolic == null) return 'Informe a pressão máxima (sistólica) e a mínima (diastólica).';
  if (!Number.isInteger(systolic) || !Number.isInteger(diastolic)) return 'A pressão deve ser informada em números inteiros.';
  if (systolic < 20 || diastolic < 10) return 'Os valores de pressão são baixos demais para serem reais.';
  if (systolic > 500 || diastolic > 300) return 'Os valores de pressão são altos demais para serem reais.';
  if (systolic <= diastolic) return 'A pressão máxima deve ser maior que a mínima.';
  return null;
}

function validateOptionalFields(body, now) {
  const { heart_rate, medication_used, arm, created_at } = body;
  if (heart_rate != null && (!Number.isInteger(heart_rate) || heart_rate < 20 || heart_rate > 300)) {
    return 'Os batimentos devem ser um número inteiro entre 20 e 300.';
  }
  if (medication_used != null && ![0, 1, false, true].includes(medication_used)) {
    return 'O uso de medicamento deve ser sim, não ou não informado.';
  }
  if (arm != null && !['', 'left', 'right'].includes(arm)) return 'O braço deve ser left ou right.';
  for (const [field, label] of Object.entries(TEXT_FIELDS)) {
    if (body[field] == null) continue;
    if (typeof body[field] !== 'string') return `${label} deve ser um texto.`;
    if (body[field].length > MAX_TEXT_LENGTH) return `${label} deve ter no máximo ${MAX_TEXT_LENGTH} caracteres.`;
  }
  if (created_at != null) {
    const date = parseTimestamp(created_at);
    if (!date || date.getUTCFullYear() < 1900) return 'A data da medição é inválida.';
    if (date.getTime() > now + DAY_MS) return 'A data da medição está no futuro.';
  }
  return null;
}

function validateReading(body, now = Date.now()) {
  const error = validatePressure(body)
    || validateOptionalFields(body, now)
    || (body.client_id != null && !isValidClientId(body.client_id) ? 'O identificador da medição é inválido.' : null);
  return error ? invalid(error) : { valid: true };
}

/**
 * Valida uma edição parcial. Só os campos enviados contam: uma medição antiga
 * que não siga as regras atuais continua podendo ser corrigida.
 */
function validateReadingUpdate(body, existing, now = Date.now()) {
  const pressureSent = body.systolic !== undefined || body.diastolic !== undefined;
  const error = (pressureSent && validatePressure({
    systolic: body.systolic === undefined ? existing.systolic : body.systolic,
    diastolic: body.diastolic === undefined ? existing.diastolic : body.diastolic,
  })) || validateOptionalFields(body, now);
  return error ? invalid(error) : { valid: true };
}

/** Campos enviados, já validados, no formato gravado no banco. Ausentes ficam de fora. */
function normalizeReading(body) {
  const fields = {};
  for (const field of READING_FIELDS) {
    if (body[field] !== undefined) fields[field] = body[field] === '' ? null : body[field];
  }
  if (fields.medication_used != null) fields.medication_used = Number(fields.medication_used);
  if (fields.created_at != null) fields.created_at = parseTimestamp(fields.created_at).toISOString();
  else delete fields.created_at;
  return fields;
}

module.exports = {
  MAX_TEXT_LENGTH,
  MAX_MEDICATION_NAME_LENGTH,
  isValidClientId,
  validateReading,
  validateReadingUpdate,
  normalizeReading,
};
