import express from "express";

import { pool } from "../db";
import { authenticate, getAuthenticatedUser, requireRole } from "../middleware/auth";
import type { Department, GrnItemRow, GrnRow } from "../types";
import { activitySummary, recordActivity } from "../utils/activity";
import { asyncHandler } from "../utils/http";
import {
  ensureSettingsValid,
  formatGrnNo,
  GRN_SELECT,
  GRN_SETTINGS_SELECT,
  hasGrnAccess,
  insertGrnBales,
  isUuid,
  kolkataDateKey,
  kolkataMonthKey,
  loadGrnDetail,
  loadGrnSettings,
  parseGrnBales,
  resolveGrnBales,
  toGrn,
  toGrnItem,
  GrnValidationError,
} from "../utils/grn";
import { loadManagerAssignments } from "../utils/manager-assignments";
import { managerScope } from "../utils/manager-scope";
import { isPositiveInteger, parseLimit } from "../utils/validation";

const router = express.Router();

router.use(
  authenticate,
  requireRole("manager"),
  asyncHandler(async (req, res, next) => {
    const scope = managerScope(req, res);
    if (!scope) return;
    const assignments = await loadManagerAssignments(pool, scope.id);
    if (!hasGrnAccess(assignments)) {
      return res.status(403).json({
        error: "GRN is not enabled for your account. Ask your admin to allow it.",
      });
    }
    res.locals.scope = scope;
    res.locals.assignments = assignments;
    next();
  }),
);

router.get(
  "/config",
  asyncHandler(async (_req, res) => {
    const settings = await loadGrnSettings(pool);
    const sequenceResult = await pool.query<{ last_value: number; is_called: boolean }>(
      `SELECT last_value::int AS last_value, is_called FROM public.grn_serial_seq`,
    );
    const sequence = sequenceResult.rows[0];
    const nextSerial = sequence
      ? sequence.last_value + (sequence.is_called ? 1 : 0)
      : 1;

    const itemsResult = await pool.query<GrnItemRow>(
      `SELECT id, name, item_code, unit_of_measure, alternate_unit,
              is_active, created_at, updated_at
       FROM public.grn_items
       WHERE is_active = true
       ORDER BY name ASC`,
    );

    res.json({
      prefix: settings.prefix,
      financialYear: settings.financialYear,
      validUntilMonth: settings.validUntilMonth,
      expired: kolkataMonthKey() > settings.validUntilMonth,
      grnNo: formatGrnNo(settings.prefix, settings.financialYear, nextSerial),
      date: kolkataDateKey(),
      items: itemsResult.rows.map(toGrnItem),
    });
  }),
);

