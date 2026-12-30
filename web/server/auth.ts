/** Tài khoản, phiên đăng nhập và chặn dò mật khẩu. */
import { createHash, randomBytes } from "node:crypto";
import type { Role, User } from "../src/models/account/api.ts";
import { newId, transaction, type Db } from "./db.ts";
import { badRequest, HttpError } from "./errors.ts";
import { HASH_COST, hashPassword, passwordProblem, temporaryPassword, verifyPassword } from "./password.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
/** Không chọn "nhớ đăng nhập" thì cookie mất khi đóng trình duyệt, và khoá hết hạn sau 12 giờ. */
export const SHORT_LOGIN = 12 * HOUR, LONG_LOGIN = 30 * 24 * HOUR;
/** Số lần thử liền nhau trước khi phải chờ: cho một tên trên một máy, cho một tên, cho một máy. */
const TRIES = { pair: 5, name: 40, address: 60 } as const;
const FORGET_AFTER = 15 * MINUTE, FIRST_WAIT = 30_000, LONGEST_WAIT = 15 * MINUTE;

export interface AuthOptions {
  hashCost?: number;
  now?: () => number;
}
export interface Login {
  token: string;
  user: User;
  remember: boolean;
}

export const cleanUsername = (raw: string): string => raw.trim().toLowerCase();
/** Chữ thường không dấu, số, chấm, gạch: gõ được trên mọi bàn phím. */
export const isUsername = (name: string): boolean => /^[a-z0-9][a-z0-9._-]{2,29}$/.test(name);
export const toUsername = (name: string): string =>
  name.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[^a-z0-9]/g, "").slice(0, 24).padEnd(3, "0").replace(/^0+$/, "hocsinh");
const hashToken = (token: string): string => createHash("sha256").update(token).digest("base64url");

const USER_COLUMNS = "u.id, u.role, u.username, u.name, u.must_change_password";
const toUser = (r: Record<string, unknown>): User => ({
  id: String(r.id), role: r.role as Role, username: String(r.username), name: String(r.name), mustChangePassword: r.must_change_password === 1,
});

export class Auth {
  private readonly db: Db;
  private readonly cost: number;
  private readonly now: () => number;
  /** Mã băm giả: tên không tồn tại cũng tốn thời gian như tên có thật. */
  private readonly decoy: Promise<string>;

  constructor(db: Db, { hashCost = HASH_COST, now = Date.now }: AuthOptions = {}) {
    this.db = db;
    this.cost = hashCost;
    this.now = now;
    this.decoy = hashPassword(randomBytes(16).toString("hex"), hashCost);
  }

  // ---------- Đăng nhập ----------
  async login(username: string, password: string, remember: boolean, address: string): Promise<Login> {
    const name = cleanUsername(username).slice(0, 60);
    const pair = `pair:${name}|${address}`, shared = [`name:${name}`, `address:${address}`];
    // Ghi lần thử trước khi so mật khẩu, nên gửi dồn nhiều yêu cầu một lúc cũng không lách được.
    this.countTry(pair, TRIES.pair);
    this.countTry(shared[0], TRIES.name);
    this.countTry(shared[1], TRIES.address);
    const row = this.db.prepare(`SELECT ${USER_COLUMNS}, u.password_hash FROM users u WHERE u.username = ?`).get(name);
    const ok = await verifyPassword(password.slice(0, 1000), String(row?.password_hash ?? await this.decoy));
    if (!row || !ok) throw new HttpError(401, "wrong_password", "Sai tên đăng nhập hoặc mật khẩu.");
    this.db.prepare("DELETE FROM login_attempts WHERE key = ?").run(pair);
    for (const key of shared) this.db.prepare("UPDATE login_attempts SET count = max(count - 1, 0), blocked_until = 0 WHERE key = ?").run(key);
    return this.open(toUser(row), remember);
  }
  private open(user: User, remember: boolean): Login {
    const token = randomBytes(32).toString("base64url"), now = this.now();
    this.db.prepare("DELETE FROM logins WHERE expires_at <= ?").run(now);
    this.db.prepare("INSERT INTO logins (token_hash, user_id, remember, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
      .run(hashToken(token), user.id, remember ? 1 : 0, now, now + (remember ? LONG_LOGIN : SHORT_LOGIN));
    return { token, user, remember };
  }
  whoIs(token: string | undefined): User | null {
    if (!token) return null;
    const row = this.db.prepare(`SELECT ${USER_COLUMNS} FROM logins l JOIN users u ON u.id = l.user_id WHERE l.token_hash = ? AND l.expires_at > ?`)
      .get(hashToken(token), this.now());
    return row ? toUser(row) : null;
  }
  logout(token: string | undefined): void {
    if (token) this.db.prepare("DELETE FROM logins WHERE token_hash = ?").run(hashToken(token));
  }

  // ---------- Mật khẩu ----------
  /** Đổi xong thì mọi máy khác bị đăng xuất, máy này nhận khoá mới. */
  async changePassword(user: User, token: string, current: string, next: string): Promise<Login> {
    const key = `change:${user.id}`;
    const stored = (): string => String(this.db.prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id)?.password_hash);
    const before = stored();
    // Vừa vào bằng mật khẩu tạm thì không bắt gõ lại nó.
    if (!user.mustChangePassword) {
      this.countTry(key, TRIES.pair);
      if (!await verifyPassword(current.slice(0, 1000), before)) throw new HttpError(403, "wrong_password", "Mật khẩu đang dùng không đúng.");
      this.db.prepare("DELETE FROM login_attempts WHERE key = ?").run(key);
    }
    const problem = passwordProblem(next, user.username);
    if (problem) throw badRequest(problem);
    if (await verifyPassword(next, before)) throw badRequest("Mật khẩu mới phải khác mật khẩu cũ.");
    const hash = await hashPassword(next, this.cost);
    return transaction(this.db, () => {
      // Trong lúc băm, thầy có thể vừa đặt lại mật khẩu: khi đó khoá này đã bị thu hồi và không được ghi đè.
      const row = this.db.prepare("SELECT remember FROM logins WHERE token_hash = ?").get(hashToken(token));
      if (!row || stored() !== before) throw new HttpError(401, "signed_out", "Phiên đăng nhập đã hết. Hãy đăng nhập lại.");
      this.savePassword(user.id, hash, false);
      return this.open({ ...user, mustChangePassword: false }, row.remember === 1);
    });
  }
  /** Đặt mật khẩu tạm và đăng xuất mọi máy. Nơi gọi phải tự kiểm tra quyền trước. */
  async resetPassword(userId: string): Promise<string> {
    const password = temporaryPassword(), hash = await hashPassword(password, this.cost);
    transaction(this.db, () => this.savePassword(userId, hash, true));
    return password;
  }
  /** Dùng cho lệnh ở máy chủ: người dùng tự gõ mật khẩu của mình. */
  async setPassword(username: string, password: string): Promise<void> {
    const problem = passwordProblem(password, username);
    if (problem) throw badRequest(problem);
    const hash = await hashPassword(password, this.cost);
    const row = this.db.prepare("SELECT id FROM users WHERE username = ?").get(username);
    if (!row) throw badRequest("Không có tài khoản này.");
    transaction(this.db, () => this.savePassword(String(row.id), hash, false));
  }
  private savePassword(userId: string, hash: string, temporary: boolean): void {
    this.db.prepare("UPDATE users SET password_hash = ?, must_change_password = ?, reset_requested_at = NULL WHERE id = ?").run(hash, temporary ? 1 : 0, userId);
    this.db.prepare("DELETE FROM logins WHERE user_id = ?").run(userId);
  }
  /** Báo thầy là học sinh quên mật khẩu. Không cho biết tên đăng nhập có thật hay không. */
  requestReset(username: string, address: string): void {
    this.countTry(`reset:${address}`, 20);
    this.db.prepare("UPDATE users SET reset_requested_at = ? WHERE username = ? AND role = 'student'").run(this.now(), cleanUsername(username));
  }

