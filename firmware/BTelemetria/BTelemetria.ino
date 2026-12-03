// =============================================================================
//  SEGUIDOR DE LINEA v21 + TELEMETRIA BLUETOOTH (HC-05)
//  Placa IM-HEM-101V6 · Arduino Nano · TB6612FNG · sensor analógico de 8 canales
//
//  La lógica de seguimiento es la misma de la v21 (tolerante a arrugas, sombras
//  y a la meta). Lo nuevo:
//   - Manda telemetría a la página BTelemetria sin frenar el lazo de control.
//   - Todos los ajustes se pueden cambiar en vivo y guardar en la EEPROM.
//   - Arranque/paro remoto, botón D12, prueba de motores y tiempos de vuelta
//     automáticos cada vez que cruza la meta.
//
//  Protocolo (texto):  $CUERPO*XX\n   (XX = XOR en hex del cuerpo)
//    Carrito -> PC: $T telemetría · $P ajustes (clave=valor) · $A ok · $E error
//                   $L mensaje ($L,LAP,ms = vuelta) · $O respuesta a PING
//    PC -> carrito: $SET,kp,0.08  $GET  $SAVE  $LOAD  $DEF  $START  $STOP
//                   $RATE,20  $PING,123  $MOT,120,-120
//  En el IDE: Placa "Arduino Nano", Procesador "ATmega328P (Old Bootloader)".
//  Desconecta el HC-05 (usa D0/D1) y pon el switch en OFF para subir el código.
// =============================================================================
#include <EEPROM.h>
#include "config.h"
#include "protocol.h"

const int sensores[8] = SENSOR_PINS;

// ----- Tiempos (iguales a la v21) -----
const unsigned long ESPERA_PERDIDA = 40;   // ms sin ver la linea antes de buscarla (ignora brincos de la lona)
const unsigned long RECTA_MIN = 150;       // ms yendo derecho para aceptar que es la linea de inicio
const unsigned long MAX_MARCA = 400;       // ms maximos pasando sobre una marca antes de considerarla perdida
const unsigned long SALIDA = 500;          // ms al arrancar en que solo sigue la linea si esta al centro
const unsigned long POST_MARCA = 200;      // ms despues de cruzar la meta en que tambien va con cuidado
const unsigned long TIEMPO_PERDIDA = 4000; // ms buscando la linea antes de detenerse
const unsigned long VUELTA_MIN = 1500;     // ms minimos entre dos cruces de meta para contar una vuelta

// ----- Ajustes que se pueden cambiar desde la página (valores = v21) -----
struct Ajustes {
  float Kp;           // fuerza de correccion
  float Kd;           // amortigua el zigzag
  int maxDerivada;    // limite del empujon de Kd
  int velRecta;       // velocidad en rectas
  int velCurva;       // velocidad dentro de las curvas
  int velMax;         // tope de una rueda hacia adelante
  int reversaMax;     // tope de reversa de la rueda de adentro
  int velGiro;        // giro en su lugar cuando pierde la linea
  float SUBIR;        // que tan rapido acelera en las rectas
  float BAJAR;        // que tan rapido frena al entrar a una curva
  int FRENA_DESDE;    // desde que tan lejos del centro empieza a frenar
  int CONTRASTE_MIN;  // diferencia minima linea/fondo para decir "veo la linea"
  float FUERZA_MIN;   // fuerza minima de una mancha comparada con la linea normal
  float VENTANA;      // solo busca la linea a +- estos sensores de donde iba
  int CONFIRMA;       // lecturas seguidas para creer un salto o reencontrarla
  float SUAVIZADO;    // 0.1 = muy suave, 1 = sin suavizar
  int rate;           // tramas de telemetria por segundo
};

const Ajustes V21 = {0.08, 3.8, 120, 114, 58, 178, 115, 50, 0.25, 16.0, 1150, 150, 0.55, 2.0, 6, 0.5, 0};
Ajustes aj;

// Lo que se guarda en la EEPROM (ver cargarAjustes / guardarAjustes).
// OJO: el IDE de Arduino declara todas las funciones justo antes de la primera
// función del archivo, así que todo tipo que aparezca en los parámetros de una
// función (como Guardado en sumaDe) debe definirse aquí arriba.
const uint16_t MAGIA = 0xB721;
struct Guardado { uint16_t magia; Ajustes aj; uint8_t suma; };

