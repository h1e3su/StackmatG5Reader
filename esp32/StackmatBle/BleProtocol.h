// Định dạng byte của dịch vụ BLE. Mô tả đầy đủ ở ../BLE_PROTOCOL.md.
#pragma once

#include "TimerHub.h"

constexpr char kServiceUuid[] = "a0b918d9-aa6d-4627-899f-68674dd613f3";
constexpr char kStatusUuid[] = "a0b918da-aa6d-4627-899f-68674dd613f3";
constexpr char kSolveUuid[] = "a0b918db-aa6d-4627-899f-68674dd613f3";
constexpr char kHistoryUuid[] = "a0b918dc-aa6d-4627-899f-68674dd613f3";

constexpr uint8_t kProtocolVersion = 1;

// Cờ dùng chung cho cả hai loại bản ghi. Bit 0 và 1 là kLeftHand, kRightHand.
constexpr uint8_t kFlagSimulated = 4;

// Cả hai bản ghi vừa một notify ở MTU mặc định (tối đa 20 byte).
constexpr size_t kStatusBytes = 12;
constexpr size_t kSolveBytes = 16;
constexpr size_t kHistoryBytes = TimerHub::kHistorySize * kSolveBytes;

void encodeStatus(const TimerHub &hub, uint8_t out[kStatusBytes]);
void encodeSolve(const Solve &solve, uint32_t bootId, uint8_t out[kSolveBytes]);
void encodeHistory(const TimerHub &hub, uint32_t bootId, uint8_t out[kHistoryBytes]);
