import PDFDocument from "pdfkit";

import type { TransportReportRow } from "../types";

export type TransportPdfRow = TransportReportRow & {
  nagNo: number;
  baleNos: string[];
};

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const MARGIN = 32;
const PAGE_BOTTOM = 555;
const COL_SL = 36;
const COL_LR = 68;
const COL_TRANSPORT = 205;
const COL_START_DATE = 340;
const COL_END_DATE = 395;
const COL_BALES = 450;
const BOX_WIDTH = 30;
const BOX_HEIGHT = 16;
const BOX_GAP = 2;
const BOXES_PER_LINE = 11;

function formatDate(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  const monthName = MONTHS[(month || 1) - 1] ?? "";
  return `${day} ${monthName} ${year}`;
}

function drawColumnHeader(doc: PDFKit.PDFDocument, y: number): number {
  doc.save();
  doc.fillColor("#102A2E").font("Helvetica-Bold").fontSize(8.5);
  doc.text("SL", COL_SL, y, { width: 28 });
  doc.text("LR No.", COL_LR, y, { width: 125 });
  doc.text("Transport name", COL_TRANSPORT, y, { width: 130 });
  doc.text("Starting date", COL_START_DATE, y, { width: 54 });
  doc.text("Ending date", COL_END_DATE, y, { width: 54 });
  doc.text("Bale Nos.", COL_BALES, y, { width: 350 });
  doc.restore();
  return y + 18;
}

function drawRow(doc: PDFKit.PDFDocument, row: TransportPdfRow, y: number): number {
  const baleValues = row.baleNos.slice(0, row.nagNo);
  const boxLines = Math.max(1, Math.ceil(baleValues.length / BOXES_PER_LINE));
  const rowHeight = Math.max(22, boxLines * (BOX_HEIGHT + BOX_GAP) + 6);

  if (y + rowHeight > PAGE_BOTTOM) {
    doc.addPage();
    doc
      .fillColor("#102A2E")
      .font("Helvetica-Bold")
      .fontSize(10)
      .text("Transport Report (continued)", MARGIN, MARGIN, { width: 700 });
    y = drawColumnHeader(doc, MARGIN + 22);
  }

  doc.save();
  doc.fillColor("#102A2E");
  doc.font("Helvetica").fontSize(9).text(String(row.slNo), COL_SL, y + 2, { width: 28 });
  doc
    .font("Helvetica-Bold")
    .fontSize(10.5)
    .text(row.lrNo, COL_LR, y + 1, { width: 130 });
  doc.font("Helvetica").fontSize(9).text(row.transportName, COL_TRANSPORT, y + 2, {
    width: 130,
    height: rowHeight - 4,
    ellipsis: true,
  });
  // Blank area under "Starting date" and "Ending date" is intentionally left
  // empty for a person to fill in by hand after printing.
  doc.restore();

  doc.save();
  doc.lineWidth(0.6).strokeColor("#000000");
  baleValues.forEach((value, index) => {
    const line = Math.floor(index / BOXES_PER_LINE);
    const column = index % BOXES_PER_LINE;
    const boxX = COL_BALES + column * (BOX_WIDTH + BOX_GAP);
    const boxY = y + line * (BOX_HEIGHT + BOX_GAP);
    doc.rect(boxX, boxY, BOX_WIDTH, BOX_HEIGHT).stroke();
    if (value) {
      doc
        .fillColor("#102A2E")
        .font("Helvetica")
        .fontSize(7.5)
        .text(value, boxX, boxY + 4, { width: BOX_WIDTH, align: "center" });
    }
  });
  doc.restore();

  return y + rowHeight;
}

export async function buildTransportReportPdf(
  date: string,
  claimed: TransportPdfRow[],
  unclaimed: TransportPdfRow[],
): Promise<{ filename: string; contentType: string; base64: string }> {
  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: MARGIN,
    info: { Title: `Transport Report ${date}`, Author: "Silai Saathi" },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  doc
    .fillColor("#102A2E")
    .font("Helvetica-Bold")
    .fontSize(15)
    .text(`Transport Report — ${formatDate(date)}`, MARGIN, MARGIN, { width: 760 });
  doc
    .fillColor("#3D5257")
    .font("Helvetica")
    .fontSize(8.5)
    .text(
      `Claimed: ${claimed.length} entry(s)    ·    Unclaimed: ${unclaimed.length} entry(s)`,
      MARGIN,
      MARGIN + 22,
      { width: 760 },
    );

  let y = MARGIN + 44;

  const drawSection = (title: string, rows: TransportPdfRow[]) => {
    doc
      .fillColor("#102A2E")
      .font("Helvetica-Bold")
      .fontSize(11)
      .text(`${title} (${rows.length})`, MARGIN, y, { width: 760 });
    y += 18;
    y = drawColumnHeader(doc, y);
    if (rows.length === 0) {
      doc.fillColor("#6F8085").font("Helvetica").fontSize(9).text("None.", MARGIN, y);
      y += 18;
    } else {
      for (const row of rows) y = drawRow(doc, row, y);
    }
    y += 12;
  };

  drawSection("Claimed", claimed);
  if (y + 60 > PAGE_BOTTOM) {
    doc.addPage();
    y = MARGIN + 10;
  }
  drawSection("Unclaimed", unclaimed);

  doc.end();
  const buffer = await finished;
  return {
    filename: `transport_report_${date.replace(/-/g, "_")}.pdf`,
    contentType: "application/pdf",
    base64: buffer.toString("base64"),
  };
}
