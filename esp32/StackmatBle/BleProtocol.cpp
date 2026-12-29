#include "BleProtocol.h"

namespace {

void putUint32(uint8_t *out, uint32_t value) {
  for (int index = 0; index < 4; ++index) {
    out[index] = static_cast<uint8_t>(value >> (8 * index));  // Byte thấp trước.
  }
}

}  // namespace

void encodeStatus(const TimerHub &hub, uint8_t out[kStatusBytes]) {
  const TimerView &view = hub.view();
  out[0] = kProtocolVersion;
  out[1] = static_cast<uint8_t>(view.phase);
  out[2] = static_cast<uint8_t>(view.hands | (hub.simulated() ? kFlagSimulated : 0));
  out[3] = static_cast<uint8_t>(view.status);
  putUint32(out + 4, view.timeMs);
  putUint32(out + 8, hub.solveCount());
}

void encodeSolve(const Solve &solve, uint32_t bootId, uint8_t out[kSolveBytes]) {
  out[0] = kProtocolVersion;
  out[1] = solve.simulated ? kFlagSimulated : 0;
  out[2] = 0;
  out[3] = 0;
  putUint32(out + 4, bootId);
  putUint32(out + 8, solve.seq);
  putUint32(out + 12, solve.timeMs);
}

void encodeHistory(const TimerHub &hub, uint32_t bootId, uint8_t out[kHistoryBytes]) {
  for (size_t age = 0; age < TimerHub::kHistorySize; ++age) {
    encodeSolve(hub.recent(age), bootId, out + age * kSolveBytes);
  }
}
