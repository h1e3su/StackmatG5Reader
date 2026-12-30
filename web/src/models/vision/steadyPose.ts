/**
 * Tư thế để vẽ. Tư thế đo được rung khoảng một điểm ảnh dù khối đứng yên, nhìn khung cứ run run. Rung nhỏ thì đi theo
 * từ từ, còn khối đi thật thì theo ngay, kẻo khung bị kéo lê phía sau. Phần đọc bước xoay không dùng tư thế này.
 */
import { angleBetween, blend, type Pose } from "./pose";

/** Lệch chừng này (tính bằng ô) thì theo ngay, còn gần như không lệch thì mỗi khung hình chỉ theo chừng này phần. */
const MOVED = 0.8, GENTLE = 0.15, FRAME_MS = 33;
/** Xoay một radian thì các góc khối đi khoảng từng này ô. */
const REACH = 1.5;

export class SteadyPose {
  private shown: Pose | null = null;
  private time = 0;

  /** pose null là không thấy khối: lần thấy sau bắt đầu lại ngay tại chỗ. */
  follow(pose: Pose | null, time: number): Pose | null {
    const { shown: from } = this, frames = (time - this.time) / FRAME_MS;
    this.time = time;
    if (!pose || !from) return (this.shown = pose);
    const off = Math.hypot(pose.x - from.x, pose.y - from.y) / pose.cell + REACH * (angleBetween(pose.r, from.r) + Math.abs(Math.log(pose.cell / from.cell)));
    const step = GENTLE + off / MOVED;
    if (step >= 1) return (this.shown = pose);
    const k = 1 - (1 - step) ** Math.max(0, frames), toward = (a: number, b: number): number => a + (b - a) * k;
    return (this.shown = { r: blend(from.r, pose.r, k), x: toward(from.x, pose.x), y: toward(from.y, pose.y), cell: from.cell * (pose.cell / from.cell) ** k });
  }
}
