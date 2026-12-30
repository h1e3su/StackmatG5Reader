import type { CaseSet, CfopCase, Verdict } from "../models/CfopModel";
import type { Alg, LearnStatus } from "../models/types";
import { caseHref, STATUS_LABEL } from "./CaseListView";
import { heroSvg } from "./cubeSvg";
import { buttonOf, byId, esc, field, find } from "./html";
import { verdictHtml } from "./verdictText";

export interface CaseDetailData {
  case: CfopCase;
  set: CaseSet;
  algs: readonly Alg[];
  status: LearnStatus;
  previous: CfopCase | undefined;
  next: CfopCase | undefined;
  /** id của công thức đang sửa. */
  editing: string | null;
  /** Công thức gợi ý, nếu người dùng chưa có. */
  suggestion: string | null;
}
export interface CaseDetailHandlers {
  judge(text: string): Verdict;
  /** Trả về true nếu đã lưu. */
  onAdd(text: string, note: string): boolean;
  onAddElsewhere(target: CfopCase, text: string, note: string): void;
  onUpdate(algId: string, text: string, note: string): void;
  onEdit(algId: string | null): void;
  onMakeMain(algId: string): void;
  onRemove(algId: string): void;
  onStatus(status: LearnStatus): void;
  onUseSuggestion(): void;
  onRenameCase(): void;
  onRemoveCase(): void;
}
const ALG_INPUT = 'name="text" class="mono" autocomplete="off" autocapitalize="off" spellcheck="false" lang="en"';

export class CaseDetailView {
  private readonly root = byId("detail");
  private handlers!: CaseDetailHandlers;
  private shown: CfopCase | null = null;

  bind(h: CaseDetailHandlers): void {
    this.handlers = h;
    this.root.addEventListener("click", (e) => { const b = buttonOf(e); if (b) this.click(b); });
    this.root.addEventListener("input", (e) => {
      const input = e.target as HTMLInputElement;
      if (input.name === "text" && input.form) this.liveCheck(input.form);
    });
    this.root.addEventListener("submit", (e) => { e.preventDefault(); this.submit(e.target as HTMLFormElement); });
  }
  private click(b: HTMLButtonElement): void {
    const h = this.handlers, id = b.dataset.id ?? "";
    switch (b.dataset.act) {
      case "status": return h.onStatus(b.dataset.status as LearnStatus);
      case "main": return h.onMakeMain(id);
      case "edit": return h.onEdit(id);
      case "cancel": return h.onEdit(null);
      case "remove": return h.onRemove(id);
      case "suggest": return h.onUseSuggestion();
      case "rename": return h.onRenameCase();
      case "remove-case": return h.onRemoveCase();
      case "elsewhere": {
        const form = find<HTMLFormElement>("#add", this.root), text = field(form, "text").value;
        const v = h.judge(text);
        if (v.kind === "wrong" && v.other) h.onAddElsewhere(v.other, text, field(form, "note").value);
      }
    }
  }
  private submit(form: HTMLFormElement): void {
    const text = field(form, "text").value, note = field(form, "note").value;
    const v = this.handlers.judge(text);
    if (v.kind === "error") {
      find(".live", form).innerHTML = verdictHtml(v, this.shown!);
      field(form, "text").focus();
    } else if (form.dataset.edit) this.handlers.onUpdate(form.dataset.edit, text, note);
    // Thêm xong thì để con trỏ sẵn ở ô nhập cho công thức tiếp theo.
    else if (this.handlers.onAdd(text, note)) field(find<HTMLFormElement>("#add", this.root), "text").focus();
  }
  /** Báo ngay khi đang gõ công thức có đúng hình không. */
  private liveCheck(form: HTMLFormElement): void {
    const text = field(form, "text").value, adding = !form.dataset.edit;
    const v = text.trim() ? this.handlers.judge(text) : null;
    find(".live", form).innerHTML = !v ? "" : verdictHtml(v, this.shown!) +
      (adding && v.kind === "wrong" && v.other ? `<button type="button" data-act="elsewhere">Thêm vào ${esc(v.other.name)}</button>` : "");
    if (adding) find("button.primary", form).textContent = v?.kind === "wrong" ? "Vẫn thêm vào hình này" : "Thêm";
  }

