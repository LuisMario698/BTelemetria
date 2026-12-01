#pragma once
#include <Arduino.h>

// Protocolo de texto estilo NMEA:  $CUERPO*XX\n   (XX = XOR en hex de CUERPO)
// La escritura NUNCA bloquea el lazo de control: las tramas van a un buffer
// circular que se vacía poco a poco según Serial.availableForWrite().

typedef void (*CommandHandler)(char *name, char *args);

void protoInit(CommandHandler handler);
// Llamar en cada vuelta de loop(): envía pendientes y procesa lo recibido
void protoPoll();
// Encola una trama. `lowPriority` = se descarta si el buffer está casi lleno
// (telemetría). Las demás nunca se pierden: si no caben, esperan a que salgan bytes.
bool protoSend(const char *body, bool lowPriority = false);
// Formatea un float sin ceros sobrantes ("0.08", "4", "0.00012")
char *protoFloat(float v, char *buf, uint8_t decimals = 5);
uint32_t protoLastRxMs();
