#include "StackmatPacket.h"

namespace {

bool isStatus(char value) {
  switch (value) {
    case ' ':  // Đang chạy
    case 'S':  // Đã dừng
    case 'I':  // Đang ở 0
    case 'L':  // Tay trái chạm
    case 'R':  // Tay phải chạm
    case 'C':  // Hai tay chạm, chưa sẵn sàng
    case 'A':  // Hai tay chạm, đèn xanh
      return true;
    default:
      return false;
  }
}

}  // namespace

bool StackmatDecoder::feed(char value, StackmatPacket &out) {
  if (value != '\r' && value != '\n') {
    if (length_ < sizeof(buffer_)) {
      buffer_[length_++] = value;
    } else {
      overflow_ = true;
    }
    return false;
  }
  const bool valid = decode(out);
  reset();
  return valid;
}

void StackmatDecoder::reset() {
  length_ = 0;
  overflow_ = false;
}

bool StackmatDecoder::decode(StackmatPacket &out) const {
  if (overflow_ || (length_ != 7 && length_ != 8) || !isStatus(buffer_[0])) {
    return false;
  }

  int digits[6] = {};  // Gói 5 chữ số không có hàng phần nghìn: để 0.
  int checksum = 64;
  for (size_t index = 1; index < length_ - 1; ++index) {
    const char value = buffer_[index];
    if (value < '0' || value > '9') {
      return false;
    }
    digits[index - 1] = value - '0';
    checksum += value - '0';
  }
  if (buffer_[length_ - 1] != checksum) {
    return false;
  }

  const int seconds = 10 * digits[1] + digits[2];
  if (seconds >= 60) {
    return false;
  }

  out.status = buffer_[0];
  out.timeMs = 60000u * static_cast<uint32_t>(digits[0]) + 1000u * static_cast<uint32_t>(seconds) +
               static_cast<uint32_t>(100 * digits[3] + 10 * digits[4] + digits[5]);
  return true;
}

void buildStackmatPacket(char status, uint32_t timeMs, char out[kStackmatPacketBytes]) {
  constexpr uint32_t kMaxMs = 9 * 60000 + 59999;  // Timer chỉ hiện tới 9:59.999.
  if (timeMs > kMaxMs) {
    timeMs = kMaxMs;
  }
  const uint32_t seconds = (timeMs / 1000) % 60;
  const uint32_t fraction = timeMs % 1000;
  const uint32_t digits[6] = {timeMs / 60000,       seconds / 10,         seconds % 10,
                              fraction / 100,       (fraction / 10) % 10, fraction % 10};

  uint32_t checksum = 64;
  out[0] = status;
  for (size_t index = 0; index < 6; ++index) {
    out[index + 1] = static_cast<char>('0' + digits[index]);
    checksum += digits[index];
  }
  out[7] = static_cast<char>(checksum);
  out[8] = '\r';
  out[9] = '\n';
}
