// Gói dữ liệu Stackmat: giải mã và dựng gói.
// Không dùng gì của Arduino để biên dịch và kiểm tra được trên máy tính.
#pragma once

#include <stddef.h>
#include <stdint.h>

struct StackmatPacket {
  char status;      // Một trong " SILRCA"
  uint32_t timeMs;  // Giờ đang hiện trên timer
};

// Ghép từng byte UART thành gói. Gói gồm 1 byte trạng thái, 5 hoặc 6 chữ số,
// 1 byte checksum (64 + tổng các chữ số), kết thúc bằng CR và/hoặc LF.
class StackmatDecoder {
 public:
  // Trả về true khi byte này kết thúc một gói hợp lệ.
  bool feed(char value, StackmatPacket &out);
  void reset();

 private:
  bool decode(StackmatPacket &out) const;

  char buffer_[8] = {};
  size_t length_ = 0;
  bool overflow_ = false;
};

// 1 trạng thái + 6 chữ số + 1 checksum + CR + LF.
constexpr size_t kStackmatPacketBytes = 10;

// Dựng một gói 6 chữ số giống timer gửi. Dùng cho chế độ giả lập và kiểm tra.
void buildStackmatPacket(char status, uint32_t timeMs, char out[kStackmatPacketBytes]);
