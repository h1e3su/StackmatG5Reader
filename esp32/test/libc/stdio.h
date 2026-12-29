// Dùng khi trình biên dịch không kèm thư viện C (esp-clang): hàm thật nằm trong msvcrt.dll.
#pragma once
extern "C" int printf(const char *format, ...);
