import type { CfopData, SessionData, Settings } from "../../../shared/types.ts";
export type * from "../../../shared/types.ts";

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

export interface AppData {
  settings: Settings;
  sessions: SessionData;
  cfop: CfopData;
  look: Look;
}
export type Part = keyof AppData;
