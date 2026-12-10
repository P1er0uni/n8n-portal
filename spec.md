# Spec — Portal de Automatizaciones n8n

> Versión 0.1 · 2026-11-26 · Estado: implementación inicial enfocada en UX/UI

## 1. Visión

Una página web desde la que un único usuario visualiza y dispara automatizaciones que se ejecutan en **n8n**. El portal **no ejecuta** la lógica: su único trabajo es conectarse a n8n para iniciar cada automatización. Esta primera versión se concentra en el **UX/UI**; la ejecución es simulada y el punto de conexión con n8n queda aislado en un solo módulo.

## 2. Alcance

**Dentro (v0.1)**
- Login de usuario único (credenciales locales, sesión en `localStorage`)
- Dashboard con tarjetas de automatización (catálogo mock de 6)
- Ejecutar automatizaciones con **barra de progreso** simulada
- **Formulario de parámetros** (modal) para las automatizaciones que lo requieren
- Cancelar una ejecución en curso
- Estados de resultado diseñados: completada / cancelada / error (la simulación siempre completa con éxito)

**Fuera (v0.1)**
- Conexión real a n8n (el contrato futuro queda documentado en `src/lib/n8n.ts`)
- Historial persistente, gestión de usuarios, roles, pantalla de ajustes
- Leer los workflows desde la API de n8n

## 3. Stack

- Next.js 16 (App Router, TypeScript) + Tailwind CSS 4
- `lucide-react` para íconos
- Sin backend ni base de datos: todo client-side con datos mock

## 4. Autenticación

- Usuario único demo: `admin@portal.dev` / `n8n2026`
- `src/lib/auth.ts`: `login` / `getSession` / `logout` con `localStorage` (clave `n8n-portal-session`)
- Rutas protegidas client-side: `/dashboard` redirige a `/login` sin sesión; `/` redirige según la sesión
- Logout desde el header del dashboard
- El dashboard solo se renderiza después del chequeo de sesión (evita flashes de contenido y desajustes de hidratación)

## 5. Pantallas

### 5.1 Login (`/login`)
- Spread editorial sobre canvas obsidian: barra de señal mint (3px), titular display a 110px con tracking −0.036em, hairline y subtítulo
- Logo (wordmark peso 700 con estrella ✦) en la barra superior mínima
- Campos: correo y contraseña; credenciales incorrectas → mensaje de error accesible (`role="alert"`, glifo ✗ + texto, nunca solo color)
- CTA primario: pill blanco con texto obsidian, estado de carga
- Pista de credenciales demo bajo el formulario
- Banda marquee como cierre editorial de la página

### 5.2 Dashboard (`/dashboard`)
- Header fijo: logo + nombre del portal; chip de usuario (punto verde de sesión activa) y botón "Salir"
- Saludo + fila de KPIs (stat tiles): Automatizaciones / En ejecución / Completadas hoy / Fallidas hoy
- Grilla de tarjetas responsive (1 → 2 → 3 columnas)
- Tarjeta: ícono, categoría, nombre, descripción, última ejecución (tiempo relativo + estado) y botón "Ejecutar"
- En ejecución: barra de progreso (meter verde sobre pista verde oscura del mismo ramp), porcentaje en vivo y botón "Cancelar"
- Completada: insignia verde "✓ Completada" (ícono + texto) y última ejecución actualizada
- Automatizaciones con parámetros: modal con formulario validado antes de ejecutar

### 5.3 Logs (`/logs`)
- Página aparte, protegida por sesión, con link "Registros" en el header del dashboard (y "Automatizaciones" de vuelta)
- Tabla **oscura tipo cuadrícula** (estilo de referencia): fondo negro, hairlines en cada celda, headers mayúsculas, corner con código de barras decorativo (sr-only "Disparador"), acentos mint (`#73ffb9`) y error `#ff6b6b`. Columnas: **Disparador (Manual/Automático) · Fecha y hora · Automatización · Estado · Duración · Mensaje · Detalle**
- Estado con glifo + color: ✓ Exitosa (verde `#0f8a4d`), ✗ Con error (rojo `#c8342a`), ⊘ Cancelada (gris)
- Filtros rápidos: Todas / Exitosas / Con error (con conteos)
- **"Ver detalles"** por fila abre un bloque (estilo panel de ejecución) con: ID de ejecución, disparador, inicio, duración, estado, **parámetros de entrada**, **pasos** y mensaje completo
- Datos: **mock precargado (8 filas) + ejecuciones de la sesión**; cada ejecución del dashboard se agrega al tope. Persistido en `localStorage` (`n8n-portal-logs`), store observable en `src/lib/logs.ts`

## 6. Modelo de datos (`src/lib/automations.ts`)

```ts
interface Automation {
  id: string;              // slug
  name: string;
  description: string;
  category: string;        // Reportes, Comunicaciones, Mantenimiento…
  icon: string;            // clave del ícono lucide
  webhookUrl: string;      // placeholder del webhook de n8n
  requiresParams: boolean;
  params: AutomationParam[]; // text | date | select, con required/opciones
  lastRun: string | null;  // ISO
  lastStatus: "success" | "error" | "never";
  durationSec: number;     // duración simulada de la ejecución
}
```

