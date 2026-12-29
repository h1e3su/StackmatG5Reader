// Timer giả: sinh ra đúng các byte mà một Stackmat gửi trong một lượt giải.
#pragma once

#include "StackmatPacket.h"

class FakeStackmat {
 public:
  static constexpr uint32_t kPacketGapMs = 100;

  void start(uint32_t solveMs, uint32_t nowMs);
  void cancel() { active_ = false; }
  bool active() const { return active_; }

  // Trả về true khi tới lúc gửi gói tiếp theo.
  bool poll(uint32_t nowMs, char out[kStackmatPacketBytes]);

 private:
  bool active_ = false;
  uint32_t startedMs_ = 0;
  uint32_t lastSentMs_ = 0;
  uint32_t solveMs_ = 0;
};
