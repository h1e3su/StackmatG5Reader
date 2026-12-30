import { movesText, type Move } from "../models/cube/algorithm";
import type { ColorsProblem } from "../models/cube/colors";
import type { CubeStage } from "../models/CfopModel";
import type { CameraSide } from "../models/types";
import { blend, IDENTITY, multiply, rotation, SHOW_FACE, type Mat3 } from "../models/vision/pose";
import type { Twist } from "../models/vision/poseFit";
import { TOP_WHEN_SHOWN, type Seen } from "../models/WebcamModel";
import { caseHref } from "./CaseListView";
import type { CameraProblem } from "./CameraView";
import { drawCube } from "./cube3d";
import { caseSvg, COLOR_NAMES, FACE_COLORS, NET } from "./cubeSvg";
import { buttonOf, byId, esc, find } from "./html";

export type CoverState = { kind: "off" } | { kind: "asking" } | { kind: "problem"; problem: CameraProblem };
export interface ScanInfo {
  target: number;
  seen: Seen;
  cameraOn: boolean;
  /** Màu CSS đã chụp được ở 54 ô; null là chưa chụp. */
  shot: readonly (string | null)[];
  /** Web đang tự quét lại vì mất dấu. `found`: vừa thấy một thứ giống khối đang nhớ. `outdated`: khối chắc chắn đã khác. `moves`: những bước đã đọc trước đó. */
  lost: { found: boolean; outdated: boolean; moves: readonly Move[] } | null;
}
export interface TrackInfo {
  cameraOn: boolean;
  missing: boolean;
  wavering: boolean;
  tooFlat: boolean;
  slow: boolean;
  side: CameraSide;
  holding: { top: number; front: number } | null;
  moves: readonly Move[];
  stage: CubeStage;
  /** Công thức chính của hình đang có, nếu người dùng đã nhập hoặc có gợi ý. */
  alg: string | null;
  scramble: { text: string; matches: boolean } | null;
}
interface WebcamHandlers {
  onStart(): void;
  onStop(): void;
  onRecord(): void;
  onSide(side: CameraSide): void;
  onCapture(): void;
  onRetake(face: number): void;
  onRestart(): void;
  onPaint(cell: number, color: number): void;
  onAcceptColors(): void;
  onClearMoves(): void;
}

const PROBLEMS: Readonly<Record<CameraProblem, string>> = {
  blocked: "Trình duyệt đang chặn webcam. Bấm biểu tượng bên trái thanh địa chỉ, cho phép dùng camera, rồi thử lại.",
  missing: "Không tìm thấy webcam nào. Hãy cắm webcam rồi thử lại.",
  busy: "Không mở được webcam. Có thể ứng dụng khác đang dùng nó; hãy tắt ứng dụng đó rồi thử lại.",
  insecure: "Trình duyệt chỉ cho dùng webcam khi mở trang qua https hoặc localhost.",
  unplugged: "Webcam vừa ngắt kết nối.",
  unknown: "Không mở được webcam. Hãy thử lại, hoặc dùng Chrome hay Edge.",
};
const COLOR_PROBLEMS: Readonly<Record<ColorsProblem, string>> = {
  count: "Mỗi màu phải có đúng 9 ô.",
  pieces: "Có mảnh không tồn tại trên khối thật, nên vẫn còn ô sai màu.",
  parity: "Đủ màu nhưng không thể xoay ra khối này. Vẫn còn ô sai màu, hoặc khối của bạn từng bị vặn góc hay lắp sai.",
};
/** Webcam laptop nằm ngay trước mặt nên dễ chỉ thấy mỗi mặt sau của khối: lớp nào xoay ở phía khuất thì web không biết. */
const FACING_TIPS: readonly string[] = [
  "Để laptop chếch sang một bên chừng 40°, hoặc cầm khối thấp hơn camera, để webcam thấy hai, ba mặt.",
  "Cầm khối cách webcam chừng 25 đến 50 cm, và cất các khối Rubik khác khỏi khung hình.",
];
const capital = (s: string): string => s[0].toUpperCase() + s.slice(1);
/** Khối mẫu hơi nghiêng để thấy cả mặt trên. */
const TILT: Mat3 = multiply(rotation(0.42, 0, 0), rotation(0, -0.42, 0));

