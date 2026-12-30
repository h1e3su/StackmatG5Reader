import type { AccountData } from "./account/api";
import { cleanLook } from "./look";
import { Observable } from "./Observable";
import type { Alg, AppData, CfopData, Part, Penalty, SessionData, Settings, Solve } from "./types";

/** Phần của localStorage mà ứng dụng dùng tới. */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem">;

interface StoreEvents {
  /** Dữ liệu bị thay từ bên ngoài: tab khác vừa ghi, hoặc khôi phục bản sao lưu. */
  reload: undefined;
  /** Người dùng vừa thay đổi gì đó. Không phát khi dữ liệu tới từ máy chủ hay tab khác. */
  save: Part;
  error: "read" | "write";
}

export const PARTS: readonly Part[] = ["settings", "sessions", "cfop", "look"];
/** Mỗi tài khoản có chỗ riêng, nên người đăng nhập sau không thấy dữ liệu của người trước. Giao diện dùng chung cho cả máy. */
export const keyOf = (part: Part | "sync", account: string | null): string =>
  "cubetimer." + (account !== null && part !== "look" ? `u.${account}.` : "") + part;
export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- Dựng lại dữ liệu từ nguồn bất kỳ, bỏ những gì sai kiểu ----------
type Loose = Record<string, unknown>;
const object = (v: unknown): Loose => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : {});
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.map(object) : []);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export const HOLD_CHOICES = [0, 300, 550, 1000] as const;

function cleanSettings(raw: unknown): Settings {
  const v = object(raw);
  return {
    hold: HOLD_CHOICES.find((h) => h === v.hold) ?? 300,
    inspection: v.inspection === true,
    speakInspection: v.speakInspection !== false,
    hideRunning: v.hideRunning === true,
    cameraSide: v.cameraSide === "behind" ? "behind" : "front",
  };
}
/** Bản web đầu tiên lưu tên ngắn t, p, s, d; vẫn đọc được để không mất dữ liệu cũ. */
function cleanSolve(x: Loose): Solve[] {
  const ms = x.ms ?? x.t, penalty = x.penalty ?? x.p, at = x.at ?? x.d;
  if (!isNumber(ms) || ms < 0) return [];
  return [{
    id: text(x.id, 40) || newId(),
    ms: Math.round(ms),
    penalty: (penalty === 2 || penalty === -1 ? penalty : 0) as Penalty,
    scramble: text(x.scramble ?? x.s, 400),
    at: isNumber(at) ? at : 0,
  }];
}
function cleanSessions(raw: unknown): SessionData {
  const v = object(raw);
  // Tài khoản nhận ra từng dòng theo mã, nên hai dòng trùng mã (file sao lưu sửa tay) phải được tách ra.
  const used = new Set<string>();
  const unique = <T extends { id: string }>(row: T): T => {
    if (used.has(row.id)) row.id = newId();
    used.add(row.id);
    return row;
  };
  const sessions = list(v.list).map((s) => unique({
    id: text(s.id, 40) || newId(),
    name: text(s.name, 60) || "Phiên",
    solves: list(s.solves).flatMap(cleanSolve).map(unique),
  }));
  if (!sessions.length) sessions.push({ id: newId(), name: "Phiên 1", solves: [] });
  const current = sessions.find((s) => s.id === v.current) ?? sessions[0];
  return { list: sessions, current: current.id };
}
function cleanCfop(raw: unknown): CfopData {
  const v = object(raw);
  const algs: CfopData["algs"] = {};
  for (const [id, items] of Object.entries(object(v.algs))) {
    const ok: Alg[] = list(items).filter((a) => text(a.text, 600))
      .map((a) => ({ id: text(a.id, 40) || newId(), text: text(a.text, 600), note: text(a.note, 200) }));
    if (ok.length) algs[id] = ok;
  }
  const status: CfopData["status"] = {};
  for (const [id, s] of Object.entries(object(v.status))) if (s === "learning" || s === "done") status[id] = s;
  const custom = list(v.custom).filter((c) => text(c.id, 40) && text(c.base, 600))
    .map((c) => ({ id: text(c.id, 40), name: text(c.name, 60) || "Hình riêng", base: text(c.base, 600) }));
  return { algs, status, custom };
}
export const cleanData = (raw: unknown): AppData => {
  const v = object(raw);
  return {
    settings: cleanSettings(v.settings), sessions: cleanSessions(v.sessions), cfop: cleanCfop(v.cfop),
    look: cleanLook(object(v.look), object(v.settings).theme),
  };
};

