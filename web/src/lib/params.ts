/**
 * Ajustes del firmware v21-BT. Las claves son las que entiende $SET.
 * Los rangos son para los controles de la página; el firmware también limita.
 */
export type ParamKey =
  | 'kp'
  | 'kd'
  | 'maxder'
  | 'vrecta'
  | 'vcurva'
  | 'vmax'
  | 'vrev'
  | 'vgiro'
  | 'subir'
  | 'bajar'
  | 'frena'
  | 'contraste'
  | 'fuerza'
  | 'ventana'
  | 'confirma'
  | 'suavizado'
  | 'rate'

export type Params = Partial<Record<string, number>>

export interface ParamDef {
  key: ParamKey
  /** Nombre en el código del carrito */
  code: string
  label: string
  hint: string
  min: number
  max: number
  step: number
  decimals: number
}

export interface ParamGroup {
  id: string
  title: string
  params: ParamDef[]
}

export const PARAM_GROUPS: ParamGroup[] = [
  {
    id: 'pd',
    title: 'Control PD',
    params: [
      { key: 'kp', code: 'Kp', label: 'Kp', hint: 'Fuerza de la corrección. Más = zigzaguea más.', min: 0, max: 0.4, step: 0.005, decimals: 3 },
      { key: 'kd', code: 'Kd', label: 'Kd', hint: 'Amortigua el zigzag. Súbelo cuando subas la velocidad.', min: 0, max: 12, step: 0.1, decimals: 1 },
      { key: 'maxder', code: 'maxDerivada', label: 'Tope de Kd', hint: 'Límite del empujón de Kd (los brincos de la lona no lo sacuden).', min: 0, max: 255, step: 5, decimals: 0 },
    ],
  },
  {
    id: 'vel',
    title: 'Velocidades',
    params: [
      { key: 'vrecta', code: 'velRecta', label: 'Recta', hint: 'Velocidad en rectas (0–255).', min: 0, max: 255, step: 1, decimals: 0 },
      { key: 'vcurva', code: 'velCurva', label: 'Curva', hint: 'Velocidad en lo más cerrado de una curva. Es la que más influye en que se salga.', min: 0, max: 255, step: 1, decimals: 0 },
      { key: 'vmax', code: 'velMax', label: 'Tope rueda', hint: 'Lo más rápido que puede ir una rueda al corregir.', min: 0, max: 255, step: 1, decimals: 0 },
      { key: 'vrev', code: 'reversaMax', label: 'Reversa', hint: 'Cuánto puede ir en reversa la rueda de adentro para cerrar la curva.', min: 0, max: 255, step: 1, decimals: 0 },
      { key: 'vgiro', code: 'velGiro', label: 'Giro búsqueda', hint: 'Giro en su lugar cuando pierde la línea (lento = no se la pasa).', min: 0, max: 200, step: 1, decimals: 0 },
      { key: 'frena', code: 'FRENA_DESDE', label: 'Frena desde', hint: 'Qué tan lejos del centro debe estar la línea para frenar al máximo. Menos = frena antes.', min: 200, max: 3500, step: 25, decimals: 0 },
      { key: 'bajar', code: 'BAJAR', label: 'Frenado', hint: 'Qué tan rápido frena al entrar a una curva.', min: 0, max: 60, step: 0.5, decimals: 1 },
      { key: 'subir', code: 'SUBIR', label: 'Aceleración', hint: 'Qué tan rápido acelera en las rectas (menos = no agarra tanto vuelo).', min: 0, max: 3, step: 0.05, decimals: 2 },
    ],
  },
  {
    id: 'det',
    title: 'Detección de línea',
    params: [
      { key: 'contraste', code: 'CONTRASTE_MIN', label: 'Contraste mín.', hint: 'Diferencia mínima blanco/negro para decir que ve la línea. Más bajo aguanta más luz.', min: 20, max: 500, step: 5, decimals: 0 },
      { key: 'fuerza', code: 'FUERZA_MIN', label: 'Fuerza mín.', hint: 'Una mancha debe ser así de oscura (vs. la línea) para tomarla en cuenta. Filtra sombras y arrugas.', min: 0, max: 1, step: 0.01, decimals: 2 },
      { key: 'ventana', code: 'VENTANA', label: 'Ventana', hint: 'Solo busca la línea a ± estos sensores de donde iba.', min: 0.5, max: 7, step: 0.25, decimals: 2 },
      { key: 'confirma', code: 'CONFIRMA', label: 'Confirmaciones', hint: 'Lecturas seguidas para creerle a un salto de la línea.', min: 1, max: 30, step: 1, decimals: 0 },
      { key: 'suavizado', code: 'SUAVIZADO', label: 'Suavizado', hint: '0.1 = muy suave (ignora brincos), 1 = sin suavizar.', min: 0.05, max: 1, step: 0.05, decimals: 2 },
    ],
  },
  {
    id: 'tele',
    title: 'Telemetría',
    params: [{ key: 'rate', code: 'rate', label: 'Tramas/s', hint: 'Con el módulo Bluetooth a 9600 caben ~8 por segundo; a 115200, hasta 50.', min: 1, max: 50, step: 1, decimals: 0 }],
  },
]

export const PARAM_DEFS: ParamDef[] = PARAM_GROUPS.flatMap((g) => g.params)
export const PARAM_BY_KEY = Object.fromEntries(PARAM_DEFS.map((p) => [p.key, p])) as Record<ParamKey, ParamDef>

const COMMON = { suavizado: 0.5, fuerza: 0.55, ventana: 2, confirma: 6, vgiro: 50, subir: 0.25, maxder: 120, kp: 0.08 }

/** Las tres versiones del código del carrito (de la ficha IM-HEM-101V6). */
export const PRESETS: { id: string; name: string; desc: string; values: Params }[] = [
  {
    id: 'v19',
    name: 'v19',
    desc: 'La base estable: tolerante a arrugas, sombras y la línea de la meta.',
    values: { ...COMMON, vrecta: 99, vcurva: 50, vmax: 155, vrev: 100, bajar: 14, frena: 1300, kd: 3.3, contraste: 150 },
  },
  {
    id: 'v20',
    name: 'v20',
    desc: 'Modo competencia: más lenta pero con más margen; aguanta sol o reflejos fuertes.',
    values: { ...COMMON, vrecta: 85, vcurva: 40, vmax: 150, vrev: 120, bajar: 16, frena: 1100, kd: 3.3, contraste: 90 },
  },
  {
    id: 'v21',
    name: 'v21',
    desc: 'La más rápida: 15% más que la v19. Frena antes de las curvas; menos margen con batería baja.',
    values: { ...COMMON, vrecta: 114, vcurva: 58, vmax: 178, vrev: 115, bajar: 16, frena: 1150, kd: 3.8, contraste: 150 },
  },
]
