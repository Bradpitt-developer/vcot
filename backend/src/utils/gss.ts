import type { Pool, PoolClient } from "pg";

import type {
  Gss,
  GssDetail,
  GssEntry,
  GssEntryRow,
  GssLotSeries,
  GssLotSeriesRow,
  GssMeterOption,
  GssRow,
  GssSettings,
  GssSettingsRow,
  ManagerAssignment,
  Timestamp,
} from "../types";
import { kolkataDateKey, kolkataMonthKey } from "./grn";

type Db = Pool | PoolClient;

export const GSS_ACCESS_STEP = "GSS";
export const GSS_SERIES_CAPACITY = 999; // base+1 through base+999

export class GssValidationError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function hasGssAccess(assignments: ManagerAssignment[]): boolean {
  return assignments.some(
    (assignment) => assignment.workStep.trim().toLowerCase() === "gss",
  );
}

export const GSS_SELECT = `
  SELECT g.id, g.serial_no, g.gss_no, g.financial_year,
         to_char(g.gss_date, 'YYYY-MM-DD') AS gss_date,
         g.department, g.manager_id, s.name AS manager_name,
         g.status, g.edit_reason, g.cancel_reason, g.cancelled_at,
         g.created_at, g.updated_at,
         (SELECT count(*)::int FROM public.gss_rows r WHERE r.gss_id = g.id AND r.cancelled = false) AS row_count,
         (SELECT COALESCE(sum(r.meter), 0) FROM public.gss_rows r WHERE r.gss_id = g.id AND r.cancelled = false) AS total_meters
  FROM public.gss g
  JOIN public.staff_users s ON s.id = g.manager_id
`;

export const GSS_ENTRY_SELECT = `
  SELECT r.id, r.gss_id, r.grn_shade_id, r.grn_no, r.bale_no,
         r.item_code, r.shade_no, r.meter, r.lot_number, r.series_id, r.cancelled
  FROM public.gss_rows r
`;

export const GSS_SETTINGS_SELECT = `
  SELECT gs.financial_year, gs.valid_until_month, gs.updated_at,
         u.name AS updated_by_name
  FROM public.gss_settings gs
  LEFT JOIN public.staff_users u ON u.id = gs.updated_by
  WHERE gs.id = true
`;

export const GSS_SERIES_SELECT = `
  SELECT s.id, s.base_number, s.is_active, s.created_at, s.updated_at,
         (SELECT count(*)::int FROM public.gss_lot_allocations a WHERE a.series_id = s.id) AS allocated_count
  FROM public.gss_lot_series s
`;

function toIso(value: Timestamp): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toNullableIso(value: Timestamp | null): string | null {
  return value === null ? null : toIso(value);
}

function toDateKey(value: Timestamp | string): string {
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return new Date(value).toISOString().slice(0, 10);
}

export function toGssSettings(row: GssSettingsRow): GssSettings {
  return {
    financialYear: row.financial_year,
    validUntilMonth: row.valid_until_month,
    updatedAt: toIso(row.updated_at),
    updatedByName: row.updated_by_name,
  };
}

