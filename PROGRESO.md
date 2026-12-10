# PROGRESO — Portal de Automatizaciones n8n

> Última actualización: 2026-12-10 (tarde) · Estado: **en desarrollo** · Retomar desde §12 (NEXT).

Este documento es el **punto de retorno**. Resume qué está hecho, qué falta, cómo correr el proyecto y las decisiones tomadas.

---

## 1. Cómo correr el proyecto (local)

```bash
npm install          # (ya instalado: incluye better-sqlite3, mysql2, pdf-parse)
npm run build        # compila (Next 16 + Turbopack)
npm run start        # producción en http://localhost:3000
# o para desarrollo:
npm run dev
```

- **Repositorio:** `C:\Users\nunezpi\Documents\n8n-portal`
- **Base de datos:** SQLite en `data/portal.db` (se crea sola al primer arranque; está en `.gitignore`).
  - Para **resetear** los datos al seed limpio: borrar `data/portal.db` y reiniciar.
- **Variables de entorno** (opcionales):
  - `PORTAL_TZ` — zona horaria del portal (por defecto la del servidor).
  - `PORTAL_SCHEDULER=on` — activa el reloj en proceso (cada `PORTAL_SCHEDULER_INTERVAL_MS`, default 60 s). Por defecto **apagado**; el tick también se puede disparar con `POST /api/scheduler/tick`.
  - `N8N_SIM_MS` — duración de la ejecución **simulada** en ms (default 300). Útil para probar el timeout en local, p. ej. `N8N_SIM_MS=1500` con `timeoutSec=1`.
  - `PORTAL_MAIL_WEBHOOK` — endpoint HTTP que recibe `{to, from, subject, text}` para enviar **email real** en notificaciones. Si no está, el email se registra como `simulated`.
  - `PORTAL_MAIL_FROM` — remitente por defecto del email (opcional).
- **n8n**: los webhooks son placeholder (`n8n.tu-dominio.dev`); la ejecución **simula** éxito (~300 ms). Al poner una URL real, hace `POST` real.

### 1b. Stack local completo de Topes Roaming (montado 2026-12-03)

Para que las automatizaciones de Topes Roaming funcionen de verdad hacen falta **4 procesos** corriendo (cada uno en su propia terminal de PowerShell; usar `npm.cmd`/`n8n.cmd` porque PowerShell bloquea los `.ps1`):

| Pieza | Cómo arrancarla | URL / puerto |
|---|---|---|
| Portal (Next.js) | `npm.cmd run dev` (en el repo) | http://localhost:3000 |
| **n8n** | `$env:N8N_USER_FOLDER="C:\n8n-data"; n8n.cmd start` | http://localhost:5678 |
| **MariaDB portable** | `Start-Process C:\Users\nunezpi\mariadb-portable\mariadb-13.1.2-winx64\bin\mysqld.exe -ArgumentList '--datadir=C:\Users\nunezpi\mariadb-portable\data --port=3306' -WindowStyle Hidden` | 127.0.0.1:3306 (root, sin contraseña, base `topes_roaming`) |
| **Mailpit** (SMTP de pruebas) | `C:\Users\nunezpi\mailpit\mailpit.exe` | SMTP 1025 · bandeja web http://localhost:8025 |
| **Portal de Tickets** (mock API) | `npm.cmd run mock` (en el repo) | http://localhost:3001 |

- **⚠️ n8n tiene DOS bases en esta máquina**: la del servidor (`C:\n8n-data\.n8n\database.sqlite`, la buena) y la por defecto (`~\.n8n`). Todo comando CLI de n8n necesita `N8N_USER_FOLDER=C:\n8n-data` o tocará la base equivocada.
- **⚠️ Tras regenerar workflows** (`node scripts/gen-flujo-workflows.mjs`) hay que **reiniciar n8n**, o los webhooks quedan desregistrados (404).
- Credencial n8n "SMTP account" → host `127.0.0.1`, puerto `1025`, sin usuario/contraseña (Mailpit). Credencial "MySQL account" → 127.0.0.1:3306, root, sin contraseña, base `topes_roaming`.
- Alias de npm: `run c` (propuestas) · `run sim` (tickets/registros simulados) · `run mock` (portal de tickets) · `run diag` (diagnóstico). Script `scripts/retry-stuck.mjs` recupera propuestas APROBADAS que quedaron a medias.

## 2. Stack

Next.js 16 (App Router, Turbopack, Cache Components) · React 19 · TypeScript · Tailwind 4 · framer-motion · lucide-react · better-sqlite3 · Auth propia (cookie httpOnly + sesiones en BD).

## 3. Usuarios seed (login con 3 botones o correo/contraseña)

| Rol | Nombre | Correo | id |
|---|---|---|---|
| coordinador | Elena Vargas | coordinador@portal.dev | 1 |
| analista | Marcos Ruiz | analista@portal.dev | 2 |
| operador | Lucía Ferrer | operador1@portal.dev | 3 |
| operador | Diego Soto | operador2@portal.dev | 4 |
| operador | Ana Paz | operador3@portal.dev | 5 |

