// =============================================================================
//  BTelemetria — Seguidor de línea con telemetría por Bluetooth (HC-05)
//  Arduino Nano + TB6612FNG + regleta de 8 sensores analógicos
//
//  Protocolo (115200 baud, texto):  $CUERPO*XX\n
//    Carrito -> PC:  $T telemetría · $P parámetros · $C calibración
//                    $A confirmación · $E error · $L log · $O pong
//    PC -> carrito:  $SET,kp,0.08  $GET  $SAVE  $LOAD  $CAL  $GETCAL
//                    $START  $STOP  $RATE,50  $PING,123  $MOT,120,-120
//
//  Los pines y opciones están en config.h
// =============================================================================
#include "config.h"
#include "motors.h"
#include "params.h"
#include "protocol.h"
#include "sensors.h"

enum State : uint8_t { IDLE = 0, CALIB = 1, READY = 2, RUN = 3, LOST = 4, FAILSAFE = 5 };

static State state = IDLE;
static LineReading line;
static float integral = 0;
static int16_t lastError = 0;
static int16_t pidOut = 0;
static int16_t pwmL = 0, pwmR = 0;
static uint16_t batteryMv = 0;

static uint32_t lastControlUs = 0;
static uint32_t lastTelemetryMs = 0;
static uint32_t calibUntil = 0;
static uint32_t lostSince = 0;
static uint32_t motorTestUntil = 0;
static int16_t motorTestL = 0, motorTestR = 0;

// ---------------------------------------------------------------- respuestas
static void sendParams() {
  char kp[16], ki[16], kd[16], body[80];
  protoFloat(params.kp, kp, 5);
  protoFloat(params.ki, ki, 6);
  protoFloat(params.kd, kd, 4);
  snprintf(body, sizeof(body), "P,%s,%s,%s,%d,%d,%u", kp, ki, kd, params.vbase, params.vmax, params.rate);
  protoSend(body);
}

static void sendCalibration() {
  char body[100];
  uint8_t n = snprintf(body, sizeof(body), "C");
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) n += snprintf(body + n, sizeof(body) - n, ",%u", calib.min[i]);
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) n += snprintf(body + n, sizeof(body) - n, ",%u", calib.max[i]);
  protoSend(body);
}

static void sendTelemetry() {
  char body[120];
  uint8_t n = snprintf(body, sizeof(body), "T,%lu", (unsigned long)millis());
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) n += snprintf(body + n, sizeof(body) - n, ",%u", line.value[i]);
  snprintf(body + n, sizeof(body) - n, ",%d,%d,%d,%d,%d,%u,%u", line.position, line.position - (SENSOR_COUNT - 1) * 500,
           pidOut, pwmL, pwmR, batteryMv, (unsigned)state);
  protoSend(body, true); // baja prioridad: si el Bluetooth va lento se salta una trama
}

static void ack(const char *cmd, const char *detail = nullptr) {
  char body[40];
  if (detail) snprintf(body, sizeof(body), "A,%s,%s", cmd, detail);
  else snprintf(body, sizeof(body), "A,%s", cmd);
  protoSend(body);
}

static void logMsg(const char *msg) {
  char body[72];
  snprintf(body, sizeof(body), "L,%s", msg);
  protoSend(body);
}

// ---------------------------------------------------------------- transiciones
static void startCalibration() {
  sensorsCalibrationReset();
  state = CALIB;
  calibUntil = millis() + CALIB_TIME_MS;
}

static void startRun() {
  if (state == CALIB) return;
  if (!calib.valid) logMsg("Sin calibracion: usando valores por defecto");
  integral = 0;
  lastError = 0;
  motorTestUntil = 0;
  state = RUN;
}

static void stopRun(State next = READY) {
  state = calib.valid ? next : IDLE;
  if (next == FAILSAFE) state = FAILSAFE;
  motorsStop();
  pwmL = pwmR = pidOut = 0;
}

