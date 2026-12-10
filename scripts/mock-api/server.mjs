// Mock API — "Portal de Tickets" de Topes Roaming.
// Simula a los sistemas reales de producción (Remedy y Portal DDS) a los que
// los workflows de n8n envían los tickets:
//   POST /remedy/incidents  → registra un ticket Remedy (tabla remedy_simulado)
//   POST /front/registro    → registra en el Front (tabla front_simulado)
//   GET  /api/tickets       → últimos tickets y registros en JSON
//   GET  /                  → página web del portal (tema oscuro, español)
//
// Arranque:  npm run mock   (o node scripts/mock-api/server.mjs)
// Portal:    http://localhost:3001
//
// Sin dependencias nuevas: solo node:http y mysql2 (ya instalado).

import http from "node:http";
import mysql from "mysql2/promise";

const PORT = Number(process.env.MOCK_API_PORT ?? 3001);
const DB = {
  host: process.env.TOPES_DB_HOST ?? "127.0.0.1",
  port: Number(process.env.TOPES_DB_PORT ?? 3306),
  user: process.env.TOPES_DB_USER ?? "root",
  password: process.env.TOPES_DB_PASSWORD ?? "",
  database: process.env.TOPES_DB_NAME ?? "topes_roaming",
};

async function withDb(fn) {
  const conn = await mysql.createConnection(DB);
  try {
    return await fn(conn);
  } finally {
    await conn.end();
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

// ---- POST /remedy/incidents ----
async function crearTicketRemedy(body) {
  const r = body ?? {};
  const rows = await withDb(async (conn) => {
    const [result] = await conn.execute(
      `INSERT INTO remedy_simulado
         (propuesta_id, control, codigo, cantidad, periodo, cliente, usuario_asignado,
          prioridad, observacion, generar_remedy, resumen, categoria_operativa, producto,
          servicio, impacto, urgencia, grupo, proveedor)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        r.propuesta_id ?? null,
        r.control ?? "",
        r.codigo ?? "",
        Number(r.cantidad ?? 0),
        r.periodo ?? "",
        r.cliente ?? "",
        r.usuario_asignado ?? "",
        r.prioridad ?? "",
        r.observacion ?? "",
        Number(r.generar_remedy ?? 1),
        r.resumen ?? "",
        r.categoria_operativa ?? "",
        r.producto ?? "",
        r.servicio ?? "",
        r.impacto ?? "",
        r.urgencia ?? "",
        r.grupo ?? "",
        r.proveedor ?? "",
      ],
    );
    return result;
  });
  return { ok: true, ticket_id: rows.insertId };
}

// ---- POST /front/registro ----
async function registrarFront(body) {
  const r = body ?? {};
  const rows = await withDb(async (conn) => {
    const [result] = await conn.execute(
      `INSERT INTO front_simulado
         (propuesta_id, control, estado, cantidad, periodo, cliente, usuario_asignado,
          prioridad, observacion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        r.propuesta_id ?? null,
        r.control ?? "",
        r.estado ?? "",
        Number(r.cantidad ?? 0),
        r.periodo ?? "",
        r.cliente ?? "",
        r.usuario_asignado ?? "",
        r.prioridad ?? "",
        r.observacion ?? "",
      ],
    );
    return result;
  });
  return { ok: true, registro_id: rows.insertId };
}

// ---- GET /api/tickets ----
async function listarTickets() {
  return withDb(async (conn) => {
    const [tickets] = await conn.execute(
      `SELECT id, propuesta_id, control, codigo, cantidad, periodo, cliente,
              usuario_asignado, prioridad, generar_remedy, resumen, grupo,
              DATE_FORMAT(fecha_registro, '%Y-%m-%d %H:%i') AS fecha_registro
       FROM remedy_simulado ORDER BY id DESC LIMIT 50`,
    );
    const [registros] = await conn.execute(
      `SELECT id, propuesta_id, control, estado, cantidad, periodo, cliente,
              usuario_asignado,
              DATE_FORMAT(fecha_registro, '%Y-%m-%d %H:%i') AS fecha_registro
       FROM front_simulado ORDER BY id DESC LIMIT 50`,
    );
    return { tickets, registros };
  });
}

// ---- GET / (página del portal) ----
function pagina() {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Portal de Tickets — Topes Roaming</title>
<style>
  :root {
    --bg: #0b0d0c;
    --panel: #121614;
    --line: rgba(255,255,255,0.12);
    --text: #f2f4f3;
    --muted: #9aa5a0;
    --mint: #2fbf71;
    --rose: #e0566b;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--text);
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    line-height: 1.5;
  }
  .wrap { max-width: 1100px; margin: 0 auto; padding: 24px 16px 64px; }
  header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px; margin-bottom: 8px; }
  h1 { font-size: clamp(24px, 5vw, 34px); font-weight: 600; margin: 0; letter-spacing: -0.02em; }
  h1 .bar { display: inline-block; width: 34px; height: 3px; background: var(--mint); margin-bottom: 6px; }
  .sub { color: var(--muted); font-size: 14px; margin: 0 0 20px; }
  .toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; }
  button {
    background: var(--mint); color: #08110c; border: 0; padding: 8px 16px;
    font-size: 14px; font-weight: 600; cursor: pointer; border-radius: 999px;
  }
  button:hover { filter: brightness(1.1); }
  #estado { color: var(--muted); font-size: 13px; }
  section { margin-bottom: 36px; }
  h2 { font-size: 18px; font-weight: 600; margin: 0 0 10px; }
  .count { color: var(--muted); font-weight: 400; font-size: 14px; }
  .tabla-wrap { overflow-x: auto; border: 1px solid var(--line); }
  table { border-collapse: collapse; width: 100%; min-width: 720px; font-size: 13px; }
  th, td { padding: 10px 12px; text-align: left; border-bottom: 1px solid var(--line); }
  th { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 600; }
  tr:last-child td { border-bottom: 0; }
  td.num { font-variant-numeric: tabular-nums; }
  .badge {
    display: inline-block; padding: 2px 8px; border-radius: 999px;
    font-size: 11px; font-weight: 700; letter-spacing: 0.04em;
  }
  .badge.alertado { background: var(--rose); color: #1a0709; }
  .badge.no-alertado { background: rgba(255,255,255,0.14); color: var(--muted); }
  .vacio { color: var(--muted); padding: 22px; text-align: center; font-size: 14px; }
  .error {
    border: 1px solid var(--rose); color: #ffd7de; background: rgba(224,86,107,0.12);
    padding: 14px 16px; font-size: 14px; margin-bottom: 24px;
  }
  footer { color: var(--muted); font-size: 12px; margin-top: 40px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="bar" aria-hidden="true"></div>
  <header>
    <h1>Portal de Tickets</h1>
  </header>
  <p class="sub">Topes Roaming — tickets Remedy y registros Front generados por los workflows de n8n.</p>

  <div class="toolbar">
    <button id="actualizar" type="button">Actualizar</button>
    <span id="estado" role="status" aria-live="polite"></span>
  </div>

  <div id="error" class="error" hidden></div>

  <section aria-labelledby="t-remedy">
    <h2 id="t-remedy">Tickets Remedy <span class="count" id="n-tickets"></span></h2>
    <div class="tabla-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">#</th><th scope="col">Control</th><th scope="col">Código</th>
            <th scope="col">Líneas</th><th scope="col">Cliente</th><th scope="col">Asignado</th>
            <th scope="col">Prioridad</th><th scope="col">Grupo</th><th scope="col">Registro</th>
          </tr>
        </thead>
        <tbody id="tickets"></tbody>
      </table>
    </div>
    <p class="vacio" id="vacio-tickets" hidden>Todavía no hay tickets Remedy.</p>
  </section>

  <section aria-labelledby="t-front">
    <h2 id="t-front">Registros Front <span class="count" id="n-registros"></span></h2>
    <div class="tabla-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">#</th><th scope="col">Control</th><th scope="col">Estado</th>
            <th scope="col">Líneas</th><th scope="col">Cliente</th><th scope="col">Asignado</th><th scope="col">Registro</th>
          </tr>
        </thead>
        <tbody id="registros"></tbody>
      </table>
    </div>
    <p class="vacio" id="vacio-registros" hidden>Todavía no hay registros Front.</p>
  </section>

  <footer>Mock API local en el puerto ${PORT} · los datos viven en la base topes_roaming (tablas remedy_simulado y front_simulado) · se actualiza solo cada 15 s.</footer>
</div>

<script>
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  function badge(estado) {
    const cls = estado === "ALERTADO" ? "alertado" : "no-alertado";
    return '<span class="badge ' + cls + '">' + esc(estado) + '</span>';
  }

  async function cargar() {
    const estado = document.getElementById("estado");
    const errBox = document.getElementById("error");
    estado.textContent = "Actualizando…";
    try {
      const res = await fetch("/api/tickets");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error " + res.status);
      errBox.hidden = true;

      const t = document.getElementById("tickets");
      t.innerHTML = (data.tickets || []).map((x) =>
        "<tr><td class='num'>" + esc(x.id) + "</td><td>" + esc(x.control) +
        "</td><td>" + esc(x.codigo) + "</td><td class='num'>" + esc(x.cantidad) +
        "</td><td>" + esc(x.cliente || "—") + "</td><td>" + esc(x.usuario_asignado || "—") +
        "</td><td>" + esc(x.prioridad || "—") +
        "</td><td>" + esc(x.grupo || "—") + "</td><td class='num'>" + esc(x.fecha_registro) + "</td></tr>"
      ).join("");
      document.getElementById("vacio-tickets").hidden = (data.tickets || []).length > 0;
      document.getElementById("n-tickets").textContent = "(" + (data.tickets || []).length + ")";

      const r = document.getElementById("registros");
      r.innerHTML = (data.registros || []).map((x) =>
        "<tr><td class='num'>" + esc(x.id) + "</td><td>" + esc(x.control) +
        "</td><td>" + badge(x.estado) + "</td><td class='num'>" + esc(x.cantidad) +
        "</td><td>" + esc(x.cliente || "—") + "</td><td>" + esc(x.usuario_asignado || "—") +
        "</td><td class='num'>" + esc(x.fecha_registro) + "</td></tr>"
      ).join("");
      document.getElementById("vacio-registros").hidden = (data.registros || []).length > 0;
      document.getElementById("n-registros").textContent = "(" + (data.registros || []).length + ")";

      estado.textContent = "Actualizado a las " + new Date().toLocaleTimeString("es");
    } catch (e) {
      errBox.textContent = "No se pudo conectar a la base topes_roaming. Verifica que MariaDB esté corriendo (puerto 3306).";
      errBox.hidden = false;
      estado.textContent = "";
    }
  }

  document.getElementById("actualizar").addEventListener("click", cargar);
  cargar();
  setInterval(cargar, 15000);
</script>
</body>
</html>`;
}

// ---- Servidor ----
const server = http.createServer(async (req, res) => {
  const url = (req.url ?? "/").split("?")[0];
  try {
    if (req.method === "POST" && url === "/remedy/incidents") {
      const body = await readJson(req);
      return json(res, 201, await crearTicketRemedy(body));
    }
    if (req.method === "POST" && url === "/front/registro") {
      const body = await readJson(req);
      return json(res, 201, await registrarFront(body));
    }
    if (req.method === "GET" && url === "/api/tickets") {
      const data = await listarTickets();
      return json(res, 200, data);
    }
    if (req.method === "GET" && (url === "/" || url === "/index.html")) {
      const html = pagina();
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": Buffer.byteLength(html),
      });
      return res.end(html);
    }
    return json(res, 404, { error: "No encontrado: " + req.method + " " + url });
  } catch (e) {
    return json(res, 500, {
      error: e?.code === "ECONNREFUSED"
        ? "No se pudo conectar a la base topes_roaming (¿está corriendo MariaDB?)"
        : (e?.message ?? "Error interno"),
    });
  }
});

server.listen(PORT, () => {
  console.log(`Portal de Tickets (mock API) en http://localhost:${PORT}`);
  console.log(`Base: ${DB.host}:${DB.port}/${DB.database}`);
});
