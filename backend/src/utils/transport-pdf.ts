import PDFDocument from "pdfkit";

import type { TransportReportRow } from "../types";

export type TransportPdfRow = TransportReportRow & {
  nagNo: number;
  baleNos: string[];
  sheetDate: string;
};

export type TransportSection = "claimed" | "unclaimed";

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const MARGIN = 28;
const PAGE_BOTTOM = 555;
const HEADER_Y = 84;
const BALE_ROW_HEIGHT = 15;

// Column order follows the factory register:
// SL No. | Date (auto) | Transport name | LR No. | Starting date (blank) |
// NAG | Ending date (blank) | Bale No. (vertical, bordered cells) | Bales completed
const COL_SL = 28;
const COL_DATE = 56;
const COL_TRANSPORT = 132;
const COL_LR = 230;
const COL_START_DATE = 352;
const COL_NAG = 418;
const COL_END_DATE = 454;
const COL_BALE = 520;
const COL_COMPLETED = 596;
const BALE_COL_WIDTH = 64;

function formatDate(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  const dd = String(day || 0).padStart(2, "0");
  const mm = String(month || 0).padStart(2, "0");
  return `${dd}/${mm}/${year}`;
}

function formatDateLong(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  return `${day || 0} ${MONTHS[(month || 1) - 1] ?? ""} ${year}`;
}

function drawColumnHeader(doc: PDFKit.PDFDocument, y: number): number {
  doc.save();
  doc.fillColor("#102A2E").font("Helvetica-Bold").fontSize(8);
  doc.text("SL NO.", COL_SL, y, { width: 26 });
  doc.text("DATE", COL_DATE, y, { width: 72 });
  doc.text("TRANSPORT NAME", COL_TRANSPORT, y, { width: 96 });
  doc.text("LR NO.", COL_LR, y, { width: 120 });
  doc.text("STARTING DATE", COL_START_DATE, y, { width: 64 });
  doc.text("NAG", COL_NAG, y, { width: 34 });
  doc.text("ENDING DATE", COL_END_DATE, y, { width: 64 });
  doc.text("BALE NO.", COL_BALE, y, { width: BALE_COL_WIDTH });
  doc.text("BALES COMPLETED", COL_COMPLETED, y, { width: 120 });
  doc.restore();
  return y + 16;
}

function drawPageHeader(doc: PDFKit.PDFDocument, section: TransportSection, date: string, continued: boolean) {
  doc
    .fillColor("#102A2E")
    .font("Helvetica-Bold")
    .fontSize(14)
    .text(
      `Transport Report — ${section === "claimed" ? "Claimed" : "Unclaimed"} — ${formatDateLong(date)}${continued ? " (continued)" : ""}`,
      MARGIN,
      MARGIN,
      { width: 780 },
    );
  doc
    .fillColor("#3D5257")
    .font("Helvetica")
    .fontSize(8)
    .text(
      "Starting date and ending date are left blank for handwritten entry after printing. Only Bale No. cells are bordered.",
      MARGIN,
      MARGIN + 20,
      { width: 780 },
    );
  return drawColumnHeader(doc, HEADER_Y);
}

function drawRowColumns(
  doc: PDFKit.PDFDocument,
  row: TransportPdfRow,
  completed: number,
  y: number,
  rowHeight: number,
) {
  doc.save();
  doc.fillColor("#102A2E");
  doc.font("Helvetica").fontSize(9).text(String(row.slNo), COL_SL, y + 2, { width: 26 });
  doc.font("Helvetica").fontSize(8.5).text(formatDate(row.sheetDate), COL_DATE, y + 1, { width: 72 });
  doc.font("Helvetica").fontSize(9).text(row.transportName, COL_TRANSPORT, y + 2, {
    width: 96,
    height: Math.min(rowHeight, 60),
    ellipsis: true,
  });
  doc.font("Helvetica-Bold").fontSize(10).text(row.lrNo, COL_LR, y + 1, { width: 120 });
  // Starting date (COL_START_DATE) and Ending date (COL_END_DATE) stay blank.
  doc.font("Helvetica-Bold").fontSize(9).text(String(row.nagNo), COL_NAG, y + 2, { width: 34 });
  doc
    .font("Helvetica-Bold")
    .fontSize(9)
    .text(`${completed} / ${row.nagNo}`, COL_COMPLETED, y + 2, { width: 100 });
  doc
    .fillColor("#6F8085")
    .font("Helvetica")
    .fontSize(7.5)
    .text(`Sheet #${row.sheetSerialId}`, COL_DATE, y + 15, { width: 72 });
  doc.restore();
}

function drawRow(
  doc: PDFKit.PDFDocument,
  row: TransportPdfRow,
  section: TransportSection,
  date: string,
  y: number,
): number {
  const baleValues = row.baleNos.slice(0, row.nagNo);
  const completed = baleValues.filter((value) => value !== "").length;
  let currentY = y;
  let index = 0;
  let firstSlice = true;

  do {
    const available = PAGE_BOTTOM - currentY - 6;
    const maxBoxes = Math.max(1, Math.floor(available / BALE_ROW_HEIGHT));
    const slice = baleValues.slice(index, index + maxBoxes);
    const sliceHeight = Math.max(firstSlice ? 30 : 0, slice.length * BALE_ROW_HEIGHT + 4);

    if (firstSlice && slice.length === 0 && currentY + 30 > PAGE_BOTTOM) {
      doc.addPage();
      currentY = drawPageHeader(doc, section, date, true);
      continue;
    }

    if (firstSlice) {
      drawRowColumns(doc, row, completed, currentY, sliceHeight);
      firstSlice = false;
    } else {
      doc.save();
      doc.fillColor("#6F8085").font("Helvetica").fontSize(8);
      doc.text(`LR ${row.lrNo} (bale numbers continued)`, COL_LR, currentY, { width: 200 });
      doc.restore();
    }

    doc.save();
    doc.lineWidth(0.6).strokeColor("#000000");
    slice.forEach((value, offset) => {
      const boxY = currentY + offset * BALE_ROW_HEIGHT;
      doc.rect(COL_BALE, boxY, BALE_COL_WIDTH, BALE_ROW_HEIGHT).stroke();
      if (value) {
        doc
          .fillColor("#102A2E")
          .font("Helvetica")
          .fontSize(8.5)
          .text(value, COL_BALE + 2, boxY + 3, {
            width: BALE_COL_WIDTH - 4,
            align: "center",
          });
      }
    });
    doc.restore();

    currentY += sliceHeight;
    index += slice.length;
    if (index < baleValues.length) {
      doc.addPage();
      currentY = drawPageHeader(doc, section, date, true);
    }
  } while (index < baleValues.length);

  return currentY + 4;
}

export async function buildTransportReportPdf(
  date: string,
  section: TransportSection,
  rows: TransportPdfRow[],
): Promise<{ filename: string; contentType: string; base64: string }> {
  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: MARGIN,
    info: { Title: `Transport Report (${section}) ${date}`, Author: "Silai Saathi" },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  let y = drawPageHeader(doc, section, date, false);
  for (const row of rows) y = drawRow(doc, row, section, date, y);
  if (rows.length === 0) {
    doc.fillColor("#6F8085").font("Helvetica").fontSize(9).text("No entries.", MARGIN, y + 2);
  }

  doc.end();
  const buffer = await finished;
  return {
    filename: `transport_${section}_${date.replace(/-/g, "_")}.pdf`,
    contentType: "application/pdf",
    base64: buffer.toString("base64"),
  };
}
