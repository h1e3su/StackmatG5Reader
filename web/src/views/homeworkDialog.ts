import type { HomeworkAlg, NewHomework, NewPassword, StudentInfo } from "../models/account/api";
import { openDialog, textOf } from "./dialogs";
import { esc, find } from "./html";
import { noteHtml } from "./verdictText";

/** Một dòng công thức đã đọc: ra hình nào, hoặc vì sao không dùng được. */
export type ReadLine = { ok: HomeworkAlg } | { error: string };
export interface CaseChoice {
  set: string;
  name: string;
  alg: string;
}

const endOfDay = (date: string): number | null => {
  const [y, m, d] = date.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d, 23, 59, 59, 999).getTime() : null;
};
const lines = (text: string): string[] => text.split("\n").map((l) => l.trim()).filter(Boolean);

/** @param read nhận ra hình từ một dòng công thức */
export async function askHomework(className: string, choices: readonly CaseChoice[], read: (line: string) => ReadLine): Promise<NewHomework | null> {
  const sets = [...new Set(choices.map((c) => c.set))];
  const today = new Date().toLocaleDateString("sv-SE"); // dạng năm-tháng-ngày mà ô chọn ngày cần
  const isAlgs = (d: ParentNode): boolean => find<HTMLInputElement>("[name=kind][value=algs]", d).checked;
  const { action, form } = await openDialog(
    `<h2>Giao bài cho ${esc(className)}</h2>
     <div class="seg radios"><label><input type="radio" name="kind" value="solves" checked><span>Bấm giờ</span></label><label><input type="radio" name="kind" value="algs"><span>Học công thức</span></label></div>
     <label class="field"><span>Tên bài</span><input name="title" maxlength="80" autocomplete="off"></label>
     <label class="field" data-for="solves"><span>Số lượt phải giải (không tính DNF)</span><input name="count" type="number" min="1" max="1000" value="12" inputmode="numeric"></label>
     <div class="field" data-for="algs" hidden>
       <label class="field"><span>Công thức, mỗi dòng một cái; web tự nhận ra hình</span><textarea name="algs" class="mono" rows="4" lang="en" autocapitalize="off" spellcheck="false"></textarea></label>
       <select name="pick" aria-label="Chèn công thức của một hình"><option value="">Chèn theo hình…</option>${sets.map((set) =>
    `<optgroup label="${esc(set)}">${choices.map((c, i) => (c.set === set ? `<option value="${i}">${esc(c.name)}</option>` : "")).join("")}</optgroup>`).join("")}</select>
       <div class="lines" aria-live="polite"></div>
     </div>
     <label class="field"><span>Hạn, tới hết ngày (không bắt buộc)</span><input name="due" type="date" min="${today}"></label>
     <label class="field"><span>Lời dặn (không bắt buộc)</span><input name="note" maxlength="500" autocomplete="off"></label>
     <div class="row end"><button value="">Huỷ</button><button class="primary" value="ok" disabled>Giao bài</button></div>`,
    (d) => {
      const title = find<HTMLInputElement>("[name=title]", d), count = find<HTMLInputElement>("[name=count]", d);
      const algs = find<HTMLTextAreaElement>("[name=algs]", d), pick = find<HTMLSelectElement>("[name=pick]", d), box = find(".lines", d);
      let named = false; // người dùng đã tự đặt tên thì không đổi nữa
      const update = (): void => {
        const learn = isAlgs(d), found = lines(algs.value).map(read);
        d.querySelectorAll<HTMLElement>("[data-for]").forEach((e) => { e.hidden = (e.dataset.for === "algs") !== learn; });
        const names = [...new Set(found.flatMap((f) => ("ok" in f ? [f.ok.caseName] : [])))];
        if (!named) title.value = learn ? (names.length ? `Học ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` và ${names.length - 3} hình nữa` : ""}`.slice(0, 80) : "") : `Giải ${count.value || "…"} lượt`;
        box.innerHTML = found.map((f, i) => ("ok" in f ? noteHtml("ok", `Dòng ${i + 1}: ${f.ok.caseName}`) : noteHtml("bad", `Dòng ${i + 1}: ${f.error}`))).join("");
        const good = learn ? found.length > 0 && found.every((f) => "ok" in f) : count.checkValidity() && count.value !== "";
        find<HTMLButtonElement>(".primary", d).disabled = !good || !title.value.trim();
      };
      d.addEventListener("input", (e) => {
        if (e.target === title) named = title.value.trim() !== "";
        if (e.target === pick && pick.value) {
          algs.value = [...lines(algs.value), choices[Number(pick.value)].alg].join("\n");
          pick.value = "";
        }
        update();
      });
      update();
      title.focus();
      title.select();
    }, "wide");
  if (action !== "ok") return null;
  const common = { title: textOf(form, "title"), note: textOf(form, "note"), dueAt: endOfDay(textOf(form, "due")) };
  if (form.get("kind") === "solves") return { ...common, solveCount: Number(form.get("count")) };
  return { ...common, algs: lines(textOf(form, "algs")).map(read).flatMap((f) => ("ok" in f ? [f.ok] : [])) };
}

