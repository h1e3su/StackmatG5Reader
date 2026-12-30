import { esc, find } from "./html";

export interface DialogResult {
  /** value của nút đã bấm; rỗng nếu người dùng đóng hoặc huỷ. */
  action: string;
  form: FormData;
}
export const isDialogOpen = (): boolean => document.querySelector("dialog[open]") !== null;

export function openDialog(html: string, onOpen?: (dialog: HTMLDialogElement) => void, className = ""): Promise<DialogResult> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = className;
    dialog.innerHTML = `<form method="dialog">${html}</form>`;
    document.body.append(dialog);
    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(""); });
    // Enter trong ô nhập phải bấm nút chính, không phải nút Huỷ đứng đầu form.
    dialog.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
      e.preventDefault();
      const main = dialog.querySelector<HTMLButtonElement>("button.primary");
      if (main && !main.disabled) main.click();
    });
    dialog.addEventListener("close", () => {
      const form = new FormData(find<HTMLFormElement>("form", dialog));
      dialog.remove();
      resolve({ action: dialog.returnValue, form });
    });
    dialog.showModal();
    onOpen?.(dialog);
  });
}
export const textOf = (form: FormData, name: string): string => String(form.get(name) ?? "").trim();

/** Trả về chuỗi rỗng nếu người dùng huỷ hoặc để trống. */
export async function askText(title: string, value: string, button: string): Promise<string> {
  const { action, form } = await openDialog(
    `<h2>${esc(title)}</h2>
     <label class="field"><span>Tên</span><input name="v" value="${esc(value)}" maxlength="60" autocomplete="off"></label>
     <div class="row end"><button value="">Huỷ</button><button class="primary" value="ok">${esc(button)}</button></div>`,
    (d) => find<HTMLInputElement>("input", d).select());
  return action === "ok" ? textOf(form, "v") : "";
}
export async function confirmAction(title: string, text: string, button: string): Promise<boolean> {
  const { action } = await openDialog(
    `<h2>${esc(title)}</h2><p>${esc(text)}</p>
     <div class="row end"><button value="">Huỷ</button><button class="danger" value="ok">${esc(button)}</button></div>`);
  return action === "ok";
}
