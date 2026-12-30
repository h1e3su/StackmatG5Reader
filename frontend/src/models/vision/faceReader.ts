/**
 * Tìm một mặt khối ở bất kỳ đâu trong hình, đọc màu 9 ô, và cho biết đã đủ rõ để chụp chưa.
 *
 * Bước 1 quét cả hình ở nhiều cỡ: mặt khối là chín ô trơn, có đường viền rõ bao quanh. Bước này chỉ
 * cộng trừ trên bảng tổng nên rất nhanh. Bước 2 so kỹ vài chỗ hứa hẹn nhất theo màu và chỉnh cho khít.
 */
import { paletteTable, quantize } from "./colorSpace";
import { guideCell, type Frame, type Rgb } from "./frame";

/** Lưới 3x3 khớp với mặt khối trong ảnh. */
export interface FaceFit {
  x: number;
  y: number;
  /** Cạnh một ô, tính bằng điểm ảnh. */
  cell: number;
  /** Góc nghiêng trong mặt phẳng ảnh (radian), dương là theo chiều kim đồng hồ. */
  roll: number;
}
export interface FaceReading {
  fit: FaceFit;
  /** Màu của 9 ô, từ trái sang phải, trên xuống dưới, theo ảnh thật (chưa lật gương). */
  cells: readonly Rgb[];
  /** Chín ô đều trơn, có màu của nhãn, và khác hẳn bên ngoài: đúng là có một mặt ở đó. */
  clear: boolean;
  /** Thấy rõ lưới 3x3. Nếu không thì có thể là mặt đã giải, cũng có thể chỉ là một tờ giấy. */
  sure: boolean;
}

const CENTERS = [-1, 0, 1].flatMap((row) => [-1, 0, 1].map((col): readonly [number, number] => [col, row]));
const MIDDLE = 4;
/** Điểm ngay ngoài mép, kèm ô nằm sát nó. */
const OUTSIDE = [-1, 0, 1].flatMap((k): (readonly [x: number, y: number, cell: number])[] =>
  [[k, -1.85, k + 1], [k, 1.85, k + 7], [-1.85, k, (k + 1) * 3], [1.85, k, (k + 1) * 3 + 2]]);
/** Chỗ lấy mẫu sát mép của một ô: lưới sai cỡ thì các điểm này rơi sang ô bên cạnh. */
const RIM = [-0.36, 0, 0.36].flatMap((dy) => [-0.36, 0, 0.36].map((dx): readonly [number, number] => [dx, dy])).filter(([dx, dy]) => dx || dy);
/** Trong ô thường thì lấy thêm phía trong. Ô tâm hay có logo nên chỉ lấy sát mép. */
const PROBE = [...RIM, ...[-0.18, 0.18].flatMap((dy) => [-0.18, 0.18].map((dx): readonly [number, number] => [dx, dy]))];
/** Các điểm trên, trải thành mảng số để `mismatch` chạy nhanh: nó được gọi hàng nghìn lần mỗi khung hình. */
const RIM_XY = Float64Array.from(RIM.flat()), PROBE_XY = Float64Array.from(PROBE.flat()), OUTSIDE_XYC = Float64Array.from(OUTSIDE.flat());
const middle = new Int32Array(9);

/** Vị trí byte của điểm (u, v) trong hệ trục của lưới. */
function locate(frame: Frame, fit: FaceFit, u: number, v: number): number {
  const c = Math.cos(fit.roll) * fit.cell, s = Math.sin(fit.roll) * fit.cell;
  const x = Math.round(fit.x + u * c - v * s), y = Math.round(fit.y + u * s + v * c);
  return (Math.min(frame.height - 1, Math.max(0, y)) * frame.width + Math.min(frame.width - 1, Math.max(0, x))) * 4;
}

// ---------- Bước 1: quét cả hình ----------
/** Cạnh một ô so với chiều cao ảnh: nhỏ nhất, lớn nhất, và mỗi nấc to thêm bao nhiêu. */
const SMALLEST = 0.054, LARGEST = 0.25, NEXT_SIZE = 1.14;
/** Tới cỡ này thì vẫn nhận ra là có một mặt, nhưng không đọc: khối nhỏ thế này hay là khối khác để ở góc bàn. */
const FAINTEST = 0.0365;
/** Nửa cạnh phần trong của một ô, và hai vòng kẹp lấy đường viền của mặt. */
const INNER = 0.22, RING_IN = 1.3, RING_OUT = 1.68;
const EDGE_CAP = 70, KEEP = 10, KEEP_PER_SIZE = 5;