Contraseña demo: `n8n2026`. Login: botones de un clic (Coordinador/Analista/Operador) o formulario.

## 4. Jerarquía y permisos

- **coordinador** (rango 3): ve todo, **edita/configura** automatizaciones, gestiona equipo y asignaciones.
- **analista** (rango 2): ve todo, puede **ver** config (solo lectura), ejecutar.
- **operador** (rango 1): ve solo sus **asignadas**; **ejecuta** y **ve config** (solo lectura).
- Fuente: `src/lib/roles.ts` (`ROLE_RANK`, `can`).

## 5. Estructura de archivos (mapa)

```
src/
  app/
    login/page.tsx                 # login 3 botones + formulario
    page.tsx                       # redirect según sesión
    dashboard/page.tsx             # CATÁLOGO (tiles; coordinador=Configurar, operador/analista=Ejecutar+Ver config)
    control/page.tsx               # CONTROL DEL EQUIPO (asignar) con 3 diseños: Matriz/Lista/Consola
    equipo/page.tsx                # lista de usuarios (solo coordinador)
    logs/page.tsx                  # registros (localStorage mock + ejecuciones de sesión)
    automations/[id]/page.tsx      # CONFIGURADOR de una automatización (coordinador edita; resto solo lectura)
    api/
      auth/{login,login-role,me,logout}/route.ts
      users/route.ts               # GET usuarios (coordinador)
      automations/route.ts         # GET catálogo (DTOs según visibilidad)
      automations/[id]/run/route.ts        # POST ejecución manual
      automations/[id]/assignees/route.ts  # PATCH asignar operadores
      automations/[id]/config/route.ts     # GET/PATCH configuración (validación, overrides)
      scheduler/tick/route.ts      # POST un ciclo del planificador
  components/
    AutomationTile.tsx  ParamModal.tsx  AssignModal.tsx  GeometricIcon.tsx  Logo.tsx  Marquee.tsx  StatStrip.tsx
  lib/
    db.ts                          # SQLite: usuarios, sesiones, automation_runs, automation_assignments, automation_overrides
    db-types.ts  roles.ts  auth.ts  session.ts  logs.ts  format.ts
    automations.ts                 # shim de compat (reexporta tipos + getAutomationSteps)
    automation/
      types.ts                     # modelo de dominio (Schedule, Prerequisite, AutomationConfig, AutomationView, RunResult…)
      schedule.ts                  # isDue / slotKey / nextRunAt / scheduleLabel (daily/weekly/monthly/interval + vigencia)
      prerequisites.ts             # evaluación (all/any) + etiquetas
      Automation.ts                # CLASE Automation (dominio + disparo n8n)
      validate.ts                  # validación de config antes de guardar/activar (HU-J2)
      seed.ts                      # 50 automatizaciones (config base) + getAutomationSteps
      registry.ts                  # instancia las 50, mezcla overrides, arma DTOs, visibilidad
      context.ts                   # PrerequisiteContext (ahora, actor, días hábiles, PORTAL_TZ)
      scheduler.ts                 # runSchedulerTick()
  instrumentation.ts               # reloj en proceso si PORTAL_SCHEDULER=on
spec.md               # spec original del portal (v0.1)
spec-usuarios.md      # usuarios/roles/login (v0.2)
spec-automatizacion.md# clase Automation, horario, prerrequisitos, scheduler (v0.3)
spec-configuracion.md # configuración avanzada (v0.4) — alcance ampliado
PROGRESO.md           # ESTE documento (punto de retorno)
```

## 6. Modelo de datos (SQLite)

- `users(id, name, email, password_hash, role, created_at)`
- `sessions(token, user_id, expires_at, …)`
- `automation_runs(id, automation_id, slot_key, trigger, status, actor, started_at, finished_at, duration_sec, message, skip_reason, n8n_execution_id)` — UNIQUE(automation_id, slot_key) para idempotencia.
- `automation_assignments(automation_id, user_id)` — N:N asignación a operadores.
- `automation_overrides(automation_id, config_json, updated_at)` — edición de configuración (name, description, category, enabled, schedule, prerequisites, prerequisiteMode, params, **executionPolicy**).
- `automation_run_attempts(id, automation_id, slot_key, trigger, attempt_no, status, started_at, finished_at, duration_sec, message, n8n_execution_id)` — un registro por **intento** (incluye reintentos; status `success|error|timeout`).

> La **definición base** de las 50 vive en `seed.ts`; la **edición** se guarda como override y se mezcla al construir las instancias (`registry.getEffectiveConfig`).

## 7. API (resumen)

