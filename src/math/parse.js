// Parse user-typed numbers. Accepts Vietnamese decimal comma ("3,5") and dot ("3.5").

export const LIMITS = { min: 1e-9, max: 1e12 };

/**
 * @param {string} raw
 * @returns {{empty: true} | {value: number} | {error: string}}
 */
export function parseNumber(raw) {
  const s = String(raw ?? '').trim().replace(/\s+/g, '').replace(/°$/, '');
  if (s === '') return { empty: true };
  if (s.includes(',') && s.includes('.')) {
    return { error: 'Chỉ dùng dấu phẩy hoặc dấu chấm cho phần thập phân, không dùng cả hai.' };
  }
  const normalized = s.replace(',', '.');
  if ((normalized.match(/\./g) || []).length > 1 || normalized.includes(',')) {
    return { error: 'Số không hợp lệ.' };
  }
  if (!/^[+]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(normalized)) {
    return { error: 'Chỉ nhập số dương, ví dụ 3,5 hoặc 3.5.' };
  }
  const value = Number(normalized);
  if (!Number.isFinite(value)) return { error: 'Số quá lớn.' };
  return { value };
}

/**
 * Parse an angle: decimal degrees ("36,87") or degrees-minutes-seconds ("36°52'12''", "36°52′").
 * @returns {{empty: true} | {value: number} | {error: string}}
 */
export function parseAngle(raw) {
  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  const m = s.match(/^(\d+(?:[.,]\d+)?)°(?:(\d+(?:[.,]\d+)?)(?:'|′))?(?:(\d+(?:[.,]\d+)?)(?:''|″|"))?$/);
  if (m && (m[2] != null || m[3] != null)) {
    const num = (x) => (x == null ? 0 : Number(x.replace(',', '.')));
    const [d, mi, se] = [num(m[1]), num(m[2]), num(m[3])];
    if (mi >= 60 || se >= 60) return { error: 'Phút và giây phải nhỏ hơn 60.' };
    return { value: d + mi / 60 + se / 3600 };
  }
  return parseNumber(s);
}

/** Format decimal degrees as D°M′S″ (seconds rounded to `secDigits`). */
export function toDMS(deg, secDigits = 0) {
  const k = 10 ** secDigits;
  let total = Math.round(deg * 3600 * k) / k; // in seconds
  const d = Math.floor(total / 3600);
  total -= d * 3600;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return `${d}°${String(m).padStart(2, '0')}′${s.toFixed(secDigits).padStart(2 + (secDigits ? secDigits + 1 : 0), '0')}″`;
}

/** Validate a parsed value for a side (kind 'side') or an angle in degrees (kind 'angle'). */
export function validateValue(value, kind) {
  if (kind === 'side') {
    if (!(value > 0)) return 'Độ dài cạnh phải lớn hơn 0.';
    if (value < LIMITS.min) return `Độ dài cạnh quá nhỏ (tối thiểu ${LIMITS.min}).`;
    if (value > LIMITS.max) return `Độ dài cạnh quá lớn (tối đa ${LIMITS.max}).`;
    return null;
  }
  if (!(value > 0)) return 'Số đo góc phải lớn hơn 0°.';
  if (!(value < 180)) return 'Số đo góc phải nhỏ hơn 180°.';
  return null;
}
