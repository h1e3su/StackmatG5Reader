// Dịch vụ GATT: quảng bá, đẩy trạng thái và kết quả sang web.
#pragma once

#include <atomic>

#include <BLEDevice.h>
#include <BLEServer.h>

#include "BleProtocol.h"

class BleLink : private BLEServerCallbacks {
 public:
  void begin(const char *deviceName, const TimerHub &hub);

  // Gọi trong loop(): gửi những gì đã đổi, quảng bá lại sau khi mất kết nối.
  void update(const TimerHub &hub, uint32_t nowMs);

  bool connected() const { return connected_; }

 private:
  // Hai hàm này chạy trong tác vụ Bluetooth, không phải trong loop().
  void onConnect(BLEServer *server) override;
  void onDisconnect(BLEServer *server) override;

  void storeSolves(const TimerHub &hub);

  BLECharacteristic *status_ = nullptr;
  BLECharacteristic *solve_ = nullptr;
  BLECharacteristic *history_ = nullptr;

  std::atomic<bool> connected_{false};
  std::atomic<bool> dropped_{false};
  bool waitingToAdvertise_ = false;
  uint32_t droppedMs_ = 0;

  uint32_t bootId_ = 0;
  uint32_t sentSolves_ = 0;
  uint32_t lastStatusMs_ = 0;
  uint8_t sentStatus_[kStatusBytes] = {};
};