// ---------------------------------------------------------------- comandos
static void onCommand(char *name, char *args) {
  if (!strcmp(name, "SET")) {
    char *key = args;
    char *val = strchr(args, ',');
    if (!val) return (void)protoSend("E,uso: SET,clave,valor");
    *val++ = '\0';
    for (char *p = key; *p; p++) *p = tolower(*p);
    if (!paramsSet(key, atof(val))) return (void)protoSend("E,clave desconocida");
    if (!strcmp(key, "ki")) integral = 0;
    ack("SET", key);
    sendParams();
  } else if (!strcmp(name, "GET")) {
    sendParams();
  } else if (!strcmp(name, "SAVE")) {
    paramsSave();
    ack("SAVE");
  } else if (!strcmp(name, "LOAD")) {
    if (paramsLoad()) ack("LOAD");
    else protoSend("E,EEPROM vacia");
    sendParams();
  } else if (!strcmp(name, "CAL")) {
    if (state == RUN || state == LOST) return (void)protoSend("E,deten el carrito antes de calibrar");
    startCalibration();
    ack("CAL");
  } else if (!strcmp(name, "GETCAL")) {
    sendCalibration();
  } else if (!strcmp(name, "START")) {
    if (state == CALIB) return (void)protoSend("E,espera a que termine la calibracion");
    startRun();
    ack("START");
  } else if (!strcmp(name, "STOP")) {
    stopRun();
    motorTestUntil = 0;
    ack("STOP");
  } else if (!strcmp(name, "RATE")) {
    paramsSet("rate", atof(args));
    ack("RATE");
    sendParams();
  } else if (!strcmp(name, "PING")) {
    char body[24];
    snprintf(body, sizeof(body), "O,%s", args);
    protoSend(body);
  } else if (!strcmp(name, "MOT")) {
    if (state == RUN || state == LOST || state == CALIB) return (void)protoSend("E,deten el carrito antes de probar motores");
    char *r = strchr(args, ',');
    motorTestL = constrain(atoi(args), -255, 255);
    motorTestR = r ? constrain(atoi(r + 1), -255, 255) : motorTestL;
    motorTestUntil = millis() + 1000;
    ack("MOT");
  } else {
    protoSend("E,comando desconocido");
  }
}

// ---------------------------------------------------------------- control
static void controlStep() {
  if (state == CALIB) {
    sensorsReadRaw(line.raw);
    sensorsCalibrationUpdate(line.raw);
#if AUTO_CAL_SPIN
    int dir = ((calibUntil - millis()) / 400) % 2 ? 1 : -1;
    motorsSet(dir * AUTO_CAL_PWM, -dir * AUTO_CAL_PWM);
    pwmL = dir * AUTO_CAL_PWM;
    pwmR = -pwmL;
#endif
    if ((int32_t)(millis() - calibUntil) >= 0) {
      motorsStop();
      pwmL = pwmR = 0;
      state = READY;
      logMsg("Calibracion terminada");
      sendCalibration();
    }
    return;
  }

  sensorsRead(line);

  if (state == RUN || state == LOST) {
    if (line.lost) {
      if (state != LOST) lostSince = millis();
      state = LOST;
      if (LOST_STOP_MS > 0 && millis() - lostSince > LOST_STOP_MS) {
        stopRun();
        logMsg("Linea perdida demasiado tiempo: motores detenidos");
        return;
      }
    } else {
      state = RUN;
    }
    int16_t error = line.position - (SENSOR_COUNT - 1) * 500;
    integral = constrain(integral + error, -INTEGRAL_LIMIT, INTEGRAL_LIMIT);
    float out = params.kp * error + params.ki * integral + params.kd * (error - lastError);
    lastError = error;
    pidOut = constrain(out, -510, 510);
    pwmL = constrain(params.vbase + pidOut, -params.vmax, params.vmax);
    pwmR = constrain(params.vbase - pidOut, -params.vmax, params.vmax);
    motorsSet(pwmL, pwmR);
    return;
  }

  pidOut = 0;
  if (motorTestUntil && (int32_t)(millis() - motorTestUntil) < 0) {
    pwmL = motorTestL;
    pwmR = motorTestR;
    motorsSet(pwmL, pwmR);
  } else {
    if (motorTestUntil) motorsStop();
    motorTestUntil = 0;
    pwmL = pwmR = 0;
  }
}