// Tramas por segundo que caben en el enlace (~110 bytes por trama, 10 bits por byte)
const int RATE_MAX = constrain((long)SERIAL_BAUD / 10 / 110, 2, 50);

// Tabla para leer/cambiar ajustes por nombre
enum Tipo : uint8_t { T_FLOAT, T_INT };
struct Clave {
  char nombre[10];
  Tipo tipo;
  void *ptr;
  float minimo, maximo;
};
const Clave CLAVES[] PROGMEM = {   // en flash: no gasta RAM
  {"kp", T_FLOAT, &aj.Kp, 0, 2},
  {"kd", T_FLOAT, &aj.Kd, 0, 50},
  {"maxder", T_INT, &aj.maxDerivada, 0, 255},
  {"vrecta", T_INT, &aj.velRecta, 0, 255},
  {"vcurva", T_INT, &aj.velCurva, 0, 255},
  {"vmax", T_INT, &aj.velMax, 0, 255},
  {"vrev", T_INT, &aj.reversaMax, 0, 255},
  {"vgiro", T_INT, &aj.velGiro, 0, 255},
  {"subir", T_FLOAT, &aj.SUBIR, 0, 50},
  {"bajar", T_FLOAT, &aj.BAJAR, 0, 255},
  {"frena", T_INT, &aj.FRENA_DESDE, 100, 3500},
  {"contraste", T_INT, &aj.CONTRASTE_MIN, 10, 1000},
  {"fuerza", T_FLOAT, &aj.FUERZA_MIN, 0, 1},
  {"ventana", T_FLOAT, &aj.VENTANA, 0.5, 8},
  {"confirma", T_INT, &aj.CONFIRMA, 1, 50},
  {"suavizado", T_FLOAT, &aj.SUAVIZADO, 0.05, 1},
  {"rate", T_INT, &aj.rate, 1, 50},
};
const uint8_t N_CLAVES = sizeof(CLAVES) / sizeof(CLAVES[0]);

Clave clave(uint8_t i) {
  Clave k;
  memcpy_P(&k, &CLAVES[i], sizeof(Clave));
  return k;
}

// ----- Estados que ve la página -----
enum Estado : uint8_t { DETENIDO = 0, ARRANQUE = 1, SIGUIENDO = 2, META = 3, IGNORA = 4, BUSCANDO = 5, SIN_LINEA = 6 };
Estado estado = DETENIDO;
bool corriendo = false;
unsigned long inicioEspera = 0;

// ----- Variables de la v21 -----
float posFiltrada = 3500;
float fondo = -1;          // nivel del blanco que va aprendiendo (se adapta a la lona)
float contrasteTipico = 300;
bool enMarca = false;      // true mientras pasa sobre la linea de inicio
unsigned long inicioMarca = 0;
unsigned long ultimaCurva = 0;
unsigned long finMarca = 0;
unsigned long arranque = 0;
int posCruda = 3500;
int saltos = 0;
int confirmadas = 0;
int errorPrevio = 0;
bool veLinea = false;
unsigned long ultimaVezLinea = 0;
float velActual = 0;
int ladoCurva = 1;
bool buscando = false;

// ----- Variables para la telemetria -----
int lect[8];               // ultima lectura de cada sensor (izq -> der)
int contrasteActual = 0;
int correccionActual = 0;
int pwmIzq = 0, pwmDer = 0;
unsigned int bateriaMv = 0;
unsigned long ultimaTrama = 0;
unsigned long ultimaMeta = 0;
bool marcaPrevia = false;
unsigned long pruebaHasta = 0;
int pruebaIzq = 0, pruebaDer = 0;

// ===== MOTORES =====
void motor(int in1, int in2, int pwm, int v) {
  digitalWrite(in1, v > 0);
  digitalWrite(in2, v < 0);
  analogWrite(pwm, abs(v));
}

void motores(int izq, int der) {
  izq = constrain(izq, -aj.reversaMax, aj.velMax);
  der = constrain(der, -aj.reversaMax, aj.velMax);
  pwmIzq = izq;
  pwmDer = der;
  motor(AIN1, AIN2, PWMA, izq);
  motor(BIN1, BIN2, PWMB, der);
}

void motoresDirecto(int izq, int der) {  // prueba de motores: sin los topes de velocidad
  pwmIzq = constrain(izq, -255, 255);
  pwmDer = constrain(der, -255, 255);
  motor(AIN1, AIN2, PWMA, pwmIzq);
  motor(BIN1, BIN2, PWMB, pwmDer);
}

