import { Router } from "express";
import type { Pool, PoolClient } from "pg";

import { pool } from "../db";
import { authenticate, getAuthenticatedUser, requireRole } from "../middleware/auth";
import { recordActivity, activitySummary } from "../utils/activity";
import { asyncHandler } from "../utils/http";
import {
  hasTransportAccess,
  loadManagerAssignments,
} from "../utils/manager-assignments";
import { managerScope } from "../utils/manager-scope";
import { isUuid, parseLimit } from "../utils/validation";
import type {
  Department,
  TransportEntry,
  TransportEntryRow,
  TransportReportRow,
  TransportSheet,
} from "../types";

const router = Router();

router.use(
  authenticate,
  requireRole("manager"),
  asyncHandler(async (req, res, next) => {
    const scope = managerScope(req, res);
    if (!scope) return;
    res.locals.scope = scope;
    res.locals.assignments = await loadManagerAssignments(pool, scope.id);
    next();
  }),
);

type SheetHeaderRow = {
  id: string;
  serial_id: number;
  sheet_date: Date | string;
  department: Department;
  manager_id: string;
  manager_name: string;
  transport_name_id: string;
  transport_name: string;
  created_at: Date | string;
  updated_at: Date | string;
};

function dateKey(value: Date | string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function baleCount(values: string[]): number {
  return values.filter((value) => value !== "").length;
}

function toEntry(row: TransportEntryRow): TransportEntry {
  const baleNos = Array.isArray(row.bale_nos)
    ? row.bale_nos.map((value) => (value === null ? "" : String(value)))
    : [];
  const count = baleCount(baleNos);
  return {
    id: row.id,
    sheetId: row.sheet_id,
    slNo: Number(row.sl_no),
    lrNo: String(row.lr_no).trim(),
    nagNo: Number(row.nag_no),
    baleNos,
    baleCount: count,
    status: count === Number(row.nag_no) ? "Claimed" : "Unclaimed",
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

const SHEET_SELECT = `
  SELECT s.id, s.serial_id, s.sheet_date, s.department, s.manager_id,
         u.name AS manager_name, s.transport_name_id, t.name AS transport_name,
         s.created_at, s.updated_at
  FROM public.transport_sheets s
  JOIN public.staff_users u ON u.id = s.manager_id
  JOIN public.transport_names t ON t.id = s.transport_name_id
`;

async function hydrateSheets(
  db: Pool,
  rows: SheetHeaderRow[],
): Promise<TransportSheet[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const entriesResult = await db.query<TransportEntryRow>(
    `SELECT * FROM public.transport_entries
     WHERE sheet_id = ANY($1::uuid[]) ORDER BY sl_no ASC`,
    [ids],
  );
  const bySheet = new Map<string, TransportEntry[]>();
  for (const row of entriesResult.rows) {
    const list = bySheet.get(row.sheet_id) ?? [];
    list.push(toEntry(row));
    bySheet.set(row.sheet_id, list);
  }
  return rows.map((row) => ({
    id: row.id,
    serialId: Number(row.serial_id),
    sheetDate: dateKey(row.sheet_date),
    department: row.department,
    managerId: row.manager_id,
    managerName: row.manager_name,
    transportNameId: row.transport_name_id,
    transportName: row.transport_name,
    entries: bySheet.get(row.id) ?? [],
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  }));
}

function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

type NewEntryInput = { lrNo: string; nagNo: number };

function parseNewEntries(raw: unknown): NewEntryInput[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) {
    throw Object.assign(new Error("Add between 1 and 50 entries at a time."), { status: 400 });
  }
  const seen = new Set<string>();
  return raw.map((item) => {
    if (!item || typeof item !== "object") {
      throw Object.assign(new Error("Invalid transport entry."), { status: 400 });
    }
    const body = item as Record<string, unknown>;
    const lrNo = typeof body.lrNo === "string" ? body.lrNo.trim() : "";
    if (!/^\d{15}$/.test(lrNo)) {
      throw Object.assign(new Error("LR No. must be exactly 15 digits."), { status: 400 });
    }
    if (seen.has(lrNo)) {
      throw Object.assign(new Error(`LR No. ${lrNo} is repeated in this sheet.`), { status: 400 });
    }
    seen.add(lrNo);
    const nagNo = Number(body.nagNo);
    if (!Number.isInteger(nagNo) || nagNo < 1 || nagNo > 100) {
      throw Object.assign(new Error("NAG No. must be a whole number from 1 to 100."), { status: 400 });
    }
    return { lrNo, nagNo };
  });
}

function validateBaleValues(values: unknown, nagNo: number, lrNo: string): string[] {
  if (!Array.isArray(values) || values.length !== nagNo) {
    throw Object.assign(
      new Error(`Provide exactly ${nagNo} bale box(es) for LR No. ${lrNo}.`),
      { status: 400 },
    );
  }
  const normalized = values.map((value) => {
    if (value === null || value === undefined || value === "") return "";
    if (typeof value !== "string" || !/^\d{4}$/.test(value)) {
      throw Object.assign(
        new Error(`Each filled Bale No. for LR No. ${lrNo} must be exactly 4 digits.`),
        { status: 400 },
      );
    }
    return value;
  });
  const filled = normalized.filter((value) => value !== "");
  if (new Set(filled).size !== filled.length) {
    throw Object.assign(
      new Error(`Bale Nos. on LR No. ${lrNo} must be unique within the sheet.`),
      { status: 400 },
    );
  }
  return normalized;
}

router.get("/names", asyncHandler(async (_req, res) => {
  if (!hasTransportAccess(res.locals.assignments)) {
    res.json({ names: [] });
    return;
  }
  const result = await pool.query(
    `SELECT id, name, is_active, created_at, updated_at
     FROM public.transport_names WHERE is_active = true ORDER BY name ASC`,
  );
  res.json({
    names: result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      isActive: row.is_active,
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
    })),
  });
}));

