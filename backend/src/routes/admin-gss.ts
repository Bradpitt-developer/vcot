import express from "express";

import { pool } from "../db";
import { authenticate, getAuthenticatedUser, requireRole } from "../middleware/auth";
import type { GssLotSeriesRow, GssReportRow, GssRow } from "../types";
import { activitySummary, recordActivity } from "../utils/activity";
import { asyncHandler } from "../utils/http";
import {
  allocateLotNumbers,
  GSS_SELECT,
  GSS_SERIES_SELECT,
  GssValidationError,
  insertGssRows,
  isUuid,
  loadGssDetail,
  loadGssSettings,
  loadSeriesWithAvailability,
  lookupMeterOptions,
  parseGssRows,
  parseReason,
  resolveGssRows,
  todayKey,
  toGss,
  toGssSeries,
} from "../utils/gss";
import { buildGssReportPdf } from "../utils/gss-pdf";
import { isPositiveInteger, parseLimit } from "../utils/validation";

const router = express.Router();
router.use(authenticate, requireRole("admin"));

const MONTH_PATTERN = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function clean(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

async function loadReportRows(from: string, to: string): Promise<GssReportRow[]> {
  const conditions = ["g.status = 'active'", "r.cancelled = false"];
  const values: unknown[] = [];
  if (from) {
    values.push(from);
    conditions.push(`g.gss_date >= $${values.length}::date`);
  }
  if (to) {
    values.push(to);
    conditions.push(`g.gss_date <= $${values.length}::date`);
  }

  const result = await pool.query<{
    gss_no: string;
    gss_date: string;
    lot_number: string;
    item_code: string;
    shade_no: string;
    meter: number | string;
  }>(
    `SELECT g.gss_no, to_char(g.gss_date, 'YYYY-MM-DD') AS gss_date,
            r.lot_number, r.item_code, r.shade_no, r.meter
     FROM public.gss g
     JOIN public.gss_rows r ON r.gss_id = g.id
     WHERE ${conditions.join(" AND ")}
     ORDER BY g.serial_no ASC, r.lot_number ASC`,
    values,
  );
  return result.rows.map((row, index) => ({
    slNo: index + 1,
    gssNo: row.gss_no,
    gssDate: row.gss_date,
    lotNumber: row.lot_number,
    itemCode: row.item_code,
    shadeNo: row.shade_no,
    meter: Number(row.meter),
  }));
}

function validateDateRange(from: string, to: string): GssValidationError | null {
  if (from && !DATE_PATTERN.test(from)) {
    return new GssValidationError("From date must be YYYY-MM-DD.");
  }
  if (to && !DATE_PATTERN.test(to)) {
    return new GssValidationError("To date must be YYYY-MM-DD.");
  }
  if (from && to && from > to) {
    return new GssValidationError("From date cannot be after To date.");
  }
  return null;
}

router.get(
  "/settings",
  asyncHandler(async (_req, res) => {
    res.json({ settings: await loadGssSettings(pool) });
  }),
);

router.patch(
  "/settings",
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const actor = getAuthenticatedUser(req);
    const current = await loadGssSettings(pool);

    const financialYear =
      body.financialYear === undefined ? current.financialYear : clean(body.financialYear, 30);
    const validUntilMonth =
      body.validUntilMonth === undefined ? current.validUntilMonth : clean(body.validUntilMonth, 10);

    if (financialYear.length < 2 || financialYear.length > 20) {
      return res.status(400).json({ error: "Financial year must be 2 to 20 characters (e.g. 26/27)." });
    }
    if (!MONTH_PATTERN.test(validUntilMonth)) {
      return res.status(400).json({ error: "Valid until month must be YYYY-MM (e.g. 2027-03)." });
    }
    if (financialYear === current.financialYear && validUntilMonth === current.validUntilMonth) {
      return res.json({ settings: current });
    }

    await pool.query(
      `UPDATE public.gss_settings
       SET financial_year = $1, valid_until_month = $2, updated_by = $3
       WHERE id = true`,
      [financialYear, validUntilMonth, actor.id],
    );
    await recordActivity(pool, {
      actor,
      action: "edit",
      area: "GSS",
      entityType: "gss settings",
      oldValue: activitySummary({
        "financial year": current.financialYear,
        "valid until": current.validUntilMonth,
      }),
      newValue: activitySummary({
        "financial year": financialYear,
        "valid until": validUntilMonth,
      }),
    });
    res.json({ settings: await loadGssSettings(pool) });
  }),
);

router.get(
  "/series",
  asyncHandler(async (_req, res) => {
    res.json({ series: await loadSeriesWithAvailability(pool) });
  }),
);

