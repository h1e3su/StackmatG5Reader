# Cube Timer

Web bấm giờ Rubik, học CFOP với công thức tự nhập và đọc bước xoay qua webcam. TypeScript, mô hình MVC, không dùng framework.

Web gồm hai phần chạy riêng: giao diện (`frontend/`, cổng 5178) và máy chủ dữ liệu (`backend/`, cổng 5179) dùng PostgreSQL. Trình duyệt chỉ nói chuyện với giao diện; giao diện chuyển `/api` sang máy chủ.

## Chạy

Cần Node.js 24 trở lên, và PostgreSQL nếu muốn dùng tài khoản (đã thử với bản 18). Lần đầu, ở thư mục gốc:

```powershell
npm run setup
```

```powershell
npm run db:setup
```

Lệnh thứ hai hỏi mật khẩu của tài khoản `postgres`, đặt lúc cài PostgreSQL. Nó tạo vai trò `cubetimer` và hai cơ sở dữ liệu `cubetimer`, `cubetimer_demo`, rồi ghi địa chỉ vào `data/postgres.url`. Mật khẩu `postgres` không được lưu lại.

Mỗi lần dùng:

```powershell
npm run dev
```

Mở http://localhost:5178 bằng Chrome hoặc Edge. Cổng được giữ cố định vì trình duyệt lưu dữ liệu riêng cho từng địa chỉ. Chưa có PostgreSQL thì trang vẫn bấm giờ, xem công thức và dùng webcam được, chỉ không đăng nhập được.

| Lệnh ở thư mục gốc | Việc |
|---|---|
| `npm run dev` | Chạy cả giao diện và máy chủ |
| `npm run demo` | Bản để thử ở cổng 5188, có sẵn tài khoản thử, dữ liệu riêng |
| `npm run build`, rồi `npm start` | Tạo và chạy bản phát hành, cùng địa chỉ và cùng dữ liệu với `npm run dev` |
| `npm run check`, `npm test` | Kiểm tra kiểu, chạy test |
| `npm run db:setup` | Tạo cơ sở dữ liệu |
| `npm run db:import` | Chép dữ liệu của bản cũ (`data/cubetimer.db`) sang PostgreSQL |
| `npm run teacher:add` | Tạo tài khoản thầy cô |
| `npm run teacher:password` | Đặt lại mật khẩu thầy cô |
| `npm run admin:add`, `npm run admin:remove` | Cho hoặc bỏ quyền quản trị của một thầy cô |
| `npm run ai:key`, `npm run ai:key:remove` | Nhập hoặc xoá khoá Gemini cho phần nhận xét video |

Chạy riêng từng phần: vào `backend` hoặc `frontend` rồi `npm run dev`.

### Chuyển từ bản cũ dùng SQLite

1. Tắt web đang chạy, để không có lượt giải nào ghi thêm vào file cũ.
2. Chạy `npm run setup`, `npm run db:setup`, rồi `npm run db:import`.
3. Chạy `npm run dev` như trước.

Tài khoản, mật khẩu, kết quả, lớp và bài tập đều được chép; ai đang đăng nhập vẫn còn đăng nhập. File cũ chỉ được đọc, vẫn nằm trong `data/`. Chỉ chép được khi PostgreSQL chưa có tài khoản nào.

## Đưa giao diện lên Vercel

Chỉ có giao diện: bấm giờ, CFOP, webcam và timer Bluetooth dùng được; đăng nhập, lớp học và nộp video thì chưa, vì máy chủ dữ liệu chưa ở trên mạng.

1. Ở Vercel, chọn **Add New > Project** rồi chọn kho này trên GitHub.
2. Để **Root Directory** là thư mục gốc, không chọn `frontend`. Các lệnh build đã ghi trong `vercel.json`, không cần điền gì.
3. Bấm **Deploy**. Từ đó mỗi lần đẩy lên `main` là web tự cập nhật.

Trình duyệt lưu dữ liệu riêng cho từng địa chỉ, nên trang trên Vercel mở ra chưa có kết quả nào. Muốn mang sang: ở `localhost` vào **Cài đặt > Tải file sao lưu**, rồi ở trang mới chọn **Khôi phục từ file**. Luôn mở bằng địa chỉ chính của dự án; mỗi bản thử của Vercel có địa chỉ riêng nên dữ liệu cũng riêng.

## Tài khoản, lớp học

