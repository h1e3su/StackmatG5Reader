import type { Pause } from "../account/api";
import type { Frame } from "../vision/frame";

/** So với hình cách đây chừng này: hai hình liền nhau thì tay xoay chậm gần như không khác gì. */
const GAP_MS = 60;
/** Mỗi ô của lưới so sánh rộng chừng này điểm ảnh. */
const CELL = 4;
/** Khác nhau ít hơn chừng này mức sáng thì coi là nhiễu của cảm biến. */
const NOISE = 5;
/** Lấy trung bình trong chừng này, vì giữa hai bước liền nhau tay cũng khựng lại một thoáng. */
const SMOOTH_MS = 200;
/** Chuyển động dưới phần này của mức thường thấy trong lượt giải thì coi là dừng tay. */
const STILL = 0.3;
/** Dừng ngắn hơn chừng này thì không đáng kể. */
export const PAUSE_MS = 600;

/** Đo xem hình chuyển động nhiều hay ít ở từng lúc, để tìm chỗ dừng tay. Không cần biết khối đang ở đâu. */
export class MotionMeter {
  private readonly recent: { time: number; cells: Float32Array }[] = [];
  private readonly samples: { time: number; amount: number }[] = [];

  see(frame: Frame, time: number): void {
    const cells = shrink(frame);
    while (this.recent.length > 1 && time - this.recent[1].time >= GAP_MS) this.recent.shift();
    const before = this.recent[0];
    if (before && before.cells.length === cells.length && time - before.time >= GAP_MS / 2) {
      let sum = 0;
      for (let i = 0; i < cells.length; i++) sum += Math.max(0, Math.abs(cells[i] - before.cells[i]) - NOISE);
      this.samples.push({ time, amount: sum / cells.length });
    }
    this.recent.push({ time, cells });
  }
  /** Các chỗ dừng tay trong đoạn từ `start` tới `end`, tính từ `start`; null nếu có quá ít hình để biết. */
  pauses(start: number, end: number): Pause[] | null {
    const inside = this.samples.filter((s) => s.time >= start && s.time <= end);
    if (inside.length < (end - start) / 200) return null;
    const smooth = inside.map(({ time }, i) => {
      let sum = 0, n = 0;
      for (let k = i; k >= 0 && time - inside[k].time <= SMOOTH_MS / 2; k--) { sum += inside[k].amount; n++; }
      for (let k = i + 1; k < inside.length && inside[k].time - time <= SMOOTH_MS / 2; k++) { sum += inside[k].amount; n++; }
      return sum / n;
    });
    const usual = [...smooth].sort((a, b) => a - b)[Math.floor(smooth.length * 0.6)];
    if (usual <= 0) return null; // cả đoạn đứng yên: không phải cảnh đang giải
    const found: Pause[] = [];
    let from = -1;
    for (let i = 0; i <= smooth.length; i++) {
      const still = i < smooth.length && smooth[i] < usual * STILL;
      if (still && from < 0) from = i;
      if (still || from < 0) continue;
      const at = inside[from].time, length = inside[i - 1].time - at;
      if (length >= PAUSE_MS) found.push({ at: Math.round(at - start), length: Math.round(length) });
      from = -1;
    }
    return found;
  }
}
/** Độ sáng trung bình của từng ô. */
function shrink({ width, height, data }: Frame): Float32Array {
  const columns = Math.floor(width / CELL), rows = Math.floor(height / CELL), out = new Float32Array(columns * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    let sum = 0;
    for (let y = r * CELL; y < (r + 1) * CELL; y++) for (let x = c * CELL, i = (y * width + x) * 4; x < (c + 1) * CELL; x++, i += 4)
      sum += data[i] * 0.3 + data[i + 1] * 0.6 + data[i + 2] * 0.1;
    out[r * columns + c] = sum / (CELL * CELL);
  }
  return out;
}
