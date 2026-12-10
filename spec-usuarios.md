# Spec — Usuarios, Roles y Login (v0.2)

> Versión 0.2 · 2026-12-01 · Estado: **pendiente de implementación**
> Sustituye la sección 4 (Autenticación) de `spec.md` v0.1 y arranca el punto 5 de su roadmap (multiusuario con roles).

## 1. Visión

El portal pasa de usuario único mock a **multiusuario con jerarquía**, respaldado por un backend real (API Routes + SQLite). Esta iteración entrega la estructura de usuarios, la sesión real y el acceso de un clic por rol; la **delegación de tareas** y la **auditoría de avance** se especifican aparte (v0.3) y solo se dejan los cimientos aquí.

## 2. Alcance

**Dentro (v0.2)**
- Backend: route handlers + SQLite (`better-sqlite3`), con seed de 5 usuarios
- Sesión real con cookie `httpOnly` + tabla de sesiones (adiós `localStorage`)
- Login con **3 botones de acceso directo** (uno por rol) + formulario correo/contraseña como vía alternativa
- Jerarquía y matriz de permisos documentada y modelada en código (`role`, `permissions`)
- Header con nombre y rol del usuario en sesión
- Página `/equipo` (solo coordinador): lista de solo lectura de los usuarios

**Fuera (v0.2)**
- Crear/editar/desactivar usuarios desde la UI (el seed es por código)
- Delegación de tareas, asignación y avance (v0.3)
- Funciones del analista (por definir por el producto)
- Recuperación de contraseña, registro abierto, SSO

## 3. Jerarquía de roles

```
coordinador (rango 3)  — delega tareas y audita a todos
    └─ analista (rango 2)  — puede ser auditado por el coordinador
            └─ operador (rango 1)  — recibe tareas del coordinador
```

| Permiso (v0.2) | Coordinador | Analista | Operador |
|---|---|---|---|
| Ejecutar automatizaciones del dashboard | ✓ | ✓ | ✓ |
| Ver logs (`/logs`) | ✓ | ✓ | ✓ |
| Ver equipo (`/equipo`) | ✓ | ✗ | ✗ |
| Delegar tareas / ver avance ajeno | futuro | ✗ | ✗ |

La matriz vive en `src/lib/roles.ts` como fuente única de verdad (`ROLE_RANK`, `can(role, permission)`), para que la v0.3 solo agregue permisos, no reescriba chequeos.

## 4. Historias de usuario

### Épica: Acceso de un clic

**HU-01 · Entrar como coordinador con un clic**
> Como visitante, quiero un botón "Coordinador" en el login que me inicie sesión de inmediato, para entrar sin escribir credenciales.

- Criterios:
  - [x] El login muestra 3 botones: Coordinador, Analista, Operador
  - [x] Un clic en "Coordinador" llama al endpoint de sesión directa y redirige a `/dashboard` con el usuario coordinador en sesión
  - [x] El botón muestra estado de carga mientras crea la sesión y se deshabilita si falla (mensaje accesible `role="alert"`)

**HU-02 · Entrar como analista con un clic**
> Como visitante, quiero un botón "Analista" que me inicie sesión de inmediato, para acceder con mi rol sin credenciales.

- Criterios:
  - [x] Un clic entra como el usuario analista (único en el seed)
  - [x] Mismos comportamientos de carga/error que HU-01

**HU-03 · Entrar como operador con un clic**
> Como visitante, quiero un botón "Operador" que me inicie sesión de inmediato, para empezar a trabajar sin fricción.

- Criterios:
  - [x] Como existen 3 operadores, el botón entra como **operador #1** (decisión v0.2: el seed marca un operador "principal"; cambiar de operador se hace por el formulario de correo)
  - [x] Mismos comportamientos de carga/error que HU-01

**HU-04 · Iniciar sesión con correo y contraseña**
> Como usuario con cuenta, quiero escribir mi correo y contraseña, para entrar con mi identidad específica (p. ej. elegir operador 2 o 3).