/** Phần quanh khung webcam: hướng dẫn, khối 3D, sửa màu, danh sách bước. */
export class WebcamView {
  private readonly cover = byId("cover");
  private readonly info = byId("cube-info");
  private readonly canvas = byId<HTMLCanvasElement>("cube3d");
  private readonly status = byId("cam-status");
  private readonly drawn = new WeakMap<Element, string>();
  private brush = 0;
  private shown: Mat3 = IDENTITY;

  get visible(): boolean {
    return !byId("page-webcam").hidden;
  }

  bind(on: WebcamHandlers): void {
    this.cover.addEventListener("click", (e) => { if (buttonOf(e)) on.onStart(); });
    byId("camera-off").addEventListener("click", () => on.onStop());
    byId("camera-record").addEventListener("click", () => on.onRecord());
    byId("cam-side").addEventListener("click", (e) => {
      const side = buttonOf(e)?.dataset.side;
      if (side) on.onSide(side as CameraSide);
    });
    this.info.addEventListener("click", (e) => {
      const { act, face, cell, color } = buttonOf(e)?.dataset ?? {};
      if (act === "capture") on.onCapture();
      else if (act === "restart") on.onRestart();
      else if (act === "clear") on.onClearMoves();
      else if (act === "accept") on.onAcceptColors();
      else if (face) on.onRetake(Number(face));
      else if (cell) on.onPaint(Number(cell), this.brush);
      else if (color) {
        this.brush = Number(color);
        this.info.querySelectorAll<HTMLElement>("[data-color]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.color === color)));
      }
    });
  }

  /** Chỉ thay HTML khi thật sự khác, để không mất nút đang được chọn bằng bàn phím. */
  private fill(el: Element, html: string): void {
    if (this.drawn.get(el) === html) return;
    this.drawn.set(el, html);
    const active = document.activeElement, key = el.contains(active) ? this.keyOf(active as HTMLElement) : null;
    el.innerHTML = html;
    if (key) el.querySelector<HTMLElement>(key)?.focus({ preventScroll: true });
  }
  private keyOf(el: HTMLElement): string | null {
    const [name, value] = Object.entries(el.dataset)[0] ?? [];
    return name ? `[data-${name}="${value}"]` : null;
  }

  showCover(state: CoverState | null): void {
    this.cover.hidden = state === null;
    byId("cam-bar").hidden = state !== null;
    if (!state) return;
    const button = (label: string): string => `<button type="button" class="primary">${label}</button>`;
    this.fill(this.cover, state.kind === "asking" ? "<p>Hãy cho phép trang này dùng webcam…</p>"
      : state.kind === "problem" ? `<p role="alert">${PROBLEMS[state.problem]}</p>${button("Thử lại")}`
        : `<p>Hình ảnh chỉ được đọc ngay trên máy bạn, không gửi đi đâu. Web chỉ lưu hình khi bạn bấm “Ghi 10 giây”.</p>${button("Bật webcam")}`);
  }
  /** Số giây còn lại, đang lưu, hoặc null khi không ghi. */
  showRecording(state: number | "saving" | null): void {
    const button = byId<HTMLButtonElement>("camera-record");
    button.classList.toggle("recording", typeof state === "number");
    button.disabled = state === "saving";
    button.textContent = state === null ? "Ghi 10 giây" : state === "saving" ? "Đang lưu…" : `Dừng ghi (${state})`;
  }
  showSide(side: CameraSide): void {
    find("#cam-side").querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.side === side)));
  }
  private say(text: string, tone: "" | "ok" | "bad" = ""): void {
    if (this.status.textContent !== text) this.status.textContent = text;
    this.status.className = `cam-status ${tone}`;
  }
  private tips(lines: readonly string[]): void {
    this.fill(byId("cam-tips"), lines.length ? `<h2>Để đọc đúng hơn</h2><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>` : "");
  }

  // ---------- Quét ----------
  showScan({ target, seen, cameraOn, shot, lost }: ScanInfo): void {
    const taken = [0, 1, 2, 3, 4, 5].filter((f) => shot[f * 9]), done = taken.length, name = COLOR_NAMES[target];
    const picture = (f: number): string => `<span class="face">${shot.slice(f * 9, f * 9 + 9).map((c) => `<i style="background:${c}"></i>`).join("")}</span>`;
    this.canvas.hidden = false;
    this.canvas.setAttribute("aria-label", `Cách cầm khối: tâm ${name} hướng về webcam, tâm ${COLOR_NAMES[TOP_WHEN_SHOWN[target]]} ở trên`);
    drawCube(this.canvas, { r: multiply(TILT, SHOW_FACE[target]), twist: null, colors: shot.map((c, i) => c ?? (i % 9 === 4 ? FACE_COLORS[Math.floor(i / 9)] : null)) });
    if (!cameraOn) this.say("");
    else if (lost?.found) this.say("Có vẻ nhận ra khối rồi. Nghiêng cho webcam thấy ba mặt để chắc chắn.");
    else if (seen.kind === "far") this.say(`Khối đang ở xa quá. Đưa mặt ${name} lại gần webcam, chừng một gang tay rưỡi.`);
    else if (seen.kind === "holding") this.say("Giữ yên…", "ok");
    else if (seen.kind === "unsure" && lost) this.say("Giữ yên thêm một chút.");
    else if (seen.kind === "nothing" && lost) this.say(done ? `Đang tự quét lại, đã có ${done}/6 mặt. Đưa mặt ${name} ra trước webcam.` : `Mất dấu khối. Đưa mặt ${name} ra trước webcam, web tự quét lại.`, done ? "" : "bad");
    else if (seen.kind === "unsure") this.say("Giữ yên thêm một chút, hoặc bấm “Chụp mặt này”.");
    else if (seen.kind === "done") this.say(`Đã chụp mặt ${COLOR_NAMES[seen.face]}. Đưa tiếp mặt ${name}.`, "ok");
    else this.say(`Mặt ${done + 1}/6: đưa mặt ${name} ra trước webcam, tâm ${COLOR_NAMES[TOP_WHEN_SHOWN[target]]} ở trên.`);
    if (lost) {
      this.fill(this.info,
        `<h1>Mất dấu, đang tự quét lại: ${done} / 6 mặt</h1>
         <p>Đưa từng mặt ra như lúc đầu, mỗi mặt giữ yên một nhịp. Thứ tự nào cũng được; mặt nên đưa tiếp có <b>tâm ${name}</b>.</p>
         <p class="soft">${lost.outdated ? "Nếu chỉ lỡ vài bước thì ba, bốn mặt là đủ" : "Khối vẫn y như lúc mất dấu thì khỏi đưa từng mặt; chỉ lỡ vài bước thì ba, bốn mặt là đủ"}: cầm nghiêng cho webcam thấy ba mặt, web tự bám tiếp.</p>
         ${done ? `<h2>Đã chụp</h2><div class="shots">${taken.map((f) => `<div class="shot">${picture(f)}${capital(COLOR_NAMES[f])}</div>`).join("")}</div>` : ""}
         ${lost.moves.length ? `<section><h2>Các bước trước khi mất dấu</h2><p class="alg moves" lang="en">${esc(movesText(lost.moves))}</p></section>` : ""}
         <div class="row"><button type="button" data-act="restart">Quét lại từ đầu</button></div>`);
      this.tips(["Ngồi chỗ đủ sáng, tránh để đèn chiếu thẳng làm nhãn bị loá.", "Cầm ở mép, đừng để ngón tay che ô nào.", "Đừng xoay lớp nào trong lúc quét. Lỡ xoay thì web tự bỏ các mặt đã chụp và chụp lại."]);
      return;
    }
    this.fill(this.info,
      `<h1>Quét khối: mặt ${done + 1} / 6</h1>
       <p>Đưa mặt có <b>tâm ${name}</b> về phía webcam, <b>tâm ${COLOR_NAMES[TOP_WHEN_SHOWN[target]]} ở trên</b>. Khối ở đâu trong hình cũng được, cách webcam chừng một đến hai gang tay. Web tự chụp ngay khi thấy rõ.</p>
       <div class="row"><button type="button" data-act="capture"${cameraOn ? "" : " disabled"}>Chụp mặt này</button>
       ${done ? `<button type="button" data-act="restart">Quét lại từ đầu</button>` : ""}</div>
       ${done ? `<h2>Đã chụp</h2><div class="shots">${taken.map((f) =>
         `<button type="button" data-face="${f}" aria-label="Chụp lại mặt tâm ${COLOR_NAMES[f]}">${picture(f)}Chụp lại</button>`).join("")}</div>` : ""}`);
    this.tips(["Ngồi chỗ đủ sáng, tránh để đèn chiếu thẳng làm nhãn bị loá.", "Cầm ở mép, đừng để ngón tay che ô nào.", "Web không tự chụp thì canh mặt khối vừa ô vuông nét đứt rồi bấm “Chụp mặt này”."]);
  }

  // ---------- Sửa màu ----------
  showFix(colors: readonly number[], problem: ColorsProblem | null): void {
    this.canvas.hidden = true;
    this.say(problem ? "Đã quét đủ sáu mặt nhưng có ô bị đọc sai màu." : "Màu đã hợp lệ.", problem ? "" : "ok");
    const cells = colors.map((c, i) => {
      const f = Math.floor(i / 9), [x, y] = Object.values(NET)["ULFRBD".indexOf("URFDLB"[f])], k = i % 9;
      const at = `grid-area:${y * 3 + Math.floor(k / 3) + 1}/${x * 3 + (k % 3) + 1};background:${FACE_COLORS[c]}`;
      return k === 4 ? `<button type="button" class="again" data-face="${f}" style="${at}" title="Chụp lại mặt này" aria-label="Chụp lại mặt tâm ${COLOR_NAMES[f]}">↻</button>`
        : `<button type="button" data-cell="${i}" style="${at}" aria-label="Mặt ${COLOR_NAMES[f]}, ô ${k + 1}: ${COLOR_NAMES[c]}"></button>`;
    }).join("");
    this.fill(this.info,
      `<h1>Sửa ô sai màu</h1>
       <p>So với khối thật, chọn màu đúng rồi bấm vào ô sai. Sai cả một mặt thì bấm ↻ ở giữa để chụp lại mặt đó.</p>
       <div class="brushes" role="group" aria-label="Màu để sửa">${FACE_COLORS.map((c, i) =>
         `<button type="button" data-color="${i}" aria-pressed="${i === this.brush}"><i style="background:${c}"></i>${capital(COLOR_NAMES[i])} <span class="soft">${colors.filter((v) => v === i).length}</span></button>`).join("")}</div>
       <div class="paint-net">${cells}</div>
       <p class="${problem ? "bad" : "ok"}">${problem ? COLOR_PROBLEMS[problem] : "Khối hợp lệ."}</p>
       <div class="row"><button type="button" class="primary" data-act="accept"${problem ? " disabled" : ""}>Bắt đầu bám theo khối</button>
       <button type="button" data-act="restart">Quét lại từ đầu</button></div>
       <p class="soft">Lưới trải phẳng: mặt trắng ở trên, mặt xanh lá ở giữa, mặt vàng ở dưới.</p>`);
    this.tips([]);
  }

  // ---------- Bám theo ----------
  showTrack(t: TrackInfo): void {
    this.canvas.hidden = false;
    this.canvas.setAttribute("aria-label", "Khối 3D xoay theo khối thật");
    if (!t.cameraOn) this.say("");
    else if (t.missing) this.say("Mất dấu khối. Đừng xoay lớp nào, giữ khối yên một nhịp cho webcam thấy ba mặt.", "bad");
    else if (t.wavering) this.say("Thấy khối chập chờn, web đang tìm lại. Khoan xoay, nghiêng cho webcam thấy ba mặt.");
    else if (t.tooFlat) this.say("Nghiêng khối để webcam thấy ba mặt. Chỉ thấy một mặt thì dễ sót bước.");
    else if (t.slow) this.say("Webcam đang cho quá ít hình mỗi giây nên dễ sót bước. Hãy bật thêm đèn, hoặc xoay chậm lại.");
    else this.say("Đang bám theo khối. Xoay từng bước một.", "ok");
    this.fill(this.info,
      `<p class="soft caption">Khối nhìn từ phía webcam.${t.side === "front" ? " Hình webcam thì được lật như soi gương." : ""}</p>
       <section><div class="row between"><h2>Các bước đã xoay</h2>${t.moves.length ? `<button type="button" class="link" data-act="clear">Xoá danh sách</button>` : ""}</div>
         ${t.moves.length ? `<p class="alg moves" lang="en">${esc(movesText(t.moves))}</p>` : `<p class="soft">Chưa có bước nào.</p>`}
         ${t.holding ? `<p class="soft">Bạn đang cầm: ${COLOR_NAMES[t.holding.top]} ở trên, ${COLOR_NAMES[t.holding.front]} trước mặt bạn.</p>` : ""}</section>
       <section><h2>Trên khối đang có</h2>${this.stageHtml(t)}</section>
       ${t.scramble ? `<section><h2>Scramble hiện tại</h2><p class="alg" lang="en">${esc(t.scramble.text)}</p>
         <p class="${t.scramble.matches ? "verdict ok" : "soft"}">${t.scramble.matches ? "Khối thật khớp với scramble này" : "Khối thật chưa khớp. Scramble tính từ khối đã giải, trắng ở trên, xanh lá trước mặt."}</p></section>` : ""}
       <div class="row"><button type="button" data-act="restart">Quét lại khối</button></div>`);
    this.tips([...(t.side === "front" ? FACING_TIPS : []), "Cứ quay, lật cả khối thoải mái: web tự tìm lại. Nhưng dòng chữ dưới hình đang đỏ thì khoan xoay lớp.", "Đỏ quá 4 giây thì web tự quét lại, không cần bấm gì: đưa từng mặt ra, lỡ ít bước thì ba, bốn mặt là đủ.", "Cầm bằng đầu ngón tay ở các mép, chừa ba mặt cho webcam thấy.", "Nhìn rõ hơn mà thấy đoán sai thì web tự sửa lại những bước cuối trong danh sách.",
      "Danh sách sai hoặc sót bước thì bấm “Quét lại khối”: web tính tiếp từ trạng thái nó đang nhớ."]);
  }
  private stageHtml({ stage, alg }: TrackInfo): string {
    if (stage.kind === "solved") return `<p class="verdict ok">Khối đã giải xong</p>`;
    if (stage.kind === "align") return "<p>Chỉ còn xoay một lớp ngoài là xong.</p>";
    if (stage.kind === "other") return `<p class="soft">Chưa tới bước F2L cuối, nên chưa có hình nào để nhận.</p>`;
    const { case: c, also, bottom } = stage;
    return `<div class="found">${caseSvg(c, "")}<div><p><b>${esc(c.name)}</b> <span class="soft">đáy ${COLOR_NAMES[bottom]}</span></p>
      ${alg ? `<p class="alg" lang="en">${esc(alg)}</p>` : `<p class="soft">Bạn chưa nhập công thức cho hình này.</p>`}
      <p><a href="${caseHref(c)}">Mở hình này</a>${also ? `, hoặc <a href="${caseHref(also)}">${esc(also.name)}</a>` : ""}</p></div></div>`;
  }
  /** Khối 3D: đi theo tư thế đo được nhưng làm mượt để không rung. */
  drawCube(r: Mat3, twist: Twist | null, colors: readonly number[]): void {
    this.shown = blend(this.shown, r, 0.4);
    drawCube(this.canvas, { r: this.shown, twist, colors: colors.map((c) => FACE_COLORS[c]) });
  }
}