Catálogo mock (6): Reporte de ventas diario · Envío de correo masivo (params) · Backup de base de datos · Sincronizar inventario (params) · Generación de facturas (params) · Limpieza de logs antiguos.

## 7. Conexión con n8n (`src/lib/n8n.ts`)

- **Único punto de acoplamiento** con n8n. Hoy simula el progreso (0→100 % con jitter) y devuelve `success | error | canceled`.
- Contrato futuro (documentado en el módulo): `POST {webhookUrl}` con cuerpo `{ "source": "n8n-portal", "params": { … } }` por automatización.
- Cada automatización mock ya declara su `webhookUrl` para que el cambio sea solo de implementación, no de UI.

## 8. Diseño

Sistema **"Decide AI"** (especificación completa en `design.md`): observatorio a medianoche — canvas casi negro, tipografía editorial sobredimensionada con tracking negativo agresivo, **un único acento mint con presupuesto de color del 2%**, radios binarios (0px afilado o pill) y **cero sombras**: la elevación es contraste tonal, con tarjetas blancas que invierten el canvas oscuro.

| Rol | Token | Valor |
|---|---|---|
| Canvas de página | `obsidian` | `#030303` |
| Overlay | `pureblack` | `#000000` |
| Texto principal / tarjetas claras | `frost` | `#ffffff` |
| Hairlines / texto secundario | `haze` | `#e5e7eb` (17:1 sobre obsidian) |
| Acento único | `mint` | `#73ffb9` (16.4:1 sobre obsidian) |

Reglas del sistema aplicadas:
- Tipografía **Archivo** (sustituto del PP Neue Montreal: grotesk suizo con corte display); pesos 400/500/700; display hasta 110px con tracking −0.036em; headings 30–54px con −0.032em; cuerpo 15–17px con line-height 1.56–1.62.
- **Radios binarios**: tarjetas e inputs a 0px; botones y tags pill (9999px). Nada entre 1px y 8px.
- **Cero sombras**: separación por hairlines `#e5e7eb` y por inversión tonal (tarjetas blancas sobre canvas).
- **Barra de estado de 3px** en el borde superior de cada tarjeta: gris al reposo, mint al progreso (es el medidor), mint completa al terminar — el motivo del Step Indicator Bar con significado real.
- Íconos: **geométricos line-art** propios (círculo + líneas, trazo 1.5px) y glifos del sistema (✦ ↗ ✕ ✓); sin chips de iconos genéricos.
- Acciones: **arrow links** ("Ejecutar ↗", subrayado al hover) y pills ghost; el CTA primario es un pill blanco con texto obsidian.
- **Marquee** como divisor editorial (login) y stat strip con hairlines en lugar de tiles.
- Mint solo como señal: barras de estado, foco, asterisco de requerido, número de "En ejecución" activo.
- **Estados de resultado como bloque teñido completo** (decisión iterada en la sesión del 26-11): tarjeta ejecutada = `leaf #3ddc84`, con error = `rose #f2695f`, pendiente = blanca. El color del bloque ES el estado; los glifos ✓/✗ lo refuerzan. En logs, error en `#ff6b6b` sobre negro (7.6:1). Sobre superficies teñidas el texto tenue sube de opacidad para mantener AA (caption /75, cuerpo /80).

Reglas de accesibilidad (se mantienen):
- Todo estado lleva glifo/texto además de la barra mint — nunca solo color.
- Barra de progreso con `role="progressbar"` + `aria-valuenow/min/max` + `aria-label` cuando corre.
- Contraste AA en todos los textos (mínimo obsidian/60 sobre blanco ≈ 4.6:1); foco visible (mint en oscuro, obsidian en tarjetas blancas); modales con `role="dialog"`, Escape y autofoco; skip link; marquee oculto a lectores de pantalla y quieto bajo `prefers-reduced-motion`.

## 9. Criterios de aceptación

- [x] Login acepta las credenciales demo y rechaza otras con mensaje accesible
- [x] Sin sesión, `/dashboard` redirige a `/login`; con sesión, `/` lleva al dashboard
- [x] "Ejecutar" sin parámetros arranca la barra de progreso de inmediato
- [x] Con parámetros, abre modal, valida los requeridos y ejecuta al confirmar
- [x] La barra llega a 100 % y la tarjeta muestra "✓ Completada" con la última ejecución actualizada
- [x] "Cancelar" detiene la ejecución y la tarjeta vuelve a su estado inicial
- [x] Los KPIs reflejan ejecuciones en curso y completadas en la sesión
- [x] Navegable por teclado; ningún estado depende solo del color

Verificado el 2026-11-27 en navegador (desktop 1262px y móvil 390px): sin scroll horizontal en ninguna vista, tokens del sistema aplicados (Archivo, tracking −0.032em, radios 0px/pill), contraste AA en todas las combinaciones texto/superficie.

## 10. Futuro (v0.2+)

1. Conexión real: `POST` al webhook de n8n por automatización
2. Progreso real: sondear el estado de ejecución de n8n (execution id)
3. Catálogo desde la API de n8n o desde una base de datos propia
4. Historial persistente de ejecuciones con estados y duraciones
5. Multiusuario con roles (admin gestiona, el resto ejecuta)
