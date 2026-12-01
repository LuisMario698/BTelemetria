import type { ReactNode } from 'react'
import type { ConnectMethod, OsName } from '../../lib/env'
import { B, Code } from './guides'

/** Datos de ayuda: orden de las pestañas por sistema y qué revisar si el selector salió vacío. */

export type GuideOs = 'mac' | 'windows' | 'android' | 'linux'

const GUIDE_LABEL: Record<GuideOs, string> = {
  mac: 'macOS',
  windows: 'Windows',
  android: 'Android',
  linux: 'Linux',
}

/** Pestañas de la guía, con el sistema actual primero */
export function guideTabs(os: OsName): { id: GuideOs; label: string }[] {
  const all: GuideOs[] = ['mac', 'windows', 'android', 'linux']
  const current = all.find((g) => g === os)
  const order = current ? [current, ...all.filter((g) => g !== current)] : all
  return order.map((id) => ({ id, label: GUIDE_LABEL[id] }))
}

export interface NotFoundContent {
  title: string
  intro: ReactNode
  checks: ReactNode[]
}

/** Qué revisar cuando el selector se cerró sin elegir nada (o salió vacío) */
export function notFoundContent(method: Exclude<ConnectMethod, 'simulator'>, os: OsName): NotFoundContent {
  const led = <>El LED del HC-05 debe parpadear rápido. Lento (cada 2 s) es modo AT; doble parpadeo es que ya está conectado a otro equipo.</>
  const maybeBle = <>Si HC-05 nunca aparece en los ajustes del sistema, tu módulo puede ser Bluetooth LE.</>

  if (method === 'bluetooth') {
    if (os === 'mac') {
      return {
        title: 'No apareció el HC-05',
        intro: 'En Mac, la lista solo muestra módulos Bluetooth clásico que ya están emparejados, y solo si el navegador tiene permiso de Bluetooth.',
        checks: [
          <>
            ¿Aparece HC-05 en <B>Ajustes del Sistema → Bluetooth</B>? Si no, emparéjalo (PIN <Code>1234</Code>). Puede tardar hasta 30 s
            en aparecer.
          </>,
          <>
            ¿Está activado tu navegador en <B>Ajustes del Sistema → Privacidad y seguridad → Bluetooth</B>? Después de activarlo,
            ciérralo con <Code>⌘Q</Code> y vuelve a abrirlo.
          </>,
          led,
          maybeBle,
        ],
      }
    }
    if (os === 'windows') {
      return {
        title: 'No apareció el HC-05',
        intro: 'La lista solo muestra módulos Bluetooth clásico que ya están emparejados en Windows.',
        checks: [
          <>
            ¿Está emparejado en <B>Configuración → Bluetooth y dispositivos</B>? En Windows 11 pon la detección de dispositivos en{' '}
            <B>Avanzado</B> para que aparezca.
          </>,
          <>
            Si ya está emparejado pero no aparece aquí, usa <B>Ver todos los puertos</B> y elige el COM <B>saliente</B>.
          </>,
          led,
          maybeBle,
        ],
      }
    }
    return {
      title: 'No apareció el HC-05',
      intro: 'La lista solo muestra módulos Bluetooth clásico que ya están emparejados en el sistema.',
      checks: [
        <>
          ¿Está emparejado en los ajustes de Bluetooth del sistema? PIN <Code>1234</Code>.
        </>,
        led,
        maybeBle,
      ],
    }
  }

  if (method === 'ble') {
    return {
      title: 'No apareció el módulo Bluetooth LE',
      intro: 'Los módulos BLE no se emparejan en el sistema: aparecen directo en la lista con nombres como HMSoft, BT05, MLT-BT05, CC41-A, AT-09 o JDY-08.',
      checks: [
        os === 'mac' ? (
          <>
            El Bluetooth de la Mac debe estar encendido y el navegador debe tener permiso en{' '}
            <B>Ajustes del Sistema → Privacidad y seguridad → Bluetooth</B>.
          </>
        ) : (
          <>El Bluetooth de la computadora debe estar encendido.</>
        ),
        <>El módulo no debe estar conectado a otro equipo (celular o LightBlue): su LED parpadea mientras espera y queda fijo al conectarse.</>,
        <>Si tu módulo es HC-05 o HC-06, es Bluetooth clásico y no aparece aquí.</>,
      ],
    }
  }

  const driver =
    os === 'mac' ? (
      <>
        El Nano con CH340 aparece como <Code>cu.wchusbserial…</Code> o <Code>cu.usbserial…</Code>. Si no aparece, instala el driver
        CH340 de WCH.
      </>
    ) : os === 'windows' ? (
      <>El Nano aparece como «USB-SERIAL CH340 (COMx)». Si no aparece, instala el driver CH340 de WCH.</>
    ) : os === 'linux' ? (
      <>
        Tu usuario debe estar en el grupo <Code>dialout</Code>.
      </>
    ) : null
  return {
    title: 'No apareció el puerto',
    intro: 'Esta lista muestra los puertos serie: el cable USB del Nano y los puertos que el sistema crea al emparejar el HC-05.',
    checks: [
      <>Cable USB: usa un cable de datos (algunos solo cargan) y prueba otro puerto USB.</>,
      ...(driver ? [driver] : []),
      <>
        Puerto Bluetooth: el HC-05 debe estar emparejado para que el sistema cree su puerto (en Mac <Code>cu.HC-05</Code>,{' '}
        <Code>cu.HC-05-DevB</Code> o el nombre de tu módulo; en Windows el COM saliente).
      </>,
    ],
  }
}
