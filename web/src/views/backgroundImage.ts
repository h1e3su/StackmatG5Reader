import { luminance, MAX_IMAGE_CHARS } from "../models/look";

const MAX_SIDE = 1920;
const QUALITIES = [0.85, 0.7, 0.5, 0.35] as const;

function draw(source: ImageBitmap, width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) throw new Error("Không tạo được canvas");
  // Ảnh trong suốt lưu thành JPEG sẽ có nền đen nếu không tô trước.
  pen.fillStyle = "#FFFFFF";
  pen.fillRect(0, 0, width, height);
  pen.drawImage(source, 0, 0, width, height);
  return pen;
}

/** GIF, hoặc WebP có bật cờ chuyển động. Vẽ lại lên canvas thì chỉ còn một hình, nên phải giữ file gốc. */
export async function isAnimated(file: Blob): Promise<boolean> {
  const head = String.fromCharCode(...new Uint8Array(await file.slice(0, 21).arrayBuffer()));
  return /^GIF8[79]a/.test(head) || (/^RIFF[^]{4}WEBPVP8X/.test(head) && (head.charCodeAt(20) & 2) !== 0);
}

/** Thu nhỏ ảnh cho vừa chỗ lưu và đo độ sáng trung bình. null: không đọc được ảnh. */
export async function readBackground(file: File): Promise<{ image: string; imageLight: number } | null> {
  let source: ImageBitmap;
  try { source = await createImageBitmap(file); } catch { return null; }
  try {
    const small = draw(source, 32, 32).getImageData(0, 0, 32, 32).data;
    let light = 0;
    for (let i = 0; i < small.length; i += 4) light += luminance(small[i], small[i + 1], small[i + 2]);
    for (let scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height)); scale > 0.05; scale *= 0.7) {
      const { canvas } = draw(source, Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)));
      for (const quality of QUALITIES) {
        const image = canvas.toDataURL("image/jpeg", quality);
        if (image.length <= MAX_IMAGE_CHARS) return { image, imageLight: light / (small.length / 4) };
      }
    }
    return null;
  } finally { source.close(); }
}
