# Cơ sở dữ liệu của Cube Timer

PostgreSQL (đã thử với bản 18), nối bằng thư viện `pg`. File tạo bảng: [src/schema.sql](src/schema.sql). Địa chỉ nối tới nằm ở `data/postgres.url` hoặc biến môi trường `DATABASE_URL` (được ưu tiên hơn); trong đó có mật khẩu nên không đưa lên GitHub.

`npm run db:setup` tạo vai trò `cubetimer`, không phải quản trị và chỉ sở hữu hai cơ sở dữ liệu của web. Muốn tự tạo thì chỉ cần một cơ sở dữ liệu UTF-8 trống mà vai trò đó sở hữu, rồi ghi địa chỉ vào `data/postgres.url`. Bảng được tạo ở lần khởi động đầu tiên. `npm run demo` dùng cơ sở dữ liệu cùng tên thêm `_demo`.

## Sơ đồ bảng

```mermaid
erDiagram
  users ||--o{ users : "thầy quản lý học sinh (teacher_id)"
  users ||--o{ logins : "đang đăng nhập ở"
  users ||--o| user_data : "cài đặt"
  users ||--o{ solve_sessions : "phiên bấm giờ"
  solve_sessions ||--o{ solves : "lượt giải"
  users ||--o{ algs : "công thức"
  users ||--o{ case_status : "đang học, đã thuộc"
  users ||--o{ custom_cases : "hình riêng"
  users ||--o{ classes : "thầy mở lớp"
  classes ||--o{ class_members : "gồm"
  users ||--o{ class_members : "học sinh ở lớp"
  classes ||--o{ homework : "bài đã giao"
  homework ||--o{ homework_algs : "công thức phải học"
  users ||--o{ reviews : "nộp video bài giải"
  users ||--o{ ai_requests : "lượt nhờ AI"
```

| Bảng | Khoá chính | Giữ gì |
|---|---|---|
| `users` | `id` | Thầy và học sinh. `username` duy nhất. Học sinh luôn có `teacher_id`, thầy thì không. `is_admin` là thầy cô kiêm quản trị. `adult_confirmed_at`, `adult_confirmed_by`: lúc nào và ai xác nhận học sinh đủ 18 tuổi |
| `logins` | `token_hash` | Mỗi trình duyệt đang đăng nhập một dòng, có hạn |
| `login_attempts` | `key` | Đếm lần thử sai để chặn dò mật khẩu |
| `user_data` | `user_id` | Cài đặt (JSON), phiên đang chọn, số phiên bản `rev` |
| `solve_sessions` | `user_id, id` | Tên và thứ tự các phiên bấm giờ |
| `solves` | `user_id, id` | Thời gian, phạt, scramble, lúc giải |
| `algs` | `user_id, case_id, position` | Công thức của từng hình, vị trí 0 là công thức chính |
| `case_status` | `user_id, case_id` | Đang học hoặc đã thuộc |
| `custom_cases` | `user_id, id` | Hình riêng |
| `classes` | `id` | Lớp của một thầy |
| `class_members` | `class_id, student_id` | Học sinh nào ở lớp nào; một em ở được nhiều lớp |
| `homework` | `id` | Bài giao cho lớp: học công thức, hoặc giải đủ số lượt; hạn |
| `homework_algs` | `homework_id, position` | Hình và công thức của bài |
| `reviews` | `id` | Bài nộp bằng video: số đo, đồng ý gửi cho AI hay không, tình trạng, bản của AI và bản thầy cô sửa |
| `ai_requests` | (không có) | Mỗi lần nhờ AI một dòng, giữ 24 giờ để giới hạn số lần |

