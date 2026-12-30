/** So một tư thế giả định của khối, kể cả khi có một lớp đang xoay dở, với ảnh; rồi chỉnh dần cho khớp. */
import { FACELETS } from "../cube/cube";
import { quantize } from "./colorSpace";
import type { Frame } from "./frame";
import { angleBetween, FOCAL, multiply, rotation, type Mat3, type Pose } from "./pose";
import { findSpots, smallestCell, vividColors, vividKinds, type Spot } from "./spots";

/** Lớp xoay được. Bước cùng tên là quay -90° quanh `axis` theo quy tắc bàn tay phải. */
export interface Layer {
  base: string;
  axis: readonly [number, number, number];
  /** Nhãn nào nằm trong lớp. */
  has: readonly boolean[];
  /** Số nhãn của lớp trên từng mặt. */
  counts: readonly number[];
}
const layer = (base: string, k: 0 | 1 | 2, sign: 1 | -1, parts: readonly number[]): Layer => {
  const axis: [number, number, number] = [0, 0, 0];
  axis[k] = sign;
  const has = FACELETS.map((f) => parts.includes(f.pos[k] * sign));
  return { base, axis, has, counts: [0, 1, 2, 3, 4, 5].map((face) => has.slice(face * 9, face * 9 + 9).filter(Boolean).length) };
};
/** Xoay r trông y hệt xoay L kèm cả khối quay; có đủ cả hai thì chọn được cách mà khối ít quay hơn. */
export const LAYERS: readonly Layer[] = [
  layer("U", 1, 1, [1]), layer("R", 0, 1, [1]), layer("F", 2, 1, [1]), layer("D", 1, -1, [1]), layer("L", 0, -1, [1]), layer("B", 2, -1, [1]),
  layer("M", 0, -1, [0]), layer("E", 1, -1, [0]), layer("S", 2, 1, [0]),
  layer("u", 1, 1, [0, 1]), layer("r", 0, 1, [0, 1]), layer("f", 2, 1, [0, 1]), layer("d", 1, -1, [0, 1]), layer("l", 0, -1, [0, 1]), layer("b", 2, -1, [0, 1]),
];
/** Một lớp đang xoay dở; `turns` tính bằng phần tư vòng theo chiều của tên bước. */
export interface Twist {
  layer: Layer;
  turns: number;
}
export interface Fit {
  pose: Pose;
  twist: Twist | null;
  /** Mức sai trung bình trên mỗi nhãn nhìn thấy, 0 là khớp hoàn toàn. */
  misfit: number;
  /** Để so các giả thuyết với nhau: thêm phần phạt cho những nhãn không được giải thích. */
  cost: number;
}

/** Mỗi nhãn lấy 5 điểm: giữa và bốn góc, để lệch vị trí là thấy sai màu ngay. */
export const SAMPLES = 5;
const SPAN = 0.28;
export const POINTS = new Float64Array(54 * SAMPLES * 3);
FACELETS.forEach((f, i) => {
  const center = f.pos.map((v, k) => v + f.normal[k] * 0.5), [a, b] = [0, 1, 2].filter((k) => !f.normal[k]);
  [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([da, db], s) => {
    const p = [...center];
    p[a] += da * SPAN;
    p[b] += db * SPAN;
    POINTS.set(p, (i * SAMPLES + s) * 3);
  });
});
/** Điểm nằm ngay ngoài mép của từng mặt, mỗi điểm sáu số: mặt, mặt kề bên, nhãn sát mép, x, y, z. */
export const RIM = Float64Array.from(FACELETS.flatMap((f, i) => {
  const out: number[][] = [];
  for (let k = 0; k < 3; k++) {
    if (f.normal[k] || !f.pos[k]) continue;
    const p = f.pos.map((v, j) => v + f.normal[j] * 0.5);
    p[k] += f.pos[k] * 0.8;
    const neighbour = FACELETS.findIndex((g) => g.normal[k] === f.pos[k]);
    out.push([Math.floor(i / 9), Math.floor(neighbour / 9), i, ...p]);
  }
  return out.flat();
}));
const NORMALS = [0, 1, 2, 3, 4, 5].map((f) => FACELETS[f * 9 + 4].normal);