// ===== SENSORES (v21) =====
// Compara cada sensor contra el MAS BLANCO de ese mismo momento: si la lona se
// levanta o se hunde, todos cambian juntos y la linea se sigue viendo igual.
// 0 = linea a la izquierda, 3500 = centro, 7000 = linea a la derecha
void leerLinea() {
  int v[8];
  int menor = 1023, mayor = 0;
  long promedio = 0;
  for (int i = 0; i < 8; i++) {
    v[i] = (analogRead(sensores[i]) + analogRead(sensores[i])) / 2;   // promedio de 2: menos ruido
    lect[i] = v[i];
    if (v[i] < menor) menor = v[i];
    if (v[i] > mayor) mayor = v[i];
    promedio += v[i];
  }
  promedio /= 8;
  int contraste = mayor - menor;
  contrasteActual = contraste;
  enMarca = false;

  // la meta solo puede estar en una RECTA: lleva rato yendo derecho y no esta buscando
  if (abs((int)posFiltrada - 3500) > 1000 || buscando) ultimaCurva = millis();
  bool enRecta = (millis() - ultimaCurva) > RECTA_MIN;

  if (contraste <= aj.CONTRASTE_MIN) {
    veLinea = false;
    // todo negro = esta encima de la meta (si aun no conoce el blanco, al arrancar tambien cuenta)
    bool todoNegro = (fondo < 0) ? (promedio > 500) : (promedio > fondo + contrasteTipico / 2);
    if (enRecta && todoNegro) enMarca = true;
    return;
  }

  // ----- La meta cruza la linea: negro a la IZQUIERDA y a la DERECHA de donde va la linea -----
  int mitad = menor + contraste / 2;
  float p = posFiltrada / 1000.0;
  bool negro[8];
  int primero = -1, ultimo = -1, cuantos = 0;
  for (int i = 0; i < 8; i++) {
    negro[i] = (v[i] > mitad);
    if (negro[i]) { if (primero < 0) primero = i; ultimo = i; cuantos++; }
  }
  bool seguida = (cuantos >= (ultimo - primero + 1) - 1);   // permite 1 hueco
  if (primero >= 0 && primero < p - 1.5 && ultimo > p + 1.5 && seguida && enRecta) {
    enMarca = true;
    veLinea = false;
    return;
  }

  // ----- Fuerza minima: una arruga o una sombra dan poco contraste -----
  int fuerzaMin = max(aj.CONTRASTE_MIN, (int)(aj.FUERZA_MIN * contrasteTipico));
  if (contraste < fuerzaMin) {
    veLinea = false;
    confirmadas = 0;
    return;
  }

  // ----- Al arrancar y justo despues de la meta: solo mira cerca de donde va la linea -----
  bool cuidado = (millis() - arranque < SALIDA) || (millis() - finMarca < POST_MARCA);
  bool siguiendo = !buscando && (millis() - ultimaVezLinea < 200);
  float ventana = cuidado ? 1.5 : aj.VENTANA;

  int umbral = contraste / 3;
  long suma = 0, total = 0, sumaTodo = 0, totalTodo = 0;
  for (int i = 0; i < 8; i++) {
    int c = v[i] - menor - umbral;
    if (c <= 0) continue;
    sumaTodo  += (long)c * i * 1000;
    totalTodo += c;
    if (i >= p - ventana && i <= p + ventana) {
      suma  += (long)c * i * 1000;
      total += c;
    }
  }

  if (siguiendo || cuidado) {
    if (total == 0) {
      if (cuidado) { veLinea = false; enMarca = true; return; }   // pedazo de la meta: sigue derecho
      saltos++;
      if (saltos < aj.CONFIRMA || totalTodo == 0) { veLinea = false; return; }  // arruga/sombra: la ignora
      suma = sumaTodo; total = totalTodo;                                     // de verdad se movio
    }
    saltos = 0;
  } else {
    if (totalTodo == 0) { veLinea = false; confirmadas = 0; return; }
    confirmadas++;
    if (confirmadas < aj.CONFIRMA) { veLinea = false; return; }
    suma = sumaTodo; total = totalTodo;
  }

  veLinea = true;
  int pos = suma / total;
  posCruda = pos;
  posFiltrada = posFiltrada + aj.SUAVIZADO * (pos - posFiltrada);   // quita brincos
  ultimaVezLinea = millis();

  if (fondo < 0) fondo = menor;
  fondo = fondo + 0.02 * (menor - fondo);
  contrasteTipico = contrasteTipico + 0.02 * (contraste - contrasteTipico);
}