router.post(
  "/series",
  asyncHandler(async (req, res) => {
    const actor = getAuthenticatedUser(req);
    const baseNumber = Number((req.body ?? {})?.baseNumber);
    if (
      !Number.isInteger(baseNumber) ||
      baseNumber < 1000 ||
      baseNumber > 900000 ||
      baseNumber % 1000 !== 0
    ) {
      return res.status(400).json({
        error: "Lot series base must be a multiple of 1000 (e.g. 1000, 2000, 3000).",
      });
    }

    try {
      const result = await pool.query<GssLotSeriesRow>(
        `INSERT INTO public.gss_lot_series (base_number, created_by, updated_by)
         VALUES ($1, $2, $2)
         RETURNING id, base_number, is_active, created_at, updated_at, 0 AS allocated_count`,
        [baseNumber, actor.id],
      );
      const series = toGssSeries(result.rows[0]);
      await recordActivity(pool, {
        actor,
        action: "create",
        area: "GSS",
        entityType: "gss lot series",
        newValue: activitySummary({ "base number": baseNumber, status: "Active", range: `${baseNumber + 1}–${baseNumber + 999}` }),
      });
      return res.status(201).json({ series });
    } catch (error) {
      if ((error as { code?: string })?.code === "23505") {
        return res.status(409).json({ error: `Series ${baseNumber} already exists.` });
      }
      throw error;
    }
  }),
);

router.patch(
  "/series/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid series ID." });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.isActive !== "boolean") {
      return res.status(400).json({ error: "isActive must be true or false." });
    }
    const actor = getAuthenticatedUser(req);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingResult = await client.query<GssLotSeriesRow>(
        `${GSS_SERIES_SELECT} WHERE s.id = $1 FOR UPDATE OF s`,
        [id],
      );
      const current = existingResult.rows[0];
      if (!current) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Lot series not found." });
      }
      if (current.is_active === body.isActive) {
        await client.query("COMMIT");
        return res.json({ series: toGssSeries(current) });
      }
      const updated = await client.query<GssLotSeriesRow>(
        `UPDATE public.gss_lot_series SET is_active = $1, updated_by = $2
         WHERE id = $3
         RETURNING id, base_number, is_active, created_at, updated_at,
                   (SELECT count(*)::int FROM public.gss_lot_allocations a WHERE a.series_id = $3) AS allocated_count`,
        [body.isActive, actor.id, id],
      );
      await recordActivity(client, {
        actor,
        action: "edit",
        area: "GSS",
        entityType: "gss lot series",
        oldValue: activitySummary({ "base number": current.base_number, status: current.is_active ? "Active" : "Inactive" }),
        newValue: activitySummary({ "base number": current.base_number, status: body.isActive ? "Active" : "Inactive" }),
      });
      await client.query("COMMIT");
      return res.json({ series: toGssSeries(updated.rows[0]) });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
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
  "/report/rows",
  asyncHandler(async (req, res) => {
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim() || todayKey();
    const validationError = validateDateRange(from, to);
    if (validationError) {
      return res.status(validationError.status).json({ error: validationError.message });
    }
    const rows = await loadReportRows(from, to);
    res.json({
      rows,
      totalMeters: Number(rows.reduce((sum, row) => sum + row.meter, 0).toFixed(4)),
    });
  }),
);

