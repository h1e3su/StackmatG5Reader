import { expect, test } from "vitest";
import { packClip } from "../src/models/clip";
import { readClip } from "./readClip";

const join = (parts: readonly Uint8Array[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => [...p]));

test("đóng gói rồi tách clip ra thì được đúng từng khung hình và nhật ký", () => {
  const frames = [[255, 216, 1, 255, 217], [255, 216, 2, 3, 255, 217], [255, 216, 255, 217]].map((f) => Uint8Array.from(f)); // có ảnh lẻ byte
  const log = JSON.stringify({ camera: "Webcam của tôi", frames: [0, 33, 67] });
  expect(readClip(join(packClip(frames, { width: 854, height: 480, fps: 29.97 }, log)))).toEqual({ width: 854, height: 480, fps: 29.97, frames, log });
});
test("bảng chỉ mục trỏ đúng vào từng khung hình", () => {
  const frames = [new Uint8Array(7).fill(1), new Uint8Array(10).fill(2)], file = join(packClip(frames, { width: 2, height: 2, fps: 30 }, "{}"));
  const find = (id: string): number => { for (let i = 0; i < file.length - 3; i++) if (String.fromCharCode(...file.subarray(i, i + 4)) === id) return i; return -1; };
  const data = new DataView(file.buffer), movi = find("movi"), index = find("idx1") + 8;
  frames.forEach((f, i) => {
    const at = movi + data.getUint32(index + i * 16 + 8, true);
    expect(String.fromCharCode(...file.subarray(at, at + 4))).toBe("00dc");
    expect(data.getUint32(at + 4, true)).toBe(f.length);
  });
  expect(data.getUint32(4, true)).toBe(file.length - 8);
});
