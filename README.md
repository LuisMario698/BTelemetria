# BTelemetría — Seguidor IM-HEM-101V6 (#128)

Página web en 3D para ver la telemetría y ajustar en vivo, por Bluetooth, el seguidor de línea **IM-HEM-101V6**. El carrito usa Arduino Nano, TB6612FNG, sensor analógico de 8 canales, 2 motores N20, LiPo 2S y HC-05.

```
BTelemetria/
├── web/                     Página (React + Vite + Three.js)
└── firmware/BTelemetria/    Código del carrito: la v21 + telemetría Bluetooth
```

## Qué hace

- **Dashboard 3D**: una réplica del carrito.
  - La placa morada, la LiPo encima, el cable plano de 11 hilos y la regleta con el 128.
  - Las ruedas giran con el PWM real.
  - Los LEDs de la regleta brillan según cada sensor.
  - La línea se dibuja debajo conforme avanza.
- **Telemetría en vivo**:
  - los 8 sensores (D8 izquierda → D1 derecha, ADC crudo)
  - posición, error, corrección PD
  - PWM de cada rueda, velocidad base y contraste
  - el estado del programa: *Arranque, Siguiendo, Meta, Ignora mancha, Buscando línea, Sin línea*
- **Ajustes en vivo** de todos los números de la v21:
  - Kp, Kd y el tope de Kd
  - velRecta, velCurva, velMax, reversaMax, velGiro
  - FRENA_DESDE, BAJAR, SUBIR
  - CONTRASTE_MIN, FUERZA_MIN, VENTANA, CONFIRMA, SUAVIZADO

  Trae botones para cargar la **v19 / v20 / v21** y otro para guardar en la EEPROM.
- **Cronómetro con vueltas automáticas**: el carrito avisa cada vez que cruza la meta.
- **Grabar carreras** (botón REC o tecla R):
  - se guardan en el navegador
  - se pueden reproducir en el 3D
  - se pueden comparar dos carreras
  - se exportan a CSV o JSON
- **Sensores**: rango de cada sensor, contraste, prueba de motores y el mapa del cable plano.
- **Consola**: tramas crudas y envío manual de comandos.
- **Simulador**: un carrito virtual que corre **la misma lógica v21** del firmware, en una pista con meta, sombras y arrugas. Sirve para probar todo sin el robot.

## ¿Bluetooth o cable?

**Bluetooth, sin cable.** El HC-05 es Bluetooth Clásico (SPP). Chrome y Edge de escritorio (v117 o más nuevo) lo abren con **Web Serial**. Firefox, Safari y los celulares no tienen Web Serial.

1. Prende el carrito y empareja el HC-05 en Windows: *Configuración → Bluetooth → Agregar dispositivo → HC-05*, PIN `1234` (o `0000`).
2. En la página: **Conectar → Bluetooth (HC-05)** y elige el módulo.
3. Si no aparece en la lista, usa **Conectar → Puerto COM / USB** y elige el puerto *"Serie estándar sobre vínculo Bluetooth"* (el COM de salida). Sigue siendo inalámbrico.

El cable USB del Nano también funciona con la opción *Puerto COM / USB*. Usa el mismo puerto serie, así que no puedes tener el HC-05 y el USB hablando al mismo tiempo.

## Correr la página

Requiere Node 20 o más nuevo.

```bash
cd web
npm install
npm run dev
```

Abre `http://localhost:5173` en Chrome o Edge. Para publicarla:

```bash
npm run build
```

Sube la carpeta `web/dist` a cualquier hosting con **HTTPS** (GitHub Pages, Vercel, Netlify). Web Serial solo funciona en HTTPS o en localhost.

