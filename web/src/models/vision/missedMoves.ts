/**
 * Từ trạng thái đang nhớ, phải xoay những bước nào mới ra được những nhãn đang thấy?
 *
 * Sáu bước là hơn bảy triệu trạng thái, xét từng cái thì không kịp. Nên chẻ đôi: ba bước đầu và ba bước cuối, mỗi nửa
 * chỉ khoảng 3500 cách. Với mỗi nửa cuối, những nhãn đọc chắc nhất cho biết ngay nửa đầu nào còn hợp lý, 32 cách mỗi phép tính.
 */
import type { Move } from "../cube/algorithm";
import { applyMoves, solvedState } from "../cube/cube";

interface Half {
  /** Nhãn thứ i lấy màu của nhãn from[i] trước khi xoay. */
  from: Uint8Array;
  moves: readonly Move[];
}
export interface Explanation {
  moves: readonly Move[];
  /** Nhãn thứ i lấy màu của nhãn from[i] ở trạng thái đang nhớ; hai lời giải thích cùng trạng thái thì giống hệt nhau. */
  from: Uint8Array;
  /** Tổng mức sai trên các nhãn thấy được, và lời giải thích khác tốt nhất thì sai hơn bao nhiêu. */
  cost: number;
  lead: number;
}

const TURNS: readonly Move[] = [..."URFDLB"].flatMap((base) => [1, 2, 3].map((n) => ({ base, n })));
const FROM = TURNS.map((m) => Uint8Array.from(applyMoves(solvedState(), [m])));
const keyOf = (from: Uint8Array): string => String.fromCharCode(...from);
/** Mọi trạng thái trong vòng ba bước lớp ngoài, ít bước đứng trước. */
const HALVES: readonly Half[] = (() => {
  const list: Half[] = [{ from: Uint8Array.from(solvedState()), moves: [] }], known = new Set([keyOf(list[0].from)]);
  for (let next = 0; next < list.length && list[next].moves.length < 3; next++) for (const [t, move] of TURNS.entries()) {
    const from = FROM[t].map((k) => list[next].from[k]), key = keyOf(from);
    if (known.has(key)) continue; // R L và L R là một
    known.add(key);
    list.push({ from, moves: [...list[next].moves, move] });
  }
  return list;
})();
const WORDS = Math.ceil(HALVES.length / 32);

/** Nhãn đọc chắc: màu tốt nhất hơn màu thứ nhì chừng này. Cần ít nhất và chỉ dùng tối đa từng này nhãn; được sai một nhãn. */
const SURE = 0.3, FEWEST = 8, MOST = 13;
/** Mỗi bước phải xoay thêm bị tính chừng này: ít bước hơn thì đáng tin hơn. */
const PER_MOVE = 0.15;
/** Còn quá nhiều cách hợp lý thì ảnh chưa đủ rõ để nói gì. */
const TOO_MANY = 30_000;
/** Kém cách tốt nhất hơn chừng này thì khỏi giữ lại để so. */
const FAR_BEHIND = 2;

export class MissedMoves {
  /** has[(nhãn * 6 + màu) * WORDS ...]: tập các nửa đầu khiến nhãn đó mang màu đó. */
  private readonly has = new Int32Array(54 * 6 * WORDS);
  private colors: readonly number[] = [];

  /** colors: màu 54 nhãn ở trạng thái đang nhớ. */
  private prepare(colors: readonly number[]): void {
    if (colors.length === this.colors.length && colors.every((c, i) => c === this.colors[i])) return;
    this.colors = [...colors];
    this.has.fill(0);
    HALVES.forEach(({ from }, n) => {
      for (let i = 0; i < 54; i++) this.has[(i * 6 + colors[from[i]]) * WORDS + (n >> 5)] |= 1 << (n & 31);
    });
  }

  /** Đã biết chắc khối lúc trước và khối bây giờ (màu 54 nhãn, cùng một cách gọi tên mặt): các bước ở giữa, null nếu xa hơn sáu bước. */
  between(colors: readonly number[], now: readonly number[]): readonly Move[] | null {
    const found = this.explain(colors, Float64Array.from({ length: 54 * 6 }, (_, k) => (now[(k / 6) | 0] === k % 6 ? 0 : 1)));
    return found && found.from.every((k, i) => colors[k] === now[i]) ? found.moves : null;
  }

  /** reads[nhãn * 6 + màu]: nhãn đó mang màu đó thì sai bao nhiêu; toàn 0 là không thấy. null nếu ảnh chưa đủ rõ hoặc không có cách nào. */
  explain(colors: readonly number[], reads: Float64Array): Explanation | null {
    this.prepare(colors);
    const shown: number[] = [], sure: { i: number; c: number; gap: number }[] = [];
    for (let i = 0; i < 54; i++) {
      if (i % 9 === 4) continue;
      let c = 0, least = Infinity, second = Infinity, most = 0;
      for (let k = 0; k < 6; k++) {
        const v = reads[i * 6 + k];
        if (v < least) { second = least; least = v; c = k; } else if (v < second) second = v;
        if (v > most) most = v;
      }
      if (!most) continue;
      shown.push(i);
      if (second - least > SURE) sure.push({ i, c, gap: second - least });
    }
    if (sure.length < FEWEST) return null;
    sure.sort((a, b) => b.gap - a.gap).splice(MOST);

    const { has } = this, rows = new Int32Array(sure.length), found = new Map<string, Explanation>();
    let tried = 0, least = Infinity;
    for (const last of HALVES) {
      for (let s = 0; s < sure.length; s++) rows[s] = (last.from[sure[s].i] * 6 + sure[s].c) * WORDS;
      for (let w = 0; w < WORDS; w++) {
        // once, twice: những nửa đầu đã trái với một, và với từ hai nhãn đọc chắc trở lên.
        let once = 0, twice = 0;
        for (let s = 0; s < rows.length && twice !== -1; s++) {
          const wrong = ~has[rows[s] + w];
          twice |= once & wrong;
          once |= wrong;
        }
        for (let left = ~twice; left; left &= left - 1) {
          const n = w * 32 + (31 - Math.clz32(left & -left));
          if (n >= HALVES.length) break;
          if (++tried > TOO_MANY) return null;
          const first = HALVES[n], most = least + FAR_BEHIND;
          let cost = PER_MOVE * (first.moves.length + last.moves.length);
          for (let k = 0; k < shown.length && cost < most; k++) cost += reads[shown[k] * 6 + colors[first.from[last.from[shown[k]]]]];
          if (cost >= most) continue;
          least = Math.min(least, cost);
          const from = last.from.map((k) => first.from[k]), key = keyOf(from), before = found.get(key);
          if (!before || cost < before.cost) found.set(key, { moves: [...first.moves, ...last.moves], from, cost, lead: 0 });
        }
      }
    }
    if (!found.size) return null;
    const [best, next] = [...found.values()].sort((a, b) => a.cost - b.cost);
    // Cách nào trái với hai nhãn đọc chắc thì đã bị loại từ đầu, nên cũng kém hơn ít nhất chừng đó.
    const [a, b] = sure.slice(-2);
    return { ...best, lead: Math.min(a.gap + b.gap, next ? next.cost - best.cost : Infinity) };
  }
}
/** `later` chính là `earlier`, hoặc là `earlier` cộng thêm một bước. */
export const follows = (earlier: Uint8Array, later: Uint8Array): boolean => {
  const key = keyOf(later);
  return keyOf(earlier) === key || FROM.some((turn) => keyOf(turn.map((k) => earlier[k])) === key);
};
