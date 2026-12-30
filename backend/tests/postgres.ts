/**
 * Dựng một PostgreSQL tạm cho cả lượt kiểm tra, ở cổng và thư mục riêng, xong thì xoá. Không đụng tới PostgreSQL đang chạy trên máy.
 * Máy không có bộ cài PostgreSQL thì đặt CUBETIMER_TEST_DB là địa chỉ của một tài khoản được tạo cơ sở dữ liệu.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    postgres: string;
    /** PostgreSQL này do lượt kiểm tra dựng lên, nên tạo vai trò trong đó cũng không ảnh hưởng tới ai. */
    ours: boolean;
  }
}

const exe = process.platform === "win32" ? ".exe" : "";
function findTools(): string {
  const inside = (root: string): string[] => (existsSync(root) ? readdirSync(root).sort((a, b) => Number(b) - Number(a)).map((v) => join(root, v, "bin")) : []);
  const places = [process.env.PG_BIN ?? "", ...(process.env.PATH ?? "").split(delimiter), ...inside("C:/Program Files/PostgreSQL"), ...inside("/usr/lib/postgresql"),
    "/opt/homebrew/opt/postgresql/bin", "/usr/local/opt/postgresql/bin"];
  const found = places.find((p) => p && existsSync(join(p, `initdb${exe}`)));
  if (!found) throw new Error("Không thấy PostgreSQL trên máy. Hãy cài PostgreSQL, đặt PG_BIN là thư mục bin của nó, hoặc đặt CUBETIMER_TEST_DB.");
  return found;
}
const freePort = (): Promise<number> => new Promise((done, fail) => {
  const probe = createServer().once("error", fail).listen(0, "127.0.0.1", () => {
    const { port } = probe.address() as AddressInfo;
    probe.close(() => done(port));
  });
});

export default async function setup(project: TestProject): Promise<(() => void) | undefined> {
  const given = process.env.CUBETIMER_TEST_DB;
  if (given) {
    project.provide("postgres", given);
    project.provide("ours", false);
    return undefined;
  }
  const bin = findTools(), folder = mkdtempSync(join(tmpdir(), "cubetimer-pg-")), data = join(folder, "data"), log = join(folder, "log.txt"), port = await freePort();
  // Không nối ống tới các lệnh này: máy chủ PostgreSQL giữ ống mở thì lệnh không bao giờ trả về trên Windows.
  const run = (tool: string, ...args: string[]): void => {
    const { status, error } = spawnSync(join(bin, tool + exe), args, { stdio: "ignore", windowsHide: true });
    if (status !== 0) throw new Error(`${tool} hỏng (${error?.message ?? `mã ${status}`}). ${existsSync(log) ? readFileSync(log, "utf8").slice(-2000) : ""}`);
  };
  run("initdb", "-D", data, "-U", "test", "-A", "trust", "-E", "UTF8", "--locale=C", "--no-sync");
  // Mất điện giữa chừng thì cũng chỉ mất dữ liệu thử, nên bỏ các bước ghi chắc xuống đĩa cho nhanh.
  appendFileSync(join(data, "postgresql.conf"), `\nlisten_addresses = '127.0.0.1'\nport = ${port}\nunix_socket_directories = ''\nfsync = off\nsynchronous_commit = off\nfull_page_writes = off\nlc_messages = 'C'\n`);
  run("pg_ctl", "start", "-D", data, "-l", log, "-w");
  project.provide("postgres", `postgres://test@127.0.0.1:${port}/postgres`);
  project.provide("ours", true);
  return () => {
    run("pg_ctl", "stop", "-D", data, "-m", "immediate", "-w");
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
}
