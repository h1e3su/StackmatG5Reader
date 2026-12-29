import { byId } from "./html";

/** Thông báo ngắn ở cuối màn hình, có thể kèm nút Hoàn tác. */
export class ToastView {
  private readonly root = byId("toast");
  private timer: ReturnType<typeof setTimeout> | undefined;

  show(text: string, undo?: () => void): void {
    const span = document.createElement("span");
    span.textContent = text;
    this.root.replaceChildren(span);
    if (undo) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Hoàn tác";
      button.onclick = () => { this.root.hidden = true; undo(); };
      this.root.append(button);
    }
    this.root.hidden = false;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.root.hidden = true; }, undo ? 8000 : 3500);
  }
}
