// Đọc Speed Stacks Stackmat G5 rồi phát giờ qua Bluetooth Low Energy.
// Cách nạp, cách thử khi chưa có timer: ../README.md. Giao thức BLE: ../BLE_PROTOCOL.md.
#include <Arduino.h>

#include "BleLink.h"
#include "FakeStackmat.h"
#include "TimerHub.h"
#include "WireTest.h"

// Nối dây như ../../hardware/README.md: TIP vào GPIO4, SLEEVE vào GND.
constexpr int kStackmatRxPin = 4;
constexpr bool kInvertRx = true;  // Đổi thành false nếu mạch vào đã đảo tín hiệu (mạch transistor).
constexpr int kBootButtonPin = 0;
// Bài thử dây (lệnh d) phát tín hiệu ở chân này, thường in là TX2 hoặc 17.
constexpr int kWireTestPin = 17;
constexpr uint32_t kWireTestSolveMs = 5678;
constexpr char kDeviceName[] = "Stackmat G5";

constexpr uint32_t kDebounceMs = 30;
constexpr uint32_t kDiagnosticMs = 5000;

HardwareSerial stackmat(1);
HardwareSerial wireOut(2);  // Chỉ bật trong lúc thử dây.
TimerHub hub;
FakeStackmat fake;
WireTest wireTest;
BleLink ble;

bool printPackets = false;
uint32_t bytesSincePacket = 0;
uint32_t goodFrames = 0;  // Chỉ đếm lúc đồng hồ đang chạy, trong mỗi kDiagnosticMs.
uint32_t badFrames = 0;
uint8_t rawFrame[12];  // Các byte đến sau gói trước, để in ra khi chúng không thành gói.
size_t rawLength = 0;

const char *phaseName(TimerPhase phase) {
  switch (phase) {
    case TimerPhase::NoSignal:
      return "mất tín hiệu timer";
    case TimerPhase::Idle:
      return "đã reset";
    case TimerPhase::Hands:
      return "có tay chạm";
    case TimerPhase::Ready:
      return "sẵn sàng";
    case TimerPhase::Running:
      return "đang chạy";
    case TimerPhase::Stopped:
      return "đã dừng";
  }
  return "?";
}

const char *sourceName(bool simulated) {
  return simulated ? "GIẢ LẬP" : "THẬT";
}

void startStackmat() {
  stackmat.begin(1200, SERIAL_8N1, kStackmatRxPin, -1, kInvertRx);
  // begin() tự bật trở kéo lên, làm mức thấp của G5 bị nâng tới khoảng 1 V, sát ngưỡng của ESP32.
  // Kéo xuống thì mức thấp về gần 0, và lúc dây hở chân này nằm im thay vì bắt nhiễu điện lưới.
  // Có mạch transistor thì mạch đó tự kéo lên, nên giữ nguyên.
  if (kInvertRx) {
    gpio_set_pull_mode(static_cast<gpio_num_t>(kStackmatRxPin), GPIO_PULLDOWN_ONLY);
  }
}

bool canStartFake() {
  if (hub.realSeen()) {
    Serial.println("Đã nhận được timer thật nên khoá giả lập. Khởi động lại ESP32 nếu cần giả lập.");
    return false;
  }
  if (fake.active() || wireTest.active()) {
    Serial.println("Lượt giả trước chưa xong.");
    return false;
  }
  return true;
}

void startFakeSolve() {
  if (!canStartFake()) {
    return;
  }
  const uint32_t solveMs = 3000 + esp_random() % 5000;
  fake.start(solveMs, millis());
  Serial.printf("Bắt đầu một lượt giả, sẽ dừng ở %lu ms.\n", static_cast<unsigned long>(solveMs));
}

void startWireTest() {
  if (!canStartFake()) {
    return;
  }
  Serial.printf("Thử dây: phát tín hiệu ở GPIO%d (TX2), chờ nhận ở GPIO%d (D4), khoảng 11 giây.\n",
                kWireTestPin, kStackmatRxPin);
  wireOut.begin(1200, SERIAL_8N1, -1, kWireTestPin, kInvertRx);
  wireOut.write("\r\n");  // Cắt bỏ byte rác có thể sinh ra lúc chân vừa bật.
  wireTest.start(millis());
  fake.start(kWireTestSolveMs, millis());
}

