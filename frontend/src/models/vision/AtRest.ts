/**
 * Nhìn xem khối có đang ở một trong những thế hay gặp lúc tay dừng lại không, không cần biết trước đó đã xoay gì.
 *
 * Tư thế được dò theo màu của khối đã giải: hình PLL nào cũng chỉ khác nó vài nhãn ở tầng cuối. Dò tự do như `CatchUp`
 * thì không được, vì khối gần xong toàn những mảng một màu, đặt khung lệch đi vẫn khớp.
 */
import { sameCube, solvedState, type CubeState } from "../cube/cube";
import { colorsOf } from "../cube/colors";
import { angleBetween, type Pose } from "./pose";
import type { PoseFit } from "./poseFit";
import { explainAtRest, type Rested } from "./restStates";
import type { FreeFit } from "./FreeFit";

const SOLVED = colorsOf(solvedState());
/** Số tư thế thử ở mỗi khung hình, số cái được xem kỹ, số cái được chỉnh, và số cái giữ lại cho khung sau. */
const TRIES = 2400, SHORT_LIST = 60, POLISHED = 8, KEPT = 4;
/**
 * Khớp tới mức này và hơn những khối khác trong nhóm chừng này (tổng mức sai) thì mới tính. Mức thứ hai tính cả những
 * nhãn quanh đó mà khối này không giải thích được: một lớp đang vặn dở thì chìa ra ngoài, tay chưa nghỉ.
 */
const FITS = 0.34, WHOLE = 0.335, LEAD = 0.4;
/** Phải thấy hai mặt trở lên, đủ từng này nhãn màu tươi khớp; chỉ hai màu thì cần nhiều hơn. */
const SEEN = 11, WITNESSES = 7, TWO_COLORS = 10, CLASHES = 1;
/** Quanh viền còn quá chừng này màu nhãn thì khung đang bỏ sót một lớp, có khi là lớp chưa giải. */
const OVERFLOW = 0.05;
/** Từng này lần nhìn phải cùng nói một điều, giữa chừng được hụt từng này lần liền. */
const AGREE = 3, MISSES = 1;

export interface Glimpse { state: CubeState; colors: readonly number[]; pose: Pose; cost: number; misfit: number }

export class AtRest {
  private guesses: Pose[] = [];
  private last = "";
  private times = 0;
  private misses = 0;
  private since = 0;
  private readonly reads = new Float64Array(54 * 6);

  /** propose: một tư thế nên thử, chọn theo chỗ thấy khối lần cuối và những chỗ dày màu nhãn. */
  constructor(private readonly fit: PoseFit, private readonly free: FreeFit, private readonly propose: (i: number, near: Pose) => Pose) {}

  /** Lần nhìn vừa rồi có thấy một khối như thế: nên nhìn tiếp ngay ở khung sau. */
  get hopeful(): boolean {
    return this.times > 0;
  }
  /** Tư thế này khớp với một khối trong nhóm không kém gì mức `cost` (tổng mức sai trên các nhãn thấy được, kể cả phần tính thêm cho mỗi bước đoán). */
  rivals(pose: Pose, cost: number): boolean {
    const { rest } = this.read(pose);
    if (rest.cost > cost) return false;
    this.guesses = [pose, ...this.guesses].slice(0, KEPT);
    return true;
  }
  reset(): void {
    this.guesses = [];
    this.calm();
  }
  /** Đã xem xong chuyện này: khỏi nhìn tiếp ngay, nhưng vẫn nhớ những tư thế hứa hẹn. */
  calm(): void {
    this.times = this.misses = 0;
  }
  /**
   * Xem khung hình vừa nạp vào `fit`, và để `fit` ở chế độ chặt. Trả về khối và tư thế khi vài lần nhìn liền, suốt `lasting` mili giây, đều nói vậy.
   * Thấy đúng khối đang nhớ (`known`) thì không có gì để nói.
   */
  look(near: Pose, time: number, lasting: number, known: CubeState | null): Glimpse | null {
    this.fit.tolerant = false;
    const seen = this.glimpse(near);
    if (!seen) {
      if (++this.misses > MISSES) this.times = 0;
      return null;
    }
    if (known && sameCube(seen.state, known)) { this.calm(); return null; }
    const key = seen.state.join();
    if (key !== this.last || !this.times) { this.times = 0; this.since = time; }
    this.last = key;
    this.misses = 0;
    this.times++;
    return this.times >= AGREE && time - this.since >= lasting ? seen : null;
  }
  private glimpse(near: Pose): Glimpse | null {
    const { fit } = this;
    const tries = Array.from({ length: TRIES }, (_, i) => { const pose = this.propose(i, near); return { pose, cost: fit.glance(pose, SOLVED) }; })
      .sort((a, b) => a.cost - b.cost).slice(0, SHORT_LIST).map(({ pose }) => ({ pose, cost: fit.cost(pose, SOLVED) })).sort((a, b) => a.cost - b.cost);
    const found = [near, ...this.guesses, ...tries.slice(0, POLISHED).map((t) => t.pose)].map((pose) => this.settle(pose)).sort((a, b) => a.cost - b.cost);
    this.guesses = [];
    for (const { pose } of found) if (this.guesses.length < KEPT && this.guesses.every((g) => angleBetween(g.r, pose.r) > 0.2)) this.guesses.push(pose);
    const [best] = found;
    return this.convincing(best) ? best : null;
  }
  /** Chỉnh tư thế, xem giống khối nào nhất, rồi chỉnh lại theo màu của khối đó. */
  private settle(from: Pose): Glimpse & { rest: Rested; seen: number } {
    const { fit } = this, first = fit.refine(from, SOLVED, null, 1, 2).pose, guess = this.read(first).rest;
    const { pose, cost, misfit } = fit.refine(first, guess.colors as unknown as number[], null, 0.6, 3), { rest, seen } = this.read(pose);
    return { state: rest.state, colors: rest.colors as unknown as number[], pose, cost: rest.state === guess.state ? cost : fit.cost(pose, rest.colors as unknown as number[]), misfit, rest, seen };
  }
  private read(pose: Pose): { rest: Rested; seen: number } {
    const { free, fit } = this;
    free.borrow(fit);
    const seen = free.read(pose, this.reads);
    return { rest: explainAtRest(this.reads), seen };
  }
  private convincing({ pose, colors, cost, misfit, rest, seen }: Glimpse & { rest: Rested; seen: number }): boolean {
    if (misfit > FITS || cost > WHOLE || rest.lead < LEAD || seen < SEEN) return false;
    if (this.fit.overflow(pose) > OVERFLOW) return false;
    // Hai mặt bên giống một hình PLL thì mặt trên vẫn có thể chưa đủ màu (OLL): phải thấy nó.
    if (rest.top >= 0 && !this.fit.shows(pose, rest.top)) return false;
    const { amount, kinds } = this.fit.evidence(pose, colors);
    return kinds >= 2 && amount >= (kinds > 2 ? WITNESSES : TWO_COLORS) && this.fit.contradictions(pose, colors) <= CLASHES && !this.fit.mistaken(pose, colors);
  }
}