Không đăng nhập thì web dùng như bình thường, kết quả nằm trong trình duyệt. Đăng nhập để lưu vào tài khoản, dùng được trên nhiều trình duyệt và để thầy cô xem.

1. Trên máy chạy web, chạy `npm run teacher:add` để tạo tài khoản thầy cô.
2. Thầy cô đăng nhập, vào **Lớp học**, tạo lớp rồi **Thêm học sinh**: mỗi dòng một tên. Web cấp tên đăng nhập và mật khẩu tạm, chỉ hiện một lần.
3. Học sinh đăng nhập lần đầu thì đặt mật khẩu riêng.

- Thầy cô xem được thời gian của học sinh mình tạo, chia lớp, giao công thức CFOP và giao bài bấm giờ. Học sinh thấy bài ở mục **Bài tập** và ở trang CFOP.
- Quên mật khẩu: học sinh bấm **Quên mật khẩu?**, thầy cô thấy lời báo ở trang lớp học và cấp mật khẩu tạm. Thầy cô quên thì báo quản trị cũng theo cách đó. Quản trị quên thì chạy `npm run teacher:password`.
- **Quản trị:** thầy cô có thêm quyền, cho bằng `npm run admin:add`. Trang **Quản trị** thay cho mục Lớp học: thấy mọi thầy cô và học sinh, thêm thầy cô, cấp lại mật khẩu. Bấm vào tên thầy cô để mở lớp của họ và làm thay mọi việc; bấm vào tên mình để mở lớp của mình.
- Lần đầu đăng nhập, web hỏi có đưa kết quả đang có trên máy vào tài khoản không. Bản trên máy vẫn được giữ.
- Mất mạng hoặc tắt máy chủ thì vẫn bấm giờ được, có lại thì web tự gửi bù.
- Tài khoản và kết quả nằm trong PostgreSQL, video nằm ở `data/videos/`. Cách sao lưu: [backend/DATABASE.md](backend/DATABASE.md#sao-lưu).
- Tài khoản thử của `npm run demo` ghi trong `backend/src/demo.ts`.
- Nút "Ghi 10 giây" ở trang Webcam chỉ lưu được khi chạy bằng `npm run dev`.

Thiết kế cơ sở dữ liệu, quyền và cách đồng bộ: [backend/DATABASE.md](backend/DATABASE.md).

## Nộp video bài giải

Học sinh vào **Bài tập**, bấm **Nộp video bài giải**; thầy cô vào **Lớp học**, bấm **Video bài giải**.

1. Học sinh chọn video rồi đánh dấu lúc bắt đầu và lúc giải xong. Đánh dấu thêm lúc xong cross, F2L, OLL thì có thời gian từng giai đoạn.
2. Trình duyệt đo và nén đoạn đã chọn, cho xem lại đúng thứ sẽ gửi, rồi học sinh mới nộp.
3. Nếu được phép, AI viết nhận xét và học sinh thấy ngay, có ghi rõ là do AI viết. Thầy cô sửa thì bản của thầy cô thay cho bản của AI. Không có AI thì thầy cô tự viết.

- **Đếm bước:** chỉ làm được khi đầu video có cảnh đưa lần lượt sáu mặt vào camera như ở trang Webcam, và web bám được khối từ đầu tới lúc giải xong. Không chắc thì web ghi là không đo được, AI cũng không được đoán số.
- **Video đi đâu:** video gốc ở lại trên máy học sinh. Máy chủ chỉ nhận đoạn đã chọn, thu nhỏ, không tiếng, không có thông tin máy quay hay nơi quay, dài tối đa 4 phút, nặng tối đa 14 MB. Nó nằm trong `data/videos/` tới khi học sinh hoặc thầy cô xoá. Mỗi em giữ được 30 video.
- **Chỉ gửi cho Google khi đủ cả ba điều:** máy chủ có khoá, thầy cô đã xác nhận em đó đủ 18 tuổi (nút **Ai được dùng AI**), và chính em đó đồng ý cho video ấy. Tên học sinh không được gửi. Google có thể giữ nội dung tới 55 ngày để chống lạm dụng.
- Cần Chrome hoặc Edge bản mới. Đo có thể mất gấp vài lần độ dài đoạn đã chọn.

### Bật AI

Chạy `npm run ai:key` trên máy chạy web rồi dán khoá Gemini. Khoá được thử bằng một câu hỏi ngắn, ghi vào `data/gemini.key`, và không bao giờ xuống trình duyệt. Cũng có thể đặt biến môi trường `GEMINI_API_KEY`. Đổi model bằng `GEMINI_MODEL`; mặc định là `gemini-helium`.

- Dự án Google của khoá phải bật thanh toán. Ở gói miễn phí, người của Google có thể xem video.
- Mỗi lần nhận xét tốn cỡ 0.10 tới 0.12 USD, ước tính theo bảng giá tháng 12/2026. Mỗi em được nhờ AI 5 lần trong 24 giờ, cả máy chủ 200 lần.
- **Điều khoản:** Gemini API cấm dùng trong trang web mà người dưới 18 tuổi có thể vào. Web chỉ gửi video của em đã được xác nhận đủ 18 tuổi, nhưng nếu lớp có em nhỏ hơn cùng dùng web thì như vậy có thể vẫn chưa đủ. Khi đó đừng bật AI; phần nộp video và thầy cô nhận xét vẫn dùng được.

`npm run demo` dùng AI giả: không gửi gì ra ngoài, nhận xét là câu mẫu.

## Timer Bluetooth

Web nhận giờ từ Stackmat G5 qua ESP32 chạy `esp32/StackmatBle`. Cách nạp và nối dây: `esp32/README.md`.

1. Cấp điện cho ESP32, bật Bluetooth của máy tính.
2. Ở trang Bấm giờ, bấm **Kết nối timer**, chọn `Stackmat G5` rồi bấm Ghép nối. Cần Edge hoặc Chrome.
3. Dùng timer như bình thường: đồng hồ trên web chạy theo, dừng tay là lượt giải được ghi.

- Chưa có dây nối timer thì bấm nút BOOT trên ESP32 để xem một lượt thử. Giờ thử hiện trên đồng hồ nhưng không ghi vào kết quả.
- Rớt kết nối thì web tự nối lại và thêm các lượt giải diễn ra lúc đó, tối đa 8 lượt gần nhất. Tải lại trang thì phải bấm kết nối lại.
- Khi timer đang bật, phím cách không khởi động đồng hồ của web. Nếu bật quan sát 15 giây thì xem mục dưới.
- Mỗi lúc chỉ một máy nối được với ESP32. Không tìm thấy thì xem điện thoại hay chương trình khác có đang giữ kết nối không.

## Quan sát 15 giây

Bật ở **Cài đặt**, mục "Quan sát (xem đề) 15 giây trước khi giải".

- **Dùng timer Bluetooth:** xáo khối xong mới bấm nút reset trên timer, web bắt đầu đếm 15 giây ngay. Timer đã ở 0 sẵn thì bấm phím cách, vì lúc đó timer không báo gì khi bấm reset.
- **Dùng bàn phím hay chạm:** bấm phím cách hoặc chạm vào đồng hồ.
- Web đọc to lúc 8 giây và 12 giây, tắt được ở Cài đặt. Trình duyệt có giọng tiếng Việt thì đọc tiếng Việt (Edge có sẵn, cần mạng), không thì đọc tiếng Anh.
- Quá 15 giây bị +2, quá 17 giây là DNF, tính theo lúc đồng hồ bắt đầu chạy. Quá 30 giây mà chưa giải thì web bỏ lượt quan sát, không phạt.

## Giao diện

Bấm **Giao diện** ở thanh trên. Bảng chọn nằm cạnh trang và mỗi thay đổi hiện ngay; **Bỏ thay đổi** trả lại như lúc mở bảng.

- **Theme:** 13 bộ màu cho cả web, hoặc Theo máy để tự đổi sáng tối. Chọn theme khác thì các màu tự chọn được bỏ, ảnh nền và font vẫn giữ.
- **Nền:** theo theme, một màu, chuyển màu, hoặc ảnh của bạn (làm tối và làm mờ được). Nền phủ mọi trang. Ảnh được thu nhỏ rồi lưu trong trình duyệt, không gửi đi đâu.
- **Ảnh động:** GIF và WebP động chạy được làm nền, tối đa 30 MB. File sao lưu chỉ mang theo hình đầu tiên, nên khôi phục ở máy khác thì phải chọn lại file.
- **Chữ và màu:** font chữ của web, màu nhấn của nút, màu chữ nằm trên nền. Không chọn màu chữ thì web tự lấy đen hoặc trắng cho dễ đọc.
- **Đồng hồ** (mở bảng ở trang Bấm giờ): font số, font scramble và màu số. Số nằm thẳng trên nền, không có khung timer.
- Lúc đặt tay và lúc sẵn sàng, số vẫn chuyển đỏ và xanh như cũ.
- Giao diện nằm trong file sao lưu ở Cài đặt. Đăng nhập thì giao diện vẫn ở lại trên từng máy, không gửi lên tài khoản.

Thêm theme: trong `frontend/`, viết một khối màu ở `src/themes.css` rồi thêm tên vào `THEMES` ở `src/models/look.ts` và `ThemeId` ở `src/models/types.ts`. `tests/look.test.ts` báo nếu màu nào khó đọc.

## Webcam

1. Mở trang Webcam, bật webcam, đưa lần lượt sáu mặt ra. Khối ở đâu trong hình cũng được, cách webcam chừng một đến hai gang tay; web tự chụp khi thấy rõ và chớp viền xanh.
2. Cầm khối sao cho webcam thấy ba mặt. Khối 3D xoay theo khối thật, mỗi bước vừa xoay được ghi vào danh sách.
3. Web báo khối có khớp với scramble hiện tại không, và đang là hình F2L, OLL, PLL hay VLS nào.

- Dùng camera laptop đối diện: để laptop chếch sang một bên chừng 40°, hoặc cầm khối thấp hơn camera, để webcam thấy hai, ba mặt. Quét ở khoảng 25 đến 35 cm, lúc xoay giữ khoảng 25 đến 50 cm. Cất các khối Rubik khác khỏi khung hình.
- Chọn "Webcam đối diện tôi" hoặc "Webcam nhìn cùng hướng với tôi" để tên bước đúng theo tay bạn.
- Web giữ nhiều khả năng cùng lúc và chỉ chốt khi các hình sau xác nhận, nên vài bước cuối trong danh sách có thể tự sửa lại sau một thoáng. Hay gặp nhất là khi webcam chỉ thấy một mặt.
- Quay, lật cả khối thì web tự tìm lại. Chữ dưới hình đang đỏ thì khoan xoay lớp.
- Lỡ vài bước (tay che kín, xoay lúc web mất dấu) thì web đọc thẳng các mặt đang thấy rồi tính ngược ra những bước đã lỡ, tối đa sáu bước. Cầm nghiêng cho thấy rõ ba mặt là nhanh nhất.
- Mất dấu, hoặc thấy chập chờn, quá 4 giây thì web tự quét lại, không cần bấm gì: đưa từng mặt ra, thứ tự nào cũng được. Lỡ tối đa bốn bước thì ba mặt là đủ, năm bước thì bốn mặt, nhiều hơn thì cần đủ sáu; sau đó cầm nghiêng cho web bám tiếp. Danh sách bước tính lại từ đầu sau khi quét lại.
- Màu được học từ lần quét đầu, kể cả khi đèn sáng làm nhãn cháy màu (cam ngả vàng). Đổi chỗ ngồi hay đổi đèn nhiều thì bấm "Quét lại khối".
- Ngón tay che bớt vài ô khi xoay là bình thường, nhưng càng thấy nhiều ô càng chắc: để webcam thấy được mặt trên và hai mặt bên, tránh đèn chiếu loá lên mặt trên.
- Số hình mỗi giây quan trọng hơn độ nét: web thu hình về 240 dòng trước khi đọc. Dòng nhỏ dưới khung cho biết webcam gửi bao nhiêu hình thật sự mới. Dưới 18 hình mỗi giây rất dễ sót bước; xoay ở tốc độ giải thật thì nên có 60 hình mới mỗi giây.
- Phòng tối làm webcam chụp chậm lại. Khi đó web khoá thời gian phơi sáng cho vừa 30 hình mỗi giây (`frontend/src/views/exposure.ts`) và trả lại khi tắt. Webcam ảo như Logi Capture không cho chỉnh; hãy tắt nó và chọn thẳng webcam thật.
- Hình ảnh chỉ được xử lý trong trình duyệt. Rời trang thì webcam tắt.
- Nút "Ghi 10 giây" lưu một clip AVI vào thư mục `clips` của dự án, kèm nhật ký những gì web đọc được. Clip không gửi đi đâu; xoá lúc nào cũng được. Đọc lại bằng `frontend/tests/readClip.ts`.
- Webcam góc rộng thì web chỉ dùng phần giữa của hình. Loại đã khai báo: Logitech C930e, thêm loại khác trong `frontend/src/models/vision/lens.ts`.
- Trình duyệt chỉ cho dùng webcam ở `localhost` hoặc `https`.
- Muốn tìm lại khối, web phải thấy ít nhất hai màu tươi. Khối đã giải mà chỉ đưa ra một mặt thì chưa đủ, hãy nghiêng cho thấy mặt thứ hai.
- Phần tìm và bám khối khi lật từng mặt đã được chấm trên clip thật từ C930e. Phần đọc bước xoay được chấm trên hình do máy dựng (`frontend/tests/fakeCamera.ts`) và hai clip xoay thật; tay che gần kín khối suốt nhiều bước liền thì vẫn hay sót.

## Cấu trúc

```
frontend/          Giao diện (Vite). Chỉ biết máy chủ qua /api
  src/
    main.ts          Dựng các lớp rồi nối lại
    models/          Dữ liệu và luật, không đụng tới giao diện
      cube/          Mô phỏng khối, đọc công thức, 119 hình CFOP, 216 hình VLS, scramble random-state
      TimerModel     Máy trạng thái của đồng hồ
      SessionModel   Phiên và lượt giải
      CfopModel      Công thức, trạng thái học, hình riêng
      vision/        Đọc màu từ ảnh, bám tư thế và bước xoay cùng lúc (`Beam`), tìm lại khi mất dấu, đổi tên bước theo hướng cầm
      look, LookModel  Danh sách theme, dữ liệu giao diện và cách chọn màu chữ đọc được
      StackmatModel  Giữ kết nối tới timer Bluetooth, báo mỗi lần giải đúng một lần
      stackmat/      Đọc gói BLE, sổ chống ghi trùng, lớp gọi Web Bluetooth
      WebcamModel    Các pha quét, sửa màu, bám theo khối
      ScrambleModel  Hàng chờ scramble, tính ở Web Worker
      SettingsModel, DataStore, stats
      account/       Đăng nhập, gọi máy chủ, đồng bộ, lớp học, bài tập và bài nộp bằng video
      video/         Đo một video bài giải: chuyển động, giai đoạn, số bước; ghi file WebM
    views/           Vẽ HTML/SVG và báo thao tác của người dùng
    themes.css       Bộ màu của từng theme
    controllers/     Nhận thao tác, gọi Model, đưa dữ liệu cho View
  tools/           Chạy bản phát hành (frontServer, serve), lưu clip webcam
  tests/
backend/           Máy chủ: đăng nhập, phân quyền, cơ sở dữ liệu (Node, thư viện duy nhất là pg)
  src/
    main           Mở cổng, nối cơ sở dữ liệu
    app            Các đường dẫn /api và ai được gọi
    db, schema.sql Nối PostgreSQL, tạo bảng, giao dịch
    connect        Tìm địa chỉ PostgreSQL, giải thích lỗi nối
    setup, createDatabases    Lệnh db:setup
    importCommand, importSqlite    Lệnh db:import
    auth, password Đăng nhập, băm mật khẩu, chặn dò
    userData       Kết quả và công thức của từng người
    classroom      Lớp, học sinh, bài tập
    admin          Việc của quản trị
    reviews        Bài nộp bằng video, hàng chờ AI, giới hạn số lần
    reviewer       Lời dặn AI, dạng câu trả lời, lọc câu trả lời; gemini và fakeReviewer là hai AI
    aiKey, keyCommand  Khoá Gemini
  tests/
shared/            Kiểu dữ liệu và giới hạn mà cả hai phần cùng dùng
tools/both.mjs     Chạy cả hai phần trong một cửa sổ
vercel.json        Cách Vercel build và phục vụ giao diện
data/              Riêng của từng máy, không đưa lên GitHub
```

Model phát sự kiện khi thay đổi, Controller nghe rồi yêu cầu View vẽ lại. View không tự sửa dữ liệu.

Giao thức giữa web và ESP32: `esp32/BLE_PROTOCOL.md`.

Test của máy chủ tự dựng một PostgreSQL tạm ở cổng khác rồi xoá, không đụng tới dữ liệu thật. Chúng tìm bộ cài PostgreSQL trên máy; không thấy thì đặt `PG_BIN` là thư mục `bin` của nó.
