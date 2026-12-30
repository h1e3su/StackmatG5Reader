#include "StackmatTimer.h"

namespace {

uint8_t handsOf(char status) {
  switch (status) {
    case 'L':
      return kLeftHand;
    case 'R':
      return kRightHand;
    case 'C':
    case 'A':
      return kLeftHand | kRightHand;
    default:
      return 0;
  }
}

TimerPhase phaseAtZero(char status) {
  switch (status) {
    case ' ':
      return TimerPhase::Running;
    case 'A':
      return TimerPhase::Ready;
    case 'L':
    case 'R':
    case 'C':
      return TimerPhase::Hands;
    default:
      return TimerPhase::Idle;
  }
}

}  // namespace

bool StackmatTimer::onPacket(const StackmatPacket &packet, uint32_t nowMs) {
  const bool hadPrevious = signal_;
  const bool hadPendingStop = pendingStop_;
  const uint32_t previousMs = lastTimeMs_;
  const char previousStatus = view_.status;
  const uint8_t previousHands = view_.hands;

  signal_ = true;
  pendingStop_ = false;
  lastPacketMs_ = nowMs;
  lastTimeMs_ = packet.timeMs;
  view_.status = packet.status;
  view_.hands = handsOf(packet.status);
  view_.timeMs = packet.timeMs;

  if (packet.timeMs == 0) {
    // Người chơi reset ngay sau khi dừng: gói dừng duy nhất đã thấy vẫn là kết quả thật.
    const bool solved = hadPendingStop && confirmStop(previousMs);
    // G5 lâu lâu phát sai một bit làm 'I' thành 'A'. Tay chạm phải thấy ở hai gói liền nhau mới tin.
    if (view_.hands == 0 || packet.status == previousStatus) {
      view_.phase = phaseAtZero(packet.status);
    } else {
      const bool touched = view_.phase == TimerPhase::Hands || view_.phase == TimerPhase::Ready;
      view_.phase = touched ? view_.phase : TimerPhase::Idle;
      view_.hands = touched ? previousHands : 0;
    }
    armed_ = true;
    return solved;
  }

  // Đã dừng ở giờ này rồi thì đồng hồ không thể đang chạy, dù byte trạng thái nói gì.
  if (view_.phase == TimerPhase::Stopped && packet.timeMs == stopMs_) {
    return false;
  }

  if (packet.status == ' ') {
    view_.phase = TimerPhase::Running;
    armed_ = true;
    return false;
  }

  if (hadPrevious && packet.timeMs == previousMs) {
    return confirmStop(packet.timeMs);
  }

  if (packet.status == 'S' || packet.status == 'I') {
    pendingStop_ = true;  // Chờ gói sau xác nhận.
  } else if (hadPrevious && packet.timeMs > previousMs) {
    // Chạm tay lên timer giữa lúc giải: giờ vẫn tăng nên vẫn đang chạy.
    view_.phase = TimerPhase::Running;
    armed_ = true;
  }
  return false;
}

bool StackmatTimer::tick(uint32_t nowMs) {
  if (!signal_ || nowMs - lastPacketMs_ < kSignalTimeoutMs) {
    return false;
  }
  const bool solved = pendingStop_ && confirmStop(lastTimeMs_);
  signal_ = false;
  pendingStop_ = false;
  lostSinceStop_ = stopMs_ != 0;
  view_ = TimerView();
  return solved;
}

bool StackmatTimer::confirmStop(uint32_t timeMs) {
  // Vế sau: cả một lượt giải diễn ra trong lúc mất tín hiệu, giờ hiện ra đã khác.
  const bool isNew = armed_ || (lostSinceStop_ && timeMs != stopMs_);
  view_.phase = TimerPhase::Stopped;
  armed_ = false;
  lostSinceStop_ = false;
  stopMs_ = timeMs;
  return isNew;
}
