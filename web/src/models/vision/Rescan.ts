/**
 * Tự quét lại khi đã mất dấu lâu, trong lúc người dùng có thể vẫn đang xoay khối.
 *
 * Khác lượt quét đầu ở hai điểm: đã biết sáu màu tâm trông thế nào trong phòng này nên nhận mặt chắc
 * hơn và thứ tự nào cũng được; và khối có thể bị xoay giữa chừng, khi đó các mặt đã chụp hết đúng.
 */
import { colorsOf } from "../cube/colors";
import type { CubeState } from "../cube/cube";
import { dimWhite, isOther, lookalike, mismatches, TURN } from "./centers";
import { distance, featureOf, type Feature } from "./colorSpace";
import { FaceHold, isCentral, LONG_HOLD_MS, SCAN_ORDER, type Seen } from "./faceHold";
import { readFace, type FaceReading } from "./faceReader";
import { inferState, type Inferred } from "./inferState";
import type { Frame, Rgb } from "./frame";

/** Khác lần chụp trước từng này ô thì chắc là khối đã bị xoay, không phải do loá. */
const CHANGED = 3;
/** Thấy rõ lưới và đúng một trong sáu màu tâm đã biết thì chỉ cần đứng yên chừng này (mili giây), nhanh hơn lượt quét đầu. */
const QUICK_MS = 250;
/** Nhỏ hơn chừng này (so với chiều cao hình) thì là khối để ở xa trên bàn, không phải khối đang cầm. */
const SMALLEST = 0.07;

const distances = (to: Feature, list: readonly Feature[]): number[] => list.map((f) => distance(f, to));
const nearest = (to: Feature, list: readonly Feature[]): number => {
  const far = distances(to, list);
  return far.indexOf(Math.min(...far));
};
const meanOf = (list: readonly Rgb[]): Feature => {
  const all = list.map(featureOf);
  return [0, 1, 2].map((k) => all.reduce((s, f) => s + f[k], 0) / all.length) as unknown as Feature;
};

export class Rescan {
  shots: readonly (readonly Rgb[] | null)[] = [null, null, null, null, null, null];
  seen: Seen = { kind: "nothing" };
  reading: FaceReading | null = null;
  /** Một mặt vừa chụp khác hẳn trạng thái web đang nhớ: tìm theo trạng thái đó nữa cũng vô ích. */
  outdated = false;
  /** Khối bây giờ, nếu mấy mặt vừa chụp đã đủ để suy ra từ khối đang nhớ. */
  inferred: Inferred | null = null;
  private readonly hold = new FaceHold((a, b) => this.differ(a, b) < CHANGED);
  private readonly centers: readonly Feature[];
  private readonly palette: readonly Feature[];

  /** known: sáu mặt của lần quét trước. samples[c]: các mẫu của màu c. state: trạng thái web đang nhớ, có thể được sửa trong lúc quét. */
  constructor(known: readonly (readonly Rgb[])[], samples: readonly (readonly Rgb[])[], private readonly state: () => CubeState) {
    this.centers = known.map((cells) => featureOf(cells[4]));
    this.palette = samples.map(meanOf);
  }

  /** Mặt nên đưa ra tiếp; null khi đã đủ sáu mặt. */
  get target(): number | null {
    return SCAN_ORDER.find((f) => !this.shots[f]) ?? null;
  }

  /** Xem một khung hình. Trả về mặt vừa chụp xong, hoặc null. */
  see(frame: Frame, time: number): number | null {
    const last = this.hold.latest ?? (this.reading?.clear && this.reading.sure ? this.reading : null);
    const reading = readFace(frame, last?.fit ?? null), { seen, off } = this.identify(reading, frame);
    this.reading = reading;
    this.seen = seen;
    if (seen.kind !== "holding" && seen.kind !== "unsure") {
      this.hold.miss(time, seen.kind === "done");
      return null;
    }
    const firm = seen.kind === "holding", sure = firm && (off === 0 || off >= CHANGED);
    const cells = this.hold.keep(seen.face, firm, reading, time, sure ? QUICK_MS : LONG_HOLD_MS);
    if (!cells) return null;
    // Mặt đã chụp mà giờ khác đi: khối vừa bị xoay, nên những lần chụp trước đều cũ.
    if (off) this.restart();
    this.shots = this.shots.map((s, f) => (f === seen.face ? cells : s));
    this.seen = { kind: "done", face: seen.face };
    this.outdated ||= !this.matches(seen.face, cells);
    this.inferred = inferState(this.state(), this.shots.map((s, f) => s && s.map((c, i) => (i === 4 ? f : nearest(featureOf(c), this.palette)))));
    return seen.face;
  }
  /** Bỏ các mặt đã chụp, trừ mặt `keep` nếu có. */
  restart(keep: number | null = null): void {
    this.shots = this.shots.map((s, f) => (f === keep ? s : null));
    this.hold.clear();
  }

  /** off: mặt này đã chụp nhưng giờ có bao nhiêu ô khác. */
  private identify(reading: FaceReading, { width, height }: Frame): { seen: Seen; off: number } {
    const { cells } = reading, nothing = { seen: { kind: "nothing" }, off: 0 } as const;
    if (reading.clear && reading.fit.cell < SMALLEST * height) return reading.sure ? { seen: { kind: "far" }, off: 0 } : nothing;
    if (!reading.clear || dimWhite(cells, this.shots)) return nothing;
    const far = distances(featureOf(cells[4]), this.centers), face = far.indexOf(Math.min(...far)), shot = this.shots[face];
    if (shot && isOther(shot, cells)) {
      // Ánh sáng đã khác lúc quét lần đầu: cam ngả vàng hay ngả đỏ. Mặt này chưa chụp chứ không phải khối vừa bị xoay.
      const other = lookalike(face, far, this.shots);
      return reading.sure && other !== null ? { seen: { kind: "unsure", face: other }, off: 0 } : nothing;
    }
    const off = shot ? this.differ(shot, cells) : 0;
    if (shot && off <= 1) return { seen: { kind: "done", face }, off: 0 };
    if (reading.sure) return { seen: { kind: "holding", face }, off };
    return !shot && face === this.target && isCentral(reading, width, height) ? { seen: { kind: "unsure", face }, off: 0 } : nothing;
  }
  private differ(a: readonly Rgb[], b: readonly Rgb[]): number {
    return mismatches(a, b, (c) => nearest(c, this.palette));
  }
  /** Mặt này có đúng như trạng thái web đang nhớ không, dù cầm xoay chiều nào. */
  private matches(face: number, cells: readonly Rgb[]): boolean {
    const colors = colorsOf(this.state()), at = [0, 1, 2, 3, 4, 5].find((f) => colors[f * 9 + 4] === face)!;
    let seen = cells.map((c) => nearest(featureOf(c), this.palette));
    for (let k = 0; k < 4; k++) {
      if (seen.filter((c, i) => c !== colors[at * 9 + i]).length <= 1) return true;
      seen = TURN.map((i) => seen[i]);
    }
    return false;
  }
}
