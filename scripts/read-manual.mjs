// Extrae el texto del manual de ejecución de los controles DDS000176-180
// para revisar la lógica oficial (correos, escalamiento, etc.).
// pdf-parse v2: clase PDFParse con método getText().

import { readFileSync, writeFileSync } from "node:fs";
import { PDFParse } from "pdf-parse";

const PDF = "C:/Users/nunezpi/Downloads/Control DDS000176 AL DDS000180 - MANUAL DE EJECUCION.pdf";

const parser = new PDFParse({ data: new Uint8Array(readFileSync(PDF)) });
try {
  const result = await parser.getText();
  const text = result.text ?? "";
  writeFileSync("scripts/manual-texto.txt", text);
  console.log(`Páginas: ${result.pages?.length ?? "?"}`);
  console.log(`Caracteres extraídos: ${text.length}`);
  console.log("Texto completo guardado en scripts/manual-texto.txt");
} finally {
  await parser.destroy();
}
