# Portal de Automatizaciones n8n

Portal web (Next.js 16 + React 19) para gestionar y ejecutar automatizaciones con roles, horarios, prerrequisitos, reintentos y notificaciones, con un módulo **“Topes Roaming”** (5 automatizaciones) que funciona de punta a punta contra **n8n real**, MariaDB, Mailpit y un portal de tickets simulado.

> **v0.5 (2026-12-10):** limpieza del catálogo — solo quedan las 5 automatizaciones con webhook real a n8n; "Mi trabajo" (Hoy/Semana) para el operador con colores de estado; "Le toca a tu equipo hoy" para el coordinador.

- **Stack:** Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind 4 · better-sqlite3 (portal) · mysql2 (topes) · auth propia (cookie httpOnly + sesiones en BD).
- **Sistema operativo de referencia:** Windows (los scripts de setup son PowerShell). El portal en sí corre en cualquier SO con Node.

---

## 1. Requisitos

| Pieza | Versión / nota |
|---|---|
| Node.js | 20 o superior (Next 16 lo exige) |
| npm | incluido con Node |
| n8n | solo para el módulo Topes Roaming (`npm i -g n8n`) |
| MariaDB | solo para Topes Roaming (instalación portable, ver §5) |
| Mailpit | solo para Topes Roaming (SMTP de pruebas, ver §5) |

> El portal **sin n8n** funciona igual: las ejecuciones con webhook placeholder se **simulan** (~300 ms). Solo el módulo Topes Roaming necesita el stack completo.

## 2. Instalación del portal (paso a paso)

```bash
# 1. Entrar a la carpeta del proyecto
cd n8n-portal

# 2. Instalar dependencias (incluye better-sqlite3, mysql2, pdf-parse)
npm install

# 3a. Modo desarrollo
npm run dev
# o 3b. Modo producción
npm run build
npm run start
```

Abrir **http://localhost:3000**. La base SQLite del portal (`data/portal.db`) **se crea sola** en el primer arranque con los datos semilla; para resetearla, borrar `data/portal.db` y reiniciar.

### Usuarios de prueba (seed)

Contraseña demo para todos: **`n8n2026`**. Login con botones de un clic o formulario.

| Rol | Nombre | Correo |
|---|---|---|
| coordinador | Elena Vargas | `coordinador@portal.dev` |
| analista | Marcos Ruiz | `analista@portal.dev` |
| operador | Lucía Ferrer | `operador1@portal.dev` |
| operador | Diego Soto | `operador2@portal.dev` |
| operador | Ana Paz | `operador3@portal.dev` |
| operador (Topes) | Nuevo Operador | `operador4@portal.dev` |

- **coordinador**: ve todo, edita/configura automatizaciones, gestiona equipo.
- **analista**: ve todo, ejecuta, configuración en solo lectura.
- **operador**: ve solo sus asignadas, ejecuta.

### Variables de entorno (todas opcionales)

| Variable | Qué hace | Default |
|---|---|---|
| `PORTAL_TZ` | zona horaria del portal | la del servidor |
| `PORTAL_SCHEDULER=on` | reloj en proceso (ejecuciones programadas) | apagado (se puede disparar un ciclo con `POST /api/scheduler/tick`) |
| `PORTAL_SCHEDULER_INTERVAL_MS` | intervalo del reloj | 60000 |
| `N8N_SIM_MS` | duración de la ejecución simulada (útil para probar timeouts) | 300 |
| `PORTAL_MAIL_WEBHOOK` | endpoint `{to, from, subject, text}` para email real en notificaciones | simulado |
| `PORTAL_MAIL_FROM` | remitente por defecto | — |
| `PORTAL_FLAGS` | feature flags globales (prerrequisito `featureFlag`), separados por coma | — |
| `TOPES_DB_HOST/PORT/USER/PASSWORD/NAME` | conexión a MariaDB de Topes Roaming | `127.0.0.1:3306`, root sin contraseña, base `topes_roaming` |
| `N8N_WEBHOOK_BASE` | base de los webhooks de n8n | `http://localhost:5678/webhook` |

## 3. Automatizaciones de n8n incluidas

Los workflows viven como **JSON generados por script** (no editarlos a mano en la UI de n8n — el script es la fuente):

- `scripts/n8n-flujo/Tope1-flujo.json` … `Tope5-flujo.json` — **5 workflows combinados** “Control Topes - TopeN Flujo Completo” (`FlujoTope1Wf001`…`FlujoTope5Wf001`), webhooks `/webhook/tope1-flujo` … `/webhook/tope5-flujo`. Son los que usa el portal: **parte 1** analiza el control y crea la propuesta en `PROPUESTAS`; **parte 2** (fase `ejecutar`, disparada al aprobar) envía el correo, crea el ticket Remedy y el registro Front (simulados) y marca la propuesta `EJECUTADO`.
- `scripts/n8n-fixed/` — versiones anteriores: `FASE1_Tope1..5.json` (solo análisis), `FASE3_ejecutar_aprobadas.json`, `ERRORES_manejo.json`.
- `scripts/gen-flujo-workflows.mjs` — **generador** de los 5 workflows de flujo. Si se cambia algo, regenerar e importar (ver §6).

### Flujo de Topes Roaming (end-to-end)

1. El operador ejecuta “Tope N” desde el dashboard (no pide parámetros; usa d-1/hoy).
2. n8n cuenta las líneas de `TMP_TOPE_NO_CBIO` del control y crea la propuesta en MariaDB.
3. El bloque de resultado del dashboard muestra **ALERTADO** (o no) con la cantidad y botones **Aprobar y enviar / No enviar**.
4. Al aprobar (con formulario “Asignar a” un técnico de soporte), el portal llama al webhook del control con `fase=ejecutar` + `propuesta_id`.
5. n8n envía **1 correo** (al técnico asignado, CC a la lista de distribución), crea el ticket Remedy y el registro Front en las tablas simuladas, y marca la propuesta `EJECUTADO`.

