// Tipos compartidos de la capa de datos, seguros de importar en el cliente.
// (db.ts importa better-sqlite3 y es solo servidor; este archivo duplica
// el tipo público para no arrastrar la BD al bundle del cliente.)

import type { Role } from "./roles";

export interface PublicUser {
  id: number;
  name: string;
  email: string;
  role: Role;
}