router.get("/sheets", asyncHandler(async (req, res) => {
  const scope = res.locals.scope;
  const limit = parseLimit(String(req.query.limit ?? ""), 50, 100);
  const result = await pool.query<SheetHeaderRow>(
    `${SHEET_SELECT} WHERE s.manager_id = $1
     ORDER BY s.serial_id DESC LIMIT $2`,
    [scope.id, limit],
  );
  res.json({ sheets: await hydrateSheets(pool, result.rows) });
}));

router.get("/sheets/:id", asyncHandler(async (req, res) => {
  if (!isUuid(req.params.id)) {
    res.status(400).json({ error: "Invalid sheet ID." });
    return;
  }
  const result = await pool.query<SheetHeaderRow>(
    `${SHEET_SELECT} WHERE s.id = $1 AND s.manager_id = $2`,
    [req.params.id, res.locals.scope.id],
  );
  if (result.rows.length === 0) {
    res.status(404).json({ error: "Transport sheet not found." });
    return;
  }
  const [sheet] = await hydrateSheets(pool, result.rows);
  res.json({ sheet });
}));

router.post("/sheets", asyncHandler(async (req, res) => {
  if (!hasTransportAccess(res.locals.assignments)) {
    res.status(403).json({ error: "Transport is not enabled for your account. Ask your admin to assign it." });
    return;
  }
  const scope = res.locals.scope;
  const actor = getAuthenticatedUser(req);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const transportNameId = typeof body.transportNameId === "string" ? body.transportNameId.trim() : "";
  if (!isUuid(transportNameId)) {
    res.status(400).json({ error: "Select a transport name." });
    return;
  }
  let entries: NewEntryInput[];
  try {
    entries = parseNewEntries(body.entries);
  } catch (error) {
    res.status((error as { status?: number }).status ?? 400).json({ error: (error as Error).message });
    return;
  }

  const client: PoolClient = await pool.connect();
  let sheetId: string | undefined;
  try {
    await client.query("BEGIN");
    const nameResult = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM public.transport_names WHERE id = $1 AND is_active = true`,
      [transportNameId],
    );
    if (nameResult.rows.length === 0) {
      await client.query("ROLLBACK");
      res.status(400).json({ error: "Select an active transport name." });
      return;
    }

    const sheetResult = await client.query<{ id: string }>(
      `INSERT INTO public.transport_sheets
         (sheet_date, department, manager_id, transport_name_id)
       VALUES ((now() AT TIME ZONE 'Asia/Kolkata')::date, $1, $2, $3)
       RETURNING id`,
      [scope.department, scope.id, transportNameId],
    );
    sheetId = sheetResult.rows[0].id;

    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      await client.query(
        `INSERT INTO public.transport_entries (sheet_id, sl_no, lr_no, nag_no, bale_nos)
         VALUES ($1, $2, $3, $4, array_fill('', ARRAY[$4::int])::text[])`,
        [sheetId, index + 1, entry.lrNo, entry.nagNo],
      );
    }

    await recordActivity(client, {
      actor,
      action: "create",
      area: "Transport",
      entityType: "transport sheet",
      department: scope.department,
      lrNo: entries.map((entry) => entry.lrNo).join(", "),
      newValue: activitySummary({
        "transport name": nameResult.rows[0].name,
        "LR Nos": entries.map((entry) => entry.lrNo).join(", "),
        "NAG Nos": entries.map((entry) => entry.nagNo).join(", "),
      }),
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "One of these LR Nos. is already used on another sheet." });
      return;
    }
    throw error;
  } finally {
    client.release();
  }

  const created = await pool.query<SheetHeaderRow>(
    `${SHEET_SELECT} WHERE s.id = $1`,
    [sheetId ?? ""],
  );
  const [sheet] = await hydrateSheets(pool, created.rows);
  res.status(201).json({ sheet });
}));

router.patch("/sheets/:id", asyncHandler(async (req, res) => {
  if (!hasTransportAccess(res.locals.assignments)) {
    res.status(403).json({ error: "Transport is not enabled for your account. Ask your admin to assign it." });
    return;
  }
  if (!isUuid(req.params.id)) {
    res.status(400).json({ error: "Invalid sheet ID." });
    return;
  }
  const scope = res.locals.scope;
  const actor = getAuthenticatedUser(req);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const baleNosInput = body.baleNos;
  if (baleNosInput !== undefined && (!baleNosInput || typeof baleNosInput !== "object" || Array.isArray(baleNosInput))) {
    res.status(400).json({ error: "Invalid bale numbers payload." });
    return;
  }
  let addEntries: NewEntryInput[] = [];
  if (body.addEntries !== undefined) {
    try {
      addEntries = parseNewEntries(body.addEntries);
    } catch (error) {
      res.status((error as { status?: number }).status ?? 400).json({ error: (error as Error).message });
      return;
    }
  }
  if (baleNosInput === undefined && addEntries.length === 0) {
    res.status(400).json({ error: "Provide bale numbers or new entries to save." });
    return;
  }

  const client: PoolClient = await pool.connect();
  const changes: string[] = [];
  let lrReferences = "";
  try {
    await client.query("BEGIN");
    const sheetResult = await client.query<{ id: string; transport_name: string }>(
      `SELECT s.id, t.name AS transport_name
       FROM public.transport_sheets s
       JOIN public.transport_names t ON t.id = s.transport_name_id
       WHERE s.id = $1 AND s.manager_id = $2 FOR UPDATE OF s`,
      [req.params.id, scope.id],
    );
    if (sheetResult.rows.length === 0) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Transport sheet not found." });
      return;
    }
    const transportName = sheetResult.rows[0].transport_name;
    const entriesResult = await client.query<TransportEntryRow>(
      `SELECT * FROM public.transport_entries WHERE sheet_id = $1 ORDER BY sl_no FOR UPDATE`,
      [req.params.id],
    );
    const existing = entriesResult.rows;
    const byId = new Map(existing.map((row) => [row.id, row]));
    const plannedBales = new Map<string, string[]>(
      existing.map((row) => [
        row.id,
        Array.isArray(row.bale_nos) ? row.bale_nos.map((value) => (value === null ? "" : String(value))) : [],
      ]),
    );
    const updates = (baleNosInput ?? {}) as Record<string, unknown>;
    for (const [entryId, rawValues] of Object.entries(updates)) {
      const row = byId.get(entryId);
      if (!row) {
        await client.query("ROLLBACK");
        res.status(400).json({ error: "A bale update refers to an entry not on this sheet." });
        return;
      }
      const validated = validateBaleValues(rawValues, Number(row.nag_no), String(row.lr_no).trim());
      if (JSON.stringify(validated) !== JSON.stringify(plannedBales.get(entryId))) {
        changes.push(`${String(row.lr_no).trim()}: ${validated.filter(Boolean).length || "none"} bale(s) filled`);
        plannedBales.set(entryId, validated);
      }
    }

    const allBales: string[] = [];
    for (const values of plannedBales.values()) {
      for (const value of values) if (value !== "") allBales.push(value);
    }
    if (new Set(allBales).size !== allBales.length) {
      await client.query("ROLLBACK");
      res.status(400).json({ error: "Bale Nos. must be unique within the sheet." });
      return;
    }

    for (const [entryId, values] of plannedBales.entries()) {
      const before = byId.get(entryId);
      const beforeValues = Array.isArray(before?.bale_nos) ? (before as TransportEntryRow).bale_nos : [];
      if (JSON.stringify(values) !== JSON.stringify(beforeValues)) {
        await client.query(
          `UPDATE public.transport_entries SET bale_nos = $2, updated_at = now() WHERE id = $1`,
          [entryId, values],
        );
      }
    }

    if (addEntries.length > 0) {
      const maxSlResult = await client.query<{ max_sl: number | null }>(
        `SELECT max(sl_no)::int AS max_sl FROM public.transport_entries WHERE sheet_id = $1`,
        [req.params.id],
      );
      let nextSl = (maxSlResult.rows[0].max_sl ?? 0) + 1;
      for (const entry of addEntries) {
        await client.query(
          `INSERT INTO public.transport_entries (sheet_id, sl_no, lr_no, nag_no, bale_nos)
           VALUES ($1, $2, $3, $4, array_fill('', ARRAY[$4::int])::text[])`,
          [req.params.id, nextSl, entry.lrNo, entry.nagNo],
        );
        nextSl += 1;
        changes.push(`added ${entry.lrNo} (NAG ${entry.nagNo})`);
      }
    }

    lrReferences = [
      ...Array.from(byId.values()).map((row) => String(row.lr_no).trim()),
      ...addEntries.map((entry) => entry.lrNo),
    ].join(", ");

    await recordActivity(client, {
      actor,
      action: "edit",
      area: "Transport",
      entityType: "transport sheet",
      department: scope.department,
      lrNo: lrReferences,
      oldValue: activitySummary({ "transport name": transportName }),
      newValue: activitySummary({ "transport name": transportName, updates: changes.join("; ") }),
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "One of these LR Nos. is already used on another sheet." });
      return;
    }
    const status = (error as { status?: number }).status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      res.status(status).json({ error: (error as Error).message });
      return;
    }
    throw error;
  } finally {
    client.release();
  }

  const updated = await pool.query<SheetHeaderRow>(
    `${SHEET_SELECT} WHERE s.id = $1`,
    [req.params.id],
  );
  const [sheet] = await hydrateSheets(pool, updated.rows);
  res.json({ sheet });
}));

router.get("/report", asyncHandler(async (req, res) => {
  const date = String(req.query.date ?? "");
  if (!isDateKey(date)) {
    res.status(400).json({ error: "Choose a valid date (YYYY-MM-DD)." });
    return;
  }
  const result = await pool.query<{
    sl_no: number;
    lr_no: string;
    transport_name: string;
    serial_id: number;
    manager_name: string;
    department: Department;
    nag_no: number;
    bale_nos: string[];
  }>(
    `SELECT e.sl_no, e.lr_no, t.name AS transport_name, s.serial_id,
            u.name AS manager_name, s.department, e.nag_no, e.bale_nos
     FROM public.transport_entries e
     JOIN public.transport_sheets s ON s.id = e.sheet_id
     JOIN public.transport_names t ON t.id = s.transport_name_id
     JOIN public.staff_users u ON u.id = s.manager_id
     WHERE s.sheet_date = $1::date
     ORDER BY s.serial_id ASC, e.sl_no ASC`,
    [date],
  );

  const claimed: TransportReportRow[] = [];
  const unclaimed: TransportReportRow[] = [];
  for (const row of result.rows) {
    const baleNos = Array.isArray(row.bale_nos) ? row.bale_nos : [];
    const count = baleCount(baleNos.map((value) => (value === null ? "" : String(value))));
    const item: TransportReportRow = {
      slNo: Number(row.sl_no),
      lrNo: String(row.lr_no).trim(),
      transportName: row.transport_name,
      sheetSerialId: Number(row.serial_id),
      managerName: row.manager_name,
      department: row.department,
    };
    if (count === Number(row.nag_no)) claimed.push(item);
    else unclaimed.push(item);
  }
  res.json({ date, claimed, unclaimed });
}));

export default router;
