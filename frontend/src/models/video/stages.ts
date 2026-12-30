/** Xong cross, F2L và OLL lúc nào, suy ra từ các trạng thái mà khối đã đi qua. */
import { FACELETS, LOWER, withBottom, type CubeState } from "../cube/cube";

/** Bốn cạnh của mặt dưới và tâm các mặt bên. */
const CROSS = FACELETS.flatMap(({ pos: [x, y, z] }, i) => (y <= 0 && (x === 0 || z === 0) ? [i] : []));
const holds = (state: CubeState, list: readonly number[]): boolean => list.every((i) => state[i] === i);
const topOriented = (state: CubeState): boolean => state.slice(0, 9).every((v) => v < 9);

export interface Step { time: number; state: CubeState }
export interface StageTimes { cross: number; f2l: number; oll: number }
/**
 * Không biết người giải làm cross màu nào, nên thử cả sáu mặt làm đáy rồi lấy mặt xong hai tầng đầu sớm nhất.
 * Trả về null nếu không thấy đủ các giai đoạn theo thứ tự, ví dụ khi giải theo cách khác CFOP.
 */
export function stageTimes(steps: readonly Step[]): StageTimes | null {
  let best: StageTimes | null = null;
  for (let bottom = 0; bottom < 6; bottom++) {
    let cross = -1, f2l = -1, oll = -1;
    for (const { time, state } of steps) {
      const seen = withBottom(state, bottom);
      if (cross < 0 && holds(seen, CROSS)) cross = time;
      if (f2l < 0 && holds(seen, LOWER)) f2l = time;
      if (oll < 0 && holds(seen, LOWER) && topOriented(seen)) oll = time;
    }
    if (cross < 0 || f2l < 0 || oll < 0) continue;
    if (!best || f2l < best.f2l) best = { cross, f2l, oll };
  }
  // Hai tầng đầu chỉ xong cùng lúc với cả khối thì đây không phải CFOP.
  return best && steps.length && best.f2l < steps[steps.length - 1].time && best.cross < best.f2l ? best : null;
}
