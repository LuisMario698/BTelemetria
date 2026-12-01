#include "protocol.h"

static const uint16_t TX_SIZE = 320;
static char tx[TX_SIZE];
static uint16_t txHead = 0, txTail = 0;

static char rx[72];
static uint8_t rxLen = 0;
static CommandHandler onCommand = nullptr;
static uint32_t lastRx = 0;

static uint16_t txUsed() { return (txHead - txTail + TX_SIZE) % TX_SIZE; }
static uint16_t txFree() { return TX_SIZE - 1 - txUsed(); }

static void txPut(char c) {
  tx[txHead] = c;
  txHead = (txHead + 1) % TX_SIZE;
}

void protoInit(CommandHandler handler) { onCommand = handler; }

uint32_t protoLastRxMs() { return lastRx; }

bool protoSend(const char *body, bool lowPriority) {
  uint16_t len = strlen(body) + 5; // $ * XX \n
  if (len > TX_SIZE - 1) return false;
  if (lowPriority) {
    // La telemetría se salta si no cabe, dejando lugar para las respuestas
    if (txFree() < len + 140) return false;
  } else {
    // Las respuestas a comandos nunca se pierden: si no caben, espera a que
    // salgan bytes (solo pasa con ráfagas, p. ej. $GET a 9600 baud)
    while (txFree() < len) {
      Serial.write(tx[txTail]);
      txTail = (txTail + 1) % TX_SIZE;
    }
  }
  uint8_t cs = 0;
  txPut('$');
  for (const char *p = body; *p; p++) {
    cs ^= (uint8_t)*p;
    txPut(*p);
  }
  static const char HEX_CHARS[] = "0123456789ABCDEF";
  txPut('*');
  txPut(HEX_CHARS[cs >> 4]);
  txPut(HEX_CHARS[cs & 0x0F]);
  txPut('\n');
  return true;
}

char *protoFloat(float v, char *buf, uint8_t decimals) {
  dtostrf(v, 0, decimals, buf);
  char *dot = strchr(buf, '.');
  if (dot) {
    char *end = buf + strlen(buf) - 1;
    while (end > dot && *end == '0') *end-- = '\0';
    if (end == dot) *end = '\0';
  }
  return buf;
}

static void handleLine() {
  rx[rxLen] = '\0';
  char *line = rx;
  while (*line == ' ' || *line == '$') line++;
  char *star = strchr(line, '*');
  if (star) {
    // Si trae checksum, lo verificamos; si no, se acepta (útil desde el Serial Monitor)
    uint8_t cs = 0;
    for (char *p = line; p < star; p++) cs ^= (uint8_t)*p;
    uint8_t given = (uint8_t)strtol(star + 1, nullptr, 16);
    *star = '\0';
    if (cs != given) {
      protoSend("E,checksum");
      return;
    }
  }
  if (!*line) return;
  char *args = strchr(line, ',');
  if (args) *args++ = '\0';
  else args = line + strlen(line);
  for (char *p = line; *p; p++) *p = toupper(*p);
  lastRx = millis();
  if (onCommand) onCommand(line, args);
}

void protoPoll() {
  // Transmitir sin bloquear
  int room = Serial.availableForWrite();
  while (room-- > 0 && txTail != txHead) {
    Serial.write(tx[txTail]);
    txTail = (txTail + 1) % TX_SIZE;
  }
  // Recibir
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (rxLen) handleLine();
      rxLen = 0;
    } else if (rxLen < sizeof(rx) - 1) {
      rx[rxLen++] = c;
    } else {
      rxLen = 0; // línea demasiado larga: se descarta
    }
  }
}
