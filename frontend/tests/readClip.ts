/** Tách một clip do web ghi thành từng ảnh JPEG và nhật ký. */
export interface ReadClip { width: number; height: number; fps: number; frames: Uint8Array[]; log: string }
export function readClip(bytes: Uint8Array): ReadClip {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), name = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  const out: ReadClip = { width: 0, height: 0, fps: 0, frames: [], log: "" };
  const walk = (from: number, to: number): void => {
    for (let at = from; at + 8 <= to;) {
      const id = name(at), size = data.getUint32(at + 4, true), body = at + 8;
      if (body + size > to) throw new Error(`Đoạn ${id} dài quá file`);
      if (id === "RIFF" || id === "LIST") walk(body + 4, body + size);
      else if (id === "avih") { out.width = data.getUint32(body + 32, true); out.height = data.getUint32(body + 36, true); }
      else if (id === "strh") out.fps = data.getUint32(body + 24, true) / data.getUint32(body + 20, true);
      else if (id === "00dc") out.frames.push(bytes.subarray(body, body + size));
      else if (id === "cube") out.log = new TextDecoder().decode(bytes.subarray(body, body + size));
      at = body + size + (size % 2);
    }
  };
  walk(0, bytes.length);
  return out;
}
