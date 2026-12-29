/**
 * Scramble random-state: chọn đều một trạng thái trong toàn bộ trạng thái của khối 3x3,
 * giải bằng thuật toán hai pha (Kociemba), rồi đảo lời giải thành scramble.
 *
 * Góc: URF UFL ULB UBR DFR DLF DBL DRB. Cạnh: UR UF UL UB DR DF DL DB FR FL BL BR.
 */
export interface CubieCube {
  cp: readonly number[];
  co: readonly number[];
  ep: readonly number[];
  eo: readonly number[];
}

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const zeros = (n: number): number[] => new Array<number>(n).fill(0);
const multiply = (a: CubieCube, b: CubieCube): CubieCube => ({
  cp: b.cp.map((c) => a.cp[c]),
  co: b.cp.map((c, i) => (a.co[c] + b.co[i]) % 3),
  ep: b.ep.map((e) => a.ep[e]),
  eo: b.ep.map((e, i) => a.eo[e] ^ b.eo[i]),
});

const FACES = "URFDLB"; // hai mặt đối diện cách nhau 3
const QUARTER: CubieCube[] = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: zeros(8), ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: zeros(12) },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: zeros(12) },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: zeros(8), ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: zeros(12) },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: zeros(12) },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
/** Bước m = mặt * 3 + (số phần tư vòng - 1). */
const MOVES = QUARTER.flatMap((q) => [q, multiply(q, q), multiply(multiply(q, q), q)]);
const PHASE1_MOVES = range(18);
/** U và D mọi kiểu, cùng R2 F2 L2 B2. */
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];

// ---------- Toạ độ ----------
const readDigits = (a: readonly number[], count: number, base: number): number => {
  let r = 0;
  for (let i = 0; i < count; i++) r = r * base + a[i];
  return r;
};
const rank = (p: readonly number[], from: number, to: number): number => {
  let r = 0;
  for (let i = from; i < to; i++) {
    let smaller = 0;
    for (let j = i + 1; j < to; j++) if (p[j] < p[i]) smaller++;
    r = r * (to - i) + smaller;
  }
  return r;
};
const choose = (n: number, k: number): number => {
  if (n < k) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
};
const twistOf = (co: readonly number[]): number => readDigits(co, 7, 3);
const flipOf = (eo: readonly number[]): number => readDigits(eo, 11, 2);
/** Vị trí của bốn cạnh tầng giữa, không kể thứ tự. */
const sliceOf = (ep: readonly number[]): number => {
  let r = 0, found = 0;
  for (let j = 11; j >= 0; j--) if (ep[j] >= 8) r += choose(11 - j, ++found);
  return r;
};
const cornersOf = (cp: readonly number[]): number => rank(cp, 0, 8);
const edgesOf = (ep: readonly number[]): number => rank(ep, 0, 8);
const sliceOrderOf = (ep: readonly number[]): number => rank(ep, 8, 12);

type Step = (from: readonly number[], move: CubieCube) => number[];
const moveCorners: Step = (p, m) => m.cp.map((c) => p[c]);
const moveEdges: Step = (p, m) => m.ep.map((e) => p[e]);
const twistCorners: Step = (o, m) => m.cp.map((c, i) => (o[c] + m.co[i]) % 3);
const flipEdges: Step = (o, m) => m.ep.map((e, i) => o[e] ^ m.eo[i]);

