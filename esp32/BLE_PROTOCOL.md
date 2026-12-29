# Giao thức BLE của `StackmatBle`

Tài liệu cho phần web. Nguồn gốc của định dạng nằm ở [BleProtocol.h](StackmatBle/BleProtocol.h) và [BleProtocol.cpp](StackmatBle/BleProtocol.cpp).

Tên quảng bá: `Stackmat G5`. Mỗi lúc chỉ một máy kết nối được. Mất kết nối thì ESP32 tự quảng bá lại sau khoảng 0,3 giây. Không cần ghép đôi (pairing).

## UUID

| Vai trò | UUID | Thuộc tính | Độ dài |
|---|---|---|---|
| Service | `a0b918d9-aa6d-4627-899f-68674dd613f3` | | |
| Status | `a0b918da-aa6d-4627-899f-68674dd613f3` | read, notify | 12 byte |
| Solve | `a0b918db-aa6d-4627-899f-68674dd613f3` | read, notify | 16 byte |
| History | `a0b918dc-aa6d-4627-899f-68674dd613f3` | read | 128 byte |

Mọi số nhiều byte đều là số nguyên không dấu, **byte thấp đứng trước** (little-endian).

## Status: timer đang làm gì

Dùng để vẽ đồng hồ. Được gửi ngay khi có thay đổi, và gửi lại mỗi giây dù không đổi.

| Byte | Kiểu | Ý nghĩa |
|---|---|---|
| 0 | uint8 | Phiên bản giao thức, hiện là `1` |
| 1 | uint8 | Pha, xem bảng dưới |
| 2 | uint8 | Cờ: bit 0 tay trái chạm, bit 1 tay phải chạm, bit 2 **giả lập** |
| 3 | uint8 | Ký tự trạng thái gốc của Stackmat (mã ASCII), `0` khi mất tín hiệu. Chỉ để dò lỗi |
| 4–7 | uint32 | Giờ đang hiện trên timer, tính bằng ms |
| 8–11 | uint32 | `seq` của lần giải mới nhất, `0` là chưa có |

| Pha | Tên | Nghĩa |
|---|---|---|
| 0 | NoSignal | Không có gói hợp lệ nào trong 3 giây: timer tắt hoặc chưa cắm dây |
| 1 | Idle | Đã reset, đang hiện 0 |
| 2 | Hands | Đang hiện 0, có tay chạm nhưng chưa sẵn sàng |
| 3 | Ready | Đèn xanh, thả tay là chạy |
| 4 | Running | Đang chạy |
| 5 | Stopped | Đã dừng, giờ đã chốt |

- Khi `Running`, timer chỉ gửi vài gói mỗi giây. Muốn số chạy mượt thì web tự cộng thời gian trôi qua kể từ lúc nhận gói cuối, rồi thay bằng giờ thật khi sang `Stopped`.
- `Stopped` đến chậm hơn lúc đập tay khoảng một nhịp gói, vì ESP32 chờ gói thứ hai xác nhận. Giờ đo không bị ảnh hưởng, vì giờ lấy từ timer.
- **Đừng ghi kết quả từ Status.** Thấy pha 5 chỉ có nghĩa là timer đang hiện một giờ đã dừng, có thể là giờ cũ từ trước khi ESP32 khởi động.

## Solve: một lần giải đã chốt

Notify đúng một lần cho mỗi lần giải. Đọc lại lúc nào cũng được lần mới nhất.

ESP32 gửi Solve trước gói Status tương ứng, nhưng máy nhận có thể giao hai gói theo thứ tự ngược lại (đã thấy trên Windows 11). Đừng dựa vào thứ tự này.

| Byte | Kiểu | Ý nghĩa |
|---|---|---|
| 0 | uint8 | Phiên bản giao thức, hiện là `1` |
| 1 | uint8 | Cờ: bit 2 **giả lập**. Các bit khác là `0` |
| 2–3 | | Để dành, là `0` |
| 4–7 | uint32 | `bootId`: số ngẫu nhiên khác 0, đổi mỗi lần ESP32 khởi động |
| 8–11 | uint32 | `seq`: tăng 1 cho mỗi lần giải, bắt đầu từ 1. `0` là chưa có lần nào |
| 12–15 | uint32 | Kết quả, tính bằng ms |

