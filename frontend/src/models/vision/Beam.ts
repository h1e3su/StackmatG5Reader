/**
 * Bám khối bằng cách giữ cùng lúc nhiều khả năng, mỗi khả năng là một cặp (khối đang ra sao, đang nằm ở đâu).
 *
 * Tay che và hình nhoè làm từng khung hình riêng lẻ hay nói sai, nên chốt ngay ở mỗi khung thì sớm muộn cũng lạc. Ở đây
 * mỗi khung chỉ cộng thêm điểm cho từng khả năng; bước xoay nào đúng sẽ dần tách ra khi các mặt lộ rõ hơn.
 */
import type { Move } from "../cube/algorithm";
import { applyMoves, solvedState } from "../cube/cube";
import type { FreeFit } from "./FreeFit";
import { angleBetween, multiply, rotation, type Mat3, type Pose } from "./pose";
import { ALL_SEEN, type PoseFit } from "./poseFit";

/** Một bước trong chuỗi bước dẫn tới một khả năng. */
export interface Step {
  readonly move: Move;
  /** Hướng của khối lúc xoay bước này. */
  readonly held: Mat3;
  /** Nhận ra bước này lúc nào, theo đồng hồ của `Beam`. */
  readonly at: number;
  /** Như trên, nhưng đồng hồ chỉ chạy ở những khung hình khớp tốt. */
  readonly seen: number;
  /** Khối sau bước này. */
  readonly colors: Uint8Array;
  readonly before: Step | null;
  readonly depth: number;
}
export interface Guess {
  /** Số hiệu của khối trong bảng `States`. */
  readonly cube: number;
  readonly pose: Pose;
  /** Điểm cộng dồn, càng thấp càng tốt. */
  score: number;
  readonly path: Step | null;
  /** Mức sai ở riêng khung hình này. */
  readonly now: number;
  /** Hướng này có được nhờ đoán khối bị lật hẳn, đang chờ vài khung hình để hơn được chỗ cũ. */
  readonly flipped: boolean;
}

/** Số vị trí xét ở mỗi khung, và thêm chừng này khi phải tìm rộng. */
const PLACES = 12, EXTRA = 8;
/** Số khả năng giữ lại, khối đáng tin nhất được giữ từng này vị trí (khối khác một), và số khả năng được xét thêm một bước xoay. */
const KEEP = 300, PLACES_TRUSTED = 4, EXPAND = 80;
/** Điểm cũ phai dần: còn chừng này sau mỗi 33 mili giây. */
const FADE = 0.93;
/** Giá của một bước xoay, của mỗi radian lật khối (tới hướng tìm được nhờ `turned` thì nhiều nhất từng này radian) và mỗi ô dịch chuyển. */
const TURN = 0.12, TILT = 0.12, TILT_MOST = 1, SHIFT = 0.06;
/** Số vị trí thử quanh chỗ cũ, số được chỉnh kỹ, và lấy từ bao nhiêu khối, bao nhiêu vị trí đứng đầu. */
const NUDGES = 250, REFINED = 10, LEADERS = 3, SOURCES = 6;
/** Khớp kém hơn mức này thì tìm rộng ra: tay lật nhanh làm khối nhảy xa hơn mọi vị trí thử quanh chỗ cũ. */
const POOR = 0.45, WIDE = 2000, WIDE_REFINED = 10, SPIN = 1.1, REACH = 2.2, HEART = 0.9;
/** Kém hơn mức thường lệ chừng này thì cũng tìm rộng ra. */
const WORSENED = 0.1;
/**
 * Khớp chưa thật tốt (kém hơn mức này) thì cứ từng này mili giây lại liếc thử mọi hướng khác. Khối quay thẳng một mặt vào
 * webcam rồi nghiêng ra ba mặt thì khung dễ dính ở thế cũ: vẫn khớp như mọi khi, chỉ là có chỗ khác khớp hơn hẳn.
 */
