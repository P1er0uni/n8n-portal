# Spec — Automatización como clase (dominio, horario, prerrequisitos y ejecución)

> Versión 0.3 · 2026-12-01 · Estado: **implementado**
> Continúa `spec-usuarios.md` (roles v0.2). Se apoya en `src/lib/automations.ts`, `src/lib/n8n.ts`, `src/lib/db.ts`, `src/lib/roles.ts`.

## 1. Visión

Dejar de tratar la automatización como un objeto de datos plano y modelarla como una **clase `Automation`** de la que se instancian **objetos**. Cada objeto sabe **cuándo toca ejecutarse** (periodicidad + hora fija), **si puede ejecutarse** (prerrequisitos) y **cómo ejecutarse** (dispara un workflow de n8n asociado). El **portal** es dueño del reloj: calcula vencimientos y dispara n8n.

## 2. Alcance

**Dentro (v0.3)**
- Clase `Automation` con métodos de dominio: `isDue`, `nextRunAt`, `checkPrerequisites`, `run`
- Horario por **presets** (daily / weekly / monthly) + **hora del día**
- **Prerrequisitos** de 4 tipos: dependencia de otra automatización, hora mínima del día, permiso/rol, ventana de fechas/días hábiles — combinables
- **Planificador** (Scheduler) que en cada *tick* encuentra lo vencido y lo ejecuta
- Vínculo con n8n: `workflowId` / `webhookUrl` por objeto; `run()` dispara el webhook
- Registro de ejecuciones en SQLite (`automation_runs`) con estados success / error / skipped / canceled
- Migración de las 50 automatizaciones actuales a instancias de la clase

**Fuera (v0.3)**
- Edición de automatizaciones desde la UI (siguen definidas por código/seed)
- Reglas **generales** de visibilidad por rol/categoría (spec aparte). Aquí sí entra la visibilidad derivada de la **asignación a operadores** (§7.1)
- Intervalos arbitrarios (cada N min) y cron: descartados en esta iteración (ver §12)
- Ejecuciones únicas one-shot: descartadas (la "hora fija" es la hora del día de la recurrencia)

## 3. Modelo de dominio

### 3.1 Horario (presets + hora)

```ts
export type Frequency = "daily" | "weekly" | "monthly";

export interface ManualSchedule {
  type: "manual";           // solo se ejecuta a mano
}

export interface RecurringSchedule {
  type: "recurring";
  frequency: Frequency;
  atTime: string;           // "HH:MM" 24h, en la zona horaria del portal
  daysOfWeek?: number[];    // 0=Dom … 6=Sáb  (solo weekly)
  dayOfMonth?: number;      // 1..31          (solo monthly; se recorta al último día del mes)
}

export type Schedule = ManualSchedule | RecurringSchedule;
```

### 3.2 Prerrequisitos

```ts
export type PrerequisiteMode = "all" | "any";   // por defecto "all"

export interface DependencyPrerequisite {
  type: "dependency";
  automationId: string;                    // debe existir y haberse ejecutado
  requireStatus?: "success";               // v0.3: siempre éxito
  withinMinutes?: number;                  // opcional: corrida exitosa reciente (si no, "alguna vez")
}
export interface MinTimePrerequisite    { type: "minTime"; time: string; }            // "HH:MM"
export interface RolePrerequisite       { type: "role"; roles: Role[]; }              // reusa roles v0.2
export interface DateWindowPrerequisite {
  type: "dateWindow";
  from?: string;                           // ISO date "YYYY-MM-DD"
  to?: string;
  businessDaysOnly?: boolean;              // Lun–Vie menos festivos configurables
}

export type Prerequisite =
  | DependencyPrerequisite | MinTimePrerequisite | RolePrerequisite | DateWindowPrerequisite;
```

### 3.3 Contexto de evaluación y resultado

```ts
import type { PublicUser } from "./db-types";
import type { Role } from "./roles";

export interface PrerequisiteContext {
  now: Date;
  timezone: string;                                    // eje de todos los cálculos de hora
  actor: { kind: "system" } | { kind: "user"; user: PublicUser };
  lastSuccessfulRun(automationId: string): Date | null; // consulta a automation_runs
  isBusinessDay(d: Date): boolean;                     // Lun–Vie menos festivos
}

export interface PrerequisiteResult {
  ok: boolean;
  failed: { code: string; message: string }[];         // motivo legible para logs/UI
}
```

