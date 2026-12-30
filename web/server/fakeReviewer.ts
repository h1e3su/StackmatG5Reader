/** AI giả cho `npm run demo` và cho bài kiểm tra: không gửi gì ra ngoài, chỉ ghép câu mẫu với số đo. */
import type { Reviewer, Verdict } from "./reviewer.ts";

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} giây`;
/** @param delay chờ chừng này (ms) cho giống thật */
export const fakeReviewer = (delay = 2500): Reviewer => ({
  name: "AI giả (chạy thử)",
  fake: true,
  ready: () => true,
  async review({ measures: m }): Promise<Verdict> {
    await new Promise((done) => setTimeout(done, delay));
    const longest = [...m.pauses ?? []].sort((a, b) => b.length - a.length)[0];
    return {
      feedback: {
        summary: `Đây là câu mẫu của AI giả, không ai xem video này. Lượt giải dài ${seconds(m.total)}.`,
        stages: {
          cross: m.cross === null ? "" : `Câu mẫu: cross mất ${seconds(m.cross)}.`,
          f2l: m.cross === null || m.f2l === null ? "" : `Câu mẫu: F2L mất ${seconds(m.f2l - m.cross)}.`,
          oll: m.f2l === null || m.oll === null ? "" : `Câu mẫu: OLL mất ${seconds(m.oll - m.f2l)}.`,
          pll: m.oll === null ? "" : `Câu mẫu: PLL mất ${seconds(m.total - m.oll)}.`,
        },
        pauses: longest ? `Câu mẫu: chỗ dừng lâu nhất ở giây ${(longest.at / 1000).toFixed(1)}, dài ${seconds(longest.length)}.` : "",
        moves: m.moves === null ? "" : `Câu mẫu: ${m.moves} bước.`,
        good: ["Câu mẫu về điều làm tốt."],
        improve: ["Câu mẫu về điều nên sửa."],
        practice: ["Câu mẫu về bài luyện thứ nhất.", "Câu mẫu về bài luyện thứ hai."],
      },
    };
  },
});