let edges = new Int32Array(0), oddness = new Int32Array(0), kinds = new Uint8Array(0);
/** Bảng tổng của độ đổi màu và độ lạ màu: tổng trong một hình chữ nhật bất kỳ chỉ tốn bốn lần đọc. */
function prepare({ width: w, height: h, data }: Frame): void {
  const stride = w + 1, { nearest, strange } = paletteTable();
  if (edges.length !== stride * (h + 1)) {
    edges = new Int32Array(stride * (h + 1));
    oddness = new Int32Array(stride * (h + 1));
    kinds = new Uint8Array(w * h);
  }
  for (let y = 0; y < h; y++) {
    let edgeRow = 0, oddRow = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, at = i * 4, q = quantize(data[at], data[at + 1], data[at + 2]), below = (y + 1) * stride + x + 1;
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        let edge = 0;
        for (let k = at; k < at + 3; k++) {
          const across = Math.abs(data[k + 4] - data[k - 4]), down = Math.abs(data[k + 4 * w] - data[k - 4 * w]);
          if (across > edge) edge = across;
          if (down > edge) edge = down;
        }
        edgeRow += edge < EDGE_CAP ? edge : EDGE_CAP;
      }
      oddRow += strange[q];
      kinds[i] = 1 << nearest[q];
      edges[below] = edges[below - stride] + edgeRow;
      oddness[below] = oddness[below - stride] + oddRow;
    }
  }
}
const countBits = (v: number): number => { let n = 0; for (; v; v &= v - 1) n++; return n; };

interface Candidate { x: number; y: number; cell: number; score: number; colors: number }
function candidates(frame: Frame, smallest = SMALLEST, largest = LARGEST): FaceFit[] {
  const { width: w, height: h } = frame, stride = w + 1, found: Candidate[] = [];
  prepare(frame);
  const box = (table: Int32Array, x: number, y: number, r: number): number => {
    const top = (y - r) * stride + x, low = (y + r) * stride + x;
    return table[low + r] - table[top + r] - table[low - r] + table[top - r];
  };
  for (let cell = smallest * h; cell <= largest * h; cell *= NEXT_SIZE) {
    const half = Math.max(1, Math.round(INNER * cell)), step = Math.max(2, Math.round(cell * 0.2)), pitch = Math.round(cell);
    const a = Math.round(RING_IN * cell), b = Math.round(RING_OUT * cell);
    const area = (2 * half) ** 2, ringArea = 4 * (b * b - a * a), seamArea = 4 * a * a - 9 * area;
    const best: Candidate[] = [];
    for (let y = b; y <= h - b; y += step) for (let x = b; x <= w - b; x += step) {
      const odd = box(oddness, x, y, a) / (4 * a * a);
      if (odd > 80) continue;
      const core = box(edges, x, y, a), ring = (box(edges, x, y, b) - core) / ringArea;
      if (ring < 5) continue;
      let total = 0, smooth = 0, worst = 0, kind = 0;
      for (let dy = -pitch; dy <= pitch; dy += pitch) for (let dx = -pitch; dx <= pitch; dx += pitch) {
        const v = box(edges, x + dx, y + dy, half);
        total += v;
        kind |= kinds[(y + dy) * w + x + dx];
        if (dx === 0 && dy === 0) smooth += v * 0.3; // tâm hay có logo
        else { smooth += v; if (v > worst) worst = v; }
      }
      // Một ô bị loá hay một đầu ngón tay thì bỏ qua được. Nhiều màu khác nhau thì càng giống khối.
      const colors = Math.min(4, countBits(kind));
      const score = (smooth - worst) / (7.3 * area) - 0.8 * Math.min(ring, 28) - 0.6 * Math.min((core - total) / seamArea, 28) + 0.35 * odd - 4 * colors;
      if (best.length === KEEP_PER_SIZE && score >= best[KEEP_PER_SIZE - 1].score) continue;
      const twin = best.findIndex((c) => Math.abs(c.x - x) + Math.abs(c.y - y) < 0.5 * cell);
      if (twin >= 0) { if (best[twin].score <= score) continue; best.splice(twin, 1); }
      best.push({ x, y, cell, score, colors });
      best.sort((p, q) => p.score - q.score);
      if (best.length > KEEP_PER_SIZE) best.pop();
    }
    found.push(...best);
  }
  // Mỗi cỡ đều được giữ vài chỗ, rồi so sơ bộ ở vài góc nghiêng để chọn ra những chỗ đáng chỉnh kỹ.
  const rough = found.map(({ x, y, cell, colors }) => {
    let fit: FaceFit = { x, y, cell, roll: 0 }, score = Infinity;
    for (const roll of ROLLS) {
      const next = { x, y, cell, roll }, s = mismatch(frame, next) - SIZE_BONUS * Math.log(cell) - 14 * colors;
      if (s < score) { fit = next; score = s; }
    }
    return { fit, score };
  }).sort((p, q) => p.score - q.score);
  const kept: FaceFit[] = [];
  for (const { fit } of rough) {
    if (kept.length >= KEEP) break;
    if (kept.every((k) => Math.hypot(k.x - fit.x, k.y - fit.y) > 0.45 * k.cell || Math.abs(Math.log(k.cell / fit.cell)) > 0.2)) kept.push(fit);
  }
  return kept;
}

