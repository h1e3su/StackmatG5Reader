import { Observable } from "./Observable";
import { BluetoothOffError, type StackmatLink } from "./stackmat/bleLink";
import { parseHistory, parseSolve, parseStatus, ProtocolError, type SolveRecord, type StackmatStatus } from "./stackmat/protocol";
import type { SolveLedger } from "./stackmat/SolveLedger";

/** unsupported: trình duyệt không có Web Bluetooth · lost: rớt kết nối, đang tự nối lại */
export type Connection = "unsupported" | "off" | "connecting" | "on" | "lost";
export type StackmatError = "bluetooth-off" | "firmware" | "failed";
interface StackmatEvents {
  change: undefined;
  /** Đồng hồ của timer vừa bắt đầu chạy. */
  run: undefined;
  /** Người dùng vừa bấm reset trên timer. Không tính lượt thử của ESP32. */
  reset: undefined;
  solve: SolveRecord;
  /** Các lần giải diễn ra lúc web không kết nối. reconnected: trang này vẫn mở suốt lúc đó. */
  missed: { solves: SolveRecord[]; reconnected: boolean };
  error: StackmatError;
}
const FIRST_RETRY_MS = 500, MAX_RETRY_MS = 8000;
/** Bình thường mất hơn một giây. Có lúc Windows treo hẳn một lệnh, khi đó phải đóng rồi nối lại. */
const OPEN_TIMEOUT_MS = 10000;
/** Lần bấm kết nối đầu tiên được tự thử lại một lần trước khi báo lỗi. */
const FIRST_TRIES = 2;
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Timer Stackmat nối qua ESP32: giữ kết nối, theo dõi trạng thái, báo mỗi lần giải đúng một lần. */
export class StackmatModel extends Observable<StackmatEvents> {
  connection: Connection;
  private status: StackmatStatus | null = null;
  private startedAt = 0;
  /** Tăng mỗi lần thử nối hay ngắt, để bỏ qua những gì lần trước còn trả về muộn. */
  private attempt = 0;
  private synced = false;
  private behind = false;

  constructor(private readonly link: StackmatLink, private readonly ledger: SolveLedger) {
    super();
    this.connection = link.supported ? "off" : "unsupported";
  }

  /** Trạng thái của timer khi có tín hiệu; null khi chưa kết nối hoặc timer tắt. */
  get live(): StackmatStatus | null {
    return this.connection === "on" && this.status?.phase !== "noSignal" ? this.status : null;
  }
  /** Giờ của timer đang chạy, tính tiếp giữa hai gói. */
  elapsed(now: number): number {
    return Math.max(0, now - this.startedAt);
  }

  /** Phải gọi trong một cú bấm của người dùng, vì trình duyệt sẽ mở hộp chọn thiết bị. */
  async connect(): Promise<void> {
    if (this.connection !== "off") return;
    const attempt = ++this.attempt;
    this.enter("connecting");
    let chosen: boolean;
    try { chosen = await this.link.choose(); }
    catch (e) {
      if (attempt === this.attempt) this.fail(e);
      return;
    }
    if (attempt !== this.attempt) return;
    if (!chosen) { this.enter("off"); return; }
    try { await this.keepTrying(false, FIRST_TRIES); }
    catch (e) { this.fail(e); }
  }
  disconnect(): void {
    this.attempt++;
    this.link.close();
    this.enter("off");
  }

  private fail(e: unknown): void {
    this.disconnect();
    this.emit("error", e instanceof BluetoothOffError ? "bluetooth-off" : e instanceof ProtocolError ? "firmware" : "failed");
  }
  private enter(connection: Connection): void {
    this.connection = connection;
    if (connection !== "on") this.status = null;
    this.emit("change", undefined);
  }
  /** Thử nối tới khi được, bị ngắt, hoặc hết số lần cho phép (khi đó ném lỗi cuối). */
  private async keepTrying(reconnected: boolean, tries = Infinity): Promise<void> {
    for (let pause = FIRST_RETRY_MS; ; pause = Math.min(pause * 2, MAX_RETRY_MS)) {
      let attempt = ++this.attempt;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          this.open(attempt, reconnected),
          new Promise((_, fail) => { timer = setTimeout(() => fail(new Error("Nối quá lâu")), OPEN_TIMEOUT_MS); }),
        ]);
        return;
      } catch (e) {
        if (attempt !== this.attempt) return;
        this.link.close();
        if (--tries <= 0 || e instanceof ProtocolError) throw e;
        attempt = ++this.attempt; // lần vừa bỏ có trả lời muộn cũng không tính
      } finally { clearTimeout(timer); }
      await wait(pause);
      if (attempt !== this.attempt) return;
    }
  }
  private async open(attempt: number, reconnected: boolean): Promise<void> {
    const current = (): boolean => attempt === this.attempt;
    this.synced = this.behind = false;
    await this.link.open({
      onStatus: (view) => { if (current() && this.connection === "on") this.onStatus(parseStatus(view)); },
      onSolve: (view) => { if (current() && this.synced) this.onSolve(parseSolve(view)); },
      onLost: () => { if (current() && this.connection === "on") void this.reconnect(); },
    });
    const history = parseHistory(await this.link.readHistory());
    const status = parseStatus(await this.link.readStatus());
    if (!current()) return;
    const solves = this.ledger.take(history);
    this.synced = true;
    this.enter("on");
    if (solves.length) this.emit("missed", { solves, reconnected });
    this.onStatus(status);
  }
  private async reconnect(): Promise<void> {
    const attempt = ++this.attempt;
    this.enter("lost");
    await wait(FIRST_RETRY_MS);
    if (attempt !== this.attempt) return;
    // Chỉ dừng thử khi ESP32 vừa được nạp bản firmware khác.
    try { await this.keepTrying(true); }
    catch (e) { this.fail(e); }
  }

  private onStatus(status: StackmatStatus): void {
    const running = status.phase === "running", wasRunning = this.status?.phase === "running";
    const cleared = status.phase === "idle" || status.phase === "hands" || status.phase === "ready";
    const reset = cleared && this.status?.phase === "stopped" && !status.simulated;
    const startedAt = performance.now() - status.ms;
    // Gói tới trễ chỉ làm mốc bắt đầu muộn đi, nên mốc sớm nhất là đúng nhất và số không giật lùi.
    this.startedAt = running && wasRunning ? Math.min(this.startedAt, startedAt) : startedAt;
    this.status = status;
    if (running && !wasRunning) this.emit("run", undefined);
    if (reset) this.emit("reset", undefined);
    this.emit("change", undefined);

    // Status có thể tới trước Solve của nó. Tới gói Status sau vẫn thiếu thì Solve đã rơi.
    const behind = status.seq > this.ledger.seq;
    if (behind && this.behind) void this.catchUp();
    this.behind = behind;
  }
  private onSolve(record: SolveRecord): void {
    if (!this.ledger.follows(record)) { void this.catchUp(); return; }
    this.accept(this.ledger.take({ bootId: record.bootId, solves: [record] }));
  }
  private async catchUp(): Promise<void> {
    const attempt = this.attempt;
    try {
      const history = parseHistory(await this.link.readHistory());
      if (attempt === this.attempt) this.accept(this.ledger.take(history));
    } catch { /* gói Status sau sẽ thử lại */ }
  }
  private accept(records: readonly SolveRecord[]): void {
    for (const record of records) this.emit("solve", record);
  }
}
