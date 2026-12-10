# Dogfood Report — Portal de Automatizaciones n8n

**Fecha:** 2026-12-10 · **Tester:** Hermes Agent (skill dogfood) · **Target:** http://localhost:3000

## Resumen ejecutivo

**7 hallazgos** (0 Critical · 1 High · 3 Medium · 3 Low). El flujo crítico de negocio (Topes Roaming end-to-end) **funciona correctamente** en todas las capas: portal → n8n → MariaDB → Mailpit → Portal de Tickets.

| Severidad | Cantidad |
|---|---|
| Critical | 0 |
| High | 1 |
| Medium | 3 |
| Low | 3 |

## Alcance probado

- **Login:** form (credenciales válidas/inválidas → 401 genérico), botones por rol, sesión persistente, logout (invalida sesión en servidor).
- **Dashboard:** KPIs, tabs de categoría, buscador (55→5 tiles), tiles, expandir al ejecutar, "Programadas para hoy" (operador), modal de parámetros (params:[] → sin modal).
- **Flujo Topes Roaming E2E:** Ejecutar Tope 1 → ALERTADO (2 líneas, clientes 5001/5006, propuesta 148) → "Sí, enviar" → "Asignar a" técnico → **✓ Correo enviado + tickets creados**. Verificado: Mailpit (To: lmanta.hitss@claro.com.pe, CC: 6 direcciones de la lista), MariaDB (propuesta 149 EJECUTADO, remedy_simulado #28, front_simulado #41, todos con cliente y usuario_asignado), Portal de Tickets (:3001, ticket #28 visible).
- **Rechazo:** Tope 2 → "No enviar" → "✓ Registro guardado" (propuesta RECHAZADA en BD).
- **NO ALERTADO:** Topes 3/4/5 → sin paso de aprobación (correcto, no hay líneas siembradas).
- **Validaciones:** PATCH config con `n8n.webhookUrl` inválido → 400 "Vínculo n8n inválido" (UI muestra notice inline); PATCH propuesta con `asignado` inválido → 400; botón Enviar deshabilitado con correo inválido (input[list] del paso "Asignar a").
- **Configurador (coordinador):** 11 secciones cargan con datos prellenados (incl. Webhook URL), "Probar conexión", guardar y volver al origen.
- **Permisos:** operador bloqueado en /control y /equipo (mensajes claros); API: operador PATCH config → 403, run inexistente → 404, propuesta inexistente → 409.
- **/control (coordinador):** 3 diseños (Matriz/Lista/Consola) intercambiables, filtros, toggle de asignación con persistencia inmediata ("Asignación guardada") y reversión con aviso.
- **/equipo:** tabla con 6 usuarios, marca "TÚ".
- **/logs:** 14-15 registros con estados.
- **Teclado:** Tab navega con outline visible (focus-visible OK).
- **Móvil (390×844):** sin overflow horizontal en /dashboard ni /logs.
- **404:** página propia de Next ("This page could not be found").
- **Consola JS:** 0 errores en todas las páginas y flujos (hook `window.__qa_errors`).

## Issues

### Issue #1 — Guardar configuración borra el webhook si el campo quedó vacío por otra vía
**Severidad: High** · **Categoría: Functional / UX** · **URL:** `/automations/tope-1`

Durante el QA, una secuencia de guardado (probar URL inválida → limpiar campo → guardar) dejó el override con `n8n: {}` y el webhook real (`http://localhost:5678/webhook/tope1-flujo`) dejó de aplicarse: las corridas pasaron a simularse ("completada" genérica, sin propuesta). El usuario no recibe advertencia de que está descartando el vínculo activo.

El prefill del formulario **sí** carga la URL actual (verificado), así que el caso normal no pierde datos. El riesgo es en guardados donde el campo se vacía (ej. un borrador accidental o un guardado concurrente con datos obsoletos).

**Repro:** PATCH `/api/automations/tope-1/config` con `{"n8n": {}}` (o vaciar el campo y guardar) → el override persiste sin webhook → ejecución pasa a modo simulado silenciosamente.
**Esperado:** advertencia al guardar sin webhook si antes había uno, o no sobrescribir `n8n` si el campo viene vacío.
**Nota:** restaurado manualmente durante el QA (PATCH con la URL del seed, verificado con corrida ALERTADO real).

### Issue #2 — "Probar conexión" reporta "simulada" para webhooks de localhost
**Severidad: Medium** · **Categoría: UX** · **URL:** `/automations/tope-1` (sección Vínculo con n8n)

El test considera placeholder cualquier URL con `localhost` (src/app/api/automations/[id]/n8n/test/route.ts:10), pero la ejecución real SÍ hace POST a `http://localhost:5678/...`. Resultado contradictorio: el coordinador ve "conexión simulada" aunque el webhook funcione de verdad (corridas ALERTADO reales).

**Esperado:** permitir probar localhost (o distinguir "placeholder de seed" de "URL local real").

### Issue #3 — Fecha capitalizada incorrectamente: "Jueves, 10 De Diciembre"
**Severidad: Low** · **Categoría: Visual/Contenido** · **URL:** `/dashboard` (operador, sección "Programadas para hoy")

`text-transform: capitalize` sobre "jueves, 10 de diciembre" capitaliza la preposición → "10 **De** Diciembre". Incorrecto en español.
**Fix:** quitar `capitalize` y usar `toLocaleDateString('es', {weekday:'long', day:'numeric', month:'long'})` con capitalización manual solo de la primera letra.

Evidencia: `screenshots/evidencia-fecha-capitalizada.png`

### Issue #4 — Contador de /logs con singular/plural inconsistente
**Severidad: Low** · **Categoría: Contenido** · **URL:** `/logs`

"Exitosas 11 · Con error 2 · **1 canceladas**" — mezcla singular con plural femenino ("1 cancelada" sería correcto).

### Issue #5 — Correo con Markdown sin renderizar
**Severidad: Medium** · **Categoría: Contenido** · **URL:** Mailpit (cuerpo del correo generado por n8n)

El cuerpo contiene asteriscos literales: "configurado ***true** sin provisión…" y "Periodo: ***2026-12-09 a 2026-12-10***" — el texto del workflow usa marcado Markdown que el nodo Email Send envía como texto plano. En clientes que no renderizan Markdown, los asteriscos quedan a la vista.

**Fix:** en `gen-flujo-workflows.mjs`, quitar los asteriscos del texto plano (o usar HTML en el correo).

### Issue #6 — n8n: workflows viejos desactivados en la UI
**Severidad: Low** · **Categoría: Limpieza** · **URL:** http://localhost:5678

Ya anotado en PROGRESO §12: F1Tope1…, Fase3Ejecutar001, Tope1 duplicado — confunden al operar n8n. Borrables de la lista.

### Issue #7 — Detalle de la corrida no llega a /logs
**Severidad: Medium** · **Categoría: Functional** · **URL:** `/logs`

Ya documentado en PROGRESO §9: /logs sigue mostrando solo ejecuciones de sesión (localStorage) + mock; las corridas reales con `detalle` (ALERTADO, propuesta_id) no se listan. Durante el QA, /logs mostró 14 registros pero ninguna de las corridas reales de hoy con sus mensajes de n8n.

## Lo que NO se probó

- **Scheduler en proceso** (`PORTAL_SCHEDULER=on`): probado solo vía POST manual `/api/scheduler/tick` implícito; no se dejó correr un ciclo con reloj.
- **Prerrequisitos avanzados** (árbol AND/OR anidado, feature flags, dataCondition): pendiente de prueba visual (ya anotado en PROGRESO §12).
- **Notificaciones Slack/webhook** (solo se verificó email vía Mailpit).
- **Remedy/Front reales** (son simulados por diseño).

## Estado del stack al terminar el QA

| Servicio | Puerto | Estado |
|---|---|---|
| Portal (Next.js dev) | 3000 | ✅ corriendo |
| Portal de Tickets (mock) | 3001 | ✅ corriendo |
| n8n | 5678 | ✅ corriendo |
| MariaDB | 3306 | ✅ corriendo |
| Mailpit | 8025 | ✅ corriendo |

**Datos de prueba generados:** propuestas 146-149 (146: ping de prueba PENDIENTE, 147: PENDIENTE del webhook test, 148: RECHAZADA en limpieza, 149: EJECUTADO del flujo aprobado), tickets remedy #28 / front #41, 1 correo en Mailpit, ~6 corridas en `automation_runs`. Asignaciones y config restauradas a su estado previo.