/** Mặt nghiêng quá thì nhãn chỉ còn vài điểm ảnh, không dùng. */
export const MIN_FACING = 0.14;
/** Mặt nghiêng vừa phải vẫn đáng tin gần như mặt nhìn thẳng; nhờ nó mới thấy các lớp B, D, L xoay. */
export const trust = (facing: number): number => Math.min(1, Math.max(0, (facing - MIN_FACING) * 2.6));
/** Nghiêng hơn mức này thì tâm nhãn dễ rơi sang nhãn bên cạnh. */
const CLEARLY_FACING = 0.35;
/** Quá từng này nhãn rõ ràng là màu khác thì không phải khối đang nhớ. */
const CONTRADICTED = 1;
/** Màu ngoài mép giống nhãn sát mép tới mức này thì coi là vẫn còn trên khối; và phải ở từng này mép, chiếm từng này phần. */
const SAME_COLOR = 0.25, SPILT = 4, SPILT_SHARE = 0.45;
/** Đang bám thì mỗi khung hình cỡ khối chỉ lệch chừng này; lệch hơn thì bị trừ điểm theo logarit của tỉ lệ. */
export const LEEWAY = 0.1;
const RESIZE_COST = 0.6;
/** Mức sai tính cho phần vừa thấy đó mà tư thế này lại bảo là không có. */
const VANISHED = 0.55;
/** Mức sai tính cho mặt khuất. Cao hơn mặt đọc đúng, kể cả khi có ngón tay che, để tư thế không tự giấu bớt mặt. */
export const UNSEEN = 0.48, ALL_SEEN = 27;
/** Mỗi radian xoay khỏi chỗ dự đoán: đủ để tư thế không trôi theo lớp đang xoay, không đủ để cản tay thật. */
const DRIFT_COST = 0.06;
/** Tìm nhãn bị bỏ sót trong chừng này ô quanh tâm khối, tính tối đa từng này ô, mỗi ô chịu mức sai chừng này. */
/** Mặt trước gần webcam hơn tâm khối nên to hơn chừng này (theo diện tích). */
export const NEARER = 1.25;
const AROUND = 2.4, MOST_LEFT = 12;
export const LEFT = 0.6;
/** Điểm rơi ra ngoài ảnh. */
export const OFF_FRAME = 0.6;

export class PoseFit {
  protected width = 0;
  protected height = 0;
  protected pixels = new Uint16Array(0);
  /** Bảng cộng dồn số điểm có màu tươi, để đếm trong một ô vuông bất kỳ chỉ bằng bốn phép đọc. */
  private counts = new Int32Array(0);
  /** Độ hướng về camera của từng mặt: 1 là nhìn thẳng, âm là quay đi. Sáu số đầu là phần đứng yên, sáu số sau là lớp đang xoay. */
  protected readonly facing = new Float64Array(12);

  /**
   * Lượng nhãn vừa thấy ở các khung trước, 0 là không xét. Thiếu nó thì xoay F sẽ bị hiểu là cả khối
   * quay: chỉ cần nghiêng tư thế cho hai mặt bên khuất đi là không còn gì mâu thuẫn.
   */
  expected = 0;
  /** Cỡ một ô của khối đang cầm, 0 là chưa biết; và được lệch chừng nào (theo tỉ lệ) mà chưa bị trừ điểm. */
  size = 0;
  leeway = LEEWAY;
  /** Được nhỏ đi thêm chừng này nữa: vừa mất dấu mà tay có thể đã lùi khối ra xa. */
  backing = 0;
  /**
   * Khối trên tay không tự to nhỏ đi được. Thiếu điều này thì khung co dần vào giữa một mảng cùng màu: ở đó nhãn nào
   * cũng khớp, nên web tưởng vẫn bám tốt trong khi khối thật đã khác hẳn.
   */
  protected resized(cell: number): number {
    if (!this.size) return 0;
    const grown = Math.log(cell / this.size);
    return RESIZE_COST * Math.max(0, grown - this.leeway, -grown - this.leeway - this.backing);
  }

