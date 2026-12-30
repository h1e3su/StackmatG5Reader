/** Lệnh nhập hoặc xoá khoá Gemini, chạy ngay trên máy chủ: npm run ai:key, npm run ai:key:remove. */
import { readKey, removeKey, writeKey } from "./aiKey.ts";
import { badRequest, HttpError } from "./errors.ts";
import { DEFAULT_MODEL, Gemini } from "./gemini.ts";
import { KEY_PATH } from "./paths.ts";
import { ReviewerError } from "./reviewer.ts";
import { openTerminal } from "./terminal.ts";

const { ask, close } = openTerminal();
const yes = async (question: string): Promise<boolean> => /^(c|có|co|y|yes)$/i.test((await ask(`${question} (có/không): `)).trim());
try {
  if (process.argv[2] === "remove") {
    removeKey();
    console.log(`Đã xoá khoá trong ${KEY_PATH}.${process.env.GEMINI_API_KEY ? " Biến môi trường GEMINI_API_KEY vẫn còn, hãy bỏ cả biến đó." : ""}`);
  } else {
    console.log(`Khoá Gemini lấy ở https://aistudio.google.com/api-keys. Khoá được ghi vào ${KEY_PATH}, không vào git và không gửi về trình duyệt.

Hai điều trong điều khoản của Gemini API cần đúng trước khi dùng:
1. Dự án Google của khoá phải bật thanh toán. Ở gói miễn phí, người của Google có thể xem video và dùng nó để cải thiện sản phẩm.
2. Gemini API không dành cho người dưới 18 tuổi, và không được dùng trong trang web mà người dưới 18 tuổi có thể vào.
   Web này chỉ gửi video của học sinh đã được thầy cô xác nhận đủ 18 tuổi.
`);
    if (!await yes("Dự án của khoá này đã bật thanh toán chưa?")) throw badRequest("Chưa lưu khoá. Hãy bật thanh toán cho dự án ở Google AI Studio rồi chạy lại lệnh này.");
    if (!await yes("Bạn đã đọc hai điều trên và sẽ chỉ bật AI cho học sinh đủ 18 tuổi?")) throw badRequest("Chưa lưu khoá.");
    const key = (await ask("Dán khoá rồi nhấn Enter (không hiện khi gõ): ", true)).trim();
    if (!/^[\w.-]{20,200}$/.test(key)) throw badRequest("Đây không giống một khoá Gemini. Chưa lưu gì.");
    console.log("Đang thử khoá bằng một câu hỏi ngắn, không gửi dữ liệu của ai…");
    await new Gemini({ key: () => key, model: process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL }).check();
    writeKey(key);
    console.log(`Khoá dùng được, đã lưu. Máy chủ đang chạy sẽ tự nhận.${readKey() === key ? "" : " Nhưng biến môi trường GEMINI_API_KEY đang có một khoá khác và được ưu tiên hơn."}`);
  }
} catch (e) {
  if (!(e instanceof HttpError || e instanceof ReviewerError)) throw e;
  console.error(e.message);
  process.exitCode = 1;
} finally {
  close();
}
