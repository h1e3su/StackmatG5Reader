/**
 * Những khối hay gặp nhất lúc tay dừng lại: đã giải, hoặc chỉ còn tầng cuối phải hoán vị (mọi hình PLL).
 *
 * Tay xoay một công thức mười mấy bước trong hai giây thì webcam không đọc kịp từng bước, và khối sau đó cách khối đang
 * nhớ quá xa để dò lại. Nhưng công thức nào rồi cũng đưa khối về một trong số ít những thế này, nên nhìn thẳng là biết.
 */
import { parseAlg, type Move } from "../cube/algorithm";
import { applyMoves, solvedState, type CubeState } from "../cube/cube";

export interface RestState {
  readonly state: CubeState;
  readonly colors: Uint8Array;
  /** Càng ít gặp thì càng bị tính thêm: khối đã giải, hay chỉ còn lệch một tầng, là 0. */
  readonly price: number;
  /** Mặt của tầng đang bị hoán vị; -1 là khối đã giải hay chỉ lệch một tầng. */
  readonly top: number;
}
/**
 * Khối đã giải hay gặp hơn hẳn: thấy hai mặt trọn vẹn thì gần như chắc là nó, dù mặt khuất còn có thể khác. Khối chỉ còn
 * lệch một tầng cũng hay gặp như thế, nên tay che mất tầng đó thì hai bên hoà nhau và phải đợi thấy rõ hơn.
 */
const UNSOLVED = 0.5;

/** Xoay cả khối để đưa mặt trên thành từng mặt trong sáu mặt: chữ thứ i của URFDLB thành chữ thứ i ở đây. */
const FRAMES = ["URFDLB", "DRBULF", "FRDBLU", "BRUFLD", "RDFLUB", "LUFRDB"];
/** Xoay tầng trên, và vài công thức đủ để ghép ra mọi cách hoán vị tầng cuối. */
const BUILDERS = ["U", "R U R' U' R' F R2 U' R' U' R U R' F'", "R U' R U R U R U' R' U' R2"].map((text) => parseAlg(text).moves);

const keyOf = (state: CubeState): string => state.join();
const NEARLY = new Set([solvedState(), ...[..."URFDLB"].flatMap((base) => [1, 2, 3].map((n) => applyMoves(solvedState(), [{ base, n }])))].map(keyOf));
export const REST_STATES: readonly RestState[] = (() => {
  const all = new Map<string, { state: CubeState; top: number }>();
  for (const frame of FRAMES) {
    const steps = BUILDERS.map((moves) => moves.map((m): Move => ({ ...m, base: frame["URFDLB".indexOf(m.base)] }))), solved = solvedState();
    const own = new Map([[keyOf(solved), solved]]), queue = [solved];
    for (const from of queue) for (const step of steps) {
      const next = applyMoves(from, step), key = keyOf(next);
      if (!own.has(key)) { own.set(key, next); queue.push(next); }
    }
    for (const [key, state] of own) all.set(key, { state, top: NEARLY.has(key) ? -1 : "URFDLB".indexOf(frame[0]) });
  }
  return [...all.values()].map(({ state, top }) => ({ state, top, colors: Uint8Array.from(state, (from) => Math.floor(from / 9)), price: top < 0 ? 0 : UNSOLVED }));
})();

export interface Rested extends RestState {
  /** Tổng mức sai trên các nhãn thấy được, và khối khác tốt nhất trong nhóm này thì sai hơn bao nhiêu. */
  cost: number;
  lead: number;
}
/** reads[nhãn * 6 + màu]: nhãn đó mang màu đó thì sai bao nhiêu; toàn 0 là không thấy. Trả về khối khớp nhất. */
export function explainAtRest(reads: Float64Array): Rested {
  let best = REST_STATES[0], least = Infinity, second = Infinity;
  const shown: number[] = [];
  for (let i = 0; i < 54; i++) if (i % 9 !== 4 && [0, 1, 2, 3, 4, 5].some((c) => reads[i * 6 + c])) shown.push(i);
  for (const rest of REST_STATES) {
    let cost = rest.price;
    for (let k = 0; k < shown.length && cost < second; k++) cost += reads[shown[k] * 6 + rest.colors[shown[k]]];
    if (cost < least) { second = least; least = cost; best = rest; } else if (cost < second) second = cost;
  }
  return { ...best, cost: least, lead: second - least };
}
