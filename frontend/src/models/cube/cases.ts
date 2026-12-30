/**
 * 119 hình CFOP. Mỗi công thức vừa định nghĩa hình (nghịch đảo của nó tạo ra hình),
 * vừa là công thức gợi ý. tests/cube.test.ts kiểm tra đủ 41/57/21 hình, không trùng.
 */
export type StandardSet = "F2L" | "OLL" | "PLL";
export interface CaseSeed {
  id: string;
  set: StandardSet;
  name: string;
  group: string;
  alg: string;
}

const F2L: readonly string[] = [
  "U R U' R'", "U' F' U F", "F' U' F", "R U R'",
  "U' R U R' U2 R U' R'", "U F' U' F U2 F' U F",
  "U' R U2 R' U2 R U' R'", "U F' U2 F U2 F' U F",
  "U' R U' R' U F' U' F", "U' R U R' U R U R'",
  "U' R U2 R' U F' U' F", "R U' R' U R U' R' U2 R U' R'",
  "U F' U F U' F' U' F", "U' R U' R' U R U R'",
  "R U R' U2 R U' R' U R U' R'", "R U' R' U2 F' U' F",
  "R U2 R' U' R U R'", "F' U2 F U F' U' F",
  "U R U2 R' U R U' R'", "U' F' U2 F U' F' U F",
  "U2 R U R' U R U' R'", "F' U F U2 F' U' F",
  "U R U' R' U' R U' R' U R U' R'", "F U R U' R' F' R U' R'",
  "U' R' F R F' R U R'", "U R U' R' U' F' U F",
  "R U' R' U R U' R'", "R U R' U' F R' F' R",
  "R' F R F' U R U' R'", "R U R' U' R U R'",
  "U' R' F R F' R U' R'", "U R U' R' U R U' R' U R U' R'",
  "U' R U' R' U2 R U' R'", "U R U R' U2 R U R'",
  "U' R U R' U F' U' F", "U F' U' F U' R U R'",
  "R' F R F' R U' R' U R U' R' U2 R U' R'", "R U' R' U' R U R' U2 R U' R'",
  "R U' R' U R U2 R' U R U' R'", "R U' R' F R U R' U' F' R U' R'",
  "R U' R' r U' r' U2 r U r'",
];
const OLL: readonly string[] = [
  "R U2 R2 F R F' U2 R' F R F'", "F R U R' U' F' f R U R' U' f'",
  "f R U R' U' f' U' F R U R' U' F'", "f R U R' U' f' U F R U R' U' F'",
  "r' U2 R U R' U r", "r U2 R' U' R U' r'",
  "r U R' U R U2 r'", "r' U' R U' R' U2 r",
  "R U R' U' R' F R2 U R' U' F'", "R U R' U R' F R F' R U2 R'",
  "r U R' U R' F R F' R U2 r'", "M' R' U' R U' R' U2 R U' R r'",
  "F U R U' R2 F' R U R U' R'", "R' F R U R' F' R F U' F'",
  "r' U' r R' U' R U r' U r", "r U r' R U R' U' r U' r'",
  "F R' F' R2 r' U R U' R' U' M'", "r U R' U R U2 r2 U' R U' R' U2 r",
  "r' R U R U R' U' M' R' F R F'", "r U R' U' M2 U R U' R' U' M'",
  "R U2 R' U' R U R' U' R U' R'", "R U2 R2 U' R2 U' R2 U2 R",
  "R2 D' R U2 R' D R U2 R", "r U R' U' r' F R F'",
  "F' r U R' U' r' F R", "R U2 R' U' R U' R'",
  "R U R' U R U2 R'", "r U R' U' r' R U R U' R'",
  "R U R' U' R U' R' F' U' F R U R'", "F R' F R2 U' R' U' R U R' F2",
  "R' U' F U R U' R' F' R", "L U F' U' L' U L F L'",
  "R U R' U' R' F R F'", "R U R2 U' R' F R U R U' F'",
  "R U2 R2 F R F' R U2 R'", "L' U' L U' L' U L U L F' L' F",
  "F R' F' R U R U' R'", "R U R' U R U' R' U' R' F R F'",
  "L F' L' U' L U F U' L'", "R' F R U R' U' F' U R",
  "R U R' U R U2 R' F R U R' U' F'", "R' U' R U' R' U2 R F R U R' U' F'",
  "R' U' F' U F R", "f R U R' U' f'",
  "F R U R' U' F'", "R' U' R' F R F' U R",
  "R' U' R' F R F' R' F R F' U R", "F R U R' U' R U R' U' F'",
  "r U' r2 U r2 U r2 U' r", "r' U r2 U' r2 U' r2 U r'",
  "f R U R' U' R U R' U' f'", "R' U' R U' R' U F' U F R",
  "r' U' R U' R' U R U' R' U2 r", "r U R' U R U' R' U R U2 r'",
  "R U2 R2 U' R U' R' U2 F R F'", "r U r' U R U' R' U R U' R' r U' r'",
  "R U R' U' M' U R U' r'",
];
const PLL: Readonly<Record<string, string>> = {
  Aa: "x R' U R' D2 R U' R' D2 R2 x'",
  Ab: "x R2 D2 R U R' D2 R U' R x'",
  E: "x' R U' R' D R U R' D' R U R' D R U' R' D' x",
  F: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",
  Ga: "R2 U R' U R' U' R U' R2 D U' R' U R D'",
  Gb: "R' U' R U D' R2 U R' U R U' R U' R2 D",
  Gc: "R2 U' R U' R U R' U R2 D' U R U' R' D",
  Gd: "R U R' U' D R2 U' R U' R' U R' U R2 D'",
  H: "M2 U M2 U2 M2 U M2",
  Ja: "x R2 F R F' R U2 r' U r U2 x'",
  Jb: "R U R' F' R U R' U' R' F R2 U' R'",
  Na: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'",
  Nb: "R' U R U' R' F' U' F R U R' F R' F' R U' R",
  Ra: "R U' R' U' R U R D R' U' R D' R' U2 R'",
  Rb: "R2 F R U R U' R' F' R U2 R' U2 R",
  T: "R U R' U' R' F R2 U' R' U' R U R' F'",
  Ua: "M2 U M U2 M' U M2",
  Ub: "M2 U' M U2 M' U' M2",
  V: "R' U R' U' y R' F' R2 U' R' U R' F R F",
  Y: "F R U' R' U' R U R' F' R U R' U' R' F R F'",
  Z: "M2 U M2 U M' U2 M2 U2 M'",
};
const F2L_GROUPS: readonly [string, number, number][] = [
  ["Góc và cạnh đều ở tầng trên", 1, 24],
  ["Góc nằm trong slot", 25, 30],
  ["Cạnh nằm trong slot", 31, 36],
  ["Cả hai nằm trong slot", 37, 41],
];
const OLL_GROUPS: readonly [string, number[]][] = [
  ["Dấu chấm", [1, 2, 3, 4, 17, 18, 19, 20]],
  ["Đã có chữ thập", [21, 22, 23, 24, 25, 26, 27]],
  ["Hình vuông", [5, 6]],
  ["Tia chớp nhỏ", [7, 8, 11, 12]],
  ["Hình cá", [9, 10, 35, 37]],
  ["Quân mã", [13, 14, 15, 16]],
  ["Đủ góc", [28, 57]],
  ["Hình lệch", [29, 30, 41, 42]],
  ["Chữ P", [31, 32, 43, 44]],
  ["Chữ T", [33, 45]],
  ["Chữ C", [34, 46]],
  ["Chữ W", [36, 38]],
  ["Tia chớp lớn", [39, 40]],
  ["Chữ L nhỏ", [47, 48, 49, 50, 53, 54]],
  ["Đường thẳng", [51, 52, 55, 56]],
];
const PLL_GROUPS: readonly [string, string[]][] = [
  ["Chỉ hoán vị cạnh", ["Ua", "Ub", "H", "Z"]],
  ["Chỉ hoán vị góc", ["Aa", "Ab", "E"]],
  ["Đổi hai góc kề", ["T", "F", "Ja", "Jb", "Ra", "Rb"]],
  ["Đổi hai góc chéo", ["Y", "V", "Na", "Nb"]],
  ["Nhóm G", ["Ga", "Gb", "Gc", "Gd"]],
];

const seed = (set: StandardSet, n: number | string, group: string, alg: string): CaseSeed =>
  ({ id: `${set}-${n}`, set, name: `${set} ${n}`, group, alg });

export const CASE_SEEDS: readonly CaseSeed[] = [
  ...F2L_GROUPS.flatMap(([group, from, to]) =>
    F2L.slice(from - 1, to).map((alg, i) => seed("F2L", from + i, group, alg))),
  ...OLL_GROUPS.flatMap(([group, numbers]) => numbers.map((n) => seed("OLL", n, group, OLL[n - 1]))),
  ...PLL_GROUPS.flatMap(([group, names]) => names.map((n) => seed("PLL", n, group, PLL[n]))),
];
