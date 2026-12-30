-- Bảng của bản cũ (SQLite, phiên bản 3), chỉ để kiểm tra việc chuyển dữ liệu. Đừng sửa.
-- Cơ sở dữ liệu của Cube Timer (SQLite), phiên bản 1. Giải thích và sơ đồ: DATABASE.md.
-- Các phiên bản sau (ví dụ cột users.is_admin) nằm trong MIGRATIONS ở db.ts.
-- Mọi thời điểm là mili giây kể từ 1970 (giống Date.now()), mọi thời gian giải là mili giây.
-- Muốn sửa bảng khi đã có dữ liệu thật: thêm bước mới vào MIGRATIONS trong db.ts, đừng sửa file này.

-- ---------- Tài khoản ----------
CREATE TABLE users (
  id                   TEXT PRIMARY KEY,
  role                 TEXT NOT NULL CHECK (role IN ('teacher', 'student')),
  -- Thầy quản lý học sinh này. Chỉ thầy này được xem, đặt lại mật khẩu và xếp lớp.
  teacher_id           TEXT REFERENCES users (id) ON DELETE RESTRICT,
  username             TEXT NOT NULL UNIQUE CHECK (username = lower(username) AND length(username) BETWEEN 3 AND 30),
  name                 TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  -- scrypt$<log2 N>$<r>$<p>$<muối>$<khoá>. Không bao giờ có mật khẩu gốc.
  password_hash        TEXT NOT NULL,
  -- 1: đang dùng mật khẩu tạm, phải đổi trước khi làm việc khác.
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
  -- Lúc học sinh báo quên mật khẩu; rỗng khi không có gì chờ thầy.
  reset_requested_at   INTEGER,
  created_at           INTEGER NOT NULL,
  CHECK ((role = 'student') = (teacher_id IS NOT NULL)),
  UNIQUE (id, teacher_id)
) STRICT;
CREATE INDEX users_by_teacher ON users (teacher_id, name);

