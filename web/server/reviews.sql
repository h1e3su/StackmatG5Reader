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
