import type { FaceReading } from "../models/vision/faceReader";
import { GUIDE_SIZE, type Frame } from "../models/vision/frame";
import { isVirtual, zoomFor } from "../models/vision/lens";
import type { Pose } from "../models/vision/pose";
import { outlineCube } from "./cube3d";
import { CameraRate } from "./cameraRate";
import { ExposureGuard } from "./exposure";
import { watchFrames, type Picture } from "./frameSource";
import { byId, esc } from "./html";

export type CameraProblem = "blocked" | "missing" | "busy" | "insecure" | "unplugged" | "unknown";
export class CameraError extends Error {
  constructor(readonly problem: CameraProblem) { super(problem); }
}
const PROBLEM_OF: Readonly<Record<string, CameraProblem>> = {
  NotAllowedError: "blocked", SecurityError: "blocked", NotFoundError: "missing", OverconstrainedError: "missing", NotReadableError: "busy", AbortError: "busy",
};

/** Ảnh được thu nhỏ về chiều cao này trước khi đọc: đủ rõ, mà vẫn xử lý kịp từng khung hình. */
const FRAME_HEIGHT = 240;

/** Khung hình trong clip lớn hơn khung đem đọc, để sau này thử đọc ở cỡ khác. */
const CLIP_HEIGHT = 480, CLIP_QUALITY = 0.92;
export interface Clip {
  camera: { name: string; settings: Omit<MediaTrackSettings, "deviceId" | "groupId">; zoom: number };
  width: number;
  height: number;
  /** Ảnh JPEG của từng khung hình đã đọc, theo thứ tự; chưa cắt rìa, chưa lật gương. */
  frames: Promise<Blob | null>[];
}

/** Khung webcam: bật tắt, lấy từng khung hình và vẽ lớp phủ lên trên. */
export class CameraView {
  private readonly screen = byId("screen");
  private readonly video = byId<HTMLVideoElement>("video");
  private readonly overlay = byId<HTMLCanvasElement>("overlay");
  private readonly picker = byId<HTMLSelectElement>("cam-device");
  private readonly small = document.createElement("canvas");
  private readonly large = document.createElement("canvas");
  private clip: Clip | null = null;
  private stream: MediaStream | null = null;
  private exposure: ExposureGuard | null = null;
  private unwatch: () => void = () => {};
  private rate = new CameraRate();
  /** Webcam thật có trên máy, khi đang dùng webcam ảo. */
  private real = "";
  private noted = 0;
  /** Chỉ dùng phần giữa của hình, phóng lên chừng này lần. */
  private zoom = 1;
  /** Tăng mỗi lần bật hoặc tắt, để bỏ qua kết quả của lần xin quyền đã cũ. */
  private turn = 0;
  private onFrame: (frame: Frame, time: number, behind: boolean) => void = () => {};
  private onLost: () => void = () => {};

  /** `behind`: đã có hình mới hơn đang chờ, nên chưa cần vẽ gì cho hình này. */
  bind(handlers: { onFrame(frame: Frame, time: number, behind: boolean): void; onLost(): void; onDevice(id: string): void }): void {
    this.onFrame = handlers.onFrame;
    this.onLost = handlers.onLost;
    this.picker.addEventListener("change", () => handlers.onDevice(this.picker.value));
    addEventListener("pagehide", () => void this.exposure?.release());
  }

