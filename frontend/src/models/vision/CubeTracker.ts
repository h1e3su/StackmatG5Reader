/**
 * Bám theo khối thật qua từng khung hình và nhận ra bước vừa xoay.
 *
 * Lúc đang thấy khối, `Beam` giữ hàng trăm khả năng cùng lúc; ở đây lấy khả năng dẫn đầu, đợi một chút cho chắc rồi mới
 * báo bước. Nhìn rõ hơn mà thấy đoán sai thì rút lại bước đã báo (`undo`).
 *
 * Lần khớp tốt gần nhất, được các hình sau xác nhận, làm mốc. Mất dấu thì quay về mốc rồi tìm những bước đã lỡ, thay vì
 * đoán tiếp từ một trạng thái có thể đã sai.
 */
import { movesText, parseAlg, type Move } from "../cube/algorithm";
import { colorsOf } from "../cube/colors";
import { applyMoves, FACELETS, sameCube, solvedState, type CubeState } from "../cube/cube";
import { AtRest, type Glimpse } from "./AtRest";
import { Beam, type Step } from "./Beam";
import { CatchUp } from "./CatchUp";
import { costTable } from "./colorSpace";
import { FreeFit } from "./FreeFit";
import type { Frame, Rgb } from "./frame";
import { angleBetween, fromQuaternion, multiply, rotation, SQUARE_TURNS, type Mat3, type Pose } from "./pose";
import { LEEWAY, PoseFit, type Fit } from "./poseFit";
import { smallestCell, type Spot } from "./spots";

export interface TrackStep {
  /** false: không thấy khối, hoặc thấy nhưng không khớp. */
  found: boolean;
  pose: Pose;
  /** Bao nhiêu bước báo gần đây nhất hoá ra là đoán sai và phải bỏ đi, trước khi thêm `moves`. */
  undo: number;
  /** Bước vừa xoay xong, theo trục của khối. Có thể là hai bước nếu vừa tìm lại được khối. */
  moves: readonly Move[];
  /** Hướng của khối lúc xoay từng bước trong `moves`; thiếu thì coi như hướng hiện tại. */
  held?: readonly Mat3[];
  /** Vừa nhìn thẳng ra khối là gì mà không biết đã xoay những bước nào để tới đó: danh sách bước cũ không còn nối tiếp được. */
  jumped?: boolean;
}

type News = Pick<TrackStep, "moves" | "undo" | "held">;

/** Giới hạn của điểm khớp quen thuộc: phòng sáng, không che, và lúc ngón tay che nhiều nhãn. */
const USUAL_MIN = 0.12, USUAL_MAX = 0.42;
const usualFrom = (score: number): number => Math.min(USUAL_MAX, Math.max(USUAL_MIN, score));
/** Khi tay vừa che thêm: vẫn tin nếu một lời giải thích hơn hẳn mọi lời khác chừng này. */
const CLEAR_LEAD = 0.045;
/** Như trên, khi vẫn còn thấy khối: đằng nào cũng phải vài khung hình liền cùng nói một điều. */
const STEADY_LEAD = 0.028;
/** Kém hơn thường lệ chừng này là không còn khớp. */
const SLACK = 0.05;
/**
 * Cỡ khối đang nhớ chạy theo khung chậm chừng này mỗi khung hình. Thấy đủ từng này cặp nhãn khác màu thì cỡ đo được là
 * chắc chắn, nên chạy theo nhanh: quét ở gần xong thì tay lùi khối ra xa gấp đôi chỉ trong nửa giây.
 */
const SIZE_RATE = 0.1, DETAILED = 6, SURE_RATE = 1;
/** Mất dấu mỗi giây thì cỡ khối được lệch thêm chừng này (theo logarit của tỉ lệ). */
const LEEWAY_PER_SECOND = 0.1;
/** Mất dấu quá chừng này giây thì tìm cả những cỡ nhỏ dần đi (theo logarit, mỗi giây chừng này): tay có thể đã lùi khối ra xa. */
const BACKED_OFF = 0.6, BACKING_RATE = 1;
/** Mất dấu từng này khung hình mà vẫn chưa thấy lại khối cũ thì mới nghi là đã lỡ vài bước. */
const HOPING = 3;
/** Ảnh nói ngược lại suốt chừng này mili giây thì là đang bám nhầm, dù điểm khớp vẫn tạm được. */
const MISTAKEN_MS = 500;
/** Mức sai hơn thường lệ chừng này là không khớp, và dưới chừng này là khớp tốt. */
const WORSE_NOW = 0.07, GOOD_NOW = 0.06;
/** Khả năng dẫn đầu phải giữ được chừng này mili giây thì mới báo bước, chừng này thì đáng nhớ, và chừng này sau vẫn đúng thì mới lấy làm mốc. */
const CONFIRM_MS = 60, SETTLED_MS = 50, ANCHOR_MS = 130;
/** Bám đúng thì thế nào cũng có lúc mức sai xuống dưới mức này, và phải có trong chừng này mili giây sau khi tìm lại được. */
const CONVINCING = 0.41, PROBATION_MS = 600;
/** Không khớp suốt bao lâu thì coi là mất dấu. */
const LOST_MS = 350;
/**
 * Khung trôi khỏi khối, nằm trên thứ khác: sau chừng này mili giây thì thôi vẽ khung, chừng này thì tìm lại từ mốc.
 * Lúc trôi thì thỉnh thoảng vài nhãn vẫn tình cờ khớp, nên thấy lại một thoáng chỉ trừ bớt thời gian đã trôi.
 */
