/** Ảnh RGBA, cùng dạng với ImageData nhưng không cần trình duyệt. */
export interface Frame {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}
export type Rgb = readonly [number, number, number];

/** Khung vuông gợi ý ở giữa ảnh, vừa một mặt khối cách webcam chừng một gang tay. Cạnh tính theo chiều cao ảnh. */
export const GUIDE_SIZE = 0.44;
export const guideCell = (height: number): number => (height * GUIDE_SIZE) / 3;