- Criterios:
  - [x] El formulario actual sigue funcionando contra el nuevo backend (`POST /api/auth/login`)
  - [x] Credenciales válidas → cookie de sesión + redirect a `/dashboard`
  - [x] Credenciales inválidas → mensaje accesible, sin revelar si falló el correo o la contraseña
  - [x] La pista de credenciales demo lista los 5 usuarios del seed

### Épica: Sesión real

**HU-05 · Sesión persistente y segura**
> Como usuario autenticado, quiero que mi sesión persista al recargar y caduque sola, para no re-loguearme en cada página sin dejar la sesión abierta para siempre.

- Criterios:
  - [x] `GET /api/auth/me` devuelve el usuario en sesión (o 401); el dashboard y logs lo usan en lugar de `localStorage`
  - [x] Cookie `httpOnly`, `sameSite=lax`, caducidad 7 días; el token solo existe en el servidor y en la tabla `sessions`
  - [x] Sin cookie válida, `/dashboard`, `/logs` y `/equipo` redirigen a `/login`; con sesión, `/` lleva al dashboard
  - [x] La clave `n8n-portal-session` de `localStorage` se limpia al migrar (borrado idempotente)

**HU-06 · Cerrar sesión**
> Como usuario autenticado, quiero cerrar sesión desde el header, para que otra persona no use mi cuenta en esta máquina.

- Criterios:
  - [x] "Salir" llama `POST /api/auth/logout`, elimina la fila en `sessions`, invalida la cookie y redirige a `/login`

**HU-07 · Ver quién soy en el header**
> Como usuario autenticado, quiero ver mi nombre y rol en el header del dashboard, para saber con qué identidad estoy operando.

- Criterios:
  - [x] El chip del header muestra nombre + rol (p. ej. "Elena Vargas · Coordinador") con el punto verde de sesión activa
  - [x] El rol se comunica con texto, nunca solo con color

### Épica: Equipo (solo coordinador)

**HU-08 · Ver el equipo**
> Como coordinador, quiero una página `/equipo` con la lista de usuarios y sus roles, para saber a quién podré delegar y auditar en la v0.3.

- Criterios:
  - [x] Accesible desde el header solo para coordinador (`can("coordinador", "view-team")`)
  - [x] Tabla de solo lectura: nombre, correo, rol, rango en la jerarquía
  - [x] Analista u operador que naveguen a `/equipo` por URL reciben 403/redirección con mensaje, no un crash
  - [x] El endpoint `GET /api/users` devuelve 403 a roles sin permiso (la UI no es la única barrera)

## 5. Modelo de datos (SQLite)

Archivo: `data/portal.db` (en `.gitignore`). Inicialización y seed idempotente en `src/lib/db.ts` al primer arranque.

```sql
CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,          -- scrypt (node:crypto), sin dependencias nativas
  role          TEXT NOT NULL CHECK (role IN ('coordinador','analista','operador')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  token      TEXT PRIMARY KEY,          -- randomBytes(32) en hex
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
```

**Seed (5 usuarios, contraseña demo única `n8n2026`):**

| Nombre | Correo | Rol |
|---|---|---|
| Elena Vargas | coordinador@portal.dev | coordinador |
| Marcos Ruiz | analista@portal.dev | analista |
| Lucía Ferrer | operador1@portal.dev | operador (principal → botón) |
| Diego Soto | operador2@portal.dev | operador |
| Ana Paz | operador3@portal.dev | operador |

El seed marca al operador principal con un flag interno (p. ej. `is_primary` o el id menor) que el endpoint de acceso directo resuelve.

## 6. API (route handlers)

