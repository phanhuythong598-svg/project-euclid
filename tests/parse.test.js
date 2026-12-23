import { describe, it, expect } from 'vitest';
import { parseNumber, parseAngle } from '../src/math/parse.js';

describe('typed numbers', () => {
  it('never joins digits separated by a space', () => {
    expect(parseNumber('3 4').error).toBeTruthy();
    expect(parseNumber('12 34').error).toBeTruthy();
    expect(parseNumber('1 0000').error).toBeTruthy();
    for (const s of ['12 5', '36 52', '36 52 12', '36° 5 2′']) expect(parseAngle(s).error, s).toBeTruthy();
  });
  it('accepts spaces that group thousands or surround the number', () => {
    expect(parseNumber('1 000').value).toBe(1000);
    expect(parseNumber('12 345 678,5').value).toBe(12345678.5);
    expect(parseNumber('  3,5  ').value).toBe(3.5);
    expect(parseAngle(' 36,87 ° ').value).toBe(36.87);
  });
  it('accepts the quotes and degree signs phone keyboards produce', () => {
    const want = 36 + 52 / 60 + 12 / 3600;
    for (const s of ['36°52\'12"', '36°52’12”', '36°52‘12“', "36°52'12''", '36°52’12’’', '36°52′12″', '36º52\'12"', '36° 52’ 12”']) {
      expect(parseAngle(s).value, s).toBeCloseTo(want, 12);
    }
    expect(parseAngle('36°52’').value).toBeCloseTo(36 + 52 / 60, 12);
  });
});
