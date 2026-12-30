/** Phần đồng bộ của web nói chuyện với máy chủ thật, qua HTTP, với nhiều "trình duyệt" cùng lúc. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApi } from "../src/app.ts";
import { Auth } from "../src/auth.ts";
import type { Db } from "../src/db.ts";
import { freshDb } from "./freshDb.ts";
import { AccountModel } from "../../frontend/src/models/account/AccountModel";
import { ApiClient, ApiError } from "../../frontend/src/models/account/ApiClient";
import { SyncModel } from "../../frontend/src/models/account/SyncModel";
import { CfopModel } from "../../frontend/src/models/CfopModel";
import { DataStore } from "../../frontend/src/models/DataStore";
import { SessionModel } from "../../frontend/src/models/SessionModel";
import { SettingsModel } from "../../frontend/src/models/SettingsModel";

const PASSWORD = "mat khau cua thay", FAST = 10;
let db: Db, server: Server, base: string, auth: Auth;

const memory = () => {
  const all: Record<string, string> = {};
  return { all, getItem: (k: string) => all[k] ?? null, setItem: (k: string, v: string) => { all[k] = v; }, removeItem: (k: string) => { delete all[k]; } };
};
/** Một trình duyệt trên một máy: localStorage và cookie còn lại khi mở lại trang. */
class Machine {
  storage = memory();
  tab = memory();
  cookie = "";
  online = true;
  /** Các tab mở trước đó phải thôi chạy khi tải lại trang. */
  page = this.open();

  open() {
    const send: typeof fetch = async (path, init) => {
      if (!this.online) throw new TypeError("Failed to fetch");
      const res = await fetch(base + String(path), { ...init, headers: { ...init?.headers as Record<string, string>, cookie: this.cookie } });
      const set = res.headers.get("set-cookie");
      if (set) this.cookie = set.split(";")[0];
      return res;
    };
    const store = new DataStore(this.storage), api = new ApiClient(send), sync = new SyncModel(store, this.storage, api);
    const account = new AccountModel(store, this.storage, this.tab, api, sync);
    return { store, sync, account, sessions: new SessionModel(store), cfop: new CfopModel(store), settings: new SettingsModel(store) };
  }
  async reload() {
    this.page = this.open();
    await this.page.account.start();
    return this.page;
  }
  closeBrowser(): void {
    this.tab = memory();
    if (!/Max-Age/.test(this.cookie)) this.cookie = "";
  }
  async login(name = "minh", remember = false) {
    await this.page.account.login(name, PASSWORD, remember);
    return this.page;
  }
}
const times = (page: { sessions: SessionModel }): number[] => page.sessions.list.flatMap((s) => s.solves.map((v) => v.ms));
const settled = (page: { sync: SyncModel }) => vi.waitFor(() => expect([page.sync.state, page.sync.pending]).toEqual(["synced", 0]), { timeout: 4000 });

