import { describe, expect, test } from "vitest";
import { parseAlg } from "../src/models/cube/algorithm";
import { colorsOf, stateFromColors } from "../src/models/cube/colors";
import { applyMoves, solvedState } from "../src/models/cube/cube";
import { costTable, guessColor, quantize } from "../src/models/vision/colorSpace";
import { readFace } from "../src/models/vision/faceReader";
import type { Rgb } from "../src/models/vision/frame";
import { dimWhite, sameFace, sortShots } from "../src/models/vision/centers";
import { zoomFor } from "../src/models/vision/lens";
import { labelColors } from "../src/models/vision/labelColors";
import { FACE_ON, GLOSSY, mul, random, render, scene, turn, type Rot, type Scene } from "./fakeCamera";

const after = (alg: string) => applyMoves(solvedState(), parseAlg(alg).moves);
const SCRAMBLES = ["D2 F2 U' R2 U B2 L2 U' R2 D' F' L B' D' U2 R' F U2 L2", "R U R' U'", "F2 L' B2 R' D2 R' U2 B2 D2 R' F2 U' L' B' R2 D' F R' U",
  "R U R' U' R' F R2 U' R' U' R U R' F'", "M2 U2 M2 U2"];

/** Xoay khối để mặt thứ i (U R F D L B) nhìn vào camera, đúng chiều của bản trải phẳng. */
export const SHOW: readonly Rot[] = [turn("x", 90), turn("y", -90), FACE_ON, turn("x", -90), turn("y", 90), turn("y", 180)];
/** Khoảng cách để một mặt vừa khít khung ngắm (0.54 chiều cao ảnh). */
export const guideDistance = (sc: Scene): number => (sc.focal * sc.width * 3) / (0.54 * sc.height) + 1.5;

describe("màu và trạng thái", () => {
  test("đổi qua lại giữa trạng thái và màu", () => {
    for (const s of SCRAMBLES) expect(stateFromColors(colorsOf(after(s))), s).toEqual({ state: after(s) });
  });
  test("phát hiện khối không có thật", () => {
    const c = colorsOf(solvedState());
    const swap = (i: number, j: number) => c.map((v, k) => (k === i ? c[j] : k === j ? c[i] : v));
    expect(stateFromColors(c.map((v, i) => (i === 0 ? 1 : v)))).toEqual({ problem: "count" });
    expect(stateFromColors(swap(0, 9))).toEqual({ problem: "pieces" });
    expect(stateFromColors(swap(7, 19))).toEqual({ problem: "parity" }); // một cạnh bị lật
    expect(stateFromColors(swap(19, 10))).toEqual({ problem: "parity" }); // hai cạnh đổi chỗ
  });
});

