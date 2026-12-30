import { movesText, type Move } from "./cube/algorithm";
import { colorsOf, type ColorsProblem } from "./cube/colors";
import { sameCube, type CubeState } from "./cube/cube";
import { Observable } from "./Observable";
import type { CameraSide } from "./types";
import { CubeTracker } from "./vision/CubeTracker";
import { centerDistances, dimWhite, isOther, lookalike, sameFace, sortShots } from "./vision/centers";
import { FaceHold, HOLD_MS, isCentral, LONG_HOLD_MS, SCAN_ORDER, type Seen } from "./vision/faceHold";
import { readFace, readGuide, seesFarFace, type FaceFit, type FaceReading } from "./vision/faceReader";
import { guideCell, type Frame, type Rgb } from "./vision/frame";
import { appendMove, faceToward, fromUserSide, nearestGrip, regrip, renameMove, type Grip } from "./vision/grip";
import { labelColors, resolveColors } from "./vision/labelColors";
import { facesSeen, FOCAL, multiply, rotation, SHOW_FACE, type Mat3, type Pose } from "./vision/pose";
import { LAYERS, type Twist } from "./vision/poseFit";
import { Rescan } from "./vision/Rescan";
import { SteadyPose } from "./vision/steadyPose";

/** scan: quét từng mặt; fix: đã đủ sáu mặt nhưng màu không hợp lệ; track: bám theo khối. */
export type WebcamPhase = "scan" | "fix" | "track";

interface WebcamEvents {
  /** Có gì đó cần vẽ lại trong bảng thông tin. */
  change: undefined;
  /** Vừa xử lý xong một khung hình. */
  frame: undefined;
  /** Vừa chụp xong một mặt. */
  captured: { face: number };
  /** Đã có đủ khối. `rolled` là số mặt bị cầm lệch mà web đã tự xoay lại; `again`: web vừa tự quét lại sau khi mất dấu. */
  scanned: { rolled: number; again: boolean };
  /** Nhìn ra khối là gì nhưng không đọc kịp những bước vừa xoay: danh sách bước tính lại từ đây. */
  recognised: undefined;
  /** Tự quét lại đủ sáu mặt nhưng chúng không ghép thành một khối: khối đã bị xoay giữa chừng, hoặc đọc sai màu. */
  mismatched: undefined;
}

export { SCAN_ORDER, type Seen };
/** Mặt nào phải ở phía trên khi đưa mặt thứ i vào khung. */
export const TOP_WHEN_SHOWN: readonly number[] = [5, 0, 0, 2, 0, 0];

/** Màu tâm giống một màu khác hơn, nhưng chỉ hơn chừng này, thì vẫn tin là mặt đang cần. */
const TRUST_TARGET = 0.12;
/** Nhìn thấy ít hơn ba mặt bao lâu thì nhắc. */
const FLAT_MS = 2000;
/** Khối 3D quay một lớp trong bao lâu. */
const TURN_MS = 120;
/** Nhớ danh sách trước từng này bước gần nhất để còn rút lại được. */
const REMEMBERED = 60;
/** Không thấy khối bao lâu thì mới báo mất dấu; xoay nhanh làm mất hình một chớp là chuyện thường. */
const MISSING_MS = 700;
/** Mất dấu lâu chừng này thì nhiều khả năng đã sót bước, đứng chờ cũng không khớp lại được: bắt đầu tự quét lại. */
const ASTRAY_MS = 4000;
/** Trong lúc tự quét lại mà khớp lại được với khối cũ: phải thấy ít nhất hai mặt liên tục chừng này mới tin. */
const STEADY_MS = 600;
/** Đang tự quét lại mà cứ khớp mãi với một mặt, không thấy được hai mặt, thì là khớp nhầm chỗ. */
const STRAY_MS = 2000;
/** Cứ thấy rồi lại mất lâu hơn chừng này thì phải báo, đừng để người dùng tưởng vẫn đang bám tốt. */
const WAVER_MS = 1000;
/** Tự quét lại mà sáu mặt không khớp nhau từng này lần thì nhờ người dùng sửa màu. */
const MISMATCH_LIMIT = 2;
/** Hai khung hình cách nhau quá chừng này (dưới 18 hình mỗi giây) thì dễ sót bước. */
const SLOW_GAP = 55;