  /** Trả về false nếu trong lúc chờ xin quyền người dùng đã tắt hoặc rời trang. */
  async start(deviceId: string): Promise<boolean> {
    this.stop();
    const turn = this.turn;
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError("insecure");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
      });
    } catch (e) {
      if (turn !== this.turn) return false;
      throw new CameraError(PROBLEM_OF[(e as DOMException).name] ?? "unknown");
    }
    if (turn !== this.turn) { stream.getTracks().forEach((t) => t.stop()); return false; }
    this.stream = stream;
    const [track] = stream.getVideoTracks();
    this.rate = new CameraRate();
    this.real = "";
    this.setZoom(zoomFor(track.label));
    track.addEventListener("ended", () => { if (this.stream === stream) { this.stop(); this.onLost(); } });
    this.video.srcObject = stream;
    // Hỏng lúc phát thì khung hình không tới; người dùng vẫn tắt và bật lại được.
    await this.video.play().catch(() => {});
    if (turn !== this.turn) return false;
    void this.listDevices(track, track.getSettings().deviceId ?? deviceId); // có thể mất cả giây, không cần chờ
    this.exposure = new ExposureGuard(track);
    this.unwatch = watchFrames(this.video, track, (picture) => this.take(picture));
    return true;
  }
  stop(): void {
    this.turn++;
    this.unwatch();
    this.unwatch = () => {};
    const { stream, exposure } = this;
    if (stream) void Promise.race([exposure?.release(), new Promise((r) => setTimeout(r, 300))]).then(() => stream.getTracks().forEach((t) => t.stop()));
    this.stream = this.exposure = null;
    this.video.srcObject = null;
    byId("cam-note").textContent = "";
    this.clear();
  }
  private setZoom(zoom: number): void {
    this.zoom = zoom;
    this.screen.style.setProperty("--zoom", String(zoom));
  }
  private async listDevices(track: MediaStreamTrack, current: string): Promise<void> {
    const list = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === "videoinput" && d.deviceId);
    if (this.stream?.getVideoTracks()[0] === track && isVirtual(track.label)) {
      this.setZoom(zoomFor(track.label, list.map((d) => d.label)));
      this.real = list.find((d) => d.label && !isVirtual(d.label))?.label ?? "";
    }
    this.picker.hidden = list.length < 2;
    this.picker.innerHTML = list.map((d, i) =>
      `<option value="${esc(d.deviceId)}"${d.deviceId === current ? " selected" : ""}>${esc(d.label || `Webcam ${i + 1}`)}</option>`).join("");
  }

  private take(picture: Picture): void {
    const frame = this.shrink(picture), fresh = this.rate.see(frame.data, picture.time);
    this.note(picture);
    if (!fresh) return;
    this.exposure?.see(frame.data, picture.time);
    if (this.exposure?.busy) return;
    this.keep(picture);
    this.onFrame(frame, picture.time, picture.behind);
  }
  /** Dòng nhỏ dưới khung: webcam đang cho gì, và cách để được nhiều hơn. */
  private note({ width, height, time }: Picture): void {
    if (Math.abs(time - this.noted) < 1000) return;
    this.noted = time;
    const rate = this.rate.value, label = this.stream?.getVideoTracks()[0]?.label ?? "";
    if (!rate) return;
    const repeated = rate.fresh < rate.sent * 0.8;
    const lines = [`Webcam: ${width}×${height}, ${rate.fresh} hình mới mỗi giây${repeated ? ` (nhận ${rate.sent}, phần còn lại là hình lặp)` : ""}.`];
    if (isVirtual(label) && this.real && rate.fresh < 45) lines.push(`“${label}” là webcam ảo nên web không chỉnh được phơi sáng. Tắt ứng dụng đó rồi chọn “${this.real}” thì web tự giữ 30 hình mỗi giây khi phòng tối.`);
    const text = lines.join(" "), note = byId("cam-note");
    if (note.textContent !== text) note.textContent = text;
  }
  private shrink({ source, width: fullWidth, height: fullHeight }: Picture): Frame {
    const width = Math.round((FRAME_HEIGHT * fullWidth) / fullHeight);
    if (this.small.width !== width || this.small.height !== FRAME_HEIGHT) {
      this.small.width = width;
      this.small.height = FRAME_HEIGHT;
      this.overlay.width = width * 3;
      this.overlay.height = FRAME_HEIGHT * 3;
      this.screen.style.aspectRatio = `${fullWidth} / ${fullHeight}`;
    }
    const g = this.small.getContext("2d", { willReadFrequently: true })!;
    const w = fullWidth / this.zoom, h = fullHeight / this.zoom;
    g.imageSmoothingQuality = "medium"; // thu nhỏ nhiều lần thì lấy trung bình, đỡ nhiễu
    g.drawImage(source, (fullWidth - w) / 2, (fullHeight - h) / 2, w, h, 0, 0, width, FRAME_HEIGHT);
    return g.getImageData(0, 0, width, FRAME_HEIGHT);
  }

  /** Giữ nguyên độ sáng từ đây, vì màu của khối đã được ghi nhớ. */
  holdExposure(): void {
    this.exposure?.hold();
  }

  // ---------- Ghi clip ----------
  startClip(): void {
    const [track] = this.stream!.getVideoTracks(), { videoWidth, videoHeight } = this.video;
    const { deviceId: _, groupId: __, ...settings } = track.getSettings(); // không ghi mã riêng của thiết bị
    this.large.height = CLIP_HEIGHT;
    this.large.width = Math.round((CLIP_HEIGHT * videoWidth) / videoHeight / 2) * 2;
    this.clip = { camera: { name: track.label, settings, zoom: this.zoom }, width: this.large.width, height: CLIP_HEIGHT, frames: [] };
  }
  endClip(): Clip | null {
    const { clip } = this;
    this.clip = null;
    return clip;
  }
  private keep({ source }: Picture): void {
    if (!this.clip) return;
    this.large.getContext("2d")!.drawImage(source, 0, 0, this.large.width, this.large.height);
    this.clip.frames.push(new Promise((done) => this.large.toBlob(done, "image/jpeg", CLIP_QUALITY)));
  }

  /** Chỉ lật hình trên màn hình cho giống soi gương; khung hình đem đọc thì không lật. */
  mirror(on: boolean): void {
    this.screen.classList.toggle("mirror", on);
  }

  // ---------- Lớp phủ ----------
  clear(): void {
    const { width, height } = this.overlay;
    this.overlay.getContext("2d")!.clearRect(0, 0, width, height);
  }
  /** Chuẩn bị vẽ theo toạ độ của khung hình đã thu nhỏ. */
  private pen(): CanvasRenderingContext2D {
    this.clear();
    const g = this.overlay.getContext("2d")!;
    g.setTransform(3, 0, 0, 3, 0, 0);
    g.lineJoin = "round";
    return g;
  }
  /** Vẽ hai lượt, viền đen dưới viền sáng, để thấy rõ trên mọi nền. */
  private stroke(g: CanvasRenderingContext2D, color: string, width: number, draw: () => void): void {
    g.strokeStyle = "rgb(0 0 0 / .55)";
    g.lineWidth = width + 1.4;
    draw();
    g.strokeStyle = color;
    g.lineWidth = width;
    draw();
  }
  /** Chớp sáng viền khung khi vừa tự chụp, để người dùng đang nhìn khối cũng nhận ra. */
  flash(): void {
    this.screen.animate([{ boxShadow: "inset 0 0 0 10px #3FDC8A" }, { boxShadow: "inset 0 0 0 0 #3FDC8A" }], { duration: 450, easing: "ease-out", pseudoElement: "::after" });
  }
  showScan(reading: FaceReading | null, holding: boolean): void {
    const g = this.pen(), { width, height } = this.small, side = height * GUIDE_SIZE;
    if (reading?.clear) {
      const { fit } = reading;
      g.translate(fit.x, fit.y);
      g.rotate(fit.roll);
      this.stroke(g, holding ? "#3FDC8A" : "#FFFFFF", 1.4, () => {
        for (let row = -1; row <= 1; row++) for (let col = -1; col <= 1; col++)
          g.strokeRect((col - 0.4) * fit.cell, (row - 0.4) * fit.cell, 0.8 * fit.cell, 0.8 * fit.cell);
      });
    } else {
      g.setLineDash([7, 5]);
      this.stroke(g, "#FFFFFF", 1.2, () => g.strokeRect((width - side) / 2, (height - side) / 2, side, side));
      g.setLineDash([]);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  showCube(pose: Pose): void {
    const g = this.pen(), { width, height } = this.small;
    this.stroke(g, "#FFFFFF", 0.8, () => outlineCube(g, pose, width, height));
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
}
