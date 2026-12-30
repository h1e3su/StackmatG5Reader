/** Mọi thứ của riêng máy này nằm trong data/ ở gốc dự án (đổi được bằng CUBETIMER_DATA), không đưa lên GitHub. */
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DATA_DIR = resolve(process.env.CUBETIMER_DATA || fileURLToPath(new URL("../../data", import.meta.url)));
/** Địa chỉ PostgreSQL, có cả mật khẩu. */
export const DB_URL_PATH = join(DATA_DIR, "postgres.url");
export const VIDEO_DIR = join(DATA_DIR, "videos");
export const DEMO_VIDEO_DIR = join(DATA_DIR, "demo-videos");
export const KEY_PATH = join(DATA_DIR, "gemini.key");
/** File của các bản trước khi chuyển sang PostgreSQL. */
export const OLD_DB_PATH = join(DATA_DIR, "cubetimer.db");
