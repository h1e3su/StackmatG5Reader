#include <Arduino.h>
#include <string.h>

// CJMCU-TRRS: SLEEVE -> GND, TIP -> GPIO4 (logic 3.3 V).
constexpr int kStackmatRxPin = 4;
constexpr bool kInvertRx = true;  // Use false if the input circuit inverts the signal.
constexpr unsigned long kSignalTimeoutMs = 3000;

HardwareSerial stackmat(1);

// Status, 5 or 6 ASCII digits, and checksum. CR/LF are handled separately.
char packet[8];
size_t packetLength = 0;
bool packetOverflow = false;

unsigned long lastPacketMs = 0;
unsigned long lastNoticeMs = 0;
unsigned long bytesSincePacket = 0;
bool haveReading = false;
unsigned long previousTimeMs = 0;
char previousStatus = '\0';

bool decodePacket(unsigned long &timeMs) {
  if (packetOverflow || (packetLength != 7 && packetLength != 8)) {
    return false;
  }
  if (packet[0] == '\0' || strchr(" SILRCA", packet[0]) == nullptr) {
    return false;
  }

  int checksum = 64;
  for (size_t index = 1; index < packetLength - 1; ++index) {
    const char digit = packet[index];
    if (digit < '0' || digit > '9') {
      return false;
    }
    checksum += digit - '0';
  }
  if (packet[packetLength - 1] != checksum) {
    return false;
  }

  const unsigned long minutes = packet[1] - '0';
  const unsigned long seconds = 10 * (packet[2] - '0') + (packet[3] - '0');
  if (seconds >= 60) {
    return false;
  }

  const unsigned long fractionMs = 100 * (packet[4] - '0')
                                 + 10 * (packet[5] - '0')
                                 + (packetLength == 8 ? packet[6] - '0' : 0);
  timeMs = minutes * 60000 + seconds * 1000 + fractionMs;
  return true;
}

void readStackmatByte(char value) {
  if (value != '\r' && value != '\n') {
    if (packetLength < sizeof(packet)) {
      packet[packetLength++] = value;
    } else {
      packetOverflow = true;
    }
    return;
  }

  unsigned long timeMs;
  if (decodePacket(timeMs)) {
    lastPacketMs = millis();
    bytesSincePacket = 0;

    const char status = packet[0];
    if (!haveReading || timeMs != previousTimeMs || status != previousStatus) {
      Serial.printf("G5 %lu:%02lu.%03lu | %lu ms | status=0x%02X\n",
                    timeMs / 60000, (timeMs / 1000) % 60, timeMs % 1000, timeMs,
                    static_cast<unsigned int>(status));
      previousTimeMs = timeMs;
      previousStatus = status;
      haveReading = true;
    }
  }

  packetLength = 0;
  packetOverflow = false;
}

void setup() {
  Serial.begin(115200);
  stackmat.begin(1200, SERIAL_8N1, kStackmatRxPin, -1, kInvertRx);
  Serial.printf("Stackmat G5: UART1 RX GPIO%d, 1200 baud, inverted=%s\n",
                kStackmatRxPin, kInvertRx ? "true" : "false");
}

void loop() {
  while (stackmat.available() > 0) {
    const int value = stackmat.read();
    if (value >= 0) {
      ++bytesSincePacket;
      readStackmatByte(static_cast<char>(value));
    }
  }

  const unsigned long now = millis();
  if (now - lastPacketMs >= kSignalTimeoutMs && now - lastNoticeMs >= kSignalTimeoutMs) {
    if (bytesSincePacket == 0) {
      Serial.println("No UART data. Check G5 power, cable, GND and RX pin.");
    } else {
      Serial.printf("UART received %lu bytes, no valid Stackmat packet. Check kInvertRx.\n",
                    bytesSincePacket);
    }
    lastNoticeMs = now;
    bytesSincePacket = 0;
    haveReading = false;
    packetLength = 0;
    packetOverflow = false;
  }

  delay(1);
}
