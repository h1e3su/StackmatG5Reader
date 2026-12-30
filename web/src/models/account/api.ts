/** Kiểu dữ liệu đi lại giữa trình duyệt và máy chủ. Cả hai bên cùng dùng, chỉ có kiểu, không có mã chạy. */
import type { Alg, AppData, CfopData, CustomCase, LearnStatus, SessionData, Settings, Solve } from "../types";

export type Role = "teacher" | "student";
export interface User {
  id: string;
  role: Role;
  /** Quản trị là thầy cô có thêm quyền: thấy và làm được việc của mọi thầy cô. */
  admin: boolean;
  username: string;
  name: string;
  /** Đang dùng mật khẩu tạm; máy chủ từ chối mọi việc khác cho tới khi đổi. */
  mustChangePassword: boolean;
}
export interface ErrorBody {
  /** Mã để máy đọc. */
  error: string;
  /** Câu tiếng Việt để hiện cho người dùng. */
  message: string;
  /** Số giây phải chờ, khi thử sai quá nhiều. */
  retryAfter?: number;
}

// ---------- Đồng bộ ----------
/** Phần dữ liệu đi theo tài khoản. Giao diện (look) ở lại trên máy vì có thể chứa ảnh riêng. */
export type AccountData = Pick<AppData, "settings" | "sessions" | "cfop">;
export interface Snapshot {
  settings: Settings | null;
  sessions: SessionData;
  cfop: CfopData;
}
/** Những dòng đã đổi kể từ lần đồng bộ trước. Gửi lại nhiều lần vẫn ra cùng kết quả. */
export interface Changes {
  settings?: Settings;
  current?: string;
  sessions: { id: string; name: string; position: number }[];
  removedSessions: string[];
  solves: (Solve & { session: string })[];
  removedSolves: string[];
  /** Toàn bộ công thức của hình, đúng thứ tự; rỗng là hình không còn công thức. */
  algs: Record<string, Alg[]>;
  /** "new" là bỏ trạng thái. */
  status: Record<string, LearnStatus>;
  custom: (CustomCase & { position: number })[];
  removedCustom: string[];
}
export interface Pulled {
  rev: number;
  /** null: không có gì mới so với rev trình duyệt đang có. */
  data: Snapshot | null;
}
export interface Pushed {
  rev: number;
  /** Máy khác đã ghi trước đó, cần tải lại. */
  stale: boolean;
}

// ---------- Lớp học ----------
export interface HomeworkAlg {
  caseId: string;
  caseName: string;
  alg: string;
}
export interface NewHomework {
  title: string;
  note: string;
  dueAt: number | null;
  /** Đúng một trong hai: danh sách công thức, hoặc số lượt phải giải. */
  algs?: HomeworkAlg[];
  solveCount?: number;
}
export interface Homework {
  id: string;
  classId: string;
  className: string;
  kind: "algs" | "solves";
  title: string;
  note: string;
  dueAt: number | null;
  createdAt: number;
  algs: HomeworkAlg[];
  /** Số hình phải thuộc, hoặc số lượt phải giải. */
  total: number;
  /** Đã xong bao nhiêu, theo id học sinh. Học sinh chỉ nhận được dòng của mình. */
  done: Record<string, number>;
}
export interface ClassInfo {
  id: string;
  name: string;
  studentIds: string[];
}
export interface StudentInfo {
  id: string;
  teacherId: string;
  name: string;
  username: string;
  mustChangePassword: boolean;
  resetRequestedAt: number | null;
  solves: number;
  lastSolveAt: number | null;
}
/** Mọi thứ một thầy thấy ở trang lớp học. */
export interface Classroom {
  teacher: { id: string; name: string };
  classes: ClassInfo[];
  students: StudentInfo[];
  homework: Homework[];
}
/** Mật khẩu tạm chỉ xuất hiện đúng một lần, trong câu trả lời này. */
export interface NewPassword {
  userId: string;
  name: string;
  username: string;
  password: string;
}
export interface StudentResults {
  student: Pick<StudentInfo, "id" | "name" | "username">;
  sessions: SessionData;
  learning: number;
  done: number;
}

// ---------- Quản trị ----------
export interface TeacherInfo {
  id: string;
  name: string;
  username: string;
  admin: boolean;
  mustChangePassword: boolean;
  resetRequestedAt: number | null;
  classes: number;
  students: number;
}
export interface AdminOverview {
  teachers: TeacherInfo[];
  /** Học sinh của mọi thầy cô. */
  students: StudentInfo[];
}
