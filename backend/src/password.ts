/** Băm và kiểm tra mật khẩu bằng scrypt, tham số theo khuyến nghị của OWASP (N = 2^17, r = 8, p = 1). */
import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

export const HASH_COST = 17;
const R = 8, P = 1, KEY_BYTES = 32;
export const MIN_PASSWORD = 8, MAX_PASSWORD = 128;

function derive(password: string, salt: Buffer, cost: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Cùng một chữ có dấu có thể gõ ra hai chuỗi khác nhau tuỳ bộ gõ, nên phải chuẩn hoá trước.
    scrypt(password.normalize("NFKC"), salt, KEY_BYTES, { N: 2 ** cost, r, p, maxmem: 256 * 2 ** cost * r }, (e, key) =>
      e ? reject(e) : resolve(key));
  });
}
export async function hashPassword(password: string, cost = HASH_COST): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, cost, R, P);
  return ["scrypt", cost, R, P, salt.toString("base64url"), key.toString("base64url")].join("$");
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, cost, r, p, salt, key] = stored.split("$");
  if (kind !== "scrypt" || !key) throw new Error("Mã băm mật khẩu không đọc được");
  const wanted = Buffer.from(key, "base64url");
  return timingSafeEqual(await derive(password, Buffer.from(salt, "base64url"), Number(cost), Number(r), Number(p)), wanted);
}

const COMMON = new Set(["12345678", "123456789", "1234567890", "0123456789", "987654321", "87654321", "11111111", "00000000", "88888888",
  "password", "password1", "matkhau1", "matkhau123", "qwertyui", "qwerty123", "abcd1234", "abc12345", "iloveyou", "rubik123"]);
/** Câu giải thích vì sao mật khẩu không dùng được, hoặc null nếu được. */
export function passwordProblem(password: string, username: string): string | null {
  if (password.length < MIN_PASSWORD) return `Mật khẩu cần ít nhất ${MIN_PASSWORD} ký tự.`;
  if (password.length > MAX_PASSWORD) return `Mật khẩu dài nhất ${MAX_PASSWORD} ký tự.`;
  const plain = password.toLowerCase();
  if (plain === username || COMMON.has(plain) || new Set(plain).size < 3) return "Mật khẩu này quá dễ đoán, hãy chọn mật khẩu khác.";
  return null;
}
/** Bỏ các chữ dễ đọc nhầm: i, l, o, 0, 1. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
export function temporaryPassword(): string {
  const part = (): string => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  return `${part()}-${part()}`;
}
