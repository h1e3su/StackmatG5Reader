/**
 * Đuổi kịp khối sau khi mất dấu: đọc thẳng những mặt đang thấy, không cần biết trước trạng thái, rồi tìm xem từ
 * trạng thái đang nhớ phải xoay những bước nào mới ra được như thế. Tay cứ cầm và xoay như thường.
 */
import type { Move } from "../cube/algorithm";
import { colorsOf } from "../cube/colors";
import type { CubeState } from "../cube/cube";
import type { Frame } from "./frame";
import { FreeFit } from "./FreeFit";
import { follows, MissedMoves } from "./missedMoves";
import { angleBetween, type Pose } from "./pose";

/** Số tư thế thử ở mỗi khung hình, số cái được xem kỹ, số cái được chỉnh, và số cái giữ lại cho khung sau. */
const TRIES = 2400, SHORT_LIST = 50, POLISHED = 6, KEPT = 4;
/** Khớp kém hơn mức này thì tư thế đó sai, bỏ luôn kẻo kẹt mãi ở đó. */
const HOPELESS = 0.5;
/** Phải khớp tới mức này (ngón cái che nửa mặt thì cũng chỉ được chừng đó), hơn mọi cách khác chừng này, và thấy từng này nhãn. */
const FITS = 0.4, LEAD = 0.022, SEEN = 14;
/** Mặt bàn cũng có thể giống một mặt xanh dương: phải thấy đủ từng này màu khác nhau. */
const KINDS = 3;
/** Từng này khung hình liền phải cùng nói một điều, hoặc nối tiếp nhau đúng một bước vì tay vẫn đang xoay. */
const AGREE = 3;
/** Khi vẫn đang bám thì cách giải thích khác phải khớp hơn trạng thái đang nhớ chừng này. */
const CLEARLY_BETTER = 0.06;

interface Reading {
  moves: readonly Move[];
  from: Uint8Array;
  misfit: number;
  lead: number;
  seen: number;
}

export class CatchUp {
  private guesses: Pose[] = [];
  /** Tư thế vừa giải thích được ở khung trước: xem nó trước tiên. */
  private favourite: Pose | null = null;
  private turn = 0;
  private last: Uint8Array | null = null;
  private times = 0;
  private readonly reads = new Float64Array(54 * 6);
  private readonly missed = new MissedMoves();

  /** propose: một tư thế nên thử, chọn theo chỗ thấy khối lần cuối và những chỗ dày màu nhãn. */
  constructor(readonly fit: FreeFit, private readonly propose: (i: number, near: Pose) => Pose) {}

  reset(): void {
    this.guesses = [];
    this.favourite = null;
    this.last = null;
    this.times = 0;
  }

  /** Xem một khung hình. Trả về những bước đã lỡ và tư thế hiện tại khi đã chắc, còn không thì null. */
  look(frame: Frame, state: CubeState, near: Pose): { moves: readonly Move[]; pose: Pose; cost: number } | null {
    const { fit } = this, colors = colorsOf(state);
    fit.load(frame);
    const fresh = Array.from({ length: TRIES }, (_, i) => { const pose = this.propose(i, near); return { pose, cost: fit.glance(pose, colors) }; })
      .sort((a, b) => a.cost - b.cost).slice(0, SHORT_LIST).map(({ pose }) => ({ pose, cost: fit.cost(pose, colors) })).sort((a, b) => a.cost - b.cost);
    const polished = [...this.guesses, ...fresh.slice(0, POLISHED).map((f) => f.pose)].map((p) => fit.refine(p, colors, null, 1, 3)).sort((a, b) => a.cost - b.cost);
    const apart: Pose[] = [];
    for (const { pose } of polished) if (apart.length < KEPT && apart.every((p) => angleBetween(p.r, pose.r) > 0.2)) apart.push(pose);
    // Điểm khớp tự do chỉ nói "đây giống một khối". Khối thật còn phải xoay ra được từ trạng thái đang nhớ.
    // Hỏi câu đó tốn thời gian, nên mỗi khung chỉ hỏi về tư thế giống nhất và lần lượt từng tư thế còn lại.
    const known = this.favourite && fit.refine(this.favourite, colors, null, 0.5, 3).pose;
    const asked = [known ?? apart[0], apart[known ? this.turn % apart.length : 1 + (this.turn % Math.max(1, apart.length - 1))]].filter((p) => p !== undefined);
    this.turn++;
    const explained = asked.map((pose) => ({ pose, ...this.read(pose, colors) })).sort((a, b) => a.misfit - b.misfit), [best] = explained;
    const hopeless = explained.filter((e) => e.misfit > HOPELESS).map((e) => e.pose);
    this.guesses = apart.filter((p) => !hopeless.includes(p));
    this.favourite = best.misfit < FITS ? best.pose : null;
    if (!this.convincing(best, best.pose, colors)) { this.last = null; this.times = 0; return null; }
    this.times = this.last && follows(this.last, best.from) ? this.times + 1 : 1;
    this.last = best.from;
    return this.times < AGREE ? null : { moves: best.moves, pose: best.pose, cost: best.misfit * best.seen };
  }
  /** Đã nhìn thẳng ra khối: các bước đã lỡ kể từ khối đang nhớ. */
  between(colors: readonly number[], now: readonly number[]): readonly Move[] | null {
    return this.missed.between(colors, now);
  }
  /** Đang bám mà thử xem có cách nào giải thích ảnh này hơn hẳn trạng thái đang nhớ không: rỗng là không có. */
  doubt(frame: Frame, state: CubeState, pose: Pose): readonly Move[] {
    this.fit.load(frame);
    const colors = colorsOf(state), best = this.read(pose, colors);
    if (!best.moves.length || !this.convincing(best, pose, colors)) return [];
    let now = 0;
    for (let i = 0; i < 54; i++) if (i % 9 !== 4) now += this.reads[i * 6 + colors[i]];
    return now / best.seen - best.misfit > CLEARLY_BETTER ? best.moves : [];
  }

  private convincing({ misfit, lead, seen, from }: Reading, pose: Pose, colors: readonly number[]): boolean {
    return misfit < FITS && lead > LEAD && seen > SEEN && this.fit.evidence(pose, colors.map((_, i) => colors[from[i]])).kinds >= KINDS;
  }
  private read(pose: Pose, colors: readonly number[]): Reading {
    const seen = this.fit.read(pose, this.reads), best = seen > SEEN ? this.missed.explain(colors, this.reads) : null;
    return best ? { moves: best.moves, from: best.from, misfit: best.cost / seen, lead: best.lead / seen, seen } : { moves: [], from: new Uint8Array(0), misfit: 1, lead: 0, seen };
  }
}
