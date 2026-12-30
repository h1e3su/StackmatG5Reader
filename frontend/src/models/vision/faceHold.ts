/** Phần chung của lượt quét đầu và lúc tự quét lại: một mặt phải đứng yên một lúc thì mới chụp. */
import { sameFace } from "./centers";
import type { FaceReading } from "./faceReader";
import type { Rgb } from "./frame";

/** Bộ quét đang thấy gì. `done`: mặt này đã chụp rồi; `holding`: sắp chụp mặt `face`; `unsure`: giống một mặt nhưng chưa thấy rõ lưới; `far`: có một mặt nhưng ở xa quá. */
export type Seen = { kind: "nothing" } | { kind: "far" } | { kind: "done"; face: number } | { kind: "holding"; face: number } | { kind: "unsure"; face: number };

/** Thứ tự quét, theo số của mặt (U R F D L B): bốn mặt quanh trước, rồi trên và dưới. */
export const SCAN_ORDER: readonly number[] = [2, 1, 5, 4, 0, 3];
/** Thấy rõ một mặt bao lâu thì tự chụp: khi đã chắc là mặt nào, và khi chưa chắc. */
export const HOLD_MS = 330, LONG_HOLD_MS = 900;

/** Hình nhoè hay bị che trong một chớp thế này thì vẫn tính tiếp. */
const BLINK_MS = 260;
/** Số khung hình gần nhất dùng để lấy màu. */
const BLEND = 12;

/** Vẫn là mặt đó ở khung hình kế tiếp: tay được trôi nhẹ, miễn là không giật sang chỗ khác. */
const near = (a: FaceReading, b: FaceReading): boolean =>
  Math.hypot(a.fit.x - b.fit.x, a.fit.y - b.fit.y) < a.fit.cell * 0.8 && Math.abs(Math.log(a.fit.cell / b.fit.cell)) < 0.2;
/** Màu giữa của nhiều khung hình: một vệt loá hay nhiễu ở vài khung không làm sai màu. */
const middleOf = (list: readonly FaceReading[]): Rgb[] =>
  list[0].cells.map((_, i) => [0, 1, 2].map((k) => list.map((r) => r.cells[i][k]).sort((a, b) => a - b)[list.length >> 1]) as unknown as Rgb);
/** Chỗ mặt khối nằm gần giữa hình và không quá nhỏ. */
export const isCentral = ({ fit: { x, y, cell } }: FaceReading, width: number, height: number): boolean =>
  Math.hypot(x - width / 2, y - height / 2) < 0.3 * height && cell > 0.07 * height;

export class FaceHold {
  /** same: hai lần đọc có phải cùng một mặt không. */
  constructor(private readonly same: (a: readonly Rgb[], b: readonly Rgb[]) => boolean = sameFace) {}

  private held: { face: number; since: number; last: number; readings: FaceReading[] } | null = null;

  get latest(): FaceReading | null {
    return this.held?.readings.at(-1) ?? null;
  }
  /** Thấy mặt `face`. Đứng yên đủ `needed` mili giây thì trả về chín màu của nó. `firm`: thấy rõ lưới. */
  keep(face: number, firm: boolean, reading: FaceReading, time: number, needed: number): readonly Rgb[] | null {
    const { held } = this;
    if (held && held.face === face && near(held.readings.at(-1)!, reading) && this.same(held.readings.at(-1)!.cells, reading.cells)) {
      held.last = time;
      held.readings = [...held.readings.slice(1 - BLEND), reading];
      if (time - held.since < needed) return null;
      this.held = null;
      return middleOf(held.readings);
    }
    if (!held || time - held.last > BLINK_MS || firm) this.held = { face, since: time, last: time, readings: [reading] };
    return null;
  }
  /** Khung hình này không có mặt nào cần chụp. */
  miss(time: number, forget: boolean): void {
    if (this.held && (forget || time - this.held.last > BLINK_MS)) this.held = null;
  }
  clear(): void {
    this.held = null;
  }
}