// ===== ARRANQUE / PARO =====
void iniciarCarrera() {
  ultimaVezLinea = millis();
  arranque = millis();
  finMarca = 0;
  inicioMarca = 0;
  velActual = aj.velCurva;   // arranca suave
  errorPrevio = 0;
  saltos = 0;
  confirmadas = 0;
  buscando = false;
  ultimaMeta = 0;
  pruebaHasta = 0;
  corriendo = true;
  estado = SIGUIENDO;
}

void detener() {
  corriendo = false;
  pruebaHasta = 0;
  estado = DETENIDO;
  correccionActual = 0;
  motores(0, 0);
}

void esperarYArrancar() {
  detener();
  estado = ARRANQUE;
  inicioEspera = millis();
}

// ===== EEPROM =====
uint8_t sumaDe(const Guardado &g) {
  const uint8_t *b = (const uint8_t *)&g;
  uint8_t s = 0;
  for (size_t i = 0; i < offsetof(Guardado, suma); i++) s = (s << 1 | s >> 7) ^ b[i];
  return s;
}

bool cargarAjustes() {
  Guardado g;
  EEPROM.get(0, g);
  if (g.magia != MAGIA || g.suma != sumaDe(g)) return false;
  aj = g.aj;
  aj.rate = constrain(aj.rate, 1, RATE_MAX);
  return true;
}

void guardarAjustes() {
  Guardado g;
  memset(&g, 0, sizeof(g));
  g.magia = MAGIA;
  g.aj = aj;
  g.suma = sumaDe(g);
  EEPROM.put(0, g);   // put() solo escribe los bytes que cambiaron
}

void ajustesV21() {
  aj = V21;
  aj.rate = min(20, RATE_MAX);
}

// ===== MENSAJES =====
char *agregar(char *p, long n) {   // agrega ",n" (mas rapido que snprintf)
  *p++ = ',';
  ltoa(n, p, 10);
  return p + strlen(p);
}

void enviarTelemetria() {
  char b[128];
  char *p = b;
  *p++ = 'T';
  p = agregar(p, millis());
  for (int i = 0; i < 8; i++) p = agregar(p, lect[i]);
  int pos = (int)posFiltrada;
  p = agregar(p, pos);
  p = agregar(p, pos - 3500);
  p = agregar(p, correccionActual);
  p = agregar(p, pwmIzq);
  p = agregar(p, pwmDer);
  p = agregar(p, (int)velActual);
  p = agregar(p, contrasteActual);
  p = agregar(p, bateriaMv);
  p = agregar(p, estado);
  protoSend(b, true);   // baja prioridad: si el Bluetooth va lento se salta una trama
}

// $P,clave=valor,... en varias tramas cortas. Con `solo` manda una sola clave.
void enviarAjustes(const char *solo = nullptr) {
  char b[72];
  char num[16];
  uint8_t n = 0;
  for (uint8_t i = 0; i <= N_CLAVES; i++) {
    bool fin = i == N_CLAVES;
    Clave k;
    if (!fin) k = clave(i);
    if (!fin && solo && strcmp(solo, k.nombre)) continue;
    const char *valor = num;
    if (!fin) {
      if (k.tipo == T_FLOAT) protoFloat(*(float *)k.ptr, num, 4);
      else itoa(*(int *)k.ptr, num, 10);
    }
    uint8_t largo = fin ? 0 : strlen(k.nombre) + strlen(valor) + 2;
    if (n && (fin || n + largo > 60)) {
      b[n] = '\0';
      protoSend(b);
      n = 0;
    }
    if (fin) break;
    if (!n) n = snprintf(b, sizeof(b), "P");
    n += snprintf(b + n, sizeof(b) - n, ",%s=%s", k.nombre, valor);
  }
  if (!solo) {
    snprintf(b, sizeof(b), "P,rmax=%d", RATE_MAX);
    protoSend(b);
  }
}

void ok(const char *cmd, const char *detalle = nullptr) {
  char b[40];
  if (detalle) snprintf(b, sizeof(b), "A,%s,%s", cmd, detalle);
  else snprintf(b, sizeof(b), "A,%s", cmd);
  protoSend(b);
}

