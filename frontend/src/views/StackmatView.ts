import type { Connection, StackmatError } from "../models/StackmatModel";
import type { StackmatStatus } from "../models/stackmat/protocol";
import { byId } from "./html";

const BUTTON: Readonly<Record<Connection, string>> = {
  unsupported: "", off: "Kết nối timer", connecting: "Huỷ", on: "Ngắt timer", lost: "Ngắt timer",
};
export const STACKMAT_ERRORS: Readonly<Record<StackmatError, string>> = {
  "bluetooth-off": "Máy này chưa bật Bluetooth. Hãy bật Bluetooth rồi thử lại.",
  firmware: "ESP32 đang chạy bản chương trình khác với web. Hãy nạp lại StackmatBle.",
  failed: "Không kết nối được với timer. Hãy xem ESP32 đã có điện và chưa nối với máy khác, rồi thử lại.",
};

/** Nút kết nối timer Bluetooth và dòng tình trạng bên cạnh. */
export class StackmatView {
  private readonly root = byId("stackmat");
  private readonly button = byId("stackmat-toggle");
  private readonly text = byId("stackmat-status");

  bind(onToggle: () => void): void {
    this.button.addEventListener("click", onToggle);
  }
  show(connection: Connection, live: StackmatStatus | null): void {
    this.root.dataset.state = connection === "on" && live ? "live" : connection;
    this.button.hidden = connection === "unsupported";
    this.button.textContent = BUTTON[connection];
    const text = this.describe(connection, live);
    // Dòng này được trình đọc màn hình đọc lên, chỉ ghi khi thật sự đổi.
    if (this.text.textContent !== text) this.text.textContent = text;
  }
  private describe(connection: Connection, live: StackmatStatus | null): string {
    switch (connection) {
      case "unsupported": return "Trình duyệt này không nối được timer Bluetooth. Hãy dùng Edge hoặc Chrome.";
      case "off": return "Stackmat G5 qua Bluetooth";
      case "connecting": return "Đang kết nối…";
      case "lost": return "Mất kết nối, đang nối lại…";
      case "on":
        if (!live) return "Đã kết nối, chưa thấy tín hiệu timer";
        return live.simulated ? "Lượt thử, giờ không được ghi" : "Đang dùng timer";
    }
  }
}
