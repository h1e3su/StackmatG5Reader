/**
 * Webcam giả: dựng ảnh khối Rubik bằng cách dò tia từng điểm ảnh, có ánh sáng, nhiễu, nền và ngón tay.
 * Cố ý không dùng lại phép chiếu trong src/models/vision, để lỗi nhầm trái phải ở đó bị lộ ra.
 * Trục khối: x phải, y lên, z về phía camera khi mặt F nhìn thẳng vào camera.
 */
import { applyMoves } from "../src/models/cube/cube";
import type { Move } from "../src/models/cube/algorithm";

export type Rot = readonly number[]; // ma trận 3x3 theo hàng, đưa toạ độ khối sang toạ độ camera
export interface Frame { width: number; height: number; data: Uint8ClampedArray }
export interface View { r: Rot; /** Tâm khối so với tâm ảnh, theo chiều cao ảnh. */ x: number; y: number; /** Khoảng cách, tính bằng số ô. */ distance: number }
export interface Scene {
  width: number; height: number;
  /** Tiêu cự chia cho chiều rộng ảnh. */
  focal: number;
  colors: readonly (readonly [number, number, number])[];
  /** Hệ số nhân từng kênh màu: đèn vàng, đèn lạnh. */
  tint: readonly [number, number, number];
  ambient: number;
  light: readonly [number, number, number];
  noise: number;
  stickerless: boolean;
  fingers: number;
  /** Đầu ngón tay cách tâm khối bao nhiêu ô: 1,05 là che nhãn, 1,75 là chỉ giữ ở mép. */
  reach: number;
  /** Phản chiếu đèn trên mặt nhựa bóng, 0 là không có. */
  gloss: number;
  /** Logo in trên tâm trắng. */
  logo: boolean;
  /** Hạt giống để bày đồ đạc lộn xộn phía sau, 0 là phòng gọn. */
  clutter: number;
}
/** Màu nhựa của khối thật, theo thứ tự U R F D L B: trắng đỏ xanh lá vàng cam xanh dương. */
export const PLASTIC = [[232, 234, 235], [186, 28, 38], [24, 150, 74], [226, 214, 48], [236, 108, 34], [28, 78, 178]] as const;
export const scene = (over: Partial<Scene> = {}): Scene => ({
  width: 426, height: 240, focal: 0.75, colors: PLASTIC, tint: [1, 1, 1], ambient: 0.62, light: [0.3, 0.75, 0.6],
  noise: 5, stickerless: false, fingers: 0, reach: 1.05, gloss: 0, logo: false, clutter: 0, ...over,
});

/** Khối nhựa màu không viền đen, phủ bóng, có logo ở tâm trắng, như các khối GAN đời mới. */
export const GLOSSY: Partial<Scene> = {
  stickerless: true, gloss: 0.55, logo: true,
  colors: [[240, 242, 244], [205, 22, 40], [18, 170, 70], [250, 226, 28], [252, 116, 20], [16, 92, 205]],
};

