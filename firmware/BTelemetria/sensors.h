#pragma once
#include <Arduino.h>
#include "config.h"

struct LineReading {
  uint16_t value[SENSOR_COUNT]; // calibrado 0-1000 (1000 = línea)
  uint16_t raw[SENSOR_COUNT];   // ADC crudo 0-1023
  int16_t position;             // 0 .. (SENSOR_COUNT-1)*1000
  bool lost;
};

void sensorsInit();
void sensorsReadRaw(uint16_t raw[SENSOR_COUNT]);
void sensorsCalibrationReset();
void sensorsCalibrationUpdate(const uint16_t raw[SENSOR_COUNT]);
void sensorsRead(LineReading &r);
