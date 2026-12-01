#pragma once
#include <Arduino.h>

void motorsInit();
// -255..255 por motor (negativo = reversa)
void motorsSet(int left, int right);
void motorsStop();
