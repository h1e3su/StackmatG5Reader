/** Hỏi đáp ở cửa sổ dòng lệnh. */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { badRequest } from "./errors.ts";

export interface Terminal {
  /** @param secret không in ký tự đang gõ */
  ask(question: string, secret?: boolean): Promise<string>;
  close(): void;
}
export function openTerminal(): Terminal {
  let hidden = false, closed = false;
  const screen = new Writable({ write(chunk, _, done) { if (!hidden) process.stdout.write(chunk); done(); } });
  const terminal = createInterface({ input: process.stdin, output: screen, terminal: process.stdin.isTTY });
  terminal.on("SIGINT", () => process.exit(130));
  terminal.on("close", () => { closed = true; });
  /** Giữ lại cả những dòng gõ trước khi kịp hỏi. */
  const lines = terminal[Symbol.asyncIterator]();
  return {
    async ask(question, secret = false) {
      // Đầu vào nối từ lệnh khác có thể hết trước khi kịp hỏi; những dòng đã nhận vẫn còn trong `lines`.
      if (closed) process.stdout.write(question);
      else { terminal.setPrompt(question); terminal.prompt(); }
      hidden = secret;
      const { value, done } = await lines.next() as IteratorResult<string>;
      if (hidden) process.stdout.write("\n");
      hidden = false;
      if (done) throw badRequest("Đã huỷ, chưa thay đổi gì.");
      return value;
    },
    close: () => terminal.close(),
  };
}
