const { validateReading, validateReadingUpdate } = require('../utils/validation');

describe('validateReading', () => {
  it('rejects missing systolic', () => {
    expect(validateReading({ diastolic: 80 })).toEqual({ valid: false, error: expect.any(String) });
  });

  it('rejects missing diastolic', () => {
    expect(validateReading({ systolic: 120 })).toEqual({ valid: false, error: expect.any(String) });
  });

  it('rejects non-integer values', () => {
    expect(validateReading({ systolic: 120.5, diastolic: 80 })).toEqual({ valid: false, error: expect.any(String) });
    expect(validateReading({ systolic: '120', diastolic: 80 }).valid).toBe(false);
  });

  it('rejects values below minimum', () => {
    expect(validateReading({ systolic: 10, diastolic: 5 }).valid).toBe(false);
    expect(validateReading({ systolic: 20, diastolic: 10 }).valid).toBe(true);
  });

  it('rejects values above maximum', () => {
    expect(validateReading({ systolic: 700, diastolic: 200 }).valid).toBe(false);
    expect(validateReading({ systolic: 120, diastolic: 450 }).valid).toBe(false);
  });

  it('rejects systolic <= diastolic', () => {
    expect(validateReading({ systolic: 120, diastolic: 120 }).valid).toBe(false);
    expect(validateReading({ systolic: 80, diastolic: 120 }).valid).toBe(false);
  });

  it('accepts valid readings', () => {
    const result = validateReading({ systolic: 120, diastolic: 80 });
    expect(result.valid).toBe(true);
  });

  it('validates heart_rate bounds when provided', () => {
    expect(validateReading({ systolic: 120, diastolic: 80, heart_rate: 500 }).valid).toBe(false);
    expect(validateReading({ systolic: 120, diastolic: 80, heart_rate: -1 }).valid).toBe(false);
    expect(validateReading({ systolic: 120, diastolic: 80, heart_rate: 60 }).valid).toBe(true);
    expect(validateReading({ systolic: 120, diastolic: 80, heart_rate: 300 }).valid).toBe(true);
  });
});

describe('validateReadingUpdate', () => {
  const existing = { systolic: 130, diastolic: 85 };

  it('uses existing values when fields not provided', () => {
    const result = validateReadingUpdate({}, existing);
    expect(result.valid).toBe(true);
  });

  it('validates partial updates', () => {
    expect(validateReadingUpdate({ systolic: 150 }, existing).valid).toBe(true);
    expect(validateReadingUpdate({ diastolic: 95 }, existing).valid).toBe(true);
    expect(validateReadingUpdate({ systolic: 80, diastolic: 85 }, existing).valid).toBe(false);
  });

  it('lets a legacy reading outside current rules be edited', () => {
    expect(validateReadingUpdate({ notes: 'ok' }, { systolic: 80, diastolic: 85 }).valid).toBe(true);
  });
});
