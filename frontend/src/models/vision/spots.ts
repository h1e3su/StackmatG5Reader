/**
 * Khối đang ở đâu trong hình: chỗ dày đặc màu nhãn mà xung quanh thì không, và màu đổi liên tục theo từng ô.
 * Chỉ dùng năm màu tươi; bàn, giấy và tường trắng thì phòng nào cũng có.
 */
export interface Spot {
  x: number;
  y: number;
  cell: number;
  /** Phần diện tích có màu nhãn, từ 0 đến 1. */
  density: number;
}

/** Cỡ một ô (theo chiều cao ảnh) đem thử, từ xa tới gần. Ba cỡ đầu là khối cách webcam quá nửa mét. */
const SIZES = [0.04, 0.048, 0.058, 0.07, 0.085, 0.103, 0.125, 0.15];
/** Khối đang cầm vốn to thì khỏi tìm những cỡ nhỏ: thứ nhỏ hơn hẳn là khối khác để ở góc bàn. */
const USUAL_SMALLEST = 0.065, SHRUNK = 0.75;
/** Cỡ nhỏ nhất đáng tìm, khi ô của khối đang cầm to chừng `size` điểm ảnh (0 là chưa biết). */
export const smallestCell = (size: number, height: number): number => height * Math.max(SIZES[0], Math.min(USUAL_SMALLEST, size ? (SHRUNK * size) / height : 1));
/** Nửa cạnh của ô vuông phủ khối, và của vùng xung quanh, tính bằng ô. */
const INNER = 1.7, OUTER = 2.7;
/** Lấy mẫu thưa cho nhanh. */
const STEP = 3;

/** vivid[q] = 1 nếu màu thô q giống một nhãn màu tươi. */
export function vividColors(table: Float32Array): Uint8Array {
  const out = new Uint8Array(table.length / 6);
  for (let q = 0; q < out.length; q++) for (let c = 1; c < 6; c++) if (table[q * 6 + c] < 0.24) out[q] = 1;
  return out;
}

/** kinds[q] là số hiệu (1–5) của nhãn màu tươi giống màu thô q nhất. */
export function vividKinds(table: Float32Array): Uint8Array {
  const out = new Uint8Array(table.length / 6);
  for (let q = 0; q < out.length; q++) {
    let best = 1;
    for (let c = 2; c < 6; c++) if (table[q * 6 + c] < table[q * 6 + best]) best = c;
    out[q] = best;
  }
  return out;
}

/** Xét kỹ chừng này chỗ dày màu nhất. Mỗi màu nhãn có thêm trong đó thì điểm tăng chừng này. */
const LOOKED_AT = 24, VARIETY = 0.6;

/**
 * Đi sang bên đúng một ô là gặp màu khác: chỉ khối mới đổi màu dày như thế, áp phích hay áo thì không. Dấu hiệu này tính
 * thêm chừng này lần, để khối đứng ngay trước một mảng màu to vẫn nổi lên.
 */
const CHANGING = 2;
/** Chỗ to hơn khối tới chừng này lần thì là khối gộp lẫn với mấy món đồ sặc sỡ ở cạnh. */
const GROWN = 1.5;

/** Những chỗ đáng tìm nhất, chỗ tốt nhất trước. `expected`: ô của khối đang cầm to nhất là chừng này điểm ảnh (0 là chưa biết). */
export function findSpots(pixels: Uint16Array, width: number, height: number, vivid: Uint8Array, kinds: Uint8Array, smallest: number, expected = 0, count = 3): Spot[] {
  const w = Math.floor(width / STEP), h = Math.floor(height / STEP), sums = new Int32Array((w + 1) * (h + 1)), changes = new Int32Array(sums.length);
  /** Màu nhãn ở từng điểm lấy mẫu, 0 là không phải màu nhãn. */
  const thin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) {
    const q = pixels[(y * STEP + 1) * width + x * STEP + 1];
    if (vivid[q]) { thin[y * w + x] = kinds[q]; row++; }
    sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
  }
  /** Đếm những chỗ mà cách đó `far` điểm, sang phải hay xuống dưới, là một màu nhãn khác. */
  const compare = (far: number): void => {
    for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) {
      const here = thin[y * w + x];
      if (here) {
        const right = x + far < w ? thin[y * w + x + far] : 0, below = y + far < h ? thin[(y + far) * w + x] : 0;
        if (right && right !== here) row++;
        if (below && below !== here) row++;
      }
      changes[(y + 1) * (w + 1) + x + 1] = changes[y * (w + 1) + x + 1] + row;
    }
  };
  const inside = (table: Int32Array, x: number, y: number, half: number): number => {
    const x0 = Math.max(0, Math.round(x - half)), x1 = Math.min(w, Math.round(x + half)), y0 = Math.max(0, Math.round(y - half)), y1 = Math.min(h, Math.round(y + half));
    return table[y1 * (w + 1) + x1] - table[y0 * (w + 1) + x1] - table[y1 * (w + 1) + x0] + table[y0 * (w + 1) + x0];
  };
  const found: (Spot & { score: number })[] = [];
  for (const size of SIZES) {
    if (size * height < smallest || (expected && size * height > GROWN * expected)) continue;
    const cell = (size * height) / STEP, a = INNER * cell, b = OUTER * cell, area = 4 * a * a, ring = 4 * b * b - area;
    compare(Math.max(1, Math.round(cell)));
    // Chỗ to thì chắc hơn chỗ nhỏ, nhưng đã biết cỡ khối thì to hơn khối không được thêm điểm.
    const weight = expected ? Math.min(size, (1.1 * expected) / height) : size;
    for (let y = a * 0.7; y < h - a * 0.7; y += cell / 3) for (let x = a * 0.7; x < w - a * 0.7; x += cell / 3) {
      const core = inside(sums, x, y, a), contrast = core / area - 1.3 * ((inside(sums, x, y, b) - core) / ring);
      const score = (contrast + (CHANGING * inside(changes, x, y, a)) / area) * weight;
      if (score > 0) found.push({ x: x * STEP, y: y * STEP, cell: cell * STEP, density: core / area, score });
    }
  }
  found.sort((p, q) => q.score - p.score);
  const apart: (Spot & { score: number })[] = [];
  for (const spot of found) {
    if (apart.every((o) => Math.hypot(o.x - spot.x, o.y - spot.y) > 1.2 * spot.cell)) apart.push(spot);
    if (apart.length === LOOKED_AT) break;
  }
  // Tranh, sách hay áo phía sau là một mảng một màu; khối thì mỗi mặt một màu, xáo rồi thì càng nhiều màu.
  const seen = new Int32Array(6);
  const variety = ({ x, y, cell }: Spot): number => {
    seen.fill(0);
    let all = 0, squares = 0;
    for (let v = Math.max(0, Math.round(y - INNER * cell)); v < Math.min(height, y + INNER * cell); v += STEP)
      for (let u = Math.max(0, Math.round(x - INNER * cell)); u < Math.min(width, x + INNER * cell); u += STEP) {
        const q = pixels[v * width + u];
        if (vivid[q]) { seen[kinds[q]]++; all++; }
      }
    for (const n of seen) squares += n * n;
    return squares ? (all * all) / squares : 1;
  };
  for (const spot of apart) spot.score *= 1 + VARIETY * (variety(spot) - 1);
  return apart.sort((p, q) => q.score - p.score).slice(0, count).map(({ score: _, ...spot }) => spot);
}
