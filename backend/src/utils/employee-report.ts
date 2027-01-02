import ExcelJS from "exceljs";
import type { Pool } from "pg";

import type { Department } from "../types";
import { GUIDED_OPERATIONS } from "./guided-workflow";

export type ReportStatus = "completed" | "uncompleted";

export type EmployeeReportInput = {
  from: string;
  to: string;
  department: Department | "ALL";
  operationId: string; // "all" or UUID
  status: ReportStatus;
};

export type EmployeeReportResult = {
  filename: string;
  contentType: string;
  base64: string;
};

type OperationRow = {
  id: string;
  name: string;
  department: Department;
};

type LotReportRecord = {
  id: string;
  department: Department;
  lot_number: string;
  meter: number;
  quantity: number;
  remarks: string | null;
  is_dump_lot: boolean;
  report_date: Date | string;
  employeeByOperation: Map<string, string>;
  completedSteps: string[];
  foldingStatus: "finished" | "unfinished" | null;
  foldingPcs: number | null;
};

const TITLE_FILL = "0F5B4F";
const HEADER_FILL = "E8F5EF";
const BAND_FILL = "F7FAF8";
const PENDING_FILL = "FFF5E1";
const COMPLETE_FILL = "EAF8EF";

const departmentLabel = (department: Department | "ALL") => {
  if (department === "ALL") return "All sections";
  return department === "PETTICOAT" ? "Petticoat" : "RMG";
};

const statusLabel = (status: ReportStatus) =>
  status === "completed" ? "Completed" : "Uncompleted";

const formatDate = (value: string | Date) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).format(new Date(value));

const safeSheetName = (value: string) =>
  value
    .replace(/[\[\]:*?/\\]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 31) || "Report";