const MIDDLING = 0.33, GLANCE_MS = 250;
/** Hướng liếc thấy phải khớp hơn chừng này, và có từng này cặp nhãn khác màu làm chứng, thì mới đáng xét. */
const FAR_BETTER = 0.09, WITNESSES = 6, BESIDE = 3;
/** Tìm rộng: dồn quanh từng này chỗ, mỗi chỗ thử thêm chừng này lần, và nhớ từng này chỗ sang khung sau. */
const SEEDS = 60, AROUND_SEED = 12, LEADS = 5;
/** Lật hẳn khối sang mặt khác: thử từng này hướng bất kỳ, chỉnh kỹ từng này hướng, theo khối ở lần cuối còn khớp tốt. */
const AROUND_THE_WORLD = 2000, WORLD_REFINED = 5;
/** Hướng mới phải khớp gần như thường lệ và hơn hẳn chỗ đang bám; hai hướng cách nhau chừng này (radian) mới tính là khác. */
const AS_USUAL = 0.08, CLEARLY = 0.06, AS_GOOD = 0.02, APART = 0.6;
/** Phải thấy từng này màu, khớp từng này nhãn thì mới đủ để nói là khối đã bị lật. */
const TELLING_KINDS = 3, TELLING = 4;
/** Các bước nhận ra trong chừng này mili giây khớp tốt gần đây còn có thể là bịa, nhất là khi thấy ít hơn chừng này nhãn. */
const RECENT_MS = 500, ONE_FACE = 13;
/** Bảng khối lớn hơn mức này thì dọn. */
const CROWD = 60_000;

/** Mọi bước một lớp ngoài. Lớp giữa và xoay hai lớp là những bước này kèm cả khối quay, nên không cần xét riêng. */
const TURNS = [..."URFDLB"].flatMap((base) => [1, 2, 3].map((n) => ({ move: { base, n }, from: Uint8Array.from(applyMoves(solvedState(), [{ base, n }])) })));

/** Mọi khối đã gặp: mỗi khối một số hiệu, nhớ sẵn xoay thêm một bước thì thành khối nào. */
class States {
  readonly colors: Uint8Array[] = [];
  private next: (Int32Array | null)[] = [];
  private index = new Map<string, number>();

  add(colors: Uint8Array): number {
    const key = String.fromCharCode(...colors), known = this.index.get(key);
    if (known !== undefined) return known;
    this.index.set(key, this.colors.length);
    this.next.push(null);
    return this.colors.push(colors) - 1;
  }
  after(cube: number, turn: number): number {
    const next = (this.next[cube] ??= new Int32Array(TURNS.length).fill(-1));
    if (next[turn] < 0) {
      const { from } = TURNS[turn], old = this.colors[cube], colors = new Uint8Array(54);
      for (let i = 0; i < 54; i++) colors[i] = old[from[i]];
      next[turn] = this.add(colors);
    }
    return next[turn];
  }
}

const near = (a: Pose, b: Pose, angle: number, shift: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) < shift && angleBetween(a.r, b.r) < angle;

