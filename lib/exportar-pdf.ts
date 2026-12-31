import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

/** Columna de una tabla exportada a PDF. */
export interface ColumnaExportPdf {
  header: string;
  /** Alineación de la columna (default izquierda). */
  align?: "left" | "center" | "right";
}

export interface OpcionesExportPdf {
  titulo: string;
  /** Filas "label: valor" que se dibujan debajo del título, arriba de la grilla. */
  info?: { label: string; value: string }[];
  columnas: ColumnaExportPdf[];
  filas: string[][];
  /** Fila final resaltada (p. ej. "Total"). */
  filaTotal?: string[];
  /** Nombre del archivo descargado (debe incluir `.pdf`). */
  nombreArchivo: string;
}

/**
 * Exporta una tabla a PDF con el mismo estilo que los "Exportar" de los CRUD
 * (jsPDF + autoTable): título, cabecera de contexto opcional y grilla con
 * encabezado azul y filas alternadas.
 */
export function exportarTablaPdf({
  titulo,
  info,
  columnas,
  filas,
  filaTotal,
  nombreArchivo,
}: OpcionesExportPdf) {
  const doc = new jsPDF();

  doc.setFontSize(14);
  doc.text(titulo, 14, 16);

  let startY = 22;
  if (info && info.length > 0) {
    autoTable(doc, {
      startY,
      body: info.map((f) => [f.label, f.value]),
      theme: "plain",
      styles: { fontSize: 9, cellPadding: 0.7 },
      columnStyles: {
        0: { textColor: [110, 117, 130], cellWidth: 42 },
        1: { fontStyle: "bold", textColor: [33, 37, 41] },
      },
      margin: { left: 14, right: 14 },
    });
    const ultimo = (
      doc as unknown as { lastAutoTable?: { finalY?: number } }
    ).lastAutoTable;
    startY = (ultimo?.finalY ?? startY) + 5;
  }

  const body = filaTotal ? [...filas, filaTotal] : filas;
  const indiceTotal = filaTotal ? body.length - 1 : -1;

  const columnStyles: Record<string, { halign: "left" | "center" | "right" }> =
    {};
  columnas.forEach((col, i) => {
    if (col.align) columnStyles[i] = { halign: col.align };
  });

  autoTable(doc, {
    startY,
    head: [columnas.map((c) => c.header)],
    body,
    styles: { fontSize: 9, cellPadding: 2 },
    headStyles: { fillColor: [76, 110, 245], textColor: 255, fontSize: 10 },
    alternateRowStyles: { fillColor: [245, 247, 250] },
    columnStyles,
    didParseCell: (data) => {
      if (data.row.index === indiceTotal) {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = [241, 243, 246];
      }
    },
    margin: { left: 14, right: 14 },
  });

  doc.save(nombreArchivo);
}
