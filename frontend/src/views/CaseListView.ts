import type { CaseSet, CfopCase } from "../models/CfopModel";
import type { Alg, LearnStatus } from "../models/types";
import { caseSvg } from "./cubeSvg";
import { buttonOf, byId, esc } from "./html";

export type CaseFilter = "all" | LearnStatus | "empty";
export const STATUS_LABEL: Readonly<Record<LearnStatus, string>> = { new: "Chưa học", learning: "Đang học", done: "Đã thuộc" };
const FILTER_LABEL: Readonly<Record<CaseFilter, string>> = { all: "Tất cả", ...STATUS_LABEL, empty: "Chưa có công thức" };
const SET_LABEL: Readonly<Record<CaseSet, string>> = { F2L: "F2L", OLL: "OLL", PLL: "PLL", VLS: "VLS", OWN: "Hình riêng" };
const VLS_NOTE = "Cặp F2L cuối nằm ở trên, slot trống ở trước-phải, chèn bằng R U' R'. Số thứ tự do web đặt.";

export interface CaseCard {
  case: CfopCase;
  algs: readonly Alg[];
  status: LearnStatus;
}
export interface CaseListData {
  set: CaseSet;
  sets: readonly { set: CaseSet; count: number }[];
  filter: CaseFilter;
  /** Tên các nhóm trong bộ; `group` rỗng là xem tất cả. */
  groups: readonly string[];
  group: string;
  /** Các hình còn lại sau khi lọc. */
  cards: readonly CaseCard[];
  total: number;
  learning: number;
  done: number;
  /** Số hình còn trống mà web có công thức gợi ý để điền. */
  fillable: number;
  openId: string | null;
}
export interface CaseListHandlers {
  onFilter(filter: CaseFilter): void;
  onGroup(group: string): void;
  onSearch(query: string): void;
  onAdd(): void;
  onFill(): void;
}
export const caseHref = (c: Pick<CfopCase, "set" | "id">): string => `#cfop/${c.set}/${encodeURIComponent(c.id)}`;

export class CaseListView {
  readonly page = byId("page-cfop");
  private readonly sets = byId("sets");
  private readonly filters = byId("filters");
  private readonly group = byId<HTMLSelectElement>("group");
  private readonly search = byId<HTMLInputElement>("search");
  private readonly progress = byId("progress");
  private readonly grid = byId("grid");

  get visible(): boolean {
    return !this.page.hidden;
  }
  bind(h: CaseListHandlers): void {
    byId("add-any").addEventListener("click", () => h.onAdd());
    this.search.addEventListener("input", () => h.onSearch(this.search.value));
    this.group.addEventListener("change", () => h.onGroup(this.group.value));
    this.progress.addEventListener("click", (e) => { if (buttonOf(e)) h.onFill(); });
    this.filters.addEventListener("click", (e) => {
      const filter = buttonOf(e)?.dataset.filter as CaseFilter | undefined;
      if (!filter) return;
      h.onFilter(filter);
      this.filters.querySelector<HTMLElement>(`[data-filter="${filter}"]`)?.focus({ preventScroll: true });
    });
  }

  render(d: CaseListData): void {
    const cardFocused = this.grid.contains(document.activeElement);
    this.sets.innerHTML = d.sets.map(({ set, count }) =>
      `<a href="#cfop/${set}"${set === d.set ? ' aria-current="page"' : ""}>${SET_LABEL[set]} <span class="soft">${count}</span></a>`).join("");
    this.filters.innerHTML = Object.entries(FILTER_LABEL).map(([k, label]) =>
      `<button type="button" data-filter="${k}" aria-pressed="${k === d.filter}">${label}</button>`).join("");
    this.progress.innerHTML = d.total
      ? `<span>Đã thuộc ${d.done}/${d.total}, đang học ${d.learning}</span>
         ${d.fillable ? `<button type="button" class="link">Điền công thức gợi ý vào ${d.fillable} hình còn trống</button>` : ""}
         ${d.set === "VLS" ? `<span>${esc(VLS_NOTE)}</span>` : ""}`
      : "";
    this.group.hidden = d.groups.length < 2;
    this.group.innerHTML = ["", ...d.groups].map((g) =>
      `<option value="${esc(g)}"${g === d.group ? " selected" : ""}>${esc(g || "Tất cả nhóm")}</option>`).join("");

    const groups = new Map<string, CaseCard[]>();
    for (const card of d.cards) groups.set(card.case.group, [...(groups.get(card.case.group) ?? []), card]);
    this.grid.innerHTML = groups.size
      ? [...groups].map(([name, cards]) =>
        `<h2>${esc(name)}</h2><div class="cards">${cards.map((c) => this.card(c, d.openId)).join("")}</div>`).join("")
      : `<p class="empty">${d.set === "OWN" && !d.total
        ? "Chưa có hình riêng. Bấm “Thêm công thức”, nhập công thức bất kỳ, web sẽ tự vẽ hình cho bạn."
        : "Không có hình nào khớp bộ lọc."}</p>`;
    if (cardFocused) this.openCard()?.focus({ preventScroll: true });
  }
  scrollToOpenCard(): void {
    this.openCard()?.scrollIntoView({ block: "nearest" });
  }

  private openCard(): HTMLElement | null {
    return this.grid.querySelector<HTMLElement>(".card[aria-current]");
  }
  private card({ case: c, algs, status }: CaseCard, openId: string | null): string {
    const dot = status === "new" ? "" : `<span class="dot ${status}" title="${STATUS_LABEL[status]}"><span class="sr">${STATUS_LABEL[status]}</span></span>`;
    return `<a class="card" href="${caseHref(c)}"${c.id === openId ? ' aria-current="true"' : ""}>
      ${caseSvg(c, "")}
      <span class="card-name">${esc(c.name)}${dot}</span>
      <span class="card-alg" lang="en">${algs.length ? esc(algs[0].text) : `<span class="soft">Chưa có công thức</span>`}</span>
      ${algs.length > 1 ? `<span class="count">${algs.length} công thức</span>` : ""}
    </a>`;
  }
}
