// Kiểm tra phần giải mã, máy trạng thái, giả lập và định dạng BLE trên máy tính.
// Chạy: node run.mjs. Chữ in ra không dấu vì cửa sổ lệnh Windows có thể hiện sai tiếng Việt.
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "BleProtocol.h"
#include "FakeStackmat.h"
#include "TimerHub.h"
#include "WireTest.h"

#ifdef ORIGINAL_SKETCH
#include <Arduino.h>
namespace original {
#include ORIGINAL_SKETCH
}
#endif

namespace {

int checks = 0;
int failures = 0;

#define CHECK(condition) check((condition), #condition, __LINE__)
#define CHECK_EQ(actual, expected) \
  checkEqual(static_cast<uint32_t>(actual), static_cast<uint32_t>(expected), #actual, __LINE__)

void check(bool ok, const char *text, int line) {
  ++checks;
  if (!ok) {
    ++failures;
    printf("  SAI dong %d: %s\n", line, text);
  }
}

void checkEqual(uint32_t actual, uint32_t expected, const char *text, int line) {
  ++checks;
  if (actual != expected) {
    ++failures;
    printf("  SAI dong %d: %s = %u, can %u\n", line, text, static_cast<unsigned>(actual),
           static_cast<unsigned>(expected));
  }
}

struct Random {
  uint32_t state;
  uint32_t next() {
    state ^= state << 13;
    state ^= state >> 17;
    state ^= state << 5;
    return state;
  }
  uint32_t below(uint32_t limit) { return next() % limit; }
};

// ---------- Giải mã ----------

bool decodeText(const char *text, StackmatPacket &packet) {
  StackmatDecoder decoder;
  bool valid = false;
  for (; *text != '\0'; ++text) {
    valid = decoder.feed(*text, packet);
  }
  return valid;
}

void testDecoder() {
  StackmatPacket packet = {'?', 0};

  // Checksum tính tay: 64 + 0+1+2+3+4+5 = 79 = 'O'.
  CHECK(decodeText("S012345O\r", packet));
  CHECK_EQ(packet.status, 'S');
  CHECK_EQ(packet.timeMs, 12345);

  // 9:59.999: 64 + 50 = 114 = 'r'.
  CHECK(decodeText(" 959999r\n", packet));
  CHECK_EQ(packet.status, ' ');
  CHECK_EQ(packet.timeMs, 599999);

  // Timer cũ gửi 5 chữ số: 1:23.45, 64 + 15 = 79 = 'O'.
  CHECK(decodeText("I12345O\r", packet));
  CHECK_EQ(packet.timeMs, 83450);

  CHECK(decodeText("A000000@\r", packet));
  CHECK_EQ(packet.timeMs, 0);

  CHECK(!decodeText("S012345P\r", packet));    // Sai checksum
  CHECK(!decodeText("X012345O\r", packet));    // Trạng thái lạ
  CHECK(!decodeText("S060000F\r", packet));    // 60 giây
  CHECK(!decodeText("S01234J\n\n", packet));   // Dòng trống sau gói
  CHECK(!decodeText("S01A345O\r", packet));    // Không phải chữ số
  CHECK(!decodeText("S0123456U\r", packet));   // Quá dài
  CHECK(!decodeText("S0123J\r", packet));      // Quá ngắn
  CHECK(!decodeText("\r\n\r\n", packet));

  // Rác hoặc nửa gói đứng trước không làm hỏng gói sau.
  CHECK(decodeText("2345O\r\nS012345O\r", packet));
  CHECK(decodeText("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\rS012345O\r", packet));
  CHECK_EQ(packet.timeMs, 12345);
}

void testBuildRoundTrip() {
  const char statuses[] = " SILRCA";
  uint32_t bad = 0;
  for (uint32_t ms = 0; ms < 600000; ++ms) {
    char bytes[kStackmatPacketBytes];
    const char status = statuses[ms % 7];
    buildStackmatPacket(status, ms, bytes);
    StackmatDecoder decoder;
    StackmatPacket packet = {'?', 0};
    uint32_t decoded = 0;
    for (char value : bytes) {
      decoded += decoder.feed(value, packet) ? 1 : 0;
    }
    bad += (decoded != 1 || packet.status != status || packet.timeMs != ms) ? 1 : 0;
  }
  CHECK_EQ(bad, 0);

  char bytes[kStackmatPacketBytes];
  buildStackmatPacket('S', 12345, bytes);
  CHECK(memcmp(bytes, "S012345O\r\n", kStackmatPacketBytes) == 0);
}

#ifdef ORIGINAL_SKETCH
// Đưa cùng một dòng byte vào sketch gốc và bộ giải mã mới, kết quả phải giống hệt nhau.
void testAgainstOriginalSketch() {
  Random random = {20261229};
  StackmatDecoder decoder;
  uint32_t accepted = 0;
  uint32_t differences = 0;
  for (int round = 0; round < 400000; ++round) {
    char bytes[kStackmatPacketBytes];
    buildStackmatPacket(" SILRCA"[random.below(7)], random.below(600000), bytes);
    size_t length = kStackmatPacketBytes;
    if (random.below(4) == 0) {  // Gói 5 chữ số: bỏ chữ số cuối, sửa checksum.
      bytes[7] = static_cast<char>(bytes[7] - (bytes[6] - '0'));
      memmove(bytes + 6, bytes + 7, 3);
      length -= 1;
    }
    if (random.below(3) == 0) {
      bytes[random.below(static_cast<uint32_t>(length))] = static_cast<char>(random.below(256));
    }
    for (size_t index = 0; index < length; ++index) {
      const char value = bytes[index];
      const bool ends = value == '\r' || value == '\n';
      unsigned long expectedMs = 0;
      const bool expected = ends && original::decodePacket(expectedMs);
      const char expectedStatus = original::packet[0];
      original::readStackmatByte(value);

      StackmatPacket packet = {'?', 0};
      const bool actual = decoder.feed(value, packet);
      accepted += actual ? 1 : 0;
      if (actual != expected ||
          (actual && (packet.timeMs != expectedMs || packet.status != expectedStatus))) {
        ++differences;
      }
    }
  }
  CHECK_EQ(differences, 0);
  CHECK(accepted > 200000);
}
#endif

// ---------- Máy trạng thái ----------

// Gửi gói cách nhau 100 ms như timer thật và đếm số lần giải được chốt.
struct TimerRun {
  StackmatTimer timer;
  uint32_t nowMs = 5000;
  uint32_t solves = 0;

  void send(char status, uint32_t timeMs) {
    nowMs += 100;
    solves += timer.onPacket(StackmatPacket{status, timeMs}, nowMs) ? 1 : 0;
    solves += timer.tick(nowMs) ? 1 : 0;
  }
  void silence(uint32_t durationMs) {
    for (uint32_t waited = 0; waited < durationMs; waited += 50) {
      nowMs += 50;
      solves += timer.tick(nowMs) ? 1 : 0;
    }
  }
  TimerPhase phase() const { return timer.view().phase; }
};

void testNormalSolve() {
  TimerRun run;
  CHECK(run.phase() == TimerPhase::NoSignal);
  run.send('I', 0);
  CHECK(run.phase() == TimerPhase::Idle);
  run.send('L', 0);
  run.send('L', 0);
  CHECK(run.phase() == TimerPhase::Hands);
  CHECK_EQ(run.timer.view().hands, kLeftHand);
  run.send('C', 0);
  CHECK_EQ(run.timer.view().hands, kLeftHand);  // Mới một gói, giữ như trước.
  run.send('C', 0);
  CHECK(run.phase() == TimerPhase::Hands);
  CHECK_EQ(run.timer.view().hands, kLeftHand | kRightHand);
  run.send('A', 0);
  CHECK(run.phase() == TimerPhase::Hands);
  run.send('A', 0);
  CHECK(run.phase() == TimerPhase::Ready);
  run.send(' ', 40);
  CHECK(run.phase() == TimerPhase::Running);
  run.send(' ', 140);
  CHECK_EQ(run.timer.view().timeMs, 140);
  run.send('S', 217);
  CHECK(run.phase() == TimerPhase::Running);  // Mới một gói, chưa chốt.
  CHECK_EQ(run.solves, 0);
  run.send('S', 217);
  CHECK(run.phase() == TimerPhase::Stopped);
  CHECK_EQ(run.solves, 1);
  CHECK_EQ(run.timer.solveMs(), 217);
  for (int index = 0; index < 20; ++index) {
    run.send("SLRC"[index % 4], 217);  // Tay còn đặt trên timer.
  }
  CHECK(run.phase() == TimerPhase::Stopped);
  CHECK_EQ(run.solves, 1);
  run.send('I', 0);
  CHECK(run.phase() == TimerPhase::Idle);
  CHECK_EQ(run.solves, 1);

  // Lượt sau trùng đúng giờ lượt trước vẫn là một lần giải mới.
  run.send(' ', 100);
  run.send('S', 217);
  run.send('S', 217);
  CHECK_EQ(run.solves, 2);
}

void testHandsWhileRunning() {
  TimerRun run;
  run.send('A', 0);
  run.send(' ', 100);
  run.send('L', 200);
  run.send('R', 300);
  CHECK(run.phase() == TimerPhase::Running);
  run.send(' ', 400);
  CHECK_EQ(run.solves, 0);
  // Timer báo hai tay thay vì "S" lúc vừa dừng: giờ đứng yên nên vẫn chốt.
  run.send('C', 480);
  CHECK(run.phase() == TimerPhase::Running);
  run.send('C', 480);
  CHECK(run.phase() == TimerPhase::Stopped);
  CHECK_EQ(run.solves, 1);
  CHECK_EQ(run.timer.solveMs(), 480);
  run.send('S', 480);
  CHECK_EQ(run.solves, 1);
}

// G5 chỉ gửi 'I' và ' ', nhưng lâu lâu một bit sai làm 'I' thành 'A': web không được nháy đèn xanh.
void testStrayReadyPacket() {
  TimerRun run;
  run.send('A', 0);  // Ngay gói đầu tiên sau khi bật.
  CHECK(run.phase() == TimerPhase::Idle);
  run.send('I', 0);
  run.send('A', 0);
  CHECK(run.phase() == TimerPhase::Idle);
  CHECK_EQ(run.timer.view().hands, 0);
  run.send('I', 0);
  run.send(' ', 100);
  run.send('I', 217);
  run.send('I', 217);
  run.send('A', 0);  // Ngay lúc vừa reset.
  CHECK(run.phase() == TimerPhase::Idle);
  CHECK_EQ(run.solves, 1);
}

// Lượt 2.215 giây ghi từ G5 thật: gói hỏng đã bỏ, gói đầu tiên sau khi dừng bị sai trạng thái.
void testRecordedG5Solve() {
  TimerRun run;
  run.send('I', 0);
  run.send('I', 0);
  for (uint32_t ms = 112; ms < 2200; ms += 111) {
    run.send(' ', ms);
    CHECK(run.phase() == TimerPhase::Running);
  }
  run.send('A', 2215);
  CHECK_EQ(run.solves, 0);
  run.silence(200);
  run.send('I', 2215);
  CHECK(run.phase() == TimerPhase::Stopped);
  for (int index = 0; index < 5; ++index) {
    run.send('I', 2215);
  }
  run.send('I', 0);
  CHECK(run.phase() == TimerPhase::Idle);
  CHECK_EQ(run.solves, 1);
  CHECK_EQ(run.timer.solveMs(), 2215);
}

void testCorruptStatusByte() {
  TimerRun run;
  run.send(' ', 100);
  run.send('S', 200);  // Byte trạng thái hỏng giữa lúc chạy.
  run.send(' ', 300);
  CHECK(run.phase() == TimerPhase::Running);
  CHECK_EQ(run.solves, 0);
  run.send('S', 350);
  run.send('S', 350);
  CHECK_EQ(run.solves, 1);
  run.send(' ', 350);  // Hỏng lúc đã dừng: không được coi là chạy lại.
  run.send('S', 350);
  run.send('S', 350);
  CHECK(run.phase() == TimerPhase::Stopped);
  CHECK_EQ(run.solves, 1);
}

void testFastReset() {
  TimerRun run;
  run.send(' ', 900);
  run.send('S', 950);
  run.send('I', 0);
  CHECK_EQ(run.solves, 1);
  CHECK_EQ(run.timer.solveMs(), 950);
  CHECK(run.phase() == TimerPhase::Idle);
  run.send('I', 0);
  CHECK_EQ(run.solves, 1);
}

void testResultAlreadyOnScreen() {
  // ESP32 khởi động khi timer đang hiện kết quả cũ: hiện ra nhưng không ghi.
  TimerRun run;
  run.send('S', 8000);
  run.send('S', 8000);
  CHECK(run.phase() == TimerPhase::Stopped);
  CHECK_EQ(run.solves, 0);
  // Khởi động giữa lúc đang giải thì vẫn lấy được kết quả.
  TimerRun late;
  late.send(' ', 7000);
  late.send('S', 7050);
  late.send('S', 7050);
  CHECK_EQ(late.solves, 1);
}

void testSignalLoss() {
  TimerRun run;
  run.send('I', 0);
  run.silence(StackmatTimer::kSignalTimeoutMs - 100);
  CHECK(run.phase() == TimerPhase::Idle);
  run.silence(200);
  CHECK(run.phase() == TimerPhase::NoSignal);
  CHECK_EQ(run.timer.view().timeMs, 0);

  // Mất tín hiệu giữa lúc chạy, có lại khi đã dừng.
  run.send(' ', 1000);
  run.silence(5000);
  CHECK(run.phase() == TimerPhase::NoSignal);
  run.send('S', 5500);
  run.send('S', 5500);
  CHECK_EQ(run.solves, 1);

  // Mất rồi có lại, vẫn giờ cũ: không ghi thêm.
  run.silence(5000);
  run.send('S', 5500);
  run.send('S', 5500);
  CHECK(run.phase() == TimerPhase::Stopped);
  CHECK_EQ(run.solves, 1);

  // Cả một lượt giải diễn ra lúc mất tín hiệu.
  run.silence(5000);
  run.send('S', 3210);
  run.send('S', 3210);
  CHECK_EQ(run.solves, 2);
  CHECK_EQ(run.timer.solveMs(), 3210);

  // Chỉ kịp thấy một gói dừng rồi timer tắt.
  run.send('I', 0);
  run.send(' ', 700);
  run.send('S', 777);
  run.silence(5000);
  CHECK_EQ(run.solves, 3);
  CHECK_EQ(run.timer.solveMs(), 777);
  CHECK(run.phase() == TimerPhase::NoSignal);
}

void testClockWrap() {
  // millis() quay về 0 sau khoảng 49 ngày.
  TimerRun run;
  run.nowMs = 0xFFFFFF00u;
  run.send(' ', 100);
  run.send(' ', 200);
  run.send(' ', 300);
  CHECK(run.nowMs < 1000);
  CHECK(run.phase() == TimerPhase::Running);
  run.silence(StackmatTimer::kSignalTimeoutMs + 100);
  CHECK(run.phase() == TimerPhase::NoSignal);
}

// ---------- Nguồn thật, nguồn giả ----------

void sendReal(TimerHub &hub, char status, uint32_t timeMs, uint32_t nowMs) {
  char bytes[kStackmatPacketBytes];
  buildStackmatPacket(status, timeMs, bytes);
  for (char value : bytes) {
    hub.feedReal(value, nowMs);
  }
}

// Chạy timer giả như trong loop() của sketch. Ghi lại các pha đã đi qua.
uint32_t runFake(TimerHub &hub, FakeStackmat &fake, uint32_t &nowMs, uint32_t durationMs) {
  uint32_t seenPhases = 0;
  for (uint32_t elapsed = 0; elapsed < durationMs; ++elapsed) {
    ++nowMs;
    char bytes[kStackmatPacketBytes];
    if (fake.poll(nowMs, bytes)) {
      for (char value : bytes) {
        hub.feedFake(value, nowMs);
      }
    }
    hub.tick(nowMs);
    seenPhases |= 1u << static_cast<uint32_t>(hub.view().phase);
  }
  return seenPhases;
}

void testFakeSolve() {
  TimerHub hub;
  FakeStackmat fake;
  uint32_t nowMs = 1000;
  fake.start(4321, nowMs);
  const uint32_t phases = runFake(hub, fake, nowMs, 6500);
  CHECK_EQ(phases, 0x3E);  // Đủ các pha từ Idle tới Stopped, không lần nào mất tín hiệu.
  CHECK(hub.view().phase == TimerPhase::Stopped);
  CHECK(hub.simulated());
  CHECK_EQ(hub.solveCount(), 1);
  CHECK_EQ(hub.recent(0).timeMs, 4321);
  CHECK(hub.recent(0).simulated);
  runFake(hub, fake, nowMs, 8000);
  CHECK(!fake.active());
  CHECK(hub.view().phase == TimerPhase::NoSignal);
  CHECK(!hub.simulated());
  CHECK_EQ(hub.solveCount(), 1);

  fake.start(3000, nowMs);
  runFake(hub, fake, nowMs, 15000);
  CHECK_EQ(hub.solveCount(), 2);
}

void testRealTimerLocksFake() {
  TimerHub hub;
  FakeStackmat fake;
  uint32_t nowMs = 1000;
  fake.start(4000, nowMs);
  runFake(hub, fake, nowMs, 5000);
  CHECK(hub.view().phase == TimerPhase::Running);
  CHECK(hub.simulated());

  // Byte nhiễu từ chân chưa cắm dây không được coi là timer thật.
  for (int index = 0; index < 100; ++index) {
    hub.feedReal(static_cast<char>(index * 37), nowMs);
  }
  CHECK(!hub.realSeen());

  // Cắm timer thật giữa lượt giả: lượt giả biến mất, không để lại kết quả.
  hub.feedReal('\r', nowMs);
  sendReal(hub, 'I', 0, nowMs);
  CHECK(hub.realSeen());
  CHECK(!hub.simulated());
  CHECK(hub.view().phase == TimerPhase::Idle);
  runFake(hub, fake, nowMs, 1000);
  CHECK(hub.view().phase == TimerPhase::Idle);
  CHECK_EQ(hub.solveCount(), 0);

  sendReal(hub, ' ', 500, nowMs += 100);
  sendReal(hub, 'S', 555, nowMs += 100);
  sendReal(hub, 'S', 555, nowMs += 100);
  CHECK_EQ(hub.solveCount(), 1);
  CHECK(!hub.recent(0).simulated);

  // Timer thật tắt đi thì giả lập vẫn bị khoá.
  FakeStackmat second;
  second.start(3000, nowMs);
  runFake(hub, second, nowMs, 12000);
  CHECK(hub.view().phase == TimerPhase::NoSignal);
  CHECK_EQ(hub.solveCount(), 1);
}

void testHistory() {
  TimerHub hub;
  CHECK_EQ(hub.recent(0).seq, 0);
  uint32_t nowMs = 0;
  const uint32_t total = TimerHub::kHistorySize + 3;
  for (uint32_t solve = 1; solve <= total; ++solve) {
    sendReal(hub, 'I', 0, nowMs += 100);
    sendReal(hub, 'S', solve * 1000, nowMs += 100);
    sendReal(hub, 'S', solve * 1000, nowMs += 100);
    CHECK_EQ(hub.solveCount(), solve);
  }
  for (size_t age = 0; age < TimerHub::kHistorySize; ++age) {
    CHECK_EQ(hub.recent(age).seq, total - age);
    CHECK_EQ(hub.recent(age).timeMs, (total - age) * 1000);
  }
  CHECK_EQ(hub.recent(TimerHub::kHistorySize).seq, 0);
}

// ---------- Thử dây ----------

enum class Wire { Good, Late, Cut, Loose, Garbled, RealTimer };

// Mô phỏng đường dây 1200 baud: mỗi byte mất 1/120 giây. Late: ESP32 bận nên đọc trễ thêm.
WireTestResult runWireTest(Wire wire, TimerHub &hub, WireTest &test, uint32_t &elapsedMs) {
  static char line[4096];
  static uint32_t arrivalMs[4096];  // Tính từ đầu bài thử.
  const uint32_t delayMs = wire == Wire::Late ? 60 : 0;
  size_t written = 0;
  size_t read = 0;
  uint32_t nowMs = 0xFFFFFF00u;  // millis() quay vòng ngay trong bài thử.
  uint32_t lineFreeTicks = 0;  // 1 tick = 1/120 giây
  FakeStackmat fake;
  fake.start(5678, nowMs);
  test.start(nowMs);
  for (elapsedMs = 0; elapsedMs < 30000; ++elapsedMs, ++nowMs) {
    char bytes[kStackmatPacketBytes];
    if (fake.poll(nowMs, bytes)) {
      test.onSent(bytes);
      if (wire == Wire::RealTimer && test.sent() == 5) {
        buildStackmatPacket('S', 9870, bytes);
      }
      const uint32_t nowTicks = (elapsedMs * 120 + 999) / 1000;
      if (lineFreeTicks < nowTicks) {
        lineFreeTicks = nowTicks;
      }
      const bool lost = wire == Wire::Cut || (wire == Wire::Loose && test.sent() % 9 == 0);
      for (char value : bytes) {
        if (!lost && written < sizeof(line)) {
          line[written] = wire == Wire::Garbled ? static_cast<char>(~value) : value;
          arrivalMs[written++] = ++lineFreeTicks * 1000 / 120 + delayMs;
        }
      }
    }
    while (read < written && elapsedMs >= arrivalMs[read]) {
      const char value = line[read++];
      if (test.onReceived(value)) {
        hub.feedFake(value, nowMs);
      }
    }
    hub.tick(nowMs);
    const WireTestResult result = test.check(nowMs, fake.active());
    if (result != WireTestResult::Running) {
      return result;
    }
  }
  return WireTestResult::Running;
}

void testWire() {
  uint32_t elapsedMs = 0;
  {
    TimerHub hub;
    WireTest test;
    CHECK(runWireTest(Wire::Good, hub, test, elapsedMs) == WireTestResult::Passed);
    CHECK_EQ(test.received(), test.sent());
    CHECK(test.sent() > 100);
    CHECK_EQ(hub.solveCount(), 1);
    CHECK_EQ(hub.recent(0).timeMs, 5678);
    CHECK(hub.recent(0).simulated);
    CHECK(!hub.realSeen());
    CHECK(!test.active());
  }
  {
    TimerHub hub;
    WireTest test;
    CHECK(runWireTest(Wire::Late, hub, test, elapsedMs) == WireTestResult::Passed);
    CHECK_EQ(hub.solveCount(), 1);
  }
  {
    TimerHub hub;
    WireTest test;
    CHECK(runWireTest(Wire::Cut, hub, test, elapsedMs) == WireTestResult::Silent);
    CHECK_EQ(elapsedMs, WireTest::kGiveUpMs);
    CHECK_EQ(hub.solveCount(), 0);
  }
  {
    TimerHub hub;
    WireTest test;
    CHECK(runWireTest(Wire::Garbled, hub, test, elapsedMs) == WireTestResult::Unreadable);
  }
  {
    TimerHub hub;
    WireTest test;
    CHECK(runWireTest(Wire::Loose, hub, test, elapsedMs) == WireTestResult::Lossy);
    CHECK(test.received() < test.sent());
  }
  {
    // Gói của timer thật không được ghi thành giờ giả.
    TimerHub hub;
    WireTest test;
    CHECK(runWireTest(Wire::RealTimer, hub, test, elapsedMs) == WireTestResult::OtherSource);
    CHECK_EQ(hub.solveCount(), 0);
    CHECK_EQ(hub.view().timeMs, 0);
  }
}

// ---------- Định dạng BLE ----------

void testProtocolBytes() {
  TimerHub hub;
  uint8_t status[kStatusBytes];
  encodeStatus(hub, status);
  const uint8_t empty[kStatusBytes] = {1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0};
  CHECK(memcmp(status, empty, sizeof(empty)) == 0);

  sendReal(hub, ' ', 83000, 100);
  sendReal(hub, 'S', 83456, 200);
  sendReal(hub, 'S', 83456, 300);
  sendReal(hub, 'C', 83456, 400);
  encodeStatus(hub, status);
  // 83456 = 0x00014600.
  const uint8_t stopped[kStatusBytes] = {1, 5, 3, 'C', 0x00, 0x46, 0x01, 0x00, 1, 0, 0, 0};
  CHECK(memcmp(status, stopped, sizeof(stopped)) == 0);

  uint8_t history[kHistoryBytes];
  encodeHistory(hub, 0xA1B2C3D4u, history);
  const uint8_t newest[kSolveBytes] = {1,    0, 0, 0, 0xD4, 0xC3, 0xB2, 0xA1,
                                       1,    0, 0, 0, 0x00, 0x46, 0x01, 0x00};
  const uint8_t blank[kSolveBytes] = {1, 0, 0, 0, 0xD4, 0xC3, 0xB2, 0xA1};
  CHECK(memcmp(history, newest, sizeof(newest)) == 0);
  CHECK(memcmp(history + kSolveBytes, blank, sizeof(blank)) == 0);
  CHECK(memcmp(history + kHistoryBytes - kSolveBytes, blank, sizeof(blank)) == 0);

  TimerHub fakeHub;
  FakeStackmat fake;
  uint32_t nowMs = 0;
  fake.start(3000, nowMs);
  runFake(fakeHub, fake, nowMs, 6000);
  encodeStatus(fakeHub, status);
  CHECK_EQ(status[2], kFlagSimulated);
  encodeHistory(fakeHub, 1, history);
  CHECK_EQ(history[1], kFlagSimulated);
}

// ---------- Đường truyền xấu ----------

// Nhiều lượt giải ngẫu nhiên, rơi gói và hỏng byte. Mỗi lượt phải được ghi đúng một lần.
void testNoisyLine() {
  Random random = {987654321};
  uint32_t wrongSessions = 0;
  uint32_t totalSolves = 0;
  for (int session = 0; session < 3000; ++session) {
    TimerHub hub;
    uint32_t nowMs = random.next();
    bool wrong = false;
    const auto send = [&](char status, uint32_t timeMs) {
      nowMs += 100;
      if (random.below(100) < 15) {
        return;  // Rơi cả gói.
      }
      char bytes[kStackmatPacketBytes];
      buildStackmatPacket(status, timeMs, bytes);
      if (random.below(100) < 10) {
        bytes[random.below(kStackmatPacketBytes)] = static_cast<char>(random.below(256));
      }
      for (char value : bytes) {
        hub.feedReal(value, nowMs);
      }
      hub.tick(nowMs);
    };
    for (uint32_t solve = 1; solve <= 5; ++solve) {
      const uint32_t solveMs = 500 + random.below(8000);
      for (int index = 0; index < 12; ++index) {
        send("IILLCCAAAAAA"[index], 0);
      }
      for (uint32_t ms = 1 + random.below(99); ms < solveMs; ms += 100) {
        send(random.below(20) == 0 ? 'R' : ' ', ms);
      }
      for (int index = 0; index < 20; ++index) {
        send(index < 3 ? "CLR"[random.below(3)] : 'S', solveMs);
      }
      wrong = wrong || hub.solveCount() != solve || hub.recent(0).timeMs != solveMs;
      ++totalSolves;
    }
    wrongSessions += wrong ? 1 : 0;
  }
  CHECK_EQ(wrongSessions, 0);
  CHECK_EQ(totalSolves, 15000);
}

void run(const char *name, void (*test)()) {
  const int before = failures;
  test();
  printf("%s  %s\n", failures == before ? "dat" : "SAI", name);
}

}  // namespace

int main() {
  run("giai ma goi", testDecoder);
  run("dung goi roi giai ma lai, du 600000 gia tri", testBuildRoundTrip);
#ifdef ORIGINAL_SKETCH
  run("khop voi sketch goc tren 400000 goi", testAgainstOriginalSketch);
#endif
  run("mot luot giai binh thuong", testNormalSolve);
  run("cham tay luc dang chay", testHandsWhileRunning);
  run("byte trang thai bi hong", testCorruptStatusByte);
  run("goi den xanh le", testStrayReadyPacket);
  run("luot giai ghi tu G5 that", testRecordedG5Solve);
  run("reset ngay sau khi dung", testFastReset);
  run("ket qua cu con tren man hinh", testResultAlreadyOnScreen);
  run("mat tin hieu", testSignalLoss);
  run("millis() quay vong", testClockWrap);
  run("luot giai gia lap", testFakeSolve);
  run("timer that khoa gia lap", testRealTimerLocksFake);
  run("lich su 8 lan giai", testHistory);
  run("thu day", testWire);
  run("tung byte cua goi BLE", testProtocolBytes);
  run("duong truyen xau, 15000 luot giai", testNoisyLine);
  printf("%d phep kiem tra, %d sai\n", checks, failures);
  return failures == 0 ? 0 : 1;
}
