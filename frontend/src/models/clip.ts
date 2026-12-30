/**
 * Đóng gói clip webcam thành một file AVI: mỗi khung hình là một ảnh JPEG nguyên vẹn, đúng khung mà web đã đọc.
 * Trình phát video bỏ qua đoạn "cube" ở cuối; trong đó là nhật ký JSON về những gì web đọc được ở từng khung.
 */
export interface ClipFormat {
  width: number;
  height: number;
  /** Số hình mỗi giây, lấy trung bình lúc ghi. */
  fps: number;
}

const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const words = (...values: number[]): Uint8Array => new Uint8Array(new Uint32Array(values).buffer); // máy nào cũng xếp byte thấp trước như AVI cần
const sizeOf = (parts: readonly Uint8Array[]): number => parts.reduce((n, p) => n + p.length, 0);
const chunk = (id: string, parts: readonly Uint8Array[]): Uint8Array[] => {
  const size = sizeOf(parts);
  return [text(id), words(size), ...parts, ...(size % 2 ? [new Uint8Array(1)] : [])];
};
const list = (id: string, parts: readonly Uint8Array[]): Uint8Array[] => chunk("LIST", [text(id), ...parts]);

const HAS_INDEX = 0x10, KEY_FRAME = 0x10;
export function packClip(frames: readonly Uint8Array[], { width, height, fps }: ClipFormat, log: string): Uint8Array[] {
  const largest = Math.max(...frames.map((f) => f.length)), n = frames.length, size = words((height << 16) | width);
  const header = chunk("avih", [words(Math.round(1e6 / fps), Math.round(largest * fps), 0, HAS_INDEX, n, 0, 1, largest, width, height, 0, 0, 0, 0)]);
  const stream = chunk("strh", [text("vidsMJPG"), words(0, 0, 0, 1000, Math.round(fps * 1000), 0, n, largest, 0xffffffff, 0, 0), size]);
  const picture = chunk("strf", [words(40, width, height, (24 << 16) | 1), text("MJPG"), words(width * height * 3, 0, 0, 0, 0)]);
  let at = 4;
  const index = frames.map((f) => {
    const entry = [text("00dc"), words(KEY_FRAME, at, f.length)];
    at += 8 + f.length + (f.length % 2);
    return entry;
  });
  return chunk("RIFF", [
    text("AVI "),
    ...list("hdrl", [...header, ...list("strl", [...stream, ...picture])]),
    ...list("movi", frames.flatMap((f) => chunk("00dc", [f]))),
    ...chunk("idx1", index.flat()),
    ...chunk("cube", [text(log)]),
  ]);
}
