#include "TimerHub.h"

void TimerHub::feedReal(char value, uint32_t nowMs) {
  StackmatPacket packet;
  if (!real_.decoder.feed(value, packet)) {
    return;
  }
  if (!realSeen_) {
    realSeen_ = true;
    fake_ = Source();  // Bỏ lượt giả đang dở.
  }
  ++realPackets_;
  lastRealPacket_ = packet;
  if (real_.timer.onPacket(packet, nowMs)) {
    record(real_.timer.solveMs(), false);
  }
}

void TimerHub::feedFake(char value, uint32_t nowMs) {
  StackmatPacket packet;
  if (realSeen_ || !fake_.decoder.feed(value, packet)) {
    return;
  }
  if (fake_.timer.onPacket(packet, nowMs)) {
    record(fake_.timer.solveMs(), true);
  }
}

void TimerHub::tick(uint32_t nowMs) {
  if (real_.timer.tick(nowMs)) {
    record(real_.timer.solveMs(), false);
  }
  if (fake_.timer.tick(nowMs)) {
    record(fake_.timer.solveMs(), true);
  }
}

Solve TimerHub::recent(size_t age) const {
  if (age >= kHistorySize || age >= solveCount_) {
    return Solve();
  }
  return history_[(solveCount_ - 1 - age) % kHistorySize];
}

void TimerHub::record(uint32_t timeMs, bool simulated) {
  Solve &slot = history_[solveCount_ % kHistorySize];
  slot.seq = ++solveCount_;
  slot.timeMs = timeMs;
  slot.simulated = simulated;
}
