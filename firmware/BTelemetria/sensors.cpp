#include "sensors.h"
#include "params.h"

static const uint8_t PINS[SENSOR_COUNT] = SENSOR_PINS;
static int16_t lastPosition = (SENSOR_COUNT - 1) * 500;

void sensorsInit() {
#if FAST_ADC
  // Prescaler 32 -> reloj ADC de 500 kHz
  ADCSRA = (ADCSRA & ~0x07) | 0x05;
#endif
#if PIN_EMITTER >= 0
  pinMode(PIN_EMITTER, OUTPUT);
  digitalWrite(PIN_EMITTER, HIGH);
#endif
}

void sensorsReadRaw(uint16_t raw[SENSOR_COUNT]) {
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
#if REVERSE_SENSOR_ORDER
    uint16_t v = analogRead(PINS[SENSOR_COUNT - 1 - i]);
#else
    uint16_t v = analogRead(PINS[i]);
#endif
    raw[i] = v;
  }
}

void sensorsCalibrationReset() {
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    calib.min[i] = 1023;
    calib.max[i] = 0;
  }
  calib.valid = false;
}

void sensorsCalibrationUpdate(const uint16_t raw[SENSOR_COUNT]) {
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    if (raw[i] < calib.min[i]) calib.min[i] = raw[i];
    if (raw[i] > calib.max[i]) calib.max[i] = raw[i];
  }
  calib.valid = true;
}

void sensorsRead(LineReading &r) {
  sensorsReadRaw(r.raw);
  uint32_t sum = 0;
  uint32_t weighted = 0;
  uint16_t best = 0;
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    int32_t span = (int32_t)calib.max[i] - calib.min[i];
    int32_t v = span > 20 ? ((int32_t)r.raw[i] - calib.min[i]) * 1000 / span : 0;
    v = constrain(v, 0, 1000);
#if INVERT_READINGS
    v = 1000 - v;
#endif
    r.value[i] = v;
    if (v > best) best = v;
    if (v > LINE_NOISE) {
      sum += v;
      weighted += (uint32_t)v * i * 1000;
    }
  }
  r.lost = best < LOST_THRESHOLD;
  if (r.lost) {
    // Recuerda de qué lado se salió para girar hacia allá
    r.position = lastPosition > (SENSOR_COUNT - 1) * 500 ? (SENSOR_COUNT - 1) * 1000 : 0;
  } else {
    r.position = weighted / sum;
    lastPosition = r.position;
  }
}
