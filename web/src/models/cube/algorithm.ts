/** Đọc, đảo và viết lại công thức Rubik. */
export interface Move {
  /** U R F D L B, M E S, x y z, hoặc chữ thường cho xoay hai lớp. */
  base: string;
  /** Số phần tư vòng theo chiều kim đồng hồ: 0 đến 3. */
  n: number;
  /** Viết theo kiểu Rw thay vì r. */
  wide?: boolean;
}
export interface ParsedAlg {
  moves: Move[];
  /** Công thức đã chuẩn hoá khoảng trắng và dấu phẩy trên, còn giữ ngoặc. */
  text: string;
}

/** Lỗi do người dùng gõ sai; thông báo hiển thị thẳng cho họ. */
export class AlgError extends Error {}

const suffix = (n: number): string => (n === 1 ? "" : n === 2 ? "2" : "'");
const moveText = (m: Move): string => (m.wide ? m.base.toUpperCase() + "w" : m.base) + suffix(m.n);

export const movesText = (moves: readonly Move[]): string => moves.map(moveText).join(" ");
export const invert = (moves: readonly Move[]): Move[] =>
  [...moves].reverse().map((m) => ({ ...m, n: (4 - m.n) % 4 }));

const MAX_MOVES = 200;

export function parseAlg(input: string): ParsedAlg {
  const src = input
    .replace(/[\u2019\u2018\u2032\u00B4\u0060\u02BC\uFF07]/g, "'")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")");
  let i = 0;

  const parseSequence = (depth: number): ParsedAlg => {
    const moves: Move[] = [];
    const parts: string[] = [];
    while (i < src.length) {
      const ch = src[i];
      if (/[\s,.\u00A0]/.test(ch)) { i++; continue; }

      if (ch === "(") {
        i++;
        const inner = parseSequence(depth + 1);
        if (src[i] !== ")") throw new AlgError("Thiếu dấu ngoặc đóng “)”.");
        i++;
        const repeat = /^\s*[*×]?\s*(\d+)/.exec(src.slice(i));
        const times = repeat ? Number(repeat[1]) : 1;
        if (repeat) i += repeat[0].length;
        if (src[i] === "'") throw new AlgError("Chưa hỗ trợ dấu ’ sau ngoặc đơn.");
        if (times < 1 || times > 12) throw new AlgError("Số lần lặp sau ngoặc phải từ 1 đến 12.");
        if (inner.moves.length) {
          for (let k = 0; k < times; k++) moves.push(...inner.moves);
          if (moves.length > MAX_MOVES) throw new AlgError("Công thức quá dài.");
          parts.push(`(${inner.text})${times > 1 ? times : ""}`);
        }
        continue;
      }
      if (ch === ")") {
        if (!depth) throw new AlgError("Thừa dấu ngoặc đóng “)”.");
        break;
      }

      const m = /^([URFDLB])w|^([URFDLBurfdlbMESxyz])/.exec(src.slice(i));
      if (!m) throw new AlgError(`Không hiểu ký tự “${ch}”.`);
      i += m[0].length;
      let n = 1;
      const s = /^(?:(\d)('?)|'(\d?))/.exec(src.slice(i));
      if (s) {
        i += s[0].length;
        const count = Number(s[1] || s[3] || 1);
        if (count < 1 || count > 3) throw new AlgError(`Số “${count}” sau ${m[0]} không hợp lệ.`);
        n = s[2] || s[1] === undefined ? (4 - count) % 4 : count;
      }
      const move: Move = m[1] ? { base: m[1].toLowerCase(), n, wide: true } : { base: m[2], n };
      moves.push(move);
      parts.push(moveText(move));
    }
    return { moves, text: parts.join(" ") };
  };

  const out = parseSequence(0);
  if (!out.moves.length) throw new AlgError("Chưa có bước xoay nào.");
  if (out.moves.length > MAX_MOVES) throw new AlgError("Công thức quá dài.");
  return out;
}