/** Chưa thấy mặt nào thì cứ từng này khung hình lại xem có phải khối đang ở quá xa không. */
const FAR_CHECK = 6;

/** Tư thế của khối khi mặt `face` nằm ở lưới vừa đọc. Thêm cả ba chiều xoay còn lại phòng khi cầm lệch. */
function posesFrom(fit: FaceFit, face: number, { width, height }: Frame): Pose[] {
  const focal = FOCAL * height, distance = focal / fit.cell + 1.5, shrink = (distance - 1.5) / distance;
  const at = { x: width / 2 + (fit.x - width / 2) * shrink, y: height / 2 + (fit.y - height / 2) * shrink, cell: focal / distance };
  return [0, 1, 2, 3].map((k) => ({ ...at, r: multiply(rotation(0, 0, -fit.roll - (k * Math.PI) / 2), SHOW_FACE[face]) }));
}

/** Quét khối bằng webcam rồi bám theo nó. Nhận từng khung hình từ ngoài, không biết gì về trình duyệt. */
export class WebcamModel extends Observable<WebcamEvents> {
  phase: WebcamPhase = "scan";
  /** Chín màu đã chụp của từng mặt, theo thứ tự U R F D L B. */
  shots: readonly (readonly Rgb[] | null)[] = [null, null, null, null, null, null];
  reading: FaceReading | null = null;
  seen: Seen = { kind: "nothing" };

  /** Khi sửa màu: màu của 54 ô, và lý do chưa hợp lệ (null là đã hợp lệ). */
  colors: readonly number[] = [];
  problem: ColorsProblem | null = null;

  /** Khung hình vừa rồi có khớp với khối không. */
  found = false;
  /** Không thấy khối đã một lúc. */
  missing = false;
  /** Thấy rồi lại mất liên tục: nhiều khả năng đang nhớ sai khối. */
  wavering = false;
  /** Đang tự quét lại vì mất dấu đã lâu. */
  rescan: Rescan | null = null;
  /** Khung hình tới quá thưa. */
  slow = false;
  pose: Pose | null = null;
  /** Như `pose` nhưng đã bớt rung, để vẽ khung lên hình; null là không thấy khối. */
  drawn: Pose | null = null;
  /** Lớp vừa xoay, để khối 3D quay nốt cho mượt thay vì nhảy một cái. */
  twist: Twist | null = null;
  moves: readonly Move[] = [];
  /** Webcam chỉ thấy một, hai mặt đã một lúc. */
  tooFlat = false;

  private readonly hold = new FaceHold();
  private readonly steadyPose = new SteadyPose();
  private frame: Frame | null = null;
  private tracker: CubeTracker | null = null;
  private samples: readonly (readonly Rgb[])[] = [];
  private frames = 0;
  /** Lúc quét: có một mặt khối, nhưng ở xa quá. */
  private farAway = false;
  private steadySince = -1;
  private mismatched = 0;
  /** Trong lúc tự quét lại, đang bám thử theo khối đoán ra từ vài mặt. */
  private guessed = false;
  private grip: Grip | null = null;
  /** Hướng cầm ở bước cuối trong danh sách. */
  private lastGrip: Grip | null = null;
  /** Danh sách trước mỗi bước đã ghi, để rút lại được khi nhìn rõ hơn mới biết là đoán sai. */
  private history: { moves: readonly Move[]; lastGrip: Grip | null }[] = [];
  private turning: { move: Move; since: number } | null = null;
  private flatSince = -1;
  private lastFound = 0;
  /** Thấy khối liên tục từ lúc nào; tin tới đâu (vừa mất một thoáng thì "some", mất lâu thì "none"); và lần cuối còn bám vững. */
  private foundSince = -1;
  private trust: "full" | "some" | "none" = "full";
  private lastSteady = 0;
  private lastTime = -1;
  /** Khoảng cách trung bình giữa hai khung hình. */
  private gap = 33;
  private frameSize = { width: 320, height: 240 };

  constructor(private side: CameraSide, private readonly random: () => number = Math.random) { super(); }