  protected readonly vivid: Uint8Array;
  private readonly kinds: Uint8Array;
  private table: Float32Array;
  /** strict: bảng màu để đi tìm khối. lenient: bảng màu chịu được tay che và loá, để bám theo khối đã thấy. */
  constructor(protected readonly strict: Float32Array, protected readonly lenient: Float32Array = strict) {
    this.vivid = vividColors(strict);
    this.kinds = vividKinds(strict);
    this.table = strict;
  }
  set tolerant(on: boolean) {
    this.table = on ? this.lenient : this.strict;
  }
  /** Cỡ nhỏ nhất đáng tìm lúc này. */
  get smallest(): number {
    return smallestCell(this.size * Math.exp(-this.backing), this.height);
  }
  /** Những chỗ trong hình trông giống có khối nhất. */
  spots(count = 3): Spot[] {
    return findSpots(this.pixels, this.width, this.height, this.vivid, this.kinds, this.smallest, this.size * Math.exp(this.leeway), count);
  }

  /** Lượng nhãn nhìn thấy ở tư thế này. */
  visible(pose: Pose): number {
    this.look(pose, pose.r, 0);
    let sum = 0;
    for (let k = 0; k < 6; k++) sum += 9 * trust(this.facing[k]);
    return sum;
  }

  load(frame: Frame): void {
    this.width = frame.width;
    this.height = frame.height;
    const n = frame.width * frame.height, { data } = frame;
    if (this.pixels.length !== n) this.pixels = new Uint16Array(n);
    for (let i = 0, at = 0; i < n; i++, at += 4) this.pixels[i] = quantize(data[at], data[at + 1], data[at + 2]);
    const { width, pixels, vivid } = this, wide = width + 1;
    if (this.counts.length !== wide * (frame.height + 1)) this.counts = new Int32Array(wide * (frame.height + 1));
    for (let y = 0; y < frame.height; y++) for (let x = 0, row = 0; x < width; x++) {
      row += vivid[pixels[y * width + x]];
      this.counts[(y + 1) * wide + x + 1] = this.counts[y * wide + x + 1] + row;
    }
  }

  protected look(pose: Pose, r: Mat3, from: number): void {
    const f = FOCAL * this.height;
    const cx = (pose.x - this.width / 2) / pose.cell, cy = -(pose.y - this.height / 2) / pose.cell, cz = -f / pose.cell;
    for (let k = 0; k < 6; k++) {
      const [a, b, c] = NORMALS[k];
      const nx = r[0] * a + r[1] * b + r[2] * c, ny = r[3] * a + r[4] * b + r[5] * c, nz = r[6] * a + r[7] * b + r[8] * c;
      const px = cx + 1.5 * nx, py = cy + 1.5 * ny, pz = cz + 1.5 * nz;
      this.facing[from + k] = -(nx * px + ny * py + nz * pz) / Math.hypot(px, py, pz);
    }
  }
  /** Màu thô tại một điểm của khối, -1 nếu ngoài ảnh. */
  protected sample(pose: Pose, r: Mat3, x: number, y: number, z: number): number {
    const f = FOCAL * this.height;
    const qx = r[0] * x + r[1] * y + r[2] * z, qy = r[3] * x + r[4] * y + r[5] * z, qz = r[6] * x + r[7] * y + r[8] * z;
    const depth = f / pose.cell - qz;
    const u = (this.width / 2 + (f * ((pose.x - this.width / 2) / pose.cell + qx)) / depth) | 0;
    const v = (this.height / 2 - (f * (-(pose.y - this.height / 2) / pose.cell + qy)) / depth) | 0;
    return u < 0 || v < 0 || u >= this.width || v >= this.height ? -1 : this.pixels[v * this.width + u];
  }

