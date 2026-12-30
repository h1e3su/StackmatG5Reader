/** File dữ liệu nằm ngoài web/, vì máy chủ thử của Vite cho đọc mọi thứ trong web/. */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const inData = (name: string): string => fileURLToPath(new URL(`../../data/${name}`, import.meta.url));
export const DB_PATH = process.env.CUBETIMER_DB || inData("cubetimer.db");
export const DEMO_DB_PATH = inData("demo.db");
/** Video và khoá AI nằm cạnh file dữ liệu, nên đổi CUBETIMER_DB là đổi cả ba. */
export const VIDEO_DIR = join(dirname(DB_PATH), "videos");
export const DEMO_VIDEO_DIR = inData("demo-videos");
export const KEY_PATH = join(dirname(DB_PATH), "gemini.key");
