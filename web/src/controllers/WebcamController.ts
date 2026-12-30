import { packClip } from "../models/clip";
import { stageOf, type CfopModel, type CubeStage } from "../models/CfopModel";
import { parseAlg } from "../models/cube/algorithm";
import { colorsOf } from "../models/cube/colors";
import { applyMoves, sameCube, solvedState, type CubeState } from "../models/cube/cube";
import type { ScrambleModel } from "../models/ScrambleModel";
import type { SettingsModel } from "../models/SettingsModel";
import type { WebcamModel } from "../models/WebcamModel";
import { CameraError, type CameraView } from "../views/CameraView";
import type { ToastView } from "../views/ToastView";
import { saveClip } from "../views/saveClip";
import type { CoverState, WebcamView } from "../views/WebcamView";

const CLIP_MS = 10_000;
interface Recording {
  /** Khối lúc bắt đầu ghi, đủ để chạy lại clip từ đầu. */
  start: { side: string; phase: string; shots: WebcamModel["shots"]; state: CubeState | null; pose: WebcamModel["pose"] };
  frames: ({ time: number } & WebcamModel["snapshot"])[];
  began: number;
  timer: ReturnType<typeof setInterval>;
}

/** Trang Webcam: đưa khung hình vào WebcamModel và vẽ những gì nó đọc được. */
export class WebcamController {
  private cover: CoverState | null = { kind: "off" };
  private device = "";
  /** Khung hình đang đọc đã có hình mới hơn chờ sau: đọc cho kịp trước, vẽ sau. */
  private behind = false;
  private recording: Recording | null = null;
  private stage: { state: CubeState; result: CubeStage } | null = null;

  constructor(
    private readonly model: WebcamModel,
    private readonly cfop: CfopModel,
    private readonly scrambles: ScrambleModel,
    private readonly settings: SettingsModel,
    private readonly camera: CameraView,
    private readonly view: WebcamView,
    private readonly toast: ToastView,
  ) {
    model.on("change", () => this.render());
    model.on("frame", () => this.draw());
    model.on("captured", () => camera.flash());
    model.on("mismatched", () => toast.show("Sáu mặt chưa khớp nhau, có lẽ khối vừa bị xoay. Đưa lại năm mặt kia nhé."));
    model.on("scanned", ({ rolled, again }) => toast.show(again ? "Đã tự quét lại xong. Danh sách bước tính lại từ đây." : rolled ? `Đã quét xong. Có ${rolled} mặt cầm lệch, web đã tự xoay lại cho đúng.` : "Đã quét xong."));
    model.on("recognised", () => toast.show("Đã nhận ra khối đang thế nào. Có mấy bước xoay nhanh quá không đọc kịp, nên danh sách bước tính lại từ đây."));
    cfop.on("change", () => this.render());
    scrambles.on("change", () => this.render());
    settings.on("change", () => { this.applySide(); this.render(); });
    camera.bind({
      onFrame: (frame, time, behind) => {
        this.behind = behind;
        model.process(frame, time);
        if (model.phase !== "scan" || model.shots.some((s) => s)) camera.holdExposure();
        this.recording?.frames.push({ time, ...model.snapshot });
      },
      onLost: () => this.turnOff({ kind: "problem", problem: "unplugged" }),
      onDevice: (id) => { this.device = id; model.interrupt(); void this.turnOn(); },
    });
    view.bind({
      onStart: () => void this.turnOn(),
      onStop: () => this.turnOff({ kind: "off" }),
      onRecord: () => { if (this.recording) void this.finishClip(); else this.startClip(); },
      onSide: (side) => settings.update({ cameraSide: side }),
      onCapture: () => { if (!model.capture()) toast.show("Chưa có hình từ webcam."); },
      onRetake: (face) => model.retake(face),
      onRestart: () => model.restart(),
      onPaint: (cell, color) => model.paint(cell, color),
      onAcceptColors: () => model.acceptColors(),
      onClearMoves: () => model.clearMoves(),
    });
    this.applySide();
  }

  show(): void {
    this.render();
  }
  /** Rời trang thì webcam phải tắt; khối đã quét vẫn được nhớ. */
  leave(): void {
    if (this.cover === null || this.cover.kind === "asking") this.turnOff({ kind: "off" });
  }