export class Beam {
  private states = new States();
  guesses: Guess[] = [];
  /** Những vị trí hứa hẹn nhất của lần tìm rộng ở khung trước. */
  private leads: Pose[] = [];
  /** Khối trước loạt bước vừa nhận ra gần đây: số hiệu, chuỗi bước dẫn tới nó, và số bước gần đây ấy. */
  private trusted!: { cube: number; path: Step | null; recent: number };
  private root!: Uint8Array;
  private seen = 0;
  /** Các vị trí của khung này có được nhờ `turned`. */
  private flipped: Pose[] = [];
  /** Mức sai thường thấy lúc khớp tốt. */
  private usual = 0;
  /** Lần cuối liếc thử hướng khác. */
  private glanced = 0;
  /** Số ngẫu nhiên riêng cho việc liếc thử: liếc mà không thấy gì thì phần bám không bị ảnh hưởng chút nào. */
  private readonly aside = ((seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(804);
  private readonly sheets = Array.from({ length: PLACES + EXTRA }, () => new Float64Array(54 * 6));

  constructor(private readonly fit: PoseFit, private readonly free: FreeFit, private random: () => number, private readonly direction: (random: () => number) => Mat3) {}

  get best(): Guess { return this.guesses[0]; }
  colorsOf(guess: Guess): readonly number[] { return this.list(guess.cube); }
  private list(cube: number): readonly number[] { return this.states.colors[cube] as unknown as readonly number[]; }

  start(colors: readonly number[], pose: Pose): void {
    this.states = new States();
    this.leads = [];
    this.clock = this.seen = this.usual = this.glanced = 0;
    this.guesses = [{ cube: this.states.add(Uint8Array.from(colors)), pose, score: 0, path: null, now: 0, flipped: false }];
    this.root = Uint8Array.from(colors);
    this.trusted = { cube: this.guesses[0].cube, path: null, recent: 0 };
  }

  /** Khung hình này đáng bao nhiêu khung ở nhịp 30 hình mỗi giây. */
  private weight = 1;
  private fade = FADE;
  /** Mili giây từ lúc bắt đầu bám. */
  clock = 0;

  /** Thêm một khung hình (đã nạp vào `fit`), cách khung trước `gap` mili giây. */
  step(gap = 33): Guess {
    this.weight = Math.min(1.5, Math.max(0.4, gap / 33));
    this.fade = FADE ** this.weight;
    this.clock += gap;
    if (this.states.colors.length > CROWD) this.tidy();
    const places = this.places();
    this.guesses = this.weigh(places);
    return this.guesses[0];
  }
  private tidy(): void {
    const old = this.states;
    this.states = new States();
    this.guesses = this.guesses.map((g) => ({ ...g, cube: this.states.add(old.colors[g.cube]) }));
  }

  /** Những vị trí đáng xét ở khung hình này. */
  private places(): Pose[] {
    const { fit, guesses, states } = this, sources: Guess[] = [], leaders: Guess[] = [];
    this.flipped = [];
    // Hình tới dày gấp đôi thì giữa hai hình khối chỉ kịp dịch chuyển một nửa, nên thử ít hơn cũng đủ.
    const effort = Math.min(1, Math.max(0.5, this.weight)), nudges = NUDGES * effort, most = Math.ceil(REFINED * effort);
    for (const g of guesses) {
      if (sources.length < SOURCES && !sources.some((o) => o.pose === g.pose)) sources.push(g);
      if (leaders.length < LEADERS && !leaders.some((o) => o.cube === g.cube)) leaders.push(g);
    }
    const tries: { pose: Pose; cube: number; cost: number }[] = [];
    for (const { pose } of sources) for (let j = 0; j < nudges / sources.length; j++) {
      const next = this.nudge(pose, j % 3 ? 0.5 : 0.2, j % 3 ? 1.2 : 0.48, 0.06);
      let cost = Infinity, cube = 0;
      for (const l of leaders) {
        const c = fit.glance(next, this.list(l.cube));
        if (c < cost) { cost = c; cube = l.cube; }
      }
      tries.push({ pose: next, cube, cost });
    }
    tries.sort((a, b) => a.cost - b.cost);
    const refined = [...sources, ...tries.slice(0, most)].map((t) => fit.refine(t.pose, this.list(t.cube), null, 0.8, 3)).sort((a, b) => a.cost - b.cost);
    const places: Pose[] = [];
    const add = (pose: Pose, most: number, angle: number, shift: number): void => {
      if (places.length < most && !places.some((p) => near(p, pose, angle, shift))) places.push(pose);
    };
    for (const { pose } of refined) add(pose, PLACES, 0.1, 3);
    const [best] = guesses, poor = best.now > Math.min(POOR, this.usual ? this.usual + WORSENED : Infinity);
    if (!poor) {
      this.leads = [];
      this.seen += 33 * this.weight;
      this.usual = this.usual ? this.usual + 0.15 * (best.now - this.usual) : best.now;
    }
    this.lookBack(best);
    // Chỉ thấy một mặt thì vài bước bịa ra cũng giải thích được cái thật ra là lật cả khối.
    const suspicious = this.trusted.recent > 1 && fit.visible(best.pose) < ONE_FACE;
    const glance = !poor && !suspicious && best.now > MIDDLING && this.clock - this.glanced >= GLANCE_MS;
    if (poor || suspicious || glance) {
      const turned = glance ? this.glance(best) : this.turned(best, !suspicious), moved = poor ? this.wide(sources) : [];
      this.glanced = this.clock;
      this.flipped = turned;
      for (let i = 0; i < Math.max(turned.length, moved.length); i++) for (const pose of [turned[i], moved[i]]) if (pose) add(pose, PLACES + EXTRA, 0.15, 4);
      // Lật cả khối là cách giải thích gọn hơn hẳn, và nếu tìm ra sớm hơn thì nó đã khớp từ mấy khung trước rồi.
      if (this.trusted.recent > 1 && !glance) for (const pose of turned) guesses.push({ cube: this.trusted.cube, pose, path: this.trusted.path, score: best.score - (this.trusted.recent - 1) * TURN, now: best.now, flipped: true });
    }
    // Chỉnh lại từng vị trí theo khối hợp với nó nhất, kể cả những khối vừa xoay thêm một bước.
    const pool: { cube: number; score: number }[] = [];
    for (const l of leaders) {
      pool.push({ cube: l.cube, score: l.score * this.fade });
      for (let t = 0; t < TURNS.length; t++) pool.push({ cube: states.after(l.cube, t), score: l.score * this.fade + TURN });
    }
    const better = places.map((pose, k) => {
      fit.sheet(pose, this.sheets[k]);
      let least = Infinity, cube = 0;
      for (const p of pool) {
        const c = (this.total(this.sheets[k], p.cube) / ALL_SEEN) * this.weight + p.score;
        if (c < least) { least = c; cube = p.cube; }
      }
      return fit.refine(pose, this.list(cube), null, 0.5, 2);
    }).sort((a, b) => a.cost - b.cost);
    const old = places.splice(0);
    for (const pose of [...better.map((b) => b.pose), ...old]) add(pose, PLACES + EXTRA, 0.08, 2.5);
    return places;
  }
  /** Tìm rộng mà không cần biết khối ra sao, chỉ cần mỗi nhãn một màu và sáu tâm đúng chỗ. */
  private wide(sources: readonly Guess[]): Pose[] {
    const { free, fit } = this, colors = this.list(this.guesses[0].cube);
    free.borrow(fit);
    free.size = fit.size;
    free.leeway = fit.leeway;
    free.backing = fit.backing;
    const look = (pose: Pose) => ({ pose, cost: free.glance(pose, colors) });
    const better = (a: { cost: number }, b: { cost: number }): number => a.cost - b.cost;
    // Vị trí đúng nằm trong một khe hẹp: rải thưa trước, rồi dồn quanh những chỗ hứa hẹn, kể cả những chỗ tìm được ở khung trước.
    const gathered = sources.map(({ pose }) => ({ ...pose, ...fit.gather(pose) }));
    const first = Array.from({ length: WIDE }, (_, j) => look(j % 4 ? this.nudge(gathered[j % gathered.length], SPIN, HEART, 0.1) : this.nudge(sources[j % sources.length].pose, SPIN, REACH, 0.1))).sort(better).slice(0, SEEDS);
    const seeds = [...this.leads.map(look), ...first], close = seeds.flatMap((s) => [s, ...Array.from({ length: AROUND_SEED }, () => look(this.nudge(s.pose, 0.3, 0.6, 0.06)))]).sort(better);
    const chosen: Pose[] = [];
    for (const { pose } of close) if (chosen.length < WIDE_REFINED && !chosen.some((p) => near(p, pose, 0.15, 4))) chosen.push(pose);
    const found = [...this.leads, ...chosen].map((p) => free.refine(p, colors, null, 0.7, 3)).sort(better).map((f) => f.pose);
    this.leads = [];
    for (const pose of found) if (this.leads.length < LEADS && !this.leads.some((p) => near(p, pose, 0.2, 5))) this.leads.push(pose);
    return found;
  }

  private lookBack({ path, cube }: Guess): void {
    let step = path;
    while (step && this.seen - step.seen < RECENT_MS) step = step.before;
    this.trusted = step === path ? { cube, path, recent: 0 } : { cube: this.states.add(step?.colors ?? this.root), path: step, recent: path!.depth - (step?.depth ?? 0) };
  }
  /** Khối vẫn như trước loạt bước vừa rồi, nhưng đã bị lật sang hướng hoàn toàn khác. */
  private turned({ pose: from, now }: Guess, poor: boolean, glance = false): Pose[] {
    const { fit } = this, colors = this.list(this.trusted.cube);
    const spots = fit.spots().slice(0, 3), centers = [{ ...from, ...fit.gather(from) }, from];
    // Liếc thử thì chỉ tìm quanh chỗ đang bám. Dính sai hướng thì cỡ khung cũng sai theo, nên thử cả những cỡ khác hẳn.
    for (const s of spots) if (!glance || Math.hypot(s.x - from.x, s.y - from.y) < BESIDE * from.cell) centers.push({ ...from, x: s.x, y: s.y, cell: glance ? Math.sqrt(s.cell * from.cell) : from.cell });
    const grow = glance ? 0.3 : 0.1, refined = glance ? 2 * WORLD_REFINED : WORLD_REFINED;
    const tries = Array.from({ length: AROUND_THE_WORLD }, (_, j) => {
      const pose = this.nudge({ ...centers[j % centers.length], r: this.direction(this.random) }, 0, 0.5, grow);
      return { pose, cost: fit.glance(pose, colors) };
    }).sort((a, b) => a.cost - b.cost).slice(0, 40).map(({ pose }) => ({ pose, cost: fit.cost(pose, colors) })).sort((a, b) => a.cost - b.cost);
    // Lúc bị che nhiều thì chỗ nào cũng khớp lơ mơ, nên chỉ tin khi khớp tốt như thường lệ và hơn hẳn chỗ đang bám.
    const limit = poor ? Math.min(this.usual + AS_USUAL, now - CLEARLY) : now + AS_GOOD;
    return tries.slice(0, refined).map((t) => fit.refine(t.pose, colors, null, 0.8, 3)).filter((f) => f.cost < limit && this.telling(f.pose, colors)).sort((a, b) => a.cost - b.cost).map((f) => f.pose);
  }
  /** Đang khớp tàm tạm: liếc xem có hướng nào khớp hơn hẳn, không nhãn nào trái màu. */
  private glance(best: Guess): Pose[] {
    const { fit, random } = this, colors = this.list(this.trusted.cube);
    this.random = this.aside;
    const turned = this.turned(best, true, true);
    this.random = random;
    return turned.filter((pose) => fit.cost(pose, colors) < best.now - FAR_BETTER && fit.detail(pose, colors) >= WITNESSES && !fit.contradictions(pose, colors));
  }
  /** Mặt một, hai màu thì hướng nào cũng khớp, nên không nói lên là khối đã bị lật. */
  private telling(pose: Pose, colors: readonly number[]): boolean {
    const { amount, kinds } = this.fit.evidence(pose, colors);
    return kinds >= TELLING_KINDS && amount >= TELLING;
  }

  private total(sheet: Float64Array, cube: number): number {
    const colors = this.states.colors[cube];
    let sum = 0;
    for (let i = 0, at = 0; i < 54; i++, at += 6) sum += sheet[at + colors[i]];
    return sum;
  }

  private weigh(places: readonly Pose[]): Guess[] {
    const { fit, guesses, states, weight, fade } = this, P = places.length;
    const base = places.map((pose, k) => fit.sheet(pose, this.sheets[k]));
    /** Mức sai của từng khối ở từng vị trí. */
    const costs = new Map<number, Float64Array>();
    const costOf = (cube: number): Float64Array => {
      let out = costs.get(cube);
      if (out) return out;
      out = new Float64Array(P);
      for (let k = 0; k < P; k++) out[k] = (base[k] + this.total(this.sheets[k], cube)) / ALL_SEEN;
      costs.set(cube, out);
      return out;
    };
    const moved = new Map<Pose, Float64Array>(), landed = places.map((p) => this.flipped.some((f) => near(f, p, 0.3, 8)));
    for (const { pose } of guesses) if (!moved.has(pose))
      moved.set(pose, Float64Array.from(places, (p, k) => TILT * Math.min(landed[k] ? TILT_MOST : Infinity, angleBetween(pose.r, p.r)) + (SHIFT * Math.hypot(pose.x - p.x, pose.y - p.y)) / pose.cell));

    // Với mỗi (khối, vị trí) chỉ giữ cách rẻ nhất để tới đó.
    const scores = new Map<number, Float64Array>(), from = new Map<number, Int32Array>();
    const reach = (index: number, cube: number, price: number, turn: number): void => {
      const cost = costOf(cube), travel = moved.get(guesses[index].pose)!, score = guesses[index].score * fade + price;
      let best = scores.get(cube), origin = from.get(cube);
      if (!best) { scores.set(cube, (best = new Float64Array(P).fill(Infinity))); from.set(cube, (origin = new Int32Array(P))); }
      for (let k = 0; k < P; k++) {
        const s = score + travel[k] + cost[k] * weight;
        if (s < best[k]) { best[k] = s; origin![k] = index * 64 + turn + 1; }
      }
    };
    guesses.forEach((g, i) => {
      reach(i, g.cube, 0, -1);
      if (i < EXPAND) for (let t = 0; t < TURNS.length; t++) reach(i, states.after(g.cube, t), TURN, t);
    });
    const all: { cube: number; place: number; score: number; flipped: boolean }[] = [];
    for (const [cube, list] of scores) {
      // Mỗi khối chỉ giữ một vị trí, kẻo cả danh sách đều là một khối ở những chỗ na ná nhau. Riêng khối đáng tin nhất
      // thì giữ vài chỗ: vừa bị lật hẳn sang hướng khác thì chỗ mới phải qua vài khung hình mới hơn được chỗ cũ.
      const most = cube === this.trusted.cube ? PLACES_TRUSTED : 1;
      for (let n = 0; n < most; n++) {
        let k = -1;
        for (let j = 0; j < P; j++) if (list[j] < Infinity && (k < 0 || list[j] < list[k])) k = j;
        if (k < 0) break;
        const flipped = landed[k] || guesses[Math.floor(from.get(cube)![k] / 64)].flipped;
        if (!n || flipped) all.push({ cube, place: k, score: list[k], flipped: flipped && n > 0 });
        for (let j = 0; j < P; j++) if (j === k || (most > 1 && near(places[j], places[k], APART, Infinity))) list[j] = Infinity;
      }
    }
    all.sort((a, b) => a.score - b.score);
    return all.filter((a, i) => i < KEEP || a.cube === this.trusted.cube).map(({ cube, place, score, flipped }) => {
      const code = from.get(cube)![place], g = guesses[Math.floor(code / 64)], turn = (code % 64) - 1;
      const path = turn < 0 ? g.path : { move: TURNS[turn].move, held: places[place].r, at: this.clock, seen: this.seen, colors: states.colors[cube], before: g.path, depth: (g.path?.depth ?? 0) + 1 };
      return { cube, pose: places[place], score, path, now: costs.get(cube)![place], flipped };
    });
  }

  private nudge(p: Pose, angle: number, shift: number, grow: number): Pose {
    const n = () => this.random() + this.random() + this.random() - 1.5;
    return {
      r: multiply(rotation(n() * angle, n() * angle, n() * angle), p.r),
      x: p.x + n() * shift * p.cell, y: p.y + n() * shift * p.cell, cell: p.cell * (1 + n() * grow),
    };
  }
}
