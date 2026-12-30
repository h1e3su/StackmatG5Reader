/** Webcam góc rộng: cắt bớt rìa để hình có cùng góc nhìn với loại thường gặp, khối nhờ đó cũng to hơn trong khung. */
import { FOCAL } from "./pose";

/** Tiêu cự chia cho chiều cao ảnh, tính từ góc nhìn chéo mà hãng công bố cho ảnh 16:9. */
const fromDiagonal = (degrees: number): number => Math.hypot(16, 9) / 2 / Math.tan((degrees * Math.PI) / 360) / 9;
const WIDE: readonly (readonly [RegExp, number])[] = [[/C930/i, fromDiagonal(90)]];

/** Webcam ảo: phần mềm đứng giữa, lấy hình từ một webcam thật rồi phát lại. */
export const isVirtual = (label: string): boolean => /Logi(tech)? ?Capture|virtual|OBS|ManyCam|XSplit|Snap Camera|Broadcast/i.test(label);

/** Phóng hình lên bao nhiêu lần (từ tâm) cho webcam có tên này. `all`: tên mọi webcam trên máy, để đoán webcam thật sau webcam ảo. */
export function zoomFor(label: string, all: readonly string[] = []): number {
  const names = isVirtual(label) ? all.filter((l) => !isVirtual(l)) : [label], known = WIDE.find(([name]) => names.some((n) => name.test(n)));
  return known ? Math.max(1, FOCAL / known[1]) : 1;
}