  // ---------- Tạo tài khoản ----------
  async addTeacher(name: string, username: string, password: string): Promise<User> {
    const problem = passwordProblem(password, username);
    if (problem) throw badRequest(problem);
    return this.insert("teacher", null, name, username, await hashPassword(password, this.cost), false);
  }
  /** Để trống username thì suy ra từ tên. Trả về mật khẩu tạm, chỉ có ở đây. */
  async addStudent(teacherId: string, name: string, username: string): Promise<{ user: User; password: string }> {
    const password = temporaryPassword(), hash = await hashPassword(password, this.cost);
    return { user: this.insert("student", teacherId, name, username || this.freeUsername(name), hash, true), password };
  }
  private insert(role: Role, teacherId: string | null, name: string, username: string, hash: string, temporary: boolean): User {
    if (!isUsername(username)) throw badRequest("Tên đăng nhập dài 3 đến 30 ký tự, chỉ gồm chữ không dấu, số, dấu chấm và gạch.");
    if (this.taken(username)) throw new HttpError(409, "username_taken", `Tên đăng nhập “${username}” đã có người dùng.`);
    const user: User = { id: newId(), role, username, name, mustChangePassword: temporary };
    this.db.prepare("INSERT INTO users (id, role, teacher_id, username, name, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(user.id, role, teacherId, username, name, hash, temporary ? 1 : 0, this.now());
    return user;
  }
  private taken(username: string): boolean {
    return this.db.prepare("SELECT 1 FROM users WHERE username = ?").get(username) !== undefined;
  }
  private freeUsername(name: string): string {
    const base = toUsername(name);
    if (!this.taken(base)) return base;
    for (let n = 2; ; n++) if (!this.taken(base + n)) return base + n;
  }

  // ---------- Chặn dò mật khẩu ----------
  /** Tính một lần thử. Quá số lần cho phép thì phải chờ, mỗi lần sai thêm chờ lâu gấp đôi. */
  private countTry(key: string, limit: number): void {
    const now = this.now();
    this.db.prepare("DELETE FROM login_attempts WHERE updated_at < ? AND blocked_until < ?").run(now - FORGET_AFTER, now);
    const row = this.db.prepare("SELECT count, blocked_until FROM login_attempts WHERE key = ?").get(key);
    const until = Number(row?.blocked_until ?? 0);
    if (until > now) {
      const seconds = Math.ceil((until - now) / 1000);
      throw new HttpError(429, "too_many_tries", "Thử sai quá nhiều lần. Hãy chờ một lát rồi thử lại.", seconds);
    }
    const count = Number(row?.count ?? 0) + 1;
    const blocked = count >= limit ? now + Math.min(FIRST_WAIT * 2 ** (count - limit), LONGEST_WAIT) : 0;
    this.db.prepare(`INSERT INTO login_attempts (key, count, blocked_until, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (key) DO UPDATE SET count = excluded.count, blocked_until = excluded.blocked_until, updated_at = excluded.updated_at`).run(key, count, blocked, now);
  }
}
