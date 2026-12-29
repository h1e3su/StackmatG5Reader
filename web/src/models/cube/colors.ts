/**
 * Đổi 54 màu nhìn thấy thành trạng thái khối. Màu là số thứ tự của mặt có tâm mang màu đó (U R F D L B).
 * Khối chỉ hợp lệ khi đủ 8 góc, 12 cạnh, và xoay tới được từ khối đã giải.
 */
import { FACELETS, type CubeState } from "./cube";

export type ColorsProblem =
  /** Có màu không đủ 9 ô. */
  | "count"
  /** Có mảnh không tồn tại, hoặc một mảnh xuất hiện hai lần. */
  | "pieces"
  /** Đủ mảnh nhưng một góc bị vặn, một cạnh bị lật, hoặc hai mảnh bị đổi chỗ. */
  | "parity";
export type ColorsResult = { state: CubeState } | { problem: ColorsProblem };

export const homeColor = (facelet: number): number => Math.floor(facelet / 9);
export const colorsOf = (state: CubeState): number[] => state.map(homeColor);

/** Các ô của từng mảnh. Góc: bắt đầu ở mặt U/D rồi theo chiều kim đồng hồ. Cạnh: mặt U/D trước, nếu không thì F/B. */
const PIECES: { corners: number[][]; edges: number[][] } = (() => {
  const groups = new Map<string, number[]>();
  FACELETS.forEach((f, i) => { const k = f.pos.join(); groups.set(k, [...(groups.get(k) ?? []), i]); });
  const normal = (i: number, axis: 0 | 1 | 2): number => FACELETS[i].normal[axis];
  const corners: number[][] = [], edges: number[][] = [];
  for (const list of groups.values()) {
    if (list.length === 3) {
      const first = list.find((i) => normal(i, 1) !== 0)!, [a, b] = list.filter((i) => i !== first);
      const [n, p, q] = [first, a, b].map((i) => FACELETS[i].normal);
      // Tích hỗn tạp cho biết thứ tự nào là chiều kim đồng hồ khi nhìn từ ngoài vào góc.
      const triple = n[0] * (p[1] * q[2] - p[2] * q[1]) + n[1] * (p[2] * q[0] - p[0] * q[2]) + n[2] * (p[0] * q[1] - p[1] * q[0]);
      corners.push(triple < 0 ? [first, a, b] : [first, b, a]);
    } else if (list.length === 2) {
      const first = list.find((i) => normal(i, 1) !== 0) ?? list.find((i) => normal(i, 2) !== 0)!;
      edges.push([first, list.find((i) => i !== first)!]);
    }
  }
  return { corners, edges };
})();

/** Mã màu của một mảnh đọc từ ô thứ `shift` -> [mảnh, shift]. */
const lookup = (pieces: number[][]): Map<string, [piece: number, shift: number]> =>
  new Map(pieces.flatMap((p, piece) => p.map((_, shift): [string, [number, number]] =>
    [p.map((__, k) => homeColor(p[(k + shift) % p.length])).join(), [piece, shift]])));
const CORNER_OF = lookup(PIECES.corners), EDGE_OF = lookup(PIECES.edges);

function place(pieces: number[][], table: Map<string, [number, number]>, colors: readonly number[], out: number[]): { odd: boolean; twist: number } | null {
  const seen: number[] = [];
  let twist = 0;
  for (const slot of pieces) {
    const found = table.get(slot.map((i) => colors[i]).join());
    if (!found || seen.includes(found[0])) return null;
    const [piece, shift] = found;
    seen.push(piece);
    twist += shift;
    slot.forEach((i, k) => { out[i] = pieces[piece][(k + shift) % slot.length]; });
  }
  let odd = false;
  for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) if (seen[i] > seen[j]) odd = !odd;
  return { odd, twist };
}

/** Các tâm phải nằm đúng chỗ, tức là colors[4] = 0, colors[13] = 1… */
export function stateFromColors(colors: readonly number[]): ColorsResult {
  for (let c = 0; c < 6; c++) if (colors.filter((v) => v === c).length !== 9) return { problem: "count" };
  const out = FACELETS.map((_, i) => i);
  const corners = place(PIECES.corners, CORNER_OF, colors, out);
  const edges = corners && place(PIECES.edges, EDGE_OF, colors, out);
  if (!corners || !edges) return { problem: "pieces" };
  if (corners.twist % 3 || edges.twist % 2 || corners.odd !== edges.odd) return { problem: "parity" };
  return { state: out };
}
