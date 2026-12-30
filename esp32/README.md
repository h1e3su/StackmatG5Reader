# ESP32: đọc Stackmat G5 và phát giờ qua Bluetooth

`StackmatBle` làm những gì `StackmatG5Reader.ino` đã làm (đọc giờ từ timer), rồi gửi thêm qua Bluetooth Low Energy để web nhận được. Nó cũng giả được một lượt giải để thử khi chưa có dây.

- Sketch: [StackmatBle/StackmatBle.ino](StackmatBle/StackmatBle.ino)
- Giao thức cho phần web: [BLE_PROTOCOL.md](BLE_PROTOCOL.md)
- Nối dây và linh kiện: [../hardware/README.md](../hardware/README.md)

## Tình trạng (30/12/2026)

| Phần | Đã kiểm tra tới đâu |
|---|---|
| Giải mã, máy trạng thái, giả lập, thử dây, định dạng byte BLE | Đã chạy trên máy tính, đạt hết |
| Cả sketch | Đã biên dịch cho ESP32 (`esp32dev`, Arduino-ESP32 2.0.17), dùng 86% bộ nhớ chương trình |
| Lượt giả qua lệnh `s` | Đã chạy trên bo thật (ESP32-D0WD-V3) |
| Bluetooth: quảng bá, notify, đọc lại sau khi mất kết nối | Đã chạy trên bo thật, máy tính Windows 11 làm máy nhận |
| Chân nhận D4 | Đã đọc đủ 113/113 gói do chính ESP32 phát ra ở chân này. Chưa thử qua sợi dây TX2–D4 |
| Web Bluetooth trong Edge | Đã nối với bo thật: lượt giải trên G5 tự vào danh sách, mỗi lượt một lần; tự nối lại sau khi bo khởi động lại |
| Nút BOOT, điện thoại | **Chưa thử** |
| Đọc timer G5 | Đã chạy với G5 thật qua dây nối tạm: 3 lượt liền khớp giờ trên màn hình tới phần nghìn giây, mỗi lượt ghi đúng một lần |

## Nạp vào ESP32

Mỗi lúc ESP32 chỉ chạy một sketch: nạp sketch này sẽ thay sketch đang có trên bo.

### Cách 1: PlatformIO (máy này đã có sẵn)

Xem bo đang ở cổng nào. Tìm dòng có `CH340` hoặc `CP210x`; các cổng `Standard Serial over Bluetooth` không phải bo.

```powershell
pio device list
```

Nạp, thay `COM11` bằng cổng vừa tìm được:

```powershell
pio run -d D:\StackmatG5Reader\esp32 -t upload --upload-port COM11
```

Xem ESP32 in gì và gõ lệnh cho nó (thoát bằng Ctrl+C):

```powershell
pio device monitor -b 115200 -p COM11
```

### Cách 2: Arduino IDE

1. Mở **Boards Manager**, tìm `esp32` của Espressif Systems và cài bản **2.0.17**. Sketch mới chỉ được biên dịch với bản này, chưa thử bản 3.x.
2. Mở `StackmatBle/StackmatBle.ino`. Các file `.h` và `.cpp` cạnh nó tự hiện thành từng thẻ.
3. Chọn bo **ESP32 Dev Module** và đúng cổng COM, rồi bấm **Upload**.
4. Mở **Serial Monitor** ở **115200 baud**.

Không cần cài thêm thư viện nào. Nếu lúc nạp cứ đứng ở `Connecting...` thì giữ nút **BOOT** tới khi thấy bắt đầu ghi.

## Thử khi chưa có timer

**Tạo một lượt giải giả:** bấm nút **BOOT** trên bo, hoặc gõ `s` vào Serial Monitor. ESP32 chạy trọn một lượt: reset, đặt tay, đèn xanh, chạy 3 đến 8 giây, dừng, reset, rồi im lặng như lúc tắt timer. Serial Monitor sẽ hiện dạng:

```text
Bắt đầu một lượt giả, sẽ dừng ở 4321 ms.
[GIẢ LẬP] đã reset
[GIẢ LẬP] có tay chạm
[GIẢ LẬP] sẵn sàng
[GIẢ LẬP] đang chạy
[GIẢ LẬP] đã dừng
[GIẢ LẬP] Lần giải #1: 0:04.321 (4321 ms)
[GIẢ LẬP] đã reset
[GIẢ LẬP] mất tín hiệu timer
```

Lượt giả tạo ra đúng các byte mà timer gửi và đi qua cùng bộ giải mã với timer thật.

**Xem bằng điện thoại:**

1. Cài app **nRF Connect for Mobile** (Nordic Semiconductor), bật Bluetooth.
2. Bấm **Scan**, tìm `Stackmat G5`, bấm **Connect**. Không cần ghép đôi trong cài đặt điện thoại.
3. Mở service có UUID bắt đầu bằng `a0b918d9`.
4. Bấm biểu tượng nhận notify (mũi tên xuống) ở hai mục `a0b918da` (Status) và `a0b918db` (Solve).
5. Bấm nút BOOT trên bo. Status đổi liên tục, và khi dừng thì Solve nhận đúng một giá trị.

Đọc thử Solve `01-04-00-00-D4-C3-B2-A1-01-00-00-00-E1-10-00-00`: `04` là giả lập, `01-00-00-00` là lần thứ 1, `E1-10-00-00` đọc ngược thành `0x000010E1` = 4321 ms.

