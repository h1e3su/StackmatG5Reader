import { formatSolve, formatTime, type StatRow, type Summary } from "../models/stats";
import type { Penalty, Session, Solve } from "../models/types";
import { openDialog, textOf } from "./dialogs";
import { buttonOf, byId, esc } from "./html";

export interface ResultsViewHandlers {
  onSelectSession(id: string): void;
  onNewSession(): void;
  onEditSession(): void;
  onOpenSolve(id: string): void;
}
const ROW_LABEL: Readonly<Record<StatRow["name"], string>> = { single: "Đơn", ao5: "ao5", ao12: "ao12", ao100: "ao100" };
const FIRST_PAGE = 100, NEXT_PAGE = 200;

/** Phần trong của bảng thống kê. */
export const statsHtml = (summary: Summary): string =>
  `<thead><tr><th scope="col"><span class="sr">Loại</span></th><th scope="col">Hiện tại</th><th scope="col">Tốt nhất</th></tr></thead><tbody>
   ${summary.rows.map((r) => `<tr><th scope="row">${ROW_LABEL[r.name]}</th><td>${formatTime(r.now)}</td><td>${formatTime(r.best)}</td></tr>`).join("")}
   <tr><th scope="row">Trung bình</th><td>${formatTime(summary.mean)}</td><td class="soft">${summary.done}/${summary.count} lượt</td></tr></tbody>`;

/** Cột kết quả: phiên, thống kê, danh sách lượt giải. */
export class ResultsView {
  private readonly picker = byId<HTMLSelectElement>("session");
  private readonly stats = byId("stats");
  private readonly list = byId("solves");
  private limit = FIRST_PAGE;
  private redrawSolves: (() => void) | null = null;

  bind(h: ResultsViewHandlers): void {
    this.picker.addEventListener("change", () => {
      this.limit = FIRST_PAGE;
      h.onSelectSession(this.picker.value);
      this.picker.blur();
    });
    byId("session-new").addEventListener("click", () => h.onNewSession());
    byId("session-edit").addEventListener("click", () => h.onEditSession());
    this.list.addEventListener("click", (e) => {
      const b = buttonOf(e);
      if (b?.dataset.solve) h.onOpenSolve(b.dataset.solve);
      else if (b?.dataset.more !== undefined) { this.limit += NEXT_PAGE; this.redrawSolves?.(); }
    });
  }

  render(sessions: readonly Session[], current: Session, summary: Summary): void {
    this.picker.innerHTML = sessions.map((s) =>
      `<option value="${esc(s.id)}"${s.id === current.id ? " selected" : ""}>${esc(s.name)} (${s.solves.length})</option>`).join("");
    this.stats.innerHTML = statsHtml(summary);
    this.redrawSolves = () => this.renderSolves(current.solves, summary);
    this.redrawSolves();
  }
  private renderSolves(solves: readonly Solve[], summary: Summary): void {
    if (!solves.length) {
      this.list.innerHTML = `<p class="empty">Chưa có lượt giải nào trong phiên này.</p>`;
      return;
    }
    const hidden = Math.max(0, solves.length - this.limit);
    let rows = "";
    for (let i = solves.length - 1; i >= hidden; i--)
      rows += `<tr><td class="soft">${i + 1}</td><td><button type="button" class="link" data-solve="${esc(solves[i].id)}">${formatSolve(solves[i])}</button></td><td>${formatTime(summary.ao5[i])}</td><td>${formatTime(summary.ao12[i])}</td></tr>`;
    this.list.innerHTML =
      `<table><thead><tr><th scope="col">#</th><th scope="col">Giờ</th><th scope="col">ao5</th><th scope="col">ao12</th></tr></thead><tbody>${rows}</tbody></table>
       ${hidden ? `<button type="button" class="more" data-more>Hiện thêm ${Math.min(hidden, NEXT_PAGE)} lượt</button>` : ""}`;
  }

  async editSolve(solve: Solve, number: number): Promise<{ remove: true } | { penalty: Penalty } | null> {
    const when = solve.at ? new Date(solve.at).toLocaleString("vi-VN", { dateStyle: "medium", timeStyle: "short" }) : "";
    const option = (p: Penalty, t: string): string =>
      `<label><input type="radio" name="penalty" value="${p}"${solve.penalty === p ? " checked" : ""}><span>${t}</span></label>`;
    const { action, form } = await openDialog(
      `<h2>Lượt ${number}: ${formatSolve(solve)}</h2><p class="soft">${esc(when)}</p>
       <p class="alg" lang="en">${esc(solve.scramble) || "Không có scramble"}</p>
       <div class="seg radios">${option(0, "OK")}${option(2, "+2")}${option(-1, "DNF")}</div>
       <div class="row end"><button value="remove">Xoá</button><button class="primary" value="ok">Lưu</button></div>`);
    if (action === "remove") return { remove: true };
    return action === "ok" ? { penalty: Number(form.get("penalty")) as Penalty } : null;
  }
  async editSession(session: Session, canDelete: boolean): Promise<{ remove: true } | { name: string } | null> {
    const { action, form } = await openDialog(
      `<h2>Sửa phiên</h2>
       <label class="field"><span>Tên</span><input name="name" value="${esc(session.name)}" maxlength="60" autocomplete="off"></label>
       <div class="row end"><button value="remove"${canDelete ? "" : " disabled"}>Xoá phiên</button><button class="primary" value="ok">Lưu</button></div>`);
    if (action === "remove") return { remove: true };
    const name = textOf(form, "name");
    return action === "ok" && name ? { name } : null;
  }
}