beforeEach(async () => {
  db = await freshDb();
  auth = new Auth(db, { hashCost: FAST });
  await auth.addTeacher("Thầy Minh", "minh", PASSWORD);
  await auth.addTeacher("Cô Hoa", "hoa", PASSWORD);
  const api = await createApi({ db, hashCost: FAST });
  server = createServer((req, res) => void api(req, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  await db.close();
});

describe("đưa dữ liệu trong trình duyệt lên tài khoản", () => {
  const filled = () => {
    const m = new Machine(), { sessions, cfop, settings } = m.page;
    sessions.addSolve(11000, 0, "R U"); sessions.addSolve(12000, 2, "U R"); sessions.create("Một tay"); sessions.addSolve(30000, -1, "F");
    cfop.addAlg("PLL-T", "R U R' U'", "nhớ"); cfop.setStatus("PLL-T", "done"); cfop.createCustom("Riêng", "R U2 R'", "");
    settings.update({ hold: 550 });
    return m;
  };
  test("chép đủ lên tài khoản mới, bản trên máy vẫn còn nguyên", async () => {
    const m = filled(), before = structuredClone(m.page.store.data);
    const page = await m.login();
    expect(times(page)).toEqual([]);
    expect(page.account.localExtras()).toEqual({ solves: 3, algs: 2 });
    expect(page.account.shouldAskImport()).toBe(true);
    expect(page.account.shouldAskImport()).toBe(false); // chỉ hỏi một lần
    page.account.importLocal();
    await settled(page);
    expect(page.account.localExtras()).toEqual({ solves: 0, algs: 0 });

    const other = await new Machine().login();
    expect(other.store.data).toEqual({ ...before, look: other.store.data.look });
    await page.account.logout();
    expect(page.store.data).toEqual(before);
  });
  test("tài khoản đã có dữ liệu thì chỉ thêm, làm hai lần không bị trùng", async () => {
    const first = await new Machine().login();
    first.sessions.addSolve(9000, 0, ""); first.cfop.addAlg("PLL-T", "R U R'"); first.settings.update({ hold: 1000 });
    await settled(first);
    const m = filled(), page = await m.login();
    page.account.importLocal();
    page.account.importLocal();
    await settled(page);
    expect(times(page).sort()).toEqual([11000, 12000, 30000, 9000]);
    expect(page.cfop.algs("PLL-T").map((a) => a.text)).toEqual(["R U R'", "R U R' U'"]);
    expect(page.cfop.status("PLL-T")).toBe("done");
    expect(page.settings.value.hold).toBe(1000);
  });
});

describe("đồng bộ", () => {
  test("không đăng nhập thì mọi thứ như cũ và không gọi máy chủ khi ghi", async () => {
    const m = new Machine(), page = await m.reload();
    m.online = false;
    page.sessions.addSolve(10000, 0, "");
    expect(page.account.user).toBeNull();
    expect(Object.keys(m.storage.all)).toEqual(["cubetimer.sessions"]);
    expect(times(await m.reload())).toEqual([10000]);
  });
  test("mất mạng vẫn ghi được, có mạng lại thì gửi bù, kể cả sau khi tải lại trang", async () => {
    const m = new Machine();
    await m.login();
    m.online = false;
    m.page.sessions.addSolve(10000, 0, "");
    m.page.sessions.addSolve(11000, 0, "");
    m.page.sessions.removeSolve(m.page.sessions.lastSolve!.id);
    let page = await m.reload();
    expect(page.account.user?.name).toBe("Thầy Minh");
    expect(page.sync.state).toBe("offline");
    page.sessions.addSolve(12000, 0, "");
    page = await m.reload();
    expect(times(page)).toEqual([10000, 12000]);
    expect(page.sync.pending).toBeGreaterThan(0);
    m.online = true;
    await page.sync.refresh();
    await settled(page);
    expect(times(await new Machine().login())).toEqual([10000, 12000]);
  });
  test("hai máy cùng ghi thì giữ cả hai, xoá ở máy này thì mất ở máy kia", async () => {
    const a = await new Machine().login();
    a.sessions.addSolve(1000, 0, ""); a.sessions.addSolve(2000, 0, "");
    await settled(a);
    const b = await new Machine().login();
    expect(times(b)).toEqual([1000, 2000]);
    b.sessions.removeSolve(b.sessions.current.solves[0].id);
    b.cfop.setStatus("PLL-T", "done");
    a.sessions.addSolve(3000, 0, "");
    a.sessions.setPenalty(a.sessions.current.solves[1].id, 2);
    await Promise.all([a.sync.refresh(), b.sync.refresh()]);
    await a.sync.refresh(); await b.sync.refresh();
    for (const page of [a, b]) {
      expect(times(page)).toEqual([2000, 3000]);
      expect(page.sessions.current.solves[0].penalty).toBe(2);
      expect(page.cfop.status("PLL-T")).toBe("done");
    }
  });
  test("máy mới đăng nhập không thêm phiên trống vào tài khoản", async () => {
    const a = await new Machine().login();
    a.sessions.rename("3x3"); a.sessions.addSolve(1000, 0, "");
    await settled(a);
    const b = await new Machine().login();
    await settled(b);
    expect(b.sessions.list.map((s) => s.name)).toEqual(["3x3"]);
  });
});

describe("đăng nhập và đăng xuất trên máy dùng chung", () => {
  test("người sau không thấy dữ liệu của người trước", async () => {
    const m = new Machine(), page = await m.login();
    page.sessions.addSolve(1000, 0, "");
    expect(await page.account.logout()).toEqual({ kept: 0 });
    expect(Object.keys(m.storage.all).filter((k) => k.includes(".u."))).toEqual([]);
    expect(times(await m.login("hoa"))).toEqual([]);
    await m.page.account.logout();
    expect(times(await m.login("minh"))).toEqual([1000]);
  });
  test("mật khẩu không bao giờ nằm trong bộ nhớ trình duyệt", async () => {
    const m = new Machine();
    await m.login("minh", true);
    expect(JSON.stringify([m.storage.all, m.tab.all])).not.toContain(PASSWORD);
    expect(JSON.stringify([m.storage.all, m.tab.all])).not.toContain(m.cookie.split("=")[1]);
  });
  test("mất mạng thì chưa đăng xuất được và báo rõ", async () => {
    const m = new Machine(), page = await m.login();
    m.online = false;
    await expect(page.account.logout()).rejects.toMatchObject({ kind: "offline" });
    expect(page.account.user).not.toBeNull();
  });
  test("sai mật khẩu và mất mạng là hai lỗi khác nhau", async () => {
    const m = new Machine();
    await expect(m.page.account.login("minh", "sai bét", false)).rejects.toMatchObject({ kind: "refused", code: "wrong_password" });
    m.online = false;
    const e = await m.page.account.login("minh", PASSWORD, false).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ kind: "offline" });
    expect(m.page.account.user).toBeNull();
  });
  test("phiên hết hạn: vẫn ghi trên máy, đăng nhập lại thì gửi lên", async () => {
    const m = new Machine(), page = await m.login("minh", true);
    await db.run("DELETE FROM logins");
    page.sessions.addSolve(1000, 0, "");
    await vi.waitFor(() => expect(page.account.expired).toBe(true), { timeout: 4000 });
    page.sessions.addSolve(2000, 0, "");
    const again = await m.reload();
    expect(again.account.expired).toBe(true);
    expect(times(again)).toEqual([1000, 2000]);
    await m.login("minh", true);
    await settled(again);
    expect(again.account.expired).toBe(false);
    expect(times(await new Machine().login())).toEqual([1000, 2000]);
  });
  test("không chọn nhớ đăng nhập: đóng trình duyệt là người khác mở lên không thấy gì", async () => {
    const m = new Machine();
    (await m.login()).sessions.addSolve(1000, 0, "");
    await settled(m.page);
    expect((await m.reload()).account.user?.username).toBe("minh"); // tải lại trang thì vẫn còn
    m.closeBrowser();
    const page = await m.reload();
    expect(page.account.user).toBeNull();
    expect(times(page)).toEqual([]);
    expect(Object.keys(m.storage.all).filter((k) => k.includes(".u."))).toEqual([]);
  });
  test("mật khẩu tạm: chưa mở dữ liệu cho tới khi đặt mật khẩu mới", async () => {
    const teacherId = String((await db.get("SELECT id FROM users WHERE username = 'minh'"))?.id);
    const { username, password } = await auth.invite(teacherId, "An", "");
    const m = new Machine(), { account } = m.page;
    await account.login(username, password, false);
    expect([account.user, account.newcomer?.name]).toEqual([null, "An"]);
    expect((await m.reload()).account.newcomer?.name).toBe("An");
    await m.page.account.changePassword("", "mật khẩu của An");
    expect([m.page.account.user?.name, m.page.account.newcomer]).toEqual(["An", null]);
  });
});
