// Giao diện riêng của đồng hồ: giá trị mặc định, dọn dữ liệu lạ và chọn màu chữ đọc được trên nền.
import type { Backdrop, DigitFont, Look, TextFont } from "./types";

export const DEFAULT_LOOK: Readonly<Look> = {
  backdrop: "theme", color: "#1F3A5F", image: "", imageLight: 0, dim: 30,
  digitFont: "lcd", fontName: "", textFont: "mono", digits: "", screen: "", body: "", text: "",
};
export const DIGIT_FONTS: readonly DigitFont[] = ["lcd", "sans", "mono", "serif", "din", "custom"];
export const TEXT_FONTS: readonly TextFont[] = ["mono", "sans", "serif", "din"];
const BACKDROPS: readonly Backdrop[] = ["theme", "color", "image"];
export const MAX_DIM = 80;
/** Ảnh nằm chung chỗ lưu với kết quả (khoảng 5 triệu ký tự), nên phải giữ nhỏ. */
export const MAX_IMAGE_CHARS = 1_200_000;

const pick = <T>(list: readonly T[], v: unknown, otherwise: T): T => list.find((x) => x === v) ?? otherwise;
const between = (v: unknown, max: number, otherwise: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : otherwise;
const color = (v: unknown, otherwise = ""): string => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : otherwise);
const image = (v: unknown): string =>
  typeof v === "string" && v.length <= MAX_IMAGE_CHARS && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(v) ? v : "";
/** Tên font được ghép vào CSS nên chỉ giữ chữ, số và vài dấu thường gặp. */
export const cleanFontName = (v: unknown): string =>
  typeof v === "string" ? v.replace(/[^\p{L}\p{M}\p{N} ._-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) : "";

export function cleanLook(raw: Readonly<Record<string, unknown>>): Look {
  const d = DEFAULT_LOOK, picture = image(raw.image);
  const backdrop = pick(BACKDROPS, raw.backdrop, d.backdrop);
  return {
    backdrop: backdrop === "image" && !picture ? "theme" : backdrop,
    color: color(raw.color, d.color),
    image: picture,
    imageLight: between(raw.imageLight, 1, d.imageLight),
    dim: between(raw.dim, MAX_DIM, d.dim),
    digitFont: pick(DIGIT_FONTS, raw.digitFont, d.digitFont),
    fontName: cleanFontName(raw.fontName),
    textFont: pick(TEXT_FONTS, raw.textFont, d.textFont),
    digits: color(raw.digits), screen: color(raw.screen), body: color(raw.body), text: color(raw.text),
  };
}

/** Độ sáng tương đối theo WCAG, 0 là đen, 1 là trắng. Kênh màu tính từ 0 tới 255. */
export function luminance(r: number, g: number, b: number): number {
  const linear = (c: number): number => (c <= 10.31 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
const lightOf = (hex: string): number =>
  luminance(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]));
/** Chữ đen và chữ trắng tương phản ngang nhau ở độ sáng 0,18. */
const inkOn = (light: number): string => (light > 0.18 ? "#12181B" : "#FFFFFF");

/** Màu scramble và chữ gợi ý. Rỗng: theo giao diện sáng tối. */
export function stageInk(look: Look): string {
  if (look.text) return look.text;
  if (look.backdrop === "color") return inkOn(lightOf(look.color));
  if (look.backdrop === "image" && look.image) return inkOn(look.imageLight * (1 - look.dim / 100) ** 2.2);
  return "";
}
/** Màu số trên màn hình đồng hồ. Rỗng: theo giao diện sáng tối. */
export const digitInk = (look: Look): string => look.digits || (look.screen && inkOn(lightOf(look.screen)));