void finishWireTest(WireTestResult result) {
  fake.cancel();
  wireOut.end();
  pinMode(kWireTestPin, INPUT);  // Thả chân ra để không đẩy điện vào thứ gì cắm sau đó.
  // Gói còn dở của bài thử không được lọt sang nguồn thật.
  delay(10);
  while (stackmat.available() > 0) {
    stackmat.read();
  }
  bytesSincePacket = 0;
  rawLength = 0;

  const unsigned long sent = wireTest.sent();
  const unsigned long received = wireTest.received();
  switch (result) {
    case WireTestResult::Passed:
      Serial.printf("Thử dây: ĐẠT. Nhận đủ %lu/%lu gói, kết quả %lu ms (đã phát %lu ms).\n", received, sent,
                    static_cast<unsigned long>(hub.recent(0).timeMs),
                    static_cast<unsigned long>(kWireTestSolveMs));
      Serial.println("Rút sợi dây này ra trước khi cắm timer.");
      break;
    case WireTestResult::Lossy:
      Serial.printf("Thử dây: CHẬP CHỜN. Chỉ nhận %lu/%lu gói, cắm lại hai đầu dây cho chặt.\n", received, sent);
      break;
    case WireTestResult::Unreadable:
      Serial.println("Thử dây: KHÔNG ĐẠT. Có tín hiệu nhưng không đọc được gói nào, xem lại hai đầu dây.");
      break;
    case WireTestResult::Silent:
      Serial.println("Thử dây: KHÔNG ĐẠT. Không nhận được gì, xem dây đã nối TX2 với D4 chưa.");
      break;
    case WireTestResult::OtherSource:
      Serial.println("Thử dây: đã dừng vì có gói không phải do bài thử phát. Rút timer ra rồi thử lại.");
      break;
    case WireTestResult::Running:
      break;
  }
}

void printSummary() {
  Serial.printf("Web: %s | timer: %s | số lần giải từ lúc bật: %lu\n",
                ble.connected() ? "đã kết nối" : "chưa kết nối", phaseName(hub.view().phase),
                static_cast<unsigned long>(hub.solveCount()));
  Serial.println("Lệnh: s = giả một lượt giải (hoặc bấm nút BOOT), d = thử dây TX2-D4, p = bật/tắt in từng gói, ? = xem lại dòng này");
}

// Gom các byte không thành gói. Dấu xuống dòng đứng một mình là phần đuôi của gói trước.
void trackFrame(uint8_t value, bool packetDone) {
  const uint32_t counted = hub.view().phase == TimerPhase::Running ? 1 : 0;
  if (packetDone) {
    goodFrames += counted;
    rawLength = 0;
    return;
  }
  const bool lineEnd = value == '\r' || value == '\n';
  if (lineEnd && rawLength == 0) {
    return;
  }
  rawFrame[rawLength++] = value;
  if (!lineEnd && rawLength < sizeof(rawFrame)) {
    return;
  }
  badFrames += counted;
  if (printPackets) {
    Serial.print("hỏng:");
    for (size_t index = 0; index < rawLength; ++index) {
      Serial.printf(" %02X", rawFrame[index]);
    }
    Serial.println();
  }
  rawLength = 0;
}

void readTimer() {
  while (stackmat.available() > 0) {
    const int value = stackmat.read();
    if (value < 0) {
      break;
    }
    if (wireTest.active()) {
      // Lúc thử dây, mọi thứ nhận được đều là giờ giả.
      if (wireTest.onReceived(static_cast<char>(value))) {
        hub.feedFake(static_cast<char>(value), millis());
      }
      continue;
    }
    const uint32_t packetsBefore = hub.realPackets();
    ++bytesSincePacket;
    hub.feedReal(static_cast<char>(value), millis());
    trackFrame(static_cast<uint8_t>(value), hub.realPackets() != packetsBefore);
    if (hub.realPackets() == packetsBefore) {
      continue;
    }
    bytesSincePacket = 0;
    if (printPackets) {
      const StackmatPacket &packet = hub.lastRealPacket();
      Serial.printf("gói '%c' %lu ms\n", packet.status, static_cast<unsigned long>(packet.timeMs));
    }
  }
}

void runFakeTimer() {
  if (hub.realSeen()) {
    fake.cancel();
    return;
  }
  char packet[kStackmatPacketBytes];
  const uint32_t now = millis();
  if (fake.poll(now, packet)) {
    if (wireTest.active()) {
      wireOut.write(packet, sizeof(packet));
      wireTest.onSent(packet);
    } else {
      for (char value : packet) {
        hub.feedFake(value, now);
      }
    }
  }
  const WireTestResult result = wireTest.check(now, fake.active());
  if (result != WireTestResult::Running) {
    finishWireTest(result);
  }
}