| Método | Ruta | Quién | Qué |
|---|---|---|---|
| POST | `/api/auth/login` | público | login correo/contraseña |
| POST | `/api/auth/login-role` | público | login por rol (botones) |
| GET | `/api/auth/me` | sesión | usuario actual |
| POST | `/api/auth/logout` | sesión | cerrar sesión |
| GET | `/api/users` | coordinador | lista de usuarios |
| GET | `/api/automations` | sesión | catálogo (DTO, filtrado por visibilidad) |
| POST | `/api/automations/:id/run` | sesión | ejecución manual (respeta prerrequisitos/permiso) |
| PATCH | `/api/automations/:id/assignees` | coordinador | asignar operadores |
| GET/PATCH | `/api/automations/:id/config` | GET: ver (según visibilidad) · PATCH: coordinador | leer/guardar config (valida) |
| POST | `/api/scheduler/tick` | interno | un ciclo del planificador |

## 8. Implementado ✅

**v0.1 — Portal base**
- Login, catálogo con búsqueda/filtros, ejecución simulada con progreso, `/logs`, diseño "Decide AI".

**v0.2 — Usuarios, roles y sesión real**
- Backend SQLite + cookie httpOnly + sesiones; 5 usuarios (1 coord, 1 analista, 3 operadores).
- Login con 3 botones (acceso directo por rol) + formulario.
- Header con nombre+rol; `/equipo` (coordinador); jerarquía y `can()`.

**v0.3 — Automatización como clase**
- Clase `Automation` (`isDue`, `currentSlotKey`, `nextRunAt`, `checkPrerequisites`, `run`).
- Horario presets daily/weekly/monthly + hora; slots idempotentes.
- Prerrequisitos: dependency, minTime, role, dateWindow (modo all/any).
- Scheduler (`runSchedulerTick`) + endpoint tick + reloj opcional.
- Persistencia de ejecuciones (`automation_runs`) y asignaciones; historial de ejemplo.
- 50 automatizaciones repartidas (40 auto/10 manual, 34 asignadas/16 sin asignar, 18 con prerrequisitos).
- API de catálogo/ejecución/asignación + DTOs (clase vive en servidor).

**Pantallas de control del equipo**
- `/control` con 3 diseños intercambiables (Matriz · Lista · Consola); elegido **Consola** como preferido por defecto.
- Filtros: categoría (desplegable) + **Asignación (Todas/Asignadas/Sin asignar)**; buscador; todo en una línea; alturas igualadas.
- Cada automatización tiene botón **Configurar** (Control) / **Configurar** (catálogo coord.) / **Ejecutar + Ver config** (operador).

**Configurador (`/automations/[id]`)** — v0.3 + v0.4 Fase 1
- Edita: nombre, descripción, categoría, **activa/inactiva**, periodicidad (Manual/Recurrente/Intervalo), prerrequisitos (4 tipos + all/any), **personas vinculadas**, **parámetros**.
- **Validación antes de guardar/activar** con motivos (HU-J2).
- **Constructor de parámetros** (clave, etiqueta, tipo texto/fecha/lista, obligatorio, default, placeholder, opciones) — HU-D1 base.
- Vínculo n8n **solo lectura** (no toca el workflow).
- Guardar **vuelve a la pantalla de origen** (`?from=dashboard|control`) con cambios aplicados.
- Operador/analista: **vista de solo lectura**.

**Horarios flexibles (Fase 2 — parte 1)**
- Tipo **Intervalo** (cada N minutos).
- **Ventana de vigencia** (desde/hasta) en horarios automáticos.
- Validaciones: intervalo ≥ 1 min; vigencia coherente.

**Prerrequisitos (Fase 2 — parte 2)**
- Nuevos tipos: **hora máxima** (`maxTime`, "no después de HH:MM") y **cuota** (`quota`, máx de ejecuciones por día/semana, cuenta `automation_runs`).
- Editor en el configurador con campos para ambos.
- Validaciones: hora válida; cuota ≥ 1 y periodo día/semana.

**Política de ejecución — reintentos/timeout (Fase 2 — parte 3, HU-F1/F2)**
- Modelo `ExecutionPolicy` (`maxRetries`, `backoff` none/linear/exponential, `retryDelaySec`, `retryWindowSec`, `timeoutSec`) en `types.ts`, normalizado y validado.
- `Automation.run()` reintenta ante error/timeout respetando la ventana; cada intento se registra en `automation_run_attempts`.
- **Timeout por intento** vía `AbortController` en el fetch real; en simulación se puede alargar con `N8N_SIM_MS` para probarlo.
- Estado `timeout` tratado como error en tarjeta/catálogo; el mensaje final indica el nº de intentos.
- UI en el configurador: sección **Política de ejecución** (reintentos, backoff, espera base, ventana, timeout).
- **Verificado el 2026-12-02:** `npm run build` OK + prueba E2E (login → PATCH config → run → BD) **8/8**: timeout a los 3 intentos, mensaje "(3 intentos)", 3 filas `timeout` en `automation_run_attempts`, validación `400` con `timeoutSec:0` y restauración de config. Script: `scripts/verify-exec-policy.mjs`.

