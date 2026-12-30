import { esc } from "./html";

/** Các mảnh dùng chung của trang lớp học và trang quản trị. */
export const day = (at: number): string => new Date(at).toLocaleDateString("vi-VN");
export const badge = (kind: "ok" | "warn" | "bad", text: string): string => `<span class="badge ${kind}">${text}</span>`;
/** Nút có data-act để trang nhận ra việc phải làm, và data-key để giữ chỗ đang chọn khi vẽ lại. */
export const actionButton = (action: string, id: string, label: string, extra = ""): string =>
  `<button type="button" data-act="${action}" data-id="${esc(id)}" data-key="${action}:${esc(id)}"${extra}>${label}</button>`;
export const problemHtml = (text: string, signedOut: boolean): string =>
  `<section class="panel"><p role="alert">${esc(text)}</p><div class="row">${signedOut ? actionButton("sign-in", "", "Đăng nhập lại") : actionButton("retry", "", "Thử lại")}</div></section>`;
export const LOADING = `<p class="empty" role="status">Đang tải…</p>`;

/** Vẽ lại cả trang nhưng giữ chỗ đang chọn bằng bàn phím và những mục đang mở. */
export function redraw(page: HTMLElement, html: string): void {
  const active = document.activeElement;
  const key = active instanceof HTMLElement && page.contains(active) ? active.dataset.key : undefined;
  const open = new Set([...page.querySelectorAll<HTMLDetailsElement>("details[open]")].map((d) => d.dataset.open));
  page.innerHTML = html;
  page.querySelectorAll<HTMLDetailsElement>("details").forEach((d) => { d.open = open.has(d.dataset.open); });
  if (key) [...page.querySelectorAll<HTMLElement>("[data-key]")].find((e) => e.dataset.key === key)?.focus({ preventScroll: true });
}
