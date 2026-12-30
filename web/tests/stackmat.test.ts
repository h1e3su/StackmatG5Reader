import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { KeyValueStore } from "../src/models/DataStore";
import { BluetoothOffError, type LinkHandlers, type StackmatLink } from "../src/models/stackmat/bleLink";
import { parseHistory, parseSolve, parseStatus, ProtocolError } from "../src/models/stackmat/protocol";
import { SolveLedger } from "../src/models/stackmat/SolveLedger";
import { StackmatModel } from "../src/models/StackmatModel";

const bytes = (hex: string): DataView => new DataView(Uint8Array.from(hex.split("-"), (x) => parseInt(x, 16)).buffer);
const memory = (): KeyValueStore => {
  const all = new Map<string, string>();
  return { getItem: (k) => all.get(k) ?? null, setItem: (k, v) => { all.set(k, v); } };
};

// ---------- Dựng gói như ESP32 ----------
const PHASE = { noSignal: 0, idle: 1, hands: 2, ready: 3, running: 4, stopped: 5 } as const;
interface Made { ms: number; simulated?: boolean }
function statusBytes(phase: keyof typeof PHASE, ms: number, seq: number, simulated = false): DataView {
  const v = new DataView(new ArrayBuffer(12));
  v.setUint8(0, 1); v.setUint8(1, PHASE[phase]); v.setUint8(2, simulated ? 4 : 0);
  v.setUint32(4, ms, true); v.setUint32(8, seq, true);
  return v;
}
function solveBytes(bootId: number, seq: number, solve?: Made): DataView {
  const v = new DataView(new ArrayBuffer(16));
  v.setUint8(0, 1); v.setUint8(1, solve?.simulated ? 4 : 0);
  v.setUint32(4, bootId, true); v.setUint32(8, seq, true); v.setUint32(12, solve?.ms ?? 0, true);
  return v;
}

/** ESP32 giả: nhớ các lần giải, cho phép làm rơi notify và rớt kết nối. */
class FakeEsp implements StackmatLink {
  supported = true;
  bootId = 77;
  solves: Made[] = [];
  handlers: LinkHandlers | null = null;
  picks = true;
  reachable = true;
  /** Số lần nối sắp tới sẽ treo, không bao giờ trả lời. */
  hangs = 0;
  bluetoothOff = false;
  opened = 0;

  async choose(): Promise<boolean> {
    if (this.bluetoothOff) throw new BluetoothOffError();
    return this.picks;
  }
  async open(handlers: LinkHandlers): Promise<void> {
    this.opened++;
    if (!this.reachable) throw new Error("ngoài tầm");
    if (this.hangs > 0) { this.hangs--; await new Promise(() => undefined); }
    this.handlers = handlers;
  }
  async readHistory(): Promise<DataView> {
    const out = new Uint8Array(128);
    for (let age = 0; age < 8; age++) {
      const seq = this.solves.length - age;
      out.set(new Uint8Array((seq > 0 ? solveBytes(this.bootId, seq, this.solves[seq - 1]) : solveBytes(this.bootId, 0)).buffer), age * 16);
    }
    return new DataView(out.buffer);
  }
  async readStatus(): Promise<DataView> {
    return statusBytes("idle", 0, this.solves.length);
  }
  close(): void {
    this.handlers = null;
  }

  status(phase: keyof typeof PHASE, ms = 0, simulated = false): void {
    this.handlers?.onStatus(statusBytes(phase, ms, this.solves.length, simulated));
  }
  notifySolve(): void {
    this.handlers?.onSolve(solveBytes(this.bootId, this.solves.length, this.solves.at(-1)));
  }
  finish(ms: number, simulated = false): void {
    this.solves.push({ ms, simulated });
    this.notifySolve();
    this.status("stopped", ms, simulated);
  }
  drop(): void {
    const { handlers } = this;
    this.handlers = null;
    handlers?.onLost();
  }
}

