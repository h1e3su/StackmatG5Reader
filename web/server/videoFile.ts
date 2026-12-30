/** Trả một video về trình duyệt, từng đoạn một nếu trình duyệt hỏi: thẻ video cần thế mới tua được. */
import { createReadStream } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { VIDEO_TYPE } from "../src/models/video/limits.ts";
import type { VideoFile } from "./reviews.ts";

/** undefined: trình duyệt hỏi cả file. null: hỏi một đoạn không có. */
export function readRange(header: string | undefined, size: number): { start: number; end: number } | null | undefined {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? "") ?? [];
  if (from === undefined || (!from && !to)) return undefined;
  const start = from ? Number(from) : Math.max(0, size - Number(to)), end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start <= end && start < size ? { start, end } : null;
}
export function sendVideo(req: IncomingMessage, res: ServerResponse, { path, size }: VideoFile): void {
  const range = readRange(req.headers.range, size);
  res.setHeader("accept-ranges", "bytes");
  res.setHeader("cache-control", "private, no-store");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("cross-origin-resource-policy", "same-origin");
  if (range === null) {
    res.writeHead(416, { "content-range": `bytes */${size}` }).end();
    return;
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  const stream = createReadStream(path, { start, end });
  // File mất thì phải biết trước khi gửi header.
  stream.once("open", () => {
    res.writeHead(range ? 206 : 200, { "content-type": VIDEO_TYPE, "content-length": end - start + 1, ...(range && { "content-range": `bytes ${start}-${end}/${size}` }) });
    stream.pipe(res);
  });
  stream.once("error", () => { if (res.headersSent) res.destroy(); else res.writeHead(404).end(); });
  res.once("close", () => stream.destroy());
}