export class BackupError extends Error {}

/** Giữ toàn bộ dữ liệu trong bộ nhớ và ghi từng phần xuống localStorage. */
export class DataStore extends Observable<StoreEvents> {
  data: AppData;
  /** Lỗi đọc xảy ra lúc khởi tạo, trước khi ai kịp nghe sự kiện. */
  readFailed = false;
  /** Đang mở dữ liệu của tài khoản nào; null là dữ liệu dùng khi chưa đăng nhập. */
  account: string | null = null;

  constructor(private readonly storage: KeyValueStore) {
    super();
    this.data = this.readAll();
  }

  /** Chuyển sang dữ liệu của tài khoản khác. Dữ liệu đang mở đã nằm sẵn trong bộ nhớ trình duyệt. */
  open(account: string | null): void {
    if (account === this.account) return;
    this.account = account;
    this.data = this.readAll();
    this.emit("reload", undefined);
  }
  /** Nhận dữ liệu từ máy chủ. */
  adopt(next: AccountData): void {
    this.data = { ...cleanData(next), look: this.data.look };
    PARTS.forEach((p) => this.write(p));
    this.emit("reload", undefined);
  }
  /** Dữ liệu dùng khi chưa đăng nhập, dù đang mở tài khoản nào. */
  readLocal(): AppData {
    return this.readAll(null);
  }

  private readAll(account = this.account): AppData {
    const raw = Object.fromEntries(PARTS.map((p) => [p, this.read(keyOf(p, account))])), data = cleanData(raw);
    // Bản cũ để theme trong settings. Chép sang ngay, vì lần lưu settings tới sẽ làm mất nó.
    if (object(raw.settings).theme !== undefined && object(raw.look).theme === undefined) {
      try { this.storage.setItem(keyOf("look", account), JSON.stringify(data.look)); } catch { /* hết chỗ thì về theme mặc định */ }
    }
    return data;
  }
  private read(key: string): unknown {
    let raw: string | null = null;
    try { raw = this.storage.getItem(key); }
    catch { this.readFailed = true; return null; }
    if (raw === null) return null;
    try { return JSON.parse(raw); }
    catch {
      // Dữ liệu hỏng: giữ bản gốc lại thay vì ghi đè mất.
      try { this.storage.setItem(key + ".hong", raw); } catch { /* hết chỗ */ }
      return null;
    }
  }
  save(part: Part): void {
    this.write(part);
    this.emit("save", part);
  }
  private write(part: Part): void {
    try { this.storage.setItem(keyOf(part, this.account), JSON.stringify(this.data[part])); }
    catch { this.emit("error", "write"); }
  }

  /** Gọi khi tab khác vừa ghi, để hai tab không ghi đè lẫn nhau. key null là xoá hết. */
  syncFromOutside(key: string | null): void {
    if (key !== null && !PARTS.some((p) => keyOf(p, this.account) === key)) return;
    this.data = this.readAll();
    this.emit("reload", undefined);
  }

  exportBackup(): string {
    return JSON.stringify({ app: "cubetimer", version: 2, exported: new Date().toISOString(), ...this.data }, null, 1);
  }
  static parseBackup(source: string): AppData {
    let v: unknown;
    try { v = JSON.parse(source); } catch { throw new BackupError("File này không phải JSON hợp lệ."); }
    if (object(v).app !== "cubetimer") throw new BackupError("File này không phải bản sao lưu của Cube Timer.");
    return cleanData(v);
  }
  replaceAll(next: AppData): void {
    this.data = next;
    PARTS.forEach((p) => this.save(p));
    this.emit("reload", undefined);
  }
}
