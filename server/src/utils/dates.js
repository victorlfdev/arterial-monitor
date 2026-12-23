const PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s?(Z|[+-]\d{2}:?\d{2})?)?$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Converte uma data ISO para um Date. Sem fuso, o horário é UTC: é assim que o
 * SQLite gravava ("YYYY-MM-DD HH:MM:SS") e não depende do fuso do servidor.
 * Devolve null se o texto não for uma data real (ex.: 30 de fevereiro).
 */
function parseTimestamp(value) {
  const match = typeof value === 'string' && PATTERN.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hour = '00', minute = '00', second = '00', fraction = '', zone = 'Z'] = match;
  const wall = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}.${fraction.slice(0, 3).padEnd(3, '0')}Z`);
  if (Number.isNaN(wall.getTime()) || wall.getUTCDate() !== Number(day) || wall.getUTCHours() !== Number(hour)) return null;
  if (zone.toUpperCase() === 'Z') return wall;
  const hours = Number(zone.slice(1, 3));
  const minutes = Number(zone.slice(-2));
  if (hours > 14 || minutes > 59) return null;
  const offset = (hours * 60 + minutes) * 60000;
  return new Date(wall.getTime() + (zone[0] === '-' ? offset : -offset));
}

function isDateOnly(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

module.exports = { parseTimestamp, isDateOnly, DAY_MS };