### 3.4 Resultado de ejecución

```ts
export type RunStatus = "success" | "error" | "skipped" | "canceled";

export interface RunResult {
  status: RunStatus;
  startedAt: Date;
  finishedAt: Date;
  durationSec: number;
  message: string;
  n8nExecutionId?: string;
  skipReason?: string;       // presente si status === "skipped"
}
```

### 3.5 La clase

```ts
export interface AutomationConfig {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: AutomationIcon;
  n8n: { workflowId?: string; webhookUrl?: string };   // al menos uno
  schedule: Schedule;
  prerequisiteMode?: PrerequisiteMode;                 // default "all"
  prerequisites?: Prerequisite[];
  params: AutomationParam[];
  /** ids de operadores responsables (v0.3) — responsabilidad y visibilidad, NO permiso de ejecución */
  assignees?: string[];
}

export class Automation {
  constructor(config: AutomationConfig);

  // identidad + vínculo
  readonly id: string;
  readonly name: string;
  // …resto de campos del config expuestos como propiedades

  /** ¿Le toca ejecutarse en `now`? Considera el horario y la última vez atendida. */
  isDue(now: Date, lastHandledSlot: string | null): boolean;

  /** Clave del "slot" vigente para `now` (ver §4.2), o null si es manual. */
  currentSlotKey(now: Date): string | null;

  /** Próxima fecha en que tocaría, después de `after`, o null si es manual. */
  nextRunAt(after: Date): Date | null;

  /** Evalúa prerrequisitos contra el contexto. */
  checkPrerequisites(ctx: PrerequisiteContext): PrerequisiteResult;

  /** Orquesta: evalúa prerrequisitos y dispara n8n. */
  run(ctx: PrerequisiteContext, opts?: { force?: boolean }): Promise<RunResult>;
}
```

`run()` hace, en orden:
1. `checkPrerequisites(ctx)` → si falla y `!force` → devuelve `RunResult` con `status: "skipped"` y `skipReason` (no dispara n8n).
2. Si pasa (o `force`) → `POST {n8n.webhookUrl}` con `{ source:"n8n-portal", automationId, params, slot }` → mapea respuesta a `RunResult`.
3. Emite el resultado al registro (`automation_runs`).

> `force` permite a un usuario autorizado saltarse prerrequisitos **excepto** el de permiso/rol (§7), y queda registrado como ejecución forzada.

## 4. Semántica del horario

> **"Automática" en v0.3 = solo por horario.** Una automatización es automática cuando tiene un `schedule` recurrente y el Scheduler la dispara sola. **No** hay disparos por evento externo en esta versión (decisión §12).

### 4.1 `isDue(now, lastHandledSlot)`
- **manual** → siempre `false` por reloj (solo se corre a mano).
- **daily** → due si `now ≥ HH:MM de hoy` **y** el slot de hoy (`daily:YYYY-MM-DD:HH:MM`) ≠ `lastHandledSlot`.
- **weekly** → due si hoy es un `daysOfWeek`, `now ≥ HH:MM`, **y** no se atendió el slot de hoy.
- **monthly** → due si hoy es `dayOfMonth` (o el último día si el mes es más corto), `now ≥ HH:MM`, **y** no se atendió el slot de este mes.

### 4.2 Slots (idempotencia)
Cada ocurrencia programada es un **slot** con clave única:
- daily → `daily:2026-12-01:08:00`
- weekly → `weekly:2026-12-01:09:00`
- monthly → `monthly:2026-12:03:00`

Una vez que un slot se **atiende** (se ejecuta o se salta por prerrequisito), no se vuelve a disparar en ese mismo tick/nivel. Esto evita dobles ejecuciones y bucles cada tick. `lastHandledSlot` se deriva de la fila más reciente en `automation_runs` para ese automation+slot.

### 4.3 Zona horaria
Un único `timezone` configurable (`PORTAL_TZ`, por defecto la del servidor). Todos los cálculos de `atTime`, días y slots se hacen en esa zona. **No** hay horarios por usuario en v0.3.

## 5. Prerrequisitos: evaluación y comportamiento