/** table[toạ độ * số bước + bước] = toạ độ mới. Duyệt từ khối đã giải nên không cần hàm ngược. */
function moveTable(size: number, start: number[], step: Step, coord: (a: readonly number[]) => number, moves: number[]): Uint16Array {
  const n = moves.length;
  const table = new Uint16Array(size * n);
  const example = new Array<number[] | undefined>(size);
  const queue = [0];
  example[0] = start;
  for (let q = 0; q < queue.length; q++) {
    const at = queue[q];
    for (let i = 0; i < n; i++) {
      const next = step(example[at]!, MOVES[moves[i]]);
      const k = coord(next);
      table[at * n + i] = k;
      if (!example[k]) { example[k] = next; queue.push(k); }
    }
  }
  if (queue.length !== size) throw new Error("Bảng chuyển sai kích thước");
  return table;
}
/** Số bước ít nhất để đưa cặp toạ độ (a, b) về 0. */
function pruneTable(ta: Uint16Array, sizeA: number, tb: Uint16Array, sizeB: number, n: number): Int8Array {
  const size = sizeA * sizeB;
  const distance = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let tail = 1;
  distance[0] = 0;
  for (let head = 0; head < tail; head++) {
    const v = queue[head], b = v % sizeB, a = (v - b) / sizeB, d = distance[v] + 1;
    for (let i = 0; i < n; i++) {
      const k = ta[a * n + i] * sizeB + tb[b * n + i];
      if (distance[k] < 0) { distance[k] = d; queue[tail++] = k; }
    }
  }
  return distance;
}

function buildTables() {
  const twist = moveTable(2187, zeros(8), twistCorners, twistOf, PHASE1_MOVES);
  const flip = moveTable(2048, zeros(12), flipEdges, flipOf, PHASE1_MOVES);
  const slice = moveTable(495, range(12), moveEdges, sliceOf, PHASE1_MOVES);
  const corners = moveTable(40320, range(8), moveCorners, cornersOf, PHASE2_MOVES);
  const edges = moveTable(40320, range(12), moveEdges, edgesOf, PHASE2_MOVES);
  const order = moveTable(24, range(12), moveEdges, sliceOrderOf, PHASE2_MOVES);
  return {
    twist, flip, slice, corners, edges, order,
    twistSlice: pruneTable(twist, 2187, slice, 495, 18),
    flipSlice: pruneTable(flip, 2048, slice, 495, 18),
    cornersOrder: pruneTable(corners, 40320, order, 24, 10),
    edgesOrder: pruneTable(edges, 40320, order, 24, 10),
  };
}
let tables: ReturnType<typeof buildTables> | null = null;

// ---------- Tìm lời giải ----------
/** Không xoay lại cùng mặt; hai mặt đối diện chỉ đi theo một thứ tự. */
const wasteful = (face: number, previous: number): boolean => face === previous || face + 3 === previous;
const NO_FACE = -9;

function solve(start: CubieCube, maxLength: number, budgetMs: number): number[] | null {
  const t = (tables ??= buildTables());
  const path: number[] = [];
  const stopAt = Date.now() + budgetMs;
  let nodes = 0;
  let outOfTime = false;

  const phase2 = (c: number, e: number, o: number, left: number, previous: number): boolean => {
    if (left === 0) return c === 0 && e === 0 && o === 0;
    for (let i = 0; i < 10; i++) {
      const face = Math.floor(PHASE2_MOVES[i] / 3);
      if (wasteful(face, previous)) continue;
      const c2 = t.corners[c * 10 + i], e2 = t.edges[e * 10 + i], o2 = t.order[o * 10 + i];
      if (t.cornersOrder[c2 * 24 + o2] >= left || t.edgesOrder[e2 * 24 + o2] >= left) continue;
      path.push(PHASE2_MOVES[i]);
      if (phase2(c2, e2, o2, left - 1, face)) return true;
      path.pop();
    }
    return false;
  };
  const startPhase2 = (previous: number): boolean => {
    // Kết thúc pha 1 bằng một bước của pha 2 thì lời giải này đã được thử ở độ sâu nhỏ hơn.
    if (path.length && PHASE2_MOVES.includes(path[path.length - 1])) return false;
    const cube = path.reduce((a, m) => multiply(a, MOVES[m]), start);
    const c = cornersOf(cube.cp), e = edgesOf(cube.ep), o = sliceOrderOf(cube.ep);
    const room = Math.min(maxLength - path.length, 11);
    for (let d = Math.max(t.cornersOrder[c * 24 + o], t.edgesOrder[e * 24 + o]); d <= room; d++)
      if (phase2(c, e, o, d, previous)) return true;
    return false;
  };
  const phase1 = (tw: number, fl: number, sl: number, left: number, previous: number): boolean => {
    if (left === 0) return startPhase2(previous);
    if ((++nodes & 1023) === 0 && Date.now() > stopAt) outOfTime = true;
    for (let face = 0; face < 6; face++) {
      if (wasteful(face, previous)) continue;
      for (let m = face * 3; m < face * 3 + 3; m++) {
        if (outOfTime) return false;
        const tw2 = t.twist[tw * 18 + m], fl2 = t.flip[fl * 18 + m], sl2 = t.slice[sl * 18 + m];
        if (t.twistSlice[tw2 * 495 + sl2] >= left || t.flipSlice[fl2 * 495 + sl2] >= left) continue;
        path.push(m);
        if (phase1(tw2, fl2, sl2, left - 1, face)) return true;
        path.pop();
      }
    }
    return false;
  };

  const tw = twistOf(start.co), fl = flipOf(start.eo), sl = sliceOf(start.ep);
  for (let d = Math.max(t.twistSlice[tw * 495 + sl], t.flipSlice[fl * 495 + sl]); d <= maxLength && !outOfTime; d++)
    if (phase1(tw, fl, sl, d, NO_FACE)) return path;
  return null;
}

