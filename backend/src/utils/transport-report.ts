import { pool } from "../db";
import type { Department } from "../types";
import type { TransportPdfRow } from "./transport-pdf";

export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export async function loadTransportReportRows(date: string): Promise<{
  claimed: TransportPdfRow[];
  unclaimed: TransportPdfRow[];
}> {
  const result = await pool.query<{
    sl_no: number;
    lr_no: string;
    transport_name: string;
    serial_id: number;
    sheet_date: Date | string;
    manager_name: string;
    department: Department;
    nag_no: number;
    bale_nos: string[];
  }>(
    `SELECT e.sl_no, e.lr_no, t.name AS transport_name, s.serial_id, s.sheet_date,
            u.name AS manager_name, s.department, e.nag_no, e.bale_nos
     FROM public.transport_entries e
     JOIN public.transport_sheets s ON s.id = e.sheet_id
     JOIN public.transport_names t ON t.id = s.transport_name_id
     JOIN public.staff_users u ON u.id = s.manager_id
     WHERE s.sheet_date = $1::date
     ORDER BY s.serial_id ASC, e.sl_no ASC`,
    [date],
  );

  const claimed: TransportPdfRow[] = [];
  const unclaimed: TransportPdfRow[] = [];
  for (const row of result.rows) {
    const baleNos = (Array.isArray(row.bale_nos) ? row.bale_nos : []).map((value) =>
      value === null ? "" : String(value),
    );
    const filled = baleNos.filter((value) => value !== "").length;
    const item: TransportPdfRow = {
      slNo: Number(row.sl_no),
      lrNo: String(row.lr_no).trim(),
      transportName: row.transport_name,
      sheetSerialId: Number(row.serial_id),
      sheetDate: String(row.sheet_date).slice(0, 10),
      managerName: row.manager_name,
      department: row.department,
      nagNo: Number(row.nag_no),
      baleNos,
    };
    if (filled === Number(row.nag_no)) claimed.push(item);
    else unclaimed.push(item);
  }
  return { claimed, unclaimed };
}
