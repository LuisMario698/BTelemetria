export type TransportKind = 'bluetooth' | 'serial' | 'simulator'

export interface TransportEvents {
  /** Texto recibido (puede traer tramas partidas) */
  onData: (chunk: string) => void
  /** La conexión se cerró (por el usuario o por error) */
  onClose: (reason?: string) => void
}

export interface Transport {
  readonly kind: TransportKind
  /** Nombre legible del dispositivo conectado */
  readonly label: string
  connect(): Promise<void>
  disconnect(): Promise<void>
  write(text: string): Promise<void>
}

export class TransportError extends Error {}