const ADRIFT_MS = 100, ASTRAY_MS = 250, RECOVERING = 2;
/** Mức sai lúc bám đúng gần như không bao giờ quá mức này, nên không được quen dần với mức kém hơn. */
const TYPICAL_MAX = 0.44;
/** Phần bám vẫn đang tìm rộng quanh chỗ cũ, nên cho nó chừng này thời gian trước khi quay về mốc. */
const GIVE_UP_MS = 600;
/** Tìm lại khối ở xa mốc hơn chừng này (radian) mà khớp kém thì không đoán bước. */
const NEARBY = 0.6;
/** Số tư thế thử ở mỗi khung hình khi đang tìm lại khối. */
const SEARCH_TRIES = 3200, SHORT_LIST = 70;
/** Chia số lần thử cho các chỗ đáng tìm, chỗ đầu được nhiều nhất. */
const SPOT_TURNS = [0, 0, 1, 0, 2, 0, 1];
/** Tìm quá từng này khung hình chưa ra thì khối có khi ở chỗ hạng dưới: cứ từng này khung lại đổi sang hai chỗ kế tiếp. */
const WIDER = 12, SPELL = 6, SPELLS = 3;
/** Phải khớp ít nhất chừng này nhãn màu tươi thì mới tin là khối, và chỗ dày màu nhãn chừng nào thì chắc là khối. */
const EVIDENCE = 2.5, SOLID = 0.3;
/** Từng này nhãn màu tươi, gồm từng này màu khác nhau, là bằng chứng chắc chắn; khi đó được khớp kém hơn thường lệ chừng này. */
const PROOF = 4.5, PROOF_KINDS = 3, PROVEN_SLACK = 0.1;
/** Thấy một mặt mà quanh nó có từng này màu nhãn thì khối còn lộ mặt khác: chưa tính là chắc chắn. */
const CROWDED = 0.3;
/** Tư thế chỉ thấy khoảng một mặt dễ là khớp nhầm: phải tìm thêm chừng này khung hình đã, và dễ nhường chỗ hơn. */
const THIN = 13, THIN_PATIENCE = 8;
/** Khớp kém hơn mức này thì phải có thêm bằng chứng mới tin là đã tìm lại được khối. */
const LOOSE = 0.33;
/** Cỡ một ô so với chiều cao ảnh khi khối ở gần nhất. */
const NEAREST = 0.17;
/** Sau chừng này khung hình mới nhận một tư thế khớp kém hơn thường lệ. */
const PATIENCE = 24;
/** Khi đó cũng không được kém hơn mức tốt nhất từng có quá chừng này, kẻo bám nhầm mà vẫn tưởng là đúng. */
const WORSE = 0.19;
/** Số khung hình liên tiếp phải cùng cho ra một bước đã lỡ. */
const AGREE = 4;
/**
 * Đang bám thì cứ từng này mili giây lại nhìn thẳng xem khối có phải một khối hay gặp không. Chỉ tin khi thấy y như vậy
 * suốt từng này mili giây, khớp hơn khối đang nhớ chừng này, và khối đang nhớ không có tới từng này cặp nhãn làm chứng.
 */
const REST_EVERY_MS = 250, STAYING_MS = 120, REST_BETTER = 0.04, VOUCHED = 3;
/** Và nằm ngay chỗ đang bám, cách không quá chừng này ô. */
const SAME_PLACE = 3;
/** Đoán từ chừng này bước trở lên thì phải xem có khối hay gặp nào cũng khớp như thế không. */
const FAR_FETCHED = 3;

/** Những gì có thể đã xảy ra trong lúc không theo kịp: một bước, hoặc hai bước ở hai lớp ngoài. */
const CHANGES: readonly { moves: readonly Move[]; from: CubeState }[] = (() => {
  const turns = (bases: string): Move[] => [...bases].flatMap((base) => [1, 2, 3].map((n): Move => ({ base, n })));
  const outer = turns("URFDLB"), out = new Map<string, { moves: Move[]; from: CubeState }>();
  const add = (moves: Move[]): void => {
    const from = applyMoves(solvedState(), moves), key = from.join();
    if (!out.has(key)) out.set(key, { moves, from }); // R L và L R là một
  };
  add([]);
  for (const m of [...outer, ...turns("MES")]) add([m]);
  for (const a of outer) for (const b of outer) if (a.base !== b.base) add([a, b]);
  return [...out.values()];
})();