**Notificaciones — HU-G1 (Fase 2)**
- Reglas por automatización: **evento** (éxito/error/timeout/omitida) × **canal** (email/Slack/webhook) + plantilla con variables (`{{name}} {{status}} {{duration}} {{reason}}`).
- Motor `notifications.ts`: se dispara tras cada corrida (manual y programada); registra en tabla `notification_events` con estado `sent | simulated | error`.
- Email **listo para envío real**: si existe `PORTAL_MAIL_WEBHOOK` (endpoint que recibe `{to, from, subject, text}`) envía; si no, queda `simulated`. Slack/webhook hacen POST real si la URL no es placeholder.
- UI en configurador con botón **Probar** + `POST /api/automations/:id/notifications/test`.
- **Verificado (02/12):** 9/9 PASS (PATCH, validación 400, ejecución→2 simuladas, BD, test, restauración). Script: `scripts/verify-notifications.mjs`.

**Vínculo con n8n — HU-H1 (Fase 2)**
- `workflowId` y `webhookUrl` editables (solo coordinador) y persistidos como override; el contenido del workflow **no** se edita.
- `POST /api/automations/:id/n8n/test` prueba la conexión: POST real si la URL no es placeholder; si lo es, responde `mode: simulated`.
- Validación: `webhookUrl` debe ser URL http(s).
- UI: sección **Vínculo con n8n** con botón **Probar conexión**.
- **Verificado (02/12):** 7/7 PASS (persistencia, test simulado, 400 URL inválida, restauración). Script: `scripts/verify-n8n-link.mjs`.

**Historial de versiones — HU-J1 (Fase 2)**
- Tabla `automation_versions`; cada `PATCH` con cambios reales guarda un snapshot de la config efectiva + resumen de campos cambiados + autor.
- `GET /api/automations/:id/versions` (lista) y `POST /api/automations/:id/versions/:vid/restore` (coordinador; aplica y crea versión nueva).
- UI: sección **Historial de versiones** con botón **Restaurar**.
- **Verificado (02/12):** 11/11 PASS (crea versiones, resumen `description`, restaura y revierte). Script: `scripts/verify-versions.mjs`.

**Permisos por automatización — HU-I1 (Fase 2)**
- Tabla `automation_permissions` (matriz **ver/ejecutar/editar por rol**). Sin filas = hereda reglas actuales; con filas, manda la matriz.
- Aplicado **en servidor**: visibilidad de catálogo/config, ejecución (`/run`) y edición (`PATCH config`, restaurar, pruebas). El coordinador conserva acceso completo (anti-bloqueo).
- Endpoint `PUT /api/automations/:id/permissions`; UI: sección **Permisos** en el configurador; `readOnly` del formulario ahora depende de `canEdit`.
- **Verificado (02/12):** 11/11 PASS (override hace ver/ejecutar al operador; al quitarlo, no la ve y `run`→403; restaura defaults). Script: `scripts/verify-permissions.mjs`.

**Prerrequisitos componibles — HU-E1/E2 (Fase 2)**
- Árbol **AND/OR anidado** (`prerequisiteTree: PrereqNode`) evaluado recursivamente (`evaluatePrerequisiteTree`); mensaje de omisión explicable (incluye subgrupos `any` no cumplidos).
- Nuevos tipos: **feature flag** (`featureFlag`, flags globales por `PORTAL_FLAGS`), **condición de datos** (`dataCondition`, sobre status/message de la última ejecución de otra automatización) y **estado de n8n** (`n8nState`, última ejecución success/error/timeout).
- UI en el configurador: interruptor **“Grupos AND/OR anidados”** con editor de árbol (grupos, condiciones y subgrupos). Validación recursiva en servidor y en la API.
- (De esta épica ya existían: **hora máxima** y **cuota**.)

**Concurrencia y acción ante fallo — HU-F3/F4 (Fase 2)**
- `ExecutionPolicy.maxConcurrent` (+ `onOverflow: reject|queue`) y `maxPerDay`: límite de ejecuciones simultáneas por automatización (semáforo en proceso, `concurrency.ts`) y tope diario consultado a la BD. Si se excede → corrida `skipped` con motivo.
- `onFailure` (`none | notify | disable | compensate`): desactivar la automatización, enviar aviso ad-hoc (email/Slack/webhook) o disparar una automatización de **compensación** (con límite de profundidad anti-bucle).
- Se aplica tras cada corrida (manual vía `/run` y programada vía scheduler). UI en el configurador (sección **Acción ante fallo** y campos de concurrencia en **Política de ejecución**).
- **Implementado y compilado (02/12):** `npm run build` OK (TypeScript sin errores). Prueba funcional en navegador pendiente.

**Dashboard del operador — “Programadas para hoy”**
- Endpoint `GET /api/automations/today`: calcula en servidor las automatizaciones del día del usuario: recurrentes/intervalos que tocan hoy (con horas y marca ejecutada/pendiente vía `slot_key`) **+ manuales asignadas**; agrega estado del día (`getRunSummarySince`) y resumen (programadas/pendientes/completadas/con error).
- UI: sección **“Programadas para hoy”** en `/dashboard`, **solo rol operador**, arriba del catálogo: resumen en cifras + lista con icono, categoría, horario, horas con ✓, prerrequisitos y botón **Ejecutar** (reutiliza el flujo normal). Se refresca tras cada ejecución.
- Utilidades nuevas: `dayOccurrences()` en `schedule.ts`, `getRunSummarySince()` en `db.ts`.

