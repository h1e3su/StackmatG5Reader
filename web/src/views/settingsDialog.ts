import type { Settings, Theme } from "../models/types";
import { openDialog } from "./dialogs";
import { byId, find } from "./html";

export type SettingsAnswer = { kind: "save"; settings: Settings } | { kind: "restore"; file: File };

const HOLD_LABELS: readonly [number, string][] = [[0, "Không cần giữ"], [300, "0,3 giây"], [550, "0,55 giây (giống Stackmat)"], [1000, "1 giây"]];
const THEME_LABELS: readonly [Theme, string][] = [["auto", "Theo hệ thống"], ["light", "Sáng"], ["dark", "Tối"]];

/** @param signedIn dữ liệu đang mở là của tài khoản, không chỉ nằm trên máy này */
export async function askSettings(current: Settings, signedIn: boolean, onBackup: () => void): Promise<SettingsAnswer | null> {
  const options = (list: readonly (readonly [string | number, string])[], value: string | number): string =>
    list.map(([v, label]) => `<option value="${v}"${v === value ? " selected" : ""}>${label}</option>`).join("");
  const check = (name: string, label: string, on: boolean): string =>
    `<label class="check"><input type="checkbox" name="${name}"${on ? " checked" : ""}><span>${label}</span></label>`;
  let file: File | undefined;
  const { action, form } = await openDialog(
    `<h2>Cài đặt</h2>
     <label class="field"><span>Thời gian giữ phím trước khi được thả</span><select name="hold">${options(HOLD_LABELS, current.hold)}</select></label>
     ${check("inspection", "Quan sát 15 giây trước khi giải", current.inspection)}
     ${check("hideRunning", "Ẩn số khi đang giải", current.hideRunning)}
     <label class="field"><span>Giao diện</span><select name="theme">${options(THEME_LABELS, current.theme)}</select></label>
     <h3>Sao lưu</h3>
     <p class="soft">${signedIn ? "Kết quả và công thức được lưu trong tài khoản của bạn. File sao lưu là bản để bạn tự giữ."
    : "Kết quả và công thức chỉ nằm trong trình duyệt này. Hãy tải file sao lưu nếu bạn sắp xoá dữ liệu duyệt web hoặc đổi máy."}</p>
     <div class="row"><button type="button" id="backup">Tải file sao lưu</button><button type="button" id="restore">Khôi phục từ file</button><input type="file" id="file" accept="application/json,.json" hidden></div>
     <div class="row end"><button value="">Huỷ</button><button class="primary" value="ok">Lưu</button></div>`,
    (d) => {
      const picker = find<HTMLInputElement>("#file", d);
      find("#backup", d).onclick = onBackup;
      find("#restore", d).onclick = () => picker.click();
      picker.onchange = () => { file = picker.files?.[0]; if (file) d.close("restore"); };
    });
  if (action === "restore" && file) return { kind: "restore", file };
  if (action !== "ok") return null;
  return {
    kind: "save",
    settings: {
      ...current,
      hold: Number(form.get("hold")),
      inspection: form.has("inspection"),
      hideRunning: form.has("hideRunning"),
      theme: form.get("theme") as Theme,
    },
  };
}
export function downloadFile(name: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const onOpenSettings = (open: () => void): void =>
  byId("open-settings").addEventListener("click", (e) => {
    if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
    open();
  });