Ví dụ `01 00 00 00 D4 C3 B2 A1 01 00 00 00 00 46 01 00`: giờ thật, `bootId` = `0xA1B2C3D4`, lần thứ 1, 83456 ms = 1:23.456.

## History: 8 lần giải gần nhất

8 bản ghi Solve nối nhau, **mới nhất đứng đầu**. Chỗ trống có `seq` = 0. Chỉ nằm trong RAM, ESP32 mất điện là mất.

## Không ghi trùng, không bỏ sót

Cặp (`bootId`, `seq`) là định danh duy nhất của một lần giải. Web lưu cặp cuối cùng đã xử lý, ví dụ trong `localStorage`, rồi làm như sau:

1. **Khi kết nối hoặc kết nối lại:** bật notify cho Solve và Status, sau đó đọc History.
2. **Cùng `bootId` đã lưu:** xử lý các bản ghi có `seq` lớn hơn số đã lưu, từ cũ tới mới. Đây là các lần giải diễn ra lúc mất kết nối.
3. **Khác `bootId`:** ESP32 đã khởi động lại hoặc web mới gặp lần đầu. Mọi bản ghi ở đây chắc chắn chưa từng được ghi. Gợi ý: nếu trang chưa từng kết nối thì chỉ lưu mốc, không ghi các lần giải có từ trước.
4. **Khi có notify Solve:** `seq` không lớn hơn số đã lưu thì bỏ qua; đúng bằng số đã lưu + 1 thì ghi luôn; lớn hơn nữa thì đọc History để lấy phần bị sót.
5. **Khi Status báo `seq` lớn hơn số đã lưu:** thường là Solve sắp tới. Nếu gói Status kế tiếp (tối đa 1 giây sau) vẫn báo như vậy thì notify Solve đã rơi, đọc History.

Sót hơn 8 lần trong một lần mất kết nối thì các lần cũ nhất không lấy lại được. Nhận ra bằng cách so `seq` nhỏ nhất trong History với số đã lưu.

**Giờ giả lập:** nếu cờ bit 2 bật thì vẫn lưu `seq` là đã xử lý, nhưng không ghi vào kết quả.

## Khung mã cho web

```js
const uuid = (part) => `a0b918${part}-aa6d-4627-899f-68674dd613f3`;

// Phải gọi trong một cú bấm chuột hay phím của người dùng.
const device = await navigator.bluetooth.requestDevice({
  filters: [{ services: [uuid("d9")] }],
});
const server = await device.gatt.connect();
const service = await server.getPrimaryService(uuid("d9"));
const status = await service.getCharacteristic(uuid("da"));
const solve = await service.getCharacteristic(uuid("db"));
const history = await service.getCharacteristic(uuid("dc"));

/** view: DataView của characteristic.value hoặc của readValue(). */
const parseStatus = (view) => ({
  phase: view.getUint8(1),
  leftHand: (view.getUint8(2) & 1) !== 0,
  rightHand: (view.getUint8(2) & 2) !== 0,
  simulated: (view.getUint8(2) & 4) !== 0,
  ms: view.getUint32(4, true),
  seq: view.getUint32(8, true),
});

const parseSolve = (view, offset = 0) => ({
  simulated: (view.getUint8(offset + 1) & 4) !== 0,
  bootId: view.getUint32(offset + 4, true),
  seq: view.getUint32(offset + 8, true),
  ms: view.getUint32(offset + 12, true),
});

/** Từ cũ tới mới, bỏ chỗ trống. */
const parseHistory = (view) =>
  Array.from({ length: view.byteLength / 16 }, (_, index) => parseSolve(view, index * 16))
    .filter((record) => record.seq > 0)
    .reverse();
```

- Web Bluetooth không cho chạy hai thao tác GATT cùng lúc trên một thiết bị. Hãy xếp hàng các lệnh `startNotifications` và `readValue`.
- Kiểm tra byte 0 bằng `1` trước khi đọc tiếp. Khi đổi định dạng, firmware sẽ tăng số này.
- Nghe sự kiện `gattserverdisconnected` của `device` để biết lúc mất kết nối, rồi gọi lại `device.gatt.connect()`.
