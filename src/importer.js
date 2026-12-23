// Parse a simple text file of triangle data, e.g. an exported result ("Dữ kiện: a = 3; b = 4; loại = vuông tại C")
// or a hand-written list ("a = 3", "C = 90" on separate lines). Entries are separated by ";" or new lines,
// because "," is the Vietnamese decimal separator. Every value is validated before it is used.
import { parseNumber, parseAngle, validateValue } from './math/parse.js';

const TYPES = { 'bất kỳ': 'any', 'vuông': 'right', 'cân': 'isosceles', 'đều': 'equilateral' };
export const MAX_IMPORT_BYTES = 64 * 1024;

/** @returns {{ok:true, values:Record<string,string>, type:string, vertex?:string} | {ok:false, error:string}} */
export function parseImportText(raw) {
  const text = String(raw).normalize('NFC');
  const dataLine = text.split(/\r?\n/).find((l) => /^\s*Dữ kiện\s*:/i.test(l));
  const src = dataLine ? dataLine.replace(/^\s*Dữ kiện\s*:/i, '') : text;
  const values = {};
  const errors = [];
  let type = 'any';
  let vertex;
  for (const part of src.split(/[;\r\n]+/)) {
    const s = part.trim();
    if (!s) continue;
    const t = s.match(/^loại\s*[:=]\s*(bất kỳ|vuông|cân|đều)(?:\s+tại\s+([ABC]))?\s*$/i);
    if (t) {
      type = TYPES[t[1].toLowerCase()];
      vertex = t[2]?.toUpperCase();
      if ((type === 'right' || type === 'isosceles') && !vertex) errors.push(`Thiếu đỉnh cho "${s}" (ví dụ: loại = vuông tại C).`);
      continue;
    }
    const m = s.match(/^([abcABC])\s*=\s*(.+)$/);
    if (!m) {
      if (!dataLine) continue; // free text around a hand-written list is ignored
      errors.push(`Không hiểu mục "${s}".`);
      continue;
    }
    const [, k, val] = m;
    if (k in values) {
      errors.push(`${k} được nhập hai lần.`);
      continue;
    }
    const isAngle = k === k.toUpperCase();
    const r = isAngle ? parseAngle(val) : parseNumber(val);
    const msg = r.error || (r.empty ? 'trống.' : validateValue(r.value, isAngle ? 'angle' : 'side'));
    if (msg) errors.push(`${isAngle ? 'Góc' : 'Cạnh'} ${k}: ${msg}`);
    else values[k] = val.trim();
  }
  if (errors.length) return { ok: false, error: 'Tệp không hợp lệ. ' + errors.join(' ') };
  if (!Object.keys(values).length) {
    return { ok: false, error: 'Không tìm thấy dữ kiện trong tệp. Mỗi dòng ghi một dữ kiện, ví dụ: a = 3 (cạnh) hoặc C = 90 (góc).' };
  }
  return { ok: true, values, type, vertex };
}
