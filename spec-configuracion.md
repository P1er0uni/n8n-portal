# Spec — Configuración avanzada de automatizaciones (v0.4)

> Versión 0.4 · 2026-12-01 · Estado: **propuesta de alcance** (para revisar antes de implementar)
> Incrementa el alcance de `spec-automatizacion.md` (v0.3). Hoy la automatización está "mapeada" (seed fijo + pocos campos editables); esta spec la vuelve **verdaderamente configurable**.

## 1. Visión y problema

En v0.3 una automatización es, en gran parte, **datos fijos definidos en código** (`seed.ts`); desde la UI solo se editan nombre, descripción, categoría, activa/inactiva, un horario limitado (daily/weekly/monthly + hora), 4 prerrequisitos rígidos y los operadores asignados. Eso **no da libertad real**: no se pueden definir sus parámetros, ni horarios variados (intervalos, cron, varias horas, elección de días), ni prerrequisitos compuestos, ni políticas de reintento, ni notificaciones.

**Objetivo:** convertir la definición de la automatización en un **objeto de datos editable de primera clase**, con un motor de configuración flexible y validado, de modo que el coordinador pueda adaptar cada automatización (y crear nuevas) a la realidad operativa **sin tocar código**, manteniendo que **la ejecución corre en n8n** y que la configuración **no modifica el workflow** de n8n (solo decide cuál se ejecuta y con qué envoltorio).

## 2. Principios de diseño

1. **Libertad con validación**: todo configurable, pero validado antes de guardar/activar; nada de configuraciones rotas en producción.
2. **La definición vive en la BD** (el seed solo siembra la primera vez); cada automatización es editable y versionada.
3. **La configuración no altera el workflow de n8n**: a lo sumo se **vincula** a un `workflowId` existente y define el contrato de entrada/salida.
4. **Composición**: horarios, parámetros y prerrequisitos son **listas componibles** (no enums rígidos).
5. **Trazabilidad**: cada cambio de configuración queda auditado y es restaurable.
6. **Compatibilidad**: las 50 automatizaciones actuales siguen funcionando (migración automática del seed).

## 3. Alcance

**Dentro (v0.4)**
- Edición completa de las automatizaciones existentes (sin crear/duplicar/eliminar)
- Parámetros configurables **por automatización** (constructor de formularios: tipos y validaciones; si requiere datos, se solicitan y se pasan al ejecutar)
- Horarios flexibles: intervalo, cron, varias horas, **elección de días**, ventana de vigencia, política de ejecuciones perdidas, calendario/días hábiles
- Prerrequisitos componibles (grupos AND/OR anidados + nuevos tipos)
- Políticas de ejecución: reintentos/backoff, timeout, concurrencia, acción ante fallo
- Notificaciones configurables (éxito/error/omitida)
- Categorías y etiquetas configurables
- Vínculo a workflow de n8n (selección, no edición del workflow)
- Permisos por automatización (ver / ejecutar / editar)
- Historial de versiones de la configuración

**Fuera (v0.4)**
- Crear, duplicar, archivar o eliminar automatizaciones (por ahora el coordinador solo **edita** las existentes)
- Cambiar icono o color de la automatización
- Zona horaria por automatización (se usa la del portal)
- Editar el contenido/logic del workflow dentro de n8n (sigue en n8n)
- Editor visual de workflows (no somos n8n)
- Ejecución de código arbitrario del usuario como prerrequisito (solo expresiones seguras/declarativas)
- Multi-tenant / organizaciones

## 4. Modelo conceptual

- **AutomationDefinition** — la automatización configurable (identidad, categoría, tags, icono, estado, versión actual)
- **Trigger** — cómo/cuándo se dispara (manual | intervalo | recurrente | cron | fechas), con elección de días, vigencia y política de catch-up
- **ParamSchema** — lista ordenada de campos del formulario (tipo, validación, condicionales)
- **PrerequisiteGroup** — árbol AND/OR de condiciones
- **ExecutionPolicy** — reintentos, timeout, concurrencia, acción en fallo
- **NotificationRule** — evento → canal → destinatarios
- **N8nBinding** — workflowId + modo de ejecución
- **AutomationVersion** — snapshot de la definición para auditoría/rollback

## 5. Historias de usuario por épica

> Prioridad: **P0** = imprescindible v0.4 · **P1** = importante · **P2** = deseable/después.
> Nota: la épica de **ciclo de vida** (crear/duplicar/archivar/eliminar) quedó **fuera de alcance**; el coordinador solo **edita** las automatizaciones existentes.

### Épica B · Metadatos y organización

