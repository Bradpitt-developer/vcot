import type { Pool, PoolClient } from "pg";

import type {
  Department,
  Grn,
  GrnBale,
  GrnBaleRow,
  GrnDetail,
  GrnItem,
  GrnItemRow,
  GrnRow,
  GrnSettings,
  GrnSettingsRow,
  GrnShade,
  GrnShadeRow,
  ManagerAssignment,
  Timestamp,
} from "../types";
type Db = Pool | PoolClient;

export const GRN_ACCESS_STEP = "GRN";

export class GrnValidationError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function hasGrnAccess(assignments: ManagerAssignment[]): boolean {
  return assignments.some(
    (assignment) => assignment.workStep.trim().toLowerCase() === "grn",
  );
}

export const GRN_SELECT = `
  SELECT g.id, g.serial_no, g.grn_no, g.prefix, g.financial_year,
         to_char(g.grn_date, 'YYYY-MM-DD') AS grn_date,
         g.department, g.manager_id, s.name AS manager_name,
         g.status, g.edit_reason, g.cancel_reason, g.cancelled_at,
         g.created_at, g.updated_at,
         (SELECT count(*)::int FROM public.grn_bales b WHERE b.grn_id = g.id) AS bale_count
  FROM public.grns g
  JOIN public.staff_users s ON s.id = g.manager_id
`;

export const GRN_BALE_SELECT = `
  SELECT b.id, b.grn_id, b.lr_no, b.bale_no, b.transport_name,
         b.item_id, i.name AS item_name, i.item_code, b.unit, b.cancelled
  FROM public.grn_bales b
  JOIN public.grn_items i ON i.id = b.item_id
`;

export const GRN_SETTINGS_SELECT = `
  SELECT gs.prefix, gs.financial_year, gs.valid_until_month, gs.updated_at,
         u.name AS updated_by_name
  FROM public.grn_settings gs
  LEFT JOIN public.staff_users u ON u.id = gs.updated_by
  WHERE gs.id = true
`;

function toDateKey(value: Timestamp | string): string {
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return new Date(value).toISOString().slice(0, 10);
}

function toIso(value: Timestamp): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toNullableIso(value: Timestamp | null): string | null {
  return value === null ? null : toIso(value);
}

export function toGrnSettings(row: GrnSettingsRow): GrnSettings {
  return {
    prefix: row.prefix,
    financialYear: row.financial_year,
    validUntilMonth: row.valid_until_month,
    updatedAt: toIso(row.updated_at),
    updatedByName: row.updated_by_name,
  };
}