describe("quét sáu mặt", () => {
  const scan = (sc: Scene, state: readonly number[], seed: number, roll: readonly number[] = []) => {
    const rng = random(seed), jitter = (k: number) => (rng() - 0.5) * 2 * k;
    const rgb: Rgb[] = [];
    let clear = 0;
    SHOW.forEach((show, i) => {
      const wobble = mul(turn("y", jitter(9)), mul(turn("x", jitter(9)), turn("z", jitter(7) - 90 * (roll[i] ?? 0))));
      const reading = readFace(render(sc, { r: mul(wobble, show), x: jitter(0.04), y: jitter(0.04), distance: guideDistance(sc) * (1.04 + jitter(0.1)) }, state, null, rng));
      rgb.push(...reading.cells);
      if (reading.clear) clear++;
    });
    return { labels: labelColors(rgb), clear, centers: [0, 1, 2, 3, 4, 5].map((f) => guessColor(rgb[f * 9 + 4])) };
  };
  const LIGHTS: [string, Partial<Scene>][] = [
    ["ban ngày", {}], ["đèn vàng", { tint: [1.08, 0.86, 0.58] }], ["đèn lạnh", { tint: [0.82, 0.95, 1.12] }],
    ["phòng tối, nhiễu", { tint: [0.34, 0.33, 0.3], noise: 9 }], ["khối không viền, bóng", { stickerless: true, gloss: 0.25 }],
  ];
  test.each(LIGHTS)("%s", (_, over) => {
    SCRAMBLES.forEach((s, i) => {
      const { labels, clear } = scan(scene(over), after(s), i + 1);
      expect(labels.state, s).toEqual(after(s));
      expect(clear, s).toBe(6);
    });
  });
  test("đoán được màu tâm để tự chụp, trừ khi ánh sáng quá lệch", () => {
    expect(scan(scene(), after(SCRAMBLES[0]), 3).centers).toEqual([0, 1, 2, 3, 4, 5]);
  });
  test("khi bám khối, ngón tay che được coi là bị che, không phải nhãn trắng; khi đi tìm khối thì vẫn chặt như cũ", () => {
    // Màu nhãn và màu da đo trên clip thật.
    const samples = [[187, 203, 220], [185, 32, 26], [0, 126, 77], [209, 216, 59], [246, 118, 0], [0, 49, 157]].map((c) => [c as unknown as Rgb]);
    const lenient = costTable(samples, true), strict = costTable(samples);
    const costs = (table: Float32Array, c: readonly number[]) => [0, 1, 2, 3, 4, 5].map((k) => table[quantize(c[0], c[1], c[2]) * 6 + k]);
    for (const skin of [[155, 123, 111], [156, 118, 105], [141, 112, 107], [158, 120, 107]]) {
      const [white, ...rest] = costs(lenient, skin);
      expect(Math.min(...rest) - white).toBeLessThan(0.13);
      const [before, ...others] = costs(strict, skin);
      expect(Math.min(...others) - before).toBeGreaterThan(0.25);
    }
    samples.forEach(([c], k) => expect(costs(lenient, c)[k]).toBeLessThan(0.2));
    // Vàng bị đèn chiếu loá vẫn gần vàng hơn trắng.
    const glare = costs(lenient, [222, 226, 118]);
    expect(glare[3]).toBeLessThan(glare[0]);
  });
  test("mặt cam cháy sáng lúc quét, vào bóng tay lúc xoay thì vẫn là cam chứ không thành đỏ", () => {
    // Màu đo trên clip thật: lúc quét cam là (255, 169, 25), lúc xoay chỉ còn (240, 90, 8).
    const samples = [[211, 243, 250], [227, 59, 46], [1, 209, 170], [199, 218, 47], [255, 169, 25], [0, 101, 222]].map((c) => [c as unknown as Rgb]);
    for (const lenient of [true, false]) {
      const table = costTable(samples, lenient), read = (c: readonly number[]) => {
        const at = quantize(c[0], c[1], c[2]) * 6, costs = [...table.subarray(at, at + 6)];
        return costs.indexOf(Math.min(...costs));
      };
      for (const orange of [[240, 90, 8], [240, 96, 0], [250, 143, 17], [255, 169, 25]]) expect(read(orange)).toBe(4);
      for (const red of [[208, 24, 0], [216, 40, 16], [227, 59, 46]]) expect(read(red)).toBe(1);
      for (const yellow of [[199, 218, 47], [167, 175, 106], [142, 172, 111]]) expect(read(yellow)).toBe(3);
    }
  });
  test("mặt vàng ngửa lên đèn cháy gần như trắng thì vẫn có thể là vàng, còn nhãn trắng thì vẫn là trắng", () => {
    // Màu đo trên clip thật: lúc quét vàng là (194, 219, 35), lúc xoay ngửa lên đèn thành (255, 252, 225).
    const samples = [[172, 202, 222], [244, 41, 10], [0, 204, 143], [194, 219, 35], [255, 154, 1], [0, 96, 229]].map((c) => [c as unknown as Rgb]);
    for (const lenient of [true, false]) {
      const table = costTable(samples, lenient), costs = (c: readonly number[]) => [...table.subarray(quantize(c[0], c[1], c[2]) * 6).subarray(0, 6)];
      for (const washed of [[255, 251, 211], [255, 252, 225], [254, 255, 214]]) {
        const [white, red, green, yellow, orange, blue] = costs(washed);
        expect(yellow - white).toBeLessThan(0.05);
        expect(Math.min(red, green, orange, blue) - yellow).toBeGreaterThan(0.1);
      }
      for (const plain of [[172, 202, 222], [225, 228, 230], [235, 235, 225]]) {
        const [white, ...others] = costs(plain);
        expect(Math.min(...others) - white).toBeGreaterThan(0.2);
      }
      // Trắng cháy cả ba màu thì không được nghiêng về vàng hơn các màu khác.
      const [, ...burnt] = costs([255, 255, 255]);
      expect(Math.max(...burnt) - burnt[2]).toBeLessThan(0.05);
      // Cam trong bóng tay phải xa đỏ hẳn, không thì khối đứng ở góc khác cũng khớp.
      const [, red, , , orange] = costs([203, 75, 1]);
      expect(red - orange).toBeGreaterThan(0.2);
    }
  });
  test("cầm lệch một mặt thì tự xoay lại", () => {
    const { labels } = scan(scene(), after(SCRAMBLES[0]), 5, [0, 0, 1, 0, 0, 2]);
    expect(labels).toMatchObject({ state: after(SCRAMBLES[0]), rolled: 2 });
  });
  test("tìm được mặt khối ở cỡ và chỗ bất kỳ trong hình, có logo ở tâm trắng", () => {
    const sc = scene({ ...GLOSSY, focal: (1.33 * 240) / 426, clutter: 5 }), state = after(SCRAMBLES[0]), rng = random(4);
    for (const [distance, x, y] of [[21, 0.45, -0.2], [16, -0.4, 0.15], [10, 0.2, 0.05]]) {
      const reading = readFace(render(sc, { r: mul(turn("z", 8), SHOW[0]), x, y, distance }, state, null, rng));
      expect(reading).toMatchObject({ clear: true, sure: true });
      expect(Math.abs(reading.fit.cell - (sc.focal * sc.width) / (distance - 1.5))).toBeLessThan(2);
      expect(reading.cells.map(guessColor)).toEqual(state.slice(0, 9).map((v) => Math.floor(v / 9)));
    }
  });
  test("so các mặt đã chụp: cùng mặt dù xoay, tường xám giả làm ô trắng, đỏ với cam đổi chỗ", () => {
    const plastic = (state: readonly number[], dim = 1) => [0, 1, 2, 3, 4, 5].map((f) =>
      state.slice(f * 9, f * 9 + 9).map((v) => GLOSSY.colors![Math.floor(v / 9)].map((c) => Math.round(c * dim)) as unknown as Rgb));
    const shots = plastic(after(SCRAMBLES[0])), turned = [6, 3, 0, 7, 4, 1, 8, 5, 2].map((k) => shots[1][k]);
    expect(sameFace(shots[1], turned)).toBe(true);
    expect(sameFace(shots[1], shots[2])).toBe(false);
    expect(dimWhite([[150, 148, 143]], shots)).toBe(true);
    expect(dimWhite([[232, 230, 226]], shots)).toBe(false);
    expect(sortShots([shots[0], shots[4], shots[2], shots[3], shots[1], shots[5]])).toEqual(shots);
    expect(sortShots(plastic(after(SCRAMBLES[0]), 0.6))).toEqual(plastic(after(SCRAMBLES[0]), 0.6));
  });
  test("webcam góc rộng thì cắt bớt rìa, loại khác giữ nguyên", () => {
    expect(zoomFor("Logitech Webcam C930e (046d:0843)")).toBeCloseTo(1.3, 1);
    expect(zoomFor("HD Webcam")).toBe(1);
  });
  test("tường trơn không bị nhận nhầm là một mặt", () => {
    const wall = { width: 426, height: 240, data: new Uint8ClampedArray(426 * 240 * 4).fill(210) };
    expect(readFace(wall).clear).toBe(false);
  });
});
