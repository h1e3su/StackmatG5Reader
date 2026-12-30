import { cleanFontName, cleanLook, DEFAULT_LOOK, DIGIT_FONTS, GRADIENTS, MAX_ANIMATION_MB, MAX_BLUR, MAX_DIM, TEXT_FONTS, THEMES, WEB_FONTS, withTheme } from "../models/look";
import type { Backdrop, DigitFont, Look, TextFont, ThemeId } from "../models/types";
import { isAnimated, readBackground } from "./backgroundImage";
import { openDialog } from "./dialogs";
import { byId, find } from "./html";
import { hasFont } from "./LookView";

const BACKDROPS: readonly [Backdrop, string][] = [["theme", "Theo theme"], ["color", "Màu"], ["gradient", "Chuyển màu"], ["image", "Ảnh, GIF"]];
const FONT_LABELS: Readonly<Record<DigitFont | TextFont, string>> = {
  lcd: "LCD như Stackmat", sans: "Không chân", mono: "Đều nét", serif: "Có chân", din: "Biển báo (DIN)", custom: "Font khác trên máy…",
};
type ColorKey = "accent" | "text" | "digits";
/** Tên, và biến CSS cho biết màu đang dùng khi để theo theme. */
const COLORS: Readonly<Record<ColorKey, readonly [string, string]>> = {
  accent: ["Màu nhấn", "--press"], text: ["Chữ trên nền", "--text"],
  digits: ["Màu số", "--digit-ink"],
};

const picture = (theme: string): string =>
  `<span class="theme-pic" data-theme="${theme}"><span class="theme-time">9.87</span><i></i></span>`;
const themeCard = ([id, name]: readonly [ThemeId, string]): string =>
  `<label class="theme"><input type="radio" name="theme" value="${id}">
     <span class="theme-pics" aria-hidden="true">${id === "auto" ? picture("light") + picture("dark") : picture(id)}</span><span>${name}</span></label>`;
const colorRow = (key: ColorKey): string =>
  `<div class="look-color"><input type="color" name="${key}" id="look-${key}"><label for="look-${key}">${COLORS[key][0]}</label><button type="button" class="link" data-auto="${key}">Theo theme</button></div>`;
const fontField = (name: string, label: string, fonts: readonly (DigitFont | TextFont)[]): string =>
  `<label class="field"><span>${label}</span><select name="${name}">${fonts.map((f) => `<option value="${f}">${FONT_LABELS[f]}</option>`).join("")}</select></label>`;
const slider = (name: string, label: string, max: number, step: number): string =>
  `<label class="field"><span>${label}</span><input type="range" name="${name}" min="0" max="${max}" step="${step}"></label>`;

/**
 * Bảng chọn giao diện nằm cạnh trang; mỗi thay đổi hiện ngay lên trang qua preview.
 * Trả về giao diện cuối cùng; bấm "Bỏ thay đổi" thì trả về cái đang có.
 * keepAnimation cất file ảnh động và trả về mã của nó.
 */