const safeFilename = (value: string) =>
  value
    .replace(/[^a-z0-9_-]/gi, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();

const columnLetter = (column: number) => {
  let index = column;
  let result = "";
  while (index > 0) {
    const remainder = (index - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    index = Math.floor((index - 1) / 26);
  }
  return result;
};

function addReportTitle(worksheet: ExcelJS.Worksheet, title: string, subtitle: string) {
  worksheet.mergeCells("A1:AZ1");
  worksheet.mergeCells("A2:AZ2");
  const titleCell = worksheet.getCell("A1");
  titleCell.value = title;
  titleCell.font = { name: "Georgia", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TITLE_FILL } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  const subtitleCell = worksheet.getCell("A2");
  subtitleCell.value = subtitle;
  subtitleCell.font = { name: "Calibri", size: 10, color: { argb: "FF3D5257" } };
  subtitleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
  subtitleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  worksheet.getRow(1).height = 30;
  worksheet.getRow(2).height = 20;
}

function styleHeaderCell(cell: ExcelJS.Cell) {
  cell.font = { bold: true, color: { argb: "FF1E5B50" }, size: 10 };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
  cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  cell.border = {
    top: { style: "thin", color: { argb: "FFD5E7DE" } },
    bottom: { style: "thin", color: { argb: "FFD5E7DE" } },
    right: { style: "thin", color: { argb: "FFD5E7DE" } },
  };
}

function foldingCounts(row: LotReportRecord): { finished: number; unfinished: number } {
  const total = Number(row.quantity);
  const entered = row.foldingPcs;
  if (entered === null || entered === undefined) {
    return row.foldingStatus === "unfinished"
      ? { finished: 0, unfinished: total }
      : { finished: total, unfinished: 0 };
  }
  return row.foldingStatus === "unfinished"
    ? { finished: Math.max(0, total - entered), unfinished: entered }
    : { finished: entered, unfinished: Math.max(0, total - entered) };
}

async function loadLotReportRows(
  pool: Pool,
  input: EmployeeReportInput,
): Promise<{ operations: OperationRow[]; rows: LotReportRecord[] }> {
  const departmentParam = input.department === "ALL" ? null : input.department;
  const operationsResult = await pool.query<OperationRow>(
    `SELECT id, name, department
     FROM operations
     WHERE department = COALESCE($1, department)
       AND is_active = true
     ORDER BY department, lower(name)`,
    [departmentParam],
  );
  const operations = operationsResult.rows.filter((operation) =>
    input.operationId === "all" ? true : operation.id === input.operationId,
  );
  if (operations.length === 0) {
    return { operations: [], rows: [] };
  }

  const lotsResult = await pool.query<{
    id: string;
    department: Department;
    lot_number: string;
    meter: number;
    quantity: number;
    remarks: string | null;
    is_dump_lot: boolean;
    report_date: Date | string;
  }>(
    `SELECT id, department, lot_number,
            meter::double precision AS meter, quantity, remarks, is_dump_lot,
            COALESCE(completed_at, updated_at) AS report_date
     FROM production_lots
     WHERE status = $1
       AND ($2::text IS NULL OR department = $2)
       AND (
         DATE(COALESCE(completed_at, updated_at) AT TIME ZONE 'Asia/Kolkata')
           BETWEEN $3::date AND $4::date
         OR DATE(created_at AT TIME ZONE 'Asia/Kolkata')
           BETWEEN $3::date AND $4::date
         OR EXISTS (
           SELECT 1 FROM work_entries e
           WHERE e.production_lot_id = production_lots.id
             AND DATE(e.created_at AT TIME ZONE 'Asia/Kolkata')
               BETWEEN $3::date AND $4::date
         )
       )
     ORDER BY report_date DESC, lot_number`,
    [input.status === "completed" ? "completed" : "active", departmentParam, input.from, input.to],
  );

  const records: LotReportRecord[] = lotsResult.rows.map((lot) => ({
    ...lot,
    meter: Number(lot.meter),
    quantity: Number(lot.quantity),
    employeeByOperation: new Map(),
    completedSteps: [],
    foldingStatus: null,
    foldingPcs: null,
  }));
  const recordById = new Map(records.map((record) => [record.id, record]));

  if (records.length > 0) {
    const entriesResult = await pool.query<{
      production_lot_id: string;
      operation_name: string;
      employee_name: string;
      folding_status: "finished" | "unfinished" | null;
      folding_pcs: number | null;
    }>(
      `SELECT DISTINCT ON (w.production_lot_id, lower(o.name))
              w.production_lot_id, o.name AS operation_name, emp.name AS employee_name,
              w.folding_status, w.folding_pcs
       FROM work_entries w
       JOIN operations o ON o.id = w.operation_id
       JOIN employees emp ON emp.id = w.employee_id
       WHERE w.production_lot_id = ANY($1::uuid[])
       ORDER BY w.production_lot_id, lower(o.name), w.created_at ASC`,
      [records.map((record) => record.id)],
    );

    for (const entry of entriesResult.rows) {
      const record = recordById.get(entry.production_lot_id);
      if (!record) continue;
      record.employeeByOperation.set(
        entry.operation_name.trim().toLowerCase(),
        entry.employee_name,
      );
      if (entry.operation_name.trim().toLowerCase() === "folding") {
        record.foldingStatus = entry.folding_status;
        record.foldingPcs =
          entry.folding_pcs === null || entry.folding_pcs === undefined
            ? null
            : Number(entry.folding_pcs);
      }
    }

    for (const record of records) {
      record.completedSteps = GUIDED_OPERATIONS.filter((operation) =>
        record.employeeByOperation.has(operation.toLowerCase()),
      );
    }

  }

  // Standalone work entries (no production lot) are included in Completed reports.
  if (input.status === "completed") {
    const standaloneResult = await pool.query<{
      department: Department;
      lot_no: string;
      first_at: Date | string;
      total_pcs: number;
      operation_name: string;
      employee_name: string;
    }>(
      `SELECT e.department, e.lot_no, MIN(e.created_at) AS first_at,
              SUM(e.quantity)::int AS total_pcs,
              o.name AS operation_name, emp.name AS employee_name
       FROM work_entries e
       JOIN operations o ON o.id = e.operation_id
       JOIN employees emp ON emp.id = e.employee_id
       WHERE e.production_lot_id IS NULL
         AND ($1::text IS NULL OR e.department = $1)
         AND DATE(e.created_at AT TIME ZONE 'Asia/Kolkata')
           BETWEEN $2::date AND $3::date
       GROUP BY e.department, e.lot_no, o.name, emp.name
       ORDER BY first_at DESC, e.lot_no`,
      [departmentParam, input.from, input.to],
    );

    const standaloneByLot = new Map<string, LotReportRecord>();
    for (const entry of standaloneResult.rows) {
      const key = `${entry.department}:${entry.lot_no}`;
      let record = standaloneByLot.get(key);
      if (!record) {
        record = {
          id: `standalone-${key}`,
          department: entry.department,
          lot_number: entry.lot_no,
          meter: 0,
          quantity: Number(entry.total_pcs),
          remarks: null,
          is_dump_lot: false,
          report_date: entry.first_at,
          employeeByOperation: new Map(),
          completedSteps: [],
          foldingStatus: null,
          foldingPcs: null,
        };
        standaloneByLot.set(key, record);
      }
      record.employeeByOperation.set(
        entry.operation_name.trim().toLowerCase(),
        entry.employee_name,
      );
    }
    for (const record of standaloneByLot.values()) {
      record.completedSteps = GUIDED_OPERATIONS.filter((operation) =>
        record.employeeByOperation.has(operation.toLowerCase()),
      );
      records.push(record);
    }
  }

  return { operations, rows: records };
}

function setupLotSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  rows: LotReportRecord[],
  includeFoldingColumns: boolean,
  title: string,
  subtitle: string,
  emptyMessage: string,
) {
  const worksheet = workbook.addWorksheet(safeSheetName(sheetName), {
    views: [{ state: "frozen", ySplit: 4 }],
    pageSetup: { orientation: "landscape", fitToWidth: 1, fitToHeight: 0 },
  });
  worksheet.pageSetup.margins = {
    left: 0.35,
    right: 0.35,
    top: 0.35,
    bottom: 0.35,
    header: 0.2,
    footer: 0.2,
  };

  addReportTitle(worksheet, title, subtitle);

  const headers = [
    "Date",
    "Lot No.",
    "Meter",
    "Pcs",
    "Department",
    "Completed steps",
    ...GUIDED_OPERATIONS,
    ...(includeFoldingColumns ? ["Completed Folding", "Uncompleted Folding"] : []),
    "Remarks",
  ];

  headers.forEach((header, index) => {
    worksheet.getCell(4, index + 1).value = header;
    styleHeaderCell(worksheet.getCell(4, index + 1));
  });

  const widths = [
    15,
    16,
    12,
    10,
    15,
    36,
    ...GUIDED_OPERATIONS.map(() => 18),
    ...(includeFoldingColumns ? [18, 18] : []),
    42,
  ];
  widths.forEach((width, index) => {
    worksheet.getColumn(index + 1).width = width;
  });

  rows.forEach((row, rowIndex) => {
    const excelRow = rowIndex + 5;
    worksheet.getCell(excelRow, 1).value = formatDate(row.report_date);
    worksheet.getCell(excelRow, 2).value = row.lot_number;
    worksheet.getCell(excelRow, 3).value = row.meter;
    worksheet.getCell(excelRow, 4).value = row.quantity;
    worksheet.getCell(excelRow, 5).value = departmentLabel(row.department);
    worksheet.getCell(excelRow, 6).value = row.is_dump_lot
      ? "Dump lot (completed entries recorded under Completed)"
      : row.completedSteps.length
        ? row.completedSteps.join(", ")
        : "Not started";
    worksheet.getCell(excelRow, 6).alignment = { wrapText: true, vertical: "middle" };

    GUIDED_OPERATIONS.forEach((operation, operationIndex) => {
      const employee = row.employeeByOperation.get(operation.toLowerCase());
      const cell = worksheet.getCell(excelRow, 7 + operationIndex);
      cell.value = employee ?? "Pending";
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.font = {
        bold: true,
        size: 10,
        color: { argb: employee ? "FF1D7A4A" : "FF9A6500" },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: employee ? COMPLETE_FILL : PENDING_FILL },
      };
    });

    let column = 7 + GUIDED_OPERATIONS.length;
    if (includeFoldingColumns) {
      const counts = foldingCounts(row);
      [
        { value: counts.finished, fill: COMPLETE_FILL, color: "FF1D7A4A" },
        { value: counts.unfinished, fill: PENDING_FILL, color: "FF9A6500" },
      ].forEach((item) => {
        const cell = worksheet.getCell(excelRow, column);
        cell.value = item.value;
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.font = { bold: true, size: 10, color: { argb: item.color } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: item.fill },
        };
        column += 1;
      });
    }

    worksheet.getCell(excelRow, column).value = row.remarks || "";
    worksheet.getCell(excelRow, column).alignment = { wrapText: true, vertical: "middle" };

    for (let col = 1; col <= headers.length; col += 1) {
      worksheet.getCell(excelRow, col).border = {
        top: { style: "thin", color: { argb: "FFD5E7DE" } },
        bottom: { style: "thin", color: { argb: "FFD5E7DE" } },
        right: { style: "thin", color: { argb: "FFD5E7DE" } },
      };
      if (rowIndex % 2 === 1 && col < 7 + GUIDED_OPERATIONS.length) {
        worksheet.getCell(excelRow, col).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: BAND_FILL },
        };
      }
    }
    worksheet.getRow(excelRow).height = 26;
  });

  if (rows.length === 0) {
    worksheet.getCell("A5").value = emptyMessage;
    worksheet.getCell("A5").font = {
      size: 11,
      italic: true,
      color: { argb: "FF8AAAA0" },
    };
  }

  worksheet.autoFilter = { from: "A4", to: `${columnLetter(headers.length)}4` };
  return worksheet;
}