export function toGrnItem(row: GrnItemRow): GrnItem {
  return {
    id: row.id,
    name: row.name,
    itemCode: row.item_code,
    unitOfMeasure: row.unit_of_measure,
    alternateUnit: row.alternate_unit,
    isActive: row.is_active,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function toGrnShade(row: GrnShadeRow): GrnShade {
  return {
    id: row.id,
    grnBaleId: row.grn_bale_id,
    shadeNo: row.shade_no,
    itemCode: row.item_code,
    quantity: Number(row.quantity),
  };
}

export function toGrn(row: GrnRow): Grn {
  return {
    id: row.id,
    serialNo: row.serial_no,
    grnNo: row.grn_no,
    prefix: row.prefix,
    financialYear: row.financial_year,
    grnDate: toDateKey(row.grn_date),
    department: row.department,
    managerId: row.manager_id,
    managerName: row.manager_name,
    status: row.status,
    editReason: row.edit_reason,
    cancelReason: row.cancel_reason,
    cancelledAt: toNullableIso(row.cancelled_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    baleCount: Number(row.bale_count),
  };
}

export function toGrnBale(row: GrnBaleRow, shades: GrnShade[]): GrnBale {
  return {
    id: row.id,
    grnId: row.grn_id,
    lrNo: String(row.lr_no).trim(),
    baleNo: row.bale_no,
    transportName: row.transport_name,
    itemId: row.item_id,
    itemName: row.item_name,
    itemCode: row.item_code,
    unit: row.unit,
    cancelled: row.cancelled,
    shades,
  };
}

export async function loadGrnSettings(db: Db): Promise<GrnSettings> {
  const result = await db.query<GrnSettingsRow>(GRN_SETTINGS_SELECT);
  const row = result.rows[0];
  if (!row) {
    throw new GrnValidationError("GRN settings are not configured.", 503);
  }
  return toGrnSettings(row);
}

export function kolkataDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function kolkataMonthKey(date = new Date()): string {
  return kolkataDateKey(date).slice(0, 7);
}

export function formatGrnNo(prefix: string, financialYear: string, serialNo: number): string {
  return `${prefix}/${financialYear}/${String(serialNo).padStart(4, "0")}`;
}

export function ensureSettingsValid(settings: GrnSettings): void {
  if (kolkataMonthKey() > settings.validUntilMonth) {
    throw new GrnValidationError(
      `GRN numbering for ${settings.financialYear} is valid until ${settings.validUntilMonth}. Ask the admin to update the GRN financial year and validity month.`,
      409,
    );
  }
}

export type GrnShadeInput = { quantity: number };
export type GrnBaleInput = {
  lrNo: string;
  baleNo: string;
  itemId: string;
  unit: string;
  shades: GrnShadeInput[];
};

export type ResolvedShade = { shadeNo: string; itemCode: string; quantity: number };
export type ResolvedBale = GrnBaleInput & {
  transportName: string;
  itemCode: string;
  shades: ResolvedShade[];
};

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export function parseReason(raw: unknown, label: string): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text.length < 2 || text.length > 300) {
    throw new GrnValidationError(`Enter a ${label} (2 to 300 characters).`);
  }
  return text;
}

export function parseGrnBales(raw: unknown): GrnBaleInput[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 100) {
    throw new GrnValidationError("A GRN must contain between 1 and 100 bales.");
  }

  return raw.map((entry, baleIndex) => {
    const item = entry as Record<string, unknown>;
    const lrNo = String(item?.lrNo ?? "").trim();
    const baleNo = String(item?.baleNo ?? "").trim();
    const itemId = String(item?.itemId ?? "").trim();
    const unit = String(item?.unit ?? "").trim();
    const shadesRaw = item?.shades;

    if (!/^[0-9]{15}$/.test(lrNo)) {
      throw new GrnValidationError(`Bale ${baleIndex + 1}: LR No. must be exactly 15 digits.`);
    }
    if (!/^[0-9]{1,6}$/.test(baleNo)) {
      throw new GrnValidationError(`Bale ${baleIndex + 1}: Bale No. must be 1 to 6 digits.`);
    }
    if (!isUuid(itemId)) {
      throw new GrnValidationError(`Bale ${baleNo}: select an item.`);
    }
    if (unit.length < 1 || unit.length > 40) {
      throw new GrnValidationError(`Bale ${baleNo}: select a unit.`);
    }
    if (!Array.isArray(shadesRaw) || shadesRaw.length < 1 || shadesRaw.length > 50) {
      throw new GrnValidationError(`Bale ${baleNo}: add between 1 and 50 shade rows.`);
    }

    const shades = shadesRaw.map((row, shadeIndex) => {
      const quantity = Number((row as Record<string, unknown>)?.quantity);
      if (
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        quantity > 1_000_000 ||
        Math.round(quantity * 10000) / 10000 !== quantity
      ) {
        throw new GrnValidationError(
          `Bale ${baleNo}, shade ${String(shadeIndex + 1).padStart(3, "0")}: quantity must be a positive number up to 4 decimals.`,
        );
      }
      return { quantity };
    });

    return { lrNo, baleNo, itemId, unit, shades };
  });
}