  render(d: CaseDetailData | null): void {
    document.body.classList.toggle("has-detail", d !== null);
    this.shown = d?.case ?? null;
    if (!d) {
      this.root.innerHTML = `<p class="empty">Chọn một hình để xem và nhập công thức.</p>`;
      return;
    }
    const focus = this.focusSelector();
    const c = d.case;
    const step = (to: CfopCase | undefined, label: string): string =>
      to ? `<a class="button" href="${caseHref({ set: d.set, id: to.id })}">${label}</a>` : `<span class="button off">${label}</span>`;
    this.root.innerHTML = `
      <div class="detail-top"><div><h1>${esc(c.name)}</h1><p class="soft">${esc(c.group)}</p></div>
        <a class="button close" href="#cfop/${d.set}">Đóng</a></div>
      <div class="hero">${heroSvg(c)}</div>
      <div class="row steps">${step(d.previous, "Hình trước")}${step(d.next, "Hình sau")}</div>
      <div class="seg" role="group" aria-label="Trạng thái học">${Object.entries(STATUS_LABEL).map(([k, label]) =>
        `<button type="button" data-act="status" data-status="${k}" aria-pressed="${k === d.status}">${label}</button>`).join("")}</div>
      <h2>Công thức của bạn</h2>
      ${d.algs.length
        ? `<ol class="algs">${d.algs.map((a, i) => `<li class="alg-item">${a.id === d.editing ? this.editForm(a) : this.algRow(a, i === 0)}</li>`).join("")}</ol>`
        : `<p class="empty">Chưa có công thức nào cho hình này.</p>`}
      <form id="add" class="add">
        <label class="field"><span>Thêm công thức</span><input ${ALG_INPUT} placeholder="R U R' U'"></label>
        <div class="live" aria-live="polite"></div>
        <label class="field"><span>Ghi chú (không bắt buộc)</span><input name="note" maxlength="200" autocomplete="off"></label>
        <button class="primary">Thêm</button>
      </form>
      ${d.suggestion ? `<div class="suggest"><p class="soft">Gợi ý</p><p class="alg" lang="en">${esc(d.suggestion)}</p><button type="button" data-act="suggest">Dùng công thức này</button></div>` : ""}
      <div class="setup"><p class="soft">Tạo hình này từ khối đã giải (cầm vàng ở trên, xanh lá ở trước)</p><p class="alg" lang="en">${esc(c.setup)}</p></div>
      ${c.set === "OWN" ? `<div class="row"><button type="button" data-act="rename">Đổi tên hình</button><button type="button" data-act="remove-case">Xoá hình</button></div>` : ""}`;
    if (d.editing) this.root.querySelector<HTMLElement>("[data-edit] input")?.focus();
    else if (focus) this.root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }
  /** Vừa mở một hình khác. Trên màn hình hẹp, bảng này phủ kín trang nên nhận luôn tiêu điểm. */
  opened(): void {
    this.root.scrollTop = 0;
    if (matchMedia("(max-width: 999px)").matches) this.root.focus({ preventScroll: true });
  }

  private algRow(a: Alg, main: boolean): string {
    const button = (act: string, label: string): string =>
      `<button type="button" data-act="${act}" data-id="${esc(a.id)}">${label}</button>`;
    return `<p class="alg" lang="en">${esc(a.text)}</p>
      ${a.note ? `<p class="note">${esc(a.note)}</p>` : ""}
      ${verdictHtml(this.handlers.judge(a.text), this.shown!)}
      <div class="row">${main ? `<span class="main-tag">Công thức chính</span>` : button("main", "Đặt làm chính")}${button("edit", "Sửa")}${button("remove", "Xoá")}</div>`;
  }
  private editForm(a: Alg): string {
    return `<form data-edit="${esc(a.id)}">
      <label class="field"><span>Công thức</span><input ${ALG_INPUT} value="${esc(a.text)}"></label>
      <div class="live" aria-live="polite">${verdictHtml(this.handlers.judge(a.text), this.shown!)}</div>
      <label class="field"><span>Ghi chú</span><input name="note" value="${esc(a.note)}" maxlength="200" autocomplete="off"></label>
      <div class="row end"><button type="button" data-act="cancel">Huỷ</button><button class="primary">Lưu</button></div></form>`;
  }
  /** Vẽ lại sẽ thay hết các nút, nên nhớ nút đang được chọn để trả lại tiêu điểm bàn phím. */
  private focusSelector(): string | null {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || !this.root.contains(el)) return null;
    if (el.dataset.status) return `[data-status="${el.dataset.status}"]`;
    const steps = el.closest(".steps");
    return steps ? `.steps .button:nth-child(${[...steps.children].indexOf(el) + 1})` : null;
  }
}
