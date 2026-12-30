import type { Feedback, Review, SolveMeasures } from "../models/account/api";
import { formatTime } from "../models/stats";
import { esc } from "./html";
import { badge } from "./pageParts";

/** Các mảnh dùng chung của trang nộp video và trang xem nhận xét. Số lẻ viết bằng dấu chấm như thời gian ở đồng hồ. */
export const megabytes = (size: number): string => `${(size / 1024 / 1024).toFixed(1)} MB`;
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} giây`;
/** Một lúc trong video, viết giống cách AI viết. */
const moment = (ms: number): string => `giây ${(ms / 1000).toFixed(1)}`;

/** Tình trạng của bài, theo cái người xem cần biết: đã có nhận xét chưa. */
export function statusBadge(r: Review): string {
  if (r.status === "asking") return badge("warn", "AI đang xem");
  if (r.editedBy) return badge("ok", "Thầy cô đã nhận xét");
  if (r.feedback) return badge("ok", "AI đã nhận xét");
  return r.status === "failed" ? badge("bad", "AI chưa xem được") : badge("warn", "Chờ thầy cô");
}

/** Nút nhảy tới một lúc trong video. */
const jump = (ms: number, label: string, seek: boolean): string =>
  seek ? `<button type="button" class="link" data-act="seek" data-id="${ms}" data-key="seek:${ms}" title="Xem lúc này trong video">${label}</button>` : label;
/** "giây 12.5" trong lời nhận xét thành nút nhảy tới đó. */
const withJumps = (text: string, total: number, seek: boolean): string =>
  esc(text).replace(/(giây(?: thứ)? )(\d{1,3}(?:[.,]\d{1,2})?)(?![\d.,]*\d)/gi, (all, _word, at: string) => {
    const ms = Math.round(Number(at.replace(",", ".")) * 1000);
    return ms <= total ? jump(ms, all, seek) : all;
  });

const STAGES = [["cross", "Cross"], ["f2l", "F2L"], ["oll", "OLL"], ["pll", "PLL"]] as const;
/** Mỗi giai đoạn dài bao lâu; chỉ có giai đoạn nào biết cả hai đầu. */
function stageLengths(m: SolveMeasures): { name: string; from: number; length: number }[] {
  const ends = [0, m.cross, m.f2l, m.oll, m.oll === null ? null : m.total];
  return STAGES.flatMap(([, name], i) => {
    const from = ends[i], to = ends[i + 1];
    return from === null || to === null ? [] : [{ name, from, length: to - from }];
  });
}
const part = (ms: number, total: number): string => `${((100 * ms) / total).toFixed(2)}%`;

/**
 * Số đo, luôn kèm chữ cho biết ai đo. Thứ không đo được thì nói thẳng là không đo được.
 * @param why vì sao không đếm được bước, khi biết
 */
export function measuresHtml(m: SolveMeasures, seek: boolean, why = ""): string {
  const stages = stageLengths(m), rest = (m.pauses ?? []).reduce((n, p) => n + p.length, 0);
  const bar = stages.length || m.pauses?.length ? `<div class="solve-bar" aria-hidden="true">
      ${stages.map((s) => `<i style="left:${part(s.from, m.total)};width:${part(s.length, m.total)}">${s.length / m.total > 0.09 ? s.name : ""}</i>`).join("")}
      ${(m.pauses ?? []).map((p) => `<b style="left:${part(p.at, m.total)};width:${part(p.length, m.total)}"></b>`).join("")}</div>` : "";
  const row = (label: string, value: string, note = ""): string => `<tr><th scope="row">${label}</th><td>${value}${note ? ` <span class="soft">${note}</span>` : ""}</td></tr>`;
  return `${bar}<table class="measures"><tbody>
    ${row("Cả lượt giải", formatTime(m.total))}
    ${stages.length ? stages.map((s) => row(s.name, formatTime(s.length), seek ? `từ ${jump(s.from, moment(s.from), true)}` : "")).join("") : row("Từng giai đoạn", "Không đo được", "vì chưa đánh dấu các mốc.")}
    ${m.pauses === null ? row("Dừng tay", "Không đo được") : row("Dừng tay", m.pauses.length ? `${m.pauses.length} chỗ, tổng ${seconds(rest)}` : "Không có chỗ nào đáng kể",
    m.pauses.length ? `<br>${m.pauses.slice(0, 12).map((p) => `${jump(p.at, moment(p.at), seek)}: ${seconds(p.length)}`).join("; ")}${m.pauses.length > 12 ? "…" : ""}` : "")}
    ${m.moves === null ? row("Số bước", "Không đo được", why) : row("Số bước", `${m.moves} bước`, `${(m.moves / (m.total / 1000)).toFixed(1)} bước mỗi giây`)
    + row("Xoay thừa", m.wasted ? `${m.wasted} bước xoay đi rồi xoay lại` : "Không có") + row("Xoay cả khối", `${m.rotations ?? 0} lần`)}
    </tbody></table>
    <p class="soft small">${[
    m.stagesBy === "web" ? "Các giai đoạn do web đọc từ video." : m.stagesBy === "student" ? "Các giai đoạn do người nộp tự đánh dấu trên video." : "",
    m.pausesBy === "motion" ? "Chỗ dừng tay là ước lượng: web tìm những lúc hình gần như đứng yên." : m.pausesBy === "moves" ? "Chỗ dừng tay là khoảng trống giữa hai bước web nhận ra." : "",
  ].filter(Boolean).join(" ")}</p>`;
}

export function feedbackHtml(f: Feedback, total: number, seek: boolean): string {
  const say = (text: string): string => withJumps(text, total, seek).replaceAll("\n", "<br>");
  const list = (title: string, items: readonly string[]): string => (items.length ? `<h3>${title}</h3><ul>${items.map((i) => `<li>${say(i)}</li>`).join("")}</ul>` : "");
  const one = (title: string, text: string): string => (text ? `<h3>${title}</h3><p>${say(text)}</p>` : "");
  return `${f.summary ? `<p>${say(f.summary)}</p>` : ""}
    ${list("Làm tốt", f.good)}${list("Nên sửa", f.improve)}${list("Bài luyện", f.practice)}
    ${STAGES.map(([key, name]) => one(name, f.stages[key])).join("")}${one("Chỗ dừng tay", f.pauses)}${one("Số bước", f.moves)}`;
}