async function setupDumpSheet(
  workbook: ExcelJS.Workbook,
  pool: Pool,
  input: EmployeeReportInput,
  title: string,
  subtitle: string,
) {
  const departmentParam = input.department === "ALL" ? null : input.department;
  const result = await pool.query<{
    lot_number: string;
    quantity: number;
    report_date: Date | string;
    completed: number | string;
    employees: string | null;
  }>(
    `SELECT p.lot_number, p.quantity,
            COALESCE(p.updated_at, p.created_at) AS report_date,
            COALESCE(SUM(CASE WHEN lower(o.name) = 'completed' THEN w.quantity ELSE 0 END), 0)::int AS completed,
            string_agg(DISTINCT emp.name, ', ') FILTER (WHERE lower(o.name) = 'completed') AS employees
     FROM production_lots p
     LEFT JOIN work_entries w ON w.production_lot_id = p.id
     LEFT JOIN operations o ON o.id = w.operation_id
     LEFT JOIN employees emp ON emp.id = w.employee_id
     WHERE p.is_dump_lot = true
       AND ($1::text IS NULL OR p.department = $1)
       AND (
         DATE(COALESCE(p.updated_at, p.created_at) AT TIME ZONE 'Asia/Kolkata')
           BETWEEN $2::date AND $3::date
         OR EXISTS (
           SELECT 1 FROM work_entries e
           WHERE e.production_lot_id = p.id
             AND DATE(e.created_at AT TIME ZONE 'Asia/Kolkata')
               BETWEEN $2::date AND $3::date
         )
         OR EXISTS (
           SELECT 1 FROM dump_lot_contributions c
           WHERE c.dump_lot_id = p.id
             AND DATE(c.updated_at AT TIME ZONE 'Asia/Kolkata')
               BETWEEN $2::date AND $3::date
         )
       )
     GROUP BY p.id
     ORDER BY p.lot_number::bigint ASC`,
    [departmentParam, input.from, input.to],
  );

  const worksheet = workbook.addWorksheet("Dump", {
    views: [{ state: "frozen", ySplit: 4 }],
    pageSetup: { orientation: "landscape", fitToWidth: 1, fitToHeight: 0 },
  });
  addReportTitle(worksheet, `${title} · Dump`, subtitle);

  const headers = [
    "Date",
    "Thousand dump no",
    "Range",
    "Employee name",
    "Completed",
    "Uncompleted",
  ];
  headers.forEach((header, index) => {
    worksheet.getCell(4, index + 1).value = header;
    styleHeaderCell(worksheet.getCell(4, index + 1));
  });
  [15, 22, 20, 36, 16, 16].forEach((width, index) => {
    worksheet.getColumn(index + 1).width = width;
  });

  result.rows.forEach((row, index) => {
    const excelRow = index + 5;
    const base = Number(row.lot_number);
    const completed = Number(row.completed);
    const uncompleted = Math.max(0, Number(row.quantity) - completed);
    const values = [
      formatDate(row.report_date),
      row.lot_number,
      `${base + 1}–${base + 999}`,
      row.employees || "—",
      completed,
      uncompleted,
    ];
    values.forEach((value, colIndex) => {
      const cell = worksheet.getCell(excelRow, colIndex + 1);
      cell.value = value;
      cell.alignment = { vertical: "middle", horizontal: colIndex >= 4 ? "center" : "left", wrapText: true };
      if (colIndex === 4 || colIndex === 5) {
        cell.font = {
          bold: true,
          size: 10,
          color: { argb: colIndex === 4 ? "FF1D7A4A" : "FF9A6500" },
        };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: colIndex === 4 ? COMPLETE_FILL : PENDING_FILL },
        };
      }
    });
    for (let col = 1; col <= headers.length; col += 1) {
      worksheet.getCell(excelRow, col).border = {
        top: { style: "thin", color: { argb: "FFD5E7DE" } },
        bottom: { style: "thin", color: { argb: "FFD5E7DE" } },
        right: { style: "thin", color: { argb: "FFD5E7DE" } },
      };
      if (index % 2 === 1 && col <= 4) {
        worksheet.getCell(excelRow, col).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: BAND_FILL },
        };
      }
    }
    worksheet.getRow(excelRow).height = 24;
  });

  if (result.rows.length === 0) {
    worksheet.getCell("A5").value = "No dump lots for the selected dates and filters.";
    worksheet.getCell("A5").font = {
      size: 11,
      italic: true,
      color: { argb: "FF8AAAA0" },
    };
  }

  worksheet.autoFilter = { from: "A4", to: `${columnLetter(headers.length)}4` };
  return worksheet;
}

