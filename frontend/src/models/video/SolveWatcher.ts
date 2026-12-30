import type { Pause, SolveMeasures } from "../account/api";
import { movesText, type Move } from "../cube/algorithm";
import { applyMoves, sameCube, solvedState, type CubeState } from "../cube/cube";
import type { CameraSide } from "../types";
import type { Frame } from "../vision/frame";
import { WebcamModel } from "../WebcamModel";
import { MotionMeter, PAUSE_MS } from "./MotionMeter";
import { stageTimes, type Step } from "./stages";

/** Xoay đi rồi xoay ngược lại trong chừng này mới kể là thừa; lâu hơn thì có thể là đổi ý sau khi đã nghĩ. */
const BACK_MS = 1500;
/** Mất dấu khối lâu chừng này giữa lượt giải thì thôi đếm: chắc chắn đã sót bước, mà tìm lại khối thì rất nặng máy. */
const LOST_MS = 3000;
/** Vì sao web không đếm được bước. null: đếm được. */
export type TrackProblem = "off" | "noScan" | "badColors" | "lost" | "unsolved";
/** Những mốc học sinh tự đánh dấu (ms, tính từ đầu video gốc). */
export interface Marks {
  start: number;
  cross: number | null;
  f2l: number | null;
  oll: number | null;
  end: number;
}
interface Turn extends Step { moves: readonly Move[] }

const FACES = "URFDLB".split("");
const isTurn = (m: Move): boolean => FACES.includes(m.base);
const oneTurn = (a: CubeState, b: CubeState): boolean =>
  FACES.some((base) => [1, 2, 3].some((n) => sameCube(applyMoves(a, [{ base, n } as Move]), b)));

/**
 * Xem một video đã quay: đo chuyển động trong hình, và nếu đầu video có đưa đủ sáu mặt thì bám theo khối như ở trang
 * Webcam. Chỉ đưa ra số bước khi bám được liền mạch từ đầu tới lúc khối giải xong; còn nghi ngờ thì nói là không đo được.
 */
export class SolveWatcher {
  private readonly motion = new MotionMeter();
  private readonly cube: WebcamModel | null;
  /** Khối lúc bắt đầu giải, rồi sau mỗi bước. */
  private turns: Turn[] = [];
  /** Đã sót bước trong lúc giải. */
  private broken = false;
  private done = false;
  private started = false;
  /** Mất dấu từ lúc nào; -1 là đang thấy. */
  private lostSince = -1;

  /** @param track đầu video có quay cảnh đưa từng mặt vào camera */
  constructor(private readonly marks: Pick<Marks, "start" | "end">, track: boolean, side: CameraSide, random?: () => number) {
    this.cube = track ? new WebcamModel(side, random) : null;
    // Mất dấu rồi mới nhận lại được thì đã sót bước ở giữa.
    this.cube?.on("recognised", () => { this.broken = this.started; });
    this.cube?.on("scanned", ({ again }) => { if (again) this.broken = this.started; });
  }

  /** @param time giây phút trong video gốc (ms) */
  see(frame: Frame, time: number): void {
    const { cube, marks } = this;
    if (time >= marks.start && time <= marks.end) this.motion.see(frame, time);
    // Đã đếm xong, hoặc chắc chắn không đếm được nữa, thì không bám khối cho đỡ nặng máy.
    if (!cube || this.done || this.broken || time > marks.end || (time > marks.start && !this.started && cube.phase !== "track")) return;
    cube.process(frame, time);
    if (cube.phase !== "track" || !cube.state || time < marks.start) return;
    if (!this.started) {
      this.started = true;
      cube.clearMoves(); // những bước trước lúc giải không tính
      this.turns = [{ time, state: cube.state, moves: cube.moves }];
      return;
    }
    if (!cube.rescan) this.lostSince = -1;
    else if (this.lostSince < 0) this.lostSince = time;
    else if (time - this.lostSince > LOST_MS) this.broken = true;
    this.note(cube.state, cube.moves, time);
  }
  private note(state: CubeState, moves: readonly Move[], time: number): void {
    const last = this.turns[this.turns.length - 1];
    if (moves === last.moves) return;
    // Web vừa rút lại vài bước vì nhìn rõ hơn: quay về đúng danh sách cũ.
    const back = this.turns.findIndex((t) => t.moves === moves);
    if (back >= 0) { this.turns.length = back + 1; return; }
    if (sameCube(state, last.state)) { this.turns[this.turns.length - 1] = { ...last, moves }; return; } // chỉ đổi cách gọi tên
    this.turns.push({ time, state, moves });
    // Giải xong rồi thì tay đặt khối xuống, không còn bước nào nữa.
    this.done = !this.broken && sameCube(state, solvedState());
  }

  /** Vì sao không đếm được bước, để nói cho học sinh. */
  get problem(): TrackProblem | null {
    const { cube, turns } = this;
    if (!cube) return "off";
    if (cube.phase === "fix") return "badColors";
    if (!this.started) return "noScan";
    if (this.broken) return "lost";
    return this.done && turns.length > 1 ? null : "unsolved";
  }
  /** Các bước đã nhận ra, viết từ phía người giải. Rỗng khi không đếm được. */
  get solution(): string {
    return this.problem === null ? movesText(this.made) : "";
  }
  private get made(): readonly Move[] {
    return this.turns[this.turns.length - 1].moves;
  }

  /** Ưu tiên mốc web đọc được; không có thì dùng mốc học sinh đánh dấu. */
  measure(marks: Marks): SolveMeasures {
    const { start, end } = marks, total = Math.round(end - start);
    const own = (at: number | null): number | null => (at === null ? null : Math.round(at - start));
    const byHand = { cross: own(marks.cross), f2l: own(marks.f2l), oll: own(marks.oll) };
    const marked = Object.values(byHand).some((v) => v !== null);
    const motion = this.motion.pauses(start, end);
    const base: SolveMeasures = {
      total, ...byHand, stagesBy: marked ? "student" : null, pauses: motion, pausesBy: motion && "motion", moves: null, wasted: null, rotations: null,
    };
    if (this.problem !== null) return base;
    const stages = stageTimes(this.turns), { made } = this, wasted = this.wasted();
    return {
      ...base,
      ...(stages && { cross: own(stages.cross)!, f2l: own(stages.f2l)!, oll: own(stages.oll)!, stagesBy: "web" as const }),
      pauses: this.gaps(), pausesBy: "moves",
      // Danh sách đã gộp hai bước ngược nhau thành không có gì, nên phải cộng lại.
      moves: made.filter(isTurn).length + wasted, wasted, rotations: made.filter((m) => !isTurn(m)).length,
    };
  }
  private gaps(): Pause[] {
    return this.turns.slice(1).flatMap(({ time }, i) => {
      const before = this.turns[i].time, length = Math.round(time - before);
      // Khoảng trống đầu tiên là lúc nghĩ trước bước đầu, tính từ lúc bắt đầu giải.
      return length >= PAUSE_MS ? [{ at: Math.max(0, Math.round(before - this.marks.start)), length }] : [];
    });
  }
  private wasted(): number {
    let n = 0;
    for (let i = 2; i < this.turns.length; i++) {
      const [a, b, c] = [this.turns[i - 2], this.turns[i - 1], this.turns[i]];
      if (c.time - b.time <= BACK_MS && sameCube(a.state, c.state) && oneTurn(a.state, b.state)) { n += 2; i++; }
    }
    return n;
  }
}