| Método y ruta | Body | Respuesta | Notas |
|---|---|---|---|
| `POST /api/auth/login` | `{ email, password }` | `200 { user }` + cookie / `401` | Vía formulario |
| `POST /api/auth/login-role` | `{ role }` | `200 { user }` + cookie / `400` | Vía botones. Valida el rol contra el enum; resuelve el usuario seed de ese rol (operador → principal) |
| `GET /api/auth/me` | — | `200 { user }` / `401` | Sin cookie válida → 401 |
| `POST /api/auth/logout` | — | `204` + cookie caducada | Borra la fila de `sessions` |
| `GET /api/users` | — | `200 [{ user }]` / `403` | Solo coordinador. Nunca expone `password_hash` |

`user` público: `{ id, name, email, role }`.

## 7. Seguridad

- Contraseñas: `scrypt` de `node:crypto` con salt por usuario (formato `salt:hash`), nunca en texto plano
- Cookie: `httpOnly` (invisible a JS), `sameSite=lax`, `secure` en producción, 7 días
- Tokens opacos en tabla (revocables); no JWT en esta fase
- Autorización en el **servidor** para `/api/users`; la UI protege rutas con `/api/auth/me` pero el backend no confía en eso
- Mensajes de error de login genéricos (no revelan si el correo existe)
- Rate limiting de login: fuera de alcance v0.2, anotado para v0.3+

## 8. UI (cambios sobre el sistema "Decide AI")

- **Login**: bajo el CTA actual, una hairline y la fila de 3 botones de rol (pills ghost con glifo ✦, hover a pill blanca según sistema); el formulario se mantiene como vía alternativa. En móvil los botones apilan a ancho completo.
- **Header del dashboard**: chip de usuario pasa de solo correo a "Nombre · Rol".
- **`/equipo`**: tabla estilo logs (fondo negro, hairlines por celda, headers mayúsculos, acento mint), columna de rol con el rango jerárquico.
- Se mantienen todas las reglas de accesibilidad de `spec.md` §8 (glifos + texto, foco visible, AA).

## 9. Migración técnica

1. `src/lib/auth.ts` se reescribe: de `localStorage` a llamadas a la API (`login`, `loginRole`, `me`, `logout`); conserva la firma que consumen las páginas para minimizar el diff.
2. El chequeo de sesión de `/dashboard`, `/logs` y `/` pasa de `getSession()` síncrono a `await me()`; el render sigue esperando el chequeo (sin flashes).
3. `spec.md` §4 queda obsoleta: esta spec la reemplaza.
4. **Nota AGENTS.md**: antes de escribir código, leer `node_modules/next/dist/docs/` — esta versión de Next.js tiene breaking changes en cookies, route handlers y middleware; verificar la API de `cookies()` y el contrato de los handlers en esa documentación, no en conocimiento previo.

## 10. Criterios de aceptación (fin de iteración)

- [x] Los 3 botones del login inician sesión con un clic y llevan al dashboard del rol correcto
- [x] El formulario entra con cualquiera de los 5 usuarios seed y rechaza credenciales inválidas
- [x] Recargar `/dashboard` mantiene la sesión (cookie + `sessions`); cerrar y volver a entrar funciona
- [x] "Salir" invalida la sesión en servidor (el token viejo ya no sirve)
- [x] El header muestra nombre y rol; `/equipo` solo es accesible para coordinador (UI y API)
- [x] Analista/operador bloqueados en `/equipo` ven mensaje, no error de render
- [x] `npm run build` pasa sin errores de tipos
- [x] Navegable por teclado; ningún estado depende solo del color; contraste AA

## 11. Futuro (v0.3+)

1. **Delegación de tareas**: coordinador crea y asigna tareas al operador, ve avance; operador las recibe y actualiza estado (spec propia)
2. Auditoría del analista por parte del coordinador (funciones del analista aún por definir)
3. Gestión de usuarios (crear/editar/desactivar) y cambio de contraseña
4. Rate limiting y bloqueo temporal de login
5. Conexión real a n8n (roadmap heredado de `spec.md` §10)