  /** Mặt đang cần đưa vào khung; null khi đã đủ. */
  get target(): number | null {
    return SCAN_ORDER.find((f) => !this.shots[f]) ?? null;
  }
  get state(): CubeState | null {
    return this.tracker?.state ?? null;
  }
  /** Màu tâm ở phía trên và phía trước, nhìn từ chỗ người dùng. */
  get holding(): { top: number; front: number } | null {
    if (!this.grip || !this.state) return null;
    const colors = colorsOf(this.state);
    const at = (side: "U" | "F"): number => colors[faceToward(this.grip!, side) * 9 + 4];
    return { top: at("U"), front: at("F") };
  }

  /** Những gì đọc được ở khung hình vừa rồi, để ghi vào nhật ký của clip. */
  get snapshot() {
    const { phase, target, seen, reading, found, pose, twist, moves, rescan } = this;
    return phase === "track" ? { phase, found, pose, twist: twist && { layer: twist.layer.base, turns: twist.turns }, moves: movesText(moves),
      ...(rescan && { rescan: { target: rescan.target, seen: rescan.seen, reading: rescan.reading } }) }
      : { phase, target, seen, reading };
  }

  process(frame: Frame, time: number): void {
    this.frameSize = { width: frame.width, height: frame.height };
    if (this.lastTime >= 0) this.gap += 0.05 * (Math.min(time - this.lastTime, 400) - this.gap);
    this.lastTime = time;
    if (this.phase === "scan") this.scan(frame, time);
    else if (this.phase === "track") this.track(frame, time);
    this.emit("frame", undefined);
  }

