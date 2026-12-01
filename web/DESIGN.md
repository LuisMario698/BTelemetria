# BTelemetría — guía de diseño

Estilo de **instrumento de ingeniería**: sobrio, formal y legible. Debe parecer software de telemetría profesional, no una demo "hecha con IA".

## Prohibido

- Glassmorphism, `backdrop-filter`, fondos con degradados radiales y "glow" (`box-shadow` de color).
- Tarjetas que se inclinan con el mouse (tilt), brillos que siguen al cursor y animaciones de pulso neón.
- Degradados en botones, barras o logos.
- Bloom o post-procesado llamativo en el 3D.
- Combinaciones neón (cian + rojo + dorado a la vez).
- Mayúsculas espaciadas en todos los rótulos.
- Emojis.
- Textos de relleno.

## Tokens (definidos en `src/index.css`, `@theme`)

| Token | Valor | Uso |
|---|---|---|
| `bg` | `#0e1013` | fondo de la app |
| `surface` | `#15181d` | paneles |
| `surface-2` | `#1b1f26` | controles, filas resaltadas, inputs |
| `border` | `#262b33` | bordes de 1px |
| `border-strong` | `#353c47` | bordes con foco/hover |
| `fg` | `#e6e8eb` | texto principal |
| `fg-2` | `#a3aab5` | texto secundario |
| `fg-3` | `#6d7581` | rótulos, ejes, deshabilitado |
| `accent` | `#5b9cf6` | única acción primaria, foco, selección |
| `ok` | `#46b07c` | conectado, siguiendo |
| `warn` | `#d6a03a` | advertencias, línea perdida |
| `bad` | `#e5534b` | error, paro |

Derivados solo para estados de los controles (también en `@theme`): `on-accent` (texto sobre `accent` o `bad` relleno), `accent-hover`, `bad-hover`, `bad-text` (texto `bad` sobre su fondo al 12 %) y `surface-3` (hover sobre `surface-2`). No se usan colores hex sueltos en las clases.

Las series de gráficas usan la paleta del skill `dataviz`, nunca los colores de estado.

## Tipografía

- **IBM Plex Sans** para la interfaz e **IBM Plex Mono** para números y código, con `tabular-nums`.
- Tamaños: 11 (rótulos), 12, 13 (base), 14, 16 (títulos de panel), 20 y 28 (lecturas grandes).
- Pesos: 400, 500 y 600.
- Los rótulos van en minúsculas normales ("Error de línea"), no en MAYÚSCULAS espaciadas.

## Componentes

- **Panel**:
  - `bg-surface border border-border rounded-md` (6px), sin sombra.
  - Encabezado de 40px: título 13px/600 a la izquierda, acciones pequeñas a la derecha y una línea inferior de 1px.
- **Botón**:
  - Alto de 32px (28 en el pequeño), radio de 6px.
  - Variantes:
    - *primary*: fondo `accent`, texto `#0b0d10`.
    - *secondary*: `surface-2` con borde.
    - *ghost*.
    - *danger*: borde/texto `bad`; se rellena solo en el paro de emergencia.
- **Inputs y sliders**: delgados; pista de 4px en `surface-2`, relleno `accent` y thumb de 14px blanco con borde.
- **Estado**:
  - Un punto de 8px más un texto.
  - Insignias rectangulares de radio 4px, fondo con el 12% del color de estado y texto del color.
- **Íconos**: trazo de 1.5px, 16px, en `currentColor`.

## Logo

- **Marca** de 22×22:
  - Un cuadrado redondeado (radio 5) con contorno `fg-3`.
  - Dentro, 8 barras verticales de 1.5px (la regleta de 8 sensores).
  - Las dos centrales son más altas y van en `accent`; las demás en `fg-3`.
- **Al lado**:
  - "BTelemetría" en Plex Sans 600 a 15px, en `fg` y de un solo color.
  - Debajo, en Plex Mono 11px `fg-3`: "IM-HEM-101V6 · #128".

## Movimiento

- 150–250 ms, curva `ease-out` y sin rebotes.
- Respetar `prefers-reduced-motion`.

## 3D

- **Sin conexión (standby)**:
  - Plano técnico: el carrito en líneas de contorno (`EdgesGeometry`) en `fg-3`/`fg-2` sobre fondo `bg`.
  - Grilla tenue, cotas o etiquetas discretas y giro lento.
- **Conectado (live)**:
  - Modelo sólido realista con iluminación de estudio neutra y sombras suaves.
  - La pista es una lona blanca con línea negra, como la real.
- **Transición**:
  - Un plano de corte barre el carrito de frente a atrás en ~1.2 s.
  - Detrás de la línea de barrido aparece el sólido; adelante sigue el plano técnico. Al desconectar, al revés.
