/** Chạy /api ngay trong máy chủ thử của Vite, nên `npm run dev` là đủ cho cả trang và dữ liệu. */
import type { Plugin, PreviewServer, ViteDevServer } from "vite";
import { createApi } from "./app.ts";
import { openDb } from "./db.ts";
import { addDemoAccounts } from "./demo.ts";
import { DB_PATH, DEMO_DB_PATH } from "./paths.ts";

export function api(demo: boolean): Plugin {
  const attach = async ({ middlewares, httpServer }: ViteDevServer | PreviewServer): Promise<void> => {
    const db = openDb(demo ? DEMO_DB_PATH : DB_PATH);
    if (demo) await addDemoAccounts(db);
    const handle = createApi({ db });
    middlewares.use((req, res, next) => { if (!handle(req, res)) next(); });
    httpServer?.on("close", () => { if (db.isOpen) db.close(); });
  };
  return { name: "cube-timer-api", configureServer: attach, configurePreviewServer: attach };
}
