#include "FakeStackmat.h"

namespace {

// Mốc thời gian của kịch bản, tính từ lúc bắt đầu.
constexpr uint32_t kFirstHandMs = 500;
constexpr uint32_t kBothHandsMs = 700;
constexpr uint32_t kReadyMs = 1000;
constexpr uint32_t kGoMs = 1600;
// Và sau khi dừng.
constexpr uint32_t kShowResultMs = 3000;
constexpr uint32_t kShowZeroMs = 1000;

}  // namespace

void FakeStackmat::start(uint32_t solveMs, uint32_t nowMs) {
  active_ = true;
  solveMs_ = solveMs;
  startedMs_ = nowMs;
  lastSentMs_ = nowMs - kPacketGapMs;  // Gửi gói đầu ngay.
}

bool FakeStackmat::poll(uint32_t nowMs, char out[kStackmatPacketBytes]) {
  if (!active_ || nowMs - lastSentMs_ < kPacketGapMs) {
    return false;
  }
  lastSentMs_ = nowMs;

  const uint32_t elapsed = nowMs - startedMs_;
  char status = 'I';
  uint32_t timeMs = 0;
  if (elapsed < kFirstHandMs) {
    status = 'I';
  } else if (elapsed < kBothHandsMs) {
    status = 'L';
  } else if (elapsed < kReadyMs) {
    status = 'C';
  } else if (elapsed < kGoMs) {
    status = 'A';
  } else if (elapsed - kGoMs < solveMs_) {
    status = ' ';
    timeMs = elapsed - kGoMs;
  } else if (elapsed - kGoMs - solveMs_ < kShowResultMs) {
    status = 'S';
    timeMs = solveMs_;
  } else if (elapsed - kGoMs - solveMs_ < kShowResultMs + kShowZeroMs) {
    status = 'I';
  } else {
    active_ = false;  // Im lặng luôn, để thử cả trường hợp mất tín hiệu.
    return false;
  }
  buildStackmatPacket(status, timeMs, out);
  return true;
}
