const { dueDoses } = require('../due-doses');

const at = (hour, minute = 0, day = 24) => new Date(2026, 11, day, hour, minute);
const dose = (id, name, hour, extra = {}) => ({ id, name, hour, minute: 0, takenAt: null, skippedAt: null, plan: { since: null }, ...extra });
const split = (doses, now) => {
  const { now: current, at: when, unmarked, others } = dueDoses(doses, now);
  const ids = list => list.map(({ id }) => id);
  return { now: ids(current), at: when && when.getHours(), unmarked: ids(unmarked), others: ids(others) };
};

test('entra na hora exata e fica até ser marcada', () => {
  const doses = [dose(1, 'Losartana', 8), dose(2, 'Hidroclorotiazida', 8), dose(3, 'Anlodipino', 20)];
  expect(split(doses, at(7, 59))).toEqual({ now: [], at: null, unmarked: [], others: [1, 2, 3] });
  expect(split(doses, at(8))).toEqual({ now: [1, 2], at: 8, unmarked: [], others: [3] });
  expect(split(doses, at(19, 59)).now).toEqual([1, 2]);
  doses[0].takenAt = 'x';
  doses[1].skippedAt = 'x';
  expect(split(doses, at(9))).toEqual({ now: [], at: null, unmarked: [], others: [1, 2, 3] });
});

test('vale o horário mais recente; o anterior volta quando este é resolvido', () => {
  const doses = [dose(1, 'Losartana', 8), dose(2, 'Metformina', 12)];
  expect(split(doses, at(12))).toEqual({ now: [2], at: 12, unmarked: [1], others: [] });
  doses[1].takenAt = 'x';
  expect(split(doses, at(12, 5))).toEqual({ now: [1], at: 8, unmarked: [], others: [2] });
});

test('o mesmo remédio de novo: o horário esquecido não volta a pedir "Tomei"', () => {
  const doses = [dose(1, 'Losartana', 8), dose(2, 'losartana ', 20)];
  expect(split(doses, at(20))).toEqual({ now: [2], at: 20, unmarked: [1], others: [] });
  doses[1].takenAt = 'x';
  expect(split(doses, at(20, 5))).toEqual({ now: [], at: null, unmarked: [1], others: [2] });
});

test('a noite vai até as 4h, e a dose da madrugada não é cobrada na véspera', () => {
  expect(split([dose(1, 'Anlodipino', 23)], at(0, 10, 25)).now).toEqual([1]);
  expect(split([dose(1, 'Anlodipino', 23)], at(4, 0, 25)).now).toEqual([]);
  // Às 21h, a de 0h já é a de amanhã.
  expect(split([dose(1, 'Colírio', 0)], at(21)).now).toEqual([]);
  expect(split([dose(1, 'Colírio', 0)], at(0, 0, 25)).now).toEqual([1]);
});

test('cadastrado depois do horário, só a partir de amanhã', () => {
  expect(split([dose(1, 'Losartana', 8, { plan: { since: '2026-12-25' } })], at(10)).now).toEqual([]);
  expect(split([dose(1, 'Losartana', 8, { plan: { since: '2026-12-24' } })], at(10)).now).toEqual([1]);
});