  /**
   * Nhãn màu tươi nằm quanh khung mà khung không ôm vào, đổi ra số ô. Khung đặt đúng thì gần như không còn; khung chỉ ôm
   * một mặt đang bị ngón tay che thì còn nguyên các mặt bên cạnh.
   */
  protected leftOver(pose: Pose, held: number): number {
    const { width, height, counts } = this, wide = width + 1, reach = AROUND * pose.cell;
    const clamp = (v: number, most: number) => Math.max(0, Math.min(most, Math.round(v)));
    const x0 = clamp(pose.x - reach, width), x1 = clamp(pose.x + reach, width), y0 = clamp(pose.y - reach, height) * wide, y1 = clamp(pose.y + reach, height) * wide;
    const all = counts[y1 + x1] - counts[y0 + x1] - counts[y1 + x0] + counts[y0 + x0];
    return Math.min(MOST_LEFT, Math.max(0, all - held) / (pose.cell * pose.cell));
  }

  /** Trọng tâm của đám nhãn màu tươi quanh chỗ này. Tâm khối luôn ở gần đó, dù đang cầm hướng nào. */
  gather({ x, y, cell }: Pose): { x: number; y: number } {
    const { width, height, counts } = this, wide = width + 1, step = cell / 2;
    const clamp = (v: number, most: number) => Math.max(0, Math.min(most, Math.round(v)));
    for (let round = 0; round < 4; round++) {
      let sum = 0, sx = 0, sy = 0;
      for (let i = -5; i < 5; i++) for (let j = -5; j < 5; j++) {
        const x0 = clamp(x + i * step, width), x1 = clamp(x + (i + 1) * step, width), y0 = clamp(y + j * step, height) * wide, y1 = clamp(y + (j + 1) * step, height) * wide;
        const n = counts[y1 + x1] - counts[y0 + x1] - counts[y1 + x0] + counts[y0 + x0];
        sum += n; sx += n * (i + 0.5); sy += n * (j + 0.5);
      }
      if (sum < cell * cell) break; // chưa tới một ô thì không nói lên điều gì
      x += (sx / sum) * step;
      y += (sy / sum) * step;
    }
    return { x, y };
  }

  /** Như `cost` nhưng chỉ xem tâm của từng nhãn: nhanh gấp mấy lần, đủ để loại những tư thế sai hẳn. */
  glance(pose: Pose, colors: readonly number[]): number {
    const { table, facing } = this;
    this.look(pose, pose.r, 0);
    let total = 0, weight = 0, held = 0;
    for (let face = 0; face < 6; face++) {
      if (facing[face] < MIN_FACING) continue;
      const w = trust(facing[face]);
      for (let i = face * 9; i < face * 9 + 9; i++) {
        const at = i * SAMPLES * 3, q = this.sample(pose, pose.r, POINTS[at], POINTS[at + 1], POINTS[at + 2]);
        total += w * (q < 0 ? OFF_FRAME : table[q * 6 + colors[i]]);
        if (q >= 0) held += this.vivid[q] * facing[face];
      }
      weight += 9 * w;
    }
    return weight ? (total + LEFT * this.leftOver(pose, held * pose.cell * pose.cell * NEARER) + UNSEEN * Math.max(0, ALL_SEEN - weight)) / ALL_SEEN + this.resized(pose.cell) : 1;
  }
  /** Bao nhiêu nhãn màu tươi khớp với ảnh. Nhãn trắng không tính: bàn, giấy và tường cũng trắng. */
  evidence(pose: Pose, colors: readonly number[]): { amount: number; kinds: number } {
    const { strict: table, facing } = this;
    this.look(pose, pose.r, 0);
    const kinds = new Set<number>();
    let amount = 0;
    for (let i = 0; i < 54; i++) {
      const toward = facing[(i / 9) | 0];
      if (!colors[i] || toward < MIN_FACING) continue;
      const at = i * SAMPLES * 3, q = this.sample(pose, pose.r, POINTS[at], POINTS[at + 1], POINTS[at + 2]);
      if (q < 0 || table[q * 6 + colors[i]] >= 0.35) continue;
      amount += trust(toward);
      kinds.add(colors[i]);
    }
    return { amount, kinds: kinds.size };
  }