- Id của phiên, lượt giải và công thức do trình duyệt đặt, vì bấm giờ được cả khi mất mạng. Vì vậy khoá luôn có `user_id` đứng đầu: trùng id giữa hai người không đụng nhau.
- Thời điểm và thời gian là số mili giây (`BIGINT`). Cột `seq` giữ thứ tự ghi vào, để những dòng cùng thời điểm luôn hiện theo một thứ tự.
- Cài đặt, số đo và nhận xét là `JSON` chứ không phải `JSONB`, vì `JSONB` đảo thứ tự các khoá mà trình duyệt so cả thứ tự.
- Tiến độ bài tập không lưu mà tính từ `solves` và `case_status`, nên không bao giờ lệch với kết quả thật.
- Xoá lớp thì mất bài tập của lớp, còn tài khoản và kết quả của học sinh thì giữ. Không xoá được thầy khi còn học sinh.

| Chỉ mục | Dùng khi |
|---|---|
| `users_by_teacher` | Thầy mở danh sách học sinh |
| `solves_by_session` | Mở các phiên của một người |
| `solves_by_time` | Đếm lượt giải trong hạn bài tập, lượt gần nhất |
| `classes_by_teacher`, `members_by_student`, `homework_by_class` | Mở trang lớp học và trang bài tập |
| `logins_by_user`, `logins_by_expiry` | Đăng xuất mọi máy, dọn phiên hết hạn |
| `reviews_by_student` | Mở trang video của học sinh và của thầy |
| `ai_requests_by_time` | Đếm lượt nhờ AI trong 24 giờ, xoá dòng cũ |

## Nhiều yêu cầu cùng lúc

Mỗi yêu cầu có thể chạy xen với yêu cầu khác, nên những chỗ đếm rồi mới ghi đều phải khoá:

| Việc | Cách giữ đúng |
|---|---|
| Hai máy cùng gửi kết quả của một người | Câu đầu tiên tăng `user_data.rev`, tức là khoá dòng đó; máy sau chờ máy trước ghi xong |
| Đếm lần thử mật khẩu | Đếm và chặn trong một câu lệnh |
| Hai học sinh trùng tên được tạo cùng lúc | Ghi thẳng, trùng `username` thì thử tên kế tiếp |
| Giới hạn số video và số lần nhờ AI | Khoá dòng của học sinh; khoá bảng `ai_requests` trong lúc đếm |
| Đọc nhiều bảng cho một trang | `db.read`: mọi câu thấy cùng một thời điểm |

Trong `db.write` và `db.read` chỉ dùng `sql` được đưa vào. Gọi lại `db` ở đó là mượn thêm một kết nối, đông người thì chờ nhau mãi.

## Ai được làm gì

| | Quản trị | Thầy | Học sinh | Chưa đăng nhập |
|---|---|---|---|---|
| Bấm giờ, CFOP, webcam lưu trên máy | Có | Có | Có | Có |
| Đọc và ghi kết quả, công thức của chính mình | Có | Có | Có | Không |
| Xem kết quả của học sinh | Mọi em, không sửa được | Chỉ em thuộc về mình, không sửa được | Không | Không |
| Tạo học sinh, đổi tên, cấp mật khẩu tạm | Cho mọi thầy | Chỉ em thuộc về mình | Không | Không |
| Tạo, sửa, xoá lớp; giao và xoá bài | Lớp của mọi thầy | Chỉ lớp của mình | Không | Không |
| Xem bài tập | Mọi bài | Bài lớp mình, tiến độ cả lớp | Bài của lớp mình, tiến độ của mình | Không |
| Nộp video | Không | Không | Có | Không |
| Xem video, số đo, nhận xét; xoá video hoặc cả bài | Mọi bài | Chỉ bài của học sinh mình | Chỉ bài của mình | Không |
| Viết và sửa nhận xét; xác nhận học sinh đủ 18 tuổi | Cho mọi thầy | Chỉ học sinh mình | Không | Không |
| Đồng ý gửi video cho AI | Không | Không | Chỉ bài của mình | Không |
| Xem mọi thầy; tạo thầy, đổi tên, cấp mật khẩu tạm | Có, trừ tài khoản quản trị | Không | Không | Không |
| Cho và bỏ quyền quản trị, đặt lại mật khẩu quản trị | Chỉ bằng lệnh trên máy giữ dữ liệu | Không | Không | Không |

