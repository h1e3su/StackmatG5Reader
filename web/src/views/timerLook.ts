import { digitInk, stageInk } from "../models/look";
import type { DigitFont, Look, TextFont } from "../models/types";
import { esc } from "./html";
import { lcdSvg } from "./lcdSvg";

const FAMILIES: Readonly<Record<DigitFont | TextFont, string>> = {
  lcd: "", custom: "", sans: "var(--sans)", mono: "var(--mono)",
  serif: `Cambria, "Times New Roman", serif`, din: `Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif`,
};

/** Đặt nền, màu và font lên khung đồng hồ. Dùng chung cho trang thật và khung xem thử. */
export function paintStage(stage: HTMLElement, look: Look): void {
  const set = (name: string, value: string): void => {
    if (value) stage.style.setProperty(name, value);
    else stage.style.removeProperty(name);
  };
  const ink = stageInk(look), photo = look.backdrop === "image" && look.image !== "";
  for (const name of ["--text", "--text-soft", "--text-alert"]) set(name, ink);
  set("--text-font", look.textFont === "mono" ? "" : FAMILIES[look.textFont]);
  set("--lcd", look.screen);
  set("--lcd-ink", digitInk(look));
  set("--digit-font", look.digitFont === "custom" && look.fontName ? `"${look.fontName}", var(--sans)` : FAMILIES[look.digitFont]);
  set("--body", look.body);
  set("--body-edge", look.body && `color-mix(in srgb, ${look.body} 55%, black)`);
  set("--pad", look.body && `color-mix(in srgb, ${look.body} 84%, white)`);
  set("background-color", look.backdrop === "color" ? look.color : "");
  const shade = `rgb(0 0 0 / ${look.dim}%)`;
  set("background-image", photo ? `linear-gradient(${shade}, ${shade}), url("${look.image}")` : "");
  // Ảnh có chỗ sáng chỗ tối: viền mờ ngược màu giữ cho chữ luôn đọc được.
  set("--text-glow", photo ? `0 0 6px ${ink === "#FFFFFF" ? "rgb(0 0 0 / .75)" : "rgb(255 255 255 / .75)"}` : "");
}

/** Mỗi chữ số nằm trong một ô rộng bằng nhau để số không rung khi đang chạy. */
export const timeHtml = (text: string, font: DigitFont): string =>
  font === "lcd" ? lcdSvg(text)
    : `<span class="digits" style="--n:${text.length}" aria-hidden="true">${[...text].map((c) =>
        `<span${/[\d-]/.test(c) ? ' class="cell"' : ""}>${esc(c)}</span>`).join("")}</span>`;

/** So bề rộng chữ với hai font nền: khác cả hai nghĩa là máy có font này. */
export function hasFont(name: string): boolean {
  const pen = document.createElement("canvas").getContext("2d");
  if (!pen || !name) return false;
  const width = (family: string): number => { pen.font = `72px ${family}`; return pen.measureText("0123456789 mwil").width; };
  return ["monospace", "serif"].some((base) => width(`"${name}", ${base}`) !== width(base));
}
