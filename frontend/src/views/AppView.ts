import { byId } from "./html";

export type PageName = "timer" | "cfop" | "webcam" | "class" | "video" | "admin" | "login";
const TITLES: Readonly<Record<PageName, string>> = { timer: "Bấm giờ", cfop: "CFOP", webcam: "Webcam", class: "Lớp học và bài tập", video: "Video bài giải", admin: "Quản trị", login: "Đăng nhập" };

/** Khung ngoài: thanh điều hướng, trang đang mở, cảnh báo lưu trữ. */
export class AppView {
  private readonly warning = byId("storage-warning");

  showPage(page: PageName): void {
    for (const name of Object.keys(TITLES)) byId(`page-${name}`).hidden = name !== page;
    document.body.classList.toggle("on-cfop", page === "cfop");
    document.querySelectorAll<HTMLElement>("[data-nav]").forEach((a) => {
      if (a.dataset.nav?.split(" ").includes(page)) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    document.title = `${TITLES[page]} · Cube Timer`;
    // Trả phím cách cho đồng hồ thay vì để nó bấm lại liên kết vừa chọn.
    if (page === "timer") (document.activeElement as HTMLElement | null)?.blur();
  }
  warnStorage(kind: "read" | "write"): void {
    this.warning.textContent = kind === "write"
      ? "Trình duyệt không lưu được dữ liệu (hết chỗ hoặc đang chặn lưu trữ). Hãy tải file sao lưu trong Cài đặt trước khi đóng trang."
      : "Trình duyệt đang chặn lưu trữ, kết quả sẽ mất khi bạn đóng trang.";
    this.warning.hidden = false;
  }
}
