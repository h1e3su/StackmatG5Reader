/** Phân 54 ô đã chụp vào 6 màu. */
import { stateFromColors, type ColorsProblem } from "../cube/colors";
import type { CubeState } from "../cube/cube";
import { distance, featureOf } from "./colorSpace";
import type { Rgb } from "./frame";

const FACES = [0, 1, 2, 3, 4, 5];
const isCenter = (i: number): boolean => i % 9 === 4;

/** Thuật toán Hungary: ghép mỗi hàng với một cột sao cho tổng chi phí nhỏ nhất. */
function assign(cost: readonly (readonly number[])[]): number[] {
  const n = cost.length, u = new Array<number>(n + 1).fill(0), v = [...u], match = [...u], way = [...u];
  for (let i = 1; i <= n; i++) {
    match[0] = i;
    let j0 = 0;
    const min = new Array<number>(n + 1).fill(Infinity), used = new Array<boolean>(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = match[j0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const c = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (c < min[j]) { min[j] = c; way[j] = j0; }
        if (min[j] < delta) { delta = min[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) if (used[j]) { u[match[j]] += delta; v[j] -= delta; } else min[j] -= delta;
      j0 = j1;
    } while (match[j0] !== 0);
    do { const j1 = way[j0]; match[j0] = match[j1]; j0 = j1; } while (j0);
  }
  const out = new Array<number>(n);
  for (let j = 1; j <= n; j++) out[match[j] - 1] = j - 1;
  return out;
}

export interface Labels {
  colors: number[];
  /** null nếu các màu này không tạo thành một khối có thật. */
  state: CubeState | null;
  problem: ColorsProblem | null;
  /** Số mặt mà web phải tự xoay lại vì người dùng cầm lệch. */
  rolled: number;
  /** samples[c]: các màu đã chụp được xếp vào màu c. */
  samples: Rgb[][];
}

const ROLL = [6, 3, 0, 7, 4, 1, 8, 5, 2]; // ô lấy màu khi xoay một mặt theo chiều kim đồng hồ
const rollFace = (cells: readonly number[], times: number): number[] => {
  let out = [...cells];
  for (let i = 0; i < times; i++) out = ROLL.map((k) => out[k]);
  return out;
};
/** Mặt nào bị cầm lệch thì xoay lại, chọn cách sửa ít mặt nhất. Có hai cách ngang nhau thì không đoán. */
function fixRolls(colors: readonly number[]): { colors: number[]; state: CubeState; rolled: number } | null {
  const faces = FACES.map((f) => [0, 1, 2, 3].map((t) => rollFace(colors.slice(f * 9, f * 9 + 9), t)));
  let best: { colors: number[]; state: CubeState; rolled: number } | null = null, tied = false;
  for (let code = 1; code < 4096; code++) {
    const turns = FACES.map((f) => (code >> (2 * f)) & 3), rolled = turns.filter((t) => t > 0).length;
    if (best && rolled > best.rolled) continue;
    const next = turns.flatMap((t, f) => faces[f][t]), result = stateFromColors(next);
    if (!("state" in result)) continue;
    if (best && rolled === best.rolled) tied ||= next.some((c, i) => c !== best!.colors[i]);
    else { best = { colors: next, state: result.state, rolled }; tied = false; }
  }
  return tied ? null : best;
}

/** Từ 54 màu đã sửa tay, tìm trạng thái khối; tự xoay lại mặt bị cầm lệch nếu cần. */
export function resolveColors(colors: readonly number[]): { state: CubeState; rolled: number } | { problem: ColorsProblem } {
  const direct = stateFromColors(colors);
  if ("state" in direct) return { state: direct.state, rolled: 0 };
  return (direct.problem !== "count" && fixRolls(colors)) || direct;
}

/** rgb[i] là màu chụp được ở ô i của bản trải phẳng (54 ô, thứ tự U R F D L B). */
export function labelColors(rgb: readonly Rgb[]): Labels {
  const points = rgb.map(featureOf), free = points.flatMap((_, i) => (isCenter(i) ? [] : [i]));
  let centers = FACES.map((f) => points[f * 9 + 4]);
  let colors: number[] = [], costs: number[][] = [];
  // Mỗi màu có đúng 8 ô ngoài tâm. Sau lượt đầu, lấy trung bình của cả nhóm làm mốc rồi chia lại.
  for (let round = 0; round < 3; round++) {
    costs = points.map((p) => centers.map((c) => distance(p, c) ** 2));
    const slots = assign(free.map((i) => Array.from({ length: 48 }, (_, k) => costs[i][k >> 3])));
    colors = points.map((_, i) => Math.floor(i / 9));
    free.forEach((i, k) => { colors[i] = slots[k] >> 3; });
    centers = FACES.map((c) => {
      const group = points.filter((_, i) => colors[i] === c);
      return [0, 1, 2].map((k) => group.reduce((s, p) => s + p[k], 0) / group.length) as unknown as typeof points[number];
    });
  }
  const samplesOf = (list: readonly number[]): Rgb[][] => FACES.map((c) => rgb.filter((_, i) => list[i] === c));
  const first = stateFromColors(colors);
  if ("state" in first) return { colors, state: first.state, problem: null, rolled: 0, samples: samplesOf(colors) };

  // Lỗi hay gặp nhất là đỏ với cam: thử đổi chỗ hai ô, bắt đầu từ cặp dễ nhầm nhất.
  const swaps = free.flatMap((i, a) => free.slice(a + 1).filter((j) => colors[i] !== colors[j])
    .map((j) => ({ i, j, extra: costs[i][colors[j]] + costs[j][colors[i]] - costs[i][colors[i]] - costs[j][colors[j]] })))
    .sort((a, b) => a.extra - b.extra);
  for (const { i, j, extra } of swaps) {
    if (extra > 0.12) break;
    const next = [...colors];
    [next[i], next[j]] = [next[j], next[i]];
    const result = stateFromColors(next);
    if ("state" in result) return { colors: next, state: result.state, problem: null, rolled: 0, samples: samplesOf(next) };
  }
  const fixed = fixRolls(colors);
  if (fixed) return { ...fixed, problem: null, samples: samplesOf(colors) };
  return { colors, state: null, problem: first.problem, rolled: 0, samples: samplesOf(colors) };
}