  /**
   * Bao nhiêu cặp nhãn kề nhau, khác màu, đều khớp với ảnh. Càng nhiều thì cỡ khối càng chắc chắn: khung co lại hay phình
   * ra là nhãn rơi sang ô bên cạnh. Mặt một màu thì không có cặp nào, vì co lại vẫn khớp.
   */
  detail(pose: Pose, colors: readonly number[]): number {
    const { strict, facing } = this;
    this.look(pose, pose.r, 0);
    let pairs = 0;
    const fits = (i: number): boolean => {
      const at = i * SAMPLES * 3, q = this.sample(pose, pose.r, POINTS[at], POINTS[at + 1], POINTS[at + 2]);
      return q >= 0 && strict[q * 6 + colors[i]] < 0.35;
    };
    for (let face = 0; face < 6; face++) {
      if (facing[face] < CLEARLY_FACING) continue;
      for (let k = 0; k < 9; k++) {
        const i = face * 9 + k;
        if (!fits(i)) continue;
        if (k % 3 < 2 && colors[i] !== colors[i + 1] && fits(i + 1)) pairs++;
        if (k < 6 && colors[i] !== colors[i + 3] && fits(i + 3)) pairs++;
      }
    }
    return pairs;
  }

  /** Ảnh cho thấy rõ khối thật không phải thế này: nhãn có màu tươi khác, hoặc màu nhãn tràn hẳn ra ngoài khung. */
  mistaken(pose: Pose, colors: readonly number[]): boolean {
    return this.contradictions(pose, colors) > CONTRADICTED || this.spills(pose, colors);
  }
  /**
   * Khối thật to hơn khung: khung co vào giữa những mảng cùng màu nên nhãn nào cũng "khớp", nhưng ngay ngoài mép vẫn
   * còn đúng màu đó. Không tính nhãn trắng, và phải thấy ở hai màu trở lên: mặt bàn có thể trùng một màu nhãn.
   */
  private spills(pose: Pose, colors: readonly number[]): boolean {
    const { strict, facing } = this, kinds = new Set<number>();
    this.look(pose, pose.r, 0);
    let edges = 0, spilt = 0;
    for (let at = 0; at < RIM.length; at += 6) {
      const c = colors[RIM[at + 2]];
      if (!c || facing[RIM[at]] < CLEARLY_FACING || facing[RIM[at + 1]] > MIN_FACING) continue;
      edges++;
      const q = this.sample(pose, pose.r, RIM[at + 3], RIM[at + 4], RIM[at + 5]);
      if (q < 0 || strict[q * 6 + c] >= SAME_COLOR) continue;
      spilt++;
      kinds.add(c);
    }
    return kinds.size > 1 && spilt >= SPILT && spilt > SPILT_SHARE * edges;
  }
  /** Mặt này có quay về phía webcam đủ để đọc màu không. */
  shows(pose: Pose, face: number): boolean {
    this.look(pose, pose.r, 0);
    return this.facing[face] >= CLEARLY_FACING;
  }
  /** Quanh viền ngoài của khối, bao nhiêu phần vẫn còn màu nhãn, bất kể màu gì. Nhiều nghĩa là khung bỏ sót một phần khối. */
  overflow(pose: Pose): number {
    const { facing } = this;
    this.look(pose, pose.r, 0);
    let edges = 0, vivid = 0;
    for (let at = 0; at < RIM.length; at += 6) {
      if (facing[RIM[at]] < MIN_FACING || facing[RIM[at + 1]] > 0) continue;
      const q = this.sample(pose, pose.r, RIM[at + 3], RIM[at + 4], RIM[at + 5]);
      if (q < 0) continue;
      edges++;
      vivid += this.vivid[q];
    }
    return edges ? vivid / edges : 0;
  }
  /** Bao nhiêu nhãn mà ảnh cho thấy rõ là một màu tươi khác. Tay che hay loá không tạo ra màu tươi. */
  contradictions(pose: Pose, colors: readonly number[]): number {
    const { strict, facing } = this;
    this.look(pose, pose.r, 0);
    let n = 0;
    for (let i = 0; i < 54; i++) {
      if (facing[(i / 9) | 0] < CLEARLY_FACING) continue;
      const at = i * SAMPLES * 3, q = this.sample(pose, pose.r, POINTS[at], POINTS[at + 1], POINTS[at + 2]);
      if (q >= 0 && this.vivid[q] && strict[q * 6 + colors[i]] > 0.7) n++;
    }
    return n;
  }