**HU-B1 · Categorías configurables (P1)**
> Como coordinador, quiero crear/editar/borrar categorías, para organizar el catálogo según mi negocio.
- [ ] CRUD de categorías (nombre único, color opcional).
- [ ] No se puede borrar una categoría con automatizaciones activas (reasignar primero).

**HU-B2 · Etiquetas libres (P2)**
> Como coordinador, quiero etiquetar automatizaciones, para filtrarlas de forma transversal.
- [ ] Tags libres por automatización; filtro por tag en catálogo y control.

### Épica C · Horarios y disparo (libertad de programación)

**HU-C1 · Disparo por intervalo (P1)**
> Como coordinador, quiero ejecutar cada N minutos/horas, para tareas técnicas frecuentes.
- [ ] Configurar `interval` (cada N min/horas); validar mínimo (p.ej. ≥5 min).
- [ ] `nextRunAt` correcto; idempotencia por slot.

**HU-C2 · Disparo por cron (P1)**
> Como coordinador, quiero expresiones cron, para horarios complejos (p.ej. "lunes a viernes 09:00 y 18:00").
- [ ] Validación de la expresión cron al guardar (mostrar descripción legible).
- [ ] Vista previa de las próximas 5 ejecuciones.

**HU-C3 · Varias horas / ventanas por día (P1)**
> Como coordinador, quiero definir varias horas o ventanas en un mismo día, para distintos picos operativos.
- [ ] Lista de horas ("08:00", "13:00", "18:00") por automatización.
- [ ] Se ejecuta una vez por cada hora cumplida.

**HU-C5 · Ventana de vigencia (P1)**
> Como coordinador, quiero que una automatización solo corra entre ciertas fechas, para campañas temporales.
- [ ] `validFrom`/`validUntil`; fuera de rango no se dispara (log "fuera de vigencia").

**HU-C6 · Política de ejecuciones perdidas (P1)**
> Como coordinador, quiero decidir qué pasa si el sistema estuvo caído en el horario, para controlar recuperaciones.
- [ ] Opciones: `skip` (descartar), `run-once` (una al volver), `catch-up` (todas), con ventana de gracia configurable.
- [ ] La política aplicada se registra en el log.

**HU-C7 · Calendario / días hábiles configurables (P1)**
> Como coordinador, quiero definir festivos y días hábiles, para que "solo días hábiles" respete mi calendario.
- [ ] CRUD de festivos por calendario; asociar calendario a la automatización.

**HU-C8 · Elegir qué días correr (P1)**
> Como coordinador, quiero elegir los días específicos en que corre la automatización, para ajustarla a mi operación.
- [ ] Selección de días de la semana (Lun–Dom) para la recurrencia.
- [ ] Selección de día(s) del mes cuando aplique.
- [ ] Combinable con varias horas por día.

### Épica D · Parámetros configurables (constructor de formularios)

**HU-D1 · Definir campos del formulario (P0)**
> Como coordinador, quiero agregar/editar/quitar parámetros de una automatización, para pedir exactamente los datos que el proceso necesita.
- [ ] Los campos pertenecen a **la automatización**; si requiere datos, se solicitan y se pasan al ejecutar.
- [ ] Lista ordenable de campos con: clave, etiqueta, tipo, requerido, valor por defecto, placeholder, texto de ayuda.
- [ ] Tipos soportados: texto, textarea, número, fecha, fecha-hora, hora, select, multiselect, booleano, archivo, secreto.
- [ ] Validación de claves únicas.

**HU-D2 · Validaciones por campo (P1)**
> Como coordinador, quiero validar la entrada (min/max, regex, longitud), para evitar datos inválidos.
- [ ] Reglas por campo; se validan en servidor antes de ejecutar.
- [ ] Mensajes de error accesibles por campo.

**HU-D3 · Opciones de select configurables (P1)**
> Como coordinador, quiero definir las opciones de un select, para reflejar mis catálogos.
- [ ] Lista de opciones (valor/etiqueta); orden; opción por defecto.

**HU-D4 · Campos condicionales (P2)**
> Como coordinador, quiero mostrar un campo solo si otro tiene cierto valor, para formularios dinámicos.
- [ ] Regla "mostrar si <campo> = <valor>"; se aplica en el formulario de ejecución.

**HU-D5 · Secretos (P1)**
> Como coordinador, quiero marcar campos como secretos, para no exponerlos (p.ej. tokens).
- [ ] Los secretos no se muestran en DTOs ni logs; se enmascaran en UI.

### Épica E · Prerrequisitos componibles