// ---------- Trạng thái ngẫu nhiên ----------
/** Số nguyên đều trong [0, n): bỏ phần dư để không lệch xác suất. */
function randomInt(n: number): number {
  const buffer = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / n) * n;
  do crypto.getRandomValues(buffer); while (buffer[0] >= limit);
  return buffer[0] % n;
}
function randomPermutation(n: number): { p: number[]; odd: boolean } {
  const p = range(n);
  let odd = false;
  for (let i = n - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    if (j !== i) { [p[i], p[j]] = [p[j], p[i]]; odd = !odd; }
  }
  return { p, odd };
}
/** Tổng hướng của các mảnh phải chia hết cho base, nên mảnh cuối bị quyết định bởi các mảnh trước. */
function randomOrientation(n: number, base: number): number[] {
  const o = Array.from({ length: n - 1 }, () => randomInt(base));
  return [...o, (base - (o.reduce((a, b) => a + b, 0) % base)) % base];
}
export function randomCube(): CubieCube {
  const corners = randomPermutation(8), edges = randomPermutation(12);
  // Góc và cạnh phải cùng chẵn lẻ: nếu lệch thì đổi chỗ hai cạnh (phân bố vẫn đều).
  if (corners.odd !== edges.odd) [edges.p[0], edges.p[1]] = [edges.p[1], edges.p[0]];
  return { cp: corners.p, co: randomOrientation(8, 3), ep: edges.p, eo: randomOrientation(12, 2) };
}

const pathText = (path: readonly number[]): string =>
  path.map((m) => FACES[Math.floor(m / 3)] + ["", "2", "'"][m % 3]).join(" ");
const invertPath = (path: readonly number[]): number[] =>
  [...path].reverse().map((m) => m - (m % 3) + (2 - (m % 3)));

/**
 * Chuỗi bước đưa khối đã giải tới trạng thái này, ưu tiên tối đa 21 bước.
 * Trạng thái khó thì cho dài hơn chứ không bỏ đi, vì bỏ sẽ làm lệch phân bố.
 */
export function scrambleFor(state: CubieCube): string {
  tables ??= buildTables();
  for (let length = 21; ; length++) {
    const path = solve(state, length, length < 23 ? 250 : Infinity);
    if (path) return pathText(invertPath(path));
  }
}
/** Theo luật WCA, bỏ trạng thái giải được trong một bước. */
export function randomScramble(): string {
  for (;;) {
    const text = scrambleFor(randomCube());
    if (text.split(" ").length >= 2) return text;
  }
}
