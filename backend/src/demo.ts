/** Tài khoản thử cho `npm run demo`. Mật khẩu ở đây ai cũng đọc được, nên chỉ ghi vào cơ sở dữ liệu của bản chạy thử. */
import { Auth } from "./auth.ts";
import { ClassroomStore } from "./classroom.ts";
import { newId, type Db } from "./db.ts";
import { UserData } from "./userData.ts";

export const DEMO_ADMIN = { username: "quantri.demo", password: "thu-quan-tri", name: "Quản trị Demo" };
export const DEMO_TEACHER = { username: "thay.demo", password: "thu-timer-thay", name: "Thầy Demo" };
/** Em đầu đã đổi mật khẩu; em thứ hai còn dùng mật khẩu tạm để thử bước đổi mật khẩu. */
export const DEMO_STUDENT = { username: "an.demo", password: "thu-timer-an", name: "Nguyễn Văn An" };
export const DEMO_NEW_STUDENT = { username: "binh.demo", password: "tam-thoi-binh", name: "Trần Thị Bình" };

export async function addDemoAccounts(db: Db): Promise<void> {
  if (await db.get("SELECT 1 FROM users LIMIT 1")) return;
  const auth = new Auth(db), data = new UserData(db), classroom = new ClassroomStore(db, auth, data, Date.now);
  await auth.addTeacher(DEMO_ADMIN.name, DEMO_ADMIN.username, DEMO_ADMIN.password);
  await auth.setAdmin(DEMO_ADMIN.username, true);
  const teacher = await auth.addTeacher(DEMO_TEACHER.name, DEMO_TEACHER.username, DEMO_TEACHER.password);
  const { id: classId } = await classroom.addClass(teacher.id, { name: "Lớp thử" });
  for (const s of [DEMO_STUDENT, DEMO_NEW_STUDENT]) {
    await classroom.addStudent(teacher.id, { name: s.name, username: s.username, classId });
    await auth.setPassword(s.username, s.password);
  }
  await db.run("UPDATE users SET must_change_password = true WHERE username = $1", DEMO_NEW_STUDENT.username);
  const an = String((await db.get("SELECT id FROM users WHERE username = $1", DEMO_STUDENT.username))?.id);
  await classroom.allowAi(teacher.id, an, true, teacher.id); // để thử được AI giả ngay; em thứ hai thì chưa được xác nhận
  await classroom.addHomework(teacher.id, classId, { title: "Giải 12 lượt", note: "Nhớ quan sát trước khi giải.", solveCount: 12, dueAt: Date.now() + 5 * 86_400_000 });
  const start = Date.now() - 3 * 86_400_000;
  await data.push(an, 0, {
    current: "demo", sessions: [{ id: "demo", name: "3x3", position: 0 }], removedSessions: [], removedSolves: [], algs: {}, status: {}, custom: [], removedCustom: [],
    solves: Array.from({ length: 25 }, (_, i) => ({
      id: newId(), session: "demo", ms: 21000 + Math.round(6000 * Math.sin(i * 1.7)) - i * 60, penalty: i === 7 ? 2 as const : i === 15 ? -1 as const : 0 as const,
      scramble: "R U R' U'", at: start + i * 90_000,
    })),
  });
}
