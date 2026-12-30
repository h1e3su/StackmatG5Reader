/** Vẽ khối Rubik bằng SVG: nhìn từ trên (OLL/PLL/VLS), phối cảnh (F2L), lưới trải phẳng (scramble). */
import { FACELETS, FR_SLOT, LOWER, type CubeState, type Facelet, type FaceName, type Vec } from "../models/cube/cube";
import type { CfopCase } from "../models/CfopModel";
import { esc } from "./html";

type Palette = Readonly<Record<FaceName, string>>;
/** Scramble: trắng trên, xanh lá trước. */
const WCA: Palette = { U: "#FFFFFF", R: "#C8102E", F: "#009B48", D: "#FFD500", L: "#FF6A13", B: "#0051BA" };
/** Học CFOP: vàng trên, xanh lá trước. */
const LEARN: Palette = { U: "#FFD500", R: "#FF6A13", F: "#009B48", D: "#FFFFFF", L: "#C8102E", B: "#0051BA" };
const BODY = "#13191C";
const HIDDEN = "#58656C";
export { BODY as BODY_COLOR, HIDDEN as HIDDEN_COLOR };
/** Màu và tên màu theo số của mặt, thứ tự U R F D L B. */
export const FACE_COLORS: readonly string[] = [WCA.U, WCA.R, WCA.F, WCA.D, WCA.L, WCA.B];
export const COLOR_NAMES: readonly string[] = ["trắng", "đỏ", "xanh lá", "vàng", "cam", "xanh dương"];
const faceOf = (sticker: number): FaceName => "URFDLB"[Math.floor(sticker / 9)] as FaceName;
const round = (v: number): number => Math.round(v * 100) / 100;

const svg = (viewBox: string, label: string, body: string, className = ""): string =>
  `<svg class="cube ${className}" viewBox="${viewBox}" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>${body}</svg>`;

// ---------- Nhìn từ trên ----------
type TopMode = "OLL" | "PLL" | "VLS" | "FULL";
const CELL = 23, GAP = 2.5, ORIGIN = 13, BAR = 6.5, EDGE = 4;
const offset = (i: number): number => ORIGIN + i * (CELL + GAP);
const middle = (i: number): [number, number] => [offset(i % 3) + CELL / 2, offset(Math.floor(i / 3)) + CELL / 2];

/** Mũi tên chỉ nơi mỗi mảnh cần tới; hai mảnh đổi chỗ nhau dùng một mũi tên hai đầu. */
function arrows(state: CubeState): string {
  const CUT = 3.5, HEAD = 7, HALF = 3.6;
  const tip = (x: number, y: number, dx: number, dy: number): string => {
    const bx = x - dx * HEAD, by = y - dy * HEAD;
    return `<path d="M${round(x)} ${round(y)}L${round(bx - dy * HALF)} ${round(by + dx * HALF)}L${round(bx + dy * HALF)} ${round(by - dx * HALF)}Z"/>`;
  };
  let out = "";
  for (let i = 0; i < 9; i++) {
    const home = state[i];
    const swap = state[home] === i;
    if (home === i || (swap && home < i)) continue;
    const [x1, y1] = middle(i), [x2, y2] = middle(home);
    const length = Math.hypot(x2 - x1, y2 - y1), dx = (x2 - x1) / length, dy = (y2 - y1) / length;
    const from = CUT + (swap ? HEAD : 0), to = CUT + HEAD;
    out += `<path d="M${round(x1 + dx * from)} ${round(y1 + dy * from)}L${round(x2 - dx * to)} ${round(y2 - dy * to)}" stroke="${BODY}" stroke-width="2.4"/>`;
    out += tip(x2 - dx * CUT, y2 - dy * CUT, dx, dy);
    if (swap) out += tip(x1 + dx * CUT, y1 + dy * CUT, -dx, -dy);
  }
  return `<g fill="${BODY}">${out}</g>`;
}
function topView(state: CubeState, mode: TopMode, label: string): string {
  // OLL chỉ quan tâm nhãn vàng; VLS thêm cặp F2L đang chờ vào slot.
  const shown = (i: number): boolean => (mode !== "OLL" && mode !== "VLS") || faceOf(state[i]) === "U" ||
    (mode === "VLS" && FR_SLOT.includes(state[i]));
  const color = (i: number): string => (shown(i) ? LEARN[faceOf(state[i])] : HIDDEN);
  let out = `<rect width="100" height="100" rx="9" fill="${BODY}"/>`;
  for (let i = 0; i < 9; i++)
    out += `<rect x="${offset(i % 3)}" y="${offset(Math.floor(i / 3))}" width="${CELL}" height="${CELL}" rx="3" fill="${color(i)}"/>`;
  for (let k = 0; k < 3; k++) {
    const far = 100 - EDGE - BAR;
    const bars: [sticker: number, x: number, y: number, w: number, h: number][] = [
      [47 - k, offset(k), EDGE, CELL, BAR], // B
      [18 + k, offset(k), far, CELL, BAR], // F
      [36 + k, EDGE, offset(k), BAR, CELL], // L
      [11 - k, far, offset(k), BAR, CELL], // R
    ];
    for (const [i, x, y, w, h] of bars)
      if (shown(i)) out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${color(i)}"/>`;
  }
  return svg("0 0 100 100", label, out + (mode === "PLL" ? arrows(state) : ""));
}