  private startClip(): void {
    const { model, view, camera } = this, { phase, shots, state, pose } = model;
    camera.startClip();
    const began = performance.now(), left = (): number => Math.ceil((began + CLIP_MS - performance.now()) / 1000);
    const timer = setInterval(() => { if (left() > 0) view.showRecording(left()); else void this.finishClip(); }, 250);
    this.recording = { start: { side: this.settings.value.cameraSide, phase, shots, state, pose }, frames: [], began, timer };
    view.showRecording(left());
  }
  /** Hết giờ, bấm dừng, hoặc webcam tắt giữa chừng: đoạn đã ghi vẫn được lưu. */
  private async finishClip(): Promise<void> {
    const { recording } = this, clip = this.camera.endClip();
    if (!recording || !clip) return;
    this.recording = null;
    clearInterval(recording.timer);
    this.view.showRecording("saving");
    try {
      const { camera, width, height } = clip, { start, frames } = recording;
      const pictures = await Promise.all(clip.frames), kept = pictures.flatMap((p, i) => (p && frames[i] ? [{ picture: p, log: frames[i] }] : []));
      if (kept.length < 2) { this.toast.show("Chưa ghi được hình nào từ webcam."); return; }
      const seconds = (kept.at(-1)!.log.time - kept[0].log.time) / 1000, fps = seconds > 0 ? (kept.length - 1) / seconds : 30;
      const bytes = await Promise.all(kept.map(async ({ picture }) => new Uint8Array(await picture.arrayBuffer())));
      const log = JSON.stringify({ version: 1, camera, start, frames: kept.map((k) => k.log) });
      const saved = await saveClip(new Blob(packClip(bytes, { width, height, fps }, log) as BlobPart[], { type: "video/x-msvideo" }));
      this.toast.show(saved.folder === "project" ? `Đã lưu clips/${saved.name} trong thư mục dự án.` : `Đã tải ${saved.name} xuống máy.`);
    } catch {
      this.toast.show("Không lưu được clip. Hãy thử ghi lại.");
    } finally {
      this.view.showRecording(null);
    }
  }

  private async turnOn(): Promise<void> {
    void this.finishClip(); // đổi webcam giữa chừng
    this.cover = { kind: "asking" };
    this.render();
    try {
      if (!(await this.camera.start(this.device))) return;
      this.cover = null;
    } catch (e) {
      if (!(e instanceof CameraError)) throw e;
      this.camera.stop();
      this.cover = { kind: "problem", problem: e.problem };
      this.device = ""; // webcam đã chọn có thể không còn, lần sau để trình duyệt tự chọn
    }
    this.render();
  }
  private turnOff(cover: CoverState): void {
    void this.finishClip();
    this.camera.stop();
    this.cover = cover;
    this.model.interrupt();
  }
  private applySide(): void {
    const { cameraSide } = this.settings.value;
    this.model.setSide(cameraSide);
    this.camera.mirror(cameraSide === "front");
    this.view.showSide(cameraSide);
  }

  private render(): void {
    const { model, view } = this;
    if (!view.visible) return;
    const cameraOn = this.cover === null;
    view.showCover(this.cover);
    if (model.phase === "fix") view.showFix(model.colors, model.problem);
    else if (model.phase === "scan" || model.rescan) {
      const { target, seen, shots } = model.rescan ?? model;
      const shot = shots.flatMap((s) => (s ? s.map(([r, g, b]) => `rgb(${r} ${g} ${b})`) : new Array<null>(9).fill(null)));
      if (target !== null) view.showScan({ target, seen, cameraOn, shot, lost: model.rescan && { found: model.found, outdated: model.rescan.outdated, moves: model.moves } });
    } else {
      const state = model.state!, stage = this.stageFor(state), text = this.scrambles.current;
      view.showTrack({
        cameraOn, missing: model.missing, wavering: model.wavering, tooFlat: model.tooFlat, slow: model.slow, side: this.settings.value.cameraSide, holding: model.holding, moves: model.moves, stage,
        alg: stage.kind === "case" ? this.cfop.algs(stage.case.id)[0]?.text ?? stage.case.suggestion : null,
        scramble: text === null ? null : { text, matches: sameCube(state, applyMoves(solvedState(), parseAlg(text).moves)) },
      });
      this.drawCube();
    }
    if (!cameraOn || model.phase === "fix") this.camera.clear();
  }
  private stageFor(state: CubeState): CubeStage {
    if (this.stage?.state !== state) this.stage = { state, result: stageOf(state) };
    return this.stage.result;
  }
  /** Sau mỗi khung hình: chỉ lớp phủ và khối 3D. */
  private draw(): void {
    if (this.behind) return;
    const { model, camera } = this;
    const scan = model.phase === "scan" ? model : model.found ? null : model.rescan;
    if (scan) camera.showScan(scan.seen.kind === "nothing" || scan.seen.kind === "far" ? null : scan.reading, scan.seen.kind !== "unsure");
    else if (model.phase === "track") {
      if (model.found && model.drawn) camera.showCube(model.drawn);
      else camera.clear();
      if (!model.rescan) this.drawCube(); // đang quét lại thì khối 3D chỉ cách cầm
    }
  }
  private drawCube(): void {
    const { pose, twist, state } = this.model;
    if (pose && state) this.view.drawCube(pose.r, twist, colorsOf(state));
  }
}