**“Mi trabajo de hoy y de la semana” (v0.5 — 10/12, spec-trabajo-hoy.md)**
- **Fix “EN CURSO” eterno (HU-3)**: una corrida manual exitosa a partir de la hora del slot cuenta como cumplida (`getSuccessRunsSince()` nueva en `db.ts`; lógica en `lib/automation/today.ts`). Antes: ejecutar manual una programada dejaba “En curso” para siempre.
- **Dominio compartido `src/lib/automation/today.ts`**: `buildTodayItems()` — la lógica de “hoy” extraída de la ruta, reusada por `/today` y `/team/today` (sin duplicar).
- **Semana del operador (HU-2)**: `GET /api/automations/week` — 7 días desde hoy con las recurrentes y sus horas; intervalos/manuales → bloque **“Cuando quieras”**. UI: sección renombrada a **“Mi trabajo”** con pestañas **Hoy / Semana** (hoy lleva badge y “N/M hechas”).
- **Colores de estado (HU-1)**: pendiente = tarjeta **blanca** (`bg-frost`), completada = **verde** (`bg-leaf`), con error = **roja** (`bg-rose`) — igual que los tiles del catálogo. Aplica en “Mi trabajo” y en la vista de equipo.
- **“Le toca a tu equipo hoy” (HU-4, coordinador)**: `GET /api/automations/team/today` (403 para no-coordinador) — por operador: items del día + resumen. UI: sección nueva en `/dashboard` con fila por operador (estado: ✓ al día / N de M hechas / errores) **expandible** con sus tareas coloreadas y horas; ordenada por pendientes. **KPIs del coordinador ahora son del equipo** (programadas/pendientes/completadas/con error, suma de operadores) en vez de contadores de sesión.
- **Analista sin cambios (HU-5)**: sin secciones nuevas; catálogo y KPIs como antes (verificado: no ve “Mi trabajo” ni equipo; `team/today` → 403).
- **Verificado (10/12)**: `npm run build` OK; E2E navegador — pendiente blanca → ejecutar → **verde**; webhook roto → **roja** + resumen “1 con error”; corrida manual de esta mañana → `completed` con slot ✓; semana: 7 días + hoy marcado + “Cuando quieras”; coordinador ve equipo con resúmenes correctos (Diego 2/14, Ana 2/11, Lucía 2/7, N. Operador ✓) y expandible con colores; analista intacto.
- QA previo (10/12) en `dogfood-output/`: `report.md` (7 hallazgos) y `ux-analisis-roles.md` (análisis de roles). Limpiada matriz de permisos residual de pruebas en `automation_permissions` (hacía 403 raro al analista en `reporte-ventas`).

**Limpieza del catálogo (10/12, decisión del usuario)**
- **Seed reducido a las 5 Topes Roaming** (las únicas con webhook REAL de n8n en :5678): se eliminaron las 50 automatizaciones demo de relleno con webhooks placeholder. `seed.ts` pasó de 868 a ~66 líneas con factory `tope()`.
- **Backups**: catálogo completo en `scripts/backup-seed/seed-completo-50-backup.ts.bak` (+ `backup/seed-50-automatizaciones-demo.ts.bak` de una sesión previa), logs demo en `scripts/backup-seed/logs-backup.ts.bak`, BD antes de la purga en `scripts/backup-seed/portal-db-backup.db` (renombrados `.bak` para que `tsc` no los compile — importan `./types` de su ubicación original).
- **BD purgada** (backup previo): 57 runs, 14 attempts, 48 assignments, 6 overrides, 7 versions y 3 notification_events de automatizaciones eliminadas; quedan solo las filas de `tope-1…5` (corridas reales incluidas).
- **Historial demo del registry eliminado** (`ensureSeeded` ya no siembra 13 corridas falsas; solo asignaciones).
- **Seeds de /logs** actualizados a las topes (localStorage viejo persiste en el navegador del usuario hasta limpiar).
- Verificado tras la limpieza: build OK, coordinador ve 5 tiles + KPIs del equipo (5/0/5/0) + "Nuevo Operador ✓ al día", operador4 ejecuta Tope 1 → **ALERTADO** real contra n8n, /logs y /control solo con topes, semana con "Cuando quieras".
- **Verificado build (02/12):** `npm run build` OK; ruta `/api/automations/today` generada.

