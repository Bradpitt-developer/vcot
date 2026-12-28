import express from "express";

import { pool } from "../db";
import { authenticate, getAuthenticatedUser, requireRole } from "../middleware/auth";
import type { Department, GssRow } from "../types";
import { activitySummary, recordActivity } from "../utils/activity";
import { asyncHandler } from "../utils/http";
import {
  allocateLotNumbers,
  ensureGssSettingsValid,
  formatGssNo,
  GSS_SELECT,
  GSS_SETTINGS_SELECT,
  GssValidationError,
  hasGssAccess,
  insertGssRows,
  isUuid,
  loadGssDetail,
  loadGssSettings,
  loadSeriesWithAvailability,
  lookupMeterOptions,
  parseGssRows,
  resolveGssRows,
  todayKey,
  toGss,
} from "../utils/gss";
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
    if (!hasGssAccess(assignments)) {
      return res.status(403).json({
        error: "GSS is not enabled for your account. Ask your admin to allow it.",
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
    const settings = await loadGssSettings(pool);
    const sequenceResult = await pool.query<{ last_value: number; is_called: boolean }>(
      `SELECT last_value::int AS last_value, is_called FROM public.gss_serial_seq`,
    );
    const sequence = sequenceResult.rows[0];
    const nextSerial = sequence
      ? sequence.last_value + (sequence.is_called ? 1 : 0)
      : 1;
    const series = await loadSeriesWithAvailability(pool);

    res.json({
      financialYear: settings.financialYear,
      validUntilMonth: settings.validUntilMonth,
      expired: todayKey().slice(0, 7) > settings.validUntilMonth,
      gssNo: formatGssNo(settings.financialYear, nextSerial),
      date: todayKey(),
      series,
    });
  }),
);

router.get(
  "/meter",
  asyncHandler(async (req, res) => {
    try {
      const options = await lookupMeterOptions(pool, req.query.itemCode, req.query.shadeNo);
      res.json({ options });
    } catch (error) {
      const gssError = error as GssValidationError;
      return res.status(gssError.status ?? 400).json({ error: gssError.message });
    }
  }),
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const scope = res.locals.scope as { id: string };
    const limit = parseLimit(req.query.limit, 50, 100);
    const offset = isPositiveInteger(Number(req.query.offset)) ? Number(req.query.offset) : 0;
    const search = String(req.query.search || "").trim();

    const values: unknown[] = [scope.id];
    let where = "WHERE g.manager_id = $1";
    if (search) {
      values.push(`%${search}%`);
      where += ` AND g.gss_no ILIKE $${values.length}`;
    }
    values.push(limit + 1, offset);

    const result = await pool.query<GssRow>(
      `${GSS_SELECT} ${where} ORDER BY g.serial_no DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    const pageRows = result.rows.slice(0, limit);
    res.json({ gss: pageRows.map(toGss), hasMore: result.rows.length > limit });
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const scope = res.locals.scope as { id: string };
    const id = String(req.params.id || "").trim();
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid GSS ID." });
    }
    const detail = await loadGssDetail(pool, id);
    if (!detail || detail.managerId !== scope.id) {
      return res.status(404).json({ error: "GSS not found for your account." });
    }
    res.json({ gss: detail });
  }),
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const scope = res.locals.scope as { id: string; department: Department };
    const body = (req.body ?? {}) as Record<string, unknown>;
    const seriesId = String(body.seriesId || "").trim();

    if (!isUuid(seriesId)) {
      return res.status(400).json({ error: "Select a lot series." });
    }

    let inputs;
    try {
      inputs = parseGssRows(body.rows);
    } catch (error) {
      const gssError = error as GssValidationError;
      return res.status(gssError.status ?? 400).json({ error: gssError.message });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Lock settings first, then series, for deterministic concurrency ordering.
      const lockedSettings = await client.query(`${GSS_SETTINGS_SELECT} FOR UPDATE OF gs`);
      if (!lockedSettings.rows[0]) {
        throw new GssValidationError("GSS settings are not configured.", 503);
      }
      const settings = await loadGssSettings(client);
      ensureGssSettingsValid(settings);

      const seriesResult = await client.query<{ id: string; base_number: number }>(
        `SELECT id, base_number FROM public.gss_lot_series
         WHERE id = $1 AND is_active = true
         FOR UPDATE`,
        [seriesId],
      );
      const series = seriesResult.rows[0];
      if (!series) {
        throw new GssValidationError("Selected lot series is not available.", 400);
      }

      const resolved = await resolveGssRows(client, inputs);

      const sequenceResult = await client.query<{ serial_no: number }>(
        `SELECT nextval('public.gss_serial_seq')::int AS serial_no`,
      );
      const serialNo = sequenceResult.rows[0].serial_no;
      const gssNo = formatGssNo(settings.financialYear, serialNo);
      const gssIdResult = await client.query<{ id: string }>(
        `INSERT INTO public.gss
           (serial_no, gss_no, financial_year, gss_date, department,
            manager_id, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $6, $6)
         RETURNING id`,
        [serialNo, gssNo, settings.financialYear, todayKey(), scope.department, scope.id],
      );
      const gssId = gssIdResult.rows[0].id;

      const allocations = await allocateLotNumbers(
        client,
        series.id,
        series.base_number,
        resolved.length,
        gssId,
      );
      await insertGssRows(client, gssId, resolved, allocations);

      await recordActivity(client, {
        actor: getAuthenticatedUser(req),
        action: "create",
        area: "GSS",
        entityType: "gss",
        department: scope.department,
        lotNo: gssNo,
        newValue: activitySummary({
          "GSS no": gssNo,
          rows: resolved.length,
          "total meters": Number(resolved.reduce((sum, row) => sum + row.meter, 0).toFixed(4)),
          "lot numbers": `${allocations[0].lotNumber}–${allocations[allocations.length - 1].lotNumber}`,
        }),
      });

      await client.query("COMMIT");
      return res.status(201).json({ gss: await loadGssDetail(pool, gssId) });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof GssValidationError) {
        return res.status(error.status).json({ error: error.message });
      }
      if ((error as { code?: string })?.code === "23505") {
        return res.status(409).json({
          error: "A GRN shade entry or lot number in this GSS is already used.",
        });
      }
      throw error;
    } finally {
      client.release();
    }
  }),
);

export default router;
