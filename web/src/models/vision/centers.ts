/** Nhận ra mặt theo màu tâm, có tính tới ánh đèn trong phòng. */
import { distance, featureOf, guessColor, TYPICAL, type Feature } from "./colorSpace";
import type { Rgb } from "./frame";

const FACES = [0, 1, 2, 3, 4, 5], MIDDLE = 4;
const TYPICAL_FEATURES = TYPICAL.map(featureOf);
type Shots = readonly (readonly Rgb[] | null)[];

/** Màu tâm dự kiến của từng mặt. Đèn vàng kéo mọi màu lệch cùng một hướng, nên mặt đã chụp cho biết mặt chưa chụp lệch ra sao. */
function expected(shots: Shots): Feature[] {
  const seen = FACES.filter((f) => shots[f]).map((f) => ({ f, at: featureOf(shots[f]![MIDDLE]) })), n = seen.length;
  const shift = [0, 1].map((k) => seen.reduce((s, { f, at }) => s + at[k] - TYPICAL_FEATURES[f][k], 0) / (n + 1));
  return TYPICAL_FEATURES.map((t, f) => seen.find((s) => s.f === f)?.at ?? [t[0] + shift[0], t[1] + shift[1], t[2]]);
}
/** Mỗi mặt cách màu tâm này bao xa. */
export function centerDistances(center: Rgb, shots: Shots): number[] {
  const at = featureOf(center);
  return expected(shots).map((e) => distance(at, e));
}

const whites = (cells: readonly Rgb[]): number[] => cells.filter((c) => guessColor(c) === 0).map(([r, g, b]) => r + g + b);
/** Ô "trắng" tối hơn hẳn ô trắng ở các mặt đã chụp: lưới đang nằm lệch sang bức tường phía sau. */
export function dimWhite(cells: readonly Rgb[], shots: Shots): boolean {
  const known = shots.flatMap((s) => (s ? whites(s) : [])).sort((a, b) => a - b), here = whites(cells);
  return known.length > 0 && here.length > 0 && Math.min(...here) < 0.74 * known[known.length >> 1];
}

/** Ô nào chuyển tới đâu khi cả mặt xoay một phần tư vòng. */
export const TURN: readonly number[] = [6, 3, 0, 7, 4, 1, 8, 5, 2];
/**
 * Hai lần chụp khác nhau ở bao nhiêu ô, tính ở chiều xoay khớp nhất trong mặt phẳng hình. Có `labelOf` (màu đó
 * là nhãn nào) thì cùng một nhãn không tính là khác, dù ánh sáng làm màu lệch đi.
 */
export function mismatches(a: readonly Rgb[], b: readonly Rgb[], labelOf?: (color: Feature) => number, limit = 0.16): number {
  const p = a.map(featureOf), labels = labelOf && p.map(labelOf);
  let q = b.map(featureOf), least = 9;
  for (let k = 0; k < 4 && least > 0; k++) {
    least = Math.min(least, p.filter((v, i) => distance(v, q[i]) > limit && !(labels && labels[i] === labelOf(q[i]))).length);
    q = TURN.map((i) => q[i]);
  }
  return least;
}
/** Hai lần chụp có phải cùng một mặt không. */
export const sameFace = (a: readonly Rgb[], b: readonly Rgb[]): boolean => mismatches(a, b) <= 1;

/** Cùng một tâm chụp hai lần chỉ lệch nhau chừng 0,04; hơn mức này, và cả mặt cũng khác, thì là hai mặt khác nhau. */
const SAME_CENTER = 0.1;
/** Một mặt khác, dù tâm của nó gần giống tâm mặt đã chụp. */
export const isOther = (shot: readonly Rgb[], cells: readonly Rgb[]): boolean =>
  distance(featureOf(shot[MIDDLE]), featureOf(cells[MIDDLE])) > SAME_CENTER && mismatches(shot, cells, undefined, SAME_CENTER) > 2;

/**
 * Cam dưới đèn sáng nằm giữa vàng và cam: cách tâm vàng đã chụp chừng 0,22, cách màu cam đang đợi thêm tới 0,31. Còn mặt đã
 * chụp mà bị chiếu sáng gấp đôi thì vẫn sát tâm của chính nó (dưới 0,15), hoặc cách mặt giống nó nhất hơn 0,5.
 */
const RELIT = 0.15, REACH = 0.4;
/** far[f]: tâm đang thấy cách màu tâm f bao xa. Nó giống mặt `taken` đã chụp mà lại là mặt khác: chắc là mặt nào chưa chụp, null là không có. */
export function lookalike(taken: number, far: readonly number[], shots: Shots): number | null {
  const left = FACES.filter((f) => !shots[f]);
  if (!left.length) return null;
  const face = left.reduce((a, b) => (far[b] < far[a] ? b : a));
  return far[taken] > RELIT && far[face] - far[taken] < REACH ? face : null;
}

const orders = (rest: readonly number[]): number[][] => (rest.length ? rest.flatMap((f) => orders(rest.filter((v) => v !== f)).map((o) => [f, ...o])) : [[]]);
/**
 * Đủ sáu mặt rồi thì so cả sáu tâm một lượt: đỏ với cam lẫn nhau khi nhìn riêng, nhưng đặt cạnh nhau thì rõ.
 * Trả về các lần chụp xếp lại đúng mặt.
 */
export function sortShots(shots: readonly (readonly Rgb[])[]): readonly (readonly Rgb[])[] {
  const centers = shots.map((s) => featureOf(s[MIDDLE]));
  const shift = [0, 1].map((k) => FACES.reduce((s, f) => s + centers[f][k] - TYPICAL_FEATURES[f][k], 0) / 6);
  const cost = (order: readonly number[]): number =>
    order.reduce((s, from, f) => s + Math.hypot(centers[from][0] - shift[0] - TYPICAL_FEATURES[f][0], centers[from][1] - shift[1] - TYPICAL_FEATURES[f][1], centers[from][2] - TYPICAL_FEATURES[f][2]) ** 2, 0);
  const all = orders(FACES), best = all.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  return cost(best) < cost(FACES) - 0.03 ? best.map((from) => shots[from]) : shots;
}
