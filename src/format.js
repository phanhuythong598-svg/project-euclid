// Number formatting for display only (Vietnamese decimal comma). Internal values are never rounded.

const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const trimZeros = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);

/**
 * Format x with at most p decimals, without redundant trailing zeros.
 * `approx` is true when the shown number differs from x (so the UI writes "≈" instead of "=").
 * Differences below 2e-14 relative are floating-point noise of an exact value (e.g. 4.999999999999999
 * for 5) and are not reported as rounding.
 * @returns {{ text: string, approx: boolean }}
 */
export function formatNumber(x, p) {
  if (!Number.isFinite(x)) return { text: '—', approx: false };
  const ax = Math.abs(x);
  let text;
  let shown;
  if (x !== 0 && (ax < 0.5 * 10 ** -p || ax >= 1e15)) {
    const [m, e] = x.toExponential(Math.max(p, 2)).split('e');
    const mt = trimZeros(m);
    shown = Number(`${mt}e${e}`);
    text = `${mt}·10${[...String(Number(e))].map((ch) => SUP[ch]).join('')}`;
  } else {
    text = trimZeros(x.toFixed(p));
    shown = Number(text);
  }
  text = text.replace('.', ',').replace(/^-/, '−');
  if (text === '−0') text = '0';
  return { text, approx: Math.abs(x - shown) > 2e-14 * ax };
}

/** Formatter bound to a precision: f(x) → text, f.rel(x) → '=' or '≈'. */
export function makeFormatter(p) {
  const f = (x) => formatNumber(x, p).text;
  f.rel = (x) => (formatNumber(x, p).approx ? '≈' : '=');
  f.precision = p;
  return f;
}