export async function resolveGrnBales(
  db: Db,
  inputs: GrnBaleInput[],
  department: Department,
  excludeGrnId: string | null = null,
): Promise<ResolvedBale[]> {
  const seen = new Set<string>();
  for (const bale of inputs) {
    const key = `${bale.lrNo}:${bale.baleNo}`;
    if (seen.has(key)) {
      throw new GrnValidationError(
        `Bale ${bale.baleNo} under LR No. ${bale.lrNo} is repeated in this GRN.`,
      );
    }
    seen.add(key);
  }

  const itemIds = [...new Set(inputs.map((bale) => bale.itemId))];
  const itemsResult = await db.query<GrnItemRow>(
    `SELECT id, name, item_code, unit_of_measure, alternate_unit, is_active, created_at, updated_at
     FROM public.grn_items
     WHERE id = ANY($1::uuid[])`,
    [itemIds],
  );
  const items = new Map(itemsResult.rows.map((row) => [row.id, row]));

  const lrNos = inputs.map((bale) => bale.lrNo);
  const baleNos = inputs.map((bale) => bale.baleNo);
  const transportResult = await db.query<{
    lr_no: string;
    bale_no: string;
    transport_name: string;
  }>(
    `SELECT pair.lr_no, pair.bale_no, t.name AS transport_name
     FROM unnest($1::text[], $2::text[]) AS pair(lr_no, bale_no)
     JOIN public.transport_entries e
       ON e.lr_no = pair.lr_no AND pair.bale_no = ANY(e.bale_nos)
     JOIN public.transport_sheets s ON s.id = e.sheet_id
     JOIN public.transport_names t ON t.id = s.transport_name_id`,
    [lrNos, baleNos],
  );
  const transportMap = new Map(
    transportResult.rows.map((row) => [`${String(row.lr_no).trim()}:${row.bale_no}`, row.transport_name]),
  );

  const duplicateResult = await db.query<{
    lr_no: string;
    bale_no: string;
    grn_no: string;
  }>(
    `SELECT b.lr_no, b.bale_no, g.grn_no
     FROM public.grn_bales b
     JOIN public.grns g ON g.id = b.grn_id
     WHERE b.cancelled = false
       AND ($3::uuid IS NULL OR b.grn_id <> $3)
       AND (b.lr_no, b.bale_no) IN (
         SELECT pair.lr_no::char(15), pair.bale_no
         FROM unnest($1::text[], $2::text[]) AS pair(lr_no, bale_no)
       )`,
    [lrNos, baleNos, excludeGrnId],
  );
  const duplicateMap = new Map(
    duplicateResult.rows.map((row) => [`${String(row.lr_no).trim()}:${row.bale_no}`, row.grn_no]),
  );

  return inputs.map((bale) => {
    const key = `${bale.lrNo}:${bale.baleNo}`;
    const item = items.get(bale.itemId);
    if (!item || !item.is_active) {
      throw new GrnValidationError(`Bale ${bale.baleNo}: selected item is not active.`);
    }
    const allowedUnits = [item.unit_of_measure, item.alternate_unit]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.trim().toLowerCase());
    if (!allowedUnits.includes(bale.unit.trim().toLowerCase())) {
      throw new GrnValidationError(
        `Bale ${bale.baleNo}: unit must be ${item.unit_of_measure}${item.alternate_unit ? ` or ${item.alternate_unit}` : ""}.`,
      );
    }
    const transportName = transportMap.get(key);
    if (!transportName) {
      throw new GrnValidationError("Bale not found in Transport Sheet", 400);
    }
    const previousGrn = duplicateMap.get(key);
    if (previousGrn) {
      throw new GrnValidationError(
        `Bale ${bale.baleNo} under LR No. ${bale.lrNo} is already received in ${previousGrn}.`,
        409,
      );
    }
    return {
      ...bale,
      transportName,
      itemCode: item.item_code,
      shades: bale.shades.map((shade, index) => ({
        shadeNo: String(index + 1).padStart(3, "0"),
        itemCode: item.item_code,
        quantity: shade.quantity,
      })),
    };
  });
}

export async function insertGrnBales(
  db: Db,
  grnId: string,
  resolved: ResolvedBale[],
): Promise<void> {
  for (const bale of resolved) {
    const baleResult = await db.query<{ id: string }>(
      `INSERT INTO public.grn_bales
         (grn_id, lr_no, bale_no, transport_name, item_id, unit)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [grnId, bale.lrNo, bale.baleNo, bale.transportName, bale.itemId, bale.unit],
    );
    const baleId = baleResult.rows[0].id;
    for (const shade of bale.shades) {
      await db.query(
        `INSERT INTO public.grn_shades
           (grn_bale_id, shade_no, item_code, quantity)
         VALUES ($1, $2, $3, $4)`,
        [baleId, shade.shadeNo, shade.itemCode, shade.quantity],
      );
    }
  }
}

export async function loadGrnDetail(db: Db, grnId: string): Promise<GrnDetail | null> {
  const grnResult = await db.query<GrnRow>(`${GRN_SELECT} WHERE g.id = $1`, [grnId]);
  const row = grnResult.rows[0];
  if (!row) return null;

  const balesResult = await db.query<GrnBaleRow>(
    `${GRN_BALE_SELECT} WHERE b.grn_id = $1 ORDER BY b.created_at ASC, b.bale_no ASC`,
    [grnId],
  );
  const baleIds = balesResult.rows.map((bale) => bale.id);
  const shadesResult = baleIds.length
    ? await db.query<GrnShadeRow>(
        `SELECT id, grn_bale_id, shade_no, item_code, quantity
         FROM public.grn_shades
         WHERE grn_bale_id = ANY($1::uuid[])
         ORDER BY shade_no ASC`,
        [baleIds],
      )
    : { rows: [] as GrnShadeRow[] };

  const shadesByBale = new Map<string, GrnShade[]>();
  for (const shadeRow of shadesResult.rows) {
    const list = shadesByBale.get(shadeRow.grn_bale_id) ?? [];
    list.push(toGrnShade(shadeRow));
    shadesByBale.set(shadeRow.grn_bale_id, list);
  }

  return {
    ...toGrn(row),
    bales: balesResult.rows.map((baleRow) =>
      toGrnBale(baleRow, shadesByBale.get(baleRow.id) ?? []),
    ),
  };
}
