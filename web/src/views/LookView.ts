import { accentInk, backdropInk, DEFAULT_LOOK, digitInk, glowAround, signalInks } from "../models/look";
import type { DigitFont, Look, TextFont } from "../models/types";
import { byId, esc } from "./html";
import { lcdSvg } from "./lcdSvg";

const FAMILIES: Readonly<Record<DigitFont | TextFont, string>> = {
  lcd: "", custom: "", sans: "var(--sans)", mono: "var(--mono)",
  serif: `Cambria, "Times New Roman", serif`, din: `Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif`,
};

/** Đặt theme, nền, font và màu lên cả trang. */
export class LookView {
  private readonly root = document.documentElement;
  private readonly backdrop = byId("backdrop");
  private readonly dark = matchMedia("(prefers-color-scheme: dark)");
  private look: Look = DEFAULT_LOOK;
  /** Địa chỉ ảnh đang làm nền; rỗng nếu nền không phải ảnh. */
  private image = "";
  /** Địa chỉ của ảnh động đang chạy. */
  private movie = "";

  constructor() {
    this.dark.addEventListener("change", () => this.apply(this.look));
  }
  onOpen(open: () => void): void {
    byId("open-look").addEventListener("click", (e) => {
      if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
      open();
    });
  }
  apply(look: Look): void {
    this.look = look;
    this.root.dataset.theme = look.theme !== "auto" ? look.theme : this.dark.matches ? "dark" : "light";
    this.paintBackdrop(look);
    const ink = backdropInk(look), { hold, go } = signalInks(look);
    for (const name of ["--text", "--text-soft", "--text-ok", "--text-alert"]) this.set(name, ink);
    this.set("--press", look.accent);
    this.set("--on-press", accentInk(look));
    this.set("--web-font", look.webFont === "sans" ? "" : FAMILIES[look.webFont]);
    this.set("--text-font", look.textFont === "mono" ? "" : FAMILIES[look.textFont]);
    this.set("--digit-font", look.digitFont === "custom" && look.fontName ? `"${look.fontName}", var(--sans)` : FAMILIES[look.digitFont]);
    this.set("--digit-ink", digitInk(look));
    this.set("--hold", hold);
    this.set("--go", go);
  }
  /** Chạy ảnh động thay cho hình tĩnh. null: trở lại hình tĩnh. */
  playBackdrop(file: Blob | null): void {
    const old = this.movie;
    this.movie = file ? URL.createObjectURL(file) : "";
    this.paintBackdrop(this.look);
    if (old) URL.revokeObjectURL(old);
  }

  private paintBackdrop(look: Look): void {
    const photo = look.backdrop === "image" && look.image !== "", { style } = this.backdrop;
    // Chỉ gán ảnh khi nó đổi: kéo thanh làm tối mà giải mã lại ảnh mỗi lần thì bị giật.
    const image = photo ? this.movie || look.image : "";
    if (image !== this.image) style.backgroundImage = image && `url("${image}")`;
    this.image = image;
    if (!photo) style.backgroundImage = look.backdrop === "gradient" ? `linear-gradient(160deg, ${look.color}, ${look.color2})` : look.backdrop === "color" ? "none" : "";
    style.backgroundColor = look.backdrop === "color" ? look.color : "";
    style.setProperty("--dim", photo ? `${look.dim}%` : "0%");
    style.setProperty("--blur", photo ? `${look.blur}px` : "0px");
    this.root.toggleAttribute("data-scene", photo || look.backdrop === "gradient");
    this.set("--text-glow", photo ? glowAround(backdropInk(look)) : "");
    this.set("--digit-glow", photo ? `drop-shadow(${glowAround(digitInk(look))})` : "");
  }
  private set(name: string, value: string): void {
    if (value) this.root.style.setProperty(name, value);
    else this.root.style.removeProperty(name);
  }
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
