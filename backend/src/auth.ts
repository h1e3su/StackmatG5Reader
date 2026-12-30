/** Tài khoản, phiên đăng nhập và chặn dò mật khẩu. */
import { createHash, randomBytes } from "node:crypto";
import type { NewPassword, Role, User } from "../../shared/api.ts";
import { newId, type Db, type Sql } from "./db.ts";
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

const USER_COLUMNS = "u.id, u.role, u.is_admin, u.username, u.name, u.must_change_password";
const toUser = (r: Record<string, unknown>): User => ({
  id: String(r.id), role: r.role as Role, admin: r.is_admin === true, username: String(r.username), name: String(r.name), mustChangePassword: r.must_change_password === true,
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
    await this.countTry(pair, TRIES.pair);
    await this.countTry(shared[0], TRIES.name);
    await this.countTry(shared[1], TRIES.address);
    const row = await this.db.get(`SELECT ${USER_COLUMNS}, u.password_hash FROM users u WHERE u.username = $1`, name);
    const ok = await verifyPassword(password.slice(0, 1000), String(row?.password_hash ?? await this.decoy));
    if (!row || !ok) throw new HttpError(401, "wrong_password", "Sai tên đăng nhập hoặc mật khẩu.");
    await this.db.run("DELETE FROM login_attempts WHERE key = $1", pair);
    for (const key of shared) await this.db.run("UPDATE login_attempts SET count = greatest(count - 1, 0), blocked_until = 0 WHERE key = $1", key);
    await this.db.run("DELETE FROM logins WHERE expires_at <= $1", this.now());
    return this.open(this.db, toUser(row), remember);
  }
  private async open(sql: Sql, user: User, remember: boolean): Promise<Login> {
    const token = randomBytes(32).toString("base64url"), now = this.now();
    await sql.run("INSERT INTO logins (token_hash, user_id, remember, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)",
      hashToken(token), user.id, remember, now, now + (remember ? LONG_LOGIN : SHORT_LOGIN));
    return { token, user, remember };
  }
  async whoIs(token: string | undefined): Promise<User | null> {
    if (!token) return null;
    const row = await this.db.get(`SELECT ${USER_COLUMNS} FROM logins l JOIN users u ON u.id = l.user_id WHERE l.token_hash = $1 AND l.expires_at > $2`,
      hashToken(token), this.now());
    return row ? toUser(row) : null;
  }
  async logout(token: string | undefined): Promise<void> {
    if (token) await this.db.run("DELETE FROM logins WHERE token_hash = $1", hashToken(token));
  }

  // ---------- Mật khẩu ----------
  /** Đổi xong thì mọi máy khác bị đăng xuất, máy này nhận khoá mới. */
  async changePassword(user: User, token: string, current: string, next: string): Promise<Login> {
    const key = `change:${user.id}`;
    const before = String((await this.db.get("SELECT password_hash FROM users WHERE id = $1", user.id))?.password_hash);
    // Vừa vào bằng mật khẩu tạm thì không bắt gõ lại nó.
    if (!user.mustChangePassword) {
      await this.countTry(key, TRIES.pair);
      if (!await verifyPassword(current.slice(0, 1000), before)) throw new HttpError(403, "wrong_password", "Mật khẩu đang dùng không đúng.");
      await this.db.run("DELETE FROM login_attempts WHERE key = $1", key);
    }
    const problem = passwordProblem(next, user.username);
    if (problem) throw badRequest(problem);
    if (await verifyPassword(next, before)) throw badRequest("Mật khẩu mới phải khác mật khẩu cũ.");
    const hash = await hashPassword(next, this.cost);
    return this.db.write(async (sql) => {
      // Trong lúc băm, thầy có thể vừa đặt lại mật khẩu: khi đó khoá này đã bị thu hồi và không được ghi đè.
      // Khoá dòng của người này trước khi so, để không ai đặt lại xen vào giữa.
      const now = await sql.get("SELECT password_hash FROM users WHERE id = $1 FOR UPDATE", user.id);
      const row = await sql.get("SELECT remember FROM logins WHERE token_hash = $1", hashToken(token));
      if (!row || now?.password_hash !== before) throw new HttpError(401, "signed_out", "Phiên đăng nhập đã hết. Hãy đăng nhập lại.");
      await this.savePassword(sql, user.id, hash, false);
      return this.open(sql, { ...user, mustChangePassword: false }, row.remember === true);
    });
  }
  /** Đặt mật khẩu tạm và đăng xuất mọi máy. Nơi gọi phải tự kiểm tra quyền trước. */
  async resetPassword(userId: string): Promise<string> {
    const password = temporaryPassword(), hash = await hashPassword(password, this.cost);
    await this.db.write((sql) => this.savePassword(sql, userId, hash, true));
    return password;
  }
  /** Dùng cho lệnh ở máy chủ: người dùng tự gõ mật khẩu của mình. */
  async setPassword(username: string, password: string): Promise<void> {
    const problem = passwordProblem(password, username);
    if (problem) throw badRequest(problem);
    const hash = await hashPassword(password, this.cost);
    const row = await this.db.get("SELECT id FROM users WHERE username = $1", username);
    if (!row) throw badRequest("Không có tài khoản này.");
    await this.db.write((sql) => this.savePassword(sql, String(row.id), hash, false));
  }
  private async savePassword(sql: Sql, userId: string, hash: string, temporary: boolean): Promise<void> {
    await sql.run("UPDATE users SET password_hash = $1, must_change_password = $2, reset_requested_at = NULL WHERE id = $3", hash, temporary, userId);
    await sql.run("DELETE FROM logins WHERE user_id = $1", userId);
  }
  /** Học sinh báo thầy cô, thầy cô báo quản trị. Quản trị quên thì chỉ có lệnh ở máy chủ. Không cho biết tên đăng nhập có thật hay không. */
  async requestReset(username: string, address: string): Promise<void> {
    await this.countTry(`reset:${address}`, 20);
    await this.db.run("UPDATE users SET reset_requested_at = $1 WHERE username = $2 AND NOT is_admin", this.now(), cleanUsername(username));
  }

  // ---------- Tạo tài khoản ----------
  async addTeacher(name: string, username: string, password: string): Promise<User> {
    const problem = passwordProblem(password, username);
    if (problem) throw badRequest(problem);
    return this.insertNew("teacher", null, name, username, await hashPassword(password, this.cost), false);
  }
  /**
   * Tạo tài khoản với mật khẩu tạm, chỉ có ở câu trả lời này. Để trống username thì suy ra từ tên.
   * @param teacherId thầy cô của học sinh, hoặc null để tạo thầy cô
   */
  async invite(teacherId: string | null, name: string, username: string): Promise<NewPassword> {
    const password = temporaryPassword(), hash = await hashPassword(password, this.cost);
    const role = teacherId === null ? "teacher" : "student";
    let user = username ? await this.insertNew(role, teacherId, name, username, hash, true) : null;
    // Thử ghi thẳng từng tên thay vì hỏi trước: hai em trùng tên được tạo cùng lúc vẫn ra hai tên đăng nhập.
    for (let n = 1, base = toUsername(name); !user; n++) user = await this.insert(role, teacherId, name, n === 1 ? base : base + n, hash, true);
    return { userId: user.id, name: user.name, username: user.username, password };
  }
  /** Chỉ lệnh ở máy chủ gọi được: trên web không ai tự cho mình hay cho người khác quyền quản trị. */
  async setAdmin(username: string, admin: boolean): Promise<void> {
    if (!await this.db.run("UPDATE users SET is_admin = $1, reset_requested_at = NULL WHERE username = $2 AND role = 'teacher'", admin, username)) throw badRequest("Không có tài khoản thầy cô nào tên này.");
  }
  private async insertNew(role: Role, teacherId: string | null, name: string, username: string, hash: string, temporary: boolean): Promise<User> {
    if (!isUsername(username)) throw badRequest("Tên đăng nhập dài 3 đến 30 ký tự, chỉ gồm chữ không dấu, số, dấu chấm và gạch.");
    const user = await this.insert(role, teacherId, name, username, hash, temporary);
    if (!user) throw new HttpError(409, "username_taken", `Tên đăng nhập “${username}” đã có người dùng.`);
    return user;
  }
  /** Trả về null nếu tên đăng nhập đã có người dùng. */
  private async insert(role: Role, teacherId: string | null, name: string, username: string, hash: string, temporary: boolean): Promise<User | null> {
    const user: User = { id: newId(), role, admin: false, username, name, mustChangePassword: temporary };
    const added = await this.db.run(`INSERT INTO users (id, role, teacher_id, username, name, password_hash, must_change_password, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (username) DO NOTHING`, user.id, role, teacherId, username, name, hash, temporary, this.now());
    return added ? user : null;
  }

  // ---------- Chặn dò mật khẩu ----------
  /**
   * Tính một lần thử. Quá số lần cho phép thì phải chờ, mỗi lần sai thêm chờ lâu gấp đôi.
   * Đếm và chặn nằm trong một câu lệnh, nên nhiều yêu cầu tới cùng lúc vẫn được đếm lần lượt.
   */
  private async countTry(key: string, limit: number): Promise<void> {
    const now = this.now();
    await this.db.run("DELETE FROM login_attempts WHERE updated_at < $1 AND blocked_until < $2", now - FORGET_AFTER, now);
    const counted = await this.db.run(`INSERT INTO login_attempts AS a (key, count, blocked_until, updated_at) VALUES ($1, 1, 0, $2)
      ON CONFLICT (key) DO UPDATE SET count = a.count + 1, updated_at = excluded.updated_at, blocked_until = CASE
        WHEN a.count + 1 < $3::int THEN 0
        ELSE excluded.updated_at + least($4::bigint * power(2, least(a.count + 1 - $3::int, 20))::bigint, $5::bigint) END
      WHERE a.blocked_until <= excluded.updated_at`, key, now, limit, FIRST_WAIT, LONGEST_WAIT);
    if (counted) return;
    const until = Number((await this.db.get("SELECT blocked_until FROM login_attempts WHERE key = $1", key))?.blocked_until ?? now);
    throw new HttpError(429, "too_many_tries", "Thử sai quá nhiều lần. Hãy chờ một lát rồi thử lại.", Math.max(1, Math.ceil((until - now) / 1000)));
  }
}