router.get(
  "/report/pdf",
  asyncHandler(async (req, res) => {
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim() || todayKey();
    const validationError = validateDateRange(from, to);
    if (validationError) {
      return res.status(validationError.status).json({ error: validationError.message });
    }
    const rows = await loadReportRows(from, to);
    const file = await buildGssReportPdf(rows, { from, to });
    res.json({ file });
  }),
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || "").trim();
    const status = String(req.query.status || "all").trim().toLowerCase();
    if (status !== "all" && status !== "active" && status !== "cancelled") {
      return res.status(400).json({ error: "Invalid GSS status filter." });
    }
    const limit = parseLimit(req.query.limit, 25, 100);
    const offset = isPositiveInteger(Number(req.query.offset)) ? Number(req.query.offset) : 0;

    const values: unknown[] = [];
    const conditions: string[] = [];
    if (status !== "all") {
      values.push(status);
      conditions.push(`g.status = $${values.length}`);
    }
    if (search) {
      values.push(`%${search}%`);
      conditions.push(`(
        g.gss_no ILIKE $${values.length}
        OR EXISTS (
          SELECT 1 FROM public.gss_rows r
          WHERE r.gss_id = g.id
            AND (r.lot_number ILIKE $${values.length} OR r.item_code ILIKE $${values.length})
        )
      )`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    values.push(limit + 1, offset);

    const result = await pool.query<GssRow>(
      `${GSS_SELECT} ${where}
       ORDER BY g.serial_no DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    const pageRows = result.rows.slice(0, limit);
    res.json({ gss: pageRows.map(toGss), hasMore: result.rows.length > limit });
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid GSS ID." });
    }
    const detail = await loadGssDetail(pool, id);
    if (!detail) {
      return res.status(404).json({ error: "GSS not found." });
    }
    res.json({ gss: detail });
  }),
);

router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid GSS ID." });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    let reason: string;
    let inputs;
    try {
      reason = parseReason(body.reason, "edit reason");
      inputs = parseGssRows(body.rows);
    } catch (error) {
      const gssError = error as GssValidationError;
      return res.status(gssError.status ?? 400).json({ error: gssError.message });
    }

    const actor = getAuthenticatedUser(req);
    const desiredSeriesId = body.seriesId === undefined ? null : String(body.seriesId).trim();
    if (desiredSeriesId !== null && !isUuid(desiredSeriesId)) {
      return res.status(400).json({ error: "Invalid lot series ID." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingResult = await client.query<GssRow>(
        `${GSS_SELECT} WHERE g.id = $1 FOR UPDATE OF g`,
        [id],
      );
      const current = existingResult.rows[0];
      if (!current) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "GSS not found." });
      }
      if (current.status !== "active") {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "Cancelled GSS records cannot be edited." });
      }
      const oldDetail = await loadGssDetail(client, id);
      const existingActive = (oldDetail?.rows ?? []).filter((row) => !row.cancelled);
      const existingByShade = new Map(existingActive.map((row) => [row.grnShadeId, row]));
      const desiredShades = new Set(inputs.map((row) => row.grnShadeId));

      const toAddInputs = inputs.filter((row) => !existingByShade.has(row.grnShadeId));
      const toRemove = existingActive.filter((row) => !desiredShades.has(row.grnShadeId));

      let resolvedAdded: Awaited<ReturnType<typeof resolveGssRows>> = [];
      if (toAddInputs.length > 0) {
        const targetSeriesId = desiredSeriesId ?? existingActive[0]?.seriesId ?? null;
        if (!targetSeriesId) {
          throw new GssValidationError("Select a lot series for the new rows.");
        }
        const seriesResult = await client.query<{ id: string; base_number: number }>(
          `SELECT id, base_number FROM public.gss_lot_series
           WHERE id = $1 AND is_active = true FOR UPDATE`,
          [targetSeriesId],
        );
        const series = seriesResult.rows[0];
        if (!series) {
          throw new GssValidationError("Selected lot series is not available.");
        }
        resolvedAdded = await resolveGssRows(client, toAddInputs, id);
        const allocations = await allocateLotNumbers(
          client,
          series.id,
          series.base_number,
          resolvedAdded.length,
          id,
        );
        await insertGssRows(client, id, resolvedAdded, allocations);
      }

      for (const row of toRemove) {
        await client.query(
          `UPDATE public.gss_rows SET cancelled = true WHERE id = $1`,
          [row.id],
        );
      }

      await client.query(
        `UPDATE public.gss SET edit_reason = $1, updated_by = $2 WHERE id = $3`,
        [reason, actor.id, id],
      );

      const newDetail = await loadGssDetail(client, id);
      await recordActivity(client, {
        actor,
        action: "edit",
        area: "GSS",
        entityType: "gss",
        department: current.department,
        lotNo: current.gss_no,
        oldValue: activitySummary({
          "GSS no": current.gss_no,
          rows: existingActive.length,
          "total meters": Number(existingActive.reduce((sum, row) => sum + row.meter, 0).toFixed(4)),
        }),
        newValue: activitySummary({
          "GSS no": current.gss_no,
          rows: (newDetail?.rows ?? []).filter((row) => !row.cancelled).length,
          "total meters": Number(
            (newDetail?.rows ?? [])
              .filter((row) => !row.cancelled)
              .reduce((sum, row) => sum + row.meter, 0)
              .toFixed(4),
          ),
          reason,
        }),
      });

      await client.query("COMMIT");
      return res.json({ gss: await loadGssDetail(pool, id) });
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

router.post(
  "/:id/cancel",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid GSS ID." });
    }
    let reason: string;
    try {
      reason = parseReason((req.body ?? {})?.reason, "cancellation reason");
    } catch (error) {
      const gssError = error as GssValidationError;
      return res.status(gssError.status ?? 400).json({ error: gssError.message });
    }

    const actor = getAuthenticatedUser(req);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingResult = await client.query<GssRow>(
        `${GSS_SELECT} WHERE g.id = $1 FOR UPDATE OF g`,
        [id],
      );
      const current = existingResult.rows[0];
      if (!current) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "GSS not found." });
      }
      if (current.status === "cancelled") {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "This GSS is already cancelled." });
      }

      await client.query(
        `UPDATE public.gss
         SET status = 'cancelled', cancel_reason = $1,
             cancelled_by = $2, cancelled_at = NOW(), updated_by = $2
         WHERE id = $3`,
        [reason, actor.id, id],
      );
      await client.query(`UPDATE public.gss_rows SET cancelled = true WHERE gss_id = $1`, [id]);

      await recordActivity(client, {
        actor,
        action: "edit",
        area: "GSS",
        entityType: "gss",
        department: current.department,
        lotNo: current.gss_no,
        oldValue: activitySummary({ "GSS no": current.gss_no, status: "active" }),
        newValue: activitySummary({ "GSS no": current.gss_no, status: "cancelled", reason }),
      });

      await client.query("COMMIT");
      return res.json({ gss: await loadGssDetail(pool, id) });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }),
);

export default router;
