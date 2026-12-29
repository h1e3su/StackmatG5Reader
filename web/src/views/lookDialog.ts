import { cleanFontName, cleanLook, DEFAULT_LOOK, DIGIT_FONTS, MAX_DIM, TEXT_FONTS } from "../models/look";
import type { Backdrop, DigitFont, Look, TextFont } from "../models/types";
import { readBackground } from "./backgroundImage";
import { openDialog } from "./dialogs";
import { find } from "./html";
import { hasFont, paintStage, timeHtml } from "./timerLook";

const BACKDROPS: readonly [Backdrop, string][] = [["theme", "Mặc định"], ["color", "Một màu"], ["image", "Ảnh"]];
const FONT_LABELS: Readonly<Record<DigitFont | TextFont, string>> = {
  lcd: "LCD như Stackmat", sans: "Không chân", mono: "Đều nét, rộng bằng nhau", serif: "Có chân", din: "Kiểu biển báo (DIN)", custom: "Font khác trên máy…",
};
type ColorKey = "digits" | "screen" | "body" | "text";
/** Tên, và biến CSS cho biết màu đang dùng khi để tự động. */
const COLORS: Readonly<Record<ColorKey, readonly [string, string]>> = {
  digits: ["Màu số", "--lcd-ink"], screen: ["Nền màn hình số", "--lcd"], body: ["Thân timer", "--body"], text: ["Màu chữ", "--text"],
};

const colorRow = (key: ColorKey): string =>
  `<div class="look-color"><input type="color" name="${key}" id="look-${key}"><label for="look-${key}">${COLORS[key][0]}</label><button type="button" class="link" data-auto="${key}"></button></div>`;
const fontField = (name: string, label: string, fonts: readonly (DigitFont | TextFont)[]): string =>
  `<label class="field"><span>${label}</span><select name="${name}">${fonts.map((f) => `<option value="${f}">${FONT_LABELS[f]}</option>`).join("")}</select></label>`;

/** Chỉnh giao diện đồng hồ với khung xem thử. null: người dùng huỷ. */
export async function askLook(current: Look): Promise<Look | null> {
  let draft: Look = { ...current };
  const { action } = await openDialog(
    `<h2>Giao diện timer</h2>
     <div class="look-preview" aria-hidden="true">
       <p class="look-scramble">R U R' U' F2 D</p>
       <div class="mat"><span class="pad"></span><div class="lcd"></div><span class="pad"></span></div>
       <p class="hint">Chữ gợi ý</p>
     </div>
     <h3>Nền</h3>
     <div class="seg radios" role="radiogroup" aria-label="Nền">${BACKDROPS.map(([v, t]) => `<label><input type="radio" name="backdrop" value="${v}"><span>${t}</span></label>`).join("")}</div>
     <div class="look-color" data-for="color"><input type="color" name="color" id="look-color"><label for="look-color">Màu nền</label></div>
     <div class="look-photo" data-for="image">
       <div class="row"><button type="button" id="look-pick"></button><span class="soft" id="look-note" role="status"></span><input type="file" id="look-file" accept="image/*" hidden></div>
       <label class="field"><span>Làm tối ảnh</span><input type="range" name="dim" min="0" max="${MAX_DIM}" step="5"></label>
     </div>
     <h3>Đồng hồ</h3>
     ${fontField("digitFont", "Font số", DIGIT_FONTS)}
     <label class="field" data-for="custom"><span>Tên font đã cài trên máy</span><input name="fontName" maxlength="60" autocomplete="off" spellcheck="false" placeholder="Ví dụ: Impact"><span id="look-font-note" role="status"></span></label>
     <div class="look-colors">${colorRow("digits")}${colorRow("screen")}${colorRow("body")}</div>
     <h3>Scramble và chữ gợi ý</h3>
     ${fontField("textFont", "Font scramble", TEXT_FONTS)}
     ${colorRow("text")}
     <div class="row end"><button type="button" id="look-reset">Về mặc định</button><span class="grow"></span><button value="">Huỷ</button><button class="primary" value="ok">Lưu</button></div>`,
    (dialog) => {
      const control = <T extends HTMLElement = HTMLInputElement>(name: string): T => find<T>(`[name="${name}"]`, dialog);
      const preview = find(".look-preview", dialog), lcd = find(".lcd", preview);
      const picker = find<HTMLInputElement>("#look-file", dialog), note = find("#look-note", dialog);

      const refresh = (): void => {
        paintStage(preview, draft);
        lcd.innerHTML = timeHtml("12.345", draft.digitFont);
        const style = getComputedStyle(preview);
        for (const key of Object.keys(COLORS) as ColorKey[]) {
          control(key).value = draft[key] || style.getPropertyValue(COLORS[key][1]).trim().toLowerCase();
          const auto = find<HTMLButtonElement>(`[data-auto="${key}"]`, dialog);
          auto.disabled = !draft[key];
          auto.textContent = draft[key] ? "Về tự động" : "Tự động";
        }
        const shown: Readonly<Record<string, boolean>> = {
          color: draft.backdrop === "color", image: draft.backdrop === "image", custom: draft.digitFont === "custom",
        };
        dialog.querySelectorAll<HTMLElement>("[data-for]").forEach((e) => { e.hidden = !shown[e.dataset.for ?? ""]; });
        find("#look-pick", dialog).textContent = draft.image ? "Đổi ảnh" : "Chọn ảnh";
        find("#look-font-note", dialog).textContent = !draft.fontName || hasFont(draft.fontName) ? "" : "Máy này không có font tên như vậy, web sẽ dùng font mặc định.";
      };
      const fill = (): void => {
        find<HTMLInputElement>(`[name="backdrop"][value="${draft.backdrop}"]`, dialog).checked = true;
        for (const name of ["color", "fontName"] as const) control(name).value = draft[name];
        for (const name of ["digitFont", "textFont"] as const) control<HTMLSelectElement>(name).value = draft[name];
        control("dim").value = String(draft.dim);
        refresh();
      };

      dialog.addEventListener("input", (e) => {
        const { name, value } = e.target as HTMLInputElement;
        if (!(name in draft)) return;
        draft = { ...draft, [name]: name === "dim" ? Number(value) : name === "fontName" ? cleanFontName(value) : value };
        refresh();
        if (name === "backdrop" && value === "image" && !draft.image) picker.click();
      });
      dialog.addEventListener("click", (e) => {
        const auto = (e.target as HTMLElement).dataset.auto;
        if (!auto) return;
        draft = { ...draft, [auto]: "" };
        refresh();
      });
      find("#look-pick", dialog).onclick = () => picker.click();
      find("#look-reset", dialog).onclick = () => { draft = { ...DEFAULT_LOOK }; note.textContent = ""; fill(); };
      picker.onchange = async () => {
        const file = picker.files?.[0];
        picker.value = "";
        if (!file) return;
        note.textContent = "Đang đọc ảnh…";
        const read = await readBackground(file);
        note.textContent = read ? "" : "File này không phải ảnh đọc được.";
        if (!read) return;
        draft = { ...draft, ...read };
        refresh();
      };
      fill();
    }, "wide look");
  return action === "ok" ? cleanLook({ ...draft }) : null;
}
