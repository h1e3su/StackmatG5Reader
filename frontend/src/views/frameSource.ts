/**
 * Lấy từng khung hình từ webcam. Nơi nào có MediaStreamTrackProcessor (Chrome, Edge) thì hình tới lúc máy đang bận
 * được xếp hàng chờ thay vì mất: xoay một bước chỉ dài vài khung hình, mất hai ba khung là sót bước.
 */
export interface Picture {
  source: CanvasImageSource;
  width: number;
  height: number;
  /** Lúc hình tới máy, theo performance.now(). */
  time: number;
  /** Đã có hình mới hơn đang chờ, nên chưa cần vẽ gì cho hình này. */
  behind: boolean;
}
/** Số hình được chờ. Nhiều hơn thì trễ thấy rõ, và một số webcam ngừng gửi khi bị giữ quá nhiều hình. */
const WAITING = 4;
/** Xử lý xong trễ hơn chừng này so với lúc hình tới thì chắc chắn hình kế đã nằm chờ. */
const BEHIND_MS = 34;
/** Máy chậm liên tục thì vẫn phải vẽ, ít nhất cách chừng này một lần. */
const REDRAW_MS = 100;

interface TrackProcessor { readonly readable: ReadableStream<VideoFrame> }
type TrackProcessorClass = new (init: { track: MediaStreamTrack; maxBufferSize?: number }) => TrackProcessor;

/** Trả về hàm để dừng. */
export function watchFrames(video: HTMLVideoElement, track: MediaStreamTrack, onPicture: (picture: Picture) => void): () => void {
  const Processor = (globalThis as { MediaStreamTrackProcessor?: TrackProcessorClass }).MediaStreamTrackProcessor;
  return Processor ? fromTrack(new Processor({ track, maxBufferSize: WAITING }), onPicture) : fromVideo(video, onPicture);
}

function fromTrack(processor: TrackProcessor, onPicture: (picture: Picture) => void): () => void {
  const reader = processor.readable.getReader();
  let running = true;
  void (async () => {
    /** Đồng hồ của webcam chạy lệch với đồng hồ của trang; khung tới nhanh nhất cho biết lệch bao nhiêu. */
    let offset = Infinity, drawn = -Infinity;
    while (running) {
      const { done, value: frame } = await reader.read();
      if (done) return;
      try {
        if (!running) return;
        const now = performance.now(), stamp = frame.timestamp / 1000;
        offset = Math.min(offset + 0.01, now - stamp); // nhích dần, phòng khi hai đồng hồ trôi khỏi nhau
        const time = stamp + offset, behind = now - time > BEHIND_MS && now - drawn < REDRAW_MS;
        if (!behind) drawn = now;
        onPicture({ source: frame, width: frame.displayWidth, height: frame.displayHeight, time, behind });
      } finally {
        frame.close();
      }
    }
  })().catch(() => {}); // luồng bị cắt khi webcam tắt; sự kiện "ended" của webcam lo phần báo lỗi
  return () => {
    running = false;
    void reader.cancel().catch(() => {});
  };
}

function fromVideo(video: HTMLVideoElement, onPicture: (picture: Picture) => void): () => void {
  let running = true;
  const step = (now: number): void => {
    if (!running) return;
    if (video.videoWidth) onPicture({ source: video, width: video.videoWidth, height: video.videoHeight, time: now, behind: false });
    next();
  };
  const next = (): void => {
    if ("requestVideoFrameCallback" in video) video.requestVideoFrameCallback(step);
    else requestAnimationFrame(step);
  };
  next();
  return () => { running = false; };
}
