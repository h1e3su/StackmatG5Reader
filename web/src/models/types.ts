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

/** auto: sáng hoặc tối theo máy. */
export type ThemeId = "auto" | "light" | "dark" | "night" | "ocean" | "forest" | "sunset" | "neon" | "coffee"
  | "sky" | "mint" | "sakura" | "paper" | "contrast";
/** theme: nền đi kèm theme. */
export type Backdrop = "theme" | "color" | "gradient" | "image";
export type TextFont = "mono" | "sans" | "serif" | "din";
/** custom: font cài trên máy, tên nằm ở fontName. */
export type DigitFont = TextFont | "lcd" | "custom";
/** Giao diện của cả web. Màu là #rrggbb; các màu từ accent trở xuống để rỗng là theo theme. */
export interface Look {
  theme: ThemeId;
  backdrop: Backdrop;
  color: string;
  /** Màu thứ hai khi nền là chuyển màu. */
  color2: string;
  /** Ảnh nền đã thu nhỏ, dạng data URL. Với ảnh động thì đây là hình đầu tiên. */
  image: string;
  /** Mã file ảnh động trong AnimationStore; rỗng nếu ảnh nền là ảnh tĩnh. */
  animation: string;
  /** Độ sáng trung bình của ảnh, 0 tới 1, để chọn màu chữ. */
  imageLight: number;
  /** Phủ đen lên ảnh, tính bằng phần trăm. */
  dim: number;
  /** Làm mờ ảnh, tính bằng pixel. */
  blur: number;
  webFont: TextFont;
  digitFont: DigitFont;
  fontName: string;
  textFont: TextFont;
  accent: string;
  digits: string;
  text: string;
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

export interface AppData {
  settings: Settings;
  sessions: SessionData;
  cfop: CfopData;
  look: Look;
}
export type Part = keyof AppData;