- `prerequisiteMode: "all"` (default) exige que **todos** se cumplan; `"any"` basta uno. El detalle por tipo:
  - **dependency**: `lastSuccessfulRun(automationId) != null` y, si `withinMinutes`, la corrida debe ser reciente.
  - **minTime**: `now` (en la zona) ≥ `time`.
  - **role**: si `actor.kind === "user"`, su rol debe estar en `roles`; si es `"system"`, **pasa** (el reloj ya está autorizado).
  - **dateWindow**: `from ≤ hoy ≤ to` (en la zona) y, si `businessDaysOnly`, `isBusinessDay(hoy)`.
- **Cuando no se cumplen** en un tick programado: no se ejecuta; se registra una corrida `skipped` con `skipReason` y **se marca el slot como atendido** (no reintenta en el mismo slot; volverá en la próxima ocurrencia).
- **Ejecución manual**: corre `run()` con `actor` = usuario; respeta prerrequisitos salvo `force` (que igual exige rol). El rol exigido por `RolePrerequisite` **nunca** se puede saltar con `force`.

## 6. El reloj: Scheduler

```ts
export class Scheduler {
  constructor(deps: { automations: Automation[]; clock: () => Date; runStore: RunStore });

  /** Un ciclo: encuentra lo vencido y lo ejecuta. Devuelve los resultados. */
  async tick(): Promise<RunResult[]>;
}
```

Reglas:
- Recorre todas las `automations`, calcula `isDue(now, lastHandledSlot)`; por cada una vencida llama `run(ctx)` con `actor: { kind: "system" }`.
- **Idempotencia** por `slot_key` único en BD (índice `UNIQUE(automation_id, slot_key)`): aunque dos ticks coincidan, solo uno gana.
- **Un tick a la vez** (lock en proceso/BD). Las ejecuciones dentro de un tick pueden ir en paralelo con un tope (p. ej. 4).
- **Catch-up / servidor apagado**: si al volver el servidor ya se pasó el slot, solo se ejecuta si `now − slot ≤ graceMinutes` (configurable, default 0 = se descarta el slot perdido). Se documenta como decisión (§12).
- **Cómo se dispara el tick** (implementación, no dominio): en dev con `node-cron` dentro del proceso; en prod, un endpoint `POST /api/scheduler/tick` llamado por un cron externo (o el mismo node-cron si el hosting lo permite). El Scheduler es agnóstico a la fuente.

## 7. Roles y permiso para ejecutar

- Reusa `src/lib/roles.ts` (`Role`, `can`). No se introduce una jerarquía nueva.
- El **permiso para ejecutar** una automatización concreta se modela hoy como `RolePrerequisite` (qué roles pueden correrla). La **visibilidad** (qué ve cada rol en el catálogo) es otra regla y va en su propia spec — aquí solo se bloquea la ejecución y se registra.
- Ejecución programada = identidad `system` (autorizada por diseño); ejecución manual = identidad del usuario y sí pasa por `RolePrerequisite`.

### 7.1 Asignación a operadores (responsabilidad y visibilidad)

El **coordinador** asigna una automatización a **uno o más operadores**. La asignación define **responsabilidad y visibilidad**, NO permiso de ejecución (eso lo sigue gobernando `RolePrerequisite`).

- **Modelo**: `Automation.assignees: string[]` (ids de usuario con rol `operador`) + tabla N:N en SQLite:

```sql
CREATE TABLE IF NOT EXISTS automation_assignments (
  automation_id TEXT NOT NULL,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (automation_id, user_id)
);
```

- **Visibilidad resultante (base, para esta iteración)**:
  - Coordinador y analista ven **todas** las automatizaciones.
  - Operador ve las **asignadas a él**.
  - Las reglas *generales* de visibilidad por rol/categoría quedan en su propia spec; esto es el mínimo derivado de la asignación.
- **Invariantes**: solo el coordinador asigna/reasigna; solo se asignan usuarios con rol `operador`; asignar no habilita ejecutar si el `RolePrerequisite` no lo permite.

## 8. Vínculo con n8n