export function toGssSeries(row: GssLotSeriesRow): GssLotSeries {
  const allocatedCount = Number(row.allocated_count);
  return {
    id: row.id,
    baseNumber: row.base_number,
    isActive: row.is_active,
    allocatedCount,
    nextLotNumber: allocatedCount < GSS_SERIES_CAPACITY ? row.base_number + allocatedCount + 1 : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function toGss(row: GssRow): Gss {
  return {
    id: row.id,
    serialNo: row.serial_no,
    gssNo: row.gss_no,
    financialYear: row.financial_year,
    gssDate: toDateKey(row.gss_date),
    department: row.department,
    managerId: row.manager_id,
    managerName: row.manager_name,
    status: row.status,
    editReason: row.edit_reason,
    cancelReason: row.cancel_reason,
    cancelledAt: toNullableIso(row.cancelled_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    rowCount: Number(row.row_count),
    totalMeters: Number(row.total_meters),
  };
}

export function toGssEntry(row: GssEntryRow): GssEntry {
  return {
    id: row.id,
    gssId: row.gss_id,
    grnShadeId: row.grn_shade_id,
    grnNo: row.grn_no,
    baleNo: row.bale_no,
    itemCode: row.item_code,
    shadeNo: row.shade_no,
    meter: Number(row.meter),
    lotNumber: row.lot_number,
    seriesId: row.series_id,
    cancelled: row.cancelled,
  };
}

export function formatGssNo(financialYear: string, serialNo: number): string {
  return `GSS/${financialYear}/${String(serialNo).padStart(4, "0")}`;
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export function parseReason(raw: unknown, label: string): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text.length < 2 || text.length > 300) {
    throw new GssValidationError(`Enter a ${label} (2 to 300 characters).`);
  }
  return text;
}

export async function loadGssSettings(db: Db): Promise<GssSettings> {
  const result = await db.query<GssSettingsRow>(GSS_SETTINGS_SELECT);
  const row = result.rows[0];
  if (!row) {
    throw new GssValidationError("GSS settings are not configured.", 503);
  }
  return toGssSettings(row);
}

export function ensureGssSettingsValid(settings: GssSettings): void {
  if (kolkataMonthKey() > settings.validUntilMonth) {
    throw new GssValidationError(
      `GSS numbering for ${settings.financialYear} is valid until ${settings.validUntilMonth}. Ask the admin to update the GSS financial year and validity month.`,
      409,
    );
  }
}

export function todayKey(): string {
  return kolkataDateKey();
}

export async function lookupMeterOptions(
  db: Db,
  rawItemCode: unknown,
  rawShadeNo: unknown,
): Promise<GssMeterOption[]> {
  const itemCode = String(rawItemCode ?? "").trim();
  const shadeNo = String(rawShadeNo ?? "").trim();
  if (itemCode.length < 1 || itemCode.length > 40) {
    throw new GssValidationError("Enter an Item Code.");
  }
  if (!/^[0-9]{3}$/.test(shadeNo)) {
    throw new GssValidationError("Shade No. must be 3 digits (e.g. 001).");
  }

  const result = await db.query<{
    grn_shade_id: string;
    grn_no: string;
    bale_no: string;
    item_code: string;
    shade_no: string;
    meter: number | string;
    unit: string;
  }>(
    `SELECT s.id AS grn_shade_id, g.grn_no, b.bale_no,
            s.item_code, s.shade_no, s.quantity AS meter, b.unit
     FROM public.grn_shades s
     JOIN public.grn_bales b ON b.id = s.grn_bale_id
     JOIN public.grns g ON g.id = b.grn_id
     WHERE g.status = 'active'
       AND b.cancelled = false
       AND upper(trim(s.item_code)) = upper(trim($1))
       AND s.shade_no = $2
       AND s.quantity > 0
     ORDER BY g.serial_no ASC, b.bale_no ASC`,
    [itemCode, shadeNo],
  );

  return result.rows.map((row) => ({
    grnShadeId: row.grn_shade_id,
    grnNo: row.grn_no,
    baleNo: row.bale_no,
    itemCode: row.item_code,
    shadeNo: row.shade_no,
    meter: Number(row.meter),
    unit: row.unit,
  }));
}

export type GssRowInput = { grnShadeId: string };

export function parseGssRows(raw: unknown): GssRowInput[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 100) {
    throw new GssValidationError("A GSS must contain between 1 and 100 rows.");
  }
  const seen = new Set<string>();
  return raw.map((item, index) => {
    const grnShadeId = String((item as Record<string, unknown>)?.grnShadeId ?? "").trim();
    if (!isUuid(grnShadeId)) {
      throw new GssValidationError(`Row ${index + 1}: choose a GRN shade entry.`);
    }
    if (seen.has(grnShadeId)) {
      throw new GssValidationError(`Row ${index + 1}: this GRN shade entry is repeated.`);
    }
    seen.add(grnShadeId);
    return { grnShadeId };
  });
}

export type ResolvedGssRow = GssMeterOption;

export async function resolveGssRows(
  db: Db,
  inputs: GssRowInput[],
  excludeGssId: string | null = null,
): Promise<ResolvedGssRow[]> {
  const ids = inputs.map((row) => row.grnShadeId);
  const optionsResult = await db.query<{
    grn_shade_id: string;
    grn_no: string;
    bale_no: string;
    item_code: string;
    shade_no: string;
    meter: number | string;
    unit: string;
  }>(
    `SELECT s.id AS grn_shade_id, g.grn_no, b.bale_no,
            s.item_code, s.shade_no, s.quantity AS meter, b.unit
     FROM public.grn_shades s
     JOIN public.grn_bales b ON b.id = s.grn_bale_id
     JOIN public.grns g ON g.id = b.grn_id
     WHERE s.id = ANY($1::uuid[])
       AND g.status = 'active'
       AND b.cancelled = false
       AND s.quantity > 0`,
    [ids],
  );
  const optionMap = new Map(
    optionsResult.rows.map((row) => [
      row.grn_shade_id,
      {
        grnShadeId: row.grn_shade_id,
        grnNo: row.grn_no,
        baleNo: row.bale_no,
        itemCode: row.item_code,
        shadeNo: row.shade_no,
        meter: Number(row.meter),
        unit: row.unit,
      } satisfies GssMeterOption,
    ]),
  );

  const usedResult = await db.query<{ grn_shade_id: string; gss_no: string }>(
    `SELECT r.grn_shade_id, g.gss_no
     FROM public.gss_rows r
     JOIN public.gss g ON g.id = r.gss_id
     WHERE r.cancelled = false
       AND ($2::uuid IS NULL OR r.gss_id <> $2)
       AND r.grn_shade_id = ANY($1::uuid[])`,
    [ids, excludeGssId],
  );
  const usedMap = new Map(
    usedResult.rows.map((row) => [row.grn_shade_id, row.gss_no]),
  );

  return inputs.map((input) => {
    const option = optionMap.get(input.grnShadeId);
    if (!option) {
      throw new GssValidationError("Meter not found in GRN", 400);
    }
    const existingGss = usedMap.get(input.grnShadeId);
    if (existingGss) {
      throw new GssValidationError(
        `This GRN shade entry is already used in ${existingGss}.`,
        409,
      );
    }
    return option;
  });
}

/** Caller must hold a FOR UPDATE lock on the chosen series row. */
export async function allocateLotNumbers(
  client: PoolClient,
  seriesId: string,
  baseNumber: number,
  count: number,
  gssId: string,
): Promise<{ seriesId: string; lotNumber: string }[]> {
  const occupiedResult = await client.query<{ lot_number: string }>(
    `SELECT lot_number FROM public.gss_lot_allocations
     UNION
     SELECT lot_number FROM public.production_lots`,
  );
  const occupied = new Set(occupiedResult.rows.map((row) => row.lot_number));

  const allocations: { seriesId: string; lotNumber: string }[] = [];
  for (let candidate = baseNumber + 1; candidate <= baseNumber + GSS_SERIES_CAPACITY; candidate += 1) {
    const lotNumber = String(candidate);
    if (occupied.has(lotNumber)) continue;
    occupied.add(lotNumber);
    allocations.push({ seriesId, lotNumber });
    if (allocations.length === count) break;
  }

  if (allocations.length < count) {
    throw new GssValidationError(
      `Selected series ${baseNumber} is full or has too few free lot numbers. Choose another series.`,
      409,
    );
  }

  for (const allocation of allocations) {
    await client.query(
      `INSERT INTO public.gss_lot_allocations (series_id, lot_number, gss_id)
       VALUES ($1, $2, $3)`,
      [allocation.seriesId, allocation.lotNumber, gssId],
    );
  }
  return allocations;
}

export async function insertGssRows(
  client: PoolClient,
  gssId: string,
  resolved: ResolvedGssRow[],
  allocations: { seriesId: string; lotNumber: string }[],
): Promise<void> {
  for (let index = 0; index < resolved.length; index += 1) {
    const row = resolved[index];
    const allocation = allocations[index];
    await client.query(
      `INSERT INTO public.gss_rows
         (gss_id, grn_shade_id, grn_no, bale_no, item_code, shade_no, meter, lot_number, series_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        gssId,
        row.grnShadeId,
        row.grnNo,
        row.baleNo,
        row.itemCode,
        row.shadeNo,
        row.meter,
        allocation.lotNumber,
        allocation.seriesId,
      ],
    );
  }
}

export async function loadSeriesWithAvailability(db: Db): Promise<GssLotSeries[]> {
  const [seriesResult, occupiedResult] = await Promise.all([
    db.query<GssLotSeriesRow>(`${GSS_SERIES_SELECT} ORDER BY s.base_number ASC`),
    db.query<{ lot_number: string }>(
      `SELECT lot_number FROM public.gss_lot_allocations
       UNION
       SELECT lot_number FROM public.production_lots`,
    ),
  ]);
  const occupied = new Set(occupiedResult.rows.map((row) => row.lot_number));

  return seriesResult.rows.map((row) => {
    let nextLotNumber: number | null = null;
    for (
      let candidate = row.base_number + 1;
      candidate <= row.base_number + GSS_SERIES_CAPACITY;
      candidate += 1
    ) {
      if (!occupied.has(String(candidate))) {
        nextLotNumber = candidate;
        break;
      }
    }
    return {
      ...toGssSeries(row),
      nextLotNumber,
    };
  });
}

export async function loadGssDetail(db: Db, gssId: string): Promise<GssDetail | null> {
  const headerResult = await db.query<GssRow>(`${GSS_SELECT} WHERE g.id = $1`, [gssId]);
  const header = headerResult.rows[0];
  if (!header) return null;

  const rowsResult = await db.query<GssEntryRow>(
    `${GSS_ENTRY_SELECT} WHERE r.gss_id = $1 ORDER BY r.lot_number ASC, r.created_at ASC`,
    [gssId],
  );
  return {
    ...toGss(header),
    rows: rowsResult.rows.map(toGssEntry),
  };
}
