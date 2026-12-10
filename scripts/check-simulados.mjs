// Muestra los tickets de Remedy y registros Front SIMULADOS (últimos 10),
// y el estado de los escalamientos registrados.

import { execSync } from "node:child_process";

const mysql = "C:/Users/nunezpi/mariadb-portable/mariadb-13.1.2-winx64/bin/mysql.exe";
const q = (sql) =>
  execSync(`"${mysql}" -u root topes_roaming -e "${sql}"`, { encoding: "utf8" });

console.log("== remedy_simulado (tickets simulados) ==");
console.log(q("SELECT id, propuesta_id, control, cantidad, prioridad, generar_remedy, fecha_registro FROM remedy_simulado ORDER BY id DESC LIMIT 10;"));

console.log("== front_simulado (registros Front simulados) ==");
console.log(q("SELECT id, propuesta_id, control, estado, cantidad, fecha_registro FROM front_simulado ORDER BY id DESC LIMIT 10;"));

console.log("== escalamiento_log ==");
console.log(q("SELECT id, nivel, contacto_nombre, total_afectadas, fecha_desde, fecha_hasta FROM escalamiento_log ORDER BY id DESC LIMIT 5;"));