// ---------------------------------------------------------------- botón / módulo de arranque
static void handleButton() {
  static bool wasDown = false;
  static uint32_t downAt = 0;
  bool down = digitalRead(PIN_BUTTON) == LOW;
  uint32_t now = millis();
  if (down && !wasDown) downAt = now;
  if (!down && wasDown && now - downAt > 30) {
    if (now - downAt >= BUTTON_LONG_MS) {
      if (state != RUN && state != LOST) startCalibration();
    } else if (state == RUN || state == LOST) {
      stopRun();
    } else if (state != CALIB) {
      if (!calib.valid) startCalibration();
      else startRun();
    }
  }
  wasDown = down;

#if PIN_START_MODULE >= 0
  static int lastGo = -1;
  int go = digitalRead(PIN_START_MODULE) == START_MODULE_ACTIVE;
  if (lastGo != -1 && go != lastGo) {
    if (go) startRun();
    else stopRun();
  }
  lastGo = go;
#endif
}

static void updateBattery() {
#if PIN_BATTERY >= 0
  static uint32_t last = 0;
  if (millis() - last < 100) return;
  last = millis();
  uint16_t mv = (uint32_t)analogRead(PIN_BATTERY) * 5000UL / 1023UL * BATTERY_DIVIDER;
  batteryMv = batteryMv ? (batteryMv * 7 + mv) / 8 : mv;
#endif
}

static void updateLed() {
  uint32_t t = millis();
  bool on;
  switch (state) {
    case RUN: on = true; break;
    case CALIB: on = (t / 100) % 2; break;
    case LOST: on = (t / 50) % 2; break;
    case READY: on = (t / 1000) % 2; break;
    default: on = (t % 2000) < 80; break;
  }
  digitalWrite(PIN_LED, on);
}

// ---------------------------------------------------------------- setup / loop
void setup() {
  Serial.begin(SERIAL_BAUD);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_LED, OUTPUT);
#if PIN_START_MODULE >= 0
  pinMode(PIN_START_MODULE, INPUT);
#endif
  motorsInit();
  sensorsInit();
  paramsDefaults();
  bool loaded = paramsLoad();
  state = calib.valid ? READY : IDLE;
  protoInit(onCommand);
  logMsg(loaded ? "BTelemetria lista (parametros de EEPROM)" : "BTelemetria lista (valores por defecto)");
  sendParams();
  lastControlUs = micros();
}

void loop() {
  protoPoll();
  handleButton();
  updateBattery();

  uint32_t nowUs = micros();
  if (nowUs - lastControlUs >= CONTROL_PERIOD_US) {
    // Si el lazo se atrasó mucho, no intenta "recuperar" pasos
    lastControlUs = (nowUs - lastControlUs > CONTROL_PERIOD_US * 4) ? nowUs : lastControlUs + CONTROL_PERIOD_US;
    controlStep();
  }

#if LINK_WATCHDOG_MS > 0
  if ((state == RUN || state == LOST) && millis() - protoLastRxMs() > LINK_WATCHDOG_MS) {
    stopRun(FAILSAFE);
    logMsg("Sin enlace: failsafe");
  }
#endif

  uint32_t nowMs = millis();
  if (nowMs - lastTelemetryMs >= 1000UL / params.rate) {
    lastTelemetryMs = nowMs;
    sendTelemetry();
  }
  updateLed();
}
