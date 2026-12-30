/**
 * Sinh 216 hình VLS (Valk Last Slot) cho slot trước-phải, cặp được chèn bằng R U' R'.
 *
 * Sau khi chèn, tầng trên có thể ở bất kỳ kiểu hướng nào: 3³ kiểu góc × 2³ kiểu cạnh = 216.
 * Mỗi kiểu là một hình OLL ở một góc xoay U (hoặc đã vàng hết), nên lấy OLL rồi lùi bước chèn.
 */
import { invert, movesText, parseAlg, type Move } from "./algorithm";
import { CASE_SEEDS } from "./cases";
import { applyMoves, classifyLastSlot, solvedState, TAKE_OUT_PAIR, type CubeState } from "./cube";

export interface VlsCase {
  /** Suy ra từ hình, không phụ thuộc thứ tự hiển thị, nên dữ liệu đã lưu không bị lệch. */
  id: string;
  name: string;
  group: string;
  key: string;
  state: CubeState;
  setup: string;
}

/** Ba cạnh và ba góc nhìn thấy trên hình; cặp F2L chiếm cạnh trước và góc trước-trái. */
const EDGES: readonly [sticker: number, name: string][] = [[3, "trái"], [1, "sau"], [5, "phải"]];
/** Nhãn trên mặt U rồi hai nhãn bên, theo chiều kim đồng hồ. */
const CORNERS: readonly (readonly number[])[] = [[0, 36, 47], [2, 45, 11], [8, 9, 20]];

const GROUP_NAMES: Readonly<Record<number, string>> = {
  3: "Đủ 3 cạnh vàng (Winter Variation)",
  0: "Không có cạnh vàng",
};

function describe(state: CubeState) {
  const yellow = (i: number): boolean => state[i] < 9;
  const edges = EDGES.filter(([i]) => yellow(i)).map(([, name]) => name);
  const twists = CORNERS.map((c) => c.findIndex(yellow));
  return {
    id: `VLS-${EDGES.map(([i]) => (yellow(i) ? 1 : 0)).join("")}-${twists.join("")}`,
    group: GROUP_NAMES[edges.length] ?? `Cạnh vàng: ${edges.join(", ")}`,
    edgeCount: edges.length,
    cornerCount: twists.filter((t) => t === 0).length,
  };
}

function generate(): VlsCase[] {
  const found = new Map<string, Omit<VlsCase, "name"> & { edgeCount: number; cornerCount: number }>();
  const tops: Move[][] = [[], ...CASE_SEEDS.filter((c) => c.set === "OLL").map((c) => invert(parseAlg(c.alg).moves))];
  for (const top of tops) for (let n = 0; n < 4; n++) {
    const setup: Move[] = [...top, ...(n ? [{ base: "U", n }] : []), ...TAKE_OUT_PAIR];
    const c = classifyLastSlot(applyMoves(solvedState(), setup));
    if (!c) throw new Error("Hình VLS sinh ra không hợp lệ");
    if (!found.has(c.key)) found.set(c.key, { ...describe(c.state), key: c.key, state: c.state, setup: movesText(setup) });
  }
  return [...found.values()]
    .sort((a, b) => b.edgeCount - a.edgeCount || a.group.localeCompare(b.group, "vi") ||
      b.cornerCount - a.cornerCount || a.id.localeCompare(b.id))
    .map(({ id, group, key, state, setup }, i) => ({ id, name: `VLS ${i + 1}`, group, key, state, setup }));
}
export const VLS_CASES: readonly VlsCase[] = generate();
/** Hình chỉ cần chèn cặp vào là mặt trên đã vàng hết, nên thật ra là F2L 1 bình thường. */
export const VLS_PLAIN_INSERT = VLS_CASES.find((c) => c.setup === movesText(TAKE_OUT_PAIR))!.id;
