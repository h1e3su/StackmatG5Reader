/**
 * Khớp tư thế khi chưa biết trạng thái khối, chỉ biết màu sáu tâm: mỗi nhãn được mang bất kỳ màu nào trong sáu màu,
 * miễn là cả nhãn cùng một màu. Nhờ vậy vẫn thấy khối dù nó đã bị xoay nhiều bước mà web không theo kịp.
 */
import { FOCAL, type Pose } from "./pose";
import { ALL_SEEN, LEFT, MIN_FACING, NEARER, OFF_FRAME, POINTS, PoseFit, RIM, SAMPLES, trust, UNSEEN, type Twist } from "./poseFit";

/** Tâm là nhãn duy nhất biết trước màu nên đáng giá gấp chừng này. */
const CENTER = 2;
const ALL = ALL_SEEN + 3 * (CENTER - 1);

export class FreeFit extends PoseFit {
  /** any[q]: màu thô q giống màu nhãn gần nhất tới mức nào. */
  private readonly any: Float32Array;
  private readonly sums = new Float64Array(6);
  private readonly best = new Int8Array(54);

  constructor(strict: Float32Array, lenient: Float32Array) {
    super(strict, lenient);
    this.any = Float32Array.from({ length: strict.length / 6 }, (_, q) => Math.min(...strict.subarray(q * 6, q * 6 + 6)));
  }

  /** Như PoseFit, nhưng trong `colors` chỉ dùng màu của sáu tâm. */
  override glance(pose: Pose, colors: readonly number[]): number {
    const { strict, any, facing } = this;
    this.look(pose, pose.r, 0);
    let total = 0, weight = 0, held = 0;
    for (let face = 0; face < 6; face++) {
      if (facing[face] < MIN_FACING) continue;
      const w = trust(facing[face]), center = face * 9 + 4;
      for (let i = face * 9; i < face * 9 + 9; i++) {
        const at = i * SAMPLES * 3, q = this.sample(pose, pose.r, POINTS[at], POINTS[at + 1], POINTS[at + 2]);
        total += w * (q < 0 ? OFF_FRAME : i === center ? CENTER * strict[q * 6 + colors[i]] : any[q]);
        if (q >= 0) held += this.vivid[q] * facing[face];
      }
      weight += (8 + CENTER) * w;
    }
    return weight ? (total + LEFT * this.leftOver(pose, held * pose.cell * pose.cell * NEARER) + UNSEEN * Math.max(0, ALL - weight)) / ALL + this.resized(pose.cell) : 1;
  }
  override cost(pose: Pose, colors: readonly number[], _twist: Twist | null = null, limit = Infinity): number {
    const { strict, facing, pixels, width, height, sums, best } = this, r = pose.r;
    this.look(pose, r, 0);
    let weight = 0;
    for (let face = 0; face < 6; face++) weight += (8 + CENTER) * trust(facing[face]);
    this.misfit = 1;
    if (!weight) return 1;
    const base = UNSEEN * Math.max(0, ALL - weight) + ALL * this.resized(pose.cell), most = limit * ALL - base;
    const f = FOCAL * height, far = f / pose.cell, midX = width / 2, midY = height / 2, cx = (pose.x - midX) / pose.cell, cy = (pose.y - midY) / pose.cell;
    let total = 0, held = 0;
    for (let i = 0; i < 54; i++) {
      const toward = facing[(i / 9) | 0];
      if (toward < MIN_FACING) { i += 8; continue; }
      if (total >= most) return Math.max(limit, (total + base) / ALL);
      sums.fill(0);
      let area = 0;
      for (let at = i * SAMPLES * 3, end = at + SAMPLES * 3; at < end; at += 3) {
        const x = POINTS[at], y = POINTS[at + 1], z = POINTS[at + 2], k = f / (far - (r[6] * x + r[7] * y + r[8] * z));
        const u = (midX + k * (cx + r[0] * x + r[1] * y + r[2] * z)) | 0, v = (midY + k * (cy - (r[3] * x + r[4] * y + r[5] * z))) | 0;
        if (u < 0 || v < 0 || u >= width || v >= height) for (let c = 0; c < 6; c++) sums[c] += OFF_FRAME;
        else {
          const q = pixels[v * width + u];
          for (let c = 0; c < 6; c++) sums[c] += strict[q * 6 + c];
          if (this.vivid[q]) area += k * k;
        }
      }
      let m = 0;
      for (let c = 1; c < 6; c++) if (sums[c] < sums[m]) m = c;
      best[i] = m;
      held += (toward * area) / SAMPLES;
      total += (trust(toward) / SAMPLES) * (i % 9 === 4 ? CENTER * sums[colors[i]] : sums[m]);
    }
    for (let at = 0; at < RIM.length; at += 6) {
      const toward = facing[RIM[at]];
      if (toward < MIN_FACING || facing[RIM[at + 1]] > MIN_FACING) continue;
      const q = this.sample(pose, r, RIM[at + 3], RIM[at + 4], RIM[at + 5]);
      if (q >= 0) total += trust(toward) * 0.6 * Math.max(0, 1 - 2 * strict[q * 6 + best[RIM[at + 2]]]);
    }
    this.misfit = total / weight;
    return (total + base + LEFT * this.leftOver(pose, held)) / ALL;
  }

  /**
   * Từng nhãn khác từng màu tới mức nào: out[nhãn * 6 + màu], đã nhân với độ tin của mặt; mặt khuất là 0.
   * Dùng bảng màu dễ tính: chỗ tay che thì màu nào cũng như nhau, không nói lên điều gì. Trả về tổng độ tin.
   */
  read(pose: Pose, out: Float64Array): number {
    const { lenient, facing } = this;
    this.look(pose, pose.r, 0);
    let weight = 0;
    out.fill(0);
    for (let i = 0; i < 54; i++) {
      const w = trust(facing[(i / 9) | 0]);
      if (!w) continue;
      weight += w;
      for (let s = 0; s < SAMPLES; s++) {
        const at = (i * SAMPLES + s) * 3, q = this.sample(pose, pose.r, POINTS[at], POINTS[at + 1], POINTS[at + 2]);
        for (let c = 0; c < 6; c++) out[i * 6 + c] += (w / SAMPLES) * (q < 0 ? OFF_FRAME : lenient[q * 6 + c]);
      }
    }
    return weight;
  }
}
