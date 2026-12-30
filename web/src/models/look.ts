// Giao diện do người dùng chọn: giá trị mặc định, dọn dữ liệu lạ và chọn màu chữ đọc được trên nền.
import type { Backdrop, DigitFont, Look, TextFont, ThemeId } from "./types";

/** Màu của từng theme nằm ở src/themes.css. */
export const THEMES: readonly (readonly [ThemeId, string])[] = [
  ["auto", "Theo máy"], ["light", "Xám sáng"], ["dark", "Xám tối"],
  ["night", "Đèn đêm"], ["ocean", "Đại dương"], ["forest", "Rừng thông"],
  ["sunset", "Hoàng hôn"], ["neon", "Neon"], ["coffee", "Cà phê"],
  ["sky", "Trời xanh"], ["mint", "Bạc hà"], ["sakura", "Hoa anh đào"],
  ["paper", "Giấy"], ["contrast", "Tương phản cao"],
];
export const GRADIENTS: readonly (readonly [string, string])[] = [
  ["#10233F", "#2F6690"], ["#2B1055", "#7B3FA0"], ["#3D0C2E", "#B23A48"], ["#0B3D2E", "#2A7354"],
  ["#1F1C2C", "#5E5A78"], ["#FFE3B3", "#FFB48A"], ["#D9F2E6", "#A8D8EA"], ["#FAD4E4", "#CDB9F0"],
];
export const DEFAULT_LOOK: Readonly<Look> = {
  theme: "auto", backdrop: "theme", color: "#1F3A5F", color2: "#7B3FA0", image: "", animation: "", imageLight: 0, dim: 30, blur: 0,
  webFont: "sans", digitFont: "lcd", fontName: "", textFont: "mono", accent: "", digits: "", text: "",
};
export const DIGIT_FONTS: readonly DigitFont[] = ["lcd", "sans", "mono", "serif", "din", "custom"];
export const TEXT_FONTS: readonly TextFont[] = ["mono", "sans", "serif", "din"];
export const WEB_FONTS: readonly TextFont[] = ["sans", "serif", "din", "mono"];
const BACKDROPS: readonly Backdrop[] = ["theme", "color", "gradient", "image"];
export const MAX_DIM = 80;
export const MAX_BLUR = 24;
/** Ảnh nằm chung chỗ lưu với kết quả (khoảng 5 triệu ký tự), nên phải giữ nhỏ. */
export const MAX_IMAGE_CHARS = 1_200_000;
/** Ảnh động nặng hơn mức này thì trình duyệt giải mã không kịp và ngốn nhiều bộ nhớ. */
export const MAX_ANIMATION_MB = 30;

const pick = <T>(list: readonly T[], v: unknown, otherwise: T): T => list.find((x) => x === v) ?? otherwise;
const themeOf = (v: unknown): ThemeId | undefined => THEMES.find(([id]) => id === v)?.[0];
const between = (v: unknown, max: number, otherwise: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : otherwise;
const color = (v: unknown, otherwise = ""): string => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : otherwise);
const image = (v: unknown): string =>
  typeof v === "string" && v.length <= MAX_IMAGE_CHARS && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(v) ? v : "";
/** Tên font được ghép vào CSS nên chỉ giữ chữ, số và vài dấu thường gặp. */
export const cleanFontName = (v: unknown): string =>
  typeof v === "string" ? v.replace(/[^\p{L}\p{M}\p{N} ._-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) : "";

/** oldTheme: lựa chọn sáng tối của bản cũ, hồi đó nằm trong Cài đặt. */
export function cleanLook(raw: Readonly<Record<string, unknown>>, oldTheme?: unknown): Look {
  const d = DEFAULT_LOOK, picture = image(raw.image);
  const backdrop = pick(BACKDROPS, raw.backdrop, d.backdrop);
  return {
    theme: themeOf(raw.theme) ?? themeOf(oldTheme) ?? d.theme,
    backdrop: backdrop === "image" && !picture ? "theme" : backdrop,
    color: color(raw.color, d.color), color2: color(raw.color2, d.color2),
    image: picture,
    animation: picture && typeof raw.animation === "string" && /^[a-z0-9]{1,20}$/.test(raw.animation) ? raw.animation : "",
    imageLight: between(raw.imageLight, 1, d.imageLight),
    dim: between(raw.dim, MAX_DIM, d.dim), blur: between(raw.blur, MAX_BLUR, d.blur),
    webFont: pick(WEB_FONTS, raw.webFont, d.webFont),
    digitFont: pick(DIGIT_FONTS, raw.digitFont, d.digitFont),
    fontName: cleanFontName(raw.fontName),
    textFont: pick(TEXT_FONTS, raw.textFont, d.textFont),
    accent: color(raw.accent), digits: color(raw.digits), text: color(raw.text),
  };
}
/** Đổi theme thì bỏ màu tự chọn, để web ra đúng như ô vừa bấm. Ảnh nền và font vẫn giữ. */
export const withTheme = (look: Look, theme: ThemeId): Look => ({
  ...look, theme, backdrop: look.backdrop === "image" ? "image" : "theme", accent: "", digits: "", text: "",
});

/** Độ sáng tương đối theo WCAG, 0 là đen, 1 là trắng. Kênh màu tính từ 0 tới 255. */
export function luminance(r: number, g: number, b: number): number {
  const linear = (c: number): number => (c <= 10.31 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
export const lightOf = (hex: string): number =>
  luminance(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]));
export const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const BLACK = "#12181B", WHITE = "#FFFFFF";
/** Đen hay trắng, bên nào rõ hơn ở chỗ khó đọc nhất của nền. */
export function inkOn(...lights: number[]): string {
  const worst = (ink: string): number => Math.min(...lights.map((l) => contrast(lightOf(ink), l)));
  return worst(BLACK) > worst(WHITE) ? BLACK : WHITE;
}
/** Đen hay trắng cho rõ trên nền người dùng chọn. Rỗng: nền của theme. */
function ownBackdropInk(look: Look): string {
  if (look.backdrop === "color") return inkOn(lightOf(look.color));
  if (look.backdrop === "gradient") return inkOn(lightOf(look.color), lightOf(look.color2));
  if (look.backdrop === "image" && look.image) return inkOn(look.imageLight * (1 - look.dim / 100) ** 2.2);
  return "";
}
/** Màu chữ nằm thẳng trên nền. Rỗng: theo theme. */
export const backdropInk = (look: Look): string => look.text || ownBackdropInk(look);
/** Màu số của đồng hồ, cũng nằm thẳng trên nền. Rỗng: theo theme. */
export const digitInk = (look: Look): string => look.digits || ownBackdropInk(look);
/** Viền mờ quanh chữ, ngược sáng tối với chữ. Ảnh có chỗ sáng chỗ tối, nhờ viền mà chỗ nào cũng đọc được. */
export const glowAround = (ink: string): string =>
  `0 0 6px ${inkOn(lightOf(ink)) === BLACK ? "rgb(0 0 0 / .8)" : "rgb(255 255 255 / .8)"}`;
/** Màu số lúc đặt tay và lúc sẵn sàng. Rỗng: theo theme. */
export function signalInks(look: Look): { hold: string; go: string } {
  const ink = ownBackdropInk(look);
  if (!ink) return { hold: "", go: "" };
  return ink === WHITE ? { hold: "#FF8391", go: "#3FDC8A" } : { hold: "#B0122A", go: "#00713A" };
}
/** Màu chữ trên nút chính. Rỗng: theo theme. */
export const accentInk = (look: Look): string => look.accent && inkOn(lightOf(look.accent));
