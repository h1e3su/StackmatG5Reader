// Đọc các gói BLE do ESP32 gửi. Mô tả từng byte: esp32/BLE_PROTOCOL.md.
const uuid = (part: string): string => `a0b918${part}-aa6d-4627-899f-68674dd613f3`;
export const SERVICE_UUID = uuid("d9");
export const STATUS_UUID = uuid("da");
export const SOLVE_UUID = uuid("db");
export const HISTORY_UUID = uuid("dc");

const VERSION = 1;
const STATUS_BYTES = 12, SOLVE_BYTES = 16;
const SIMULATED = 4;

/** Thứ tự trùng với số pha trong gói Status. */
const PHASES = ["noSignal", "idle", "hands", "ready", "running", "stopped"] as const;
export type StackmatPhase = (typeof PHASES)[number];

export interface StackmatStatus {
  phase: StackmatPhase;
  /** Lượt giả do ESP32 tự tạo (nút BOOT), không phải timer thật. */
  simulated: boolean;
  ms: number;
  /** Số thứ tự của lần giải mới nhất, 0 là chưa có. */
  seq: number;
}
export interface SolveRecord {
  bootId: number;
  seq: number;
  ms: number;
  simulated: boolean;
}
export interface SolveHistory {
  /** Đổi mỗi lần ESP32 khởi động. */
  bootId: number;
  /** Từ cũ tới mới. */
  solves: SolveRecord[];
}

/** ESP32 chạy bản firmware mà web không đọc được. */
export class ProtocolError extends Error {}

const check = (view: DataView, bytes: number): void => {
  if (view.byteLength < bytes || view.getUint8(0) !== VERSION) throw new ProtocolError();
};

export function parseStatus(view: DataView): StackmatStatus {
  check(view, STATUS_BYTES);
  const phase = PHASES[view.getUint8(1)];
  if (!phase) throw new ProtocolError();
  return {
    phase,
    simulated: (view.getUint8(2) & SIMULATED) !== 0,
    ms: view.getUint32(4, true),
    seq: view.getUint32(8, true),
  };
}

export function parseSolve(view: DataView): SolveRecord {
  check(view, SOLVE_BYTES);
  return {
    simulated: (view.getUint8(1) & SIMULATED) !== 0,
    bootId: view.getUint32(4, true),
    seq: view.getUint32(8, true),
    ms: view.getUint32(12, true),
  };
}

export function parseHistory(view: DataView): SolveHistory {
  check(view, SOLVE_BYTES);
  const records = Array.from({ length: Math.floor(view.byteLength / SOLVE_BYTES) }, (_, i) =>
    parseSolve(new DataView(view.buffer, view.byteOffset + i * SOLVE_BYTES, SOLVE_BYTES)));
  // Chỗ trống có seq 0 nhưng vẫn mang bootId.
  return { bootId: records[0].bootId, solves: records.filter((r) => r.seq > 0).reverse() };
}
