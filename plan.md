# Plan de implementación — Usuarios, Roles y Login (v0.2)

> Ejecuta la spec `spec-usuarios.md`. Orden: backend → API → frontend → verificación.

## Fase 0 · Preparación

- [x] Instalar `better-sqlite3` (native, con prebuilt binaries para Windows)
- [x] Añadir `/data` a `.gitignore` (ahí vive `portal.db`)

## Fase 1 · Núcleo del backend (`src/lib/`)

- [x] `src/lib/roles.ts` — tipo `Role`, `ROLE_RANK`, `can(role, permission)`; fuente única de verdad de la jerarquía
- [x] `src/lib/db.ts` — abrir/crear `data/portal.db`, esquema (`users`, `sessions`), seed idempotente de los 5 usuarios (scrypt para hashes), helpers de consulta. Marcado `server-only` (no debe importarse desde el cliente)
- [x] `src/lib/auth.ts` — reescritura client-side: `login(email, password)`, `loginRole(role)`, `me()`, `logout()` contra la API; tipo `SessionUser { id, name, email, role }`. Limpia la clave vieja `n8n-portal-session` de `localStorage` (migración idempotente)

## Fase 2 · API (route handlers, `src/app/api/`)

Convenciones verificadas en `node_modules/next/dist/docs/`: `cookies()` es async y `.set`/`.delete` funcionan dentro de Route Handlers; los handlers GET que leen cookies se vuelven dinámicos solos (compatible con Cache Components).

- [x] `POST /api/auth/login` — `{ email, password }` → valida con scrypt → crea sesión + cookie `httpOnly` (7 días, `sameSite=lax`) → `{ user }`; credenciales malas → `401` genérico
- [x] `POST /api/auth/login-role` — `{ role }` → resuelve el usuario seed del rol (operador → el principal) → misma mecánica de sesión; rol inválido → `400`
- [x] `GET /api/auth/me` — cookie válida → `{ user }`; si no → `401`
- [x] `POST /api/auth/logout` — borra la fila de `sessions`, caduca la cookie → `204`
- [x] `GET /api/users` — solo coordinador (chequeo **en servidor** con `can()`); si no → `403`; nunca expone `password_hash`

## Fase 3 · Frontend

- [x] `/login` — bajo el CTA, hairline + fila de 3 botones de rol (pills ghost, glifo ✦, apilan en móvil); cada clic llama `loginRole` con estado de carga y error accesible. Pista demo actualizada con los 5 usuarios
- [x] `/dashboard` — sesión vía `me()` (async, con spinner mientras chequea); chip del header pasa a "Nombre · Rol"; logout async; link "Equipo" solo si `can(role, 'view-team')`
- [x] `/logs` — mismo cambio de patrón de sesión (de `useSyncExternalStore`+localStorage a `me()`)
- [x] `/` — redirect según `me()`
- [x] `/equipo` — nueva página (client): chequea sesión + permiso, tabla estilo logs (fondo negro, hairlines, headers mayúsculos, acento mint) con nombre / correo / rol / rango; 403 o sin permiso → mensaje "no tienes permiso", no crash

## Fase 4 · Verificación

- [x] `npm run build` sin errores
- [x] Probar en navegador real: 3 botones entran con su rol, formulario entra con cada usuario, recargar mantiene sesión, "Salir" invalida en servidor, `/equipo` bloquea a analista/operador
- [x] Teclado y contraste AA (reglas del sistema Decide AI)

## Notas técnicas

- Contraseñas: `scrypt` de `node:crypto` (formato `salt:hash`) — sin dependencias nativas extra
- Tokens: `randomBytes(32).hex` en tabla `sessions` (revocables, opacos)
- Cookie: `n8n_portal_session`, `httpOnly`, `sameSite=lax`, `path=/`, 7 días, `secure` solo en producción (dev es http)
- Seed: Elena Vargas (coordinador), Marcos Ruiz (analista), Lucía Ferrer (operador principal), Diego Soto y Ana Paz (operadores). Contraseña demo: `n8n2026`