**Cloudflare** (publicada en https://btelemetria.luismario698g.workers.dev):

```bash
npm run deploy
```

Usa Workers con archivos estáticos (`wrangler.jsonc`); la primera vez abre el navegador para iniciar sesión en Cloudflare. `npm run deploy:embedded` publica la misma página embebida en el Worker (`wrangler.embedded.jsonc`). Sirve donde la subida de archivos estáticos falla, por ejemplo detrás de un proxy.

Atajos de teclado:

| Tecla | Acción |
|---|---|
| **Espacio** | Paro de emergencia |
| **L** | Marcar vuelta a mano |
| **R** | Grabar / detener la grabación |

## Cargar el firmware

1. Abre `firmware/BTelemetria/BTelemetria.ino` en el IDE de Arduino.
2. Elige *Placa:* **Arduino Nano** y *Procesador:* **ATmega328P (Old Bootloader)**.
3. **Switch en OFF y desconecta el HC-05**: usa D0/D1, los mismos pines que el USB.
4. Sube el código y vuelve a conectar el HC-05.

Se comporta como la v21: al prender espera 3 s y arranca solo (`AUTO_START` en `config.h`). Además:

- Desde la página puedes dar **Start**, **Start 3 s** y **Stop**.
- El botón **D12** arranca (con 3 s de espera) o detiene.
- Los ajustes que guardes en la EEPROM se cargan al prender. **Regresar a v21** restaura los de fábrica.

Si el Bluetooth se desconecta mientras corre, el carrito **sigue corriendo**, igual que en competencia. Detenlo con el botón D12 o el switch.

### Pines (de la ficha del carrito)

| Qué | Pines |
|---|---|
| Motor izquierdo (A) | PWMA D5 · AIN1 D9 · AIN2 D4 |
| Motor derecho (B) | PWMB D6 · BIN1 **D8** · BIN2 **D7**. Invertidos a propósito: el motor quedó soldado al revés |
| STBY del driver (sin confirmar) | D2, D3, D10 y D13 en HIGH. Por eso no se usa el LED de D13 |
| LEDs IR del sensor | D11 en HIGH |
| Sensores, de izquierda a derecha | D8→A7, D7→A6 … D1→A0 |
| Botón | D12 |
| HC-05 | D0/D1 (header de la placa) |

### Velocidad del Bluetooth

El HC-05 viene de fábrica a **9600 baud**, y así funciona sin configurar nada, pero solo caben **~8 tramas por segundo**. Para tener **50 tramas/s**:

1. Conecta el HC-05 a un adaptador USB-TTL (CP2102/CH340): VCC→5V, GND→GND, TXD→RX, RXD→TX.
2. Mantén apretado el botón del HC-05 mientras le das corriente. El LED parpadea lento: modo AT.
3. Abre un monitor serie a **38400 baud** con fin de línea *Ambos NL & CR* y envía:
   ```
   AT
   AT+UART=115200,0,0
   AT+NAME=Seguidor128
   ```
4. En `config.h` cambia `SERIAL_BAUD` a `115200` y vuelve a subir el código.

## Protocolo

Es texto, para poder leerlo en el Monitor Serie. Cada trama es `$CUERPO*XX\n`, donde `XX` es el XOR en hexadecimal de los caracteres de `CUERPO`.

| Dirección | Trama | Contenido |
|---|---|---|
| carrito → PC | `$T` | `ms, D8…D1 (ADC 0-1023), pos, err, corr, pwmIzq, pwmDer, velActual, contraste, bateria_mV, estado` |
| carrito → PC | `$P` | ajustes como `clave=valor` (en varias tramas) y `rmax` (tramas/s máximas) |
| carrito → PC | `$A` / `$E` / `$L` / `$O` | confirmación / error / mensaje (`$L,LAP,ms` = vuelta) / respuesta a PING |
| PC → carrito | `$SET,clave,valor` | p. ej. `$SET,kd,4.2`, `$SET,vrecta,120` |
| PC → carrito | `$GET` `$SAVE` `$LOAD` `$DEF` | leer, guardar en EEPROM, recargar, valores v21 |
| PC → carrito | `$START[,ms]` `$STOP` `$RATE,hz` `$PING,n` `$MOT,izq,der` | arranque (con espera opcional), paro, telemetría, latencia, prueba de motores (1 s) |

Desde el Monitor Serie puedes mandar los comandos sin checksum (p. ej. `GET`).

Estados en `$T`: 0 Detenido · 1 Arranque · 2 Siguiendo · 3 Meta · 4 Ignora mancha · 5 Buscando línea · 6 Sin línea.

## Desarrollo

```bash
cd web
npm test
npm run lint
npm run build
```

`npm test` corre las pruebas del parser y del simulador v21: da vueltas sin perder la línea y los ajustes se reflejan en la telemetría.

- La telemetría de alta frecuencia vive fuera de React (`src/lib/telemetry`) y se lee con `requestAnimationFrame`.
- El simulador está en `src/lib/sim/v21.ts`. Es un port 1:1 del `loop()` del firmware: si cambias la lógica del carrito, cambia ahí también.
