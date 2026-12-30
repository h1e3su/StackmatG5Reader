import { MAX_VIDEO_BYTES, VIDEO_TYPE } from "../models/video/limits";
import { makeWebm, type EncodedFrame } from "../models/video/webm";
import type { Frame } from "../models/vision/frame";

/** Lỗi đã có câu để hiện cho người dùng. */
export class VideoError extends Error {}

/** Cạnh ngắn của video nộp bài, và chiều cao của khung hình đem đo (bằng trang Webcam). */
const SHORT_SIDE = 480, READ_HEIGHT = 240;
/** Nén vừa đủ để còn trong giới hạn, chừa một phần vì bộ nén không bám sát được con số. */
const BEST_BITRATE = 1_800_000, FILL = 0.8;
/** Đọc 30 hình mỗi giây là đủ; hai hình gần nhau hơn chừng này thì bỏ bớt một. */
const FRAME_MS = 1000 / 30, MIN_GAP_MS = 28;
const KEY_EVERY_MS = 2000;
/** Phát thử chừng này trước khi đọc thật; trong lúc đó phải nhận được ít nhất từng này hình. */
const PROBE_MS = 500, PROBE_FRAMES = 5;
/** Cứ chừng này hình, hoặc hễ sót nhiều hơn chừng kia, thì chỉnh lại tốc độ phát. */
const TUNE_EVERY = 20, MAX_MISSED = 4, SLOWEST = 0.5;
/** Tua tới từng hình mất cỡ này mỗi hình; phát mà còn chậm hơn thế thì tua cho nhanh. */
const STEP_MS = 120;
/** Đọc xong mà mỗi giây có ít hình hơn chừng này thì bản nén giật tới mức không xem được. */
const MIN_RATE = 8;
/** Bộ nén còn nợ chừng này hình thì dừng phát để chờ. */
const BACKLOG = 20;

export interface ReadOptions {
  /** Đọc từ đâu tới đâu trong video gốc (ms); chỉ đoạn từ `start` tới `end` được nén lại. */
  from: number;
  start: number;
  end: number;
  onFrame(frame: Frame, time: number): void;
  /** @param part đã xong bao nhiêu, 0 tới 1 */
  onProgress(part: number): void;
  signal: AbortSignal;
}
const even = (v: number): number => Math.max(2, Math.round(v / 2) * 2);

/** Mở file trong thẻ video. Báo lỗi nếu trình duyệt không đọc được. */
export async function openVideo(video: HTMLVideoElement, url: string): Promise<void> {
  await new Promise<void>((done, fail) => {
    video.onloadeddata = () => done();
    video.onerror = () => fail(new VideoError("Trình duyệt không mở được video này. Hãy thử Chrome hoặc Edge bản mới, hoặc quay lại ở dạng MP4 (H.264)."));
    video.src = url;
  });
  if (!video.videoWidth) throw new VideoError("File này không có hình.");
  // Video quay bằng trình duyệt thường không ghi sẵn độ dài; tua tới thật xa thì trình duyệt tự tìm ra.
  if (video.duration === Infinity) { await seek(video, 1e7); await seek(video, 0); }
}
function seek(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((done) => {
    video.addEventListener("seeked", () => done(), { once: true });
    video.currentTime = seconds;
  });
}

/**
 * Phát video từ `from` tới `end` ngay trong thẻ `video`, đưa từng khung hình cho `onFrame`, và nén lại đoạn cần nộp.
 * Bản nén được dựng từ hình đã vẽ ra, nên không có tiếng, không có nơi quay hay tên máy như file gốc.
 */