// ---------- Bước 2: so kỹ ----------
/** Càng nhỏ càng khớp: trong mỗi ô ít đổi màu, qua mép thì đổi màu. */
function mismatch({ width: w, height: h, data }: Frame, fit: FaceFit): number {
  const c = Math.cos(fit.roll) * fit.cell, s = Math.sin(fit.roll) * fit.cell;
  const at = (u: number, v: number): number => {
    const x = (fit.x + u * c - v * s + 0.5) | 0, y = (fit.y + u * s + v * c + 0.5) | 0;
    return ((y < 0 ? 0 : y >= h ? h - 1 : y) * w + (x < 0 ? 0 : x >= w ? w - 1 : x)) * 4;
  };
  const apart = (p: number, q: number): number => {
    const r = Math.abs(data[p] - data[q]), g = Math.abs(data[p + 1] - data[q + 1]), b = Math.abs(data[p + 2] - data[q + 2]);
    return r > g ? (r > b ? r : b) : g > b ? g : b;
  };
  let total = 0, worst = 0;
  for (let k = 0; k < 9; k++) {
    const col = (k % 3) - 1, row = ((k / 3) | 0) - 1, points = k === MIDDLE ? RIM_XY : PROBE_XY;
    const from = middle[k] = k === MIDDLE ? at(-0.3, -0.3) : at(col, row);
    let spread = 0;
    for (let i = 0; i < points.length; i += 2) {
      const d = apart(at(col + points[i], row + points[i + 1]), from);
      spread += d < 90 ? d : 90;
    }
    spread /= points.length / 2;
    total += spread;
    if (spread > worst) worst = spread;
  }
  total -= worst * 0.6;
  for (let i = 0; i < OUTSIDE_XYC.length; i += 3) total -= 0.3 * Math.min(60, apart(at(OUTSIDE_XYC[i], OUTSIDE_XYC[i + 1]), middle[OUTSIDE_XYC[i + 2]]));
  return total;
}
const ROLLS = [-0.2, -0.1, 0, 0.1, 0.2];
/** Trong một mặt lớn luôn lọt được lưới nhỏ, còn ngược lại thì không: cùng khớp thì lấy cái lớn. */
const SIZE_BONUS = 22;
function settle(frame: Frame, start: FaceFit): { fit: FaceFit; score: number } {
  let best = start, score = mismatch(frame, start);
  const attempt = (next: FaceFit): boolean => {
    const s = mismatch(frame, next);
    if (s >= score) return false;
    best = next; score = s;
    return true;
  };
  for (const roll of [-0.05, 0.05]) attempt({ ...start, roll: start.roll + roll });
  for (const size of [0.9, 1.1]) attempt({ ...best, cell: start.cell * size });
  for (let step = 1; step > 0.1; step /= 2) for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const d of [step, -step]) {
      moved = attempt({ ...best, x: best.x + d * 0.16 * best.cell }) || moved;
      moved = attempt({ ...best, y: best.y + d * 0.16 * best.cell }) || moved;
      moved = attempt({ ...best, cell: best.cell * (1 + d * 0.07) }) || moved;
      moved = attempt({ ...best, roll: best.roll + d * 0.07 }) || moved;
    }
    if (!moved) break;
  }
  return { fit: best, score };
}