  /** Phần màu nhãn ngay quanh mặt đang nhìn thẳng nhất. Nhiều nghĩa là cạnh đó còn mặt khác mà tư thế này bỏ sót. */
  crowding(pose: Pose): number {
    this.look(pose, pose.r, 0);
    const front = [0, 1, 2, 3, 4, 5].reduce((a, b) => (this.facing[b] > this.facing[a] ? b : a)), normal = NORMALS[front];
    const [a, b] = [0, 1, 2].filter((k) => !normal[k]);
    let vivid = 0, seen = 0;
    for (const [along, across] of [[a, b], [b, a]]) for (const side of [-2.5, -2, 2, 2.5]) for (const k of [-1, 0, 1]) {
      const p = [normal[0] * 1.5, normal[1] * 1.5, normal[2] * 1.5];
      p[along] = side;
      p[across] = k;
      const q = this.sample(pose, pose.r, p[0], p[1], p[2]);
      if (q < 0) continue;
      seen++;
      vivid += this.vivid[q];
    }
    return seen ? vivid / seen : 0;
  }

  /** Mức sai trung bình của lần gọi `cost` gần nhất. */
  protected misfit = 1;

  /**
   * Hàm này chạy hàng nghìn lần mỗi khung hình nên viết trải ra: phép chiếu được tính sẵn thành hệ số,
   * mỗi điểm chỉ còn vài phép nhân, và không tạo đối tượng nào.
   * `limit`: đã chắc là không dưới mức này thì dừng ngay, và trả về một số không nhỏ hơn `limit`.
   */
  cost(pose: Pose, colors: readonly number[], twist: Twist | null = null, limit = Infinity): number {
    const { table, facing, pixels, vivid, width, height } = this, still = pose.r;
    let moving = still, has: readonly boolean[] | null = null;
    this.look(pose, still, 0);
    if (twist) {
      const angle = (-Math.PI / 2) * twist.turns, [x, y, z] = twist.layer.axis;
      moving = multiply(still, rotation(x * angle, y * angle, z * angle));
      has = twist.layer.has;
      this.look(pose, moving, 6);
    }
    const f = FOCAL * height, far = f / pose.cell, midX = width / 2, midY = height / 2;
    const cx = (pose.x - midX) / pose.cell, cy = (pose.y - midY) / pose.cell;
    let total = 0, weight = 0, held = 0;
    for (let face = 0; face < 6; face++) {
      const moved = twist ? twist.layer.counts[face] : 0;
      weight += (9 - moved) * trust(facing[face]) + (moved ? moved * trust(facing[6 + face]) : 0);
    }
    this.misfit = 1;
    if (!weight) return 1;
    const gone = Math.max(0, this.expected - weight), base = VANISHED * gone + UNSEEN * Math.max(0, ALL_SEEN - weight - gone) + ALL_SEEN * this.resized(pose.cell);
    const most = limit * ALL_SEEN - base;
    for (let i = 0; i < 54; i++) {
      const turned = has !== null && has[i], toward = facing[(turned ? 6 : 0) + ((i / 9) | 0)];
      if (toward < MIN_FACING) continue;
      if (total >= most) return Math.max(limit, (total + base) / ALL_SEEN);
      const w = trust(toward), c = colors[i], r = turned ? moving : still;
      const r0 = r[0], r1 = r[1], r2 = r[2], r3 = r[3], r4 = r[4], r5 = r[5], r6 = r[6], r7 = r[7], r8 = r[8];
      let sum = 0, area = 0;
      for (let at = i * SAMPLES * 3, end = at + SAMPLES * 3; at < end; at += 3) {
        const x = POINTS[at], y = POINTS[at + 1], z = POINTS[at + 2], k = f / (far - (r6 * x + r7 * y + r8 * z));
        const u = (midX + k * (cx + r0 * x + r1 * y + r2 * z)) | 0, v = (midY + k * (cy - (r3 * x + r4 * y + r5 * z))) | 0;
        if (u < 0 || v < 0 || u >= width || v >= height) { sum += OFF_FRAME; continue; }
        const q = pixels[v * width + u];
        sum += table[q * 6 + c];
        if (vivid[q]) area += k * k;
      }
      total += (w * sum) / SAMPLES;
      held += (toward * area) / SAMPLES;
    }
    // Ngoài mép mà vẫn thấy đúng màu của nhãn sát mép thì khối thật to hơn, hoặc nằm lệch sang bên đó.
    for (let at = 0; at < RIM.length; at += 6) {
      const i = RIM[at + 2], turned = has !== null && has[i], from = turned ? 6 : 0, toward = facing[from + RIM[at]];
      if (toward < MIN_FACING || facing[from + RIM[at + 1]] > MIN_FACING) continue;
      const q = this.sample(pose, turned ? moving : still, RIM[at + 3], RIM[at + 4], RIM[at + 5]);
      if (q >= 0) total += trust(toward) * 0.6 * Math.max(0, 1 - 2 * table[q * 6 + colors[i]]); // nền lạ thì không phạt
    }
    this.misfit = total / weight;
    return (total + base + LEFT * this.leftOver(pose, held)) / ALL_SEEN;
  }