**HU-E1 · Grupos AND/OR anidados (P1)**
> Como coordinador, quiero combinar prerrequisitos con AND/OR anidado, para expresar reglas complejas.
- [ ] Árbol de grupos: `all`/`any` con hijos (condiciones o subgrupos).
- [ ] Evaluación determinista y explicable (mostrar por qué se omitió).

**HU-E2 · Más tipos de condición (P1)**
> Como coordinador, quiero condiciones adicionales, para cubrir más casos.
- [ ] Nuevos tipos: **cuota** (máx ejecuciones por día/semana), **feature flag** (interruptor global), **condición de datos** (consulta/valor sobre una ejecución previa), **estado de workflow n8n**, **hora máxima del día**, **ventana de fechas/hábiles** (ya existe).
- [ ] Cada tipo con validación y etiqueta legible.

**HU-E3 · Orden y mensajes (P2)**
> Como coordinador, quiero ordenar prerrequisitos y personalizar el mensaje de omisión.
- [ ] Reordenar; mensaje por condición que alimenta el log.

### Épica F · Políticas de ejecución y errores

**HU-F1 · Reintentos y backoff (P1)**
> Como coordinador, quiero reintentar fallos automáticamente, para tolerar errores transitorios.
- [ ] `maxRetries`, `backoff` (lineal/exponencial), `retryWindow`.
- [ ] Cada intento registrado.

**HU-F2 · Timeout (P1)**
> Como coordinador, quiero un tiempo máximo de ejecución, para no colgar recursos.
- [ ] `timeoutSec`; al exceder, marca error/timeout y aplica política.

**HU-F3 · Concurrencia / límite (P2)**
> Como coordinador, quiero limitar ejecuciones simultáneas o por cuota, para no saturar n8n.
- [ ] `maxConcurrent` y `maxPerDay`; encolar o rechazar según política.

**HU-F4 · Acción ante fallo (P1)**
> Como coordinador, quiero ejecutar una compensación o notificar al fallar, para reaccionar.
- [ ] Elegir: reintentar, notificar, o disparar otra automatización (compensación).

### Épica G · Notificaciones

**HU-G1 · Reglas de notificación (P1)**
> Como coordinador, quiero notificaciones configurables por evento, para enterarme de lo relevante.
- [ ] Eventos: éxito, error, omitida por prerrequisito, timeout.
- [ ] Canales: email, Slack, webhook; múltiples destinatarios.
- [ ] Plantilla de mensaje con variables (nombre, estado, duración, motivo).

### Épica H · Vínculo con n8n

**HU-H1 · Vincular a un workflow de n8n (P1)**
> Como coordinador, quiero elegir qué workflow de n8n ejecuta la automatización, para conectarla sin editar n8n.
- [ ] Selector de `workflowId` (desde la API de n8n si está disponible) o entrada manual.
- [ ] **No** se edita el contenido del workflow; solo se vincula.
- [ ] Validación de conexión (probar que el workflow/webhook responde).

**HU-H2 · Modo de ejecución (P2)**
> Como coordinador, quiero elegir webhook vs API de ejecuciones, para adaptarme a cómo expongo el workflow.
- [ ] Modo `webhook` | `executions-api`; campos según modo.

### Épica I · Permisos por automatización

**HU-I1 · Quién ve / ejecuta / edita (P1)**
> Como coordinador, quiero definir por automatización qué roles la ven, la ejecutan y la editan, para granular el acceso.
- [ ] Matriz de permisos por automatización (ver, ejecutar, editar) por rol y/o usuario.
- [ ] Se aplica en servidor (no solo UI).
- [ ] Por defecto: hereda de las reglas actuales (coordinador edita; operador solo asignadas).

### Épica J · Auditoría y versionado

**HU-J1 · Historial de cambios (P1)**
> Como coordinador, quiero ver el historial de cambios de la configuración, para auditar y revertir.
- [ ] Cada guardado crea una versión (quién, cuándo, diff resumido).
- [ ] Restaurar una versión anterior.

**HU-J2 · Validación previa a activar (P1)**
> Como coordinador, quiero que una configuración se valide antes de activarse, para evitar automatizaciones rotas.
- [ ] Checks: trigger válido, vínculo n8n presente, prerrequisitos referencian automatizaciones existentes, parámetros coherentes.
- [ ] No se puede activar una automatización con errores de validación.

## 6. Modelo de datos propuesto (SQLite)