/** @param others học sinh của thầy chưa ở trong lớp này */
export async function askStudents(className: string, others: readonly StudentInfo[]): Promise<{ names: string[]; existing: string[] } | null> {
  const { action, form } = await openDialog(
    `<h2>Thêm học sinh vào ${esc(className)}</h2>
     <label class="field"><span>Tên học sinh mới, mỗi dòng một em</span><textarea name="names" rows="5" autocomplete="off"></textarea></label>
     <p class="soft">Web sẽ tạo tên đăng nhập và mật khẩu tạm cho từng em.</p>
     ${others.length ? `<fieldset class="checks"><legend>Em đã có tài khoản</legend>${others.map((s) =>
      `<label class="check"><input type="checkbox" name="existing" value="${esc(s.id)}"><span>${esc(s.name)} <span class="soft">${esc(s.username)}</span></span></label>`).join("")}</fieldset>` : ""}
     <div class="row end"><button value="">Huỷ</button><button class="primary" value="ok">Thêm</button></div>`,
    (d) => find<HTMLTextAreaElement>("textarea", d).focus());
  const names = lines(textOf(form, "names")).map((n) => n.slice(0, 60)), existing = form.getAll("existing").map(String);
  return action === "ok" && names.length + existing.length ? { names, existing } : null;
}
/** Mật khẩu tạm chỉ hiện ở đây một lần: máy chủ chỉ giữ mã băm nên không xem lại được. */
export async function showPasswords(title: string, list: readonly NewPassword[]): Promise<void> {
  const text = list.map((s) => `${s.name}\ttên đăng nhập: ${s.username}\tmật khẩu tạm: ${s.password}`).join("\n");
  await openDialog(
    `<h2>${esc(title)}</h2>
     <p>Chép lại và đưa cho từng em. Đóng cửa sổ này rồi thì không xem lại được, phải cấp mật khẩu tạm khác.</p>
     <div class="table-wrap panel"><table class="keys"><thead><tr><th scope="col">Tên</th><th scope="col">Tên đăng nhập</th><th scope="col">Mật khẩu tạm</th></tr></thead><tbody>
     ${list.map((s) => `<tr><th scope="row">${esc(s.name)}</th><td data-label="Tên đăng nhập">${esc(s.username)}</td><td data-label="Mật khẩu tạm">${esc(s.password)}</td></tr>`).join("")}</tbody></table></div>
     <p class="soft">Lần đầu đăng nhập, web sẽ yêu cầu em đặt mật khẩu riêng.</p>
     <div class="row end"><button type="button" id="copy">Chép tất cả</button><button class="primary" value="">Đã chép xong</button></div>`,
    (d) => {
      // Bấm nhầm ra ngoài thì mất luôn mật khẩu, nên chỉ đóng bằng nút.
      d.addEventListener("click", (e) => { if (e.target === d) e.stopImmediatePropagation(); }, { capture: true });
      d.addEventListener("cancel", (e) => e.preventDefault());
      const copy = find<HTMLButtonElement>("#copy", d);
      copy.onclick = () => void navigator.clipboard.writeText(text).then(
        () => { copy.textContent = "Đã chép"; }, () => { copy.textContent = "Không chép được, hãy ghi lại"; });
    }, "wide");
}
