import type { CfopCase, Verdict } from "../models/CfopModel";
import { esc } from "./html";

export function verdictHtml(v: Verdict, target: CfopCase): string {
  const line = (kind: string, text: string): string => `<p class="verdict ${kind}">${esc(text)}</p>`;
  switch (v.kind) {
    case "ok": return line("ok", "Giải đúng hình này");
    case "turn": return line("turn", `Làm ${v.before} trước rồi mới vào công thức`);
    case "error": return line("bad", v.message);
    case "wrong": return line("bad", v.other
      ? `Đây là công thức của ${v.other.name}, không phải ${target.name}`
      : "Không giải được hình này");
  }
}
export const noteHtml = (kind: "ok" | "turn" | "bad", text: string): string => `<p class="verdict ${kind}">${esc(text)}</p>`;
