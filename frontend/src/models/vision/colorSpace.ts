/**
 * So màu dưới ánh sáng thật. Độ sáng của một mặt đổi rất nhiều khi nghiêng khối,
 * nên so chủ yếu bằng sắc độ (a*, b* chia cho L*), độ sáng chỉ góp một phần nhỏ.
 */
import type { Rgb } from "./frame";

export type Feature = readonly [number, number, number];

const LINEAR = Float32Array.from({ length: 256 }, (_, v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const curve = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

export function feature(r: number, g: number, b: number): Feature {
  const lr = LINEAR[r], lg = LINEAR[g], lb = LINEAR[b];
  const x = curve((0.4124 * lr + 0.3576 * lg + 0.1805 * lb) / 0.9505);
  const y = curve(0.2126 * lr + 0.7152 * lg + 0.0722 * lb);
  const z = curve((0.0193 * lr + 0.1192 * lg + 0.9505 * lb) / 1.089);
  const light = 116 * y - 16, scale = 1 / (light + 15);
  return [500 * (x - y) * scale, 200 * (y - z) * scale, light * 0.0045];
}
export const featureOf = (c: Rgb): Feature => feature(c[0], c[1], c[2]);
export const distance = (a: Feature, b: Feature): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const encode = (light: number): number => Math.round(255 * Math.min(1, light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055));

/** Màu nhãn thường gặp, theo thứ tự mặt U R F D L B: trắng đỏ xanh lá vàng cam xanh dương. */
export const TYPICAL: readonly Rgb[] = [[225, 228, 230], [180, 30, 40], [30, 150, 75], [220, 210, 50], [235, 110, 40], [30, 80, 180]];
const TYPICAL_FEATURES = TYPICAL.map(featureOf);
/** Màu gần nhất khi chưa biết gì về ánh sáng trong phòng. */
export function guessColor(c: Rgb): number {
  const f = featureOf(c), d = TYPICAL_FEATURES.map((t) => distance(f, t));
  return d.indexOf(Math.min(...d));
}

// ---------- Bảng tra ----------
const BITS = 5, SHIFT = 8 - BITS, SIZE = 1 << (3 * BITS);
/** Độ rộng của một cụm màu, và mức "không giống màu nào" (nền, da tay, nhựa đen). */
const SPREAD = 0.17, UNKNOWN = 0.12;
/** Ngón tay che nhãn là chuyện thường, nên "không giống màu nào" bị trừ nhẹ hơn "rõ ràng là màu khác". */
const COVERED_DISCOUNT = 0.5;
export const quantize = (r: number, g: number, b: number): number =>
  ((r >> SHIFT) << (2 * BITS)) | ((g >> SHIFT) << BITS) | (b >> SHIFT);

/**
 * Da tay, từ sáng tới sẫm, dưới ánh sáng trắng. Không kể riêng ra thì da bị coi là gần giống nhãn trắng, và tay che
 * chỗ nào là web bị kéo về cách giải thích có nhãn trắng ở chỗ đó.
 */
const SKIN = ([[236, 196, 172], [214, 160, 130], [186, 128, 98], [150, 98, 70], [112, 68, 44], [74, 42, 26]] as Rgb[]).map(featureOf);
const SKIN_SPREAD = 0.08;
/** Màu nhựa dưới đèn trong nhà lệch khỏi màu mẫu tới khoảng 0,26; da tay, gỗ và vải thì từ 0,32 trở lên. */
const FAMILIAR = 0.22, FOREIGN = 0.38;
/** Đèn sáng thì cam ngả vàng và xanh lá ngả ngọc, khác hẳn màu mẫu: mặt nào, và màu ra sao. */
const BRIGHT: readonly (readonly [face: number, color: Rgb])[] = [[2, [0, 218, 165]], [4, [255, 165, 30]]];
const FAMILIAR_COLORS = [...TYPICAL_FEATURES.map((at, face) => ({ face, at })), ...BRIGHT.map(([face, c]) => ({ face, at: featureOf(c) }))];
/** Nhãn dưới đèn sáng rực hơn màu mẫu nhiều. Da, gỗ, vải thì không bao giờ rực, nên phần rực hơn không tính là lạ, chỉ xét sắc màu. */
function strangeness(f: Feature, sample: Feature): number {
  const vivid = Math.hypot(sample[0], sample[1]), k = Math.min(1, vivid / Math.hypot(f[0], f[1]));
  return vivid < 0.3 ? distance(f, sample) : distance([f[0] * k, f[1] * k, f[2]], sample);
}
let palette: { nearest: Uint8Array; strange: Uint8Array } | null = null;
/** Với mỗi màu thô: giống nhãn màu nào nhất, và lạ tới mức nào (0 là quen, 100 là chắc chắn không phải nhãn). */
export function paletteTable(): { nearest: Uint8Array; strange: Uint8Array } {
  if (palette) return palette;
  const nearest = new Uint8Array(SIZE), strange = new Uint8Array(SIZE), mid = 1 << (SHIFT - 1), mask = (1 << BITS) - 1;
  for (let q = 0; q < SIZE; q++) {
    const f = feature(((q >> (2 * BITS)) << SHIFT) + mid, (((q >> BITS) & mask) << SHIFT) + mid, ((q & mask) << SHIFT) + mid);
    const d = FAMILIAR_COLORS.map(({ at }) => strangeness(f, at)), least = Math.min(...d);
    nearest[q] = FAMILIAR_COLORS[d.indexOf(least)].face;
    strange[q] = 100 * Math.min(1, Math.max(0, (least - FAMILIAR) / (FOREIGN - FAMILIAR)));
  }
  return (palette = { nearest, strange });
}

/**
 * Nhãn bóng phản chiếu đèn: ánh đèn phủ lên màu nhãn, vàng ngả trắng, cam ngả hồng. Mỗi cặp là mức phủ và độ tin:
 * phủ càng dày càng hiếm, và càng dễ lẫn với nhãn trắng.
 */
const GLARE: readonly (readonly [number, number])[] = [[0.15, 1]];
/**
 * Loá thì chỉ sáng thêm: điểm ảnh tối hơn cả phần đèn phủ lên thì không phải nhãn bị loá. Thiếu điều này thì tấm lót xanh
 * đen, vải tối màu đều thành "nhãn xanh dương bị loá", và khung cứ nằm yên trên mặt bàn mà tưởng đang bám đúng.
 */
const DULL = 30;
/** Còn nhãn thật nằm trong bóng tay thì vẫn đúng sắc màu ấy, chỉ tối đi. Mỗi cặp là độ sáng so với lúc chụp và độ tin. */
const SHADES: readonly (readonly [number, number])[] = [[0.3, 0.9], [0.1, 0.8]];
/**
 * Mặt vàng ngửa lên đèn thì cháy gần như trắng: (194, 219, 35) lúc quét, (255, 252, 225) lúc xoay. Chỉ tính vậy ở điểm
 * ảnh đã cháy cả đỏ lẫn xanh lá mà xanh dương thì chưa: nhãn trắng bình thường không cháy, trắng bị cháy thì cháy cả ba.
 */
const YELLOW = 3, WASHED: readonly (readonly [number, number])[] = [[0.4, 0.7], [0.7, 0.5]], SATURATED = 240;
const shine = (c: Rgb, lamp: readonly number[], amount: number): Rgb => c.map((v, k) => encode(LINEAR[v] * (1 - amount) + lamp[k] * amount)) as unknown as Rgb;

/**
 * Lúc quét, mặt khối nhìn thẳng vào đèn; lúc xoay thì nó nghiêng đi hoặc nằm trong bóng tay. Webcam cháy sáng làm lệch
 * cả sắc màu: nhãn cam chụp ra (255, 169, 25), vào bóng còn (240, 90, 8). Mỗi cặp là độ sáng so với lúc chụp và độ tin.
 */
const GAINS: readonly (readonly [number, number])[] = [[0.5, 0.8], [0.25, 0.6]];
const BURNT = 250;
/** Cam cháy sáng thì không rõ vốn đậm tới đâu: màu mẫu, hoặc đậm hơn, gần với đỏ. */
const UNBURNT: readonly (readonly Rgb[])[] = TYPICAL.map((c, face) => (face === 4 ? [c, [240, 90, 8]] : [c]));
const burnt = (c: Rgb): boolean => c.some((v) => v >= BURNT);
function relit(c: Rgb, typical: Rgb, gain: number): Rgb {
  // Kênh đã cháy thì không biết thật sự sáng tới đâu: suy từ kênh chưa cháy, theo tỉ lệ của màu mẫu.
  const at = [0, 1, 2].filter((k) => c[k] < BURNT).sort((a, b) => typical[b] - typical[a])[0];
  return c.map((v, k) => encode(gain * (v < BURNT || at === undefined ? LINEAR[v] : Math.max(1, (LINEAR[typical[k]] / LINEAR[typical[at]]) * LINEAR[c[at]])))) as unknown as Rgb;
}

/**
 * table[màu thô * 6 + c] = mức không giống nhãn màu c, từ 0 (chắc chắn đúng) đến 1.
 * samples[c] là các mẫu đã chụp được của màu c.
 * lenient: tính cả ngón tay che và nhãn bị loá, dùng khi đang bám khối. Lúc đi tìm khối thì không, vì khi đó bàn tay
 * không cầm gì cũng thành "khối bị che".
 */
export function costTable(samples: readonly (readonly Rgb[])[], lenient = false): Float32Array {
  const lamp = [0, 1, 2].map((k) => samples[0].reduce((s, c) => s + LINEAR[c[k]], 0)), strongest = Math.max(...lamp);
  const look = (color: Rgb, belief: number, floor = 0) => ({ f: featureOf(color), extra: -2 * SPREAD * SPREAD * Math.log(belief), floor });
  const glaring = (rgb: Rgb, levels: typeof GLARE) => levels.map(([amount, belief]) => {
    const lit = lamp.map((v) => v / strongest);
    return look(shine(rgb, lit, amount), belief, featureOf(lit.map((v) => encode(v * amount)) as unknown as Rgb)[2]);
  });
  const known = samples.map((list, c) => list.flatMap((rgb) => [
    look(rgb, 1),
    ...UNBURNT[c].flatMap((typical) => GAINS.map(([gain, belief]) => ({ to: relit(rgb, typical, gain), belief })))
      .filter(({ to }) => c && (burnt(rgb) || burnt(to))).map(({ to, belief }) => look(to, belief)),
    ...glaring(rgb, c && lenient ? GLARE : []),
    ...(c && lenient ? SHADES : []).map(([gain, belief]) => look(rgb.map((v) => encode(gain * LINEAR[v])) as unknown as Rgb, belief)),
  ]));
  const washed = [...known[YELLOW], ...samples[YELLOW].flatMap((rgb) => glaring(rgb, WASHED))];
  const table = new Float32Array(SIZE * 6), mid = 1 << (SHIFT - 1), mask = (1 << BITS) - 1;
  const p = new Array<number>(6);
  // Đèn trong phòng ngả màu nào thì da cũng ngả theo màu đó, nhìn vào nhãn trắng là biết.
  const white = featureOf([225, 225, 225]), tint = [0, 1].map((k) => samples[0].reduce((s, c) => s + featureOf(c)[k], 0) / samples[0].length - white[k]);
  const skin = SKIN.map((f) => [f[0] + tint[0], f[1] + tint[1]]);
  for (let q = 0; q < SIZE; q++) {
    const red = (q >> (2 * BITS)) << SHIFT, green = ((q >> BITS) & mask) << SHIFT, blue = (q & mask) << SHIFT;
    const f = feature(red + mid, green + mid, blue + mid), yellowish = Math.min(red, green) >= SATURATED && blue < SATURATED;
    let onSkin = Infinity;
    for (const k of skin) onSkin = Math.min(onSkin, (f[0] - k[0]) ** 2 + (f[1] - k[1]) ** 2);
    const covered = UNKNOWN + (lenient ? Math.exp(-onSkin / (2 * SKIN_SPREAD * SKIN_SPREAD)) : 0);
    let sum = covered;
    for (let c = 0; c < 6; c++) {
      let near = Infinity;
      for (const k of c === YELLOW && yellowish ? washed : known[c]) near = Math.min(near, (f[0] - k.f[0]) ** 2 + (f[1] - k.f[1]) ** 2 + (f[2] - k.f[2]) ** 2 + k.extra + DULL * Math.max(0, k.floor - f[2]) ** 2);
      sum += p[c] = Math.exp(-near / (2 * SPREAD * SPREAD));
    }
    const harsh = 1 - (COVERED_DISCOUNT * covered) / sum;
    for (let c = 0; c < 6; c++) table[q * 6 + c] = (1 - p[c] / sum) * harsh;
  }
  return table;
}
