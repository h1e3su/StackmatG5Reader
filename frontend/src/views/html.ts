/** Mọi chuỗi do người dùng nhập phải qua hàm này trước khi ghép vào HTML. */
export const esc = (s: string | number): string =>
  String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function find<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Thiếu phần tử ${selector}`);
  return el;
}
export const byId = <T extends HTMLElement = HTMLElement>(id: string): T => find<T>(`#${id}`);

/** Nút chứa điểm vừa bấm, nếu có. */
export const buttonOf = (e: Event): HTMLButtonElement | null =>
  (e.target as Element).closest<HTMLButtonElement>("button");
export const field = (form: HTMLFormElement, name: string): HTMLInputElement =>
  find<HTMLInputElement>(`[name="${name}"]`, form);