## 4. Stack local completo (Topes Roaming)

Hacen falta **5 procesos**, cada uno en su propia terminal de PowerShell (usar `npm.cmd` / `n8n.cmd` porque PowerShell bloquea los `.ps1` de npm):

| Pieza | Cómo arrancarla | URL / puerto |
|---|---|---|
| Portal (Next.js) | `npm.cmd run dev` | http://localhost:3000 |
| n8n | `$env:N8N_USER_FOLDER="C:\n8n-data"; n8n.cmd start` | http://localhost:5678 |
| MariaDB portable | `Start-Process C:\Users\<usuario>\mariadb-portable\mariadb-13.1.2-winx64\bin\mysqld.exe -ArgumentList '--datadir=C:\Users\<usuario>\mariadb-portable\data --port=3306' -WindowStyle Hidden` | 127.0.0.1:3306 (root sin contraseña, base `topes_roaming`) |
| Mailpit (SMTP de pruebas) | `C:\Users\<usuario>\mailpit\mailpit.exe` | SMTP 1025 · bandeja web http://localhost:8025 |
| Portal de Tickets (mock API) | `npm.cmd run mock` | http://localhost:3001 |

Instalación de la primera vez:

```powershell
# MariaDB portable (descarga ~90 MB, instala en C:\Users\<usuario>\mariadb-portable)
powershell -ExecutionPolicy Bypass -File scripts\setup-mariadb.ps1
# Mailpit (descarga ~10 MB, instala en C:\Users\<usuario>\mailpit)
powershell -ExecutionPolicy Bypass -File scripts\setup-mailpit.ps1
# n8n (si no está)
npm install -g n8n
```

### Credenciales en n8n (crear una sola vez en http://localhost:5678 → Credentials → New)

| Credencial | Tipo | Valores |
|---|---|---|
| MySQL account | MySQL | host `127.0.0.1`, puerto `3306`, root sin contraseña, base `topes_roaming` |
| SMTP account | SMTP | host `127.0.0.1`, puerto `1025`, sin usuario/contraseña (Mailpit) |

> ⚠️ **Todo comando CLI de n8n necesita `N8N_USER_FOLDER=C:\n8n-data`** (o tocará la base por defecto `~\.n8n`, que no es la que usa el servidor).

## 5. Importar / regenerar los workflows de n8n

```powershell
$env:N8N_USER_FOLDER = "C:\n8n-data"

# Generar los JSON (fuente de verdad)
node scripts\gen-flujo-workflows.mjs

# Importar (con n8n DETENIDO — importar con el server corriendo no actualiza el runtime)
n8n import:workflow --inputFile=scripts\n8n-flujo\Tope1-flujo.json   # (repetir por Tope2..5)
n8n publish:workflow --id=<workflowId>

# Arrancar n8n (registra los webhooks)
$env:N8N_USER_FOLDER = "C:\n8n-data"; n8n.cmd start
```

- **Tras regenerar workflows hay que reiniciar n8n**, o los webhooks quedan desregistrados (404).
- El runtime de n8n ejecuta la **versión publicada** (`workflow_history`), no solo `workflow_entity`: si un webhook se comporta como el contenido viejo, verificar `workflow_history[activeVersionId]`.
- Escalamiento: se registra en `ESCALAMIENTO_LOG` pero **no envía correo** (el manual define 1 correo por control; la matriz es solo directorio de contactos).

## 6. Scripts de utilidad (npm run …)

| Comando | Qué hace |
|---|---|
| `npm run c` | revisa las propuestas de Topes (`scripts/check-propuestas.mjs`) |
| `npm run sim` | revisa tickets/registros simulados (Remedy/Front) |
| `npm run mock` | arranca el Portal de Tickets mock en el puerto 3001 |
| `npm run diag` | diagnóstico de Topes (`scripts/diagnose-topes.mjs`) |
| `node scripts/retry-stuck.mjs` | recupera propuestas APROBADAS que quedaron a medias |
| `node scripts/verify-*.mjs` | suites de verificación E2E (exec-policy, notificaciones, versiones, permisos, schedules, n8n-link) |

## 7. Estructura del proyecto

```
src/
  app/            # páginas (login, dashboard, control, equipo, logs) + API routes
  components/     # AutomationTile, modales, iconos…
  lib/            # BD SQLite, roles, sesión, scheduler, clase Automation, propuestas (MariaDB)
  instrumentation.ts  # reloj en proceso si PORTAL_SCHEDULER=on
scripts/          # setup (MariaDB, Mailpit), generador de workflows n8n, checks y verificaciones
scripts/n8n-flujo/   # workflows JSON generados (Tope1..5 flujo completo)
scripts/n8n-fixed/   # workflows anteriores (FASE1, FASE3, errores)
scripts/mock-api/    # Portal de Tickets simulado (Remedy/Front)
spec*.md          # especificaciones por versión
PROGRESO.md      # punto de retorno: qué está hecho, decisiones y pendientes
```

## 8. Limitaciones conocidas

- Remedy y Front son **simulaciones** (tablas `remedy_simulado`/`front_simulado`); al existir las URLs reales, cambiar los nodos en `gen-flujo-workflows.mjs`.
- `/logs` aún mezcla mock de `localStorage` con ejecuciones de sesión; las corridas del scheduler están en `automation_runs` pero no se muestran ahí.
- Las automatizaciones de Topes son **manuales** por decisión del usuario (el manual define Lun-Mie-Vie; se puede activar el horario desde el configurador).
