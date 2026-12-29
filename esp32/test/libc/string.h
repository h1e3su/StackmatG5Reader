#pragma once
#include <stddef.h>
extern "C" void *memmove(void *to, const void *from, size_t size);
extern "C" int memcmp(const void *left, const void *right, size_t size);
extern "C" const char *strchr(const char *text, int value);
