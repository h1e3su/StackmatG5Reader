#include "WireTest.h"

void WireTest::start(uint32_t nowMs) {
  *this = WireTest();
  active_ = true;
  startedMs_ = nowMs;
}

void WireTest::onSent(const char packet[kStackmatPacketBytes]) {
  StackmatDecoder decoder;
  Expected &slot = expected_[sent_ % 2];
  for (size_t index = 0; index < kStackmatPacketBytes; ++index) {
    if (decoder.feed(packet[index], slot.packet)) {
      slot.waiting = true;
      ++sent_;
      return;
    }
  }
}

bool WireTest::onReceived(char value) {
  if (value != '\r' && value != '\n') {
    ++bytes_;  // Dấu xuống dòng được phát riêng để dọn đường dây, không tính.
  }
  StackmatPacket packet;
  if (!decoder_.feed(value, packet)) {
    return true;
  }
  // Xét gói cũ trước: nhiều gói liền nhau giống hệt nhau, gạch nhầm gói mới thì gói cũ
  // còn sót lại sẽ bị ghi đè và gói kế tiếp trông như gói lạ.
  for (uint32_t age = 0; age < 2; ++age) {
    Expected &slot = expected_[(sent_ + age) % 2];
    if (slot.waiting && slot.packet.status == packet.status && slot.packet.timeMs == packet.timeMs) {
      slot.waiting = false;
      ++received_;
      return true;
    }
  }
  otherSource_ = true;
  return false;
}

WireTestResult WireTest::check(uint32_t nowMs, bool stillSending) {
  if (!active_) {
    return WireTestResult::Running;
  }
  const WireTestResult result = evaluate(nowMs, stillSending);
  active_ = result == WireTestResult::Running;
  return result;
}

WireTestResult WireTest::evaluate(uint32_t nowMs, bool stillSending) {
  if (otherSource_) {
    return WireTestResult::OtherSource;
  }
  if (received_ == 0 && nowMs - startedMs_ >= kGiveUpMs) {
    return bytes_ > 0 ? WireTestResult::Unreadable : WireTestResult::Silent;
  }
  if (stillSending) {
    return WireTestResult::Running;
  }
  if (!doneSending_) {
    doneSending_ = true;
    doneSendingMs_ = nowMs;
  }
  if (nowMs - doneSendingMs_ < kSettleMs) {
    return WireTestResult::Running;
  }
  return received_ == sent_ ? WireTestResult::Passed : WireTestResult::Lossy;
}
