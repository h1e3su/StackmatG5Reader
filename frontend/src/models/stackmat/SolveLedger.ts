import type { KeyValueStore } from "../DataStore";
import type { SolveHistory, SolveRecord } from "./protocol";

interface Mark {
  bootId: number;
  seq: number;
}
const KEY = "cubetimer.stackmat";

/**
 * Nhớ lần giải cuối cùng đã nhận từ ESP32 để mỗi lần chỉ được ghi một lần.
 * Mốc luôn đọc lại từ bộ nhớ trình duyệt, vì hai tab có thể cùng nối tới một timer.
 */
export class SolveLedger {
  /** Dùng khi trình duyệt chặn lưu trữ. */
  private fallback: Mark | null = null;

  constructor(private readonly storage: KeyValueStore) {}

  get seq(): number {
    return this.read()?.seq ?? 0;
  }
  /** Bản ghi nối liền với mốc, hoặc đã nhận rồi. Ngược lại là có lần giải bị sót ở giữa. */
  follows(record: SolveRecord): boolean {
    const mark = this.read();
    return mark !== null && mark.bootId === record.bootId && record.seq <= mark.seq + 1;
  }
  /** Trả về những lần chưa nhận, từ cũ tới mới, và dời mốc. Lần đầu gặp ESP32 thì chỉ đặt mốc. */
  take({ bootId, solves }: SolveHistory): SolveRecord[] {
    const mark = this.read();
    const known = mark?.bootId === bootId ? mark.seq : 0;
    const fresh = solves.filter((s) => s.seq > known);
    const seq = Math.max(known, ...solves.map((s) => s.seq));
    if (mark?.bootId !== bootId || seq !== mark.seq) this.write({ bootId, seq });
    return mark ? fresh : [];
  }

  private read(): Mark | null {
    try {
      const mark = JSON.parse(this.storage.getItem(KEY) ?? "null") as Partial<Mark> | null;
      if (typeof mark?.bootId === "number" && typeof mark.seq === "number") return { bootId: mark.bootId, seq: mark.seq };
    } catch { /* bị chặn hoặc hỏng */ }
    return this.fallback;
  }
  private write(mark: Mark): void {
    this.fallback = mark;
    try { this.storage.setItem(KEY, JSON.stringify(mark)); } catch { /* đã giữ trong fallback */ }
  }
}