/** Màu giữa của một vùng, và độ đổi màu trong đó. `hole`: bỏ phần giữa, nơi có logo. */
function patch(frame: Frame, fit: FaceFit, col: number, row: number, half: number, hole = 0): { color: Rgb; spread: number } {
  const channels: number[][] = [[], [], []];
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
    const u = (j / 4) * half, v = (i / 4) * half;
    if (Math.hypot(u, v) < hole) continue;
    const at = locate(frame, fit, col + u, row + v);
    for (let k = 0; k < 3; k++) channels[k].push(frame.data[at + k]);
  }
  let spread = 0;
  const color = channels.map((v) => {
    v.sort((a, b) => a - b);
    // Khoảng giữa 20% và 80%: vệt loá nhỏ, nhiễu hay mép của logo không làm hỏng ô.
    spread = Math.max(spread, v[Math.floor(v.length * 0.8)] - v[Math.floor(v.length * 0.2)]);
    return v[v.length >> 1];
  });
  return { color: color as unknown as Rgb, spread };
}

const EDGE_CONTRAST = 22, MAX_SPREAD = 46, MIN_EDGES = 9;
/** Bao nhiêu ô được phép loá. */
const MAX_ROUGH = 1;
/** Bao nhiêu ô được phép có màu lạ, tuỳ thấy mấy vạch lưới: lưới đã rõ thì màu lạ chỉ là do đèn. */
const MAX_ODD: readonly number[] = [1, 1, 2, 3, 9];
/** Các ô trắng trên cùng một mặt phải sáng gần như nhau; tối hơn nhiều là tường hay giấy phía sau. */
const SAME_WHITE = 0.78;
/** Phần các điểm sát mép phải cùng màu với ô của nó. */
const MIN_FILLED = 0.84;

/** Khe giữa hai ô phải tối hơn hai bên ít nhất chừng này, tính theo mức sáng và theo phần của độ sáng ở đó. */
const SEAM_DEPTH = 4, SEAM_SHARE = 0.06;
/** Trong bốn vạch chia mặt thành lưới 3x3, thấy được mấy vạch. */
function linesSeen(frame: Frame, fit: FaceFit, colors: readonly Rgb[]): number {
  const { data } = frame;
  let lines = 0;
  for (const upright of [true, false]) for (const edge of [0, 1]) {
    let seen = 0;
    for (let k = 0; k < 3; k++) {
      const p = colors[upright ? k * 3 + edge : edge * 3 + k], q = colors[upright ? k * 3 + edge + 1 : edge * 3 + 3 + k];
      if (Math.max(...p.map((v, c) => Math.abs(v - q[c]))) > 40) { seen++; continue; }
      const across = [-0.16, -0.08, 0, 0.08, 0.16].map((d) => {
        let sum = 0;
        for (const along of [-0.24, -0.12, 0, 0.12, 0.24]) {
          const at = upright ? locate(frame, fit, edge - 0.5 + d, k - 1 + along) : locate(frame, fit, k - 1 + along, edge - 0.5 + d);
          sum += data[at] + data[at + 1] + data[at + 2];
        }
        return sum / 15;
      });
      const beside = Math.min(across[0], across[4]);
      if (beside - Math.min(across[1], across[2], across[3]) > Math.max(SEAM_DEPTH, SEAM_SHARE * beside)) seen++;
    }
    if (seen >= 2) lines++;
  }
  return lines;
}

