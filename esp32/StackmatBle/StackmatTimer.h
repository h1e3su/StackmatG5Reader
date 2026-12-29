// Máy trạng thái: đổi chuỗi gói Stackmat thành các pha của một lượt giải.
#pragma once

#include "StackmatPacket.h"

// Giá trị số được gửi nguyên qua BLE, nên không đổi thứ tự.
enum class TimerPhase : uint8_t {
  NoSignal = 0,  // Không nhận được gói hợp lệ nào gần đây
  Idle = 1,      // Đã reset, đang hiện 0
  Hands = 2,     // Đang hiện 0, có tay chạm nhưng chưa sẵn sàng
  Ready = 3,     // Đèn xanh, thả tay là chạy
  Running = 4,
  Stopped = 5,
};

constexpr uint8_t kLeftHand = 1;
constexpr uint8_t kRightHand = 2;

struct TimerView {
  TimerPhase phase = TimerPhase::NoSignal;
  uint8_t hands = 0;    // Ghép từ kLeftHand và kRightHand
  char status = '\0';   // Trạng thái gốc trong gói cuối, 0 khi mất tín hiệu
  uint32_t timeMs = 0;  // Giờ trên timer, 0 khi mất tín hiệu
};

// Byte trạng thái không nằm trong checksum, nên một gói lẻ không đủ tin để chốt giờ.
// Một lần giải được chốt khi:
//   - hai gói liền nhau cùng báo một giờ khác 0 mà không phải "đang chạy", hoặc
//   - chỉ kịp thấy một gói dừng rồi timer về 0 hoặc mất tín hiệu.
// Và chỉ tính là lần giải mới khi có bằng chứng timer đã chạy lại từ lần chốt trước.
// Nhờ vậy giờ cũ còn hiện trên timer lúc ESP32 vừa khởi động không bị ghi thêm lần nữa.
class StackmatTimer {
 public:
  static constexpr uint32_t kSignalTimeoutMs = 3000;

  // Cả hai hàm trả về true khi vừa chốt một lần giải mới, giờ nằm ở solveMs().
  bool onPacket(const StackmatPacket &packet, uint32_t nowMs);
  bool tick(uint32_t nowMs);  // Gọi thường xuyên để phát hiện mất tín hiệu.

  const TimerView &view() const { return view_; }
  uint32_t solveMs() const { return stopMs_; }

 private:
  bool confirmStop(uint32_t timeMs);

  TimerView view_;
  bool signal_ = false;
  uint32_t lastPacketMs_ = 0;
  uint32_t lastTimeMs_ = 0;
  bool pendingStop_ = false;    // Gói cuối báo dừng nhưng chưa được gói thứ hai xác nhận
  bool armed_ = false;          // Đã thấy timer về 0 hoặc chạy kể từ lần chốt trước
  bool lostSinceStop_ = false;  // Đã mất tín hiệu kể từ lần chốt trước
  uint32_t stopMs_ = 0;         // Giờ của lần dừng gần nhất, 0 là chưa thấy lần nào
};
