import PDFDocument from "pdfkit";

import type { GssReportRow } from "../types";

const MARGIN = 24;
const PAGE_BOTTOM = 530;
const HEADER_Y = 78;
const ROW_HEIGHT = 16;

const COLUMNS = [
  { label: "SL NO.", x: 24, width: 46 },
  { label: "GSS NO.", x: 70, width: 150 },
  { label: "DATE", x: 220, width: 80 },
  { label: "LOT NO.", x: 300, width: 100 },
  { label: "ITEM CODE", x: 400, width: 130 },
  { label: "SHADE NO.", x: 530, width: 110 },
  { label: "METER", x: 640, width: 178 },
] as const;

function formatDate(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  return `${String(day || 0).padStart(2, "0")}/${String(month || 0).padStart(2, "0")}/${year || 0}`;
}

function formatMeters(value: number): string {
  return Number(value.toFixed(4)).toString();
}

function drawColumnHeader(doc: PDFKit.PDFDocument, y: number): number {
  doc.save();
  doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(8);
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
    .text(`GSS Report${continued ? " (continued)" : ""}`, MARGIN, MARGIN, { width: 794 });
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

export async function buildGssReportPdf(
  rows: GssReportRow[],
  filters: { from?: string; to?: string },
): Promise<{ filename: string; contentType: string; base64: string }> {
  const subtitleParts = [
    `From ${filters.from || "start"} to ${filters.to || "today"}`,
    "Arranged by GSS No., then Lot No.",
    "Cancelled GSS excluded",
  ];

  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: MARGIN,
    info: { Title: "GSS Report", Author: "Silai Saathi" },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  let y = drawPageHeader(doc, subtitleParts.join(" · "), false);
  let totalMeters = 0;

  for (let index = 0; index < rows.length; index += 1) {
    if (y + ROW_HEIGHT > PAGE_BOTTOM) {
      doc.addPage();
      y = drawPageHeader(doc, subtitleParts.join(" · "), true);
    }
    const row = rows[index];
    totalMeters += row.meter;
    const values = [
      String(row.slNo),
      row.gssNo,
      formatDate(row.gssDate),
      row.lotNumber,
      row.itemCode,
      row.shadeNo,
      formatMeters(row.meter),
    ];

    doc.save();
    if (index % 2 === 1) {
      doc.rect(MARGIN, y - 2, 842 - MARGIN * 2, ROW_HEIGHT).fill("#F7FAF8");
    }
    doc.fillColor("#102A2E").font("Helvetica").fontSize(8);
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

  if (y + 34 > PAGE_BOTTOM) {
    doc.addPage();
    y = drawPageHeader(doc, subtitleParts.join(" · "), true);
  }
  y += 10;
  doc.save();
  doc.fillColor("#0F5B4F").font("Helvetica-Bold").fontSize(10);
  doc.text(`Total meters (excluding cancelled GSS): ${formatMeters(totalMeters)}`, MARGIN, y, {
    width: 794,
  });
  doc.restore();

  doc.end();
  const buffer = await finished;
  return {
    filename: `silai_saathi_gss_report_${filters.from || "all"}_to_${filters.to || "today"}.pdf`,
    contentType: "application/pdf",
    base64: buffer.toString("base64"),
  };
}