router.get(
  "/bales/:baleNo",
  asyncHandler(async (req, res) => {
    const baleNo = String(req.params.baleNo || "").trim();
    if (!/^[0-9]{1,6}$/.test(baleNo)) {
      return res.status(400).json({ error: "Bale No. must be 1 to 6 digits." });
    }

    const result = await pool.query<{
      lr_no: string;
      transport_name: string;
      sheet_serial_id: number;
      department: string;
    }>(
      `SELECT DISTINCT e.lr_no, t.name AS transport_name,
              s.serial_id AS sheet_serial_id, s.department
       FROM public.transport_entries e
       JOIN public.transport_sheets s ON s.id = e.sheet_id
       JOIN public.transport_names t ON t.id = s.transport_name_id
       WHERE $1 = ANY(e.bale_nos)
       ORDER BY e.lr_no ASC`,
      [baleNo],
    );

    res.json({
      options: result.rows.map((row) => ({
        lrNo: String(row.lr_no).trim(),
        transportName: row.transport_name,
        sheetSerialId: row.sheet_serial_id,
        department: row.department,
      })),
    });
  }),
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const scope = res.locals.scope as { id: string; department: Department };
    const limit = parseLimit(req.query.limit, 50, 100);
    const offset = isPositiveInteger(Number(req.query.offset)) ? Number(req.query.offset) : 0;
    const search = String(req.query.search || "").trim();

    const values: unknown[] = [scope.id];
    let where = "WHERE g.manager_id = $1";
    if (search) {
      values.push(`%${search}%`);
      where += ` AND g.grn_no ILIKE $${values.length}`;
    }
    values.push(limit + 1, offset);

    const result = await pool.query<GrnRow>(
      `${GRN_SELECT} ${where} ORDER BY g.serial_no DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    const pageRows = result.rows.slice(0, limit);
    res.json({ grns: pageRows.map(toGrn), hasMore: result.rows.length > limit });
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const scope = res.locals.scope as { id: string };
    const id = String(req.params.id || "").trim();
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid GRN ID." });
    }
    const detail = await loadGrnDetail(pool, id);
    if (!detail || detail.managerId !== scope.id) {
      return res.status(404).json({ error: "GRN not found for your account." });
    }
    res.json({ grn: detail });
  }),
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const scope = res.locals.scope as { id: string; department: Department };
    const body = (req.body ?? {}) as Record<string, unknown>;

    let inputs;
    try {
      inputs = parseGrnBales(body.bales);
    } catch (error) {
      const grnError = error as GrnValidationError;
      return res.status(grnError.status ?? 400).json({ error: grnError.message });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const lockedSettings = await client.query(`${GRN_SETTINGS_SELECT} FOR UPDATE OF gs`);
      const settings = await loadGrnSettings(client);
      if (!lockedSettings.rows[0]) {
        throw new GrnValidationError("GRN settings are not configured.", 503);
      }
      ensureSettingsValid(settings);

      const resolved = await resolveGrnBales(client, inputs, scope.department);

      const sequenceResult = await client.query<{ serial_no: number }>(
        `SELECT nextval('public.grn_serial_seq')::int AS serial_no`,
      );
      const serialNo = sequenceResult.rows[0].serial_no;
      const grnNo = formatGrnNo(settings.prefix, settings.financialYear, serialNo);

      await client.query(
        `INSERT INTO public.grns
           (serial_no, grn_no, prefix, financial_year, grn_date, department,
            manager_id, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $7)`,
        [
          serialNo,
          grnNo,
          settings.prefix,
          settings.financialYear,
          kolkataDateKey(),
          scope.department,
          scope.id,
        ],
      );

      const existing = await client.query<{ id: string }>(
        `SELECT id FROM public.grns WHERE grn_no = $1`,
        [grnNo],
      );
      const grnId = existing.rows[0].id;

      await insertGrnBales(client, grnId, resolved);

      const totals = new Map<string, number>();
      for (const bale of resolved) {
        for (const shade of bale.shades) {
          totals.set(bale.unit, (totals.get(bale.unit) ?? 0) + shade.quantity);
        }
      }

      await recordActivity(client, {
        actor: getAuthenticatedUser(req),
        action: "create",
        area: "GRN",
        entityType: "grn",
        department: scope.department,
        lotNo: grnNo,
        lrNo: [...new Set(resolved.map((bale) => bale.lrNo))].join(", "),
        newValue: activitySummary({
          "GRN no": grnNo,
          bales: resolved.length,
          "shade rows": resolved.reduce((sum, bale) => sum + bale.shades.length, 0),
          totals: [...totals.entries()].map(([unit, value]) => `${Number(value.toFixed(4))} ${unit}`).join(", "),
        }),
      });

      await client.query("COMMIT");
      const detail = await loadGrnDetail(pool, grnId);
      return res.status(201).json({ grn: detail });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof GrnValidationError) {
        return res.status(error.status).json({ error: error.message });
      }
      if ((error as { code?: string })?.code === "23505") {
        return res.status(409).json({
          error: "A bale in this GRN was already received, or the GRN number is already used.",
        });
      }
      throw error;
    } finally {
      client.release();
    }
  }),
);

export default router;
