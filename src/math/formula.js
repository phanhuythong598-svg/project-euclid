// Tiny formula builder: every node carries MathML (m) for display and plain text (t) for copying.
// `simple` marks nodes that need no parentheses when used as an operand or function argument.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const node = (m, t, simple = true) => ({ m, t, simple });
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' };
const SPACED = new Set(['=', '≈', '+', '−', '⇒', '<', '>', '≥', '≤', '≠']);

/** Variable, rendered italic. */
export const v = (name) => node(`<mi>${esc(name)}</mi>`, name);
/** Already formatted number. */
export const n = (text) => node(`<mn>${esc(text)}</mn>`, text);
/** Already formatted number of degrees. */
export const deg = (text) => node(`<mrow><mn>${esc(text)}</mn><mo lspace="0" rspace="0">°</mo></mrow>`, `${text}°`);
export const op = (s) => {
  const t = SPACED.has(s) ? ` ${s} ` : s === ',' || s === ';' ? `${s} ` : s;
  return node(`<mo>${esc(s)}</mo>`, t, false);
};
export const mul = () => op('·');
export const text = (s) => node(`<mtext>${esc(s)}</mtext>`, s);
export const row = (...xs) => node(`<mrow>${xs.map((x) => x.m).join('')}</mrow>`, xs.map((x) => x.t).join(''), xs.length === 1 && xs[0].simple);
export const paren = (x) => node(`<mrow><mo>(</mo>${x.m}<mo>)</mo></mrow>`, `(${x.t})`);
const operand = (x) => (x.simple ? x.t : `(${x.t})`);
export const frac = (a, b) => node(`<mfrac>${a.m}${b.m}</mfrac>`, `${operand(a)}/${operand(b)}`, false);
export const sqrt = (x) => node(`<msqrt>${x.m}</msqrt>`, `√${operand(x)}`);
export const sq = (x) => node(`<msup>${x.simple ? x.m : paren(x).m}<mn>2</mn></msup>`, `${operand(x)}²`);
/** Letter with a letter subscript, e.g. h_a. */
export const sub = (base, s) => node(`<msub><mi>${esc(base)}</mi><mi>${esc(s)}</mi></msub>`, `${base}${s}`);
/** Letter with a numeric index, e.g. B₁. */
export const idx = (base, k) => node(`<msub><mi>${esc(base)}</mi><mn>${k}</mn></msub>`, `${base}${String(k).replace(/\d/g, (d) => SUB[d])}`);
/** Function application: sin A, arcsin(3/5). Parentheses when the argument is not simple or forced. */
export const fn = (name, arg, forceParen = false) => {
  const p = forceParen || !arg.simple;
  return node(
    `<mrow><mi>${esc(name)}</mi><mo>&#x2061;</mo>${p ? paren(arg).m : `<mspace width="0.2em"></mspace>${arg.m}`}</mrow>`,
    p ? `${name}(${arg.t})` : `${name} ${arg.t}`,
    false,
  );
};
/** Wrap a node as a displayed formula (full-size fractions). */
export const math = (x) => `<math displaystyle="true">${x.m}</math>`;
