import PDFDocument from "pdfkit";

import type { GrnReportRow } from "../types";

const MARGIN = 24;
const PAGE_BOTTOM = 530;
const HEADER_Y = 78;
const ROW_HEIGHT = 16;

const COLUMNS = [
  { label: "SL NO.", x: 24, width: 30 },
  { label: "GRN NO.", x: 54, width: 100 },
  { label: "DATE", x: 154, width: 62 },
  { label: "LR NO.", x: 216, width: 92 },
  { label: "TRANSPORT NAME", x: 308, width: 100 },
  { label: "BALE NO.", x: 408, width: 56 },
  { label: "ITEM NAME", x: 464, width: 90 },
  { label: "ITEM CODE", x: 554, width: 62 },
  { label: "SHADE NO.", x: 616, width: 52 },
  { label: "QUANTITY", x: 668, width: 66 },
  { label: "UNIT", x: 734, width: 72 },
] as const;

function formatDate(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  return `${String(day || 0).padStart(2, "0")}/${String(month || 0).padStart(2, "0")}/${year || 0}`;
}

function formatQuantity(value: number): string {
  return Number(value.toFixed(4)).toString();
}

function drawColumnHeader(doc: PDFKit.PDFDocument, y: number): number {
  doc.save();
  doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(7.5);
  doc.rect(MARGIN, y - 3, 842 - MARGIN * 2, 18).fill("#0F5B4F");
  for (const column of COLUMNS) {
    doc.text(column.label, column.x + 2, y + 1, { width: column.width - 4 });
  }
  doc.restore();
  return y + 20;
}

function drawPageHeader(
  doc: PDFKit.PDFDocument,
  subtitle: string,
  continued: boolean,
): number {
  doc
    .fillColor("#102A2E")
    .font("Helvetica-Bold")
    .fontSize(14)
    .text(`GRN Report${continued ? " (continued)" : ""}`, MARGIN, MARGIN, { width: 794 });
  doc
    .fillColor("#3D5257")
    .font("Helvetica")
    .fontSize(8)
    .text(subtitle, MARGIN, MARGIN + 20, { width: 794 });
  doc
    .moveTo(MARGIN, HEADER_Y - 8)
    .lineTo(842 - MARGIN, HEADER_Y - 8)
    .lineWidth(0.6)
    .strokeColor("#E2EBE7")
    .stroke();
  return drawColumnHeader(doc, HEADER_Y);
}

export async function buildGrnReportPdf(
  rows: GrnReportRow[],
  filters: {
    grnNo?: string;
    from?: string;
    to?: string;
    item?: string;
    itemCode?: string;
    baleNo?: string;
  },
): Promise<{ filename: string; contentType: string; base64: string }> {
  const subtitleParts = [
    `Generated ${formatDate(new Date().toISOString().slice(0, 10))}`,
    filters.from || filters.to ? `Date ${filters.from || "…"} to ${filters.to || "…"}` : "",
    filters.grnNo ? `GRN No. ${filters.grnNo}` : "",
    filters.item ? `Item ${filters.item}` : "",
    filters.itemCode ? `Item Code ${filters.itemCode}` : "",
    filters.baleNo ? `Bale No. ${filters.baleNo}` : "",
    "Cancelled GRNs excluded",
  ].filter(Boolean);

  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: MARGIN,
    info: { Title: "GRN Report", Author: "Silai Saathi" },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  let y = drawPageHeader(doc, subtitleParts.join(" · "), false);

  for (let index = 0; index < rows.length; index += 1) {
    if (y + ROW_HEIGHT > PAGE_BOTTOM) {
      doc.addPage();
      y = drawPageHeader(doc, subtitleParts.join(" · "), true);
    }

    const row = rows[index];
    const values = [
      String(row.slNo),
      row.grnNo,
      formatDate(row.grnDate),
      row.lrNo,
      row.transportName,
      row.baleNo,
      row.itemName,
      row.itemCode,
      row.shadeNo,
      formatQuantity(row.quantity),
      row.unit,
    ];

    doc.save();
    if (index % 2 === 1) {
      doc.rect(MARGIN, y - 2, 842 - MARGIN * 2, ROW_HEIGHT).fill("#F7FAF8");
    }
    doc.fillColor("#102A2E").font("Helvetica").fontSize(7.5);
    COLUMNS.forEach((column, colIndex) => {
      doc.text(values[colIndex], column.x + 2, y + 1, {
        width: column.width - 4,
        height: ROW_HEIGHT - 3,
        ellipsis: true,
      });
    });
    doc.restore();
    y += ROW_HEIGHT;
  }

  const totals = new Map<string, number>();
  for (const row of rows) {
    totals.set(row.unit, (totals.get(row.unit) ?? 0) + row.quantity);
  }

  if (y + 34 > PAGE_BOTTOM) {
    doc.addPage();
    y = drawPageHeader(doc, subtitleParts.join(" · "), true);
  }
  y += 10;
  doc.save();
  doc.fillColor("#0F5B4F").font("Helvetica-Bold").fontSize(9.5);
  doc.text("Totals by unit (excluding cancelled GRNs)", MARGIN, y, { width: 794 });
  y += 15;
  doc.font("Helvetica").fontSize(8.5).fillColor("#102A2E");
  if (totals.size === 0) {
    doc.text("No GRN rows matched the selected filters.", MARGIN, y, { width: 794 });
  } else {
    for (const [unit, quantity] of totals.entries()) {
      doc.text(`${unit}: ${formatQuantity(quantity)}`, MARGIN, y, { width: 794 });
      y += 13;
    }
  }
  doc.restore();

  doc.end();
  const buffer = await finished;
  const dateLabel = new Date().toISOString().slice(0, 10);
  return {
    filename: `silai_saathi_grn_report_${dateLabel}.pdf`,
    contentType: "application/pdf",
    base64: buffer.toString("base64"),
  };
}
