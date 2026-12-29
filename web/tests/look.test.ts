import { describe, expect, test } from "vitest";
import { DataStore } from "../src/models/DataStore";
import { cleanFontName, cleanLook, DEFAULT_LOOK, digitInk, luminance, MAX_IMAGE_CHARS, stageInk } from "../src/models/look";
import { LookModel } from "../src/models/LookModel";
import type { Look } from "../src/models/types";

const BLACK = "#12181B", WHITE = "#FFFFFF", PHOTO = "data:image/jpeg;base64,AAAA";
const look = (patch: Partial<Look>): Look => ({ ...DEFAULT_LOOK, ...patch });

describe("giao diện timer", () => {
  test("dữ liệu lạ trở về mặc định", () => {
    expect(cleanLook({})).toEqual(DEFAULT_LOOK);
    expect(cleanLook({ backdrop: "x", color: "red", digitFont: 3, digits: "#12", dim: "cao", imageLight: NaN })).toEqual(DEFAULT_LOOK);
    expect(cleanLook({ dim: 500, imageLight: -2 })).toMatchObject({ dim: 80, imageLight: 0 });
  });
  test("ảnh phải là data URL hợp lệ và đủ nhỏ, thiếu ảnh thì về nền mặc định", () => {
    expect(cleanLook({ backdrop: "image", image: PHOTO })).toMatchObject({ backdrop: "image", image: PHOTO });
    for (const image of ["https://a.b/c.jpg", 'data:image/jpeg;base64,AA"); x', "data:image/svg+xml;base64,AAAA", PHOTO + "A".repeat(MAX_IMAGE_CHARS)])
      expect(cleanLook({ backdrop: "image", image })).toMatchObject({ backdrop: "theme", image: "" });
  });
  test("tên font không chen được mã CSS", () => {
    expect(cleanFontName('  Chữ  Đẹp "; } body { color: red')).toBe("Chữ Đẹp body color red");
    expect(cleanFontName("DS-Digital")).toBe("DS-Digital");
  });
  test("chữ tự đổi đen trắng cho đọc được trên nền", () => {
    expect(stageInk(look({}))).toBe("");
    expect([stageInk(look({ backdrop: "color", color: "#FFE680" })), stageInk(look({ backdrop: "color", color: "#1F3A5F" }))]).toEqual([BLACK, WHITE]);
    const photo = look({ backdrop: "image", image: PHOTO, imageLight: 0.6, dim: 0 });
    expect([stageInk(photo), stageInk({ ...photo, dim: 60 }), stageInk({ ...photo, text: "#00FF00" })]).toEqual([BLACK, WHITE, "#00FF00"]);
    expect([digitInk(look({})), digitInk(look({ screen: "#000000" })), digitInk(look({ screen: "#000000", digits: "#FF0000" }))]).toEqual(["", WHITE, "#FF0000"]);
    expect([luminance(0, 0, 0), luminance(255, 255, 255)]).toEqual([0, expect.closeTo(1, 6)]);
  });
  test("lưu lại, có trong bản sao lưu, bản cũ không có phần này vẫn khôi phục được", () => {
    const all: Record<string, string> = {};
    const kv = { getItem: (k: string) => all[k] ?? null, setItem: (k: string, v: string) => { all[k] = v; } };
    const store = new DataStore(kv), mine = look({ backdrop: "color", color: "#ABCDEF", digitFont: "custom", fontName: "Impact" });
    new LookModel(store).replace(mine);
    expect(new DataStore(kv).data.look).toEqual(mine);
    expect(DataStore.parseBackup(store.exportBackup()).look).toEqual(mine);
    expect(DataStore.parseBackup('{"app":"cubetimer","version":2}').look).toEqual(DEFAULT_LOOK);
  });
});
