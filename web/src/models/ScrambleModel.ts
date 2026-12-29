import { Observable } from "./Observable";

interface ScrambleEvents {
  /** Scramble hiện tại đổi; null là đang tạo. */
  change: string | null;
  error: undefined;
}
/** Phần của Worker mà model này dùng tới, để test thay được bằng bản giả. */
export interface ScrambleWorker {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent<string>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

/** Giữ scramble hiện tại và luôn tạo sẵn một scramble cho lượt sau. */
export class ScrambleModel extends Observable<ScrambleEvents> {
  current: string | null = null;
  private spare: string | null = null;

  constructor(private readonly worker: ScrambleWorker) {
    super();
    worker.onmessage = (e) => this.receive(e.data);
    worker.onerror = () => this.emit("error", undefined);
    worker.postMessage(0);
    worker.postMessage(0);
  }

  /** Chuyển sang scramble mới. Đang chờ sẵn một cái rồi thì không xin thêm. */
  next(): void {
    if (this.current === null) return;
    this.current = this.spare;
    this.spare = null;
    this.worker.postMessage(0);
    this.emit("change", this.current);
  }

  private receive(text: string): void {
    if (this.current === null) {
      this.current = text;
      this.emit("change", text);
    } else this.spare = text;
  }
}