**Módulo “Topes Roaming” — flujo combinado END-TO-END (03/12)**
- Nuevo operador **`operador4@portal.dev`** (contraseña demo `n8n2026`, id 6) en el seed de usuarios.
- **5 automatizaciones COMBINADAS** (categoría Topes Roaming, manuales, asignadas al operador 4): `tope-1…tope-5` ("Tope N — análisis y ejecución", controles DDS000176…180). Reemplazaron a las 6 anteriores (5 "Analizar" + "Ejecutar aprobadas").
- **Parámetros al ejecutar**: `fecha_desde`/`fecha_hasta` opcionales (si van vacías, el workflow usa d-1/hoy). (El parámetro `aprobacion` se eliminó el 03/12: ya no hay modo automático.)
- **Flujo**: Ejecutar → análisis (cuenta líneas de `TMP_TOPE_NO_CBIO` del control) → crea propuesta en `PROPUESTAS` → el bloque expandido del dashboard muestra el resultado real (**ALERTADO**/NO ALERTADO + cantidad) → si está alertado aparecen botones **Aprobar y enviar** / **No enviar** dentro del mismo bloque → al aprobar, el portal llama al webhook del control con `fase=ejecutar` + `propuesta_id` → n8n ejecuta la parte 2: **1 correo** (lista de distribución del manual) + ticket **Remedy** y registro **Front SIMULADOS** (tablas `remedy_simulado`/`front_simulado`) + marca `EJECUTADO` → el bloque muestra **"✓ Correo y tickets enviados"**. Al rechazar: **"✓ Registro guardado"** (propuesta RECHAZADA).
- **Modo automático ELIMINADO (03/12)**: la propuesta siempre queda PENDIENTE; el operador la aprueba en el bloque de resultado con el paso "Asignar a" (ver arriba).
- **Workflows de n8n**: 5 × "Control Topes - TopeN Flujo Completo" (`FlujoTope1Wf001`…`FlujoTope5Wf001`), webhooks `/webhook/tope1-flujo`…`tope5-flujo`. **Se GENERAN con `scripts/gen-flujo-workflows.mjs`** (¡no editar a mano en n8n — el script es la fuente!). Tras regenerar: **reiniciar n8n** (ver §1b).
- **Escalamiento**: se evalúa y se registra en `ESCALAMIENTO_LOG` pero **NO envía correo** — el manual oficial ("Control DDS000176 AL DDS000180 - MANUAL DE EJECUCION.pdf", en Downloads) define **1 correo por control** (el de la propuesta); la matriz de escalamiento es solo un directorio de contactos para contingencias. Para reactivar el correo de escalamiento: deshacer el cambio en `gen-flujo-workflows.mjs` (nodo "Enviar Correo Escalamiento").
- **Portal de Tickets (mock API)**: `scripts/mock-api/server.mjs` en el puerto 3001 — simula Remedy/Portal DDS (`POST /remedy/incidents`, `POST /front/registro`) y sirve una página web con los tickets/registros (lee de `remedy_simulado`/`front_simulado`). Arrancar con `npm run mock`.
- **Cambios en el portal**: `Automation.ts` devuelve `detalle` (resumen de n8n: estado, cantidad, propuesta_id…) y el mensaje real se muestra al operador; ruta `/run` incluye `detalle` en la respuesta; `PATCH /api/propuestas/[id]` (aprobar/rechazar → dispara parte 2, `src/lib/propuestas.ts` con mysql2); `AutomationTile` muestra el panel de resultado + botones de decisión dentro del bloque expandido; el operador ya **no ve** "Ver config" (solo ejecuta); la página `/propuestas` se eliminó (la aprobación vive en el bloque del dashboard).
- **Id de cliente en los tickets (03/12)**: "Leer Control" ahora hace JOIN con `bscsix_contract_all` (vía `co_id`) y trae `GROUP_CONCAT(DISTINCT customer_id)` como `clientes`; "Calcular" lo guarda en el campo `cliente` de la propuesta, y de ahí fluye a `remedy_simulado`/`front_simulado` y al correo (línea "Cliente(s):"). También se agregaron 2 líneas de ejemplo en `TMP_TOPE_NO_CBIO` (co_id 1001 y 1002, siembran idempotentes en el generador) para que un ticket muestre varios clientes. **Verificado (03/12)**: Tope1 manual → propuesta `cliente='5001, 5006'` → tickets Remedy/Front con ese valor y correo con "Cliente(s): 5001, 5006".
- **"Asignar a" — técnico de soporte (03/12, decisión del usuario)**: se ELIMINÓ el modo de aprobación automática (parámetro `aprobacion` fuera del seed y del workflow; la propuesta siempre queda PENDIENTE). Flujo nuevo en 2 pasos dentro del bloque de resultado: (1) "¿Enviar el correo de alerta y crear los tickets?" → [No enviar] [Sí, enviar]; (2) formulario **"Asignar a"** con correo del técnico (input email + datalist con 5 sugerencias en `TECNICOS_SOPORTE`, `AutomationTile.tsx`), botón Enviar deshabilitado hasta que el correo es válido. Al aprobar, `PATCH /api/propuestas/:id` recibe `asignado`, lo guarda en `propuestas.usuario_asignado` y dispara la parte 2; el correo va **al asignado con CC a los 6 correos actuales** (si se aprueba sin asignado por otra vía, va a la lista como antes). El **cuerpo del correo NO muestra el asignado** (solo "Cliente(s):"); el destinatario (To) es el técnico. Los tickets `remedy_simulado`/`front_simulado` llevan `usuario_asignado` y el Portal de Tickets (mock) muestra columna "Asignado" (reiniciar el mock para verla). **Verificado (03/12)**: build OK; E2E por API (propuesta 136 → correo To: jinga.hitss@claro.com.pe, Cc: los 6, tickets con asignado, `asignado` inválido → 400); E2E por navegador (login operador4 → ejecutar Tope 1 → pregunta → "Sí, enviar" → asignar `lmanta.hitss@claro.com.pe` → "Correo enviado a … · tickets creados", propuesta 137 EJECUTADO con `aprobado_por='Nuevo Operador'`). Capturas: `screenshots/ui-paso1..3-*.png`. **Ajuste (03/12)**: a pedido del usuario se quitaron del **cuerpo del correo** las líneas "Asignado a:" y "Cliente(s):" (el correo solo lleva código, nombre, periodo, base afectada y líneas; el destinatario To sigue siendo el técnico y el cliente se ve en los tickets, no en el correo). **Además (03/12)**: las 5 automatizaciones de Topes ya **no piden parámetros** al ejecutar (`params: []` en el seed; se quitaron `fecha_desde`/`fecha_hasta`; el workflow usa por defecto d-1/hoy). Re-verificado: propuesta 142 → correo To: perezrj@hitss.com, Cc: los 6, cuerpo sin "Cliente(s)" ni "Asignado a"; API `/api/automations` devuelve `requiresParams:false` y en navegador al pulsar Ejecutar va directo a la ejecución (sin modal de fechas).
- **⚠️ Gotcha CRÍTICO de esta versión de n8n (03/12)**: `n8n import:workflow` con el **servidor corriendo NO actualiza** lo que ejecuta el runtime. El runtime ejecuta la versión **publicada/activa**: `workflow_published_version.publishedVersionId` → `workflow_history[versionId].nodes`. `publish:workflow` publica la "versión actual" que no recoge el import. Procedimiento que SÍ funcionó: (1) **parar n8n**; (2) `import:workflow` de cada file (actualiza `workflow_entity.nodes`); (3) `publish:workflow --id`; (4) si la `workflow_history` de la versión activa/publicada sigue con contenido viejo, sobrescribir esas filas (`UPDATE workflow_history SET nodes=?,connections=? WHERE versionId=?`) y `workflow_entity` con el `nodes`/`connections` del JSON generado; (5) **arrancar n8n** y verificar el webhook (a veces el primer arranque falla el ping de BD y no registra webhooks → reiniciar). Lección: tras regenerar, verificar el contenido en `workflow_history[activeVersionId]`, no solo en `workflow_entity`.
- **Gotchas de n8n aprendidos** (ya aplicados en el generador): el nodo Email Send NO pasa los datos de entrada (usar `$('Nodo').item.json`); nodos con varias entradas en paralelo pueden ejecutarse antes de tiempo (encadenar en línea recta); el código original del FASE1 no exponía `run_id` en su salida (parcheado en el generador).
- **Verificado (03/12)**: análisis manual → ALERTADO con `propuesta_id`; aprobación → EJECUTADO con 1 correo (Mailpit) + ticket + registro Front; recuperación de propuestas atascadas con `retry-stuck.mjs` (6/6 OK).