  /**
   * Như `cost`, nhưng cho mọi khối cùng lúc: out[nhãn * 6 + màu] là mức sai nếu nhãn đó mang màu đó. Cộng 54 số ứng với
   * màu của một khối và số trả về ở đây, rồi chia cho ALL_SEEN, thì ra đúng `cost` của khối ấy.
   */
  sheet(pose: Pose, out: Float64Array, twist: Twist | null = null): number {
    const { table, facing, pixels, vivid, width, height } = this, still = pose.r;
    let moving = still, has: readonly boolean[] | null = null, weight = 0, held = 0;
    this.look(pose, still, 0);
    if (twist) {
      const angle = (-Math.PI / 2) * twist.turns, [x, y, z] = twist.layer.axis;
      moving = multiply(still, rotation(x * angle, y * angle, z * angle));
      has = twist.layer.has;
      this.look(pose, moving, 6);
    }
    out.fill(0);
    const f = FOCAL * height, far = f / pose.cell, midX = width / 2, midY = height / 2, cx = (pose.x - midX) / pose.cell, cy = (pose.y - midY) / pose.cell;
    for (let i = 0; i < 54; i++) {
      const turned = has !== null && has[i], toward = facing[(turned ? 6 : 0) + ((i / 9) | 0)];
      if (toward < MIN_FACING) continue;
      const w = trust(toward) / SAMPLES, r = turned ? moving : still;
      weight += w * SAMPLES;
      for (let at = i * SAMPLES * 3, end = at + SAMPLES * 3; at < end; at += 3) {
        const x = POINTS[at], y = POINTS[at + 1], z = POINTS[at + 2], k = f / (far - (r[6] * x + r[7] * y + r[8] * z));
        const u = (midX + k * (cx + r[0] * x + r[1] * y + r[2] * z)) | 0, v = (midY + k * (cy - (r[3] * x + r[4] * y + r[5] * z))) | 0;
        if (u < 0 || v < 0 || u >= width || v >= height) { for (let c = 0; c < 6; c++) out[i * 6 + c] += w * OFF_FRAME; continue; }
        const q = pixels[v * width + u];
        for (let c = 0; c < 6; c++) out[i * 6 + c] += w * table[q * 6 + c];
        if (vivid[q]) held += (toward * k * k) / SAMPLES;
      }
    }
    for (let at = 0; at < RIM.length; at += 6) {
      const i = RIM[at + 2], turned = has !== null && has[i], from = turned ? 6 : 0, toward = facing[from + RIM[at]];
      if (toward < MIN_FACING || facing[from + RIM[at + 1]] > MIN_FACING) continue;
      const q = this.sample(pose, turned ? moving : still, RIM[at + 3], RIM[at + 4], RIM[at + 5]);
      if (q >= 0) for (let c = 0; c < 6; c++) out[i * 6 + c] += trust(toward) * 0.6 * Math.max(0, 1 - 2 * table[q * 6 + c]);
    }
    const gone = Math.max(0, this.expected - weight);
    return VANISHED * gone + UNSEEN * Math.max(0, ALL_SEEN - weight - gone) + ALL_SEEN * this.resized(pose.cell) + LEFT * this.leftOver(pose, held);
  }
  /** Dùng luôn khung hình mà bộ khớp kia đã nạp. */
  borrow(other: PoseFit): void {
    this.width = other.width;
    this.height = other.height;
    this.pixels = other.pixels;
    this.counts = other.counts;
  }

