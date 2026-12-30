# Phần cứng: nối Stackmat G5 với ESP32

Sơ đồ này khớp với `StackmatG5Reader.ino`: tín hiệu vào **GPIO4**, `kInvertRx = true`.

## Sơ đồ cắm dây

![Sơ đồ cắm dây](wiring.svg)

| Từ | Đến | Vai trò |
|---|---|---|
| Stackmat G5, cổng data 2.5 mm | Module CJMCU-TRRS, jack 3.5 mm | Cáp audio 2.5 mm sang 3.5 mm |
| Module, chân **TIP** | ESP32, chân **D4** (GPIO4) | Tín hiệu |
| Module, chân **SLEEVE** | ESP32, chân **GND** | Mass |
| ESP32, cổng USB | Máy tính | Nguồn, nạp code, xem giờ |

- `RING1` và `RING2` để trống.
- Không nối 3V3, VIN hay 5V vào jack: có thể hỏng timer.
- Tên chân tuỳ bo: GPIO4 có thể in là `D4`, `IO4`, `G4` hoặc `4`. Cắm theo chữ in, không theo vị trí trong hình.

## Danh sách linh kiện

### Bắt buộc

| ☐ | Món | SL | Lưu ý khi mua |
|---|---|---|---|
| ☐ | Bo ESP32 DevKit V1 (WROOM-32), hàn sẵn chân | 1 | Không mua ESP32-S2 hay ESP8266: không có Bluetooth để dùng sau này |
| ☐ | Module jack CJMCU-TRRS 3.5 mm | 1 | Hàng chân thường để rời, hỏi shop có loại hàn sẵn không |
| ☐ | Cáp audio 2.5 mm đực sang 3.5 mm đực | 1 | Loại 3 cực (TRS). Đầu 2.5 mm chữ L sẽ gọn hơn vì cổng nằm dưới đáy timer |
| ☐ | Dây Dupont cái-cái | 2 | Thường bán theo bó. Nếu cắm ESP32 lên breadboard thì mua thêm dây đực-cái |
| ☐ | Cáp USB có truyền dữ liệu | 1 | Đúng cổng của bo (Micro-USB hoặc USB-C). Cáp chỉ sạc sẽ không nạp được code |

### Chỉ cần khi module chưa hàn chân

| ☐ | Món | SL |
|---|---|---|
| ☐ | Mỏ hàn và thiếc hàn | 1 bộ |

### Dự phòng, khi tín hiệu chập chờn

| ☐ | Món | SL | Dùng để |
|---|---|---|---|
| ☐ | Transistor NPN 2N2222 | 1 | Làm sạch tín hiệu yếu |
| ☐ | Điện trở 10 kΩ | 2 | Đi cùng transistor |
| ☐ | Breadboard | 1 | Cắm mạch không cần hàn |
| ☐ | Dây Dupont đực-cái và đực-đực | vài sợi | Nối breadboard |

## Lắp và kiểm tra

1. Rút USB khỏi ESP32, rồi nối hai dây theo bảng trên.
2. Cắm cáp vào module trước, sau đó cắm đầu 2.5 mm vào G5. Nếu không vừa thì đừng ấn mạnh, hãy kiểm tra lại cỡ jack.
3. Cắm USB, nạp `StackmatG5Reader.ino` bằng Arduino IDE.
4. Mở Serial Monitor ở **115200 baud**, bật G5 và bấm thử.

| Serial Monitor hiện | Nghĩa là |
|---|---|
| `G5 0:12.345 \| 12345 ms \| status=0x..` | Đã đọc được G5 |
| `No UART data. Check G5 power, cable, GND and RX pin.` | Không có tín hiệu: xem G5 đã bật chưa, cáp cắm hết chưa, đúng chân D4 và GND chưa |
| `UART received … bytes, no valid Stackmat packet. Check kInvertRx.` | Có tín hiệu nhưng đọc sai: thử đổi `kInvertRx`, rồi nạp lại |

**Về điện áp:** người khác đo tín hiệu Stackmat Gen 4 được khoảng 2.7 V, hợp với ESP32 (tối đa 3.3 V). Trên G5 thật, ESP32 tự đo được mức cao ít nhất 3.15 V; đó là giới hạn đo của nó, nên chưa biết có vượt 3.3 V không. Khi hàn, nên nối thêm một điện trở 1 kΩ trên dây TIP – D4 để bảo vệ ESP32. Nếu có đồng hồ vạn năng, đo TIP so với SLEEVE trước khi nối vào ESP32: thấy số âm rõ rệt hoặc trên 3.3 V thì dừng lại, đừng nối. Đồng hồ chỉ cho giá trị trung bình nên số đo thấp hơn 2.7 V là bình thường.

## Mạch dự phòng với transistor

Dùng khi nối trực tiếp mà giờ lúc có lúc không, thường do pin timer yếu làm tín hiệu thấp hơn mức ESP32 cần.

![Mạch transistor dự phòng](wiring-transistor.svg)

- Đổi `kInvertRx` thành `false` rồi nạp lại, vì mạch này đảo tín hiệu.
- Thứ tự chân E, B, C khác nhau giữa các loại 2N2222. Tra theo mã in trên thân trước khi cắm.

## Nguồn

- [Đo tín hiệu Stackmat Gen 4](https://github.com/m9aertner/StackMatGen4TimerTeensy/blob/master/StackMatGen4-Timer.md): TIP là tín hiệu, SLEEVE là mass, 1200 baud, khoảng 2.7 V
- [Cáp data G4/G5](https://www.thecubicle.com/products/data-connector-for-stackmat-g5): đầu 2.5 mm cho timer, đầu 3.5 mm
- [Vị trí chân ESP32 DevKit V1](https://github.com/wokwi/wokwi-boards/blob/main/boards/esp32-devkit-v1/board.json)