export async function readVideo(video: HTMLVideoElement, { from, start, end, onFrame, onProgress, signal }: ReadOptions): Promise<Blob> {
  if (!("VideoEncoder" in window) || !("requestVideoFrameCallback" in video)) throw new VideoError("Trình duyệt này không nén được video. Hãy dùng Chrome hoặc Edge bản mới.");
  const { videoWidth, videoHeight } = video, scale = Math.min(1, SHORT_SIDE / Math.min(videoWidth, videoHeight));
  const width = even(videoWidth * scale), height = even(videoHeight * scale);
  const large = new OffscreenCanvas(width, height), small = new OffscreenCanvas(Math.round((READ_HEIGHT * videoWidth) / videoHeight), READ_HEIGHT);
  const pen = large.getContext("2d")!, smallPen = small.getContext("2d", { willReadFrequently: true })!;
  smallPen.imageSmoothingQuality = "medium"; // thu nhỏ nhiều lần thì lấy trung bình, đỡ nhiễu

  const config: VideoEncoderConfig = {
    codec: "vp8", width, height, framerate: 30, latencyMode: "quality", bitrate: Math.round(Math.min(BEST_BITRATE, (MAX_VIDEO_BYTES * 8 * FILL) / ((end - start) / 1000))),
  };
  if (!(await VideoEncoder.isConfigSupported(config)).supported) throw new VideoError("Trình duyệt này không nén được video. Hãy dùng Chrome hoặc Edge bản mới.");
  const frames: EncodedFrame[] = [];
  let failed: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      frames.push({ time: chunk.timestamp / 1000, key: chunk.type === "key", data });
    },
    error: (e) => { failed = e; },
  });
  encoder.configure(config);

  let encoded = -Infinity, keyed = -Infinity;
  const take = (time: number): void => {
    smallPen.drawImage(video, 0, 0, small.width, small.height);
    onFrame(smallPen.getImageData(0, 0, small.width, small.height), time);
    if (time < start || time > end || time - encoded < MIN_GAP_MS) return;
    pen.drawImage(video, 0, 0, width, height);
    const first = encoded === -Infinity, frame = new VideoFrame(large, { timestamp: first ? 0 : Math.round((time - start) * 1000) });
    const keyFrame = time - keyed >= KEY_EVERY_MS;
    if (keyFrame) keyed = time;
    encoder.encode(frame, { keyFrame });
    frame.close();
    encoded = time;
  };
  try {
    video.pause();
    video.muted = true;
    video.playbackRate = 1;
    const progress = (time: number): void => onProgress(Math.min(1, Math.max(0, (time - from) / (end - from))));
    const spacing = await frameSpacing(video, from);
    signal.throwIfAborted();
    await seek(video, from / 1000);
    const reached = spacing ? await play(video, end, spacing, take, progress, encoder, () => failed, signal) : from;
    if (reached < end) await stepThrough(video, reached, end, take, progress, encoder, () => failed, signal);
    await encoder.flush();
  } catch (e) {
    if (signal.aborted) throw signal.reason;
    if (e instanceof VideoError) throw e;
    console.error(e);
    throw new VideoError("Đọc video bị lỗi giữa chừng. Hãy thử lại, hoặc chọn đoạn ngắn hơn.");
  } finally {
    video.pause();
    video.playbackRate = 1;
    if (encoder.state !== "closed") encoder.close();
  }
  if (frames.length < Math.min(end - start, video.duration * 1000 - start) / 1000 * MIN_RATE) throw new VideoError("Trình duyệt đưa hình quá thưa nên không đo được. Hãy đóng bớt chương trình khác, để trang này mở rồi thử lại.");
  if (failed || !frames.length) throw new VideoError("Không nén được đoạn video này. Hãy thử lại.");
  const blob = new Blob(makeWebm(frames, { width, height, duration: end - start }), { type: VIDEO_TYPE });
  if (blob.size > MAX_VIDEO_BYTES) throw new VideoError("Đoạn video nén xong vẫn quá lớn. Hãy chọn đoạn ngắn hơn.");
  return blob;
}

/**
 * Phát và gọi `take` ở mỗi khung hình mới. Máy không theo kịp thì tua lại đúng hình bị sót và phát chậm đi, rảnh ra thì
 * nhanh lên. Trả về lúc đã đọc tới; nhỏ hơn `end` nghĩa là phát vẫn cứ sót hình, phải đọc tiếp bằng cách tua.
 */
