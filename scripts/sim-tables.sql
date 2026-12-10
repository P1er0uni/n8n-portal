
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

INSERT INTO tmp_tope_no_cbio
  (dn_num,ch_status,ch_validfrom,cs_activ_date,ch_reason,co_id,parameter_id,prm_valid_from,consumo_tope,external_service_package_name,escenario)
SELECT '58412000016','a','2025-08-01 00:00:00','2025-08-01 00:00:00','ALTA',1001,9401,'02/08/2025 00:00:00','Tope1','Plan Prepago 500','TOPE NO PROVISIONADO EN CBIO'
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM tmp_tope_no_cbio WHERE dn_num='58412000016');
INSERT INTO tmp_tope_no_cbio
  (dn_num,ch_status,ch_validfrom,cs_activ_date,ch_reason,co_id,parameter_id,prm_valid_from,consumo_tope,external_service_package_name,escenario)
SELECT '58412000017','a','2025-08-15 00:00:00','2025-08-15 00:00:00','ALTA',1002,9401,'16/08/2025 00:00:00','Tope2','Plan Prepago 1000','TOPE NO PROVISIONADO EN CBIO'
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM tmp_tope_no_cbio WHERE dn_num='58412000017');