void aviso(const char *msg) {
  char b[72];
  snprintf(b, sizeof(b), "L,%s", msg);
  protoSend(b);
}

// ===== COMANDOS =====
void alComando(char *nombre, char *args) {
  if (!strcmp(nombre, "SET")) {
    char *valor = strchr(args, ',');
    if (!valor) return (void)protoSend("E,uso: SET,clave,valor");
    *valor++ = '\0';
    for (char *c = args; *c; c++) *c = tolower(*c);
    for (uint8_t i = 0; i < N_CLAVES; i++) {
      const Clave k = clave(i);
      if (strcmp(args, k.nombre)) continue;
      float x = constrain(atof(valor), k.minimo, k.maximo);
      if (k.ptr == &aj.rate) x = constrain(x, 1, RATE_MAX);
      if (k.tipo == T_FLOAT) *(float *)k.ptr = x;
      else *(int *)k.ptr = (int)lround(x);
      ok("SET", k.nombre);
      enviarAjustes(k.nombre);
      return;
    }
    protoSend("E,clave desconocida");
  } else if (!strcmp(nombre, "GET")) {
    enviarAjustes();
  } else if (!strcmp(nombre, "SAVE")) {
    guardarAjustes();
    ok("SAVE");
  } else if (!strcmp(nombre, "LOAD")) {
    if (cargarAjustes()) ok("LOAD");
    else protoSend("E,no hay ajustes guardados");
    enviarAjustes();
  } else if (!strcmp(nombre, "DEF")) {
    int r = aj.rate;
    ajustesV21();
    aj.rate = r;
    ok("DEF");
    enviarAjustes();
  } else if (!strcmp(nombre, "START")) {
    long espera = atol(args);
    if (espera > 0) { esperarYArrancar(); inicioEspera = millis() - (ESPERA_ARRANQUE - min(espera, (long)ESPERA_ARRANQUE)); }
    else iniciarCarrera();
    ok("START");
  } else if (!strcmp(nombre, "STOP")) {
    detener();
    ok("STOP");
  } else if (!strcmp(nombre, "RATE")) {
    aj.rate = constrain(atoi(args), 1, RATE_MAX);
    ok("RATE");
    enviarAjustes("rate");
  } else if (!strcmp(nombre, "PING")) {
    char b[24];
    snprintf(b, sizeof(b), "O,%s", args);
    protoSend(b);
  } else if (!strcmp(nombre, "MOT")) {
    if (corriendo) return (void)protoSend("E,deten el carrito antes de probar motores");
    char *r = strchr(args, ',');
    pruebaIzq = atoi(args);
    pruebaDer = r ? atoi(r + 1) : pruebaIzq;
    pruebaHasta = millis() + 1000;
    if (pruebaHasta == 0) pruebaHasta = 1;
    ok("MOT");
  } else {
    protoSend("E,comando desconocido");
  }
}

// ===== BOTON D12 =====
void revisarBoton() {
  static bool antes = false;
  static unsigned long cambio = 0;
  bool presionado = digitalRead(PIN_BUTTON) == (BUTTON_ACTIVE_LOW ? LOW : HIGH);
  if (presionado != antes && millis() - cambio > 40) {
    cambio = millis();
    antes = presionado;
    if (presionado) {
      if (corriendo || estado == ARRANQUE) detener();
      else esperarYArrancar();
    }
  }
}

void leerBateria() {
#if PIN_BATTERY >= 0
  static unsigned long ultima = 0;
  if (millis() - ultima < 100) return;
  ultima = millis();
  unsigned int mv = (unsigned long)analogRead(PIN_BATTERY) * 5000UL / 1023UL * BATTERY_DIVIDER;
  bateriaMv = bateriaMv ? (bateriaMv * 7UL + mv) / 8 : mv;
#endif
}