- Cada objeto lleva `n8n.workflowId` y/o `n8n.webhookUrl`.
- **Ejecutar (v0.3)**: `POST {webhookUrl}` con `{ "source": "n8n-portal", "automationId", "params", "slot" }`. La respuesta se mapea a `RunResult` (`success`/`error`, `n8nExecutionId`, duración). Si el workflow no responde en un timeout, `status: "error"`.
- **Estado real (futura)**: `workflowId` habilita consultar ejecuciones por la API de n8n (polling) y sustituir la duración/estado simulados.
- Mientras no haya webhook real, `run()` cae en la simulación actual de `src/lib/n8n.ts` (progreso 0→100 con jitter), pero la forma del `RunResult` ya es la definitiva.

## 9. Persistencia

- **Definiciones** (la clase y sus configs): en **código** (`src/lib/automations/seed.ts` instancia `new Automation(config)`). Editable desde UI en una spec futura. El objeto no se serializa a BD.
- **Estado de ejecución**: tabla SQLite nueva en `src/lib/db.ts`:

```sql
CREATE TABLE IF NOT EXISTS automation_runs (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  automation_id    TEXT NOT NULL,
  slot_key         TEXT,                          -- null para ejecuciones manuales
  trigger          TEXT NOT NULL,                 -- 'scheduled' | 'manual'
  status           TEXT NOT NULL,                 -- success | error | skipped | canceled
  actor            TEXT,                          -- userId para manual, null para system
  started_at       TEXT NOT NULL,
  finished_at      TEXT NOT NULL,
  duration_sec     REAL NOT NULL,
  message          TEXT NOT NULL,
  skip_reason      TEXT,
  n8n_execution_id TEXT,
  UNIQUE (automation_id, slot_key)                -- idempotencia del scheduler
);
```

- `lastRunAt` / `lastStatus` del listado se **derivan** de `automation_runs` (última fila por automation). Se sustituye el mock de `lastRun/lastStatus` del seed cuando el sistema empiece a registrar corridas.

## 10. Frontera servidor ↔ cliente (importante en Next)

- La clase `Automation` **vive en el servidor** (tiene métodos y hace llamadas a n8n). **No** se puede pasar una instancia de clase a un Client Component.
- Al cliente se le entrega un **DTO plano** (`AutomationView`): los campos de datos + `nextRunAt`/`scheduleLabel` ya calculados, vía route handler (`GET /api/automations`). La UI actual (`AutomationTile`, dashboard) consume ese DTO; renombramos el `Automation` interface actual → `AutomationView`.
- Así la lógica (scheduling/prerrequisitos) queda en el servidor y no se filtra ni se duplica en el bundle.

## 11. Migración de las 50 automatizaciones

Cada entrada actual de `AUTOMATIONS` se convierte en un `AutomationConfig`. Ejemplos de asignación para que el catálogo muestre el modelo:

| Automatización | schedule | prerrequisitos (ejemplo) |
|---|---|---|
| Reporte de ventas diario | daily 08:00 | businessDaysOnly |
| Backup de base de datos | daily 02:00 | — |
| Limpieza de logs antiguos | monthly día 1, 03:00 | — |
| Sincronizar inventario | daily 07:00 | dependency: backup-db (withinMinutes 360) |
| Generación de facturas | monthly día 1, 09:00 | dependency: conciliacion-bancaria; role: coordinador, analista |
| Health check de infraestructura | daily 01:00 | — |
| Cálculo de nómina mensual | monthly día 28, 16:00 | businessDaysOnly; role: coordinador |
| Resto | `manual` | — |

Lo no listado queda `manual` por defecto, para no inventar horarios sin criterio. Las dependencias y permisos son **datos de ejemplo**, ajustables.

## 12. Supuestos y decisiones abiertas

**Supuestos tomados (corrígelos si no aplican):**
1. `timezone` único vía `PORTAL_TZ` (default: la del servidor).
2. Combinación de prerrequisitos por defecto `all`.
3. Prerrequisito fallido ⇒ se **salta** y se registra; no se reintenta dentro del mismo slot.
4. Ejecución manual respeta prerrequisitos; `force` los salta excepto el de rol.
5. Slots perdidos (servidor apagado) se descartan salvo dentro de `graceMinutes` (default 0).
6. `dayOfMonth` en meses cortos se recorta al último día.
7. "Días hábiles" = Lun–Vie menos festivos configurables (lista en config).
8. Intervalos (cada N min) y cron: **fuera de alcance** (se descartaron al elegir presets).
9. Definiciones en código (seed); sin alta/edición por UI en esta iteración.