Quản trị là thầy cô có thêm quyền, nên vẫn có lớp và học sinh riêng. Muốn làm ở lớp của thầy khác thì yêu cầu phải ghi rõ `?teacher=<mã>`; không ghi thì luôn là lớp của chính mình.

Quyền được kiểm tra ba lần, không dựa vào giao diện:

1. `app.ts`: mỗi đường dẫn khai báo vai trò được gọi, vai trò lấy từ bảng `users` chứ không từ trình duyệt. Chỉ quản trị dùng được `?teacher=`. Bỏ quyền quản trị thì có tác dụng ngay, không đợi đăng nhập lại.
2. `classroom.ts`: mỗi việc kiểm tra lớp và học sinh đó có đúng là của thầy này, kể cả khi quản trị làm thay. Của người khác thì trả lời "không tìm thấy".
3. `schema.sql`: `class_members` có hai khoá ngoại cùng mang `teacher_id`, nên không thể xếp học sinh vào lớp của thầy khác.

## Mật khẩu và đăng nhập

- Mật khẩu băm bằng scrypt (N = 2^17, r = 8, p = 1, theo khuyến nghị của OWASP), mỗi người một muối. Tham số nằm trong mã băm nên sau này tăng lên được.
- Khoá đăng nhập là 32 byte ngẫu nhiên trong cookie `HttpOnly`, `SameSite=Strict`; mã JavaScript của trang không đọc được. Cơ sở dữ liệu chỉ giữ mã băm của khoá. Hạn 12 giờ, hoặc 30 ngày nếu chọn nhớ đăng nhập.
- Sai 5 lần liền trên một máy thì phải chờ 30 giây, sai tiếp thì chờ gấp đôi, tối đa 15 phút.
- Mật khẩu tạm chỉ dùng để đặt mật khẩu mới. Đổi hoặc cấp lại mật khẩu thì mọi máy khác bị đăng xuất.
- Không có email nên quên mật khẩu đi qua người thật: học sinh báo ở trang đăng nhập, thầy thấy và cấp mật khẩu tạm; thầy thì báo quản trị; quản trị thì chạy `npm run teacher:password`.

## Video bài giải và AI

- Video là file `<id>.webm` trong `data/videos/`, không nằm trong cơ sở dữ liệu. Chỉ nhận WebM tối đa 14 MB; máy chủ đếm byte lúc nhận và xem mấy byte đầu, không tin phần khai báo. Đọc video phải qua `/api`, nên cũng bị kiểm tra quyền như các thứ khác.
- Xoá video thì số đo và nhận xét còn lại. Xoá bài thì mất cả. Lượt nhờ AI đã dùng không được trả lại.
- `status`: `upload` đang gửi video, `asking` AI đang xem, `done` AI đã nhận xét, `failed` AI không xem được (câu báo lỗi ở `problem`), `manual` chờ thầy cô. Máy chủ tắt giữa chừng thì lần khởi động sau tự dọn bài và file dở dang.
- Bản của AI (`ai`) được giữ nguyên khi thầy cô sửa (`edited`), nên quay lại được. Học sinh chỉ thấy bản đang dùng.
- Số đo do trình duyệt của học sinh tính nên chỉ để tham khảo, đừng dùng để chấm điểm.
- Máy chủ kiểm tra lại cả ba điều kiện ngay trước mỗi lần gửi cho AI: có khoá, `adult_confirmed_at` khác rỗng, `consent` là đúng. Gửi đi: video, số đo, scramble, lời nhắn. Không gửi tên hay mã học sinh.
- Khoá Gemini đọc từ biến môi trường `GEMINI_API_KEY`, không có thì từ `data/gemini.key`. Nhật ký chỉ ghi mã lỗi, không ghi khoá, video hay lời nhắn.
- Câu trả lời của AI bị coi như chữ người lạ gõ: cắt độ dài, bỏ phần không đúng dạng, và bỏ nhận xét về số bước khi web không đếm được bước.

## Đưa dữ liệu trong trình duyệt lên tài khoản

