import type { Feedback, StudentInfo } from "../models/account/api";
import { openDialog, textOf } from "./dialogs";
import { esc } from "./html";

const EMPTY: Feedback = { summary: "", stages: { cross: "", f2l: "", oll: "", pll: "" }, pauses: "", moves: "", good: [], improve: [], practice: [] };
const lines = (text: string): string[] => text.split("\n").map((l) => l.trim()).filter(Boolean);

/** Thầy cô sửa nhận xét, hoặc viết từ đầu. Trả về null nếu huỷ. */
export async function askFeedback(now: Feedback | null): Promise<Feedback | null> {
  const f = now ?? EMPTY;
  const area = (name: string, label: string, value: string, rows = 2): string =>
    `<label class="field"><span>${label}</span><textarea name="${name}" rows="${rows}" maxlength="1500">${esc(value)}</textarea></label>`;
  const { action, form } = await openDialog(
    `<h2>${now ? "Sửa nhận xét" : "Viết nhận xét"}</h2>
     <p class="soft">Mục nào để trống thì học sinh không thấy mục đó. Viết “giây 12.5” thì học sinh bấm vào để xem đúng lúc đó.</p>
     ${area("summary", "Nhận xét chung", f.summary, 3)}
     ${area("good", "Làm tốt, mỗi dòng một ý", f.good.join("\n"))}${area("improve", "Nên sửa, mỗi dòng một ý", f.improve.join("\n"))}${area("practice", "Bài luyện, mỗi dòng một bài", f.practice.join("\n"))}
     ${area("cross", "Cross", f.stages.cross)}${area("f2l", "F2L", f.stages.f2l)}${area("oll", "OLL", f.stages.oll)}${area("pll", "PLL", f.stages.pll)}
     ${area("pauses", "Chỗ dừng tay", f.pauses)}${area("moves", "Số bước", f.moves)}
     <div class="row end"><button value="">Huỷ</button><button class="primary" value="ok">Lưu</button></div>`, undefined, "wide");
  if (action !== "ok") return null;
  const t = (name: string): string => textOf(form, name);
  return {
    summary: t("summary"), stages: { cross: t("cross"), f2l: t("f2l"), oll: t("oll"), pll: t("pll") }, pauses: t("pauses"), moves: t("moves"),
    good: lines(t("good")), improve: lines(t("improve")), practice: lines(t("practice")),
  };
}

/** Thầy cô chọn em nào được dùng AI. Trả về null nếu huỷ. */
export async function askAdults(students: readonly StudentInfo[], fake: boolean): Promise<Set<string> | null> {
  const { action, form } = await openDialog(
    `<h2>Ai được dùng AI</h2>
     <p>Chỉ đánh dấu em mà bạn biết chắc đã đủ 18 tuổi. Google không cho dùng Gemini API với người dưới 18 tuổi.</p>
     <p class="soft">Video của em được đánh dấu sẽ được gửi tới Google mỗi khi em đồng ý lúc nộp bài. Các em khác vẫn nộp video được, và thầy cô nhận xét.${fake ? " Bản chạy thử này dùng AI giả nên không gửi gì ra ngoài." : ""}</p>
     ${students.length ? `<div class="checks">${students.map((s) => `<label class="check"><input type="checkbox" name="adult" value="${esc(s.id)}"${s.aiAllowed ? " checked" : ""}><span>${esc(s.name)} <span class="soft">${esc(s.username)}</span></span></label>`).join("")}</div>` : `<p class="empty">Chưa có học sinh nào.</p>`}
     <div class="row end"><button value="">Huỷ</button><button class="primary" value="ok"${students.length ? "" : " disabled"}>Lưu</button></div>`);
  return action === "ok" ? new Set(form.getAll("adult").map(String)) : null;
}
