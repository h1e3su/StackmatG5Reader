import { CASE_SETS, type CaseSet, type CfopCase, type CfopModel } from "../models/CfopModel";
import { askAlg } from "../views/addAlgDialog";
import type { CaseDetailView } from "../views/CaseDetailView";
import { caseHref, type CaseFilter, type CaseListView } from "../views/CaseListView";
import { askText, isDialogOpen } from "../views/dialogs";
import type { ToastView } from "../views/ToastView";

const DUPLICATE = "Hình này đã có công thức đó rồi.";
const squash = (s: string): string => s.toLowerCase().replace(/\s/g, "");

/** Trang CFOP: chọn hình, lọc, và chuyển thao tác của người dùng thành lệnh cho CfopModel. */
export class CfopController {
  private set: CaseSet = "OLL";
  private filter: CaseFilter = "all";
  private group = "";
  private query = "";
  private openId: string | null = null;
  private editing: string | null = null;

  constructor(
    private readonly model: CfopModel,
    private readonly list: CaseListView,
    private readonly detail: CaseDetailView,
    private readonly toast: ToastView,
  ) {
    model.on("change", () => { if (list.visible) this.render(); });
    list.bind({
      onFilter: (f) => { this.filter = f; this.renderList(); },
      onGroup: (g) => { this.group = g; this.renderList(); },
      onSearch: (q) => { this.query = squash(q); this.renderList(); },
      onAdd: () => void this.addAnywhere(),
      onFill: () => {
        const { count, undo } = model.fillSuggestions(this.set);
        toast.show(`Đã điền ${count} công thức gợi ý.`, undo);
      },
    });
    detail.bind({
      judge: (text) => model.verdict(this.opened, text),
      onAdd: (text, note) => this.add(this.opened, text, note),
      onAddElsewhere: (target, text, note) => {
        if (!this.add(target, text, note)) return;
        toast.show(`Đã thêm vào ${target.name}.`);
        this.go(caseHref(target));
      },
      onUpdate: (algId, text, note) => {
        const before = this.editing;
        this.editing = null;
        if (model.updateAlg(this.opened.id, algId, text, note)) return;
        this.editing = before;
        toast.show(DUPLICATE);
      },
      onEdit: (algId) => { this.editing = algId; this.renderDetail(); },
      onMakeMain: (algId) => model.makeMain(this.opened.id, algId),
      onRemove: (algId) => toast.show("Đã xoá công thức.", model.removeAlg(this.opened.id, algId)),
      onStatus: (status) => model.setStatus(this.opened.id, status),
      onUseSuggestion: () => { if (this.opened.suggestion) this.add(this.opened, this.opened.suggestion, ""); },
      onRenameCase: () => void this.renameCase(),
      onRemoveCase: () => {
        const { id, name } = this.opened;
        const undo = model.removeCustom(id);
        toast.show(`Đã xoá hình “${name}”.`, undo);
        this.go("#cfop/OWN");
      },
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !list.visible || isDialogOpen() || !this.openId) return;
      if (this.editing) { this.editing = null; this.renderDetail(); }
      else this.go(`#cfop/${this.set}`);
    });
  }

  /** Được gọi khi địa chỉ đổi thành #cfop/<bộ>/<hình>. */
  show(set: string | undefined, id: string | undefined): void {
    const nextSet = CASE_SETS.find((s) => s === set) ?? this.set;
    if (nextSet !== this.set) this.group = "";
    this.set = nextSet;
    const target = id ? this.model.find(id) : null, next = target?.id ?? null;
    // Mở một hình ngoài nhóm đang lọc (ví dụ bấm Hình sau) thì chuyển sang nhóm của nó.
    if (this.group && target) this.group = target.group;
    const changed = next !== this.openId;
    this.openId = next;
    if (changed) this.editing = null;
    this.render();
    if (!changed || !next) return;
    this.detail.opened();
    this.list.scrollToOpenCard();
  }

  private get opened(): CfopCase {
    const c = this.openId && this.model.find(this.openId);
    if (!c) throw new Error("Chưa mở hình nào");
    return c;
  }
  private go(hash: string): void {
    if (location.hash === hash) this.render();
    else location.hash = hash;
  }

  // ---------- Vẽ ----------
  private render(): void {
    this.renderList();
    this.renderDetail();
  }
  private renderList(): void {
    const { model } = this;
    const cards = model.cases(this.set).map((c) => ({ case: c, algs: model.algs(c.id), status: model.status(c.id) }));
    const count = (test: (c: (typeof cards)[number]) => boolean): number => cards.filter(test).length;
    this.list.render({
      set: this.set,
      sets: CASE_SETS.map((set) => ({ set, count: model.cases(set).length })),
      filter: this.filter,
      groups: [...new Set(cards.map((c) => c.case.group))],
      group: this.group,
      cards: cards.filter((c) => squash(c.case.name).includes(this.query) &&
        (!this.group || c.case.group === this.group) &&
        (this.filter === "all" || (this.filter === "empty" ? !c.algs.length : c.status === this.filter))),
      total: cards.length,
      learning: count((c) => c.status === "learning"),
      done: count((c) => c.status === "done"),
      fillable: model.fillable(this.set),
      openId: this.openId,
    });
  }
  private renderDetail(): void {
    const c = this.openId ? this.model.find(this.openId) : null;
    if (!c) { this.detail.render(null); return; }
    const all = this.model.cases(this.set), at = all.findIndex((x) => x.id === c.id);
    const algs = this.model.algs(c.id);
    this.detail.render({
      case: c, set: this.set, algs, status: this.model.status(c.id), editing: this.editing,
      previous: all[at - 1], next: at < 0 ? undefined : all[at + 1],
      suggestion: algs.some((a) => a.text === c.suggestion) ? null : c.suggestion,
    });
  }

  // ---------- Thao tác ----------
  private add(target: CfopCase, text: string, note: string): boolean {
    const added = this.model.addAlg(target.id, text, note);
    if (!added) this.toast.show(DUPLICATE);
    return added;
  }
  private async addAnywhere(): Promise<void> {
    const answer = await askAlg((text) => this.model.recognize(text));
    if (!answer) return;
    if (answer.kind === "own") {
      const id = this.model.createCustom(answer.name, answer.text, answer.note);
      this.go(caseHref({ set: "OWN", id }));
    } else if (this.add(answer.case, answer.text, answer.note)) {
      this.toast.show(`Đã thêm vào ${answer.case.name}.`);
      this.go(caseHref(answer.case));
    }
  }
  private async renameCase(): Promise<void> {
    const { id, name } = this.opened;
    const next = await askText("Đổi tên hình", name, "Lưu");
    if (next) this.model.renameCustom(id, next);
  }
}