-- Một dòng cho mỗi trình duyệt đang đăng nhập. Chỉ giữ mã băm của khoá nằm trong cookie.
CREATE TABLE logins (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- 1: "nhớ đăng nhập", cookie còn sau khi đóng trình duyệt.
  remember   INTEGER NOT NULL CHECK (remember IN (0, 1)),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX logins_by_user ON logins (user_id);
CREATE INDEX logins_by_expiry ON logins (expires_at);

-- Đếm số lần thử để chặn dò mật khẩu. Khoá là tên đăng nhập, địa chỉ máy, hoặc cả hai.
CREATE TABLE login_attempts (
  key           TEXT PRIMARY KEY,
  count         INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL DEFAULT 0,
  updated_at    INTEGER NOT NULL
) STRICT;

-- ---------- Dữ liệu của từng người ----------
-- Khoá luôn bắt đầu bằng user_id: id do trình duyệt đặt, chỉ cần khác nhau trong một tài khoản.
CREATE TABLE user_data (
  user_id         TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  -- Tăng một sau mỗi lần ghi, để trình duyệt biết máy khác vừa thay đổi.
  rev             INTEGER NOT NULL DEFAULT 0,
  -- Cài đặt chỉ được đọc và ghi nguyên khối nên để JSON.
  settings        TEXT CHECK (settings IS NULL OR json_valid(settings)),
  current_session TEXT
) STRICT;

CREATE TABLE solve_sessions (
  user_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  id       TEXT NOT NULL,
  name     TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT;

CREATE TABLE solves (
  user_id    TEXT NOT NULL,
  id         TEXT NOT NULL,
  session_id TEXT NOT NULL,
  -- Thời gian đo được, chưa cộng phạt.
  ms         INTEGER NOT NULL CHECK (ms >= 0),
  penalty    INTEGER NOT NULL CHECK (penalty IN (0, 2, -1)),
  scramble   TEXT NOT NULL,
  solved_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, session_id) REFERENCES solve_sessions (user_id, id) ON DELETE CASCADE
) STRICT;
CREATE INDEX solves_by_session ON solves (user_id, session_id, solved_at);
-- Đếm lượt giải trong hạn của bài tập, và lượt giải gần nhất.
CREATE INDEX solves_by_time ON solves (user_id, solved_at);

-- position 0 là công thức chính của hình.
CREATE TABLE algs (
  user_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  case_id  TEXT NOT NULL,
  position INTEGER NOT NULL,
  id       TEXT NOT NULL,
  alg      TEXT NOT NULL,
  note     TEXT NOT NULL,
  PRIMARY KEY (user_id, case_id, position)
) STRICT;

-- Không có dòng nghĩa là "chưa học".
CREATE TABLE case_status (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  case_id TEXT NOT NULL,
  status  TEXT NOT NULL CHECK (status IN ('learning', 'done')),
  PRIMARY KEY (user_id, case_id)
) STRICT;

CREATE TABLE custom_cases (
  user_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  id       TEXT NOT NULL,
  name     TEXT NOT NULL,
  -- Nghịch đảo của công thức này tạo ra hình.
  base     TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT;

-- ---------- Lớp và bài tập ----------
CREATE TABLE classes (
  id         TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  created_at INTEGER NOT NULL,
  UNIQUE (id, teacher_id)
) STRICT;
CREATE INDEX classes_by_teacher ON classes (teacher_id, created_at);

-- Hai khoá ngoại cùng mang teacher_id: học sinh của thầy này không thể nằm trong lớp của thầy khác.
CREATE TABLE class_members (
  class_id   TEXT NOT NULL,
  student_id TEXT NOT NULL,
  teacher_id TEXT NOT NULL,
  joined_at  INTEGER NOT NULL,
  PRIMARY KEY (class_id, student_id),
  FOREIGN KEY (class_id, teacher_id) REFERENCES classes (id, teacher_id) ON DELETE CASCADE,
  FOREIGN KEY (student_id, teacher_id) REFERENCES users (id, teacher_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX members_by_student ON class_members (student_id);

-- kind 'algs': học thuộc các hình trong homework_algs. kind 'solves': giải đủ solve_count lượt.
-- Tiến độ không lưu ở đây, mà tính từ case_status và solves của từng em.
CREATE TABLE homework (
  id          TEXT PRIMARY KEY,
  class_id    TEXT NOT NULL REFERENCES classes (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('algs', 'solves')),
  title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  note        TEXT NOT NULL,
  solve_count INTEGER CHECK (solve_count BETWEEN 1 AND 1000),
  due_at      INTEGER,
  created_at  INTEGER NOT NULL,
  CHECK ((kind = 'solves') = (solve_count IS NOT NULL))
) STRICT;
CREATE INDEX homework_by_class ON homework (class_id, created_at);

CREATE TABLE homework_algs (
  homework_id TEXT NOT NULL REFERENCES homework (id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  case_id     TEXT NOT NULL,
  case_name   TEXT NOT NULL,
  alg         TEXT NOT NULL,
  PRIMARY KEY (homework_id, position)
) STRICT;
ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin = 0 OR (is_admin = 1 AND role = 'teacher'));
-- Phiên bản 3: nhận xét bài giải qua video. Giải thích: DATABASE.md.
-- Video không nằm trong cơ sở dữ liệu mà là file <id>.webm trong thư mục videos cạnh file .db.

-- Lúc thầy cô xác nhận học sinh này đủ 18 tuổi. Rỗng thì không video nào của em được gửi cho AI:
-- điều khoản của Gemini API không cho dùng với người dưới 18 tuổi.
ALTER TABLE users ADD COLUMN adult_confirmed_at INTEGER CHECK (adult_confirmed_at IS NULL OR role = 'student');
ALTER TABLE users ADD COLUMN adult_confirmed_by TEXT REFERENCES users (id) ON DELETE SET NULL;

CREATE TABLE reviews (
  id         TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  scramble   TEXT NOT NULL,
  note       TEXT NOT NULL,
  -- Số đo và nhận xét chỉ được đọc và ghi nguyên khối nên để JSON. Dạng của chúng: SolveMeasures và Feedback trong api.ts.
  measures   TEXT NOT NULL CHECK (json_valid(measures)),
  -- 1: học sinh đồng ý gửi video này cho AI.
  consent    INTEGER NOT NULL CHECK (consent IN (0, 1)),
  -- Số byte của video; rỗng khi chưa gửi xong hoặc video đã bị xoá.
  video_size INTEGER CHECK (video_size > 0),
  status     TEXT NOT NULL CHECK (status IN ('upload', 'asking', 'done', 'failed', 'manual')),
  -- Câu báo lỗi khi status là 'failed'.
  problem    TEXT NOT NULL DEFAULT '',
  -- Bản của AI được giữ nguyên khi thầy cô sửa, để còn quay lại được.
  ai         TEXT CHECK (ai IS NULL OR json_valid(ai)),
  ai_name    TEXT NOT NULL DEFAULT '',
  edited     TEXT CHECK (edited IS NULL OR json_valid(edited)),
  edited_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
  edited_at  INTEGER,
  CHECK (status <> 'done' OR ai IS NOT NULL)
) STRICT;
CREATE INDEX reviews_by_student ON reviews (student_id, created_at);

-- Một dòng cho mỗi lần gửi video cho AI, để giới hạn số lần. Tách khỏi reviews vì xoá bài không được trả lại lượt.
CREATE TABLE ai_requests (
  student_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  asked_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX ai_requests_by_time ON ai_requests (asked_at);