**Decisiones abiertas (para próximas specs):**
- ¿Reglas de visibilidad por rol (qué categorías ve quién)? (spec propia)
- ¿El coordinador podrá editar horario/prerrequisitos desde la UI?
- ¿Comportamiento si n8n está caído: reintentos con backoff?
- ¿Intervalos cortos (cada 5 min) para tareas técnicas? (si se necesitan, se reabre §4)

## 13. Historias de usuario

**HU-01 · Definir periodicidad**
> Como coordinador, quiero que una automatización se ejecute cada día/semana/mes a una hora, para no dispararla a mano.

- [ ] Puedo configurar `frequency` (daily/weekly/monthly) + `atTime`
- [ ] Weekly acepta días de la semana; monthly acepta día del mes
- [ ] El listado muestra la próxima ejecución (`nextRunAt`) legible

**HU-02 · Hora fija del día**
> Como coordinador, quiero fijar la hora exacta (HH:MM) de la recurrencia, para que corra en el momento operativo correcto.

- [ ] `atTime` se interpreta en `timezone` del portal
- [ ] Cambiar la hora recalcula `nextRunAt` en consecuencia

**HU-03 · Prerrequisito: dependencia de otra automatización**
> Como coordinador, quiero que "Generación de facturas" solo corra si "Conciliación bancaria" terminó bien, para no facturar con datos inconsistentes.

- [ ] Si la dependencia no tiene éxito reciente, la corrida programada se registra `skipped` con el motivo
- [ ] El motivo se ve en `/logs` junto a la ejecución omitida

**HU-04 · Prerrequisito: hora mínima del día**
> Como coordinador, quiero impedir que cierta automatización corra antes de las 22:00, para respetar la ventana operativa.

- [ ] `minTime` bloquea ejecuciones antes de la hora indicada (modo `all`)
- [ ] En modo `any` combinado con otros, se evalúa según la regla

**HU-05 · Prerrequisito: permiso/rol**
> Como coordinador, quiero que solo ciertos roles puedan ejecutar una automatización, para controlar quién la dispara.

- [ ] Un operador sin permiso manualmente recibe rechazo claro, sin ejecutar
- [ ] `force` no salta el prerrequisito de rol

**HU-06 · Prerrequisito: ventana de fechas / días hábiles**
> Como coordinador, quiero restringir automatizaciones a días hábiles o a un rango de fechas, para que no corran fuera de contexto.

- [ ] `businessDaysOnly` impide ejecutar sábados/domingos/festivos
- [ ] `from`/`to` limitan el rango de fechas válido

**HU-07 · El portal decide y dispara n8n**
> Como operador, quiero que el portal ejecute lo que toca automáticamente y dispare el workflow de n8n, sin intervención.

- [ ] El Scheduler en cada tick ejecuta lo vencido y llama al webhook de n8n
- [ ] El resultado (éxito/error/duración) queda en `automation_runs` y se refleja en `/logs`
- [ ] No hay dobles ejecuciones del mismo slot

**HU-08 · Ejecución manual con prerrequisitos**
> Como usuario autorizado, quiero poder ejecutar una automatización a mano, respetando sus reglas.

- [ ] La ejecución manual evalúa prerrequisitos con el usuario como actor
- [ ] Si falta un prerrequisito, ve el motivo; con permiso puede forzar (registrado)

**HU-09 · Asignar automatización a operadores**
> Como coordinador, quiero asignar una automatización a uno o más operadores, para dejar claro quién es responsable de atenderla.

- [ ] Puedo seleccionar varios operadores y guardar la asignación (N:N)
- [ ] Solo se aceptan usuarios con rol `operador`
- [ ] La asignación no cambia el permiso de ejecución (`RolePrerequisite` sigue aplicando)

**HU-10 · Ver mis automatizaciones asignadas**
> Como operador, quiero ver solo las automatizaciones que me asignaron, para saber qué me corresponde.

- [ ] En "Mis automatizaciones" veo las asignadas a mí
- [ ] El coordinador y el analista siguen viendo todas

