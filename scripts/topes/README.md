# Stack local — Control Topes Roaming (para el portal)

Este script levanta lo necesario para que, desde el portal, el operador
`operador4@portal.dev` pueda **ejecutar de verdad** las automatizaciones de
“Topes Roaming” (que llaman a n8n por webhook en `localhost:5678`).

## Qué hace `setup-topes.ps1`
1. Descarga y arranca **MariaDB portable** en `127.0.0.1:3306` (root/root), crea
   la base `topes_roaming` e importa `topes_roaming_dump.sql`.
2. Descarga y arranca **Mailpit** (SMTP local) en `127.0.0.1:1025` — bandeja web
   en http://localhost:8025 (ahí verás los correos que envían los workflows).
3. Instala **n8n** (si falta), importa los workflows (`FASE1_Tope1..5`,
   `FASE3_ejecutar_aprobadas`, `ERRORES_manejo`) y los deja **activos**.
4. Arranca **n8n** en `http://localhost:5678`, registrando los webhooks.

Todo se instala dentro de `.tools/` del proyecto (no toca el sistema ni requiere
admin). La sesión queda ocupada corriendo `n8n start`.

## Cómo ejecutarlo
En la raíz del proyecto (`C:\Users\nunezpi\Documents\n8n-portal`):
```
! powershell -ExecutionPolicy Bypass -File scripts/topes/setup-topes.ps1
```
> La primera vez descarga MariaDB (~90 MB), Mailpit (~10 MB) y n8n (~200 MB);
> puede tardar varios minutos. Pégame la salida si algo falla.

## Paso manual en n8n (una sola vez)
Abre **http://localhost:5678** y crea 2 credenciales (Credentials → New):

| Credencial | Tipo | Valores |
|---|---|---|
| `MariaDB Topes Roaming` | MySQL | host `127.0.0.1`, puerto `3306`, usuario `root`, contraseña `root`, database `topes_roaming`, SSL off |
| `Mailpit local` | SMTP | host `127.0.0.1`, puerto `1025`, usuario/clave vacíos, SSL/TLS off |

Luego, en cada workflow, abre el nodo que diga **“credential not found”** y
selecciona la credencial correspondiente (MySQL o SMTP). Guarda.

## Probar
```
! curl -X POST http://localhost:5678/webhook/fase1-tope1
```
Debe responder y crear filas en `PROPUESTAS`. Desde el portal, entra como
`operador4@portal.dev` (`n8n2026`) → dashboard → **Ejecutar** en “Analizar Tope N”.

## Limitaciones / avisos
- **Fase 1 (Topes 1–5)** funciona completa (MySQL + correo a Mailpit).
- **Fase 3 “Ejecutar aprobadas”** intenta **Remedy** y **Portal Front** por HTTP con
  URLs reales que no existen aquí → esos pasos fallarán hasta configurar las URLs
  reales (nodos `Crear Ticket Remedy` y `Registrar Front`).
- No se incluyen credenciales en el paquete; las creas tú (tabla de arriba).
- Para detener: cierra la terminal de n8n; MariaDB/Mailpit siguen en segundo plano
  (puedes cerrarlos con `taskkill` o reiniciando).
