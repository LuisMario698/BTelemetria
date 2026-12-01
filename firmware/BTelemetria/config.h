#pragma once
// =============================================================================
//  BTelemetria — configuración del carrito
//  >>> VERIFICA LOS PINES CON LA SERIGRAFÍA DE TU PLACA ANTES DE CARGAR <<<
//  Usa la pestaña "Calibración" de la página (prueba de motores y lectura en
//  vivo) para confirmar que todo está bien conectado.
// =============================================================================

// ---------------------------------------------------------------- Bluetooth
// El HC-05 viene a 9600 por defecto. Configúralo una vez a 115200 con el
// comando AT:  AT+UART=115200,0,0   (ver README).
#define SERIAL_BAUD 115200

// ---------------------------------------------------------------- TB6612FNG
// Motor A = izquierdo, Motor B = derecho. Los pines PWM deben ser 3, 5, 6, 9, 10 u 11.
#define PIN_PWMA 5
#define PIN_AIN1 4
#define PIN_AIN2 7
#define PIN_PWMB 6
#define PIN_BIN1 8
#define PIN_BIN2 9
#define PIN_STBY -1   // -1 si STBY está puenteado a 5V en la placa

// Si un motor gira al revés, pon 1 en el que corresponda
#define INVERT_LEFT 0
#define INVERT_RIGHT 0

// ---------------------------------------------------------------- Sensores
#define SENSOR_COUNT 8
// Sensor 0 = el de la IZQUIERDA visto desde atrás del carrito
#define SENSOR_PINS {A0, A1, A2, A3, A4, A5, A6, A7}
// Si en la página la barra de sensores aparece al revés (izq <-> der), pon 1
#define REVERSE_SENSOR_ORDER 0
// Si la línea se ve como valores BAJOS y el fondo como ALTOS, pon 1
// (depende de si la pista es línea blanca sobre negro o negra sobre blanco)
#define INVERT_READINGS 0
// Pin que enciende los LEDs IR de la regleta (-1 si siempre están encendidos)
#define PIN_EMITTER -1
// ADC más rápido (prescaler 32, ~30 us por lectura). 0 = el de Arduino (~112 us)
#define FAST_ADC 1

// ---------------------------------------------------------------- Botón / arranque
#define PIN_BUTTON 12          // botón de la placa (a GND, con pull-up interno)
#define BUTTON_LONG_MS 800     // pulsación larga = calibrar
// Módulo de arranque de competencia (header D10: 5V GND GO RDY).
// Déjalo en -1 si no lo tienes conectado: un pin al aire puede arrancar el carrito solo.
#define PIN_START_MODULE -1
#define START_MODULE_ACTIVE HIGH
#define PIN_LED 13

// ---------------------------------------------------------------- Batería
// Pin analógico con divisor de voltaje hacia la LiPo (-1 = no se mide).
// Todos los A0-A7 están ocupados por la regleta; solo úsalo si liberas uno.
#define PIN_BATTERY -1
#define BATTERY_DIVIDER 2.0    // (R1 + R2) / R2

// ---------------------------------------------------------------- Control
#define CONTROL_PERIOD_US 2000 // lazo a 500 Hz
#define LINE_NOISE 50          // lecturas menores se ignoran (0-1000)
#define LOST_THRESHOLD 200     // si ningún sensor supera esto, la línea está perdida
#define LOST_STOP_MS 1500      // detener si se pierde la línea más de esto (0 = nunca)
#define INTEGRAL_LIMIT 50000.0
#define CALIB_TIME_MS 3000
#define AUTO_CAL_SPIN 0        // 1 = el carrito gira solo durante la calibración
#define AUTO_CAL_PWM 90
// Paro si no llega ningún comando por Bluetooth en este tiempo mientras corre.
// La página manda $PING cada segundo. 0 = desactivado (recomendado en competencia).
#define LINK_WATCHDOG_MS 0

// ---------------------------------------------------------------- Valores por defecto
#define DEFAULT_KP 0.08
#define DEFAULT_KI 0.0
#define DEFAULT_KD 4.0
#define DEFAULT_VBASE 140
#define DEFAULT_VMAX 230
#define DEFAULT_RATE 50
