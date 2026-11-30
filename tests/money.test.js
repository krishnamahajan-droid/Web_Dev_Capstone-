const { toPaise, toRupees, percentOf } = require('../src/utils/money');
const { toCSV } = require('../src/utils/csv');

describe('money helpers', () => {
  test('toPaise avoids floating point errors', () => {
    expect(toPaise(10.5)).toBe(1050);
    expect(toPaise(0.1 + 0.2)).toBe(30);
    expect(toPaise('19.99')).toBe(1999);
  });
  test('toRupees converts back', () => expect(toRupees(1050)).toBe(10.5));
  test('percentOf rounds to whole paise', () => {
    expect(percentOf(10000, 18)).toBe(1800);
    expect(percentOf(999, 5)).toBe(50);
  });
});

describe('csv helper', () => {
  test('escapes commas, quotes and formula injection', () => {
    const csv = toCSV([{ a: 'x,y', b: '=SUM(A1)', c: 'say "hi"' }], [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'c', label: 'C' }]);
    expect(csv).toBe('A,B,C\n"x,y",\'=SUM(A1),"say ""hi"""');
  });
});