describe("đọc gói BLE", () => {
  // Các gói này ghi lại từ bo ESP32 thật.
  test("Status", () => {
    expect(parseStatus(bytes("01-05-04-53-4A-0D-00-00-02-00-00-00")))
      .toEqual({ phase: "stopped", simulated: true, ms: 3402, seq: 2 });
    expect(parseStatus(bytes("01-04-04-20-01-00-00-00-01-00-00-00"))).toMatchObject({ phase: "running", ms: 1 });
    expect(parseStatus(bytes("01-00-00-00-00-00-00-00-01-00-00-00"))).toMatchObject({ phase: "noSignal", simulated: false });
  });
  test("Solve", () => {
    expect(parseSolve(bytes("01-04-00-00-D5-A6-1B-99-03-00-00-00-1F-1E-00-00")))
      .toEqual({ simulated: true, bootId: 0x991ba6d5, seq: 3, ms: 7711 });
  });
  test("History trả về từ cũ tới mới, bỏ chỗ trống nhưng vẫn biết bootId", async () => {
    const esp = new FakeEsp();
    expect(parseHistory(await esp.readHistory())).toEqual({ bootId: 77, solves: [] });
    esp.solves = [{ ms: 1000 }, { ms: 2000 }, { ms: 3000 }];
    expect(parseHistory(await esp.readHistory()).solves.map((s) => [s.seq, s.ms])).toEqual([[1, 1000], [2, 2000], [3, 3000]]);
  });
  test("từ chối phiên bản lạ, pha lạ và gói cụt", () => {
    expect(() => parseStatus(bytes("02-05-04-53-4A-0D-00-00-02-00-00-00"))).toThrow(ProtocolError);
    expect(() => parseStatus(bytes("01-09-04-53-4A-0D-00-00-02-00-00-00"))).toThrow(ProtocolError);
    expect(() => parseSolve(bytes("01-04-00-00"))).toThrow(ProtocolError);
  });
});

describe("SolveLedger", () => {
  const record = (seq: number, bootId = 1) => ({ bootId, seq, ms: seq * 1000, simulated: false });
  const seqs = (ledger: SolveLedger, from: number, to: number, bootId = 1): number[] =>
    ledger.take({ bootId, solves: Array.from({ length: to - from + 1 }, (_, i) => record(from + i, bootId)) }).map((s) => s.seq);

  test("lần đầu gặp ESP32 chỉ đặt mốc, sau đó mỗi lần giải lấy đúng một lần", () => {
    const ledger = new SolveLedger(memory());
    expect(seqs(ledger, 1, 3)).toEqual([]);
    expect(seqs(ledger, 1, 5)).toEqual([4, 5]);
    expect(seqs(ledger, 1, 5)).toEqual([]);
  });
  test("ESP32 khởi động lại thì mọi lần giải đều mới", () => {
    const ledger = new SolveLedger(memory());
    seqs(ledger, 1, 5);
    expect(seqs(ledger, 1, 2, 9)).toEqual([1, 2]);
    expect(seqs(ledger, 1, 2, 9)).toEqual([]);
  });
  test("ESP32 vừa bật chưa có lần giải nào vẫn đặt mốc", () => {
    const ledger = new SolveLedger(memory());
    expect(ledger.follows(record(1))).toBe(false);
    ledger.take({ bootId: 1, solves: [] });
    expect([ledger.follows(record(1)), ledger.follows(record(2)), ledger.follows(record(1, 9))]).toEqual([true, false, false]);
    expect(seqs(ledger, 1, 1)).toEqual([1]);
  });
  test("hai tab dùng chung bộ nhớ không cùng ghi một lần giải", () => {
    const shared = memory(), one = new SolveLedger(shared), two = new SolveLedger(shared);
    one.take({ bootId: 1, solves: [] }); two.take({ bootId: 1, solves: [] });
    expect([seqs(one, 1, 1), seqs(two, 1, 1)]).toEqual([[1], []]);
  });
  test("trình duyệt chặn lưu trữ thì vẫn nhớ trong lúc mở trang", () => {
    const blocked = (): never => { throw new Error("chặn"); };
    const ledger = new SolveLedger({ getItem: blocked, setItem: blocked });
    ledger.take({ bootId: 1, solves: [] });
    expect([seqs(ledger, 1, 1), seqs(ledger, 1, 1)]).toEqual([[1], []]);
  });
});

