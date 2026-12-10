// Verifica que la prueba del webhook dejó datos en topes_roaming:
// filas nuevas en PROPUESTAS y CONTROL_EJECUCION_LOG.

import { execSync } from "node:child_process";

const mysql = "C:/Users/nunezpi/mariadb-portable/mariadb-13.1.2-winx64/bin/mysql.exe";
const q = (sql) =>
  execSync(`"${mysql}" -u root topes_roaming -e "${sql}"`, { encoding: "utf8" });

console.log("== PROPUESTAS (ultimas 5) ==");
console.log(q("SELECT run_id, control, cantidad, estado_sistema, accion, fecha_registro FROM propuestas ORDER BY id DESC LIMIT 5;"));

console.log("== CONTROL_EJECUCION_LOG (ultimas 5) ==");
console.log(q("SELECT control, cantidad, estado, fecha_ejecucion FROM control_ejecucion_log ORDER BY id DESC LIMIT 5;"));
