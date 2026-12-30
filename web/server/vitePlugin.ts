/** Chạy /api ngay trong máy chủ thử của Vite, nên `npm run dev` là đủ cho cả trang và dữ liệu. */
import type { Plugin, PreviewServer, ViteDevServer } from "vite";
import { realReviewer } from "./aiKey.ts";
import { createApi } from "./app.ts";
import { openDb } from "./db.ts";
import { addDemoAccounts } from "./demo.ts";
import { fakeReviewer } from "./fakeReviewer.ts";
import { DB_PATH, DEMO_DB_PATH, DEMO_VIDEO_DIR, VIDEO_DIR } from "./paths.ts";

export function api(demo: boolean): Plugin {
  const attach = async ({ middlewares, httpServer }: ViteDevServer | PreviewServer): Promise<void> => {
    const db = openDb(demo ? DEMO_DB_PATH : DB_PATH);
    if (demo) await addDemoAccounts(db);
    // Bản chạy thử luôn dùng AI giả, kể cả khi máy này có khoá thật.
    const handle = createApi({ db, reviews: demo ? { folder: DEMO_VIDEO_DIR, reviewer: fakeReviewer() } : { folder: VIDEO_DIR, reviewer: realReviewer() } });
    middlewares.use((req, res, next) => { if (!handle(req, res)) next(); });
    httpServer?.on("close", () => { if (db.isOpen) db.close(); });
  };
  return { name: "cube-timer-api", configureServer: attach, configurePreviewServer: attach };
}