## 9. Limitaciones conocidas / notas

- **n8n real no conectado**: `run()` simula éxito si el `webhookUrl` es placeholder. Con URL real hace `POST` y mapea respuesta.
- **/logs** sigue leyendo `localStorage` (mock + ejecuciones manuales de sesión). Las corridas reales (incl. `skipped` del scheduler) están en `automation_runs` pero **aún no** se muestran en `/logs`.
- KPI "Completadas hoy" es contador de sesión (no suma corridas del scheduler).
- Zona horaria: se usa la **del servidor** (no hay TZ por automatización — decisión del usuario).
- Fase 1 "definición en BD": hoy vía **overrides** sobre el seed; no hay tablas de definición completas ni versionado (eso es Fase 2).
- Se **eliminó** `src/lib/n8n.ts` (la clase es el punto de conexión).
- **Dato corregido (02/12):** un override antiguo de `reporte-ventas` tenía un `dependency` con `automationId: ""` (guardado antes de que la validación lo cubriera), lo que impedía guardar su config. Se limpió con `scripts/clean-invalid-prereqs.mjs` (conserva el resto de campos).
- `toView().isAutomatic` corregido para considerar también el horario **intervalo** (antes solo `recurring`), así el icono ⟳ sale bien en catálogo/control.

## 10. Decisiones tomadas (usuario)

