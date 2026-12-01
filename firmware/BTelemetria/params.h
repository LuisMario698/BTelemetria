#pragma once
#include <Arduino.h>
#include "config.h"

struct Params {
  float kp;
  float ki;
  float kd;
  int16_t vbase;
  int16_t vmax;
  uint8_t rate;
};

struct Calibration {
  uint16_t min[SENSOR_COUNT];
  uint16_t max[SENSOR_COUNT];
  bool valid;
};

extern Params params;
extern Calibration calib;

void paramsDefaults();
bool paramsLoad();   // true si había datos válidos en EEPROM
void paramsSave();
// Cambia un parámetro por nombre ("kp", "vbase"...). false si la clave no existe.
bool paramsSet(const char *key, float value);
