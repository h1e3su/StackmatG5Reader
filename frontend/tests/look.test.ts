import { describe, expect, test } from "vitest";
import { DataStore } from "../src/models/DataStore";
import { accentInk, backdropInk, cleanFontName, cleanLook, contrast, DEFAULT_LOOK, digitInk, glowAround, GRADIENTS, lightOf, luminance, MAX_IMAGE_CHARS, signalInks, THEMES, withTheme } from "../src/models/look";
import { LookModel } from "../src/models/LookModel";
import type { Look } from "../src/models/types";
import css from "../src/themes.css?raw";

const BLACK = "#12181B", WHITE = "#FFFFFF", PHOTO = "data:image/jpeg;base64,AAAA";
const look = (patch: Partial<Look>): Look => ({ ...DEFAULT_LOOK, ...patch });
const memory = (all: Record<string, string> = {}) =>
  ({ all, getItem: (k: string) => all[k] ?? null, setItem: (k: string, v: string) => { all[k] = v; } });

/** Biến CSS của một theme, gộp theo đúng thứ tự các khối trong file. */
function varsOf(theme: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, selector, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g))
    if (selector.split(",").some((s) => s.trim() === "[data-theme]" || s.trim() === `[data-theme="${theme}"]`))
      for (const [, name, value] of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) out[name] = value.trim();
  return out;
}

