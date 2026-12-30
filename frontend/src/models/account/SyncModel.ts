import { cleanData, keyOf, type DataStore } from "../DataStore";
import { Observable } from "../Observable";
import type { AccountData, Changes, Pulled } from "./api";
import { ApiError, type ApiClient } from "./ApiClient";
import { apply, countChanges, diff, isEmpty, pickAccountData } from "./changes";

export type SyncStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** waiting: đang gửi hoặc sắp gửi. refused: máy chủ không nhận, chờ thay đổi kế tiếp. */
export type SyncState = "synced" | "waiting" | "offline" | "signedOut" | "refused";

/** Gom các thay đổi liền nhau vào một lần gửi. */
const SEND_AFTER = 800;
const RETRY_FIRST = 5000, RETRY_LONGEST = 60_000;

/** Ghi nhớ giữa hai lần mở trang: đang ở bản nào của máy chủ và những gì chưa gửi được. */
interface Saved {
  rev: number;
  pending: Changes[];
}

/**
 * Giữ dữ liệu của một tài khoản giống nhau giữa trình duyệt và máy chủ.
 * Lượt giải luôn được ghi vào trình duyệt trước, nên mất mạng vẫn dùng được; có mạng thì gửi bù.
 */
export class SyncModel extends Observable<{ change: undefined }> {
  state: SyncState = "synced";
  /** Lý do máy chủ không nhận. */
  problem = "";
  private account: string | null = null;
  /** Bản máy chủ đang có, theo những gì trình duyệt biết. */
  private base: AccountData;
  private rev: number | null = null;
  /** Thay đổi chưa gửi từ những lần mở trang trước. */
  private carry: Changes[] = [];
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wait = RETRY_FIRST;
  /** Trình duyệt hết chỗ nên bản trên máy có thể thiếu: lần mở sau phải tải lại toàn bộ. */
  private incomplete = false;

  constructor(
    private readonly store: DataStore,
    private readonly storage: SyncStorage,
    private readonly api: ApiClient,
  ) {
    super();
    this.base = pickAccountData(store.data);
    store.on("error", (kind) => { this.incomplete ||= kind === "write"; });
    store.on("save", (part) => { if (this.account !== null && part !== "look") this.onSave(); });
  }

  /** Mở dữ liệu tài khoản đã có sẵn trên máy, không cần mạng. Trả về false nếu máy này chưa có. */
  resume(account: string): boolean {
    if (this.account === account) return true;
    const saved = this.read(account);
    if (!saved) return false;
    this.enter(account);
    this.rev = saved.rev;
    this.carry = saved.pending;
    this.setState(this.pending ? "waiting" : "synced");
    return true;
  }
  /** Mở tài khoản và đồng bộ. Máy chưa có dữ liệu của tài khoản này thì phải tải được mới mở. */
  async start(account: string): Promise<void> {
    if (!this.resume(account)) {
      const first = await this.api.pull(account, null);
      this.enter(account);
      this.receive(first, []);
    }
    this.wait = RETRY_FIRST;
    await this.sync();
  }
  /** Đóng tài khoản. Đã gửi hết thì xoá luôn bản trên máy; còn thay đổi chưa gửi thì giữ lại cho lần đăng nhập sau. */
  stop(): { kept: number } {
    const { account, pending: kept } = this;
    clearTimeout(this.timer);
    this.remember();
    this.account = null;
    this.store.open(null);
    if (account !== null) this.forget(account);
    this.setState("synced");
    return { kept };
  }
  /** Xoá bản trên máy của một tài khoản không còn đăng nhập, trừ khi nó còn thay đổi chưa gửi. */
  forget(account: string): void {
    if (this.read(account)?.pending.length) return;
    try { for (const part of ["settings", "sessions", "cfop", "sync"] as const) this.storage.removeItem(keyOf(part, account)); }
    catch { /* bị chặn lưu trữ thì cũng không có gì để xoá */ }
  }
  /** Bản mới nhất trên máy chủ có thể đã đổi: vừa quay lại trang, hoặc vừa có mạng. */
  async refresh(): Promise<void> {
    if (this.account !== null) await this.sync();
  }
  /** Số thay đổi chưa tới máy chủ. */
  get pending(): number {
    return this.account === null ? 0 : this.unsent().reduce((n, c) => n + countChanges(c), 0);
  }