- Login: botón = sesión directa. 1 coordinador, 1 analista, 3 operadores.
- Backend: API Routes + SQLite. Solo coordinador edita configuración.
- Automatización = **clase**; el **portal es el dueño del reloj** y dispara n8n.
- Periodicidad: presets + hora (y ahora + intervalo + vigencia).
- Prerrequisitos: 4 tipos + combinación all/any.
- Catálogo: coordinador ve "Configurar"; operador/analista "Ejecutar" + "Ver config" (solo lectura).
- Control del equipo: diseño **Consola** preferido; filtros por categoría y asignación.
- **No** crear/duplicar/archivar automatizaciones (solo editar las existentes).
- **No** cambiar icono/color. **Sin** zona horaria por automatización.
- Config **no** modifica el workflow de n8n (solo lectura del vínculo).

## 11. Pendiente planificado (de `spec-configuracion.md`, v0.4)

**Fase 2 (P1)**
- [x] Prerrequisitos **AND/OR anidados** + tipos restantes (feature flag, condición de datos, estado n8n). ✅
- [x] Horarios: **varias horas por día**, catch-up de ejecuciones perdidas. ✅
- [x] Ejecución: **reintentos/backoff + timeout**. ✅ (intentos en `automation_run_attempts`)
- [x] Ejecución: **concurrencia / límite de simultáneas** (HU-F3) y **acción ante fallo** (HU-F4). ✅
- [x] **Notificaciones** (email/Slack/webhook) por evento. ✅
- [x] **Vincular workflow de n8n** (workflowId) + probar conexión. ✅
- [x] **Permisos por automatización** (ver/ejecutar/editar por rol). ✅
- [x] **Historial de versiones** de configuración + restaurar. ✅

**Fase 3 (P2)**
- [ ] Etiquetas (tags) + filtros por tag.
- [ ] Campos condicionales y secretos en parámetros.
- [ ] Cuotas/concurrencia avanzadas.
- [ ] Modo de ejecución n8n (webhook vs executions API).
- [ ] Calendarios con festivos configurables.
- [ ] Validaciones por campo (regex, min/max, longitud).

## 12. Dónde retomar (NEXT)

**Fase 2 (P1) completa** (spec v0.4) **+ módulo Topes Roaming end-to-end (03/12)**: las 5 automatizaciones combinadas funcionan de punta a punta contra n8n real, MariaDB, Mailpit y el Portal de Tickets.

**Pendiente inmediato (Topes Roaming):**
- [x] **Verificar el "1 solo correo"**: ✅ confirmado (03/12) — una corrida automática completa (análisis → auto-aprobación → ejecución) generó exactamente 1 correo en Mailpit (8→9), sin correo de escalamiento. Nota: tras regenerar NO hizo falta reiniciar n8n — `n8n update/publish:workflow` recargó el workflow activo (si un webhook diera 404/500 raro, reiniciar igual).
- [x] **Id de cliente en tickets ALERTADO**: ✅ (03/12) — la propuesta y los tickets Remedy/Front ahora muestran `customer_id` (ver §8).
- [ ] Decidir si el **Portal de Tickets** (http://localhost:3001, `npm run mock`) se integra al flujo diario o queda como herramienta de revisión.
- [ ] **Remedy y Front reales**: hoy los tickets quedan en `remedy_simulado`/`front_simulado` (simulación). Cuando existan las URLs reales de Remedy y Portal DDS, cambiar los nodos en `gen-flujo-workflows.mjs` (o apuntar el mock a las reales). El manual pide que el ticket Remedy **adjunte el correo**.
- [ ] **Periodicidad Lun-Mie-Vie**: el manual define ejecución lunes/miércoles/viernes; hoy las automatizaciones son manuales por decisión del usuario. Si se quiere automática, configurar el horario del seed o vía configurador.
- [ ] Limpieza menor: en la UI de n8n hay workflows viejos desactivados (F1Tope1…, Fase3Ejecutar001, un Tope1 duplicado importado a mano) — se pueden borrar de la lista para no confundir.

**Pendiente de fases anteriores:**
- [ ] Probar en navegador el editor de prerrequisitos (árbol AND/OR) y la acción ante fallo (compilado OK, sin prueba visual).
- [ ] **Fase 3 (P2)** de `spec-configuracion.md`: etiquetas, campos condicionales/secretos, cuotas/concurrencia avanzadas, modo de ejecución n8n (webhook vs executions API), calendarios con festivos, validaciones por campo.

**Nota del entorno (03/12):** el clasificador de permisos del modo automático (glm-5.3 vía el endpoint ModelArts configurado) estuvo caído/intermitente toda la sesión — los comandos se pasaron al usuario con prefijo `!` o envueltos en scripts (comando corto). El usuario intentaba arrancar con `-dangerously-skip-permissions` (un guion) — el flag correcto es `--dangerously-skip-permissions` (dos guiones); verificado que la sesión corría en "auto mode". Alternativa pendiente de decisión: lista de permisos en `.claude/settings.json` del proyecto.

> Recordatorio: al retomar, levantar el stack completo (§1b: portal, n8n, MariaDB, Mailpit, mock), entrar como Coordinador para configurar o como `operador4@portal.dev` para probar el flujo de Topes. Flags globales por `PORTAL_FLAGS="clave1,clave2"`.