/** Khối này khi xoay cả khối cho tâm các mặt nằm như trong `colors`. */
function sameGrip(state: CubeState, colors: readonly number[]): CubeState {
  for (const top of ["", "x", "x2", "x'", "z", "z'"]) for (const turn of ["", "y", "y2", "y'"]) {
    const text = `${top} ${turn}`.trim(), turned = text ? applyMoves(state, parseAlg(text).moves) : state;
    if ([4, 13, 22].every((i) => colorsOf(turned)[i] === colors[i])) return turned;
  }
  return state;
}
/** Hướng của khối khi gọi tên các mặt theo màu tâm trong `colors`, biết hướng khi gọi theo cách chuẩn (trắng là U, xanh lá là F). */
function heldAs(r: Mat3, colors: readonly number[]): Mat3 {
  const [x, y, z] = [1, 0, 2].map((face) => FACELETS[colors[face * 9 + 4] * 9].normal);
  return multiply(r, [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]);
}

export class CubeTracker {
  state: CubeState;
  pose: Pose;
  private readonly beam: Beam;
  /** Khối lúc bắt đầu bám; các bước đã báo từ lúc đó; khối đang dẫn đầu, từ lúc nào; và từ lúc nào ảnh nói khác các bước đã báo. */
  private root: CubeState;
  private told: Step | null = null;
  private leading = -1;
  /** Những lúc khớp tốt gần đây, đang chờ các hình sau xác nhận. */
  private landmarks: { path: Step | null; pose: Pose; at: number }[] = [];
  private agreedSince = 0;
  private doubtSince = -1;
  /** Từ lúc nào đang chờ một lần khớp thật tốt; -1 là đã có, 0 là vừa tìm lại được khối. */
  private unproven = -1;
  private lastTime = -1;
  /** Mức sai thường thấy khi đang bám. */
  private typical = -1;
  private readonly fit: PoseFit;
  private readonly catchUp: CatchUp;
  private readonly atRest: AtRest;
  private restedAt = 0;
  /** Số ngẫu nhiên riêng cho việc nhìn khối lúc nghỉ: nhìn mà không thấy gì thì phần bám không bị ảnh hưởng chút nào. */
  private readonly aside = ((seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(1201);
  private spots: readonly Spot[] = [];
  private colors: number[];
  private badSince = -1;
  private lost = false;
  /** Những tư thế hứa hẹn nhất trong lúc tìm lại khối. */
  private guesses: Pose[] = [];
  /** Đã tìm bao nhiêu khung hình. */
  private patience = 0;
  /** Bước đã lỡ đang bị nghi, và số lần liên tiếp cùng cho ra nó; tách theo hai cách tìm. */
  private suspects = { here: { text: "", frames: 0 }, afar: { text: "", frames: 0 } };
  private height = 240;
  /** Điểm khớp quen thuộc khi không có lớp nào xoay; tuỳ ánh sáng và chỗ tay che. */
  private usual = -1;
  /** Mức nền tốt nhất từng có. */
  private clearest = USUAL_MAX;
  /** Khung đã trôi khỏi khối bao nhiêu mili giây. */
  private adrift = 0;
  /** Cỡ một ô ở những khung hình bám chắc gần đây. */
  private size = 0;
  /** Ô nhỏ hơn chừng này điểm ảnh thì có khi là khối khác. */
  private usualSmallest = 0;
  /** Lần cuối còn bám đúng. Lúc nhận ra đã mất dấu thì khung thường đã sai một lúc rồi, và khối đã đi từ lúc đó. */
  private lostSince = 0;
  /** Từ lúc nào ảnh nói ngược lại với khối đang nhớ. */
  private wrongSince = -1;
  /** Vừa phát hiện đã bám nhầm: trạng thái đang nhớ nhiều khả năng đã sai, nên quét lại ngay chứ đừng đợi. */
  outdated = false;
  /** Bên ngoài cho biết khối chắc chắn đã khác: khỏi tìm khối cũ, chỉ tìm xem đã lỡ những bước nào. */
  changed = false;
  /** Lần gần nhất ảnh khớp và không có lớp nào đang xoay. */
  private anchor: { state: CubeState; pose: Pose; told: Step | null };
  /** Số bước phải rút lại vì vừa lùi về mốc. */
  private takenBack = 0;

  /** samples[c]: các mẫu màu đã chụp của màu c. starts: những tư thế có thể có ở khung hình đầu. */
  constructor(samples: readonly (readonly Rgb[])[], state: CubeState, private starts: readonly Pose[], private random: () => number = Math.random) {
    const pose = starts[0];
    const strict = costTable(samples), lenient = costTable(samples, true);
    this.fit = new PoseFit(strict, lenient);
    this.catchUp = new CatchUp(new FreeFit(strict, lenient), (i, near) => this.candidate(i, near));
    this.atRest = new AtRest(this.fit, new FreeFit(strict, lenient), (i, near) => this.candidate(i, near));
    this.beam = new Beam(this.fit, new FreeFit(strict, lenient), random, (dice) => (dice() < 0.75 ? this.usualDirection(dice) : this.anyDirection(dice)));
    this.state = this.root = state;
    this.colors = colorsOf(state);
    this.pose = pose;
    this.size = pose.cell;
    this.anchor = { state, pose, told: null };
  }

  update(frame: Frame, time: number): TrackStep {
    this.fit.load(frame);
    this.fit.tolerant = !this.lost;
    this.height = frame.height;
    if (this.starts.length) this.begin();
    this.expectSize(time);
    if (this.lost) {
      const rested = (this.atRest.hopeful || (this.patience > HOPING && this.patience % 4 === 1)) && this.lookAtRest(time);
      if (rested) { this.patience++; return this.jump(rested); }
      const moves = this.search(frame);
      if (moves) this.seed();
      return { found: moves !== null, pose: this.pose, moves: moves ?? [], undo: this.givenBack() };
    }
    const news = this.follow(time);
    if (this.adrift > ASTRAY_MS) this.lose();
    if (!this.lost) {
      if (!this.fit.mistaken(this.pose, this.colors)) this.wrongSince = -1;
      else if (this.wrongSince < 0) this.wrongSince = time;
      else if (time - this.wrongSince > MISTAKEN_MS) { this.outdated = true; this.lose(); }
    }
    if (!this.lost) {
      const rested = this.wake(time);
      if (rested) return this.jump(rested, news);
    }
    // Vừa mất dấu thì các bước phải rút lại (`takenBack`) được báo ở khung sau, tính cả bước vừa báo ở khung này.
    return { found: !this.lost && this.adrift <= ADRIFT_MS && !(this.badSince >= 0 && time - this.badSince > LOST_MS), pose: this.pose, ...news };
  }
  private lookAtRest(time: number, lasting = 0): Glimpse | null {
    const { random } = this;
    this.spots = this.fit.spots();
    this.random = this.aside;
    const seen = this.atRest.look(this.pose, time, lasting, this.lost ? null : this.state);
    this.random = random;
    this.fit.tolerant = !this.lost;
    // Nhỏ hơn hẳn khối vừa cầm thì là khối khác để ở góc bàn, mà khối để không thì hay là khối đã giải.
    return seen && seen.pose.cell >= this.usualSmallest ? seen : null;
  }
  /** Đang bám mà tay nghỉ: nhìn thẳng xem khối có đúng là khối đang nhớ không. */
  private wake(time: number): Glimpse | null {
    const { fit } = this;
    if (!this.atRest.hopeful && time - this.restedAt < REST_EVERY_MS) return null;
    this.restedAt = time;
    const rested = this.lookAtRest(time, STAYING_MS);
    if (!rested) return null;
    this.atRest.calm();
    if (Math.hypot(rested.pose.x - this.pose.x, rested.pose.y - this.pose.y) > SAME_PLACE * this.pose.cell) return null;
    fit.tolerant = false;
    const cost = Math.min(...[this.pose, rested.pose].map((pose) => fit.refine(pose, this.colors, null, 0.5, 3).cost));
    fit.tolerant = true;
    return rested.cost < cost - REST_BETTER && fit.detail(this.pose, this.colors) < VOUCHED ? rested : null;
  }
  /** Vừa nhìn thẳng ra khối là gì. Ở gần khối đang nhớ thì biết luôn đã xoay gì; xa quá thì không đoán. */
  private jump({ state, pose, misfit }: Glimpse, news: News = { moves: [], undo: 0 }): TrackStep {
    const undo = this.givenBack() + news.undo, near = CHANGES.find((c) => sameCube(applyMoves(this.state, c.moves), state))?.moves
      // Đang bám mà hoá ra sai thì khối đang nhớ không đáng tin, tính từ nó sẽ ra những bước chưa từng xoay.
      ?? (this.lost ? this.catchUp.between(this.colors, colorsOf(sameGrip(state, this.colors))) : null);
    this.lost = false;
    if (near) {
      const turned = applyMoves(this.state, near);
      this.restore(turned, { ...pose, r: heldAs(pose.r, colorsOf(turned)) });
    } else this.restore(state, pose);
    this.usual = usualFrom(misfit);
    this.regained([]);
    this.atRest.reset();
    this.seed();
    return near ? { found: true, pose: this.pose, moves: [...news.moves, ...near], undo } : { found: true, pose, moves: [], undo, jumped: true };
  }
  private givenBack(): number {
    const n = this.takenBack;
    this.takenBack = 0;
    return n;
  }
  /** Bắt đầu giữ nhiều khả năng, xuất phát từ khối vừa chắc chắn thấy. */
  private seed(): void {
    this.beam.start(this.colors, this.pose);
    this.root = this.state;
    this.told = null;
    this.leading = this.doubtSince = -1;
    this.landmarks = [];
    this.anchor = { state: this.state, pose: this.pose, told: null };
    this.agreedSince = this.lastTime = -1;
    this.typical = -1;
    this.badSince = -1;
    this.adrift = 0;
  }
  private follow(time: number): News {
    const { beam, fit } = this, gone = this.lastTime < 0 ? 33 : time - this.lastTime, best = beam.step(gone);
    this.lastTime = time;
    this.pose = best.pose;
    this.size += (fit.detail(best.pose, beam.colorsOf(best)) >= DETAILED ? SURE_RATE : SIZE_RATE) * (best.pose.cell - this.size);
    if (this.typical < 0) this.typical = best.now;
    // Vừa tìm lại được mà mãi không có lúc nào khớp thật tốt thì đó là thứ khác trông hơi giống khối.
    if (best.now < CONVINCING) this.unproven = -1;
    else if (this.unproven === 0) this.unproven = time;
    else if (this.unproven > 0 && time - this.unproven > PROBATION_MS) { this.lose(); return { moves: [], undo: 0 }; }
    const fits = best.now < Math.max(this.typical + WORSE_NOW, CONVINCING);
    if (fits) this.typical = Math.min(TYPICAL_MAX, this.typical + (best.now < this.typical ? 0.15 : 0.03) * (best.now - this.typical));
    if (best.cube !== this.leading) { this.leading = best.cube; this.agreedSince = time; }
    const adrift = this.vague(best.pose, beam.colorsOf(best));
    this.adrift = adrift ? this.adrift + gone : Math.max(0, this.adrift - RECOVERING * gone);
    // Khung không nằm trên khối thì những bước "thấy" ở đó đều là bịa: đợi khung về lại khối rồi hãy báo.
    const agreed = time - this.agreedSince, news = adrift ? { moves: [], undo: 0 } : this.report(best.path, time);
    this.advance(best.path, time);
    if (fits) {
      this.badSince = -1;
      if (agreed >= SETTLED_MS && best.now < this.typical + GOOD_NOW) this.landmarks.push({ path: best.path, pose: best.pose, at: time });
      if (agreed >= ANCHOR_MS && best.now < this.typical + GOOD_NOW) {
        fit.cost(best.pose, this.colors);
        const misfit = fit.refine(best.pose, this.colors, null, 0.25, 1).misfit;
        this.usual = usualFrom(this.usual < 0 ? misfit : this.usual + (misfit < this.usual ? 0.3 : 0.03) * (misfit - this.usual));
        this.clearest = Math.min(this.clearest, this.usual);
      }
    } else if (this.badSince < 0) this.badSince = time;
    else if (time - this.badSince > GIVE_UP_MS) this.lose();
    return news;
  }
  /**
   * Dời mốc lên chỗ gần nhất từng khớp tốt mà một lúc sau nhìn lại vẫn thấy đúng. Tay xoay nhanh thì chẳng lúc nào
   * khối đứng yên đủ lâu để tin ngay tại chỗ, còn chờ đến lúc đó thì lạc một cái là phải bỏ cả loạt bước đã đọc đúng.
   */
  private advance(path: Step | null, time: number): void {
    const ripe = this.landmarks.filter((l) => time - l.at >= ANCHOR_MS);
    if (!ripe.length) return;
    this.landmarks = this.landmarks.filter((l) => time - l.at < ANCHOR_MS);
    const mark = ripe.reverse().find((l) => {
      let step = path;
      while (step && step.depth > (l.path?.depth ?? 0)) step = step.before;
      return movesText(this.movesTo(step)) === movesText(this.movesTo(l.path)) && !this.compare(l.path).added.length;
    });
    if (mark) this.anchor = { state: applyMoves(this.root, this.movesTo(mark.path)), pose: mark.pose, told: mark.path };
  }
  private movesTo(path: Step | null): Move[] {
    const all: Move[] = [];
    for (let s = path; s; s = s.before) all.unshift(s.move);
    return all;
  }
  /** Bước vừa nhận ra thì đợi thêm một chút hãy báo, và chỉ rút lại bước đã báo khi ảnh nói ngược lại một lúc rồi. */
  private report(path: Step | null, time: number): News {
    let sure = path;
    while (sure && this.beam.clock - sure.at < CONFIRM_MS) sure = sure.before;
    const { dropped } = this.compare(sure);
    if (!dropped.length) this.doubtSince = -1;
    else if (this.doubtSince < 0) this.doubtSince = time;
    if (sure === this.told || (dropped.length && time - this.doubtSince < CONFIRM_MS)) return { moves: [], undo: 0 };
    this.doubtSince = -1;
    return this.tell(sure);
  }
  /** Từ những bước đã báo sang chuỗi `path` thì phải bỏ những bước nào, thêm những bước nào. */
  private compare(path: Step | null): { dropped: Move[]; added: Step[] } {
    let a = this.told, b = path;
    const dropped: Move[] = [], added: Step[] = [];
    while (a !== b) {
      if (a && a.depth >= (b?.depth ?? 0)) { dropped.unshift(a.move); a = a.before; }
      else { added.unshift(b!); b = b!.before; }
    }
    // Cùng một bước nhưng nhận ra ở hai thời điểm khác nhau thì không phải là đổi ý.
    while (dropped.length && added.length && movesText([dropped[0]]) === movesText([added[0].move])) { dropped.shift(); added.shift(); }
    return { dropped, added };
  }
  /** Khả năng tốt nhất vừa đổi: rút lại những bước đã báo mà nay không còn đúng, rồi báo những bước mới. */
  private tell(path: Step | null): News {
    const { dropped, added } = this.compare(path);
    this.told = path;
    this.state = applyMoves(this.root, this.movesTo(path));
    this.colors = colorsOf(this.state);
    return { moves: added.map((a) => a.move), held: added.map((a) => a.held), undo: dropped.length };
  }
  /** Càng mất dấu lâu thì khối càng có thể đã được đưa lại gần hay ra xa. */
  private expectSize(time: number): void {
    if (!this.lost && this.badSince < 0 && !this.adrift) this.lostSince = time;
    const { fit, catchUp } = this, gone = this.lost ? (time - this.lostSince) / 1000 : 0, leeway = LEEWAY + Math.min(1, LEEWAY_PER_SECOND * gone);
    const backing = Math.min(1, Math.max(0, BACKING_RATE * (gone - BACKED_OFF)));
    this.usualSmallest = smallestCell(this.size, this.height);
    for (const f of [fit, catchUp.fit]) { f.size = this.size; f.leeway = leeway; f.backing = backing; }
  }
  /** Tìm lại được khối ở tư thế này, sau những bước này, nhưng chưa đủ chắc để tin. */
  private doubtful(moves: readonly Move[]): boolean {
    const { fit, pose, colors } = this;
    fit.tolerant = false;
    // Đã phải đoán thêm bước thì không được có nhãn nào trái màu: đoán vài bước là khớp được gần hết mọi khối.
    const clash = fit.contradictions(pose, colors) > 0;
    if (moves.length && clash) return true;
    const wide = fit.visible(pose) >= THIN, detailed = fit.detail(pose, colors) >= DETAILED;
    // Nhỏ hơn hẳn khối vừa cầm thì có thể là khối khác để ở góc bàn.
    if (pose.cell < this.usualSmallest && (moves.length > 1 || !wide || !detailed)) return true;
    // Khớp kém mà chỉ thấy một mảng màu thì có thể là viền màn hình hay tay áo.
    return fit.refine(pose, colors, null, 0.25, 1).misfit > LOOSE && !detailed && !(wide && !clash && fit.evidence(pose, colors).kinds >= PROOF_KINDS);
  }
  /** Đang "bám" vào thứ gì đó trắng trơn như mặt bàn, trong khi khối nằm ở chỗ khác. */
  private vague(pose: Pose, colors: readonly number[]): boolean {
    const { fit } = this, { amount, kinds } = fit.evidence(pose, colors);
    if (amount >= EVIDENCE && kinds >= 2) return false;
    const spot = fit.spots().at(0);
    return spot !== undefined && spot.density > SOLID && Math.hypot(spot.x - pose.x, spot.y - pose.y) > 1.8 * Math.min(pose.cell, spot.cell);
  }

  /** Vừa quét xong nên chắc chắn đúng trạng thái: khung đầu cho biết "khớp" ở phòng này là bao nhiêu. */
  private begin(): void {
    const best = this.starts.map((p) => this.fit.refine(p, this.colors)).reduce((a, b) => (b.cost < a.cost ? b : a));
    this.starts = [];
    this.lost = best.misfit > USUAL_MAX;
    if (this.lost) return;
    this.usual = usualFrom(best.misfit);
    this.restore(this.state, best.pose);
    this.anchor = { state: this.state, pose: best.pose, told: null };
    this.seed();
  }
  /** Hình bị ngắt quãng: quên tư thế, tìm lại từ đầu ở khung hình sau. */
  lose(): void {
    if (!this.lost) this.takenBack += this.tell(this.anchor.told).undo;
    this.lost = true;
    this.guesses = [];
    this.patience = 0;
    this.catchUp.reset();
    this.atRest.reset();
    this.restore(this.anchor.state, this.anchor.pose);
  }

  private restore(state: CubeState, pose: Pose): void {
    this.state = state;
    this.colors = colorsOf(state);
    this.pose = pose;
    if (!this.lost) this.size = pose.cell;
    this.badSince = -1;
    this.suspects = { here: { text: "", frames: 0 }, afar: { text: "", frames: 0 } };
  }
  /** Từ mốc, tìm 0–2 bước giải thích được ảnh này. Trả về null nếu không có. */
  private recover(poses: readonly Pose[], where: "here" | "afar"): readonly Move[] | null {
    const { fit, anchor } = this, home = colorsOf(anchor.state);
    const near = poses.flatMap((p) => [p, this.nudge(p, 0.12, 0.2), this.nudge(p, 0.12, 0.2)]);
    let options = CHANGES.map((c) => {
      const colors = c.from.map((k) => home[k]), costs = near.map((p) => fit.cost(p, colors)), least = Math.min(...costs);
      return { moves: c.moves, colors, pose: near[costs.indexOf(least)], misfit: 1, cost: least + 0.02 * c.moves.length };
    });
    options.sort((a, b) => a.cost - b.cost);
    options = options.slice(0, 6).map((o) => {
      const r = fit.refine(o.pose, o.colors);
      return { ...o, pose: r.pose, misfit: r.misfit, cost: r.cost + 0.02 * o.moves.length };
    });
    options.sort((a, b) => a.cost - b.cost);
    const [best, second] = options;
    const { amount, kinds } = fit.evidence(best.pose, best.colors);
    // Nhiều nhãn màu tươi cùng nằm đúng chỗ thì không thể là tình cờ, kể cả khi chỉ thấy một mặt hay ánh sáng ở đó khác đi.
    const thin = fit.visible(best.pose) < THIN, proven = this.lost && amount >= PROOF && kinds >= PROOF_KINDS && (!thin || fit.crowding(best.pose) < CROWDED);
    // Một màu duy nhất thì chưa đủ: màn hình điện thoại hay quyển sổ cũng là một mảng màu. Khớp kém thì cần nhiều nhãn hơn.
    const needed = best.misfit < this.usual + PROVEN_SLACK ? EVIDENCE : PROOF;
    if (this.lost && (kinds < 2 || amount < needed || (thin && !proven && this.patience < THIN_PATIENCE))) return null;
    // Hai cách giải thích ngang nhau thì chờ khung hình sau, không đoán.
    const lead = second.cost - best.cost, usual = best.misfit < this.usual + SLACK * 0.7;
    const limit = this.usual + (proven ? PROVEN_SLACK : SLACK);
    if (this.lost && fit.mistaken(best.pose, best.colors)) return null;
    if (!best.moves.length && best.misfit < (this.patience > PATIENCE ? Math.min(USUAL_MAX, Math.max(this.clearest + WORSE, limit)) : limit) && lead > 0.008) {
      // Chỉ là khối đổi chỗ: chuyện thường gặp nhất, nên không cần hơn hẳn các cách giải thích khác.
      // Khớp kém hơn thường lệ thì phải tìm thêm vài khung hình đã, kẻo nhận vội một tư thế sai.
      this.restore(anchor.state, best.pose);
      this.usual = Math.max(this.usual, usualFrom(best.misfit));
      this.anchor = { state: this.state, pose: this.pose, told: this.told };
      return best.moves;
    }
    if (usual ? lead < 0.02 : lead < (this.lost ? CLEAR_LEAD : STEADY_LEAD) || best.misfit > USUAL_MAX + SLACK) return null;
    // Tay đang quay nhanh thì một khung hình lẻ có thể giống một bước không hề có: chờ vài khung cùng nói một điều.
    if (best.moves.length) {
      if (!usual && angleBetween(best.pose.r, anchor.pose.r) > NEARBY) return null;
      const text = movesText(best.moves), before = this.suspects[where];
      const frames = before.text === text ? before.frames + 1 : 1;
      this.suspects[where] = { text, frames };
      if (frames < AGREE) return null;
    }
    if (!usual) this.usual = usualFrom(best.misfit);
    this.restore(applyMoves(anchor.state, best.moves), best.pose);
    this.anchor = { state: this.state, pose: this.pose, told: this.told };
    return best.moves;
  }

  private nudge(p: Pose, angle: number, shift: number): Pose {
    const n = () => this.random() + this.random() + this.random() - 1.5;
    return {
      r: multiply(rotation(n() * angle, n() * angle, n() * angle), p.r),
      x: p.x + n() * shift * p.cell, y: p.y + n() * shift * p.cell, cell: p.cell * (1 + n() * 0.12),
    };
  }
  /**
   * Khối có thể đang ở bất kỳ hướng nào gần chỗ thấy lần cuối. Mỗi khung hình thử vài trăm tư thế mới,
   * và giữ lại những tư thế tốt nhất để khung sau chỉnh tiếp: tay thường dừng một nhịp là đủ để tìm ra.
   */
  private search(frame: Frame): readonly Move[] | null {
    const { fit, colors, anchor } = this;
    this.patience++;
    const [first, ...rest] = fit.spots(1 + 2 * SPELLS), from = this.patience > WIDER ? 2 * (Math.floor(this.patience / SPELL) % SPELLS) : 0;
    this.spots = first ? [first, ...rest.slice(from < rest.length ? from : 0).slice(0, 2)] : [];
    if (this.changed || (this.patience > HOPING && this.patience % 2 === 0)) {
      const caught = this.catchUp.look(frame, anchor.state, anchor.pose);
      if (!caught || (this.changed && !caught.moves.length)) return null;
      // Chuỗi dài thì gần như lúc nào cũng tìm được một chuỗi vừa khớp vài mặt đang thấy. Khối hay gặp mà cũng khớp thì đáng tin hơn.
      if (caught.moves.length >= FAR_FETCHED && this.atRest.rivals(caught.pose, caught.cost)) return null;
      this.restore(applyMoves(anchor.state, caught.moves), caught.pose);
      if (this.doubtful(caught.moves)) { this.restore(anchor.state, anchor.pose); return null; }
      this.usual = Math.max(this.usual, usualFrom(fit.refine(caught.pose, this.colors).misfit));
      this.anchor = { state: this.state, pose: this.pose, told: this.told };
      return this.regained(caught.moves);
    }
    // Khối có thể đã được đưa đi chỗ khác, ra xa hoặc lại gần: phần lớn số lần thử dành cho chỗ dày màu nhãn nhất.
    const { spots } = this, nearest = this.height * NEAREST, farthest = fit.smallest;
    const fresh = Array.from({ length: SEARCH_TRIES }, (_, i) => {
      const spot = i % 4 ? spots[SPOT_TURNS[i % SPOT_TURNS.length]] ?? spots[0] : undefined;
      const cell = spot ? spot.cell * 1.35 ** (this.random() * 2 - 1) : i % 8 ? anchor.pose.cell : nearest * (farthest / nearest) ** this.random();
      const pose = this.nudge({ x: spot?.x ?? anchor.pose.x, y: spot?.y ?? anchor.pose.y, cell, r: i % 3 ? this.usualDirection() : this.anyDirection() }, 0, 0.7);
      return { pose, cost: fit.glance(pose, colors) };
    }).sort((a, b) => a.cost - b.cost).slice(0, SHORT_LIST).map(({ pose }) => ({ pose, cost: fit.cost(pose, colors) }));
    fresh.sort((a, b) => a.cost - b.cost);
    // Hai hướng khớp như nhau (mặt một màu) thì ưu tiên hướng gần lần thấy cuối.
    const cost = (f: Fit): number => f.cost + 0.01 * angleBetween(f.pose.r, anchor.pose.r);
    const best = [...this.guesses, ...fresh.slice(0, 8).map((f) => f.pose)].map((p) => fit.refine(p, colors, null, 1, 2)).sort((a, b) => cost(a) - cost(b));
    this.guesses = [];
    for (const { pose } of best) if (this.guesses.length < 4 && this.guesses.every((g) => angleBetween(g.r, pose.r) > 0.2)) this.guesses.push(pose);
    // Khối có thể vẫn ở chỗ cũ nhưng đã xoay thêm một bước; xen kẽ hai cách tìm để kịp từng khung hình.
    const stayed = (this.patience > HOPING ? this.patience % 4 : this.patience % 2) === 1 && this.patience < 120;
    const moves = stayed ? this.recover([anchor.pose, this.guesses[0]], "here") : this.recover(this.guesses.slice(0, 2), "afar");
    if (!moves) return null;
    if (this.doubtful(moves) || this.catchUp.doubt(frame, this.state, this.pose).length) {
      // Có cách giải thích khác khớp hơn hẳn, nên đây là nhận vội.
      this.restore(anchor.state, anchor.pose);
      this.anchor = anchor;
      return null;
    }
    return this.regained(moves);
  }
  private regained(moves: readonly Move[]): readonly Move[] {
    this.lost = this.outdated = this.changed = false;
    this.unproven = 0;
    this.wrongSince = -1;
    this.size = this.pose.cell;
    return moves;
  }
  /** Chỗ nên tìm khi không chắc trạng thái: phần lớn quanh chỗ thấy lần cuối, vì tay vẫn đang cầm khối ở đó. */
  private candidate(i: number, near: Pose): Pose {
    if (i % 5 < 2) return this.nudge(near, i % 2 ? 0.35 : 0.8, 1.2);
    const spot = this.spots[SPOT_TURNS[i % SPOT_TURNS.length]] ?? this.spots[0] ?? near;
    return this.nudge({ x: spot.x, y: spot.y, cell: spot.cell * 1.35 ** (this.random() * 2 - 1), r: i % 4 ? this.usualDirection() : this.anyDirection() }, 0, 0.7);
  }
  /** Một trong 24 cách đặt vuông góc, rồi nghiêng tối đa 45° mỗi chiều: kiểu cầm hay gặp. */
  private usualDirection(random = this.random): Mat3 {
    const tilt = (limit: number): number => (random() * 2 - 1) * limit;
    const square = SQUARE_TURNS[Math.floor(random() * SQUARE_TURNS.length)];
    return multiply(rotation(0, 0, tilt(0.35)), multiply(rotation(tilt(0.8), 0, 0), multiply(rotation(0, tilt(0.8), 0), square)));
  }
  /** Một hướng bất kỳ, mọi hướng đều như nhau: có người cầm nghiêng hẳn sang bên. */
  private anyDirection(random = this.random): Mat3 {
    const u = random(), a = 2 * Math.PI * random(), b = 2 * Math.PI * random(), s = Math.sqrt(1 - u), t = Math.sqrt(u);
    return fromQuaternion(s * Math.sin(a), s * Math.cos(a), t * Math.sin(b), t * Math.cos(b));
  }
}
