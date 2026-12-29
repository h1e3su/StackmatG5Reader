// Bản thay thế tối thiểu để nhúng sketch gốc StackmatG5Reader.ino vào bài kiểm tra.
#pragma once

#include <stddef.h>
#include <string.h>

constexpr int SERIAL_8N1 = 0;

struct HardwareSerial {
  constexpr explicit HardwareSerial(int) {}
  void begin(long) {}
  void begin(long, int, int, int, bool) {}
  int available() { return 0; }
  int read() { return -1; }
  void println(const char *) {}
  template <typename... Args>
  void printf(const char *, Args...) {}
};

static HardwareSerial Serial(0);
inline unsigned long millis() { return 0; }
inline void delay(unsigned long) {}