export async function askLook(current: Look, preview: (look: Look) => void, keepAnimation: (file: Blob) => Promise<string>): Promise<Look> {
  let draft: Look = { ...current };
  const onTimer = !byId("page-timer").hidden;
  const { action } = await openDialog(
    `<div class="drawer-head"><h2>Giao diện</h2><button value="undo" id="look-undo" disabled>Bỏ thay đổi</button><button class="primary" value="ok">Xong</button></div>
     <section><h3>Theme</h3>
       <div class="themes" role="radiogroup" aria-label="Theme">${THEMES.map(themeCard).join("")}</div></section>
     <section><h3>Nền</h3>
       <div class="seg radios" role="radiogroup" aria-label="Nền">${BACKDROPS.map(([v, t]) => `<label><input type="radio" name="backdrop" value="${v}"><span>${t}</span></label>`).join("")}</div>
       <div class="swatches" data-for="gradient" role="group" aria-label="Chuyển màu có sẵn">${GRADIENTS.map(([a, b], i) =>
         `<button type="button" data-gradient="${i}" style="background:linear-gradient(160deg,${a},${b})" aria-label="Kiểu ${i + 1}"></button>`).join("")}</div>
       <div class="look-pair"><div class="look-color" data-for="color gradient"><input type="color" name="color" id="look-color"><label for="look-color" id="look-color-name"></label></div>
         <div class="look-color" data-for="gradient"><input type="color" name="color2" id="look-color2"><label for="look-color2">Màu dưới</label></div></div>
       <div class="look-photo" data-for="image">
         <div class="row"><button type="button" id="look-pick"></button><span class="soft" id="look-note" role="status"></span><input type="file" id="look-file" accept="image/*" hidden></div>
         ${slider("dim", "Làm tối", MAX_DIM, 5)}${slider("blur", "Làm mờ", MAX_BLUR, 1)}
       </div></section>
     <section><h3>Chữ và màu</h3>
       ${fontField("webFont", "Font chữ của web", WEB_FONTS)}
       ${colorRow("accent")}${colorRow("text")}</section>
     <section><h3>Đồng hồ</h3>${onTimer ? `
       ${fontField("digitFont", "Font số", DIGIT_FONTS)}
       <label class="field" data-for="custom"><span>Tên font đã cài trên máy</span><input name="fontName" maxlength="60" autocomplete="off" spellcheck="false" placeholder="Ví dụ: Impact"><span id="look-font-note" role="status"></span></label>
       ${fontField("textFont", "Font scramble", TEXT_FONTS)}
       ${colorRow("digits")}` : `<p class="soft">Mở bảng này ở trang Bấm giờ để chỉnh font và màu của đồng hồ.</p>`}</section>
     <button type="button" class="link" id="look-reset">Đưa tất cả về mặc định</button>`,
    (dialog) => {
      const control = <T extends HTMLElement = HTMLInputElement>(name: string): T | null => dialog.querySelector<T>(`[name="${name}"]`);
      const picker = find<HTMLInputElement>("#look-file", dialog), note = find("#look-note", dialog);

      /** Vẽ lại trang và mọi ô trong bảng theo bản nháp. */
      const show = (next: Look): void => {
        draft = next;
        preview(draft);
        for (const name of ["theme", "backdrop"] as const) find<HTMLInputElement>(`[name="${name}"][value="${draft[name]}"]`, dialog).checked = true;
        for (const name of ["color", "color2", "dim", "blur", "webFont", "digitFont", "textFont"] as const) {
          const box = control<HTMLInputElement | HTMLSelectElement>(name);
          if (box) box.value = String(draft[name]).toLowerCase();
        }
        const style = getComputedStyle(document.documentElement);
        for (const key of Object.keys(COLORS) as ColorKey[]) {
          const box = control(key);
          if (!box) continue;
          box.value = draft[key] || style.getPropertyValue(COLORS[key][1]).trim().toLowerCase();
          find(`[data-auto="${key}"]`, dialog).hidden = !draft[key];
        }
        const mode: string = draft.backdrop;
        dialog.querySelectorAll<HTMLElement>("[data-for]").forEach((e) => {
          const wanted = (e.dataset.for ?? "").split(" ");
          e.hidden = !wanted.includes(mode) && !(wanted.includes("custom") && draft.digitFont === "custom");
        });
        find("#look-color-name", dialog).textContent = mode === "gradient" ? "Màu trên" : "Màu nền";
        find("#look-pick", dialog).textContent = draft.image ? "Đổi ảnh khác" : "Chọn ảnh hoặc GIF";
        const fontNote = dialog.querySelector("#look-font-note");
        if (fontNote) fontNote.textContent = !draft.fontName || hasFont(draft.fontName) ? "" : "Máy này không có font tên như vậy, web sẽ dùng font mặc định.";
        find<HTMLButtonElement>("#look-undo", dialog).disabled = JSON.stringify(draft) === JSON.stringify(current);
      };

      dialog.addEventListener("input", (e) => {
        const { name, value, type } = e.target as HTMLInputElement;
        if (name === "theme") { show(withTheme(draft, value as ThemeId)); return; }
        if (!(name in draft)) return;
        show({ ...draft, [name]: type === "range" ? Number(value) : name === "fontName" ? cleanFontName(value) : value });
        if (name === "backdrop" && value === "image" && !draft.image) picker.click();
      });
      dialog.addEventListener("click", (e) => {
        const { auto, gradient } = (e.target as HTMLElement).dataset;
        if (auto) show({ ...draft, [auto]: "" });
        if (gradient) show({ ...draft, color: GRADIENTS[Number(gradient)][0], color2: GRADIENTS[Number(gradient)][1] });
      });
      find("#look-pick", dialog).onclick = () => picker.click();
      find("#look-reset", dialog).onclick = () => { note.textContent = ""; show({ ...DEFAULT_LOOK }); };
      picker.onchange = async () => {
        const file = picker.files?.[0];
        picker.value = "";
        if (!file) return;
        note.textContent = "Đang đọc ảnh…";
        const read = await readBackground(file);
        let animation = "", problem = "";
        if (!read) problem = "File này không phải ảnh đọc được.";
        else if (await isAnimated(file)) {
          if (file.size > MAX_ANIMATION_MB * 1e6) problem = `Ảnh động này nặng hơn ${MAX_ANIMATION_MB} MB nên chỉ dùng hình đầu tiên.`;
          else try { animation = await keepAnimation(file); }
          catch { problem = "Trình duyệt không lưu được ảnh động nên chỉ dùng hình đầu tiên."; }
        }
        if (!dialog.open) return; // đã đóng bảng trong lúc đọc
        note.textContent = problem;
        if (read) show({ ...draft, ...read, animation, backdrop: "image" });
      };
      const fontName = control("fontName");
      if (fontName) fontName.value = draft.fontName;
      show(draft);
    }, "drawer");
  return action === "undo" ? current : cleanLook({ ...draft });
}
