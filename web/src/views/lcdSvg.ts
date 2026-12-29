/** Số kiểu LCD 7 đoạn như màn hình Stackmat. */
const SEGMENTS: Readonly<Record<string, string>> = {
  a: "M9 2H47L40 11H16Z", b: "M50 5V47L46 51L41 46V14Z", c: "M50 97V55L46 51L41 56V88Z",
  d: "M9 100H47L40 91H16Z", e: "M6 97V55L10 51L15 56V88Z", f: "M6 5V47L10 51L15 46V14Z",
  g: "M12 51L17 46.5H39L44 51L39 55.5H17Z",
};
const GLYPHS: Readonly<Record<string, string>> = {
  0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc",
  8: "abcdefg", 9: "abcdfg", D: "bcdeg", N: "ceg", F: "aefg", "-": "g",
};
export function lcdSvg(text: string): string {
  let x = 0, out = "";
  for (const ch of text) {
    if (ch === "." || ch === ":") {
      out += (ch === "." ? [92] : [30, 66]).map((y) => `<rect x="${x + 1}" y="${y}" width="9" height="9" rx="1.5"/>`).join("");
      x += 14;
      continue;
    }
    const lit = GLYPHS[ch] ?? "";
    out += `<g transform="translate(${x})">${Object.entries(SEGMENTS)
      .map(([k, d]) => `<path d="${d}"${lit.includes(k) ? "" : ' class="ghost"'}/>`).join("")}</g>`;
    x += 59;
  }
  return `<svg viewBox="-2 0 ${x + 14} 102" aria-hidden="true"><g transform="translate(9) skewX(-5)">${out}</g></svg>`;
}