  private enter(account: string): void {
    clearTimeout(this.timer);
    this.account = account;
    this.store.open(account);
    this.base = pickAccountData(this.store.data);
    this.carry = [];
    this.rev = null;
  }
  private onSave(): void {
    this.remember();
    if (this.state === "signedOut") return;
    if (this.state !== "offline") this.setState("waiting");
    this.later(SEND_AFTER);
  }
  private later(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), ms);
  }
  private unsent(): Changes[] {
    return [...this.carry, diff(this.base, this.store.data)].filter((c) => !isEmpty(c));
  }

  /** Tải bản mới, trộn với thay đổi trên máy, rồi gửi phần còn thiếu. Mỗi lúc chỉ có một lượt chạy. */
  private async sync(): Promise<void> {
    // Đang có lượt chạy thì chờ nó xong rồi chạy tiếp, vì nó có thể đã bỏ lỡ thay đổi mới nhất.
    while (this.running) await this.running;
    clearTimeout(this.timer);
    this.running = this.exchange().finally(() => { this.running = null; });
    await this.running;
  }
  private async exchange(): Promise<void> {
    const { account } = this;
    if (account === null) return;
    try {
      for (let stale = true; stale;) {
        const pulled = await this.api.pull(account, this.carry.length ? null : this.rev);
        if (this.account !== account) return;
        this.receive(pulled, this.unsent());
        const sent = pickAccountData(this.store.data), changes = diff(this.base, sent);
        if (isEmpty(changes)) break;
        const pushed = await this.api.push(account, pulled.rev, changes);
        if (this.account !== account) return;
        this.base = sent;
        // Máy khác vừa ghi chen vào: chưa có thay đổi của máy đó nên phải tải lại từ đầu.
        stale = pushed.stale;
        this.rev = stale ? null : pushed.rev;
        this.remember();
      }
      this.wait = RETRY_FIRST;
      const more = this.pending > 0;
      this.setState(more ? "waiting" : "synced");
      if (more) this.later(SEND_AFTER);
    } catch (e) {
      if (this.account !== account) return;
      if (!(e instanceof ApiError)) throw e;
      if (e.kind === "signedOut") return this.setState("signedOut");
      if (e.kind === "refused") return this.setState("refused", e.message);
      this.setState("offline");
      this.later(this.wait);
      this.wait = Math.min(this.wait * 2, RETRY_LONGEST);
    }
  }
  private receive({ rev, data }: Pulled, mine: readonly Changes[]): void {
    if (data) {
      const { settings, sessions, cfop } = cleanData(data);
      const merged = mine.reduce(apply, { settings, sessions, cfop });
      // Tài khoản trống thì cleanData đã thêm một phiên; máy chủ chưa có nó nên phải được tính là thay đổi.
      this.base = structuredClone({ settings, sessions: data.sessions.list.length ? sessions : { list: [], current: "" }, cfop });
      this.carry = [];
      if (!isEmpty(diff(this.store.data, merged))) this.store.adopt(merged);
    }
    this.rev = rev;
    this.remember();
  }

  private remember(): void {
    if (this.account === null) return;
    const saved: Saved = { rev: this.incomplete ? -1 : this.rev ?? -1, pending: this.unsent() };
    try { this.storage.setItem(keyOf("sync", this.account), JSON.stringify(saved)); }
    catch { /* hết chỗ: DataStore đã báo khi ghi chính dữ liệu */ }
  }
  private read(account: string): Saved | null {
    try {
      const saved = JSON.parse(this.storage.getItem(keyOf("sync", account)) ?? "null") as Partial<Saved> | null;
      return typeof saved?.rev === "number" && Array.isArray(saved.pending) ? { rev: saved.rev, pending: saved.pending } : null;
    } catch { return null; }
  }
  private setState(state: SyncState, problem = ""): void {
    this.state = state;
    this.problem = problem;
    this.emit("change", undefined);
  }
}
