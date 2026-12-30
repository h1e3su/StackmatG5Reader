/** Dữ liệu của người dùng mà cả giao diện lẫn máy chủ đều hiểu. Chỉ có kiểu, không có mã chạy. */

/** 0: không phạt, 2: cộng 2 giây, -1: DNF. */
export type Penalty = 0 | 2 | -1;

export interface Solve {
  id: string;
  /** Thời gian đo được, tính bằng mili giây, chưa cộng phạt. */
  ms: number;
  penalty: Penalty;
  scramble: string;
  /** Thời điểm giải (Date.now()). */
  at: number;
}
export interface Session {
  id: string;
  name: string;
  solves: Solve[];
}
export interface SessionData {
  list: Session[];
  current: string;
}

/** front: webcam đối diện người dùng, thấy mặt sau của khối. behind: webcam nhìn cùng hướng với người dùng. */
export type CameraSide = "front" | "behind";
export interface Settings {
  /** Phải giữ phím bao lâu (ms) thì mới được thả để chạy. */
  hold: number;
  inspection: boolean;
  /** Đọc to khi quan sát được 8 giây và 12 giây. */
  speakInspection: boolean;
  hideRunning: boolean;
  cameraSide: CameraSide;
}

export interface Alg {
  id: string;
  text: string;
  note: string;
}
export type LearnStatus = "new" | "learning" | "done";
export interface CustomCase {
  id: string;
  name: string;
  /** Công thức định nghĩa hình: nghịch đảo của nó tạo ra hình. */
  base: string;
}
export interface CfopData {
  /** Theo id của hình; công thức đầu danh sách là công thức chính. */
  algs: Record<string, Alg[]>;
  status: Record<string, Exclude<LearnStatus, "new">>;
  custom: CustomCase[];
}
