#pragma once
// =============================================================================
//  Seguidor IM-HEM-101V6 — configuración de hardware
//  Pines tomados de la ficha del carrito (código v21). Ver README.
// =============================================================================

// ---------------------------------------------------------------- Bluetooth HC-05
// El HC-05 viene de fábrica a 9600. Así funciona sin configurar nada, pero la
// telemetría queda en ~8 tramas/s. Si lo subes a 115200 con el comando AT
// (AT+UART=115200,0,0, ver README) cambia esto a 115200 y tendrás 50 tramas/s.
#define SERIAL_BAUD 9600

// ---------------------------------------------------------------- Motores (TB6612FNG)
#define PWMA 5   // motor A = izquierdo (MA)
#define AIN1 9
#define AIN2 4
#define PWMB 6   // motor B = derecho (MB)
#define BIN1 8   // invertidos a propósito: el motor derecho quedó soldado al revés
#define BIN2 7   // (si lo resueldas al derecho, regresa a BIN1 7 y BIN2 8)

// El STBY del driver nunca se confirmó: estos pines se ponen en HIGH (igual que la v21).
// Por eso D13 NO se usa como LED de estado.
#define STBY_PINS {2, 3, 10, 13}
#define PIN_IR 11  // enciende los LEDs infrarrojos del sensor

// ---------------------------------------------------------------- Sensor de 8 canales
// De IZQUIERDA a DERECHA visto desde arriba: D8 ... D1
#define SENSOR_PINS {A7, A6, A5, A4, A3, A2, A1, A0}

// ---------------------------------------------------------------- Arranque
#define AUTO_START 0             // 0 = espera Start (página o botón D12); 1 = al prender espera 3 s y arranca solo (como la v21)
#define ESPERA_ARRANQUE 3000     // ms para quitar la mano antes de arrancar
#define PIN_BUTTON 12            // botón D12: arranca (con espera) / detiene
#define BUTTON_ACTIVE_LOW 1      // botón a GND con pull-up interno

// ---------------------------------------------------------------- Batería
// Pin analógico con divisor hacia la LiPo (-1 = no se mide; A0-A7 los usa el sensor)
#define PIN_BATTERY -1
#define BATTERY_DIVIDER 2.0