6. Bấm **Disconnect** rồi **Scan** lại: bo phải hiện lại. Kết nối lại và đọc Solve: vẫn thấy lần giải cuối.

### Thử cả chân nhận bằng một sợi dây

Lượt giả ở trên được tạo ngay bên trong ESP32 nên không đi qua chân D4. Có một sợi dây Dupont cái-cái thì thử được cả chân này: ESP32 phát tín hiệu giống timer ở chân TX2, sợi dây đưa sang D4, rồi ESP32 đọc lại bằng đúng đường nhận dùng cho timer thật.

1. **Rút USB**, và không để timer cắm vào bo.
2. Nối một sợi dây từ chân **TX2** (GPIO17, có bo in là `17`) sang chân **D4** (GPIO4, có bo in là `4`). Nhìn chữ in trên bo, đừng chạm vào VIN, 3V3 hay GND.
3. Cắm USB, mở Serial Monitor, gõ `d` rồi chờ khoảng 11 giây.
4. Thử xong thì rút USB và **rút sợi dây này ra trước khi cắm timer**.

| Serial Monitor hiện | Nghĩa là |
|---|---|
| `Thử dây: ĐẠT. Nhận đủ …` | Chân D4, tốc độ 1200 baud và chiều tín hiệu đều đúng |
| `CHẬP CHỜN` | Dây lỏng, cắm lại hai đầu |
| `KHÔNG ĐẠT. Không nhận được gì` | Dây chưa nối, đứt, hoặc cắm nhầm chân |
| `KHÔNG ĐẠT. Có tín hiệu nhưng …` | Dây tiếp xúc kém hoặc cắm nhầm chân |

Giờ của bài thử này cũng mang cờ giả lập. Nó không thay được việc thử với G5 thật: điện áp và tín hiệu của G5 vẫn phải kiểm tra khi có cáp.

Các lệnh khác trong Serial Monitor: `?` xem tình trạng, `p` bật hoặc tắt in từng gói nhận từ timer thật.

## Khi đã có dây

1. **Đo điện áp trước khi cắm.** ESP32 chỉ chịu tối đa 3,3 V. Người khác đo Stackmat Gen 4 được khoảng 2,7 V, còn trên G5 thật ESP32 tự đo được ít nhất 3,15 V, là giới hạn đo của nó. Bật G5, đo TIP so với SLEEVE bằng đồng hồ vạn năng: thấy số âm rõ rệt hoặc trên 3,3 V thì dừng lại, đừng nối.
2. Rút USB, nối dây theo [../hardware/README.md](../hardware/README.md), rồi cắm USB lại.
3. Mở Serial Monitor, gõ `p`, bật G5. Phải thấy các dòng `gói 'I' 0 ms`, khoảng 9 dòng mỗi giây. Lúc timer đứng yên mà lẫn dòng `hỏng: …` là bình thường: G5 tự phát sai khoảng 15 đến 25% số gói, và gần hết khi có tay chạm. ESP32 bỏ các gói đó và chờ gói sau, nên thường báo dừng chậm khoảng nửa giây, còn giờ thì vẫn đúng số timer gửi.
4. Giải thử vài lượt, so giờ `Lần giải #…` với màn hình G5, đúng tới phần nghìn giây.
5. Thử thêm các trường hợp: chạm một tay lúc đang chạy, reset thật nhanh sau khi dừng, tắt timer rồi bật lại, rút cáp giữa lúc chạy. Mỗi lượt phải được ghi đúng một lần.

Từ gói hợp lệ đầu tiên của timer thật, giả lập bị khoá cho tới khi khởi động lại ESP32, nên giờ giả không lẫn vào giờ thật. Nếu lượt giả đang chạy dở thì nó bị bỏ, không ghi kết quả.

| Serial Monitor hiện | Nghĩa là |
|---|---|
| `[THẬT] Lần giải #1: 0:12.345 (12345 ms)` | Đọc được G5 |
| Không có dòng `[THẬT]` nào | Không có tín hiệu: xem G5 đã bật chưa, cáp cắm hết chưa, đúng chân D4 và GND chưa |
| `Dây tiếp xúc kém: … gói hỏng, … gói đúng` | Dây ở D4 hoặc GND lúc chạm lúc hở. Cắm lại cho chặt, tốt nhất là hàn |
| `Nhận … byte ở GPIO4 nhưng không có gói Stackmat hợp lệ` | Có tín hiệu nhưng đọc sai: đổi `kInvertRx` rồi nạp lại. Khi chưa cắm dây thì dòng này chỉ là nhiễu, bỏ qua |

Dùng mạch transistor dự phòng thì đổi `kInvertRx` thành `false`, như với sketch gốc.

## Kiểm tra trên máy tính

Phần giải mã, máy trạng thái, giả lập và định dạng BLE không dính phần cứng nên chạy thử được trên máy tính, không cần bo:

```powershell
node D:\StackmatG5Reader\esp32\test\run.mjs
```

Script dùng `g++` hoặc `clang++` nếu có, không thì dùng `esp-clang` trong `C:\Espressif`. Trong đó có bài đưa cùng dữ liệu vào `StackmatG5Reader.ino` và bộ giải mã mới để chắc chắn hai bên hiểu giống nhau.
