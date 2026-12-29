// Chọn nguồn (timer thật hay giả lập), đánh số và nhớ các lần giải gần đây.
#pragma once

#include "StackmatTimer.h"

struct Solve {
  uint32_t seq = 0;  // Bắt đầu từ 1, 0 là chỗ trống
  uint32_t timeMs = 0;
  bool simulated = false;
};

// Hai nguồn có bộ giải mã và máy trạng thái riêng nhưng dùng chung một lớp, nên giờ
// giả đi đúng đường mã của giờ thật mà không bao giờ trộn vào nhau. Chỉ cần thấy một
// gói hợp lệ từ timer thật thì giả lập bị ngắt và khoá tới khi ESP32 khởi động lại.
class TimerHub {
 public:
  static constexpr size_t kHistorySize = 8;

  void feedReal(char value, uint32_t nowMs);
  void feedFake(char value, uint32_t nowMs);
  void tick(uint32_t nowMs);

  bool realSeen() const { return realSeen_; }
  const TimerView &view() const { return realSeen_ ? real_.timer.view() : fake_.timer.view(); }
  bool simulated() const { return !realSeen_ && view().phase != TimerPhase::NoSignal; }

  uint32_t solveCount() const { return solveCount_; }
  // age = 0 là lần mới nhất. Trả về chỗ trống (seq = 0) nếu chưa có.
  Solve recent(size_t age) const;

  uint32_t realPackets() const { return realPackets_; }
  const StackmatPacket &lastRealPacket() const { return lastRealPacket_; }

 private:
  struct Source {
    StackmatDecoder decoder;
    StackmatTimer timer;
  };

  void record(uint32_t timeMs, bool simulated);

  Source real_;
  Source fake_;
  bool realSeen_ = false;
  uint32_t realPackets_ = 0;
  StackmatPacket lastRealPacket_ = {'\0', 0};
  uint32_t solveCount_ = 0;
  Solve history_[kHistorySize];
};