describe("theme", () => {
  const themes = THEMES.map(([id]) => id).filter((id) => id !== "auto");
  test("mỗi theme trong danh sách có đúng một khối màu, không khối nào thừa", () => {
    const blocks = [...css.matchAll(/^\[data-theme="(\w+)"\] \{/gm)].map((m) => m[1]);
    expect([...blocks].sort()).toEqual([...themes].sort());
  });
  test.each(themes)("%s: chữ và nút đủ tương phản", (id) => {
    const v = varsOf(id), low: string[] = [];
    const check = (ink: string, on: string, least: number, under = v[on]): void => {
      const got = contrast(lightOf(v[ink]), lightOf(under));
      if (got < least) low.push(`${ink} trên ${on}: ${got.toFixed(2)} < ${least}`);
    };
    const stops = v.backdrop.match(/#[0-9A-F]{6}/gi) ?? [v.bg];
    for (const stop of stops) {
      check("ink", "backdrop", 7, stop); check("soft", "backdrop", 4.5, stop);
      check("digit-ink", "backdrop", 4.5, stop); check("hold", "backdrop", 3, stop); check("go", "backdrop", 3, stop);
    }
    for (const on of ["panel", "raise"]) { check("ink", on, 7); check("soft", on, 4.5); }
    for (const ink of ["ok", "warn", "bad"]) check(ink, "panel", 4.5);
    check("line-2", "panel", 3); check("on-press", "press", 4.5); check("press", "panel", 3); check("focus", "panel", 3);
    check("raise", "bad", 4.5);
    expect(low).toEqual([]);
  });
  test("chọn theme bỏ màu riêng, giữ ảnh và font", () => {
    const mine = look({ backdrop: "color", accent: "#FF0000", digits: "#00FF00", digitFont: "serif" });
    expect(withTheme(mine, "neon")).toEqual(look({ theme: "neon", digitFont: "serif" }));
    expect(withTheme(look({ backdrop: "image", image: PHOTO }), "sky")).toMatchObject({ theme: "sky", backdrop: "image", image: PHOTO });
  });
});

describe("giao diện tự chọn", () => {
  test("dữ liệu lạ trở về mặc định", () => {
    expect(cleanLook({})).toEqual(DEFAULT_LOOK);
    expect(cleanLook({ theme: "x", backdrop: "x", color: "red", color2: 1, digitFont: 3, webFont: "lcd", digits: "#12", dim: "cao", imageLight: NaN })).toEqual(DEFAULT_LOOK);
    expect(cleanLook({ dim: 500, blur: 99, imageLight: -2 })).toMatchObject({ dim: 80, blur: 24, imageLight: 0 });
  });
  test("ảnh phải là data URL hợp lệ và đủ nhỏ, thiếu ảnh thì về nền của theme", () => {
    expect(cleanLook({ backdrop: "image", image: PHOTO })).toMatchObject({ backdrop: "image", image: PHOTO });
    for (const image of ["https://a.b/c.jpg", 'data:image/jpeg;base64,AA"); x', "data:image/svg+xml;base64,AAAA", PHOTO + "A".repeat(MAX_IMAGE_CHARS)])
      expect(cleanLook({ backdrop: "image", image })).toMatchObject({ backdrop: "theme", image: "" });
  });
  test("ảnh động chỉ giữ mã khi có hình tĩnh đi kèm, mã lạ thì bỏ", () => {
    expect(cleanLook({ backdrop: "image", image: PHOTO, animation: "mb1k2x" }).animation).toBe("mb1k2x");
    expect(cleanLook({ backdrop: "image", animation: "mb1k2x" }).animation).toBe("");
    for (const animation of ["", "../x", 'a"b', "A".repeat(9), "a".repeat(21), 5]) expect(cleanLook({ image: PHOTO, animation }).animation).toBe("");
  });
  test("giao diện lưu từ bản cũ vẫn mở được, màu khung timer cũ bị bỏ", () => {
    expect(cleanLook({ theme: "neon", digits: "#00FF00", screen: "#000000", body: "#112233" })).toEqual(look({ theme: "neon", digits: "#00FF00" }));
  });
  test("tên font không chen được mã CSS", () => {
    expect(cleanFontName('  Chữ  Đẹp "; } body { color: red')).toBe("Chữ Đẹp body color red");
    expect(cleanFontName("DS-Digital")).toBe("DS-Digital");
  });
  test("chữ tự đổi đen trắng cho đọc được trên nền", () => {
    expect(backdropInk(look({}))).toBe("");
    expect([backdropInk(look({ backdrop: "color", color: "#FFE680" })), backdropInk(look({ backdrop: "color", color: "#1F3A5F" }))]).toEqual([BLACK, WHITE]);
    const photo = look({ backdrop: "image", image: PHOTO, imageLight: 0.6, dim: 0 });
    expect([backdropInk(photo), backdropInk({ ...photo, dim: 60 }), backdropInk({ ...photo, text: "#00FF00" })]).toEqual([BLACK, WHITE, "#00FF00"]);
    expect([digitInk(look({})), digitInk(photo), digitInk({ ...photo, dim: 60, text: "#00FF00" }), digitInk({ ...photo, digits: "#FF0000" })]).toEqual(["", BLACK, WHITE, "#FF0000"]);
    expect([signalInks(look({})).go, signalInks(photo).go === signalInks({ ...photo, dim: 60 }).go]).toEqual(["", false]);
    expect([accentInk(look({})), accentInk(look({ accent: "#FFE500" })), accentInk(look({ accent: "#1457A8" }))]).toEqual(["", BLACK, WHITE]);
    expect([luminance(0, 0, 0), luminance(255, 255, 255)]).toEqual([0, expect.closeTo(1, 6)]);
  });
  test("viền quanh chữ luôn ngược sáng tối với chữ, viết màu kiểu nào cũng vậy", () => {
    for (const ink of ["#FFFFFF", "#ffffff", "#fafafa", "#FFE500"]) expect(glowAround(ink)).toContain("rgb(0 0 0");
    for (const ink of ["#12181B", "#000000", "#1a2b6d"]) expect(glowAround(ink)).toContain("rgb(255 255 255");
  });
  test("mọi kiểu chuyển màu có sẵn đều đọc được chữ ở cả hai đầu", () => {
    for (const [color, color2] of GRADIENTS) {
      const ink = lightOf(backdropInk(look({ backdrop: "gradient", color, color2 })));
      expect(Math.min(contrast(ink, lightOf(color)), contrast(ink, lightOf(color2)))).toBeGreaterThan(4.5);
      const { hold, go } = signalInks(look({ backdrop: "gradient", color, color2 }));
      for (const signal of [hold, go]) for (const end of [color, color2]) expect(contrast(lightOf(signal), lightOf(end))).toBeGreaterThan(2.4);
    }
  });
  test("lưu lại, có trong bản sao lưu, bản cũ không có phần này vẫn khôi phục được", () => {
    const kv = memory(), store = new DataStore(kv), mine = look({ theme: "ocean", backdrop: "gradient", color: "#ABCDEF", digitFont: "custom", fontName: "Impact" });
    new LookModel(store).replace(mine);
    expect(new DataStore(kv).data.look).toEqual(mine);
    expect(DataStore.parseBackup(store.exportBackup()).look).toEqual(mine);
    expect(DataStore.parseBackup('{"app":"cubetimer","version":2}').look).toEqual(DEFAULT_LOOK);
  });
  test("lựa chọn sáng tối của bản cũ được giữ, kể cả sau khi lưu cài đặt", () => {
    const kv = memory({ "cubetimer.settings": '{"theme":"light"}', "cubetimer.look": '{"backdrop":"color","color":"#112233"}' });
    const store = new DataStore(kv);
    expect(store.data.look).toMatchObject({ theme: "light", backdrop: "color", color: "#112233" });
    store.save("settings");
    expect(new DataStore(kv).data.look.theme).toBe("light");
  });
});