```
automations(id, name, description, category_id, icon, status, current_version_id, created_by, created_at, updated_at)
automation_triggers(automation_id, type, config_json)               -- interval/recurring/cron, days, validity, catch_up
automation_params(automation_id, position, key, label, type, required, default_json, help, validation_json, options_json, condition_json, is_secret)
automation_prerequisites(automation_id, parent_group_id, position, kind, config_json)   -- árbol AND/OR
automation_policies(automation_id, max_retries, backoff, retry_window, timeout_sec, max_concurrent, max_per_day, on_failure_json)
automation_notifications(automation_id, event, channel, target, template)
automation_n8n(automation_id, workflow_id, mode, webhook_url)
automation_permissions(automation_id, subject_type, subject_id, can_view, can_run, can_edit)
automation_versions(id, automation_id, config_json, author, created_at)
categories(id, name, color)
tags(id, name)  + automation_tags(automation_id, tag_id)
calendars(id, name) + calendar_holidays(calendar_id, date)
-- ya existentes: automation_runs, automation_assignments
```

## 7. API propuesta (resumen)

- `GET /api/automations` listar · `GET /api/automations/:id` detalle
- `PATCH /api/automations/:id` actualizar (config completa o parcial)
- `POST /api/automations/:id/validate` · `POST /api/automations/:id/activate` · `/deactivate`
- `GET /api/automations/:id/versions` · `POST /api/automations/:id/versions/:v/restore`
- `GET/POST /api/categories` · `GET/POST /api/tags` · `GET/POST /api/calendars`
- `POST /api/automations/:id/n8n/test` (probar vínculo)
- Todas las escrituras: **solo coordinador**; lectura según permisos (§Épica I).

## 8. Migración desde v0.3

1. Crear las tablas nuevas y un `automations` sembrado a partir de `AUTOMATION_CONFIGS` + `automation_overrides` actuales (script de migración).
2. Convertir `schedule` actual → `automation_triggers`; `prerequisites` → árbol plano (`all`); `params` → `automation_params`; overrides → columnas base.
3. El `seed.ts` pasa a ser **solo bootstrap**; a partir de ahí, la fuente de verdad es la BD.
4. Mantener compatibilidad de DTO (`AutomationView`) durante la transición.

## 9. Decisiones tomadas / supuestos (a confirmar)

1. **La definición migra a BD**; el seed solo siembra el primer arranque.
2. **La config no edita el workflow de n8n**; sí puede **vincular** un `workflowId` existente (HU-H1). Si esto contradice "no toca nada de n8n", se deja el vínculo de solo lectura.
3. Prerrequisitos: **árbol AND/OR**; "expresiones" limitadas a condiciones **declarativas seguras** (sin código arbitrario).
4. Solo el **coordinador** edita; el resto según permisos por automatización.
5. **Sin** zona horaria por automatización: se usa la del portal.
6. Se prioriza **P0** primero (edición completa + constructor de parámetros base) y el resto por fases.

## 10. Preguntas abiertas

- ¿Qué tan lejos vamos con el **vínculo n8n**: solo webhook, o también API de ejecuciones/workflowId real?
- ¿"Condición de datos" debe poder consultar resultados de **otra** ejecución/BD? (requiere definir fuentes)
- ¿Necesitamos **aprobaciones** (una automatización requiere aprobación antes de correr)?
- ¿Límite de parámetros/tamaño por formulario?
- ¿Multi-idioma de etiquetas? (fuera salvo que se pida)

## 11. Fases de implementación sugeridas

1. **Fase 1 (P0)** — Definición en BD + edición completa + constructor de parámetros base + validación antes de activar.
2. **Fase 2 (P1)** — Intervalo/cron/varias horas/elección de días/vigencia/catch-up; prerrequisitos AND/OR + nuevos tipos; reintentos/timeout; notificaciones; vínculo n8n; permisos por automatización; historial de versiones.
3. **Fase 3 (P2)** — Etiquetas, importar/exportar, condicionales de campos, concurrencia/cuotas, modo de ejecución n8n, calendarios con festivos.

## 12. Criterios de aceptación globales

- [ ] Se pueden **editar** completamente las automatizaciones existentes sin tocar código.
- [ ] El constructor de parámetros produce formularios válidos y el backend valida la entrada.
- [ ] Horarios: intervalo, cron, varias horas, elección de días y vigencia funcionan y calculan `nextRunAt` correcto.
- [ ] Prerrequisitos AND/OR se evalúan con explicación del motivo de omisión.
- [ ] Reintentos/timeout/notificaciones se aplican y quedan en el log.
- [ ] Cada cambio genera una versión restaurable.
- [ ] La configuración nunca modifica el workflow de n8n.
- [ ] `npm run build` y pruebas de cálculo de horarios/prerrequisitos pasan.
