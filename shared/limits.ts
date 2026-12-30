/** Giới hạn của video nộp bài. Trình duyệt và máy chủ cùng dùng. */
/** Gemini nhận video gửi kèm yêu cầu tới 20 MB kể cả phần mã hoá base64, tức khoảng 14 MB video. */
export const MAX_VIDEO_BYTES = 14 * 1024 * 1024;
/** Lượt giải dài hơn thì video phải nén tới mức không còn nhìn rõ khối. */
export const MAX_SOLVE_MS = 4 * 60_000;
export const MIN_SOLVE_MS = 1000;
/** Số video mỗi học sinh được giữ cùng lúc. */
export const MAX_KEPT_VIDEOS = 30;
export const VIDEO_TYPE = "video/webm";
