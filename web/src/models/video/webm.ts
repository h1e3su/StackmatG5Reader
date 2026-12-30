/**
 * Đóng gói các khung hình VP8 thành một file WebM: chỉ có hình, không tiếng, không thông tin nào khác về máy hay nơi quay.
 * Có sẵn bảng Cues để thẻ video tua được. Dạng file: https://www.matroska.org/technical/elements.html
 */
export interface EncodedFrame {
  /** Tính từ đầu video (ms). */
  time: number;
  key: boolean;
  data: Uint8Array;
}
type Part = Uint8Array | Part[];

const ID = {
  EBML: 0x1a45dfa3, EBMLVersion: 0x4286, EBMLReadVersion: 0x42f7, EBMLMaxIDLength: 0x42f2, EBMLMaxSizeLength: 0x42f3,
  DocType: 0x4282, DocTypeVersion: 0x4287, DocTypeReadVersion: 0x4285,
  Segment: 0x18538067, Info: 0x1549a966, TimestampScale: 0x2ad7b1, Duration: 0x4489, MuxingApp: 0x4d80, WritingApp: 0x5741,
  Tracks: 0x1654ae6b, TrackEntry: 0xae, TrackNumber: 0xd7, TrackUID: 0x73c5, TrackType: 0x83, FlagLacing: 0x9c, CodecID: 0x86, Video: 0xe0, PixelWidth: 0xb0, PixelHeight: 0xba,
  Cluster: 0x1f43b675, Timestamp: 0xe7, SimpleBlock: 0xa3,
  Cues: 0x1c53bb6b, CuePoint: 0xbb, CueTime: 0xb3, CueTrackPositions: 0xb7, CueTrack: 0xf7, CueClusterPosition: 0xf1,
} as const;
/** Mốc giờ của khung hình trong cụm chỉ có 16 bit, nên một cụm không được dài quá 32 giây. */
const CLUSTER_MS = 30_000;

const sizeOf = (part: Part): number => (part instanceof Uint8Array ? part.length : part.reduce((n, p) => n + sizeOf(p), 0));
const bytes = (value: number, length: number): Uint8Array => {
  const out = new Uint8Array(length);
  for (let i = length - 1, v = value; i >= 0; i--, v = Math.floor(v / 256)) out[i] = v % 256;
  return out;
};
const idBytes = (id: number): Uint8Array => bytes(id, id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1);
/** Độ dài luôn ghi bằng 8 byte (1 byte đầu là dấu), nên biết trước mọi vị trí trong file. */
const element = (id: number, ...body: Part[]): Part => [idBytes(id), new Uint8Array([1]), bytes(sizeOf(body), 7), body];
const number = (id: number, value: number, length = 8): Part => element(id, bytes(value, length));
const text = (id: number, value: string): Part => element(id, new TextEncoder().encode(value));
const float = (id: number, value: number): Part => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, value);
  return element(id, out);
};
const flatten = (part: Part, into: Uint8Array[]): Uint8Array[] => {
  if (part instanceof Uint8Array) into.push(part);
  else for (const p of part) flatten(p, into);
  return into;
};

/** Khung hình đầu tiên phải là khung đầy đủ (key). */
export function makeWebm(frames: readonly EncodedFrame[], { width, height, duration }: { width: number; height: number; duration: number }): Uint8Array<ArrayBuffer>[] {
  if (!frames[0]?.key) throw new Error("Video phải bắt đầu bằng khung hình đầy đủ");
  const groups: EncodedFrame[][] = [];
  for (const f of frames) {
    if (f.key || f.time - groups.at(-1)![0].time > CLUSTER_MS) groups.push([]);
    groups.at(-1)!.push(f);
  }
  const clusters = groups.map((group) => {
    const start = Math.round(group[0].time);
    return {
      start, key: group[0].key,
      part: element(ID.Cluster, number(ID.Timestamp, start), ...group.map((f) =>
        element(ID.SimpleBlock, new Uint8Array([0x81, ...bytes(Math.round(f.time) - start, 2), f.key ? 0x80 : 0]), f.data))),
    };
  });
  const info = element(ID.Info, number(ID.TimestampScale, 1_000_000, 3), float(ID.Duration, duration), text(ID.MuxingApp, "cube-timer"), text(ID.WritingApp, "cube-timer"));
  const tracks = element(ID.Tracks, element(ID.TrackEntry, number(ID.TrackNumber, 1, 1), number(ID.TrackUID, 1, 1), number(ID.TrackType, 1, 1), number(ID.FlagLacing, 0, 1), text(ID.CodecID, "V_VP8"),
    element(ID.Video, number(ID.PixelWidth, width, 2), number(ID.PixelHeight, height, 2))));
  const seekable = clusters.filter((c) => c.key);
  const cues = (positions: readonly number[]): Part => element(ID.Cues, ...seekable.map((c, i) =>
    element(ID.CuePoint, number(ID.CueTime, c.start), element(ID.CueTrackPositions, number(ID.CueTrack, 1, 1), number(ID.CueClusterPosition, positions[i])))));
  // Mọi con số trong Cues có độ dài cố định, nên biết cỡ của nó trước khi biết các vị trí.
  let at = sizeOf(info) + sizeOf(tracks) + sizeOf(cues(seekable.map(() => 0)));
  const positions: number[] = [];
  for (const c of clusters) { if (c.key) positions.push(at); at += sizeOf(c.part); }
  const head = element(ID.EBML, number(ID.EBMLVersion, 1, 1), number(ID.EBMLReadVersion, 1, 1), number(ID.EBMLMaxIDLength, 4, 1), number(ID.EBMLMaxSizeLength, 8, 1),
    text(ID.DocType, "webm"), number(ID.DocTypeVersion, 4, 1), number(ID.DocTypeReadVersion, 2, 1));
  return flatten([head, element(ID.Segment, info, tracks, cues(positions), clusters.map((c) => c.part))], []) as Uint8Array<ArrayBuffer>[];
}