export async function buildEmployeeReport(
  pool: Pool,
  input: EmployeeReportInput,
): Promise<EmployeeReportResult> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Silai Saathi";
  workbook.created = new Date();
  workbook.modified = new Date();

  const { operations, rows } = await loadLotReportRows(pool, input);
  if (operations.length === 0) {
    return {
      filename: "silai_saathi_report.xlsx",
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      base64: "",
    };
  }

  const department = departmentLabel(input.department);
  const status = statusLabel(input.status);
  const fromLabel = formatDate(input.from);
  const toLabel = formatDate(input.to);
  const title = `${department} — ${status} Report`;
  const subtitle = `${fromLabel} to ${toLabel} · ${status} production lots · Generated by Silai Saathi`;

  setupLotSheet(
    workbook,
    input.status === "completed" ? "Completed Lots" : "Uncompleted Lots",
    rows,
    input.status === "completed",
    title,
    subtitle,
    `No ${input.status} lots for the selected dates and filters.`,
  );

  const output = await workbook.xlsx.writeBuffer();
  const buffer =
    Buffer.isBuffer(output)
      ? output
      : output instanceof Uint8Array
        ? Buffer.from(output)
        : Buffer.from(output as unknown as ArrayBuffer);

  const operationPart = input.operationId === "all" ? "all" : "operation";
  const departmentPart =
    department === "All sections" ? "all" : safeFilename(department);
  const filename = `${safeFilename(
    `silai_saathi_${departmentPart}_${status}_${fromLabel}_to_${toLabel}_${operationPart}`,
  )}.xlsx`;

  return {
    filename,
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    base64: buffer.toString("base64"),
  };
}

export async function buildDumpReport(
  pool: Pool,
  input: Pick<EmployeeReportInput, "from" | "to" | "department">,
): Promise<EmployeeReportResult> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Silai Saathi";
  workbook.created = new Date();
  workbook.modified = new Date();

  const department = departmentLabel(input.department);
  const fromLabel = formatDate(input.from);
  const toLabel = formatDate(input.to);
  const fullInput: EmployeeReportInput = {
    ...input,
    operationId: "all",
    status: "uncompleted",
  };
  await setupDumpSheet(
    workbook,
    pool,
    fullInput,
    `${department} — Dump Report`,
    `${fromLabel} to ${toLabel} · thousand-series dump lots · Generated by Silai Saathi`,
  );

  const output = await workbook.xlsx.writeBuffer();
  const buffer =
    Buffer.isBuffer(output)
      ? output
      : output instanceof Uint8Array
        ? Buffer.from(output)
        : Buffer.from(output as unknown as ArrayBuffer);
  const departmentPart =
    department === "All sections" ? "all" : safeFilename(department);
  return {
    filename: `${safeFilename(`silai_saathi_${departmentPart}_dump_${fromLabel}_to_${toLabel}`)}.xlsx`,
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    base64: buffer.toString("base64"),
  };
}