// ---------- Phối cảnh ----------
const YAW = (36 * Math.PI) / 180, PITCH = (31 * Math.PI) / 180;
const project = ([x, y, z]: Vec): string => {
  const depth = x * Math.sin(YAW) + z * Math.cos(YAW);
  return `${round(x * Math.cos(YAW) - z * Math.sin(YAW))} ${round(-y * Math.cos(PITCH) + depth * Math.sin(PITCH))}`;
};
function quad(f: Facelet, half: number): string {
  const [a, b] = [0, 1, 2].filter((k) => !f.normal[k]);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([da, db]) => {
    const p = f.pos.map((v, k) => v + f.normal[k] * 0.5) as [number, number, number];
    p[a] += da * half;
    p[b] += db * half;
    return project(p);
  });
  return `M${corners.join("L")}Z`;
}
function solidView(state: CubeState, visible: (sticker: number) => boolean, label: string): string {
  let body = "", stickers = "";
  FACELETS.forEach((f, i) => {
    if (f.face !== "U" && f.face !== "R" && f.face !== "F") return;
    body += `<path d="${quad(f, 0.52)}"/>`;
    stickers += `<path d="${quad(f, 0.41)}" fill="${visible(state[i]) ? LEARN[faceOf(state[i])] : HIDDEN}"/>`;
  });
  return svg("-2.2 -2.45 4.4 4.9", label,
    `<g fill="${BODY}" stroke="${BODY}" stroke-width=".12" stroke-linejoin="round">${body}</g>${stickers}`, "solid");
}

const inLower = (sticker: number): boolean => LOWER.includes(sticker);
/** label rỗng khi tên hình đã có ngay bên cạnh. */
export function caseSvg(c: CfopCase, label = c.name): string {
  if (c.type === "VLS") return topView(c.state, "VLS", label);
  if (c.type === "OLL" || c.type === "PLL") return topView(c.state, c.set === "OWN" ? "FULL" : c.type, label);
  return solidView(c.state, c.type === "F2L" ? inLower : () => true, label);
}
/** Hình lớn ở phần chi tiết. VLS có thêm hình phối cảnh để thấy slot còn trống. */
export const heroSvg = (c: CfopCase): string =>
  caseSvg(c) + (c.type === "VLS" ? solidView(c.state, (s) => inLower(s) || faceOf(s) === "U", "") : "");

// ---------- Lưới trải phẳng ----------
/** Vị trí của từng mặt trong lưới, tính bằng số mặt. */
export const NET: Readonly<Record<FaceName, [number, number]>> = { U: [1, 0], L: [0, 1], F: [1, 1], R: [2, 1], B: [3, 1], D: [1, 2] };
export function netSvg(state: CubeState): string {
  const out = FACELETS.map((f, i) => {
    const [fx, fy] = NET[f.face], k = i % 9;
    const x = fx * 33 + (k % 3) * 10, y = fy * 33 + Math.floor(k / 3) * 10;
    return `<rect x="${x + 0.5}" y="${y + 0.5}" width="9" height="9" rx="1.6" fill="${WCA[faceOf(state[i])]}" stroke="${BODY}" stroke-width=".9"/>`;
  });
  return svg("-1 -1 131 98", "Hình khối Rubik sau khi scramble", out.join(""), "net");
}
