# Análisis UX y de trabajo empresarial — Portal n8n (2026-12-10)

> Evaluación del diseño de páginas por rol: qué se puede hacer, a qué información se accede, y si el sistema responde "¿cuál es mi trabajo hoy/semana?". Contexto: herramienta interna, 4-5 personas, sin salida a producción.

## Hallazgos de este recorrido (verificados en vivo)

1. **Bug "EN CURSO" eterno** — Si el operador ejecuta manualmente una programada de hoy (ej. "Reporte de cuentas por cobrar" 09:00), la corrida queda `success` en BD pero el slot no se marca `done` → la API devuelve `status: "partial"` y la UI muestra "EN CURSO" para siempre (incluso tras reload). Cifras del resumen no se mueven (0 completadas). Fuente: `src/app/api/automations/today/route.ts:68` (solo `hasRunForSlot` marca hecho; corrida manual no crea slot) + mapeo `partial → "En curso"`.
2. **KPIs del dashboard no son del servidor** — "Completadas hoy: 3" cuenta corridas de la sesión (localStorage), no `automation_runs`. El coordinador ve números que no representan la operación real (87 corridas en BD, 9 hoy, ninguna reflejada).
3. **/logs no muestra la operación real** — Lee localStorage/sesión (~9-15 filas). En BD hay 87 corridas, 55 con actor identificado. Sin columna "quién ejecutó". El coordinador NO tiene ninguna pantalla donde ver la actividad del equipo.
4. **Analista: "Ver config" desapareció del dashboard** — `mode` es binario (coordinador → "Configurar", resto → solo "Ejecutar") en `dashboard/page.tsx:770`. La página `/automations/[id]` en modo lectura existe y funciona por URL, pero no hay enlace visible.
5. **"Solo lectura" no es de verdad** — Entrando como analista a la config: los 17 inputs son editables (no `readOnly`), y botones "Probar conexión", "Restaurar", "+ Añadir prerrequisito" están activos; el servidor los rechaza (403 verificado) pero la UI no muestra feedback → el analista edita, intenta y nada pasa o nada se guarda. Confuso.
6. **Sin vista semanal** — Nadie tiene. "Programadas para hoy" es la única vista orientada al trabajo y solo la ve el operador.
7. **Coordinador sin "Programadas para hoy"** — Su dashboard es catálogo + KPIs de sesión. No tiene "¿qué toca hoy?" ni "¿qué le toca a mi equipo?".
8. **Higiene de datos**: encontré una matriz de permisos residual de pruebas (`reporte-ventas`, analista `can_view=0`) que hacía el 403 raro del analista — **limpiada** (DELETE de 3 filas en `automation_permissions`); vuelve a heredar reglas por rol.
9. Detalles menores ya reportados: "Jueves, 10 De Diciembre" (CSS capitalize), "1 canceladas" (género/número), correo con markdown crudo.

## Qué se puede hacer hoy, por rol

### Coordinador (Elena)
| Acción | Dónde | Estado |
|---|---|---|
| Ver catálogo completo (55) con búsqueda/filtros | /dashboard | ✅ |
| Configurar todo de cualquier automatización (horario, prerrequisitos, política, notificaciones, n8n, permisos, versiones, parámetros) | /automations/[id] | ✅ |
| Ejecutar cualquiera | tile / config | ✅ |
| Asignar/quitar operadores (3 diseños: Matriz/Lista/Consola) | /control | ✅ |
| Ver equipo (rol/rango) | /equipo | ✅ solo lectura |
| **Ver actividad real del equipo** | — | ❌ no existe |
| **Saber qué toca hoy (propio o del equipo)** | — | ❌ no existe |

### Analista (Marcos)
| Acción | Dónde | Estado |
|---|---|---|
| Ver catálogo completo y ejecutar | /dashboard | ✅ |
| Ver configuración (solo lectura) | /automations/[id] (solo por URL) | ⚠️ sin enlace visible |
| Editar config | — | ❌ por diseño (correcto) |
| Saber qué toca hoy | — | ❌ no existe (la sección es solo-operador) |

### Operador (Lucía, Diego, Ana, Nuevo Op.)
| Acción | Dónde | Estado |
|---|---|---|
| Ver SOLO sus asignadas (ej. 16 tiles) | /dashboard | ✅ |
| **"Programadas para hoy"**: cifras + lista con horas, prerrequisitos, ejecutar | /dashboard | ✅ (con bug "EN CURSO") |
| Flujo Topes Roaming: ejecutar → aprobar/rechazar + asignar técnico | bloque expandido | ✅ verificado E2E |
| Ver sus registros | /logs | ⚠️ solo de sesión (no BD) |
| Vista semanal | — | ❌ no existe |

## ¿Me ayuda a saber mi trabajo de hoy/semana?

- **Operador: SÍ, a medias.** "Programadas para hoy" es exactamente la respuesta a "¿qué me toca hoy?" — lista ordenada con hora, estado y botón directo. PERO: el bug "EN CURSO" desacredita los estados, no hay "de la semana", y las corridas ya hechas no quedan marcadas si fueron manuales.
- **Coordinador: NO.** Su pantalla es un catálogo de configuración. Para saber "¿qué le toca a mi equipo hoy? ¿quién no ha hecho nada? ¿quién ejecutó qué?" tiene que no tener respuesta: /logs es de sesión, /control no muestra ejecuciones.
- **Analista: NO.** Ni sección de hoy ni visibilidad de asignaciones (por diseño), pero tampoco una vista propia de "mi trabajo".

## Mejoras propuestas (mínimas, para 4-5 personas)

Prioridad real de impacto sobre esfuerzo — el objetivo es claridad del trabajo diario, no features:

1. **Arreglar el bug "EN CURSO"** (chico): que la corrida manual cuente como cumplida para el día (marcar `done` si `ranToday > 0` y la corrida fue exitosa) o que el estado `partial` con corrida exitosa muestre "Hecha (manual)" en vez de "En curso".
2. **/logs desde la BD con columna "Ejecutó"** (mediano, el dato ya existe): listar `automation_runs` reales + actor; filtro "Todos / Solo mías" (o "equipo" para coordinador). Esto convierte /logs en la pantalla de actividad del equipo que hoy falta.
3. **"Programadas para hoy" también para coordinador**, agregada por operador: "Lucía: 2/7 · Diego: 0/5…" con clic para expandir. Reutiliza el endpoint `/today` (ya calcula por usuario).
4. **Vista semanal compacta del operador** (chico): reutilizar `dayOccurrences`/`nextRunAt` para listar lun-vie qué toca. Puede ser una pestaña dentro de la misma sección ("Hoy / Semana").
5. **Restaurar "Ver config" (solo lectura) para analista/operador en los tiles** (chico): la página ya existe y está protegida; es un tercer modo en `dashboard/page.tsx:770`.
6. **"Solo lectura" real**: `disabled` en inputs y botones de acción cuando `canEdit=false` (chico, evita la confusión verificada).
7. **KPIs del dashboard desde el servidor** (mediano): contar hoy desde `automation_runs` en vez de sesión — sino los números engañan.

**Lo que NO haría** (para no complejar): dashboards gráficos, tags/filtros extra (Fase 3 de la spec), calendarios con festivos, modo executions API, notificaciones Slack. Para 5 personas es ruido; los 7 puntos arriba cubren el ciclo "saber qué toca → hacerlo → ver quién lo hizo".
