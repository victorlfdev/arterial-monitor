const { readingStreaks, summarizeReadings } = require('../readingStats');
const today = new Date(2026, 9, 28, 18);
const reading = day => ({ created_at: new Date(2026, 9, day, 8).toISOString() });

test('seven measurements on one day do not unlock a seven-day streak', () => {
  expect(readingStreaks(Array.from({ length: 7 }, () => reading(28)), today)).toEqual({ current: 1, longest: 1 });
});
test('historical streaks remain achieved after a missed day', () => {
  const readings = Array.from({ length: 7 }, (_, i) => reading(10 + i));
  expect(readingStreaks(readings, today)).toEqual({ current: 0, longest: 7 });
});
test('yesterday remains active until today is missed', () => {
  expect(readingStreaks([reading(27), reading(26), reading(25)], today)).toEqual({ current: 3, longest: 3 });
});
test('invalid and future dates do not corrupt progress', () => {
  expect(readingStreaks([{ created_at: 'invalid' }, reading(29)], today)).toEqual({ current: 0, longest: 0 });
});
test('statistics work offline and exclude missing heart rates', () => {
  expect(summarizeReadings([{ systolic: 120, diastolic: 80, heart_rate: null }, { systolic: 130, diastolic: 90, heart_rate: 60 }]))
    .toMatchObject({ count: 2, systolic: { avg: 125, min: 120, max: 130 }, heart_rate: { avg: 60, min: 60, max: 60 } });
  expect(summarizeReadings([]).heart_rate).toEqual({ avg: null, min: null, max: null });
});
