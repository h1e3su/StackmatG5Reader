/**
 * Khối đang ở đâu trong hình: chỗ dày đặc màu nhãn mà xung quanh thì không.
 * Chỉ dùng năm màu tươi; bàn, giấy và tường trắng thì phòng nào cũng có.
 */
export interface Spot {
  x: number;
  y: number;
  cell: number;
  /** Phần diện tích có màu nhãn, từ 0 đến 1. */
  density: number;
}

/** Cỡ một ô (theo chiều cao ảnh) đem thử, từ xa tới gần. */
const SIZES = [0.07, 0.085, 0.103, 0.125, 0.15];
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

/** Những chỗ đáng tìm nhất, chỗ tốt nhất trước. */
export function findSpots(pixels: Uint16Array, width: number, height: number, vivid: Uint8Array, count = 3): Spot[] {
  const w = Math.floor(width / STEP), h = Math.floor(height / STEP), sums = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) {
    row += vivid[pixels[(y * STEP + 1) * width + x * STEP + 1]];
    sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
  }
  const inside = (x: number, y: number, half: number): number => {
    const x0 = Math.max(0, Math.round(x - half)), x1 = Math.min(w, Math.round(x + half)), y0 = Math.max(0, Math.round(y - half)), y1 = Math.min(h, Math.round(y + half));
    return sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0];
  };
  const found: (Spot & { score: number })[] = [];
  for (const size of SIZES) {
    const cell = (size * height) / STEP, a = INNER * cell, b = OUTER * cell, area = 4 * a * a, ring = 4 * b * b - area;
    for (let y = a * 0.7; y < h - a * 0.7; y += cell / 3) for (let x = a * 0.7; x < w - a * 0.7; x += cell / 3) {
      const core = inside(x, y, a), score = (core / area - 1.3 * ((inside(x, y, b) - core) / ring)) * size;
      if (score > 0) found.push({ x: x * STEP, y: y * STEP, cell: cell * STEP, density: core / area, score });
    }
  }
  found.sort((p, q) => q.score - p.score);
  const out: Spot[] = [];
  for (const { score: _, ...spot } of found) {
    const { x, y, cell } = spot;
    if (out.every((o) => Math.hypot(o.x - x, o.y - y) > 1.2 * cell)) out.push(spot);
    if (out.length === count) break;
  }
  return out;
}
