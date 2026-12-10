# Spec — "Mi trabajo de hoy y de la semana" (v0.5)

> Objetivo: que cada rol sepa con un vistazo qué le toca hoy y en la semana, y que el coordinador vea el estado del equipo. Diseño acorde al sistema actual (Decide AI: fondo oscuro, tarjetas frost, verde mint/leaf = éxito, rojo rose = error).

## Problema

1. El operador tiene "Programadas para hoy" pero no ve la semana.
2. La corrida manual de una programada deja el ítem en "EN CURSO" para siempre (el slot solo se marca con corridas del scheduler).
3. El coordinador no tiene ninguna vista de "¿qué le toca a mi equipo y quién está al día?".
4. Los estados del día no usan el código de colores del catálogo (blanco = pendiente, verde = hecha, rojo = error).

## Requisitos

### HU-1 — Colores de estado del trabajo (operador)
- Tarea pendiente → tarjeta **fondo blanco** (`bg-frost`, texto `text-obsidian`) como los tiles del catálogo.
- Tarea ejecutada con éxito (hoy) → **fondo verde** (`bg-leaf`).
- Tarea con error (hoy) → **fondo rojo** (`bg-rose`).
- Parcial (algunas horas hechas, otras pendientes aún vigentes) → blanca con acento mint (borde + chips de hora en verde).
- Aplica a la sección "Programadas para hoy" del operador y a las nuevas vistas de equipo.

### HU-2 — Semana del operador
- Pestañas **"Hoy" / "Semana"** dentro de la misma sección del dashboard (solo operador).
- "Semana": 7 días empezando por hoy. Cada día lista sus automatizaciones recurrentes con horas (chips HH:MM). Hoy lleva estado y colores; los días futuros van en blanco con su hora.
- Intervalos ("cada N min") aparecen cada día con su etiqueta (sin horas concretas).
- Manuales asignadas van en un bloque fijo **"Cuando quieras"** al final de la semana (sin día).
- Sin estados de días pasados: la ventana es hoy → +6.

### HU-3 — Corrida manual cuenta como cumplida (fix "EN CURSO")
- Si hoy hubo una corrida **exitosa** de la automatización a partir de la hora de un slot, ese slot se marca cumplido (aunque el trigger haya sido manual).
- Resultado: ejecutar manualmente la tarea de las 09:00 a las 11:00 la deja verde ("Completada"), no "En curso" eterno.
- Con error queda roja; eso ya funciona.

### HU-4 — "Le toca a mi equipo" (coordinador)
- Nueva sección en el dashboard del coordinador (encima del catálogo): **"Le toca a tu equipo hoy"**.
- Por cada operador con asignaciones: nombre, "N de M hechas" y estado (todo al día ✓ / pendientes / con errores).
- Expandible: la lista de tareas de ese operador con los colores de HU-1 (blanca/verde/roja) y sus horas. Sin botones de ejecución (eso es del operador).
- Los KPIs del coordinador pasan a reflejar el equipo: Programadas hoy / Completadas / Pendientes / Con error (suma de todos los operadores), en lugar de los contadores de sesión actuales.

### HU-5 — Analista sin cambios
- El dashboard del analista queda exactamente como está (catálogo + KPIs).

## API

| Método | Ruta | Quién | Qué |
|---|---|---|---|
| GET | `/api/automations/week` | sesión | Días de hoy→+6 con las automatizaciones del usuario por día; bloque "cuando quieras" (manual/interval aparte). |
| GET | `/api/automations/team/today` | coordinador | Por operador: items del día (mismo formato que `/today`) + resumen. |

- La lógica de "hoy" se extrae a un módulo compartido (`src/lib/automation/today.ts`) para no duplicarla entre `/today` y `/team/today`.

## Fuera de alcance

- Historial de días pasados, vista mensual.
- Cambios en /logs (futuro: leer de BD).
- Notificaciones o recordatorios.
- Cambios para el analista.
