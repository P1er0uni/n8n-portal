// Genera los 5 workflows COMBINADOS de Topes Roaming (análisis + ejecución):
//   Parte 1: análisis del control (base: FASE1_TopeN.json ya con credenciales reales)
//   Parte 2: ejecución de aprobadas (correo + Remedy/Front SIMULADOS en BD)
// La propuesta siempre queda PENDIENTE (no hay modo automático): el operador la
// aprueba desde el portal asignando un técnico ("Asignar a"), que queda en
// propuestas.usuario_asignado. El correo va al asignado con copia (CC) a toda
// la lista de distribución; si una propuesta se aprueba sin asignado, el correo
// va a la lista completa (comportamiento anterior).
// Modo de llamada: fase = analizar (default) | ejecutar (solo parte 2, lo usa el portal
// cuando el operador aprueba una propuesta).
//
// Además: crea las tablas de simulación en MariaDB, importa y activa los workflows
// en la base del servidor n8n (C:\n8n-data), desactiva los 6 viejos y prueba el webhook.
//
// Uso:  node scripts/gen-flujo-workflows.mjs

import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const BASE = "scripts/n8n-fixed";          // FASE1 con credenciales reales
const SALIDA = "scripts/n8n-flujo";        // workflows combinados generados
const N8N_ENV = { ...process.env, N8N_USER_FOLDER: "C:\\n8n-data" };
const MYSQL = "C:/Users/nunezpi/mariadb-portable/mariadb-13.1.2-winx64/bin/mysql.exe";

// Credenciales reales del servidor n8n:
const MY = { id: "EWweVi8iKY1ECXSb", name: "MySQL account" };
const SMTP = { id: "4HbLIeTlElZ6BNyX", name: "SMTP account" };

function run(cmd, opts = {}) {
  try {
    const out = execSync(cmd, {
      env: N8N_ENV,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 120_000,
      encoding: "utf8",
      ...opts,
    });
    return { ok: true, out: out ?? "" };
  } catch (e) {
    return { ok: false, out: (e.stdout ?? "") + (e.stderr ?? "") };
  }
}

// ───────────────────────── 0) Tablas de simulación ─────────────────────────
console.log("== 0) Tablas de simulación en topes_roaming ==");
const DDL = `
CREATE TABLE IF NOT EXISTS remedy_simulado (
  id INT AUTO_INCREMENT PRIMARY KEY,
  propuesta_id INT, control VARCHAR(20), codigo VARCHAR(20), cantidad INT,
  periodo VARCHAR(60), cliente VARCHAR(150), usuario_asignado VARCHAR(150),
  prioridad VARCHAR(20), observacion VARCHAR(300), generar_remedy TINYINT(1) DEFAULT 1,
  resumen VARCHAR(300), categoria_operativa VARCHAR(100), producto VARCHAR(50),
  servicio VARCHAR(50), impacto VARCHAR(50), urgencia VARCHAR(50),
  grupo VARCHAR(100), proveedor VARCHAR(100), fecha_registro DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS front_simulado (
  id INT AUTO_INCREMENT PRIMARY KEY,
  propuesta_id INT, control VARCHAR(20), estado VARCHAR(20), cantidad INT,
  periodo VARCHAR(60), cliente VARCHAR(150), usuario_asignado VARCHAR(150),
  prioridad VARCHAR(20), observacion VARCHAR(300), fecha_registro DATETIME DEFAULT CURRENT_TIMESTAMP
);
`;
// Datos de ejemplo: líneas extra en TMP_TOPE_NO_CBIO con contratos (co_id)
// distintos, para que los tickets ALERTADO muestren más de un customer_id.
// Idempotente (WHERE NOT EXISTS) para poder regenerar sin duplicar.
const SEED_TMP = `
INSERT INTO tmp_tope_no_cbio
  (dn_num,ch_status,ch_validfrom,cs_activ_date,ch_reason,co_id,parameter_id,prm_valid_from,consumo_tope,external_service_package_name,escenario)
SELECT '58412000016','a','2025-08-01 00:00:00','2025-08-01 00:00:00','ALTA',1001,9401,'02/08/2025 00:00:00','Tope1','Plan Prepago 500','TOPE NO PROVISIONADO EN CBIO'
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM tmp_tope_no_cbio WHERE dn_num='58412000016');
INSERT INTO tmp_tope_no_cbio
  (dn_num,ch_status,ch_validfrom,cs_activ_date,ch_reason,co_id,parameter_id,prm_valid_from,consumo_tope,external_service_package_name,escenario)
SELECT '58412000017','a','2025-08-15 00:00:00','2025-08-15 00:00:00','ALTA',1002,9401,'16/08/2025 00:00:00','Tope2','Plan Prepago 1000','TOPE NO PROVISIONADO EN CBIO'
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM tmp_tope_no_cbio WHERE dn_num='58412000017');
`;
writeFileSync("scripts/sim-tables.sql", DDL + SEED_TMP);
const ddl = run(`"${MYSQL}" -u root topes_roaming < scripts/sim-tables.sql`);
console.log(ddl.ok ? "   remedy_simulado y front_simulado listas" : "   FALLO: " + ddl.out.slice(0, 300));