**HU-11 · Reasignar / desasignar**
> Como coordinador, quiero reasignar o quitar operadores de una automatización, para mantener actualizada la responsabilidad.

- [ ] Puedo añadir y quitar operadores sin afectar el historial de ejecuciones
- [ ] Al desasignar, la automatización deja de aparecer para ese operador

## 14. Criterios de aceptación (fin de iteración)

- [ ] `Automation` es una clase instanciable; las 50 actuales son objetos de esa clase
- [ ] `isDue`, `nextRunAt`, `currentSlotKey` son correctos para daily/weekly/monthly (con zona horaria) y para manual
- [ ] Los 4 tipos de prerrequisito se evalúan; `all`/`any` funcionan
- [ ] El Scheduler ejecuta lo vencido una sola vez por slot y registra en `automation_runs`
- [ ] Una corrida bloqueada por prerrequisito queda `skipped` con motivo visible en `/logs`
- [ ] La ejecución dispara el webhook de n8n (o simula, si aún no hay webhook real) y persiste el `RunResult`
- [ ] `GET /api/automations` entrega DTOs planos al cliente; la UI no importa la clase
- [ ] El coordinador asigna/reasigna automatizaciones a operadores; el operador ve solo las suyas
- [ ] `npm run build` pasa; tests de `isDue`/prerrequisitos cubren los casos borde (fin de mes, domingo, festivo, dependencia vencida)

## 15. Futuro (v0.4+)

1. Consultar ejecuciones reales de n8n por `workflowId` (estado/duración reales, no simulados)
2. UI para crear/editar automatizaciones y sus horarios/prerrequisitos
3. Reglas de visibilidad por rol sobre el catálogo
4. Reintentos con backoff ante caída de n8n; alertas
5. Intervalos cortos (cada N min) y expresiones cron si el negocio lo pide

## 16. Notas de implementación (v0.3)

Estructura creada:
- `src/lib/automation/types.ts` — tipos del dominio (horario, prerrequisitos, DTO, resultados)
- `src/lib/automation/schedule.ts` — `isDue`, `currentSlotKey`, `nextRunAt`, `scheduleLabel`
- `src/lib/automation/prerequisites.ts` — evaluación (`all`/`any`) y etiquetas
- `src/lib/automation/Automation.ts` — la clase (métodos de dominio + disparo de n8n)
- `src/lib/automation/seed.ts` — las 50 configuraciones
- `src/lib/automation/registry.ts` — instancia las 50, siembra historial/asignaciones y arma DTOs
- `src/lib/automation/context.ts` — contexto (ahora, actor, días hábiles, `PORTAL_TZ`)
- `src/lib/automation/scheduler.ts` — `runSchedulerTick()`
- SQLite: tablas `automation_runs` y `automation_assignments` en `src/lib/db.ts`
- APIs: `GET /api/automations`, `POST /api/automations/[id]/run`, `PATCH /api/automations/[id]/assignees`, `POST /api/scheduler/tick`
- `src/instrumentation.ts` — reloj en proceso si `PORTAL_SCHEDULER=on` (apagado por defecto)

Decisiones de implementación / límites conocidos:
- **Zona horaria**: los cálculos usan la hora local del servidor (`PORTAL_TZ` se resuelve pero no se aplica aritmética de TZ arbitraria; hacerlo requiere una librería). Ver §4.3.
- **n8n**: mientras `webhookUrl` sea el placeholder `tu-dominio.dev`, `run()` simula éxito (~300 ms). Con una URL real, hace `POST` y mapea la respuesta.
- **/logs**: sigue leyendo `localStorage` (mock + ejecuciones manuales de la sesión). Las corridas reales (incluidas las `skipped` del scheduler) quedan en `automation_runs` y aún **no** se muestran en `/logs` — pendiente de la spec de historial.
- **KPI "Completadas hoy"**: sigue siendo un contador de sesión del cliente; no suma las corridas del scheduler.
- **"Automática" = solo por horario**: sin disparos por evento (decisión §12).
- Las corridas manuales y del scheduler quedan registradas en `automation_runs`; `lastRun/lastStatus` de las tarjetas se derivan de ahí (con historial de ejemplo sembrado en el primer arranque).
- Reset de datos: borrar `data/portal.db` restablece el seed limpio.