Dữ liệu dùng khi chưa đăng nhập vẫn nằm ở các khoá `cubetimer.*` của `localStorage` như trước. Đăng nhập không đụng tới chúng: mỗi tài khoản có chỗ riêng là `cubetimer.u.<id>.*`.

1. Lần đầu đăng nhập trên một máy, nếu máy có lượt giải hay công thức mà tài khoản chưa có, web hỏi có đưa lên không. Không tự làm, vì trên máy dùng chung đó có thể là kết quả của người khác.
2. Đồng ý thì web chép vào tài khoản: chỉ thêm, không sửa và không xoá thứ đã có. Nhận ra lượt giải theo id, công thức theo nội dung, nên làm lại không bị trùng.
3. Bản gốc trên máy được giữ nguyên; đăng xuất là thấy lại. Bỏ qua lúc đầu thì sau này vẫn làm được trong hộp tài khoản.

Sau đó mọi thay đổi ghi vào trình duyệt trước rồi gửi lên theo từng dòng (`changes.ts`, `SyncModel.ts` trong `frontend/src/models/account/`). Mất mạng thì phần chưa gửi được giữ lại, kể cả khi đóng trang. Hai máy cùng sửa thì giữ dòng của cả hai; cùng sửa một dòng thì lần gửi sau thắng.

Giao diện (theme, ảnh nền, font, màu) không gửi lên, vì có thể là ảnh riêng.

## Sửa bảng sau này

Thêm một bước vào cuối `MIGRATIONS` trong `db.ts`; không sửa `schema.sql` khi đã có dữ liệu thật. Lần khởi động kế tiếp tự nâng cấp. Phiên bản đang dùng nằm ở bảng `schema_version`.

| Phiên bản | Thay đổi |
|---|---|
| 1 | `schema.sql` |

## Dữ liệu của bản SQLite

`npm run db:import` đọc `data/cubetimer.db`, mọi phiên bản từ 1 tới 3, và chép hết trong một giao dịch: hoặc đủ mọi bảng, hoặc không gì cả. Chỉ chạy khi PostgreSQL chưa có tài khoản nào. `login_attempts` không được chép vì chỉ có tác dụng trong 15 phút. File cũ chỉ được đọc.

## Sao lưu

Chép riêng file trong `data/` là chưa đủ, vì tài khoản và kết quả nằm trong PostgreSQL. Lấy cả hai:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" --format=custom --file=cubetimer.dump (Get-Content data\postgres.url)
```

và thư mục `data/videos/`. Trong `data/` còn có `postgres.url` và có thể có `gemini.key`: đừng gửi hai file này cho người khác.

Phục hồi vào một cơ sở dữ liệu trống bằng `pg_restore --no-owner --dbname=<địa chỉ> cubetimer.dump`.

## Khi đưa lên mạng

Máy chủ dữ liệu chỉ nghe ở `127.0.0.1` và tin địa chỉ người dùng do giao diện ghi ở `X-Forwarded-For`, nên đừng mở cổng 5179 ra ngoài. Giao diện (`npm start`) cũng chỉ nghe ở chính máy đó. Đặt một proxy https (ví dụ Caddy) trên cùng máy, trỏ vào cổng 5178, và chạy với biến môi trường `CUBETIMER_PROXY=1` để cookie chỉ đi qua https và nhận đúng địa chỉ người dùng. Chưa thử với proxy thật.

| Biến môi trường | Mặc định | Việc |
|---|---|---|
| `DATABASE_URL` | nội dung `data/postgres.url` | Địa chỉ PostgreSQL |
| `CUBETIMER_DATA` | `data/` ở gốc dự án | Nơi giữ video, khoá AI và địa chỉ PostgreSQL |
| `PORT`, `API_PORT` | 5178, 5179 | Cổng của bản phát hành và của máy chủ dữ liệu |
| `API_URL` | `http://127.0.0.1:<API_PORT>` | Nơi giao diện chuyển `/api` tới |
| `CUBETIMER_PROXY` | (trống) | `1` khi đứng sau proxy https |

Chưa có: xoá hẳn tài khoản, chuyển học sinh sang thầy khác, giao hình riêng.
