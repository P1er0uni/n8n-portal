# Plan — "Mi trabajo de hoy y de la semana" (ejecuta `spec-trabajo-hoy.md`)

> Orden: lógica de dominio → API → UI operador → UI coordinador → build → E2E navegador.

## Fase 0 — Contexto verificado
- [x] Leídas: `api/automations/today/route.ts` (126 lín), `dashboard/page.tsx` (819), `lib/db.ts` (runs/asignaciones), `lib/automation/schedule.ts` (`dayOccurrences`, `nextRunAt`, `slotKey`), colores actuales (`bg-frost`/`bg-leaf`/`bg-rose`, chips `bg-mint/90`).

## Fase 1 — Dominio compartido
- [ ] `src/lib/automation/today.ts` (nuevo): `buildTodayItems(automatizaciones, now)` con la lógica extraída de `/today`, + fix HU-3: slot cumplido si hay corrida exitosa (`getRunSummarySince` da count/lastStatus; se agrega `getSuccessRunsSince(automationId, sinceIso)` a `db.ts` → array de horas exitosas para marcar slots con `timeToMinutes(at) <= hora de corrida`).
- [ ] `/api/automations/today` pasa a usar el módulo (misma respuesta + `done` corregido).

## Fase 2 — API semana y equipo
- [ ] `GET /api/automations/week` (nuevo): 7 días desde hoy. Por día: items recurrentes con ocurrencias (`dayOccurrences` por fecha); intervalos y manuales → bloque `whenever` (label del horario). Día 0 incluye estado (reusa `buildTodayItems`).
- [ ] `GET /api/automations/team/today` (nuevo, solo coordinador): `listUsers()` filtrado a operadores; por operador `buildTodayItems` sobre sus asignadas visibles + resumen por operador.
- [ ] Helper de permisos: `visibleAutomationsForUser` recibe usuario — reuso directo.

## Fase 3 — UI operador (dashboard)
- [ ] Pestañas "Hoy / Semana" (botones pill, estilo Consola de /control).
- [ ] "Hoy": tarjetas con color de fondo según estado (frost / leaf / rose), chips de hora verde cuando done, badge de estado.
- [ ] "Semana": lista de días con fecha corta; items compactos (icono, nombre, horas); "Cuando quieras" al final.
- [ ] Tras ejecutar: refrescar `loadToday()`/`loadWeek()` (el flujo actual ya refresca hoy — verificar y aplicar a semana).

## Fase 4 — UI coordinador (dashboard)
- [ ] Sección "Le toca a tu equipo hoy" (encima del catálogo): fila por operador con resumen expandible (estado con colores, sin botones ejecutar).
- [ ] KPIs del coordinador → los del equipo (suma de resúmenes), reemplazando contadores de sesión.

## Fase 5 — Verificación
- [ ] `npm run build` sin errores.
- [ ] E2E navegador (browser_exec): operador ve Hoy con colores (pendiente blanca; ejecutar manual → verde; error → rojo), Semana con 7 días; coordinador ve equipo con resúmenes correctos; analista igual que antes.
- [ ] Actualizar `PROGRESO.md`.

## Riesgos
- `bg-frost` con `text-obsidian` sobre fondo oscuro: los tiles ya lo hacen (correcto).
- El fix HU-3 no debe romper la idempotencia del scheduler (solo lectura, no toca `hasRunForSlot`).
- Rendimiento: `/team/today` = operadores × automatizaciones; con 4 operadores y ≤55 automatizaciones es trivial.