/** `last`: chỗ vừa thấy ở khung hình trước, nếu đang theo dõi một mặt. */
export function readFace(frame: Frame, last: FaceFit | null = null): FaceReading {
  if (last) {
    const again = examine(frame, settle(frame, last).fit).reading;
    if (again.clear) return again;
  }
  const judge = ({ fit, score }: { fit: FaceFit; score: number }) => {
    const { reading, odd, lines } = examine(frame, fit);
    return { reading, rank: score - SIZE_BONUS * Math.log(fit.cell) + 14 * odd - 10 * lines + (reading.clear ? 0 : 60) + (reading.sure ? 0 : 40) };
  };
  const byRank = (a: { rank: number }, b: { rank: number }): number => a.rank - b.rank;
  const found = candidates(frame).map((c) => judge(settle(frame, c))).sort(byRank);
  if (!found.length) return readGuide(frame);
  if (!found[0].reading.clear || !found[0].reading.sure) {
    // Khối có viền đen dày: lưới hơi nghiêng hay hơi nhỏ dễ bị kẹt giữa các khe, nên chỉnh lại từ vài thế khác.
    for (const { reading: { fit } } of found.slice(0, 3)) for (const roll of [-0.1, 0.1]) for (const size of [1, 1.09])
      found.push(judge(settle(frame, { ...fit, roll: fit.roll + roll, cell: fit.cell * size })));
    found.sort(byRank);
  }
  return found[0].reading;
}
/** Có một mặt khối thấy rõ lưới nhưng quá nhỏ để chụp: người dùng cần đưa nó lại gần. */
export const seesFarFace = (frame: Frame): boolean => candidates(frame, FAINTEST, SMALLEST).some((c) => {
  const { reading } = examine(frame, settle(frame, c).fit);
  return reading.clear && reading.sure;
});
/** Đọc mặt đang nằm trong khung gợi ý ở giữa hình, dù chưa đủ rõ để tự nhận ra. */
export function readGuide(frame: Frame): FaceReading {
  const guide = { x: frame.width / 2, y: frame.height / 2, cell: guideCell(frame.height), roll: 0 };
  return examine(frame, settle(frame, guide).fit).reading;
}
/** odd: số ô có màu lạ; lines: số vạch chia lưới thấy được. */
function examine(frame: Frame, fit: FaceFit): { reading: FaceReading; odd: number; lines: number } {
  const inner = CENTERS.map(([col, row], k) => (k === MIDDLE ? patch(frame, fit, col, row, 0.33, 0.27) : patch(frame, fit, col, row, 0.25)));
  const codes = inner.map(({ color: [r, g, b] }) => quantize(r, g, b)), { nearest, strange } = paletteTable();
  // Một bức tường trơn cũng cho 9 ô đều màu; mặt khối thì phải có mép.
  const borders = OUTSIDE.filter(([x, y, cell]) => {
    const outside = patch(frame, fit, x, y, 0.1).color;
    return Math.max(...outside.map((v, k) => Math.abs(v - inner[cell].color[k]))) > EDGE_CONTRAST;
  }).length;
  const rough = inner.filter((p) => p.spread >= MAX_SPREAD).length, odd = codes.filter((q) => strange[q] > 50).length;
  const cells = inner.map((p) => p.color), lines = linesSeen(frame, fit, cells);
  let filled = 0;
  CENTERS.forEach(([col, row], k) => {
    for (const [dx, dy] of RIM) {
      const at = locate(frame, fit, col + dx, row + dy);
      if (inner[k].color.every((v, c) => Math.abs(v - frame.data[at + c]) < 42)) filled++;
    }
  });
  const kinds = codes.map((q) => nearest[q]), whites = cells.filter((_, k) => kinds[k] === 0).map(([r, g, b]) => r + g + b);
  const matched = Math.min(...whites) >= SAME_WHITE * Math.max(...whites) || !whites.length;
  const crisp = borders === OUTSIDE.length && filled >= 0.95 * 72 && new Set(kinds).size >= 3;
  const reach = 1.5 * fit.cell, whole = fit.x > reach && fit.y > reach && fit.x < frame.width - reach && fit.y < frame.height - reach;
  return {
    odd, lines,
    reading: {
      fit, cells, sure: matched && (lines === 4 || (lines === 3 && crisp)),
      clear: whole && rough <= MAX_ROUGH && inner[MIDDLE].spread < MAX_SPREAD && odd <= MAX_ODD[lines] && borders >= MIN_EDGES && filled >= MIN_FILLED * 72,
    },
  };
}
