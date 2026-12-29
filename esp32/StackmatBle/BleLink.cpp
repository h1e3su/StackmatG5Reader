#include "BleLink.h"

#include <BLE2902.h>
#include <string.h>

namespace {

// Gửi lại trạng thái dù không đổi, để web tự phát hiện nếu có notify bị rơi.
constexpr uint32_t kHeartbeatMs = 1000;
// Chờ ngăn xếp Bluetooth dọn xong kết nối cũ rồi mới quảng bá lại.
constexpr uint32_t kAdvertiseDelayMs = 300;
// Đủ cho cả lịch sử (128 byte) trong một lần đọc nếu máy bên kia chấp nhận.
constexpr uint16_t kMtu = 185;

}  // namespace

void BleLink::begin(const char *deviceName, const TimerHub &hub) {
  BLEDevice::init(deviceName);
  BLEDevice::setMTU(kMtu);

  // Bộ số ngẫu nhiên chỉ thật sự ngẫu nhiên khi sóng vô tuyến đã bật.
  // Bỏ số 0 để web dùng được 0 làm "chưa biết".
  do {
    bootId_ = esp_random();
  } while (bootId_ == 0);

  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(this);

  BLEService *service = server->createService(kServiceUuid);
  const uint32_t readNotify =
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY;
  status_ = service->createCharacteristic(kStatusUuid, readNotify);
  status_->addDescriptor(new BLE2902());
  solve_ = service->createCharacteristic(kSolveUuid, readNotify);
  solve_->addDescriptor(new BLE2902());
  history_ = service->createCharacteristic(kHistoryUuid, BLECharacteristic::PROPERTY_READ);

  encodeStatus(hub, sentStatus_);
  status_->setValue(sentStatus_, sizeof(sentStatus_));
  storeSolves(hub);
  service->start();

  BLEAdvertising *advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(kServiceUuid);
  advertising->setScanResponse(true);  // Tên thiết bị nằm ở gói phụ này.
  BLEDevice::startAdvertising();
}

void BleLink::update(const TimerHub &hub, uint32_t nowMs) {
  if (dropped_.exchange(false)) {
    waitingToAdvertise_ = true;
    droppedMs_ = nowMs;
  }
  if (waitingToAdvertise_ && nowMs - droppedMs_ >= kAdvertiseDelayMs) {
    waitingToAdvertise_ = false;
    BLEDevice::startAdvertising();
  }

  // Kết quả đi trước trạng thái: khi web thấy số lần giải tăng thì kết quả đã sẵn để đọc.
  if (hub.solveCount() != sentSolves_) {
    storeSolves(hub);
    solve_->notify();
  }

  uint8_t bytes[kStatusBytes];
  encodeStatus(hub, bytes);
  const bool changed = memcmp(bytes, sentStatus_, sizeof(bytes)) != 0;
  if (changed || nowMs - lastStatusMs_ >= kHeartbeatMs) {
    lastStatusMs_ = nowMs;
    memcpy(sentStatus_, bytes, sizeof(bytes));
    status_->setValue(bytes, sizeof(bytes));
    status_->notify();
  }
}

void BleLink::storeSolves(const TimerHub &hub) {
  uint8_t history[kHistoryBytes];
  encodeHistory(hub, bootId_, history);
  history_->setValue(history, sizeof(history));
  solve_->setValue(history, kSolveBytes);  // Bản ghi đầu của lịch sử là lần mới nhất.
  sentSolves_ = hub.solveCount();
}

void BleLink::onConnect(BLEServer *) {
  connected_ = true;
}

void BleLink::onDisconnect(BLEServer *) {
  connected_ = false;
  dropped_ = true;
}
