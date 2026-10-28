/**
 * Input sanitization functions extracted from route handlers.
 * Used to prevent XSS attacks by escaping HTML special characters.
 */

function sanitizeString(str) {
  if (typeof str !== 'string') return str;
  return str.replace(/[<>&"']/g, (char) => {
    const escapes = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#x27;' };
    return escapes[char];
  });
}

function sanitizeInput(body = {}) {
  body = body || {};
  return {
    ...body,
    symptoms: sanitizeString(body.symptoms),
    notes: sanitizeString(body.notes),
    medication_name: sanitizeString(body.medication_name),
    arm: sanitizeString(body.arm),
  };
}

function sanitizeMedicationInput(body = {}) {
  body = body || {};
  return {
    ...body,
    name: sanitizeString(body.name),
  };
}

/**
 * Validate blood pressure reading values.
 * Returns { valid: true } or { valid: false, error: string }.
 */
function validateReading(body) {
  const { systolic, diastolic, heart_rate } = body;

  if (systolic === undefined || diastolic === undefined) {
    return { valid: false, error: 'Systolic and diastolic pressure are required and must be positive values' };
  }

  if (!Number.isInteger(systolic) || !Number.isInteger(diastolic)) {
    return { valid: false, error: 'Systolic and diastolic pressure must be integers' };
  }

  if (systolic < 20 || diastolic < 10) {
    return { valid: false, error: 'Pressure values are too low to be physiologically possible' };
  }

  if (systolic > 500 || diastolic > 300) {
    return { valid: false, error: 'Pressure values are outside realistic physiological range' };
  }

  if (systolic <= diastolic) {
    return { valid: false, error: 'Systolic pressure must be greater than diastolic pressure' };
  }

  if (heart_rate != null && (!Number.isInteger(heart_rate) || heart_rate < 20 || heart_rate > 300)) {
    return { valid: false, error: 'Heart rate must be an integer between 20 and 300' };
  }

  if (body.medication_used != null && ![0, 1, false, true].includes(body.medication_used)) {
    return { valid: false, error: 'Medication used must be a boolean or 0/1' };
  }
  if (body.arm != null && !['', 'left', 'right'].includes(body.arm)) {
    return { valid: false, error: 'Arm must be left or right' };
  }
  for (const field of ['medication_name', 'symptoms', 'notes']) {
    if (body[field] != null && typeof body[field] !== 'string') {
      return { valid: false, error: `${field} must be text` };
    }
  }
  if (body.client_id != null && (typeof body.client_id !== 'string' || !body.client_id || body.client_id.length > 128)) {
    return { valid: false, error: 'Invalid client ID' };
  }
  if (body.created_at != null && (typeof body.created_at !== 'string' || !Number.isFinite(Date.parse(body.created_at)))) {
    return { valid: false, error: 'Invalid creation timestamp' };
  }
  return { valid: true };
}

/**
 * Validate reading updates (allows partial updates).
 */
function validateReadingUpdate(body, existing) {
  return validateReading({ ...existing, ...body });
}

module.exports = {
  sanitizeString,
  sanitizeInput,
  sanitizeMedicationInput,
  validateReading,
  validateReadingUpdate,
};
