/** Khoá Gemini ở đâu, và AI thật dùng khoá đó. Biến môi trường được ưu tiên hơn file. */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DEFAULT_MODEL, Gemini } from "./gemini.ts";
import { KEY_PATH } from "./paths.ts";

export function readKey(path = KEY_PATH, env: string | undefined = process.env.GEMINI_API_KEY): string | null {
  if (env?.trim()) return env.trim();
  try { return readFileSync(path, "utf8").trim() || null; }
  catch { return null; }
}
/** Chỉ chủ của máy đọc được file (Windows thì theo quyền của thư mục). */
export function writeKey(key: string, path = KEY_PATH): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${key}\n`, { mode: 0o600 });
}
export const removeKey = (path = KEY_PATH): void => rmSync(path, { force: true });
export const realReviewer = (): Gemini => new Gemini({ key: () => readKey(), model: process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL });
