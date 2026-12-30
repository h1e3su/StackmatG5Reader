/** Lệnh `npm run db:setup`: tạo vai trò và cơ sở dữ liệu riêng cho web trong PostgreSQL có sẵn trên máy. */
import { existsSync } from "node:fs";
import { command, connect, explain, placeOf, readDbUrl, SetupError, writeDbUrl } from "./connect.ts";
import { createDatabases } from "./createDatabases.ts";
import { HttpError } from "./errors.ts";
import { DB_URL_PATH, OLD_DB_PATH } from "./paths.ts";
import { openTerminal } from "./terminal.ts";

const { ask, close } = openTerminal();
const { PGHOST: host = "localhost", PGPORT: port = "5432", PGUSER: user = "postgres" } = process.env;

await command(async () => {
  const known = readDbUrl();
  if (known) {
    const problem = await connect().then((db) => db.close(), (e: unknown) => { if (e instanceof SetupError) return e.message; throw e; });
    if (!problem) {
      console.log(`Đã có sẵn và dùng được: ${placeOf(known)}.`);
      return;
    }
    if (process.env.DATABASE_URL) throw new SetupError(`${problem}\nĐịa chỉ này lấy từ biến môi trường DATABASE_URL. Hãy sửa hoặc bỏ biến đó.`);
    console.log(`${problem}\nTạo lại địa chỉ mới.`);
  }
  console.log(`Lệnh này tạo trong PostgreSQL ở ${host}:${port} một vai trò “cubetimer” và hai cơ sở dữ liệu “cubetimer”, “cubetimer_demo”. Không đụng tới cơ sở dữ liệu khác.`);
  const password = await ask(`Mật khẩu của “${user}”, đặt lúc cài PostgreSQL (không hiện khi gõ, không được lưu lại): `, true);
  const admin = new URL(`postgres://${host.includes(":") ? `[${host}]` : host}:${port}/postgres`);
  admin.username = user;
  admin.password = encodeURIComponent(password);
  let url: string;
  try {
    url = await createDatabases(admin.href, async () =>
      /^(c|có|co|y|yes)$/i.test((await ask("Vai trò “cubetimer” đã có từ trước. Đặt mật khẩu mới cho nó? Nơi khác đang dùng mật khẩu cũ sẽ không vào được nữa (có/không): ")).trim()));
  } catch (e) {
    const why = explain(e, admin.href);
    throw why ? new SetupError(why) : e;
  }
  writeDbUrl(url);
  console.log(`Xong. Địa chỉ kèm mật khẩu ngẫu nhiên nằm ở ${DB_URL_PATH}, không vào git.`);
  if (existsSync(OLD_DB_PATH)) console.log(`Có dữ liệu của bản cũ ở ${OLD_DB_PATH}. Chuyển sang bằng: npm run db:import`);
}, (e) => e instanceof HttpError).finally(close);
