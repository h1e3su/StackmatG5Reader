/**
 * Phòng hơi tối thì webcam tự mở sáng lâu hơn, và chỉ còn gửi 15 hình mỗi giây hay ít hơn: quá thưa để thấy từng bước xoay.
 * Khi đó khoá thời gian phơi sáng lại cho vừa 30 hình mỗi giây, nếu webcam cho chỉnh và hình không vì thế mà tối quá.
 */
/** Đơn vị của exposureTime là 100 micro giây: 1/32 giây, nấc dài nhất mà vẫn kịp 30 hình mỗi giây. */
const EXPOSURE = 312;
/** Khoảng cách giữa hai hình (ms) từ đây trở lên là quá thưa. */
const SPARSE = 45;
/** Mỗi lượt đo: bỏ vài hình đầu lúc webcam còn đang tự chỉnh, rồi đo chừng này hình. */
const SETTLE = 8, MEASURE = 12;
/** Độ sáng trung bình (0–255) thấp hơn mức này, hoặc chỉ còn chừng này phần so với trước, là quá tối để đọc màu. */
const DARK = 42, KEPT = 0.4;

interface Range { min: number; max: number }
type Capabilities = MediaTrackCapabilities & { exposureMode?: string[]; exposureTime?: Range };
const set = (track: MediaStreamTrack, values: Record<string, unknown>): Promise<void> => track.applyConstraints({ advanced: [values as MediaTrackConstraintSet] });

const median = (list: readonly number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1];
/** Lấy mẫu thưa là đủ. */
function brightness(data: Uint8ClampedArray): number {
  let sum = 0, n = 0;
  for (let i = 0; i < data.length; i += 4 * 61, n++) sum += 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
  return sum / n;
}

export class ExposureGuard {
  private readonly can: Capabilities;
  /** auto: webcam tự chỉnh, còn theo dõi; locking: đang chờ webcam nhận lệnh; locked: đã khoá, đang xem có tốt hơn không; done: không can thiệp nữa. */
  private state: "auto" | "locking" | "locked" | "done" = "auto";
  /** Đã đo xong lượt đầu. */
  private measured = false;
  private gaps: number[] = [];
  private lights: number[] = [];
  private last = -1;
  private before = { gap: 0, light: 0 };

  constructor(private readonly track: MediaStreamTrack) {
    this.can = track.getCapabilities?.() ?? {};
    const { exposureMode = [], exposureTime } = this.can;
    if (!exposureMode.includes("manual") || !exposureMode.includes("continuous") || !exposureTime || exposureTime.min > EXPOSURE) this.state = "done";
    else void this.release(); // lần trước trang có thể đã đóng đột ngột mà chưa kịp trả lại
  }

  /** Độ sáng của hình còn có thể đổi: chưa nên lấy màu. Phòng đủ sáng thì chỉ chừng nửa giây. */
  get busy(): boolean {
    return this.state !== "done" && !(this.state === "auto" && this.measured);
  }
  /** Màu của khối bắt đầu được ghi nhớ: từ đây giữ nguyên độ sáng. */
  hold(): void {
    if (!this.busy) this.state = "done";
  }

  /** Gọi với từng khung hình. */
  see(data: Uint8ClampedArray, time: number): void {
    if (this.state === "done" || this.state === "locking") return;
    if (this.last >= 0) this.gaps.push(time - this.last);
    this.last = time;
    if (this.gaps.length > SETTLE) this.lights.push(brightness(data));
    if (this.gaps.length < SETTLE + MEASURE) return;
    const gap = median(this.gaps.slice(SETTLE)), light = median(this.lights);
    if (this.state === "auto") {
      this.measured = true;
      if (gap >= SPARSE) {
        this.before = { gap, light };
        void this.lock();
      }
    } else {
      const { before } = this;
      this.state = "done";
      if (gap > before.gap * 0.8 || light < DARK || light < before.light * KEPT) void this.release(); // không nhanh hơn, hoặc tối quá
    }
    this.restart();
  }
  private restart(): void {
    this.gaps = [];
    this.lights = [];
    this.last = -1;
  }
  private async lock(): Promise<void> {
    this.state = "locking";
    try {
      await set(this.track, { exposureMode: "manual" }); // phải xong bước này thì webcam mới nhận thời gian phơi sáng
      await set(this.track, { exposureMode: "manual", exposureTime: Math.min(EXPOSURE, this.can.exposureTime!.max) });
      this.state = "locked";
    } catch {
      this.state = "done";
      await this.release();
    }
    this.restart();
  }
  /** Trả webcam về tự chỉnh: nó nhớ cài đặt này cả khi ứng dụng khác dùng. */
  async release(): Promise<void> {
    if (this.can.exposureMode?.includes("continuous")) await set(this.track, { exposureMode: "continuous" }).catch(() => {});
  }
}
