import type { User } from "../models/account/api";
import type { LocalExtras } from "../models/account/changes";
import type { SyncState } from "../models/account/SyncModel";
import { openDialog } from "./dialogs";
import { byId, esc } from "./html";

const roleLabel = ({ role, admin }: User): string => (admin ? "Quản trị viên" : role === "teacher" ? "Thầy cô" : "Học sinh");
export type AccountAction = "signIn" | "import" | "password" | "logout" | "";

function syncText(state: SyncState, pending: number, problem: string): string {
  const left = pending ? `Còn ${pending} thay đổi chưa gửi.` : "";
  return {
    synced: "Mọi kết quả đã được lưu vào tài khoản.",
    waiting: "Đang lưu vào tài khoản…",
    offline: `Chưa nối được máy chủ. ${left} Kết quả vẫn được giữ trên máy này và sẽ tự gửi khi nối lại được.`,
    signedOut: `Phiên đăng nhập đã hết. ${left} Kết quả vẫn được giữ trên máy này, đăng nhập lại để gửi lên.`,
    refused: `Máy chủ chưa nhận dữ liệu: ${esc(problem)} ${left}`,
  }[state];
}
export const extrasText = ({ solves, algs }: LocalExtras): string =>
  [solves && `${solves} lượt giải`, algs && `${algs} công thức`].filter(Boolean).join(" và ");

export async function showAccount(user: User, state: SyncState, pending: number, problem: string, extras: LocalExtras): Promise<AccountAction> {
  const left = extrasText(extras), expired = state === "signedOut";
  const { action } = await openDialog(
    `<h2>${esc(user.name)}</h2><p class="soft">${roleLabel(user)}, tên đăng nhập ${esc(user.username)}</p>
     <p>${syncText(state, pending, problem)}</p>
     ${left ? `<div class="setup"><p>Trên máy này có ${left} từ lúc chưa đăng nhập, chưa có trong tài khoản.</p><button value="import">Đưa vào tài khoản</button></div>` : ""}
     <div class="row end">${expired ? "" : `<button value="password">Đổi mật khẩu</button>`}<button value="logout">Đăng xuất</button>
     ${expired ? `<button class="primary" value="signIn">Đăng nhập lại</button>` : `<button class="primary" value="">Đóng</button>`}</div>`);
  return action as AccountAction;
}
export async function askImport(user: User, extras: LocalExtras): Promise<boolean> {
  const { action } = await openDialog(
    `<h2>Đưa kết quả trên máy này vào tài khoản?</h2>
     <p>Máy này có ${extrasText(extras)} từ lúc chưa đăng nhập. Nếu đó là của bạn, web sẽ chép vào tài khoản ${esc(user.name)}.</p>
     <p class="soft">Bản trên máy vẫn được giữ nguyên. Nếu đây là máy dùng chung và kết quả là của người khác, hãy bỏ qua.</p>
     <div class="row end"><button value="">Bỏ qua</button><button class="primary" value="ok">Đưa vào tài khoản</button></div>`);
  return action === "ok";
}

/** Nút tài khoản và mục lớp học trên thanh điều hướng. */
export function renderAccountBar(user: User | null, newcomer: boolean, expired: boolean): void {
  const label = expired ? "Đăng nhập lại" : user ? user.name : newcomer ? "Đặt mật khẩu" : "Đăng nhập";
  const button = byId("open-account"), nav = byId<HTMLAnchorElement>("nav-class");
  byId("account-name").textContent = label;
  button.title = user ? `${user.name}, ${roleLabel(user)}` : label;
  button.classList.toggle("alert", expired);
  nav.hidden = !user;
  // Quản trị mở lớp của chính mình từ trang quản trị, nên thanh trên không cần thêm mục.
  nav.textContent = user?.admin ? "Quản trị" : user?.role === "teacher" ? "Lớp học" : "Bài tập";
  nav.href = user?.admin ? "#admin" : "#class";
}
export const onOpenAccount = (open: () => void): void =>
  byId("open-account").addEventListener("click", (e) => {
    if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
    open();
  });