  /** Chỉnh tư thế (và góc của lớp đang xoay) từng chút một cho tới khi không khớp hơn được nữa. */
  refine(start: Pose, colors: readonly number[], startTwist: Twist | null = null, size = 1, levels = 4): Fit {
    let pose = start, twist = startTwist, cost = this.cost(start, colors, twist), misfit = this.misfit;
    const attempt = (next: Pose, nextTwist = twist): boolean => {
      const drift = DRIFT_COST * (next.r === start.r ? 0 : angleBetween(next.r, start.r)), c = this.cost(next, colors, nextTwist, cost - drift) + drift;
      if (c >= cost) return false;
      pose = next; twist = nextTwist; cost = c; misfit = this.misfit;
      return true;
    };
    for (let level = 0, step = size; level < levels; level++, step /= 2) for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const d of [step, -step]) {
        const angle = d * 0.12, shift = d * 0.25 * pose.cell, lever = 1.5 * angle * pose.cell;
        const spin = (x: number, y: number, z: number) => multiply(rotation(x, y, z), pose.r);
        if (twist) moved = attempt(pose, { layer: twist.layer, turns: twist.turns + d * 0.16 }) || moved;
        moved = attempt({ ...pose, x: pose.x + shift }) || moved;
        moved = attempt({ ...pose, y: pose.y + shift }) || moved;
        moved = attempt({ ...pose, cell: pose.cell * (1 + d * 0.06) }) || moved;
        moved = attempt({ ...pose, r: spin(0, 0, angle) }) || moved;
        moved = attempt({ ...pose, r: spin(angle, 0, 0) }) || moved;
        moved = attempt({ ...pose, r: spin(0, angle, 0) }) || moved;
        // Xoay quanh mặt trước thay vì tâm khối: hai kiểu chuyển động này hay bù trừ nhau.
        moved = attempt({ ...pose, r: spin(angle, 0, 0), y: pose.y - lever }) || moved;
        moved = attempt({ ...pose, r: spin(0, angle, 0), x: pose.x - lever }) || moved;
      }
      if (!moved) break;
    }
    return { pose, twist, misfit, cost };
  }
}