describe("StackmatModel", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const settle = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
  const setup = (esp = new FakeEsp(), storage = memory()) => {
    const model = new StackmatModel(esp, new SolveLedger(storage));
    const log: string[] = [];
    model.on("run", () => log.push("run"));
    model.on("reset", () => log.push("reset"));
    model.on("solve", (s) => log.push(`${s.simulated ? "thử" : "giải"} ${s.ms}`));
    model.on("missed", (m) => log.push(`${m.reconnected ? "nối lại" : "mở lại"} ${m.solves.map((s) => s.ms).join(" ")}`));
    model.on("error", (e) => log.push(e));
    return { esp, model, log, storage };
  };

  test("một lượt giải bình thường", async () => {
    const { esp, model, log } = setup();
    await model.connect();
    expect([model.connection, model.live?.phase]).toEqual(["on", "idle"]);
    esp.status("noSignal");
    expect(model.live).toBeNull();
    esp.status("hands"); esp.status("ready"); esp.status("running", 10);
    await settle(300);
    expect(model.elapsed(performance.now())).toBeCloseTo(310, 0);
    esp.finish(5678);
    esp.status("stopped", 5678); esp.status("idle");
    await settle(2000);
    expect(log).toEqual(["run", "giải 5678", "reset"]);
    esp.finish(4321, true);
    expect(log.at(-1)).toBe("thử 4321");
  });
  test("reset là lúc giờ cũ trên timer về 0, không phải lúc bật timer hay hết lượt thử", async () => {
    const { esp, model, log } = setup();
    await model.connect();
    esp.status("idle"); esp.status("noSignal"); esp.status("idle");
    esp.status("stopped", 4000); esp.status("noSignal"); esp.status("idle"); // tắt timer rồi bật lại
    esp.status("stopped", 3000, true); esp.status("idle", 0, true);
    expect(log).toEqual([]);
    esp.status("stopped", 5000); esp.status("idle"); esp.status("idle");
    expect(log).toEqual(["reset"]);
  });
  test("số đang chạy không giật lùi khi gói tới trễ", async () => {
    const { esp, model } = setup();
    await model.connect();
    esp.status("running", 100);
    await settle(180); // gói lẽ ra tới sau 100 ms
    esp.status("running", 200);
    expect(model.elapsed(performance.now())).toBeCloseTo(280, 0);
  });
  test("Status tới trước Solve không gây ghi trùng", async () => {
    const { esp, model, log } = setup();
    await model.connect();
    esp.solves.push({ ms: 9000 });
    esp.status("stopped", 9000); esp.notifySolve(); esp.status("stopped", 9000); esp.status("idle");
    await settle(1000);
    expect(log).toEqual(["giải 9000", "reset"]);
  });
  test("notify Solve bị rơi thì lấy lại từ History", async () => {
    const { esp, model, log } = setup();
    await model.connect();
    esp.solves.push({ ms: 9000 });
    esp.status("stopped", 9000);
    await settle();
    expect(log).toEqual([]);
    esp.status("stopped", 9000);
    await settle();
    expect(log).toEqual(["giải 9000"]);
    esp.solves.push({ ms: 8000 }); // rơi hẳn, chỉ thấy lần sau
    esp.finish(7000);
    await settle();
    expect(log).toEqual(["giải 9000", "giải 8000", "giải 7000"]);
  });
  test("rớt kết nối thì tự nối lại và lấy đủ các lần giải lúc đó", async () => {
    const { esp, model, log } = setup();
    await model.connect();
    esp.finish(1000);
    esp.reachable = false;
    esp.drop();
    expect([model.connection, model.live]).toEqual(["lost", null]);
    await settle(5000);
    expect(esp.opened).toBeGreaterThan(2);
    esp.solves.push({ ms: 2000 }, { ms: 3000 });
    esp.reachable = true;
    await settle(8000);
    expect(model.connection).toBe("on");
    expect(log).toEqual(["giải 1000", "nối lại 2000 3000"]);
    esp.finish(4000);
    expect(log.at(-1)).toBe("giải 4000");
  });
  test("ESP32 mất điện giữa chừng: số thứ tự đếm lại từ đầu vẫn ghi đúng", async () => {
    const { esp, model, log } = setup();
    await model.connect();
    esp.finish(1000); esp.finish(2000);
    esp.bootId = 88; esp.solves = [];
    esp.drop();
    await settle(1000);
    esp.finish(3000);
    expect(log).toEqual(["giải 1000", "giải 2000", "giải 3000"]);
  });
  test("mở lại trang: chỉ lấy những lần chưa nhận", async () => {
    const first = setup();
    first.esp.solves.push({ ms: 500 }); // có từ trước khi web gặp ESP32
    await first.model.connect();
    first.esp.finish(1000);
    first.model.disconnect();
    first.esp.solves.push({ ms: 2000 });
    const { model, log } = setup(first.esp, first.storage);
    await model.connect();
    expect([first.log, log]).toEqual([["giải 1000"], ["mở lại 2000"]]);
  });
  test("lệnh Bluetooth bị treo thì đóng và nối lại", async () => {
    const { esp, model, log } = setup();
    esp.hangs = 1;
    void model.connect();
    await settle(9000);
    expect(model.connection).toBe("connecting");
    await settle(2000);
    expect(model.connection).toBe("on");
    esp.hangs = 2;
    esp.drop();
    await settle(20000);
    expect(model.connection).toBe("lost");
    await settle(4000);
    expect(model.connection).toBe("on");
    esp.finish(1234);
    expect(log).toEqual(["giải 1234"]);
  });
  test("bấm Huỷ khi đang treo thì dừng hẳn", async () => {
    const { esp, model, log } = setup();
    esp.hangs = 5;
    void model.connect();
    await settle(3000);
    model.disconnect();
    await settle(60000);
    expect([model.connection, esp.opened, log]).toEqual(["off", 1, []]);
  });
  test("người dùng ngắt thì không tự nối lại", async () => {
    const { esp, model } = setup();
    await model.connect();
    esp.drop();
    model.disconnect();
    await settle(20000);
    expect([model.connection, esp.opened]).toEqual(["off", 1]);
  });
  test("không chọn thiết bị, Bluetooth tắt, không nối được, trình duyệt không hỗ trợ", async () => {
    const { esp, model, log } = setup();
    esp.picks = false;
    await model.connect();
    expect([model.connection, log]).toEqual(["off", []]);
    esp.bluetoothOff = true;
    await model.connect();
    esp.bluetoothOff = false; esp.picks = true; esp.reachable = false;
    void model.connect();
    await settle(1000);
    expect(esp.opened).toBe(2);
    expect([model.connection, log]).toEqual(["off", ["bluetooth-off", "failed"]]);
    const old = new FakeEsp();
    old.supported = false;
    expect(setup(old).model.connection).toBe("unsupported");
  });
  test("firmware khác phiên bản thì báo lỗi thay vì đọc sai", async () => {
    const { esp, model, log } = setup();
    esp.readStatus = async () => { const v = statusBytes("idle", 0, 0); v.setUint8(0, 2); return v; };
    await model.connect();
    expect([model.connection, log]).toEqual(["off", ["firmware"]]);
  });
});