export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const mul = (a: Rot, b: Rot): number[] =>
  [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
/** Xoay ngược chiều kim đồng hồ khi nhìn từ đầu dương của trục (quy tắc bàn tay phải), đơn vị độ. */
export function turn(axis: "x" | "y" | "z", degrees: number): number[] {
  const t = (degrees * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return axis === "x" ? [1, 0, 0, 0, c, -s, 0, s, c] : axis === "y" ? [c, 0, s, 0, 1, 0, -s, 0, c] : [c, -s, 0, s, c, 0, 0, 0, 1];
}
export const FACE_ON: Rot = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Lớp đang xoay dở: trục, các tầng tham gia, góc theo quy tắc bàn tay phải (độ). */
export interface Layer { axis: 0 | 1 | 2; from: number; to: number; degrees: number }
const LAYERS: Record<string, [0 | 1 | 2, number, number, 1 | -1]> = {
  R: [0, 0.5, 1.5, -1], L: [0, -1.5, -0.5, 1], M: [0, -0.5, 0.5, 1], r: [0, -0.5, 1.5, -1], l: [0, -1.5, 0.5, 1],
  U: [1, 0.5, 1.5, -1], D: [1, -1.5, -0.5, 1], E: [1, -0.5, 0.5, 1], u: [1, -0.5, 1.5, -1], d: [1, -1.5, 0.5, 1],
  F: [2, 0.5, 1.5, -1], B: [2, -1.5, -0.5, 1], S: [2, -0.5, 0.5, -1], f: [2, -0.5, 1.5, -1], b: [2, -1.5, 0.5, 1],
};
export function layerOf(m: Move, part: number): Layer {
  const [axis, from, to, sign] = LAYERS[m.base];
  const quarter = m.n === 3 ? -1 : m.n;
  return { axis, from, to, degrees: sign * quarter * 90 * part };
}

/** Ô trên mặt vừa trúng, đánh số như bản trải phẳng nhìn thẳng vào từng mặt. */
function facelet(axis: number, positive: boolean, p: readonly number[]): { index: number; edge: number; u: number; v: number } {
  const [x, y, z] = p;
  let face: number, col: number, row: number;
  if (axis === 1) [face, col, row] = positive ? [0, x, z] : [3, x, -z];
  else if (axis === 0) [face, col, row] = positive ? [1, -z, -y] : [4, z, -y];
  else [face, col, row] = positive ? [2, x, -y] : [5, -x, -y];
  const c = Math.min(2, Math.max(0, Math.floor(col + 1.5))), r = Math.min(2, Math.max(0, Math.floor(row + 1.5)));
  return { index: face * 9 + r * 3 + c, edge: Math.max(Math.abs(col + 1 - c), Math.abs(row + 1 - r)), u: col + 1 - c, v: row + 1 - r };
}

/** state[i] là nhãn đang ở ô i, như trong models/cube/cube.ts. */
export function render(sc: Scene, view: View, state: readonly number[], layer: Layer | null, rng: () => number): Frame {
  const { width: w, height: h } = sc, f = sc.focal * w;
  const data = new Uint8ClampedArray(w * h * 4);
  const cx = (view.x * h * view.distance) / f, cy = (-view.y * h * view.distance) / f, cz = -view.distance;
  const inv = (r: Rot, a: number, b: number, c: number): [number, number, number] =>
    [r[0] * a + r[3] * b + r[6] * c, r[1] * a + r[4] * b + r[7] * c, r[2] * a + r[5] * b + r[8] * c];
  const parts: { r: Rot; lo: number[]; hi: number[] }[] = [];
  if (!layer) parts.push({ r: view.r, lo: [-1.5, -1.5, -1.5], hi: [1.5, 1.5, 1.5] });
  else {
    const spans: [number, number, boolean][] = [[-1.5, layer.from, false], [layer.from, layer.to, true], [layer.to, 1.5, false]];
    for (const [a, b, moving] of spans) {
      if (b - a < 0.1) continue;
      const lo = [-1.5, -1.5, -1.5], hi = [1.5, 1.5, 1.5];
      lo[layer.axis] = a; hi[layer.axis] = b;
      parts.push({ r: moving ? mul(view.r, turn((["x", "y", "z"] as const)[layer.axis], layer.degrees)) : view.r, lo, hi });
    }
  }
  const ready = parts.map((p) => ({ ...p, o: inv(p.r, -cx, -cy, -cz) }));
  const ln = Math.hypot(...sc.light), light = sc.light.map((v) => v / ln);
  const size = f / view.distance; // số điểm ảnh của một ô
  const px = w / 2 + view.x * h, py = h / 2 + view.y * h;
  // Ngón tay: các vệt màu da bám hai bên và phía dưới khối.
  const fingers = Array.from({ length: sc.fingers }, (_, i) => {
    const side = i % 2 ? 1 : -1, high = (Math.floor(i / 2) - 0.6) * 0.95 * size;
    const reach = (sc.reach + 0.25 * Math.sin(i * 2.3)) * size;
    return { x1: px + side * 2.8 * size, y1: py + high + 0.5 * size, x2: px + side * reach, y2: py + high, r: 0.36 * size };
  });
  const onFinger = (x: number, y: number): boolean => fingers.some((g) => {
    const dx = g.x2 - g.x1, dy = g.y2 - g.y1;
    const t = Math.min(1, Math.max(0, ((x - g.x1) * dx + (y - g.y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - g.x1 - t * dx, y - g.y1 - t * dy) < g.r;
  });

  // Chỉ dò tia quanh khối và tay; phần còn lại là nền đã dựng sẵn.
  const back = backdrop(sc), reach = 3.2 * size;
  const x0 = Math.max(0, Math.floor(px - reach)), x1 = Math.min(w, Math.ceil(px + reach));
  const y0 = Math.max(0, Math.floor(py - reach)), y1 = Math.min(h, Math.ceil(py + reach));
  const linear = back.linear.slice(), paint = (at: number, rgb: readonly number[], shade: number, shine: number): void => {
    for (let k = 0; k < 3; k++) linear[at + k] = Math.min(1, (POWER[rgb[k] | 0] * shade + shine) * sc.tint[k]);
  };
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const at = (y * w + x) * 3;
    if (sc.fingers && onFinger(x, y)) { paint(at, SKIN, 0.85, 0); continue; }
    if ((x - px) ** 2 + (y - py) ** 2 > (2.95 * size) ** 2) continue; // ngoài hình cầu bao quanh khối
    const dx = (x + 0.5 - w / 2) / f, dy = -(y + 0.5 - h / 2) / f;
    let best = Infinity;
    const hit = [0, 0, 0];
    for (const p of ready) {
      const { r, o, lo, hi } = p;
      let near = -Infinity, far = Infinity, axis = 0, along = 0;
      for (let k = 0; k < 3; k++) {
        const d = r[k] * dx + r[3 + k] * dy - r[6 + k];
        const a = (lo[k] - o[k]) / d, b = (hi[k] - o[k]) / d;
        if (Math.min(a, b) > near) { near = Math.min(a, b); axis = k; along = d; }
        far = Math.min(far, Math.max(a, b));
      }
      if (near >= far || near <= 0 || near >= best) continue;
      best = near;
      for (let k = 0; k < 3; k++) hit[k] = o[k] + near * (r[k] * dx + r[3 + k] * dy - r[6 + k]);
      const sign = along < 0 ? 1 : -1, outer = Math.abs(Math.abs(hit[axis]) - 1.5) < 1e-6;
      const nx = sign * r[axis], ny = sign * r[3 + axis], nz = sign * r[6 + axis];
      const shade = sc.ambient + (1 - sc.ambient) * 1.25 * Math.max(0, nx * light[0] + ny * light[1] + nz * light[2]);
      let shine = 0;
      if (sc.gloss && outer) {
        const vl = Math.hypot(dx, dy, 1), hx = light[0] - dx / vl, hy = light[1] - dy / vl, hz = light[2] + 1 / vl;
        shine = sc.gloss * Math.max(0, (nx * hx + ny * hy + nz * hz) / Math.hypot(hx, hy, hz)) ** 60;
      }
      const { index, edge, u, v } = facelet(axis, sign > 0, hit), color = sc.colors[Math.floor(state[index] / 9)];
      // Logo: một vòng tròn hở, đậm màu.
      const ring = Math.hypot(u, v);
      if (sc.logo && outer && state[index] === 4 && ((ring > 0.13 && ring < 0.24) || (Math.abs(v) < 0.04 && u > 0 && u < 0.2))) { paint(at, LOGO, shade, shine); continue; }
      if (outer && edge <= (sc.stickerless ? 0.485 : 0.44)) paint(at, color, shade, shine);
      else paint(at, sc.stickerless && outer ? color.map((v) => v * 0.45) : BLACK, shade, shine);
    }
  }
  // Ống kính hơi mềm: làm mờ 3x3, rồi thêm nhiễu cảm biến.
  data.set(back.pixels);
  const row = w * 3;
  for (let y = Math.max(1, y0 - 1); y < Math.min(h - 1, y1 + 1); y++) for (let x = Math.max(1, x0 - 1); x < Math.min(w - 1, x1 + 1); x++)
    for (let k = 0, at = (y * w + x) * 3; k < 3; k++, at++) {
      const sum = linear[at - row - 3] + linear[at - row] + linear[at - row + 3] + linear[at - 3] + linear[at] + linear[at + 3] + linear[at + row - 3] + linear[at + row] + linear[at + row + 3];
      data[(y * w + x) * 4 + k] = GAMMA[(sum / 9 * 4095) | 0];
    }
  let n = Math.floor(rng() * NOISE.length);
  for (let y = y0; y < y1; y++) for (let x = x0, i = (y * w + x0) * 4; x < x1; x++, i += 4) for (let k = 0; k < 3; k++) {
    n = n + 1 === NOISE.length ? 0 : n + 1;
    data[i + k] += sc.noise * NOISE[n];
  }
  return { width: w, height: h, data };
}

const SKIN = [206, 150, 122], BLACK = [18, 19, 21], LOGO = [24, 40, 90];
const POWER = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** 2.2);
const GAMMA = Float32Array.from({ length: 4096 }, (_, v) => 255 * (v / 4095) ** (1 / 2.2));
const NOISE = (() => {
  const rng = random(99);
  return Float32Array.from({ length: 65537 }, () => (rng() + rng() + rng() - 1.5) * 1.6);
})();
/** Nền phòng: tường xám ấm, áo xanh sẫm phía dưới, một mảng gỗ bên phải. */
const backdrops = new WeakMap<Scene, { linear: Float32Array; pixels: Uint8ClampedArray }>();
function backdrop(sc: Scene) {
  const known = backdrops.get(sc);
  if (known) return known;
  const { width: w, height: h } = sc, linear = new Float32Array(w * h * 3), pixels = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const rgb = y > h * 0.62 + 14 * Math.sin(x / 40) ? [58, 66, 92] : x > w * 0.8 ? [146, 104, 70] : [176 - y / 6, 170 - y / 6, 160 - y / 6];
    for (let k = 0; k < 3; k++) {
      const v = Math.min(1, (rgb[k] / 255) ** 2.2 * sc.tint[k]);
      linear[(y * w + x) * 3 + k] = v;
      pixels[(y * w + x) * 4 + k] = 255 * v ** (1 / 2.2);
    }
  }
  if (sc.clutter) {
    // Khung tranh, sách, màn hình, khuôn mặt: nhiều cạnh và nhiều màu.
    const rng = random(sc.clutter), pick = (n: number): number => Math.floor(rng() * n);
    for (let i = 0; i < 26; i++) {
      const face = i === 25, bw = face ? 0.3 * h : 6 + pick(w / 5), bh = face ? 0.4 * h : 6 + pick(h / 3);
      const bx = face ? w * (0.35 + rng() * 0.3) : pick(w), by = face ? h * 0.2 : pick(h), tone = pick(200) + 30;
      const rgb = face ? SKIN : rng() < 0.45 ? [tone, tone, tone] : [30 + pick(220), 30 + pick(220), 30 + pick(220)];
      for (let y = Math.max(0, Math.floor(by)); y < Math.min(h, by + bh); y++) for (let x = Math.max(0, Math.floor(bx)); x < Math.min(w, bx + bw); x++) {
        if (face && ((x - bx) / bw - 0.5) ** 2 + ((y - by) / bh - 0.5) ** 2 > 0.25) continue;
        for (let k = 0; k < 3; k++) {
          const v = Math.min(1, (rgb[k] / 255) ** 2.2 * 0.8 * sc.tint[k]);
          linear[(y * w + x) * 3 + k] = v;
          pixels[(y * w + x) * 4 + k] = 255 * v ** (1 / 2.2);
        }
      }
    }
  }
  const made = { linear, pixels };
  backdrops.set(sc, made);
  return made;
}

export interface Shot { view: View; state: readonly number[]; layer: Layer | null; /** Số bước đã xoay xong. */ done: number }
/** Kịch bản: tay đung đưa khối quanh góc nhìn `base` trong lúc xoay lần lượt từng bước. */
export function* perform(start: readonly number[], moves: readonly Move[], o: {
  base: View; sway: number; turnMs: number; pauseMs: number; leadMs?: number; tailMs?: number; fps?: number; seed?: number;
}): Generator<Shot> {
  const fps = o.fps ?? 30, step = 1000 / fps, lead = o.leadMs ?? 400;
  const phase = (o.seed ?? 1) * 1.7;
  let time = 0, state = start;
  const viewAt = (t: number): View => {
    const s = t / 1000, k = o.sway;
    const r = mul(mul(mul(turn("y", k * Math.sin(s * 1.9 + phase)), turn("x", k * 0.7 * Math.sin(s * 1.4 + 2 * phase))), turn("z", k * 0.5 * Math.sin(s * 1.1 + phase))), o.base.r);
    return { r, x: o.base.x + 0.0022 * k * Math.sin(s * 1.3 + phase), y: o.base.y + 0.0018 * k * Math.sin(s * 1.7), distance: o.base.distance * (1 + 0.003 * k * Math.sin(s * 0.9 + phase)) };
  };
  for (const until = time + lead; time < until; time += step) yield { view: viewAt(time), state, layer: null, done: 0 };
  for (const [i, m] of moves.entries()) {
    const length = m.n === 2 ? o.turnMs * 1.6 : o.turnMs;
    for (const from = time; time < from + length; time += step) {
      const t = (time - from) / length;
      yield { view: viewAt(time), state, layer: layerOf(m, t * t * (3 - 2 * t)), done: i };
    }
    state = applyMoves(state, [m]);
    for (const until = time + o.pauseMs; time < until; time += step) yield { view: viewAt(time), state, layer: null, done: i + 1 };
  }
  for (const until = time + (o.tailMs ?? 300); time < until; time += step) yield { view: viewAt(time), state, layer: null, done: moves.length };
}
