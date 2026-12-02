import type { ReactNode } from 'react'
import type { GuideOs } from './helpContent'

/** Textos de ayuda de la conexión: pasos por sistema operativo y qué revisar si no aparece. */

/** Ruta de menús o nombre de control */
export function B({ children }: { children: ReactNode }) {
  return <span className="font-medium text-fg">{children}</span>
}

/** Nombre de puerto, PIN o comando */
export function Code({ children }: { children: ReactNode }) {
  return <code className="rounded-[4px] bg-surface-2 px-1 py-px font-mono text-[11.5px] text-fg">{children}</code>
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-2">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5">
          <span className="mt-px grid h-5 w-5 shrink-0 place-items-center rounded-[4px] border border-border font-mono text-[11px] text-fg-2">
            {i + 1}
          </span>
          <span className="min-w-0 leading-relaxed">{item}</span>
        </li>
      ))}
    </ol>
  )
}

function Notes({ title = 'Si algo falla', items }: { title?: string; items: ReactNode[] }) {
  return (
    <div className="mt-3 border-t border-border pt-3">
      <div className="mb-1.5 text-[12px] font-semibold text-fg">{title}</div>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2 leading-relaxed">
            <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-fg-3" aria-hidden />
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function OsGuide({ os }: { os: GuideOs }) {
  switch (os) {
    case 'mac':
      return (
        <div>
          <p className="mb-3 text-fg-3">Chrome o Edge en macOS.</p>
          <Steps
            items={[
              <>
                Prende el carrito. El LED del HC-05 debe parpadear rápido. Si parpadea lento (una vez cada 2 s), está en modo AT:
                apágalo y préndelo sin tocar el botón del módulo.
              </>,
              <>
                Abre <B>Ajustes del Sistema → Bluetooth</B>. Espera hasta 30 s a que aparezca <B>HC-05</B> en Dispositivos cercanos y
                haz clic en <B>Conectar</B>. PIN <Code>1234</Code> (si falla, <Code>0000</Code>). Es normal que después diga «No
                conectado».
              </>,
              <>
                En <B>Ajustes del Sistema → Privacidad y seguridad → Bluetooth</B>, activa <B>Google Chrome</B> (o{' '}
                <B>Microsoft Edge</B>). Cierra el navegador con <Code>⌘Q</Code> y vuelve a abrirlo.
              </>,
              <>
                Aquí: <B>Bluetooth clásico → Buscar</B>, elige <B>HC-05</B> y presiona <B>Conectar</B>.
              </>,
            ]}
          />
          <Notes
            items={[
              <>
                No aparece en la lista: usa <B>Puerto serie</B> y elige <Code>cu.HC-05</Code> (o <Code>cu.HC-05-DevB</Code>,{' '}
                <Code>cu.HC-05-SPPDev</Code> o el nombre de tu módulo). No elijas <Code>Bluetooth-Incoming-Port</Code> ni{' '}
                <Code>debug-console</Code>. Si no está, en <B>Ajustes del Sistema → Bluetooth</B> haz clic en <B>Conectar</B> junto
                al HC-05 y vuelve a buscar.
              </>,
              <>
                Funcionaba y dejó de hacerlo: espera unos segundos y vuelve a intentar. Si sigue, en{' '}
                <B>Ajustes del Sistema → Bluetooth</B>, junto a HC-05 haz clic en <B>(i) → Olvidar este dispositivo</B> (a veces hay que
                hacerlo dos veces) y vuelve a emparejarlo.
              </>,
              <>
                HC-05 nunca aparece en Ajustes aunque el LED parpadea: tu módulo seguramente es Bluetooth LE. Usa{' '}
                <B>Bluetooth LE</B>, sin emparejar. Puedes confirmarlo con la app gratuita LightBlue.
              </>,
            ]}
          />
        </div>
      )
    case 'windows':
      return (
        <div>
          <p className="mb-3 text-fg-3">Chrome o Edge en Windows 10 u 11.</p>
          <Steps
            items={[
              <>Prende el carrito. El LED del HC-05 debe parpadear rápido.</>,
              <>
                Abre <B>Configuración → Bluetooth y dispositivos → Dispositivos</B>. En Windows 11, en{' '}
                <B>Detección de dispositivos Bluetooth</B> elige <B>Avanzado</B>; si no, el HC-05 no aparece.
              </>,
              <>
                <B>Agregar dispositivo → Bluetooth → HC-05</B>, PIN <Code>1234</Code> (o <Code>0000</Code>).
              </>,
              <>
                Aquí: <B>Bluetooth clásico → Buscar</B> y elige <B>HC-05</B>.
              </>,
            ]}
          />
          <Notes
            items={[
              <>
                No aparece en la lista: usa <B>Puerto serie</B> y elige «Serie estándar sobre vínculo Bluetooth (COMx)», el{' '}
                <B>saliente</B>. Para saber cuál es, abre <B>Más opciones de Bluetooth → Puertos COM</B>: es el que dice «Saliente»
                junto a HC-05. El entrante no recibe datos.
              </>,
              <>
                Dejó de conectar: espera unos segundos y vuelve a intentar. Si sigue, quita el HC-05 en <B>Dispositivos</B> y vuelve a
                emparejarlo.
              </>,
              <>
                Si el HC-05 nunca aparece aunque el LED parpadea, tu módulo seguramente es Bluetooth LE: usa <B>Bluetooth LE</B>.
              </>,
            ]}
          />
        </div>
      )
    case 'android':
      return (
        <div>
          <p className="mb-3 text-fg-3">Chrome 138 o más nuevo en Android.</p>
          <Steps
            items={[
              <>Prende el carrito. El LED del HC-05 debe parpadear rápido.</>,
              <>
                <B>Ajustes → Bluetooth → Vincular nuevo dispositivo → HC-05</B>, PIN <Code>1234</Code>.
              </>,
              <>
                Aquí: <B>Bluetooth clásico → Buscar</B> y elige <B>HC-05</B>.
              </>,
            ]}
          />
          <Notes
            title="Notas"
            items={[
              <>
                Un módulo Bluetooth LE no se vincula en Ajustes: usa <B>Bluetooth LE</B> directamente.
              </>,
              <>iPhone y iPad no son compatibles con ningún navegador.</>,
            ]}
          />
        </div>
      )
    case 'linux':
      return (
        <div>
          <p className="mb-3 text-fg-3">Chrome o Edge en Linux.</p>
          <Steps
            items={[
              <>
                Empareja el HC-05 desde el panel de Bluetooth o con <Code>bluetoothctl</Code> (<Code>pair</Code> y <Code>trust</Code>),
                PIN <Code>1234</Code>.
              </>,
              <>
                Aquí: <B>Bluetooth clásico → Buscar</B> y elige <B>HC-05</B>.
              </>,
            ]}
          />
          <Notes
            title="Notas"
            items={[
              <>
                Cable USB: tu usuario debe estar en el grupo <Code>dialout</Code> (<Code>sudo usermod -aG dialout $USER</Code> y vuelve
                a iniciar sesión).
              </>,
              <>
                Bluetooth LE requiere activar <Code>chrome://flags/#enable-experimental-web-platform-features</Code>.
              </>,
            ]}
          />
        </div>
      )
  }
}

export function ModuleIdentify() {
  return (
    <div className="space-y-3 leading-relaxed">
      <p>Mira el chip de la placa pequeña (azul o verde) con lupa o con la cámara macro del celular:</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
        <dt>
          <Code>BC417</Code>
        </dt>
        <dd>con un chip de memoria al lado: HC-05 o HC-06, Bluetooth clásico.</dd>
        <dt>
          <Code>CC2541</Code>
        </dt>
        <dd>Bluetooth LE (AT-09, HM-10, BT05).</dd>
      </dl>
      <Notes
        title="Otras pistas"
        items={[
          <>El HC-05 tiene un botón pequeño junto al pin EN; el HC-06 no tiene botón ni pines EN y STATE.</>,
          <>Si aparece en los ajustes de Bluetooth de la Mac o de Windows, es Bluetooth clásico.</>,
          <>
            Si solo aparece en LightBlue o nRF Connect con el servicio <Code>FFE0</Code>, es BLE. Su nombre suele ser HMSoft, BT05,
            MLT-BT05, CC41-A, AT-09 o JDY-08.
          </>,
          <>Con un iPhone, el HC-05 nunca aparece (iOS no maneja SPP); un módulo BLE sí aparece en LightBlue.</>,
        ]}
      />
    </div>
  )
}
