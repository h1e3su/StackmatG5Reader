/**
 * Suy ra cả khối khi mới thấy lại vài mặt.
 *
 * Mất dấu rồi quét lại thì khối thường chỉ cách khối đang nhớ vài bước. Thử mọi cách xoay ngắn: ba mặt là đủ để chỉ
 * còn một cách khớp. Không cách nào khớp, hoặc hai cách cùng khớp, thì không đoán mà đợi thêm mặt.
 */
import type { Move } from "../cube/algorithm";
import { colorsOf } from "../cube/colors";
import { applyMoves, solvedState, toStandardGrip, type CubeState } from "../cube/cube";
import { TURN } from "./centers";

export interface Inferred {
  /** Khối cầm theo hướng chuẩn: tâm màu f nằm ở mặt f. */
  state: CubeState;
  /** Các bước đã lỡ, theo hướng cầm chuẩn. */
  moves: Move[];
}
/** faces[c]: chín màu của mặt có tâm màu c, cầm xoay chiều nào cũng được; null là chưa thấy. */
export type SeenFaces = readonly (readonly number[] | null)[];

/** Ít hơn từng này mặt thì có thể tình cờ khớp. */
const MIN_FACES = 3;
/** Năm bước thì có quá nhiều cách xoay để thử, nên phải thêm một mặt nữa mới tin. */
const LONG = 5, LONG_FACES = 4;
const FULL_DEPTH = 4;

const SINGLES: readonly Move[] = [..."URFDLB"].flatMap((base) => [1, 2, 3].map((n): Move => ({ base, n })));
interface Reach {
  /** turns[t][i]: sau bước t, nhãn ở ô i vốn nằm ở ô nào. */
  turns: Uint8Array[];
  /** from[k * 54 + i]: nhãn ở ô i sau dãy bước thứ k vốn nằm ở ô nào. */
  from: Uint8Array;
  /** Bước cuối của dãy k, và dãy đứng trước nó. */
  last: Uint8Array;
  parent: Uint16Array;
  /** starts[d]: dãy đầu tiên dài d bước. */
  starts: number[];
}
let reach: Reach | null = null;
/** Mọi dãy tối đa bốn bước lớp ngoài, trừ những dãy trùng nhau hiển nhiên (R R, hay L R so với R L). */
function reachable(): Reach {
  if (reach) return reach;
  const turns = SINGLES.map((m) => Uint8Array.from(applyMoves(solvedState(), [m])));
  const size = 46_800, from = new Uint8Array(size * 54), last = new Uint8Array(size), parent = new Uint16Array(size), starts = [0, 1];
  for (let i = 0; i < 54; i++) from[i] = i;
  let n = 1;
  for (let depth = 1; depth <= FULL_DEPTH; depth++) {
    const end = n;
    for (let p = starts[depth - 1]; p < end; p++) for (let t = 0; t < 18; t++) {
      if (p) {
        const face = Math.floor(t / 3), before = Math.floor(last[p] / 3);
        if (face === before || face === before - 3) continue; // hai mặt đối diện thì chỉ giữ một thứ tự
      }
      const turn = turns[t], at = n * 54, base = p * 54;
      for (let i = 0; i < 54; i++) from[at + i] = from[base + turn[i]];
      last[n] = t;
      parent[n++] = p;
    }
    starts.push(n);
  }
  return (reach = { turns, from, last, parent, starts });
}
function movesOf({ last, parent }: Reach, k: number): Move[] {
  const out: Move[] = [];
  for (let at = k; at; at = parent[at]) out.unshift(SINGLES[last[at]]);
  return out;
}

/** Mặt nạ này có bao nhiêu màu. */
const size = (mask: number): number => [0, 1, 2, 3, 4, 5].filter((c) => (mask >> c) & 1).length;
const rolls = (cells: readonly number[]): number[][] => {
  const out = [[...cells]];
  for (let k = 1; k < 4; k++) out.push(TURN.map((i) => out[k - 1][i]));
  return out.filter((r, k) => out.findIndex((o) => o.every((c, i) => c === r[i])) === k);
};

/** known: khối đang nhớ. Trả về null nếu chưa đủ để chắc chắn. */
export function inferState(known: CubeState, faces: SeenFaces): Inferred | null {
  const seen = [0, 1, 2, 3, 4, 5].filter((f) => faces[f]);
  if (seen.length < MIN_FACES) return null;
  const start = toStandardGrip(known), table = reachable(), { from, starts, turns, last } = table, home = Uint8Array.from(colorsOf(start)), count = starts[FULL_DEPTH + 1];
  const wanted = seen.map((f) => rolls(faces[f]!));
  // Lọc nhanh: ở ô này, có chiều cầm nào cho ra màu đó không. Ô ít màu có thể nhất thì xem trước.
  const cells = seen.flatMap((f, n) => [0, 1, 2, 3, 5, 6, 7, 8].map((i) => ({ at: f * 9 + i, allowed: wanted[n].reduce((m, w) => m | (1 << w[i]), 0) })))
    .sort((p, q) => size(p.allowed) - size(q.allowed));
  const allowed = Uint8Array.from(cells, (c) => c.allowed), total = cells.length, where = new Uint8Array(total);
  let found: { k: number; t: number } | null = null, tied = false;
  const colorAt = (k: number, t: number, i: number): number => home[from[k * 54 + (t < 0 ? i : turns[t][i])]];
  const fits = (k: number, t: number): boolean => seen.every((f, n) => wanted[n].some((want) => want.every((c, i) => c === colorAt(k, t, f * 9 + i))));
  /** Xem các dãy từ thứ `first` trở đi, mỗi dãy thêm bước t ở cuối (-1 là không thêm). */
  const scan = (first: number, t: number): void => {
    for (let n = 0; n < total; n++) where[n] = t < 0 ? cells[n].at : turns[t][cells[n].at];
    const face = Math.floor(t / 3);
    for (let k = first, row = first * 54; k < count && !tied; k++, row += 54) {
      let n = 0;
      while (n < total && (allowed[n] >> home[from[row + where[n]]]) & 1) n++;
      if (n < total || (t >= 0 && Math.floor(last[k] / 3) === face) || !fits(k, t)) continue;
      if (!found) found = { k, t };
      else for (let i = 0; i < 54 && !tied; i++) tied = colorAt(k, t, i) !== colorAt(found.k, found.t, i);
    }
  };
  scan(0, -1);
  for (let t = 0; t < 18 && !tied; t++) scan(starts[FULL_DEPTH], t);
  if (tied || !found) return null;
  const { k, t } = found as { k: number; t: number }, moves = [...movesOf(table, k), ...(t < 0 ? [] : [SINGLES[t]])];
  return moves.length >= LONG && seen.length < LONG_FACES ? null : { state: applyMoves(start, moves), moves };
}