// ───────────────────────── 1) Generar los 5 workflows ─────────────────────────
console.log("\n== 1) Generando workflows combinados ==");
mkdirSync(SALIDA, { recursive: true });

function buildWorkflow(n) {
  const f1 = JSON.parse(readFileSync(join(BASE, `FASE1_Tope${n}.json`), "utf8"));
  const node = (name) => f1.nodes.find((x) => x.name === name);

  // Constantes del control, extraídas del código del FASE1 original:
  const code = node("Calcular Estado y Umbral").parameters.jsCode;
  const control = code.match(/const control = '([^']+)'/)[1];
  const codigo = code.match(/const codigo = '([^']+)'/)[1];
  const nombre = code.match(/const nombre = '([^']+)'/)[1];

  const leerAprobadas = `Leer Aprobadas (${control})`;

  // Nodos reutilizados del FASE1 (ya con credenciales reales). Los INSERT
  // van encadenados en línea recta, así que referencian al nodo "Calcular"
  // directamente ($('Nodo')) en vez de $json: el input de cada uno es el
  // resultado del INSERT anterior, no los datos calculados.
  const manual = { ...node("Probar Manualmente"), position: [60, 140] };
  const leerControl = { ...node("Leer Control"), position: [300, 460] };
  // Trae también el(los) id(s) de cliente de los contratos afectados
  // (bscsix_contract_all.customer_id vía co_id): así llegan a la propuesta
  // y de ahí a los tickets Remedy/Front y al correo.
  leerControl.parameters = {
    operation: "executeQuery",
    query:
      `SELECT COUNT(*) AS cantidad, ` +
      `GROUP_CONCAT(t.dn_num ORDER BY t.dn_num SEPARATOR ', ') AS lineas, ` +
      `GROUP_CONCAT(DISTINCT ca.customer_id ORDER BY ca.customer_id SEPARATOR ', ') AS clientes ` +
      `FROM TMP_TOPE_NO_CBIO t LEFT JOIN bscsix_contract_all ca ON ca.co_id = t.co_id ` +
      `WHERE t.consumo_tope = 'Tope${n}';`,
    options: { alwaysOutputData: true },
  };
  const calcular = { ...node("Calcular Estado y Umbral"), position: [540, 460] };
  // El código original del FASE1 no incluye run_id en la salida JSON (solo va
  // incrustado en propuestaSql). Lo agregamos para que "Leer Propuesta Creada"
  // y "Auto-Aprobar (DB)" puedan referenciarlo.
  calcular.parameters.jsCode = calcular.parameters.jsCode
    .replace(
      "return [{ json: { codigo: codigo,",
      "return [{ json: { run_id: run_id, codigo: codigo,",
    )
    // id(s) de cliente afectado(s): van a la propuesta (campo `cliente`),
    // al resumen del portal y quedan disponibles para el correo.
    .replace(
      "const lineas = cnt.lineas ? String(cnt.lineas) : '';",
      "const lineas = cnt.lineas ? String(cnt.lineas) : '';\nconst clientes = cnt.clientes ? String(cnt.clientes) : '';",
    )
    .replace(
      "cantidad: cantidad, lineas: lineas,",
      "cantidad: cantidad, clientes: clientes, lineas: lineas,",
    )
    // propuestaSql: cliente='' → cliente=clientes (los demás valores igual).
    .replace(
      ",'','','',1,'PENDIENTE',",
      ",'\" + esc(clientes) + \"','','',1,'PENDIENTE',",
    );
  if (
    !calcular.parameters.jsCode.includes("run_id: run_id") ||
    !calcular.parameters.jsCode.includes("esc(clientes)")
  ) {
    throw new Error(`No se pudo parchear el código de Calcular en Tope${n}`);
  }
  const ifUmbral = { ...node("¿Detener por umbral?"), position: [780, 460] };
  const mailUmbral = { ...node("Enviar Correo Alerta Umbral"), position: [1040, 340] };
  const alertaDB = {
    ...node("Registrar Alerta (DB)"),
    position: [1300, 340],
    parameters: {
      operation: "executeQuery",
      query: "={{ $('Calcular Estado y Umbral').first().json.insertAlertaSql }}",
      options: {},
    },
  };
  const logDB = {
    ...node("Registrar en LOG (Front)"),
    position: [1040, 560],
    parameters: {
      operation: "executeQuery",
      query: "={{ $('Calcular Estado y Umbral').first().json.insertLogSql }}",
      options: {},
    },
  };
  const repDB = {
    ...node("Guardar Reporte (DB)"),
    position: [1300, 560],
    parameters: {
      operation: "executeQuery",
      query: "={{ $('Calcular Estado y Umbral').first().json.reportSql }}",
      options: {},
    },
  };
  const propDB = {
    ...node("Guardar Propuesta (DB)"),
    position: [1560, 560],
    parameters: {
      operation: "executeQuery",
      query: "={{ $('Calcular Estado y Umbral').first().json.propuestaSql }}",
      options: {},
    },
  };

  // Webhook nuevo:
  const webhook = {
    parameters: { path: `tope${n}-flujo`, httpMethod: "POST", responseMode: "lastNode", options: {} },
    id: `wh-flujo-tope${n}`,
    name: "Webhook (Front)",
    type: "n8n-nodes-base.webhook",
    typeVersion: 2,
    position: [-160, 260],
    webhookId: `whtope${n}flujo01`,
  };

  // Parámetros: fechas (opcional desde el body) + fase:
  const parametros = {
    parameters: {
      assignments: {
        assignments: [
          { id: "p-fd", name: "fecha_desde", type: "string", value: "={{ $json.body?.params?.fecha_desde || $now.minus(1,'days').format('yyyy-MM-dd') }}" },
          { id: "p-fh", name: "fecha_hasta", type: "string", value: "={{ $json.body?.params?.fecha_hasta || $now.format('yyyy-MM-dd') }}" },
          { id: "p-fa", name: "fase", type: "string", value: "={{ $json.body?.params?.fase || 'analizar' }}" },
          { id: "p-pid", name: "propuesta_id", type: "number", value: "={{ Number($json.body?.params?.propuesta_id) || 0 }}" },
        ],
      },
      options: {},
    },
    id: `p-par-${n}`,
    name: "Parámetros (fechas)",
    type: "n8n-nodes-base.set",
    typeVersion: 3.4,
    position: [60, 260],
  };

  const cond = (id, left, right, op = "equals", type = "string") => ({
    id,
    leftValue: `={{ ${left} }}`,
    rightValue: right,
    operator: { type, operation: op },
  });
  const ifNode = (id, name, conditions, position, validation = "loose") => ({
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: "", typeValidation: validation },
        conditions,
        combinator: "and",
      },
      options: {},
    },
    id,
    name,
    type: "n8n-nodes-base.if",
    typeVersion: 2,
    position,
  });

  const mySqlNode = (id, name, query, position, extra = {}) => ({
    parameters: { operation: "executeQuery", query, options: {} },
    id,
    name,
    type: "n8n-nodes-base.mySql",
    typeVersion: 2.4,
    position,
    credentials: { mySql: MY },
    ...extra,
  });

  const setNode = (id, name, assignments, position) => ({
    parameters: { assignments: { assignments }, options: {} },
    id,
    name,
    type: "n8n-nodes-base.set",
    typeVersion: 3.4,
    position,
  });

  // Parte 2 — lee SOLO la propuesta indicada:
  //  · El portal pasa propuesta_id al aprobar → filtra por ese id (1 correo).
  //  · Sin filtro (fase=ejecutar sin id) procesa todas las aprobadas del control.
  const leerAprobadasQuery =
    `={{ "SELECT id,run_id,codigo,control,nombre,cantidad,lineas,estado_sistema,DATE_FORMAT(fecha_desde,'%Y-%m-%d') AS fecha_desde,DATE_FORMAT(fecha_hasta,'%Y-%m-%d') AS fecha_hasta,cliente,usuario_asignado,prioridad,observacion,generar_remedy FROM PROPUESTAS WHERE accion='APROBADO' AND control='${control}'" + ($('Parámetros (fechas)').first().json.propuesta_id > 0 ? " AND id = " + $('Parámetros (fechas)').first().json.propuesta_id : "") + " ORDER BY codigo;" }}`;

  const nodes = [
    webhook,
    manual,
    parametros,
    // Parte 1
    ifNode(`if-modo-${n}`, "¿Modo ejecutar?", [cond("c-fa", "$('Parámetros (fechas)').first().json.fase", "ejecutar")], [300, 260]),
    leerControl,
    calcular,
    ifUmbral,
    mailUmbral,
    alertaDB,
    logDB,
    repDB,
    propDB,
    ifNode(`if-alert-${n}`, "¿ALERTADO?", [cond("c-al", "$('Calcular Estado y Umbral').first().json.estado", "ALERTADO")], [1540, 820]),
    setNode(`res-pend-${n}`, "Resumen Pendiente", [
      { id: "r1", name: "estado", type: "string", value: "ALERTADO" },
      { id: "r2", name: "cantidad", type: "number", value: "={{ $('Calcular Estado y Umbral').first().json.cantidad }}" },
      { id: "r3", name: "requiere_aprobacion", type: "boolean", value: true },
      { id: "r5", name: "propuesta_id", type: "number", value: "={{ $('Leer Propuesta Creada').first().json.id }}" },
      { id: "r4", name: "mensaje", type: "string", value: "={{ 'ALERTADO con ' + $('Calcular Estado y Umbral').first().json.cantidad + ' línea(s). Cliente(s): ' + ($('Calcular Estado y Umbral').first().json.clientes || '—') + '. Propuesta creada: pendiente de tu aprobación.' }}" },
    ], [1780, 780]),
    setNode(`res-noalert-${n}`, "Resumen Sin Alertas", [
      { id: "r1", name: "estado", type: "string", value: "NO ALERTADO" },
      { id: "r2", name: "cantidad", type: "number", value: 0 },
      { id: "r3", name: "mensaje", type: "string", value: "Sin líneas afectadas para este control." },
    ], [1780, 900]),
    setNode(`res-umbral-${n}`, "Resumen Umbral", [
      { id: "r1", name: "estado", type: "string", value: "DETENIDO_UMBRAL" },
      { id: "r2", name: "cantidad", type: "number", value: "={{ $('Calcular Estado y Umbral').first().json.cantidad }}" },
      { id: "r3", name: "mensaje", type: "string", value: "={{ 'El control superó el umbral de 500 líneas (' + $('Calcular Estado y Umbral').first().json.cantidad + '). Proceso detenido y alerta enviada.' }}" },
    ], [1300, 200]),
    // Parte 2 — ver comentario de leerAprobadasQuery (declarado antes del array).
    mySqlNode(
      `db-leerap-${n}`,
      leerAprobadas,
      leerAprobadasQuery,
      [540, 60],
      { parameters: { operation: "executeQuery", query: leerAprobadasQuery, options: { alwaysOutputData: true } } },
    ),
    ifNode(`if-hayap-${n}`, "¿Hay aprobadas?", [cond("c-ha", "$json.id ?? 0", 0, "gt", "number")], [780, 60]),
    ifNode(`if-item-${n}`, "¿ALERTADO? (item)", [{ id: "c-ia", leftValue: "={{ $json.estado_sistema }}", rightValue: "ALERTADO", operator: { type: "string", operation: "equals" } }], [1040, 60], "strict"),
    setNode(`set-correo-${n}`, "Preparar Correo", [
      // Con técnico asignado: el correo va al asignado y TODA la lista de
      // distribución queda en copia. Sin asignado (propuesta aprobada por
      // otra vía): comportamiento anterior (lista como destinataria).
      { id: "s-para", name: "para", type: "string", value: "={{ $json.usuario_asignado || 'soportecbio@claro.com.pe, perezmigl@hitss.com, perezrj@hitss.com' }}" },
      { id: "s-cc", name: "cc", type: "string", value: "={{ $json.usuario_asignado ? 'soportecbio@claro.com.pe, perezmigl@hitss.com, perezrj@hitss.com, noroncoy@claro.com.pe, josue.balarezo@claro.com.pe, dds@claro.com.pe' : 'noroncoy@claro.com.pe, josue.balarezo@claro.com.pe, dds@claro.com.pe' }}" },
      { id: "s-asunto", name: "asunto", type: "string", value: `={{ 'TI - Mesa de Control [DDS - Roaming] - ' + $json.nombre + ' (' + $json.fecha_desde + ' a ' + $json.fecha_hasta + ')' }}` },
      { id: "s-cuerpo", name: "cuerpo_html", type: "string", value: "={{ '<p>[' + $json.codigo + ']</p><p>Estimados,</p><p>' + $json.nombre + ' configurado <b>true</b> en BSCSIX sin provisión en CBIO (PO TarifaGeneralVigente).</p><p>Periodo: <b>' + $json.fecha_desde + ' a ' + $json.fecha_hasta + '</b></p><p>Base afectada: <b>' + $json.cantidad + ' líneas</b></p><p>Líneas: ' + $json.lineas + '</p><p>Saludos cordiales.</p>' }}" },
      { id: "s-rem", name: "generar_remedy", type: "number", value: "={{ Number($json.generar_remedy) }}" },
    ], [1300, 20]),
    {
      parameters: {
        resource: "email", operation: "send",
        fromEmail: "dds@claro.com.pe",
        toEmail: "={{ $json.para }}",
        subject: "={{ $json.asunto }}",
        emailFormat: "html",
        html: "={{ $json.cuerpo_html }}",
        options: { ccEmail: "={{ $json.cc }}" },
      },
      id: `mail-ejec-${n}`,
      name: "Enviar Correo",
      type: "n8n-nodes-base.emailSend",
      typeVersion: 2.1,
      position: [1540, 20],
      credentials: { smtp: SMTP },
    },
    {
      parameters: {
        mode: "runOnceForEachItem",
        jsCode: [
          // El nodo "Enviar Correo" no pasa los datos de entrada hacia
          // adelante: leer la propuesta directamente del nodo que la trajo,
          // emparejada por ítem.
          `const r = $('${leerAprobadas}').item.json;`,
          "function esc(s){ return String(s===null||s===undefined?'':s).replace(/'/g,\"''\"); }",
          "const periodo = r.fecha_desde + ' a ' + r.fecha_hasta;",
          "const frontSql = \"INSERT INTO front_simulado (propuesta_id, control, estado, cantidad, periodo, cliente, usuario_asignado, prioridad, observacion) VALUES (\" + Number(r.id) + \",'\" + esc(r.control) + \"','ALERTADO',\" + Number(r.cantidad) + \",'\" + esc(periodo) + \"','\" + esc(r.cliente) + \"','\" + esc(r.usuario_asignado) + \"','\" + esc(r.prioridad) + \"','\" + esc(r.observacion) + \"');\";",
          "const remedySql = \"INSERT INTO remedy_simulado (propuesta_id, control, codigo, cantidad, periodo, cliente, usuario_asignado, prioridad, observacion, generar_remedy, resumen, categoria_operativa, producto, servicio, impacto, urgencia, grupo, proveedor) VALUES (\" + Number(r.id) + \",'\" + esc(r.control) + \"','\" + esc(r.codigo) + \"',\" + Number(r.cantidad) + \",'\" + esc(periodo) + \"','\" + esc(r.cliente) + \"','\" + esc(r.usuario_asignado) + \"','\" + esc(r.prioridad) + \"','\" + esc(r.observacion) + \"',\" + Number(r.generar_remedy||0) + \",'DDS - Roaming - \" + esc(r.control) + \" activo en BSCSIX y no provisionado en CBIO','DESEMPENO DE SISTEMAS / PROVISION / ROAMING','MOVIL','TI_Postventa','2-Significativo/Amplio','2-Alta','BACK OFFICE CBIO','HITSS SUPPORT');\";",
          "return { json: { frontSql: frontSql, remedySql: remedySql } };",
        ].join("\n"),
      },
      id: `code-sims-${n}`,
      name: "Preparar SIMs (ALERTADO)",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [1780, 20],
    },
    mySqlNode(`db-front-${n}`, "Registrar Front SIM (ALERTADO)", "={{ $json.frontSql }}", [2020, 20]),
    // El input de este nodo es el resultado del INSERT anterior, así que
    // referencia al nodo "Preparar SIMs" por nombre (emparejado por ítem).
    mySqlNode(`db-remedy-${n}`, "Registrar Remedy SIM", "={{ $('Preparar SIMs (ALERTADO)').item.json.remedySql }}", [2260, 20]),
    {
      parameters: {
        mode: "runOnceForEachItem",
        jsCode: [
          "const r = $json;",
          "function esc(s){ return String(s===null||s===undefined?'':s).replace(/'/g,\"''\"); }",
          "const periodo = r.fecha_desde + ' a ' + r.fecha_hasta;",
          "const frontSql = \"INSERT INTO front_simulado (propuesta_id, control, estado, cantidad, periodo, cliente, usuario_asignado) VALUES (\" + Number(r.id) + \",'\" + esc(r.control) + \"','NO ALERTADO',0,'\" + esc(periodo) + \"','\" + esc(r.cliente) + \"','\" + esc(r.usuario_asignado) + \"');\";",
          "return { json: { frontSql: frontSql } };",
        ].join("\n"),
      },
      id: `code-frontno-${n}`,
      name: "Preparar Front SIM (NO ALERTADO)",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [1300, 160],
    },
    mySqlNode(`db-frontno-${n}`, "Registrar Front SIM (NO ALERTADO)", "={{ $json.frontSql }}", [1540, 160]),
    {
      parameters: {
        mode: "runOnceForAllItems",
        jsCode: [
          "const matriz = [",
          "  { nivel: 1, nombre: 'Jhoy Inga Linares', cargo: 'Analista de Desempeño de Sistemas', tel: '994974093', correo: 'jinga.hitss@claro.com.pe' },",
          "  { nivel: 2, nombre: 'Lucia Manta Damián', cargo: 'Supervisor de Servicio', tel: '986307278', correo: 'lmanta.hitss@claro.com.pe' },",
          "  { nivel: 3, nombre: 'Noelia Torres Cauti', cargo: 'Jefa de Desempeño de Sistemas', tel: '997726851', correo: 'noelia.torres@claro.com.pe' }",
          "];",
          `const items = $('${leerAprobadas}').all().map(function (i) { return i.json; });`,
          "const fd = items.length ? items[0].fecha_desde : '';",
          "const fh = items.length ? items[0].fecha_hasta : '';",
          "const alertados = items.filter(function (r) { return r.estado_sistema === 'ALERTADO'; });",
          "const total = alertados.reduce(function (a, r) { return a + Number(r.cantidad || 0); }, 0);",
          "let nivel = 0;",
          "if (total >= 50) nivel = 3; else if (total >= 10) nivel = 2; else if (total >= 1) nivel = 1;",
          "const requiere = nivel >= 1;",
          "const principal = matriz.filter(function (m) { return m.nivel === nivel; })[0] || matriz[0];",
          "const ccList = matriz.filter(function (m) { return m.nivel !== nivel; }).map(function (m) { return m.correo; }).join(', ');",
          "const detalle = alertados.map(function (r) { return r.codigo + ' (' + r.control + '): ' + r.cantidad + ' línea(s)'; }).join('<br>');",
          "const cuerpo = '<p><b>ESCALAMIENTO NIVEL ' + nivel + '</b> — Control Topes Roaming (APROBADO)</p><p>Periodo: <b>' + fd + ' a ' + fh + '</b></p><p>' + alertados.length + ' control(es) ALERTADO(s), ' + total + ' línea(s).</p><p>' + (detalle||'') + '</p><p><b>Contacto Nivel ' + nivel + ':</b> ' + principal.nombre + ' — ' + principal.correo + '</p>';",
          "function esc(s){ return String(s===null||s===undefined?'':s).replace(/'/g,\"''\"); }",
          "const insertSql = \"INSERT INTO ESCALAMIENTO_LOG (nivel, contacto_nombre, contacto_correo, total_afectadas, alertados, fecha_desde, fecha_hasta) VALUES (\" + nivel + \",'\" + esc(principal.nombre) + \"','\" + esc(principal.correo) + \"',\" + total + \",\" + alertados.length + \",'\" + esc(fd) + \"','\" + esc(fh) + \"');\";",
          "return [{ json: { requiere: requiere, nivel: nivel, contacto_correo: principal.correo, cc: ccList,",
          "  asunto: 'Escalamiento Nivel ' + nivel + ' - Topes Roaming (' + fd + ' a ' + fh + ')', cuerpo_html: cuerpo, insertSql: insertSql } }];",
        ].join("\n"),
      },
      id: `code-esc-${n}`,
      name: "Evaluar Escalamiento",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [2500, 60],
    },
    ifNode(`if-esc-${n}`, "¿Requiere escalamiento?", [cond("c-esc", "$json.nivel", 0, "gt", "number")], [2740, 60]),
    // El escalamiento se REGISTRA en la BD pero NO envía correo (el aviso a
    // la matriz queda en ESCALAMIENTO_LOG; el único correo es el de la propuesta).
    // El nodo de correo no pasa los datos de entrada: referenciar a
    // "Evaluar Escalamiento" por nombre en vez de $json.
    mySqlNode(`db-esc-${n}`, "Registrar Escalamiento (DB)", "={{ $('Evaluar Escalamiento').first().json.insertSql }}", [2980, 60]),
    { parameters: {}, id: `noop-esc-${n}`, name: "Sin Escalamiento", type: "n8n-nodes-base.noOp", typeVersion: 1, position: [2980, 160] },
    {
      parameters: {
        mode: "runOnceForAllItems",
        jsCode: [
          `const items = $('${leerAprobadas}').all().map(function (i) { return i.json; });`,
          "const ids = items.map(function (r) { return Number(r.id); }).filter(function (n2) { return n2; });",
          "const sql = ids.length ? (\"UPDATE PROPUESTAS SET accion='EJECUTADO', fecha_aprobacion=NOW() WHERE id IN (\" + ids.join(',') + \");\") : \"SELECT 1;\";",
          "return [{ json: { marcarSql: sql, ejecutadas: ids.length } }];",
        ].join("\n"),
      },
      id: `code-marcar-${n}`,
      name: "Marcar Ejecutadas",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [3460, 60],
    },
    mySqlNode(`db-marcar-${n}`, "Marcar Ejecutadas (DB)", "={{ $json.marcarSql }}", [3700, 60]),
    // Devuelve el id de la propuesta recién creada (para que el portal sepa
    // cuál aprobar desde el bloque de resultado del dashboard):
    mySqlNode(
      `db-leerprop-${n}`,
      "Leer Propuesta Creada",
      "={{ \"SELECT id FROM PROPUESTAS WHERE run_id='\" + $('Calcular Estado y Umbral').first().json.run_id + \"';\" }}",
      [1300, 860],
    ),
    setNode(`res-ejec-${n}`, "Resumen Ejecutado", [
      { id: "r1", name: "estado", type: "string", value: "EJECUTADO" },
      { id: "r2", name: "ejecutadas", type: "number", value: "={{ $('Marcar Ejecutadas').first().json.ejecutadas }}" },
      { id: "r3", name: "asignado", type: "string", value: "={{ $('" + leerAprobadas + "').first().json.usuario_asignado || '' }}" },
      { id: "r4", name: "mensaje", type: "string", value: "={{ 'Ejecutadas ' + $('Marcar Ejecutadas').first().json.ejecutadas + ' propuesta(s): correo enviado' + ($('" + leerAprobadas + "').first().json.usuario_asignado ? ' a ' + $('" + leerAprobadas + "').first().json.usuario_asignado : '') + ', Remedy y Front registrados (simulado).' }}" },
    ], [3940, 60]),
    setNode(`res-sinap-${n}`, "Resumen Sin Aprobadas", [
      { id: "r1", name: "estado", type: "string", value: "SIN_APROBADAS" },
      { id: "r2", name: "mensaje", type: "string", value: "No hay propuestas aprobadas para este control." },
    ], [1040, 260]),
  ];

  const conn = {};
  const add = (from, outputs) => {
    conn[from] = { main: outputs.map((tos) => tos.map((t) => ({ node: t, type: "main", index: 0 }))) };
  };

  add("Webhook (Front)", [["Parámetros (fechas)"]]);
  add("Probar Manualmente", [["Parámetros (fechas)"]]);
  add("Parámetros (fechas)", [["¿Modo ejecutar?"]]);
  add("¿Modo ejecutar?", [[leerAprobadas], ["Leer Control"]]);
  add("Leer Control", [["Calcular Estado y Umbral"]]);
  add("Calcular Estado y Umbral", [["¿Detener por umbral?"]]);
  // Cadena LINEAL (no paralela): evita que n8n dispare el siguiente nodo
  // antes de que terminen todas las ramas (error "hasn't been executed").
  add("¿Detener por umbral?", [["Enviar Correo Alerta Umbral"], ["Registrar en LOG (Front)"]]);
  add("Enviar Correo Alerta Umbral", [["Registrar Alerta (DB)"]]);
  add("Registrar Alerta (DB)", [["Resumen Umbral"]]);
  add("Registrar en LOG (Front)", [["Guardar Reporte (DB)"]]);
  add("Guardar Reporte (DB)", [["Guardar Propuesta (DB)"]]);
  add("Guardar Propuesta (DB)", [["Leer Propuesta Creada"]]);
  add("Leer Propuesta Creada", [["¿ALERTADO?"]]);
  add("¿ALERTADO?", [["Resumen Pendiente"], ["Resumen Sin Alertas"]]);
  add(leerAprobadas, [["¿Hay aprobadas?"]]);
  add("¿Hay aprobadas?", [["¿ALERTADO? (item)"], ["Resumen Sin Aprobadas"]]);
  add("¿ALERTADO? (item)", [["Preparar Correo"], ["Preparar Front SIM (NO ALERTADO)"]]);
  add("Preparar Correo", [["Enviar Correo"]]);
  add("Enviar Correo", [["Preparar SIMs (ALERTADO)"]]);
  add("Preparar SIMs (ALERTADO)", [["Registrar Front SIM (ALERTADO)"]]);
  add("Registrar Front SIM (ALERTADO)", [["Registrar Remedy SIM"]]);
  add("Registrar Remedy SIM", [["Evaluar Escalamiento"]]);
  add("Preparar Front SIM (NO ALERTADO)", [["Registrar Front SIM (NO ALERTADO)"]]);
  add("Registrar Front SIM (NO ALERTADO)", [["Evaluar Escalamiento"]]);
  add("Evaluar Escalamiento", [["¿Requiere escalamiento?"]]);
  add("¿Requiere escalamiento?", [["Registrar Escalamiento (DB)"], ["Sin Escalamiento"]]);
  add("Registrar Escalamiento (DB)", [["Marcar Ejecutadas"]]);
  add("Sin Escalamiento", [["Marcar Ejecutadas"]]);
  add("Marcar Ejecutadas", [["Marcar Ejecutadas (DB)"]]);
  add("Marcar Ejecutadas (DB)", [["Resumen Ejecutado"]]);

  return {
    id: `FlujoTope${n}Wf001`,
    name: `Control Topes - Tope${n} Flujo Completo (${codigo})`,
    nodes,
    connections: conn,
    settings: { executionOrder: "v1", errorWorkflow: "ErrTopesWF000001" },
    active: false,
    pinData: {},
    tags: [],
  };
}

