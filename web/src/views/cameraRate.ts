/**
 * Đếm số hình thật sự mới mỗi giây. Webcam ảo có thể gửi 60 hình mỗi giây trong khi webcam thật chỉ chụp 30:
 * những hình lặp lại y hệt thì không giúp gì, và bỏ qua chúng thì máy đỡ việc.
 */
/** So thưa là đủ: hai lần chụp khác nhau luôn lệch nhau vì nhiễu cảm biến. */
const STEP = 4 * 37 + 1;
const WINDOW_MS = 2000;
/**
 * Webcam ảo nén lại hình nên bản lặp có thể lệch chút xíu. Nhận ra nhờ nhịp đều: cứ một hình đổi nhiều lại tới một hình
 * gần như không đổi. Chỉ nhìn một hình thì không đủ, vì tay vừa dừng thì hình cũng đổi ít hẳn đi mà vẫn là hình mới.
 */
const ECHO = 0.3, BEAT = 6;

export class CameraRate {
  private last: Uint8ClampedArray | null = null;
  /** Mỗi hình đổi bao nhiêu so với hình trước, mới nhất đứng đầu. */
  private changes: number[] = [];
  private times: { time: number; fresh: boolean }[] = [];

  /** Trả về false nếu hình này lặp lại hình trước. */
  see(data: Uint8ClampedArray, time: number): boolean {
    const { last } = this;
    let change = 0;
    if (last?.length === data.length) for (let i = 0; i < data.length; i += STEP) change += Math.abs(last[i] - data[i]);
    else change = Infinity;
    this.last = data;
    const beat = [change, ...this.changes], quiet = beat.filter((_, i) => i % 2 === 0), loud = beat.filter((_, i) => i % 2 === 1);
    const fresh = change > 0 && (beat.length <= BEAT || Math.max(...quiet) >= ECHO * Math.min(...loud));
    this.changes = beat.slice(0, BEAT);
    this.times.push({ time, fresh });
    while (this.times[0].time < time - WINDOW_MS) this.times.shift();
    return fresh;
  }
  /** Hình mỗi giây: nhận được, và thật sự mới. null khi chưa đo đủ lâu. */
  get value(): { sent: number; fresh: number } | null {
    const { times } = this, span = times.length ? times[times.length - 1].time - times[0].time : 0;
    if (span < WINDOW_MS * 0.7) return null;
    const rate = (n: number): number => Math.round((n * 1000) / span);
    return { sent: rate(times.length - 1), fresh: rate(times.slice(1).filter((t) => t.fresh).length) };
  }
}