  // ---------- Quét ----------
  private scan(frame: Frame, time: number): void {
    if (this.target === null) return;
    // Vừa thấy rõ lưới ở đâu thì xem chỗ đó trước: nhanh hơn nhiều so với tìm lại khắp hình.
    const known = this.hold.latest ?? (this.reading?.clear && this.reading.sure ? this.reading : null);
    const reading = readFace(frame, known?.fit ?? null);
    let seen = this.identify(reading);
    if (reading.clear && reading.sure) this.farAway = false;
    else if (this.frames++ % FAR_CHECK === 0) this.farAway = seesFarFace(frame);
    if (seen.kind === "nothing" && this.farAway) seen = { kind: "far" };
    this.reading = reading;
    this.frame = frame;
    if (seen.kind === "holding" || seen.kind === "unsure") {
      const firm = seen.kind === "holding", cells = this.hold.keep(seen.face, firm, reading, time, firm && seen.face === this.target ? HOLD_MS : LONG_HOLD_MS);
      if (cells) { this.store(seen.face, cells, reading.fit); return; }
    } else this.hold.miss(time, seen.kind === "done");
    if (JSON.stringify(seen) === JSON.stringify(this.seen)) return;
    this.seen = seen;
    this.emit("change", undefined);
  }
  /** Mặt trong hình là mặt nào. Người dùng có thể đưa các mặt theo thứ tự bất kỳ. */
  private identify(reading: FaceReading): Seen {
    if (!reading.clear) return { kind: "nothing" };
    const done = this.shots.findIndex((s) => s && sameFace(s, reading.cells));
    if (done >= 0) return { kind: "done", face: done };
    const target = this.target!, far = centerDistances(reading.cells[4], this.shots), best = far.indexOf(Math.min(...far));
    const face = far[target] < far[best] + TRUST_TARGET ? target : best;
    const taken = this.shots[face];
    if (taken && !isOther(taken, reading.cells)) return { kind: "done", face };
    if ((taken && !reading.sure) || dimWhite(reading.cells, this.shots)) return { kind: "nothing" };
    if (taken) {
      // Đèn sáng thì cam trông gần như vàng, đèn vàng thì cam gần như đỏ. Mỗi màu tâm chỉ có một mặt, nên đây phải là một mặt chưa chụp.
      const other = lookalike(face, far, this.shots);
      return other === null ? { kind: "done", face } : { kind: "unsure", face: other };
    }
    if (reading.sure) return { kind: "holding", face };
    // Không thấy rõ lưới thì phải đúng màu đang cần và nằm giữa hình mới xét: tờ giấy hay khung tranh phía sau cũng trông như thế.
    return face === target && isCentral(reading, this.frameSize.width, this.frameSize.height) ? { kind: "unsure", face } : { kind: "nothing" };
  }
  /** Chụp tay mặt đang cần. Trả về false nếu chưa có khung hình nào. */
  capture(): boolean {
    const { target, frame } = this;
    if (this.phase !== "scan" || target === null || !frame || !this.reading) return false;
    const reading = this.reading.clear ? this.reading : readGuide(frame);
    this.store(target, reading.cells, reading.fit);
    return true;
  }
  private store(face: number, cells: readonly Rgb[], fit: FaceFit): void {
    this.shots = this.shots.map((s, f) => (f === face ? cells : s));
    this.hold.clear();
    this.seen = { kind: "done", face };
    this.emit("captured", { face });
    if (this.target === null) this.finishScan(face, fit);
    this.emit("change", undefined);
  }
  private finishScan(face: number, fit: FaceFit): void {
    this.reading = this.frame = null;
    this.assemble(this.shots.map((s) => s!), face, fit, false);
  }
  /** Ghép sáu mặt thành một khối rồi bám theo nó; không ghép được thì sang bước sửa màu. */
  private assemble(shots: readonly (readonly Rgb[])[], face: number, fit: FaceFit, again: boolean): void {
    const sorted = sortShots(shots), labels = labelColors(sorted.flat());
    if (!labels.state && again && ++this.mismatched < MISMATCH_LIMIT) {
      this.rescan!.restart(face); // mặt vừa chụp là mới nhất nên còn đúng
      this.emit("mismatched", undefined);
      return;
    }
    this.shots = sorted;
    if (labels.state) {
      this.begin(labels.state, labels.samples, labels.rolled, posesFrom(fit, sorted.indexOf(shots[face]), { ...this.frameSize, data: new Uint8ClampedArray() }), again);
      return;
    }
    this.rescan = this.tracker = null;
    this.phase = "fix";
    this.colors = labels.colors;
    this.problem = labels.problem;
  }
  /** Chụp lại một mặt, giữ các mặt khác. */
  retake(face: number): void {
    this.shots = this.shots.map((s, f) => (f === face ? null : s));
    this.toScan();
  }
  /** Bỏ hết và quét lại từ đầu. */
  restart(): void {
    this.shots = [null, null, null, null, null, null];
    this.toScan();
  }
  private toScan(): void {
    this.phase = "scan";
    this.tracker = null;
    this.pose = this.drawn = this.twist = this.turning = this.grip = this.lastGrip = this.reading = this.frame = this.rescan = null;
    this.hold.clear();
    this.moves = [];
    this.history = [];
    this.found = this.missing = this.wavering = this.tooFlat = false;
    this.seen = { kind: "nothing" };
    this.emit("change", undefined);
  }

  // ---------- Sửa màu ----------
  paint(cell: number, color: number): void {
    if (this.phase !== "fix" || cell % 9 === 4) return;
    this.colors = this.colors.map((c, i) => (i === cell ? color : c));
    const result = resolveColors(this.colors);
    this.problem = "problem" in result ? result.problem : null;
    this.emit("change", undefined);
  }
  /** Dùng các màu đã sửa. Chỉ có tác dụng khi chúng tạo thành một khối có thật. */
  acceptColors(): void {
    const result = resolveColors(this.colors);
    if (this.phase !== "fix" || "problem" in result) return;
    const rgb = this.shots.flatMap((s) => s!), samples = [0, 1, 2, 3, 4, 5].map((c) => rgb.filter((_, i) => this.colors[i] === c));
    const { width, height } = this.frameSize;
    this.begin(result.state, samples, result.rolled, [{ r: SHOW_FACE[2], x: width / 2, y: height / 2, cell: guideCell(height) * 0.8 }], false);
    this.emit("change", undefined);
  }

