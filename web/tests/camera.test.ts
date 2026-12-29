import { expect, test } from "vitest";
import { zoomFor } from "../src/models/vision/lens";
import { CameraRate } from "../src/views/cameraRate";

const picture = (seed: number): Uint8ClampedArray => Uint8ClampedArray.from({ length: 4000 }, (_, i) => (i * 31 + seed * 17) % 251);

test("đếm hình mới, không tính hình lặp của webcam ảo", () => {
  const rate = new CameraRate();
  let kept = 0;
  for (let i = 0; i < 180; i++) if (rate.see(picture(Math.floor(i / 2)), (i * 1000) / 60)) kept++;
  expect(kept).toBe(90);
  expect(rate.value).toEqual({ sent: 60, fresh: 30 });
});
test("hình lặp bị nén lại, lệch chút xíu, vẫn tính là lặp", () => {
  const rate = new CameraRate();
  let kept = 0;
  for (let i = 0; i < 180; i++) if (rate.see(picture(Math.floor(i / 2)).map((v, k) => v + (i % 2 && k % 5 === 0 ? 1 : 0)), (i * 1000) / 60)) kept++;
  expect(kept).toBeLessThan(95);
  expect(rate.value!.fresh).toBeLessThanOrEqual(31);
});
test("60 hình mỗi giây thật thì giữ hết, kể cả lúc tay chuyển động rồi dừng", () => {
  const rate = new CameraRate(), noise = (i: number, k: number) => ((i * 7919 + k * 104729) % 9) - 4;
  let kept = 0;
  for (let i = 0; i < 180; i++) {
    const moving = i % 40 < 20 ? i : i - (i % 40) + 20;
    if (rate.see(Uint8ClampedArray.from({ length: 40000 }, (_, k) => (k % 40000 < 6000 ? (k * 31 + moving * 40) % 251 : 120) + noise(i, k)), (i * 1000) / 60)) kept++;
  }
  expect(kept).toBe(180);
});
test("chưa đo đủ lâu thì chưa nói gì", () => {
  const rate = new CameraRate();
  for (let i = 0; i < 20; i++) rate.see(picture(i), i * 33);
  expect(rate.value).toBeNull();
});
test("webcam ảo được cắt rìa như webcam thật đứng sau nó", () => {
  const real = zoomFor("Logitech Webcam C930e (046d:0843)");
  expect(real).toBeGreaterThan(1.2);
  expect(zoomFor("Logi Capture", ["Logi Capture", "Logitech Webcam C930e (046d:0843)"])).toBe(real);
  expect(zoomFor("Logi Capture", ["Logi Capture", "HP HD Camera"])).toBe(1);
  expect(zoomFor("HP HD Camera", ["Logitech Webcam C930e (046d:0843)"])).toBe(1);
});
