#include "params.h"
#include <EEPROM.h>
#include <stddef.h>

Params params;
Calibration calib;

static const uint16_t MAGIC = 0xB7E1;
static const uint8_t VERSION = 1;

struct Stored {
  uint16_t magic;
  uint8_t version;
  Params params;
  Calibration calib;
  uint8_t checksum;
};

static uint8_t checksumOf(const Stored &s) {
  const uint8_t *p = (const uint8_t *)&s;
  uint8_t cs = 0;
  for (size_t i = 0; i < offsetof(Stored, checksum); i++) cs = (cs << 1 | cs >> 7) ^ p[i];
  return cs;
}

void paramsDefaults() {
  params.kp = DEFAULT_KP;
  params.ki = DEFAULT_KI;
  params.kd = DEFAULT_KD;
  params.vbase = DEFAULT_VBASE;
  params.vmax = DEFAULT_VMAX;
  params.rate = DEFAULT_RATE;
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    calib.min[i] = 0;
    calib.max[i] = 1023;
  }
  calib.valid = false;
}

bool paramsLoad() {
  Stored s;
  EEPROM.get(0, s);
  if (s.magic != MAGIC || s.version != VERSION || s.checksum != checksumOf(s)) return false;
  params = s.params;
  calib = s.calib;
  params.rate = constrain(params.rate, 5, 100);
  return true;
}

void paramsSave() {
  Stored s;
  s.magic = MAGIC;
  s.version = VERSION;
  s.params = params;
  s.calib = calib;
  s.checksum = checksumOf(s);
  EEPROM.put(0, s); // put() solo escribe los bytes que cambiaron
}

bool paramsSet(const char *key, float v) {
  if (!strcmp(key, "kp")) params.kp = max(0.0f, v);
  else if (!strcmp(key, "ki")) params.ki = max(0.0f, v);
  else if (!strcmp(key, "kd")) params.kd = max(0.0f, v);
  else if (!strcmp(key, "vbase")) params.vbase = constrain((int)v, -255, 255);
  else if (!strcmp(key, "vmax")) params.vmax = constrain((int)v, 0, 255);
  else if (!strcmp(key, "rate")) params.rate = constrain((int)v, 5, 100);
  else return false;
  return true;
}
