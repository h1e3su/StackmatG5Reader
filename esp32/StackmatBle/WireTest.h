// Bài thử dây: ESP32 tự phát tín hiệu Stackmat ở một chân, một sợi dây đưa sang chân
// nhận, rồi so từng gói nhận về với gói đã phát. Phần này chỉ so gói, không dính phần cứng.
#pragma once

#include "StackmatPacket.h"

enum class WireTestResult : uint8_t {
  Running,
  Passed,       // Nhận đủ mọi gói
  Lossy,        // Nhận được nhưng thiếu gói
  Unreadable,   // Có byte tới nhưng không ra gói nào
  Silent,       // Không có byte nào tới
  OtherSource,  // Nhận được gói mà bài thử không phát, tức là có timer thật
};

class WireTest {
 public:
  // Không thấy gói nào sau chừng này thì dừng sớm.
  static constexpr uint32_t kGiveUpMs = 1500;
  // Chờ gói cuối đi hết đường dây (một gói dài khoảng 83 ms ở 1200 baud).
  static constexpr uint32_t kSettleMs = 200;

  void start(uint32_t nowMs);
  void onSent(const char packet[kStackmatPacketBytes]);
  // Trả về false nếu byte này kết thúc một gói lạ: không được đưa nó vào nguồn giả.
  bool onReceived(char value);
  // Gọi trong loop(). Kết quả khác Running nghĩa là bài thử vừa kết thúc.
  WireTestResult check(uint32_t nowMs, bool stillSending);

  bool active() const { return active_; }
  uint32_t sent() const { return sent_; }
  uint32_t received() const { return received_; }

 private:
  struct Expected {
    StackmatPacket packet;
    bool waiting;
  };
  WireTestResult evaluate(uint32_t nowMs, bool stillSending);

  StackmatDecoder decoder_;
  bool active_ = false;
  uint32_t startedMs_ = 0;
  uint32_t doneSendingMs_ = 0;
  bool doneSending_ = false;
  bool otherSource_ = false;
  uint32_t sent_ = 0;
  uint32_t received_ = 0;
  uint32_t bytes_ = 0;
  // Gói trước có thể chưa về hết khi gói sau được phát, nên nhớ hai gói.
  Expected expected_[2] = {};
};
