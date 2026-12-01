#include "motors.h"
#include "config.h"

static void drive(uint8_t pwm, uint8_t in1, uint8_t in2, int speed, bool invert) {
  if (invert) speed = -speed;
  speed = constrain(speed, -255, 255);
  if (speed >= 0) {
    digitalWrite(in1, HIGH);
    digitalWrite(in2, LOW);
  } else {
    digitalWrite(in1, LOW);
    digitalWrite(in2, HIGH);
  }
  analogWrite(pwm, abs(speed));
}

void motorsInit() {
  uint8_t pins[] = {PIN_PWMA, PIN_AIN1, PIN_AIN2, PIN_PWMB, PIN_BIN1, PIN_BIN2};
  for (uint8_t p : pins) pinMode(p, OUTPUT);
#if PIN_STBY >= 0
  pinMode(PIN_STBY, OUTPUT);
  digitalWrite(PIN_STBY, HIGH);
#endif
  motorsStop();
}

void motorsSet(int left, int right) {
  drive(PIN_PWMA, PIN_AIN1, PIN_AIN2, left, INVERT_LEFT);
  drive(PIN_PWMB, PIN_BIN1, PIN_BIN2, right, INVERT_RIGHT);
}

void motorsStop() {
  // Freno activo: IN1 = IN2 = HIGH
  digitalWrite(PIN_AIN1, HIGH);
  digitalWrite(PIN_AIN2, HIGH);
  digitalWrite(PIN_BIN1, HIGH);
  digitalWrite(PIN_BIN2, HIGH);
  analogWrite(PIN_PWMA, 0);
  analogWrite(PIN_PWMB, 0);
}
