import { expect, test } from "vitest";
import { ExposureGuard } from "../src/views/exposure";

/** Webcam giả: phòng tối thì tự mở sáng 1/15 giây, và số hình mỗi giây giảm theo. */
function camera(o: { auto: number; dims?: number; stuck?: boolean; modes?: string[] }) {
  const sent: Record<string, unknown>[] = [];
  let exposure = o.auto;
  const track = {
    getCapabilities: () => ({ exposureMode: o.modes ?? ["continuous", "manual"], exposureTime: { min: 2, max: 10000 } }),
    applyConstraints: async ({ advanced: [c] }: { advanced: Record<string, unknown>[] }) => {
      sent.push(c);
      if (c.exposureMode === "continuous") exposure = o.auto;
      else if (c.exposureTime) exposure = c.exposureTime as number;
    },
  } as unknown as MediaStreamTrack;
  const guard = new ExposureGuard(track);
  let time = 0;
  const run = async (frames: number): Promise<void> => {
    for (let i = 0; i < frames; i++) {
      time += o.stuck ? 66 : Math.max(33, exposure / 10);
      guard.see(new Uint8ClampedArray(4 * 1000).fill(120 * (exposure < o.auto ? o.dims ?? 0.7 : 1)), time);
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    }
  };
  return { guard, sent, run, get exposure() { return exposure; }, darken: () => { exposure = o.auto = 666; } };
}

test("đủ 30 hình mỗi giây thì để webcam tự chỉnh", async () => {
  const c = camera({ auto: 200 });
  expect(c.guard.busy).toBe(true);
  await c.run(25);
  expect(c.guard.busy).toBe(false);
  await c.run(60);
  expect(c.sent).toEqual([{ exposureMode: "continuous" }]);
});
test("phòng tối làm hình thưa thì khoá thời gian phơi sáng cho vừa 30 hình mỗi giây", async () => {
  const c = camera({ auto: 666 });
  await c.run(60);
  expect(c.exposure).toBe(312);
  expect(c.guard.busy).toBe(false);
});
test("khoá rồi mà tối quá hoặc không nhanh hơn thì trả lại cho webcam", async () => {
  for (const o of [{ auto: 666, dims: 0.2 }, { auto: 666, stuck: true }]) {
    const c = camera(o);
    await c.run(80);
    expect(c.exposure).toBe(666);
    expect(c.guard.busy).toBe(false);
  }
});
test("bật webcam xong phòng mới tối đi thì vẫn kịp khoá", async () => {
  const c = camera({ auto: 200 });
  await c.run(25);
  c.darken();
  await c.run(80);
  expect(c.exposure).toBe(312);
});
test("đã ghi nhớ màu của khối thì không đổi độ sáng nữa", async () => {
  const c = camera({ auto: 200 });
  await c.run(25);
  c.guard.hold();
  c.darken();
  await c.run(60);
  expect(c.exposure).toBe(666);
});
test("webcam không cho chỉnh thì dùng được ngay", () => {
  expect(camera({ auto: 666, modes: ["continuous"] }).guard.busy).toBe(false);
});
