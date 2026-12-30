/** Bản phát hành của giao diện: trả file đã build và chuyển /api sang máy chủ dữ liệu. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { frontServer } from "./frontServer.mjs";

let folder: string, api: Server, front: Server, seen: { method?: string; url?: string; headers: IncomingHttpHeaders; body: string }[];
const listen = (s: Server): Promise<string> => new Promise((done) => s.listen(0, "127.0.0.1", () => done(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
const close = (s: Server): Promise<void> => new Promise((done) => { s.close(() => done()); s.closeAllConnections(); });
let apiAt: string, at: string;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "cube-front-"));
  mkdirSync(join(folder, "dist", "assets"), { recursive: true });
  writeFileSync(join(folder, "bi-mat.txt"), "bí mật");
  writeFileSync(join(folder, "dist", "index.html"), "<p>trang</p>");
  writeFileSync(join(folder, "dist", "assets", "a.js"), "1");
  seen = [];
  api = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; }).on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.writeHead(201, { "content-type": "application/json", "set-cookie": ["a=1; HttpOnly", "b=2"] }).end('{"ok":true}');
    });
  });
  apiAt = await listen(api);
  at = await listen(front = frontServer({ dist: join(folder, "dist"), api: apiAt }));
});
afterEach(async () => {
  await Promise.all([close(front), close(api)]);
  rmSync(folder, { recursive: true, force: true });
});
/** fetch tự rút gọn "..", nên phải gửi đường dẫn thô. */
const raw = (path: string): Promise<number> => new Promise((done, fail) => {
  const { hostname, port } = new URL(at);
  request({ hostname, port, path }, (res) => { res.resume(); done(res.statusCode!); }).on("error", fail).end();
});

test("trả trang và file đã build, kèm các header bảo vệ", async () => {
  const page = await fetch(at);
  expect([page.status, await page.text(), page.headers.get("cache-control")]).toEqual([200, "<p>trang</p>", "no-cache"]);
  expect(page.headers.get("content-security-policy")).toContain("default-src 'self'");
  expect((await fetch(`${at}/assets/a.js`)).headers.get("cache-control")).toContain("immutable");
  expect((await fetch(`${at}/khong-co`)).status).toBe(404);
  expect((await fetch(at, { method: "POST" })).status).toBe(405);
});
test("không đọc được file ngoài thư mục đã build", async () => {
  for (const path of ["/../bi-mat.txt", "/..%2fbi-mat.txt", "/..%5cbi-mat.txt", "/assets/../../bi-mat.txt", "/%2e%2e/bi-mat.txt"]) expect(await raw(path), path).toBe(404);
  expect(await raw("/%E0%A4%A")).toBe(400);
});
test("/api được chuyển nguyên vẹn, giữ Host và cookie; địa chỉ người dùng tự khai bị ghi đè", async () => {
  const res = await fetch(`${at}/api/classes?teacher=x`, { method: "POST", headers: { "content-type": "application/json", cookie: "k=v", "x-forwarded-for": "1.2.3.4" }, body: '{"name":"Lớp"}' });
  expect([res.status, await res.json(), res.headers.getSetCookie()]).toEqual([201, { ok: true }, ["a=1; HttpOnly", "b=2"]]);
  expect(seen).toMatchObject([{ method: "POST", url: "/api/classes?teacher=x", body: '{"name":"Lớp"}', headers: { cookie: "k=v", host: new URL(at).host, "x-forwarded-for": "127.0.0.1" } }]);
});
test("đứng sau proxy https thì tin địa chỉ mà proxy đó ghi", async () => {
  const behind = frontServer({ dist: join(folder, "dist"), api: apiAt, behindProxy: true });
  await fetch(`${await listen(behind)}/api/me`, { headers: { "x-forwarded-for": "1.2.3.4" } });
  expect(seen[0].headers["x-forwarded-for"]).toBe("1.2.3.4");
  await close(behind);
});
test("máy chủ dữ liệu tắt thì trang vẫn mở được, /api báo lỗi thay vì treo", async () => {
  await close(api);
  expect((await fetch(at)).status).toBe(200);
  expect((await fetch(`${at}/api/me`)).status).toBe(502);
});
test("bản trên Vercel gửi đúng các header bảo vệ như bản chạy ở máy", async () => {
  const { headers } = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const page = await fetch(at), asset = await fetch(`${at}/assets/a.js`);
  for (const { key, value } of headers.find((h) => h.source === "/(.*)")!.headers) expect(page.headers.get(key), key).toBe(value);
  for (const { key, value } of headers.find((h) => h.source === "/assets/(.*)")!.headers) expect(asset.headers.get(key), key).toBe(value);
});
test("trang không có mã viết thẳng trong HTML, vì bản phát hành cấm", () => {
  expect(readFileSync(new URL("../index.html", import.meta.url), "utf8")).not.toMatch(/<script(?![^>]*\bsrc=)/);
});