const workflows = [];
for (let n = 1; n <= 5; n++) {
  const wf = buildWorkflow(n);
  workflows.push(wf);
  const file = join(SALIDA, `Tope${n}-flujo.json`);
  writeFileSync(file, JSON.stringify(wf, null, 2));
  console.log(`   Tope${n}-flujo.json generado (${wf.nodes.length} nodos)`);
}

// ───────────────────────── 2) Importar en el servidor n8n ─────────────────────────
console.log("\n== 2) Importando workflows en C:\\n8n-data ==");
for (let n = 1; n <= 5; n++) {
  const r = run(`n8n.cmd import:workflow --input="${join(SALIDA, `Tope${n}-flujo.json`)}"`);
  console.log(`   Tope${n}: ${r.ok ? "OK" : "FALLO → " + r.out.slice(0, 300)}`);
}

// ───────────────────────── 3) Desactivar viejos, activar nuevos ─────────────────────────
console.log("\n== 3) Desactivando los 6 viejos y activando los 5 nuevos ==");
const viejos = ["F1Tope1Workflow0", "F1Tope2Workflow0", "F1Tope3Workflow0", "F1Tope4Workflow0", "F1Tope5Workflow0", "Fase3Ejecutar001"];
for (const id of viejos) {
  const r = run(`n8n.cmd update:workflow --id=${id} --active=false`);
  console.log(`   off ${id}: ${r.ok ? "OK" : r.out.slice(0, 160)}`);
}
for (let n = 1; n <= 5; n++) {
  const id = `FlujoTope${n}Wf001`;
  let r = run(`n8n.cmd publish:workflow --id=${id}`);
  if (!r.ok) r = run(`n8n.cmd update:workflow --id=${id} --active=true`);
  console.log(`   on  ${id}: ${r.ok ? "activado" : "FALLO → " + r.out.slice(0, 300)}`);
}

// ───────────────────────── 4) Prueba del webhook Tope1 (modo manual) ─────────────────────────
console.log("\n== 4) Prueba del webhook tope1-flujo (modo manual) ==");
try {
  const res = await fetch("http://localhost:5678/webhook/tope1-flujo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: "n8n-portal", params: { aprobacion: "Manual (apruebo después)" } }),
  });
  const text = await res.text().catch(() => "");
  console.log(`   HTTP ${res.status} — ${text.slice(0, 400)}`);
} catch (e) {
  console.log(`   No responde: ${e?.message ?? e}`);
}
