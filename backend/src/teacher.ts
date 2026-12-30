/** Lệnh tạo tài khoản thầy cô, đặt lại mật khẩu và cho quyền quản trị, chạy ngay trên máy giữ dữ liệu. */
import { Auth, cleanUsername } from "./auth.ts";
import { command, connect } from "./connect.ts";
import { HttpError } from "./errors.ts";
import { openTerminal } from "./terminal.ts";

const { ask, close } = openTerminal();
async function askPassword(): Promise<string> {
  const first = await ask("Mật khẩu (ít nhất 8 ký tự, không hiện khi gõ): ", true);
  if (first !== await ask("Gõ lại mật khẩu: ", true)) throw new HttpError(400, "bad_request", "Hai lần gõ không giống nhau.");
  return first;
}

await command(async () => {
  const db = await connect(), auth = new Auth(db);
  try {
    if (process.argv[2] === "add") {
      const name = (await ask("Tên hiện trên web: ")).trim().slice(0, 60);
      if (!name) throw new HttpError(400, "bad_request", "Tên không được để trống.");
      const username = cleanUsername(await ask("Tên đăng nhập (chữ không dấu, số): "));
      await auth.addTeacher(name, username, await askPassword());
      console.log(`Đã tạo tài khoản thầy cô “${username}”.`);
    } else if (process.argv[2] === "password") {
      const username = cleanUsername(await ask("Tên đăng nhập cần đặt lại: "));
      await auth.setPassword(username, await askPassword());
      console.log(`Đã đổi mật khẩu của “${username}”. Mọi máy đang đăng nhập bằng tài khoản này đã bị đăng xuất.`);
    } else if (process.argv[2] === "admin" || process.argv[2] === "not-admin") {
      const admin = process.argv[2] === "admin";
      const username = cleanUsername(await ask(`Tên đăng nhập của thầy cô ${admin ? "sẽ làm" : "thôi làm"} quản trị: `));
      await auth.setAdmin(username, admin);
      console.log(admin ? `“${username}” giờ là quản trị viên, thấy mọi thầy cô và học sinh. Tải lại trang web để thấy mục Quản trị.`
        : `“${username}” giờ là thầy cô bình thường. Lớp và học sinh của tài khoản này vẫn giữ.`);
    } else {
      console.log("Dùng: npm run teacher:add, teacher:password, admin:add hoặc admin:remove");
    }
  } finally { await db.close(); }
}, (e) => e instanceof HttpError).finally(close);