function play(video: HTMLVideoElement, end: number, spacing: number, take: (time: number) => void, onProgress: (time: number) => void, encoder: VideoEncoder, broken: () => Error | null, signal: AbortSignal): Promise<number> {
  return new Promise((done, fail) => {
    const listening = new AbortController(), { signal: over } = listening;
    let last = -Infinity, seen = 0, missed = 0, cost = 0, waiting = false, since = performance.now();
    /** Cách hình trước hơn chừng này là đã sót hình. */
    const apart = 1.6 * Math.max(FRAME_MS, spacing);
    const stop = (): boolean => { const first = !over.aborted; listening.abort(); video.pause(); return first; };
    const finish = (time: number): void => { if (stop()) done(time); };
    const give = (error: unknown): void => { if (stop()) fail(error); };
    const go = (): void => { if (!document.hidden && !waiting) video.play().catch((e: unknown) => { if ((e as Error).name !== "AbortError") give(e); }); };
    const pauseUntil = (target: EventTarget, event: string, ready: () => boolean): void => {
      waiting = true;
      video.pause();
      const check = (): void => { if (!ready()) return; target.removeEventListener(event, check); waiting = false; go(); };
      target.addEventListener(event, check, { signal: over });
    };
    const tune = (): void => {
      const rate = video.playbackRate;
      if (missed > MAX_MISSED) {
        if (rate <= SLOWEST) { finish(last + FRAME_MS); return; }
        video.playbackRate = rate / 2;
      } else if (missed <= 1 && rate < 1 && cost / seen < (0.4 * FRAME_MS) / (rate * 2)) video.playbackRate = rate * 2;
      seen = missed = cost = 0;
      since = performance.now();
    };
    const step = (_: number, { mediaTime }: VideoFrameCallbackMetadata): void => {
      if (over.aborted) return;
      video.requestVideoFrameCallback(step);
      const time = mediaTime * 1000, gap = time - last;
      if (waiting || gap < MIN_GAP_MS) return; // video 60 hình mỗi giây thì chỉ cần một nửa
      if (last === -Infinity || gap <= apart) { read(time); return; }
      missed++;
      if (performance.now() - since > STEP_MS * (seen + MAX_MISSED)) { finish(last + FRAME_MS); return; }
      const next = last + Math.max(FRAME_MS, spacing);
      pauseUntil(video, "seeked", () => { read(next); return !over.aborted; });
      video.currentTime = next / 1000 + 0.001;
    };
    const read = (time: number): void => {
      if (time > end + 1) { finish(end); return; }
      const began = performance.now();
      try {
        take(time);
        const error = broken();
        if (error) throw error;
      } catch (e) { give(e); return; }
      last = time;
      cost += performance.now() - began;
      onProgress(time);
      if (++seen >= TUNE_EVERY || missed > MAX_MISSED) tune();
      if (encoder.encodeQueueSize > BACKLOG && !waiting && !over.aborted) pauseUntil(encoder, "dequeue", () => encoder.encodeQueueSize < BACKLOG / 2);
    };
    signal.addEventListener("abort", () => give(signal.reason), { signal: over });
    video.addEventListener("ended", () => { if (!waiting) finish(end); }, { signal: over });
    video.addEventListener("error", () => give(new VideoError("Video bị hỏng giữa chừng.")), { signal: over });
    // Trang bị ẩn thì trình duyệt không đưa hình nữa: dừng lại, mở ra thì chạy tiếp.
    document.addEventListener("visibilitychange", () => { if (document.hidden) video.pause(); else { since = performance.now(); go(); } }, { signal: over });
    video.requestVideoFrameCallback(step);
    go();
  });
}

/**
 * Phát thử một đoạn ngắn: hai hình liền nhau của video cách nhau bao lâu (ms). Trả về 0 khi trình duyệt đưa hình quá thưa,
 * ví dụ cửa sổ bị che hoặc máy quá yếu.
 */
async function frameSpacing(video: HTMLVideoElement, from: number): Promise<number> {
  await seek(video, from / 1000);
  const times: number[] = [];
  let running = true;
  const see = (_: number, { mediaTime }: VideoFrameCallbackMetadata): void => { times.push(mediaTime * 1000); if (running) video.requestVideoFrameCallback(see); };
  video.requestVideoFrameCallback(see);
  await video.play().catch(() => {});
  await new Promise((done) => setTimeout(done, PROBE_MS));
  running = false;
  video.pause();
  const gaps = times.slice(1).map((t, i) => t - times[i]).filter((gap) => gap > 1);
  return gaps.length + 1 >= PROBE_FRAMES ? Math.min(...gaps) : 0;
}
/** Tua từng hình một thay vì phát: chậm hơn, nhưng không phụ thuộc vào việc trang có đang được vẽ hay không. */
async function stepThrough(video: HTMLVideoElement, from: number, end: number, take: (time: number) => void, onProgress: (time: number) => void, encoder: VideoEncoder, broken: () => Error | null, signal: AbortSignal): Promise<void> {
  for (let time = from; time <= Math.min(end, video.duration * 1000); time += FRAME_MS) {
    await seek(video, time / 1000 + 0.001); // nhích một chút, kẻo làm tròn số lại rơi vào hình trước
    signal.throwIfAborted();
    take(time);
    const error = broken();
    if (error) throw error;
    onProgress(time);
    while (encoder.encodeQueueSize > BACKLOG) await new Promise((done) => encoder.addEventListener("dequeue", done, { once: true }));
  }
}