// ===== PROGRAMA =====
void setup() {
  int pines[] = {PWMA, AIN1, AIN2, PWMB, BIN1, BIN2};
  for (int i = 0; i < 6; i++) pinMode(pines[i], OUTPUT);
  ajustesV21();
  motores(0, 0);

  // STBY del driver e IR del sensor: en HIGH
  int altos[] = STBY_PINS;
  for (unsigned i = 0; i < sizeof(altos) / sizeof(altos[0]); i++) {
    pinMode(altos[i], OUTPUT);
    digitalWrite(altos[i], HIGH);
  }
  pinMode(PIN_IR, OUTPUT);
  digitalWrite(PIN_IR, HIGH);
  pinMode(PIN_BUTTON, BUTTON_ACTIVE_LOW ? INPUT_PULLUP : INPUT);

  Serial.begin(SERIAL_BAUD);
  protoInit(alComando);
  bool guardados = cargarAjustes();
  aviso(guardados ? "Seguidor v21-BT listo (ajustes de la EEPROM)" : "Seguidor v21-BT listo (ajustes v21)");
  enviarAjustes();

  if (AUTO_START) esperarYArrancar();   // con AUTO_START 1, igual que la v21: 3 s y arranca solo
}

void loop() {
  protoPoll();
  revisarBoton();
  leerBateria();

  leerLinea();

  // ----- Telemetria -----
  if (millis() - ultimaTrama >= 1000UL / aj.rate) {
    ultimaTrama = millis();
    enviarTelemetria();
  }

  // ----- Vueltas: cada vez que entra a la meta -----
  if (corriendo && enMarca && !marcaPrevia) {
    unsigned long ahora = millis();
    if (ultimaMeta && ahora - ultimaMeta > VUELTA_MIN) {
      char b[24];
      snprintf(b, sizeof(b), "L,LAP,%lu", ahora - ultimaMeta);
      protoSend(b);
    }
    if (!ultimaMeta || ahora - ultimaMeta > VUELTA_MIN) ultimaMeta = ahora;
  }
  marcaPrevia = enMarca;

  if (!corriendo) {
    if (estado == ARRANQUE && millis() - inicioEspera >= ESPERA_ARRANQUE) {
      iniciarCarrera();
    } else if (pruebaHasta && (long)(millis() - pruebaHasta) < 0) {
      motoresDirecto(pruebaIzq, pruebaDer);
    } else {
      if (pruebaHasta) motores(0, 0);
      pruebaHasta = 0;
      pwmIzq = pwmDer = 0;
    }
    return;
  }

  // ----- Pasando sobre la linea de inicio: sigue derecho y la ignora -----
  if (enMarca) {
    finMarca = millis();
    if (inicioMarca == 0) inicioMarca = millis();
    if (millis() - inicioMarca < MAX_MARCA) {
      ultimaVezLinea = millis();
      estado = META;
      motores(velActual, velActual);
      return;
    }
  } else {
    inicioMarca = 0;
  }

  unsigned long sinLinea = millis() - ultimaVezLinea;

  // ----- Perdio la linea de verdad (no un brinco de la lona) -----
  if (!veLinea && sinLinea > ESPERA_PERDIDA) {
    if (sinLinea > TIEMPO_PERDIDA) {
      estado = SIN_LINEA;
      motores(0, 0);                             // ya no la encontro: se detiene
    } else if (ladoCurva < 0) {
      estado = BUSCANDO;
      motores(-aj.velGiro, aj.velGiro);          // busca hacia donde iba la curva: izquierda
    } else {
      estado = BUSCANDO;
      motores(aj.velGiro, -aj.velGiro);          // busca hacia donde iba la curva: derecha
    }
    buscando = true;
    velActual = aj.velCurva;
    return;
  }
  // si no la ve por un instante (brinco), sigue con la ultima posicion conocida
  estado = veLinea ? SIGUIENDO : IGNORA;

  int error = (int)posFiltrada - 3500;

  if (error > 1200)  ladoCurva = 1;
  if (error < -1200) ladoCurva = -1;

  if (buscando) {           // la acaba de reencontrar: sin jalon
    errorPrevio = error;
    buscando = false;
  }

  // ----- Velocidad segun que tan cerrada esta la curva -----
  float cuanto = min(1.0, abs(error) / (float)aj.FRENA_DESDE);
  float objetivo = aj.velRecta - (aj.velRecta - aj.velCurva) * cuanto;
  if (objetivo > velActual) velActual = min(velActual + aj.SUBIR, objetivo);
  else                      velActual = max(velActual - aj.BAJAR, objetivo);

  // ----- Correccion PD -----
  int derivada = constrain(aj.Kd * (error - errorPrevio), -aj.maxDerivada, aj.maxDerivada);
  int correccion = aj.Kp * error + derivada;
  errorPrevio = error;
  correccionActual = correccion;

  motores(velActual + correccion, velActual - correccion);
}