  // ---------- Bám theo ----------
  private begin(state: CubeState, samples: readonly (readonly Rgb[])[], rolled: number, poses: readonly Pose[], again: boolean): void {
    this.phase = "track";
    this.samples = samples;
    this.rescan = null;
    this.guessed = false;
    this.trust = "full";
    this.mismatched = 0;
    this.tracker = new CubeTracker(samples, state, poses, this.random);
    this.pose = poses[0];
    this.grip = this.lastGrip = null;
    this.moves = [];
    this.history = [];
    this.found = true;
    this.missing = this.wavering = this.tooFlat = false;
    this.twist = this.turning = null;
    this.lastFound = this.lastSteady = this.lastTime;
    this.flatSince = this.steadySince = this.foundSince = -1;
    this.emit("scanned", { rolled, again });
  }
  /** Đang mất dấu lâu: chụp mặt nào vừa đưa ra. Trả về true nếu đã đủ sáu mặt. */
  private scanAgain(rescan: Rescan, frame: Frame, time: number): boolean {
    const before = JSON.stringify(rescan.seen), face = rescan.see(frame, time);
    if (face !== null) {
      this.emit("captured", { face });
      if (rescan.outdated) this.found = false;
      if (rescan.inferred && !(this.guessed && sameCube(rescan.inferred.state, this.state!))) {
        // Vài mặt đã đủ để đoán ra khối. Vẫn quét tiếp, tới khi bám được khối này ở góc thấy từ hai mặt thì mới chốt:
        // một lớp vừa xoay giữa hai lần chụp có thể không lộ ra ở mặt nào đã chụp.
        this.guessed = true;
        this.tracker = new CubeTracker(this.samples, rescan.inferred.state, posesFrom(rescan.reading!.fit, face, frame), this.random);
        rescan.outdated = false;
        this.steadySince = -1;
      }
      if (rescan.target === null) {
        this.assemble(rescan.shots.map((s) => s!), face, rescan.reading!.fit, true);
        this.emit("change", undefined);
        return true;
      }
    }
    if (face !== null || JSON.stringify(rescan.seen) !== before) this.emit("change", undefined);
    return false;
  }
  private track(frame: Frame, time: number): void {
    const { rescan } = this;
    if (this.lastFound < 0) this.lastFound = this.lastSteady = time; // webcam vừa bật lại: chờ như thường rồi mới coi là mất dấu
    if (rescan) {
      // Khối có thể vẫn như cũ, chỉ vừa bị che: xen kẽ, một hình tìm theo trạng thái đang nhớ, một hình quét lại từng mặt.
      const scanning = this.frames++ % 2 === 1;
      if (scanning && (this.scanAgain(rescan, frame, time) || !this.found)) return;
      if (rescan.outdated && !this.found) this.tracker!.changed = true;
    }
    const step = this.tracker!.update(frame, time), before = this.holding;
    if (rescan && step.found) rescan.outdated = false; // vừa tính ra những bước đã lỡ
    this.pose = step.pose;
    this.drawn = this.steadyPose.follow(step.found ? step.pose : null, time);
    this.turnSmoothly(step.moves, time);
    if (step.found) this.grip = nearestGrip(fromUserSide(step.pose.r, this.side === "front"), this.grip);
    const known = Math.min(step.undo, this.history.length);
    if (known) {
      const { moves, lastGrip } = this.history[this.history.length - known];
      this.history.length -= known;
      this.moves = moves;
      this.lastGrip = lastGrip;
    }
    // Bước rút lại mà danh sách không còn (vừa bị xoá) thì bước thay cho nó cũng thuộc phần đã xoá.
    if (step.jumped) {
      this.moves = [];
      this.history = [];
      this.lastGrip = null;
      this.emit("recognised", undefined);
    }
    step.moves.forEach((move, i) => { if (i >= step.undo - known) this.record(move, step.held?.[i]); });

    if (!step.found || facesSeen(step.pose, frame.width, frame.height) === 3) this.flatSince = -1;
    else if (this.flatSince < 0) this.flatSince = time;
    const tooFlat = this.flatSince >= 0 && time - this.flatSince > FLAT_MS, now = this.holding;

    // Lúc đang tự quét lại, một mặt giống khối cũ chưa nói lên điều gì.
    if (!step.found || facesSeen(step.pose, frame.width, frame.height) < 2) this.steadySince = -1;
    else if (this.steadySince < 0) this.steadySince = time;
    const steady = this.steadySince >= 0 && time - this.steadySince > STEADY_MS;
    if (step.found && (!rescan || steady)) this.lastFound = time;
    // Nhớ sai khối thì web cứ thấy lại một thoáng rồi lại mất. Phải thấy liền một lúc mới kể là đã hết mất dấu;
    // đã mất lâu rồi thì còn phải thấy từ hai mặt trở lên.
    const missing = time - this.lastFound > MISSING_MS;
    if (!step.found) { this.foundSince = -1; this.trust = missing ? "none" : this.trust === "full" ? "some" : this.trust; }
    else if (this.foundSince < 0) this.foundSince = time;
    if (steady || (this.trust === "some" && this.foundSince >= 0 && time - this.foundSince > STEADY_MS)) this.trust = "full";
    if (this.trust === "full") this.lastSteady = time;
    if (rescan && step.found && !steady && time - this.foundSince > STRAY_MS) this.tracker!.lose(); // kẹt ở một góc sai: tìm lại từ đầu
    const wavering = !missing && time - this.lastSteady > WAVER_MS;
    const astray = rescan ? !steady : time - this.lastSteady > ASTRAY_MS || (this.tracker!.outdated && !step.found), slow = this.gap > (this.slow ? SLOW_GAP - 8 : SLOW_GAP);

    const changed = step.moves.length > 0 || step.jumped === true || step.undo > 0 || (rescan !== null && step.found !== this.found) || missing !== this.missing || wavering !== this.wavering || astray !== (rescan !== null) || tooFlat !== this.tooFlat || slow !== this.slow ||
      before?.top !== now?.top || before?.front !== now?.front;
    this.found = step.found;
    this.missing = missing;
    this.wavering = wavering;
    this.rescan = astray ? rescan ?? new Rescan(this.shots.map((s) => s!), this.samples, () => this.state!) : null;
    if (rescan && !astray && this.guessed) {
      this.shots = this.shots.map((s, f) => rescan.shots[f] ?? s);
      this.moves = [];
      this.history = [];
      this.lastGrip = null;
      this.emit("scanned", { rolled: 0, again: true });
    }
    if (!astray) { this.guessed = false; this.mismatched = 0; }
    this.tooFlat = tooFlat;
    this.slow = slow;
    if (changed) this.emit("change", undefined);
  }
  /** Bước được báo khi lớp đã xoay xong, nên khối 3D bắt đầu từ chỗ cũ rồi quay tới. */
  private turnSmoothly(moves: readonly Move[], time: number): void {
    if (moves.length) this.turning = { move: moves[moves.length - 1], since: time };
    const { turning } = this, left = turning ? 1 - (time - turning.since) / TURN_MS : 0;
    if (!turning || left <= 0) { this.turning = this.twist = null; return; }
    const { base, n } = turning.move;
    this.twist = { layer: LAYERS.find((l) => l.base === base)!, turns: -(n === 3 ? -1 : n) * left };
  }
  private record(move: Move, held?: Mat3): void {
    const grip = held ? nearestGrip(fromUserSide(held, this.side === "front"), this.lastGrip ?? this.grip) : this.grip;
    if (!grip) return;
    this.history.push({ moves: this.moves, lastGrip: this.lastGrip });
    if (this.history.length > REMEMBERED) this.history.shift();
    const turns = this.lastGrip ? regrip(this.lastGrip, grip) : [];
    this.moves = appendMove([...this.moves, ...turns], renameMove(move, grip));
    this.lastGrip = grip;
  }
  clearMoves(): void {
    this.moves = [];
    this.history = [];
    this.lastGrip = null;
    this.emit("change", undefined);
  }
  /** Webcam vừa tắt hoặc đổi: khối có thể ở bất cứ đâu khi hình trở lại. */
  interrupt(): void {
    this.tracker?.lose();
    this.found = this.missing = this.wavering = this.tooFlat = this.slow = false;
    this.mismatched = 0;
    this.lastFound = this.lastSteady = this.lastTime = this.steadySince = this.foundSince = -1;
    this.gap = 33;
    this.twist = this.turning = this.reading = this.frame = this.rescan = null;
    this.hold.clear();
    this.seen = { kind: "nothing" };
    this.emit("change", undefined);
  }
  setSide(side: CameraSide): void {
    if (side === this.side) return;
    this.side = side;
    this.grip = null; // tên các bước đã ghi là theo phía cũ
    this.clearMoves();
  }
}