void readBootButton() {
  static bool wasDown = false;
  static uint32_t changedMs = 0;
  const bool down = digitalRead(kBootButtonPin) == LOW;
  if (down == wasDown || millis() - changedMs < kDebounceMs) {
    return;
  }
  wasDown = down;
  changedMs = millis();
  if (down) {
    startFakeSolve();
  }
}

void readSerialCommand() {
  while (Serial.available() > 0) {
    switch (Serial.read()) {
      case 's':
        startFakeSolve();
        break;
      case 'd':
        startWireTest();
        break;
      case 'p':
        printPackets = !printPackets;
        Serial.printf("In từng gói: %s\n", printPackets ? "bật" : "tắt");
        break;
      case '?':
        printSummary();
        break;
      default:
        break;  // Bỏ qua ký tự xuống dòng của Serial Monitor.
    }
  }
}

void logChanges() {
  static TimerPhase shownPhase = TimerPhase::NoSignal;
  static bool shownSimulated = false;
  static uint32_t shownSolves = 0;
  static bool shownConnected = false;

  const TimerPhase phase = hub.view().phase;
  if (phase != shownPhase) {
    // Lúc mất tín hiệu thì không còn nguồn nào, nên nói theo nguồn vừa mất.
    const bool simulated = phase == TimerPhase::NoSignal ? shownSimulated : hub.simulated();
    Serial.printf("[%s] %s\n", sourceName(simulated), phaseName(phase));
    shownPhase = phase;
    shownSimulated = simulated;
  }
  if (hub.solveCount() != shownSolves) {
    shownSolves = hub.solveCount();
    const Solve solve = hub.recent(0);
    const unsigned long ms = solve.timeMs;
    Serial.printf("[%s] Lần giải #%lu: %lu:%02lu.%03lu (%lu ms)\n", sourceName(solve.simulated),
                  static_cast<unsigned long>(solve.seq), ms / 60000, (ms / 1000) % 60, ms % 1000, ms);
  }
  if (ble.connected() != shownConnected) {
    shownConnected = !shownConnected;
    Serial.println(shownConnected ? "Bluetooth: đã có máy kết nối" : "Bluetooth: mất kết nối, quảng bá lại");
  }
}

// Đang chạy mà hơn nửa số gói hỏng thì là dây tiếp xúc kém. Không xét lúc timer đứng yên, vì khi đó
// chính G5 phát sai 15 đến 25% số gói, và gần hết số gói nếu có tay chạm; checksum loại các gói đó.
// Chưa đọc được gói nào mà vẫn có byte thì gần như chắc là sai cực tín hiệu hoặc tín hiệu yếu.
void reportUnreadableSignal() {
  static uint32_t checkedMs = 0;
  if (millis() - checkedMs < kDiagnosticMs) {
    return;
  }
  checkedMs = millis();
  if (hub.realSeen()) {
    // Tay đập dừng làm hỏng vài gói cuối, nên phải nhiều hơn thế mới báo.
    if (badFrames >= 8 && badFrames > goodFrames) {
      Serial.printf("Dây tiếp xúc kém: %lu gói hỏng, %lu gói đúng lúc đang chạy. Xem lại dây ở D4 và GND.\n",
                    static_cast<unsigned long>(badFrames), static_cast<unsigned long>(goodFrames));
    }
  } else if (bytesSincePacket >= kStackmatPacketBytes * 2) {
    Serial.printf("Nhận %lu byte ở GPIO%d nhưng không có gói Stackmat hợp lệ. Nếu đã cắm timer, thử đổi kInvertRx.\n",
                  static_cast<unsigned long>(bytesSincePacket), kStackmatRxPin);
  }
  bytesSincePacket = 0;
  goodFrames = 0;
  badFrames = 0;
}

void setup() {
  Serial.begin(115200);
  pinMode(kBootButtonPin, INPUT_PULLUP);
  startStackmat();
  ble.begin(kDeviceName, hub);
  Serial.printf("\nStackmat BLE: quảng bá tên \"%s\", đọc timer ở GPIO%d, đảo tín hiệu: %s\n", kDeviceName,
                kStackmatRxPin, kInvertRx ? "có" : "không");
  printSummary();
}

void loop() {
  readTimer();
  runFakeTimer();
  hub.tick(millis());
  ble.update(hub, millis());
  readBootButton();
  readSerialCommand();
  logChanges();
  reportUnreadableSignal();
  delay(1);
}
