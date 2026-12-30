import type { CfopCase, Recognition } from "../models/CfopModel";
import { caseSvg } from "./cubeSvg";
import { openDialog, textOf } from "./dialogs";
import { esc, find } from "./html";
import { noteHtml, verdictHtml } from "./verdictText";

export type AddAlgAnswer =
  | { kind: "known"; case: CfopCase; text: string; note: string }
  | { kind: "own"; name: string; text: string; note: string };

/** Nhập công thức bất kỳ; hộp thoại cho xem ngay nó là hình nào. */
export async function askAlg(recognize: (text: string) => Recognition): Promise<AddAlgAnswer | null> {
  let known: CfopCase | null = null, also: CfopCase | null = null;
  const { action, form } = await openDialog(
    `<h2>Thêm công thức</h2>
     <p class="soft">Nhập công thức, web sẽ tự nhận ra đó là hình nào.</p>
     <label class="field"><span>Công thức</span><input name="text" class="mono" placeholder="R U R' U R U2 R'" autocomplete="off" autocapitalize="off" spellcheck="false" lang="en"></label>
     <div class="detect" aria-live="polite"></div>
     <label class="field"><span>Ghi chú (không bắt buộc)</span><input name="note" maxlength="200" autocomplete="off"></label>
     <label class="field"><span>Tên, nếu muốn lưu thành hình riêng</span><input name="name" maxlength="60" autocomplete="off"></label>
     <div class="row end"><button value="">Huỷ</button><button value="own" disabled>Lưu thành hình riêng</button><button class="primary" value="known" disabled>Thêm</button></div>`,
    (d) => {
      const text = find<HTMLInputElement>("[name=text]", d), name = find<HTMLInputElement>("[name=name]", d);
      const box = find(".detect", d);
      const addButton = find<HTMLButtonElement>("[value=known]", d), ownButton = find<HTMLButtonElement>("[value=own]", d);
      const found = (c: CfopCase, note: string): string =>
        `<div class="found">${caseSvg(c)}<div><strong>${esc(c.name)}</strong>${c.set === "OWN" ? "" : `<p class="soft">${esc(c.group)}</p>`}${note}</div></div>`;
      d.addEventListener("input", () => {
        const r = text.value.trim() ? recognize(text.value) : null;
        known = r?.kind === "known" ? r.case : null;
        also = r?.kind === "known" ? r.also : null;
        box.innerHTML = !r ? ""
          : r.kind === "known" ? found(r.case, verdictHtml(r.verdict, r.case) +
            (r.also ? `<button class="also" value="also">Cũng giải ${esc(r.also.name)}, thêm vào đó</button>` : ""))
            : r.kind === "unknown" ? found(r.preview, noteHtml("turn", "Không trùng hình có sẵn nào. Đặt tên để lưu thành hình riêng."))
              : noteHtml("bad", r.kind === "error" ? r.message : "Công thức này không làm thay đổi khối Rubik.");
        addButton.textContent = known ? `Thêm vào ${known.name}` : "Thêm";
        addButton.disabled = !known;
        ownButton.disabled = !(r?.kind === "known" || r?.kind === "unknown") || !name.value.trim();
      });
      text.focus();
    }, "wide");
  const text = textOf(form, "text"), note = textOf(form, "note");
  if (action === "known" && known) return { kind: "known", case: known, text, note };
  if (action === "also" && also) return { kind: "known", case: also, text, note };
  if (action === "own") return { kind: "own", name: textOf(form, "name"), text, note };
  return null;
}
