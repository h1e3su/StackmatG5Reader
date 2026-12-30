import { describe, expect, test } from "vitest";
import { invert, parseAlg } from "../src/models/cube/algorithm";
import { applyMoves, solvedState, type CubeState } from "../src/models/cube/cube";
import { MotionMeter } from "../src/models/video/MotionMeter";
import { stageTimes } from "../src/models/video/stages";
import { makeWebm, type EncodedFrame } from "../src/models/video/webm";

const parse = (alg: string) => parseAlg(alg).moves;
const CROSS = "R' F", F2L = "R U R'", OLL = "F R U R' U' F'", PLL = "R U' R U R U R U' R' U' R2";
const start = applyMoves(solvedState(), invert(parse(`${CROSS} ${F2L} ${OLL} ${PLL}`)));

describe("các giai đoạn", () => {
  const steps = (alg: string) => {
    let state: CubeState = start;
    return [{ time: 0, state }, ...parse(alg).map((m, i) => ({ time: (i + 1) * 100, state: (state = applyMoves(state, [m])) }))];
  };
  test("tìm ra lúc xong cross, F2L, OLL dù cầm khối kiểu nào", () => {
    expect(stageTimes(steps(`${CROSS} ${F2L} ${OLL} ${PLL}`))).toEqual({ cross: 200, f2l: 500, oll: 1100 });
    const turned = steps(`${CROSS} ${F2L} ${OLL} ${PLL}`).map((s) => ({ ...s, state: applyMoves(s.state, parse("x' y")) }));
    expect(stageTimes(turned)).toEqual({ cross: 200, f2l: 500, oll: 1100 });
  });
  test("chưa giải tới nơi thì không đoán", () => {
    expect(stageTimes(steps(`${CROSS} ${F2L}`))).toBeNull();
    expect(stageTimes([])).toBeNull();
  });
});

describe("đo chuyển động", () => {
  const flat = (value: number) => ({ width: 40, height: 40, data: new Uint8ClampedArray(6400).fill(value) });
  test("cảnh đứng yên hoặc quá ít hình thì không kết luận gì", () => {
    const still = new MotionMeter(), few = new MotionMeter();
    for (let t = 0; t < 3000; t += 33) still.see(flat(90), t);
    few.see(flat(10), 0);
    expect(still.pauses(0, 3000)).toBeNull();
    expect(few.pauses(0, 3000)).toBeNull();
  });
});

describe("đóng gói WebM", () => {
  const frames: EncodedFrame[] = Array.from({ length: 90 }, (_, i) => ({ time: i * 33.4, key: i % 30 === 0, data: new Uint8Array(50 + i).fill(i) }));
  const join = (parts: readonly Uint8Array[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => [...p]));
  /** Đọc lại các phần tử ở một tầng: [mã, vị trí bắt đầu, nội dung]. */
  function read(data: Uint8Array): [id: string, at: number, body: Uint8Array][] {
    const out: [string, number, Uint8Array][] = [];
    for (let i = 0; i < data.length;) {
      const length = Math.clz32(data[i]) - 23, id = [...data.subarray(i, i + length)].map((b) => b.toString(16).padStart(2, "0")).join("");
      const size = [...data.subarray(i + length + 1, i + length + 8)].reduce((n, b) => n * 256 + b, 0), from = i + length + 8;
      expect(data[i + length]).toBe(1);
      out.push([id, i, data.subarray(from, from + size)]);
      i = from + size;
    }
    return out;
  }
  const value = (b: Uint8Array): number => b.reduce((n, x) => n * 256 + x, 0);

  test("đủ khung hình, đúng giờ, và Cues trỏ đúng đầu từng cụm", () => {
    const file = read(join(makeWebm(frames, { width: 854, height: 480, duration: 3000 })));
    expect(file.map(([id]) => id)).toEqual(["1a45dfa3", "18538067"]);
    const segment = read(file[1][2]), clusters = segment.filter(([id]) => id === "1f43b675");
    expect(segment.map(([id]) => id)).toEqual(["1549a966", "1654ae6b", "1c53bb6b", ...Array(3).fill("1f43b675")]);
    const blocks = clusters.flatMap(([, , body]) => {
      const [time, ...rest] = read(body);
      return rest.map(([, , b]) => ({ time: value(time[2]) + value(b.subarray(1, 3)), key: b[3] === 0x80, size: b.length - 4 }));
    });
    expect(blocks).toEqual(frames.map((f) => ({ time: Math.round(f.time), key: f.key, size: f.data.length })));
    const cues = read(segment[2][2]).map(([, , point]) => read(point)).map(([time, place]) => [value(time[2]), value(read(place[2])[1][2])]);
    expect(cues).toEqual(clusters.map(([, at, body]) => [value(read(body)[0][2]), at]));
  });
  test("lâu không có khung đầy đủ thì vẫn tách cụm, và phải bắt đầu bằng khung đầy đủ", () => {
    const long = [0, 20_000, 40_000, 65_000].map((time, i) => ({ time, key: i === 0, data: new Uint8Array(3) }));
    const segment = read(read(join(makeWebm(long, { width: 2, height: 2, duration: 66_000 })))[1][2]);
    expect(segment.filter(([id]) => id === "1f43b675")).toHaveLength(2);
    expect(() => makeWebm(long.slice(1), { width: 2, height: 2, duration: 1 })).toThrow();
  });
});
