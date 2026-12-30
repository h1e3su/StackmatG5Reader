/** File dữ liệu nằm ngoài web/, vì máy chủ thử của Vite cho đọc mọi thứ trong web/. */
import { fileURLToPath } from "node:url";

const inData = (name: string): string => fileURLToPath(new URL(`../../data/${name}`, import.meta.url));
export const DB_PATH = process.env.CUBETIMER_DB || inData("cubetimer.db");
export const DEMO_DB_PATH = inData("demo.db");
