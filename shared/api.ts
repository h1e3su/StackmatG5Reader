/** Kiểu dữ liệu đi lại giữa giao diện và máy chủ. Cả hai bên cùng dùng, chỉ có kiểu, không có mã chạy. */
import type { Alg, CfopData, CustomCase, LearnStatus, SessionData, Settings, Solve } from "./types.ts";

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
export interface AccountData {
  settings: Settings;
  sessions: SessionData;
  cfop: CfopData;
}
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
  /** Thầy cô đã xác nhận em này đủ 18 tuổi, nên video của em được gửi cho AI nếu em đồng ý. */
  aiAllowed: boolean;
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

// ---------- Nhận xét bài giải qua video ----------
/** web: web tự đọc từ video. student: học sinh đánh dấu trên video. */
export type MeasuredBy = "web" | "student";
export interface Pause {
  /** Dừng tay từ lúc nào, tính từ lúc bắt đầu giải (ms). */
  at: number;
  length: number;
}
/** Số đo của một lượt giải. Mọi thời gian là mili giây tính từ lúc bắt đầu giải; null là không đo được. */
export interface SolveMeasures {
  /** Cả lượt giải, cũng là độ dài của video đã nộp. */
  total: number;
  /** Lúc xong cross, F2L và OLL. */
  cross: number | null;
  f2l: number | null;
  oll: number | null;
  stagesBy: MeasuredBy | null;
  pauses: Pause[] | null;
  /** moves: khoảng trống giữa hai bước đã nhận ra. motion: hình gần như đứng yên, chỉ là ước lượng. */
  pausesBy: "moves" | "motion" | null;
  /** Ba số này chỉ có khi web bám được khối từ đầu tới cuối. */
  moves: number | null;
  /** Số bước xoay đi rồi xoay ngược lại ngay. */
  wasted: number | null;
  /** Số lần xoay cả khối trong tay. */
  rotations: number | null;
}
export interface Feedback {
  summary: string;
  stages: { cross: string; f2l: string; oll: string; pll: string };
  pauses: string;
  moves: string;
  good: string[];
  improve: string[];
  practice: string[];
}
export interface NewReview {
  measures: SolveMeasures;
  scramble: string;
  note: string;
  /** Học sinh đồng ý gửi video này cho AI. */
  consent: boolean;
}
/** upload: chưa gửi xong video. asking: đang chờ AI. manual: không nhờ AI, chờ thầy cô. */
export type ReviewStatus = "upload" | "asking" | "done" | "failed" | "manual";
export interface Review {
  id: string;
  studentId: string;
  studentName: string;
  createdAt: number;
  scramble: string;
  note: string;
  measures: SolveMeasures;
  consent: boolean;
  /** Cỡ video tính bằng byte; null là video đã bị xoá. */
  videoSize: number | null;
  status: ReviewStatus;
  /** Vì sao AI chưa nhận xét được, để hiện cho người dùng. */
  problem: string;
  /** Bản đang có hiệu lực: bản thầy cô sửa nếu có, không thì bản của AI. */
  feedback: Feedback | null;
  /** AI nào đã viết; rỗng là AI chưa viết gì. */
  aiName: string;
  /** Thầy cô đã sửa hoặc tự viết. */
  editedBy: string;
  editedAt: number | null;
  /** Bản gốc của AI khi thầy cô đã sửa. Chỉ thầy cô nhận được. */
  aiFeedback?: Feedback;
}
export interface ReviewList {
  ai: {
    /** Tên để hiện, ví dụ "Google Gemini". */
    name: string;
    /** AI giả của bản chạy thử: không gửi gì ra ngoài. */
    fake: boolean;
    /** Máy chủ đã có khoá. */
    ready: boolean;
    /** Học sinh: thầy cô đã cho dùng chưa. Thầy cô: luôn là true. */
    allowed: boolean;
    /** Số lần còn được nhờ trong 24 giờ. Thầy cô nhận được null. */
    left: number | null;
  };
  reviews: Review[];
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
