import express from "express";

import { pool } from "../db";
import { authenticate, getAuthenticatedUser, requireRole } from "../middleware/auth";
import type { GrnItemRow, GrnReportRow, GrnRow } from "../types";
import { activitySummary, recordActivity } from "../utils/activity";
import { asyncHandler } from "../utils/http";
import {
  GRN_SELECT,
  GRN_SETTINGS_SELECT,
  GrnValidationError,
  insertGrnBales,
  isUuid,
  loadGrnDetail,
  loadGrnSettings,
  parseGrnBales,
  parseReason,
  resolveGrnBales,
  toGrn,
  toGrnItem,
} from "../utils/grn";
import { buildGrnReportPdf } from "../utils/grn-pdf";
import { isPositiveInteger, parseLimit } from "../utils/validation";

const router = express.Router();
router.use(authenticate, requireRole("admin"));

const MONTH_PATTERN = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const ITEM_CODE_PATTERN = /^[A-Za-z0-9]{2,40}$/;
const PREFIX_PATTERN = /^[A-Za-z0-9/-]{1,12}$/;
const DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function clean(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function totalsSummary(bales: { unit: string; shades: { quantity: number }[] }[]): string {
  const totals = new Map<string, number>();
  for (const bale of bales) {
    for (const shade of bale.shades) {
      totals.set(bale.unit, (totals.get(bale.unit) ?? 0) + shade.quantity);
    }
  }
  return [...totals.entries()]
    .map(([unit, quantity]) => `${Number(quantity.toFixed(4))} ${unit}`)
    .join(", ");
}

router.get(
  "/settings",
  asyncHandler(async (_req, res) => {
    res.json({ settings: await loadGrnSettings(pool) });
  }),
);

router.patch(
  "/settings",
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const actor = getAuthenticatedUser(req);
    const current = await loadGrnSettings(pool);

    const prefix = body.prefix === undefined ? current.prefix : clean(body.prefix, 20);
    const financialYear =
      body.financialYear === undefined ? current.financialYear : clean(body.financialYear, 30);
    const validUntilMonth =
      body.validUntilMonth === undefined ? current.validUntilMonth : clean(body.validUntilMonth, 10);

    if (!PREFIX_PATTERN.test(prefix)) {
      return res.status(400).json({
        error: "GRN prefix can contain letters, numbers, / and - (1 to 12 characters).",
      });
    }
    if (financialYear.length < 2 || financialYear.length > 20) {
      return res.status(400).json({ error: "Financial year must be 2 to 20 characters (e.g. 26/27)." });
    }
    if (!MONTH_PATTERN.test(validUntilMonth)) {
      return res.status(400).json({ error: "Valid until month must be YYYY-MM (e.g. 2027-03)." });
    }

    if (
      prefix === current.prefix &&
      financialYear === current.financialYear &&
      validUntilMonth === current.validUntilMonth
    ) {
      return res.json({ settings: current });
    }

    await pool.query(
      `UPDATE public.grn_settings
       SET prefix = $1, financial_year = $2, valid_until_month = $3, updated_by = $4
       WHERE id = true`,
      [prefix, financialYear, validUntilMonth, actor.id],
    );

    await recordActivity(pool, {
      actor,
      action: "edit",
      area: "GRN",
      entityType: "grn settings",
      oldValue: activitySummary({
        prefix: current.prefix,
        "financial year": current.financialYear,
        "valid until": current.validUntilMonth,
      }),
      newValue: activitySummary({
        prefix,
        "financial year": financialYear,
        "valid until": validUntilMonth,
      }),
    });

    res.json({ settings: await loadGrnSettings(pool) });
  }),
);

router.get(
  "/items",
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || "").trim();
    const activeOnly = String(req.query.activeOnly || "") === "true";
    const limit = parseLimit(req.query.limit, 100, 200);
    const offset = isPositiveInteger(Number(req.query.offset)) ? Number(req.query.offset) : 0;

    const values: unknown[] = [];
    const conditions: string[] = [];
    if (activeOnly) conditions.push("is_active = true");
    if (search) {
      values.push(`%${search}%`);
      conditions.push(`(name ILIKE $${values.length} OR item_code ILIKE $${values.length})`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    values.push(limit + 1, offset);

    const result = await pool.query<GrnItemRow>(
      `SELECT id, name, item_code, unit_of_measure, alternate_unit,
              is_active, created_at, updated_at
       FROM public.grn_items
       ${where}
       ORDER BY name ASC${values.length ? ` LIMIT $${values.length - 1} OFFSET $${values.length}` : ""}`,
      values,
    );
    const pageRows = result.rows.slice(0, limit);
    res.json({ items: pageRows.map(toGrnItem), hasMore: result.rows.length > limit });
  }),
);

router.post(
  "/items",
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const actor = getAuthenticatedUser(req);

    const name = clean(body.name, 140);
    const itemCode = clean(body.itemCode, 45);
    const unitOfMeasure = clean(body.unitOfMeasure, 50);
    const alternateUnit = body.alternateUnit === undefined || body.alternateUnit === null
      ? null
      : clean(body.alternateUnit, 50) || null;

    if (name.length < 2 || name.length > 120) {
      return res.status(400).json({ error: "Item name must be 2 to 120 characters." });
    }
    if (!ITEM_CODE_PATTERN.test(itemCode)) {
      return res.status(400).json({
        error: "Item Code must be 2 to 40 letters or digits (alphanumeric only).",
      });
    }
    if (unitOfMeasure.length < 1 || unitOfMeasure.length > 40) {
      return res.status(400).json({ error: "Unit of Measure is required (max 40 characters)." });
    }
    if (alternateUnit && alternateUnit.length > 40) {
      return res.status(400).json({ error: "Alternate Unit must be at most 40 characters." });
    }

    try {
      const result = await pool.query<GrnItemRow>(
        `INSERT INTO public.grn_items
           (name, item_code, unit_of_measure, alternate_unit, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $5)
         RETURNING id, name, item_code, unit_of_measure, alternate_unit,
                   is_active, created_at, updated_at`,
        [name, itemCode, unitOfMeasure, alternateUnit, actor.id],
      );
      const item = toGrnItem(result.rows[0]);
      await recordActivity(pool, {
        actor,
        action: "create",
        area: "GRN items",
        entityType: "grn item",
        lotNo: item.itemCode,
        newValue: activitySummary({
          name: item.name,
          code: item.itemCode,
          unit: item.unitOfMeasure,
          "alternate unit": item.alternateUnit ?? "(blank)",
        }),
      });
      return res.status(201).json({ item });
    } catch (error) {
      if ((error as { code?: string })?.code === "23505") {
        return res.status(409).json({ error: "That Item Code already exists." });
      }
      throw error;
    }
  }),
);

router.patch(
  "/items/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid item ID." });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const actor = getAuthenticatedUser(req);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingResult = await client.query<GrnItemRow>(
        `SELECT id, name, item_code, unit_of_measure, alternate_unit,
                is_active, created_at, updated_at
         FROM public.grn_items WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const current = existingResult.rows[0];
      if (!current) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Item not found." });
      }

      const name = body.name === undefined ? current.name : clean(body.name, 140);
      const itemCode = body.itemCode === undefined ? current.item_code : clean(body.itemCode, 45);
      const unitOfMeasure =
        body.unitOfMeasure === undefined ? current.unit_of_measure : clean(body.unitOfMeasure, 50);
      const alternateUnit = body.alternateUnit === undefined
        ? current.alternate_unit
        : (clean(body.alternateUnit, 50) || null);
      const isActive = body.isActive === undefined ? current.is_active : body.isActive === true;

      if (name.length < 2 || name.length > 120) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Item name must be 2 to 120 characters." });
      }
      if (!ITEM_CODE_PATTERN.test(itemCode)) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "Item Code must be 2 to 40 letters or digits (alphanumeric only).",
        });
      }
      if (unitOfMeasure.length < 1 || unitOfMeasure.length > 40) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Unit of Measure is required (max 40 characters)." });
      }
      if (alternateUnit && alternateUnit.length > 40) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Alternate Unit must be at most 40 characters." });
      }

      const updated = await client.query<GrnItemRow>(
        `UPDATE public.grn_items
         SET name = $1, item_code = $2, unit_of_measure = $3,
             alternate_unit = $4, is_active = $5, updated_by = $6
         WHERE id = $7
         RETURNING id, name, item_code, unit_of_measure, alternate_unit,
                   is_active, created_at, updated_at`,
        [name, itemCode, unitOfMeasure, alternateUnit, isActive, actor.id, id],
      );
      const item = toGrnItem(updated.rows[0]);

      await recordActivity(client, {
        actor,
        action: "edit",
        area: "GRN items",
        entityType: "grn item",
        lotNo: item.itemCode,
        oldValue: activitySummary({
          name: current.name,
          code: current.item_code,
          unit: current.unit_of_measure,
          "alternate unit": current.alternate_unit ?? "(blank)",
          status: current.is_active ? "Active" : "Inactive",
        }),
        newValue: activitySummary({
          name: item.name,
          code: item.itemCode,
          unit: item.unitOfMeasure,
          "alternate unit": item.alternateUnit ?? "(blank)",
          status: item.isActive ? "Active" : "Inactive",
        }),
      });

      await client.query("COMMIT");
      return res.json({ item });
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string })?.code === "23505") {
        return res.status(409).json({ error: "That Item Code already exists." });
      }
      throw error;
    } finally {
      client.release();
    }
  }),
);

router.get(
  "/report/pdf",
  asyncHandler(async (req, res) => {
    const grnNo = String(req.query.grnNo || "").trim().slice(0, 60);
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();
    const item = String(req.query.item || "").trim().slice(0, 120);
    const itemCode = String(req.query.itemCode || "").trim().slice(0, 40);
    const baleNo = String(req.query.baleNo || "").trim().slice(0, 20);

    if (from && !DATE_PATTERN.test(from)) {
      return res.status(400).json({ error: "From date must be YYYY-MM-DD." });
    }
    if (to && !DATE_PATTERN.test(to)) {
      return res.status(400).json({ error: "To date must be YYYY-MM-DD." });
    }
    if (from && to && from > to) {
      return res.status(400).json({ error: "From date cannot be after To date." });
    }

    const values: unknown[] = [];
    const conditions = ["g.status = 'active'"];
    if (grnNo) {
      values.push(`%${grnNo}%`);
      conditions.push(`g.grn_no ILIKE $${values.length}`);
    }
    if (from) {
      values.push(from);
      conditions.push(`g.grn_date >= $${values.length}::date`);
    }
    if (to) {
      values.push(to);
      conditions.push(`g.grn_date <= $${values.length}::date`);
    }
    if (item) {
      values.push(`%${item}%`);
      conditions.push(`i.name ILIKE $${values.length}`);
    }
    if (itemCode) {
      values.push(`%${itemCode}%`);
      conditions.push(`i.item_code ILIKE $${values.length}`);
    }
    if (baleNo) {
      values.push(`%${baleNo}%`);
      conditions.push(`b.bale_no ILIKE $${values.length}`);
    }

    const result = await pool.query<{
      grn_no: string;
      grn_date: string;
      lr_no: string;
      transport_name: string;
      bale_no: string;
      item_name: string;
      item_code: string;
      shade_no: string;
      quantity: number | string;
      unit: string;
    }>(
      `SELECT g.grn_no, to_char(g.grn_date, 'YYYY-MM-DD') AS grn_date,
              b.lr_no, b.transport_name, b.bale_no,
              i.name AS item_name, i.item_code,
              s.shade_no, s.quantity, b.unit
       FROM public.grns g
       JOIN public.grn_bales b ON b.grn_id = g.id
       JOIN public.grn_items i ON i.id = b.item_id
       JOIN public.grn_shades s ON s.grn_bale_id = b.id
       WHERE ${conditions.join(" AND ")}
       ORDER BY g.grn_date ASC, g.serial_no ASC, b.created_at ASC, b.bale_no ASC, s.shade_no ASC`,
      values,
    );

    const rows: GrnReportRow[] = result.rows.map((row, index) => ({
      slNo: index + 1,
      grnNo: row.grn_no,
      grnDate: row.grn_date,
      lrNo: String(row.lr_no).trim(),
      transportName: row.transport_name,
      baleNo: row.bale_no,
      itemName: row.item_name,
      itemCode: row.item_code,
      shadeNo: row.shade_no,
      quantity: Number(row.quantity),
      unit: row.unit,
    }));

    const file = await buildGrnReportPdf(rows, { grnNo, from, to, item, itemCode, baleNo });
    res.json({ file });
  }),
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || "").trim();
    const status = String(req.query.status || "all").trim().toLowerCase();
    if (status !== "all" && status !== "active" && status !== "cancelled") {
      return res.status(400).json({ error: "Invalid GRN status filter." });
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
        g.grn_no ILIKE $${values.length}
        OR EXISTS (
          SELECT 1 FROM public.grn_bales b
          WHERE b.grn_id = g.id
            AND (b.lr_no ILIKE $${values.length} OR b.bale_no ILIKE $${values.length})
        )
      )`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    values.push(limit + 1, offset);

    const result = await pool.query<GrnRow>(
      `${GRN_SELECT} ${where}
       ORDER BY g.serial_no DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    const pageRows = result.rows.slice(0, limit);
    res.json({ grns: pageRows.map(toGrn), hasMore: result.rows.length > limit });
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid GRN ID." });
    }
    const detail = await loadGrnDetail(pool, id);
    if (!detail) {
      return res.status(404).json({ error: "GRN not found." });
    }
    res.json({ grn: detail });
  }),
);

router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid GRN ID." });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    let reason: string;
    let inputs;
    try {
      reason = parseReason(body.reason, "edit reason");
      inputs = parseGrnBales(body.bales);
    } catch (error) {
      const grnError = error as GrnValidationError;
      return res.status(grnError.status ?? 400).json({ error: grnError.message });
    }

    const actor = getAuthenticatedUser(req);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingResult = await client.query<GrnRow>(
        `${GRN_SELECT} WHERE g.id = $1 FOR UPDATE OF g`,
        [id],
      );
      const current = existingResult.rows[0];
      if (!current) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "GRN not found." });
      }
      if (current.status !== "active") {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "Cancelled GRNs cannot be edited." });
      }

      const oldDetail = await loadGrnDetail(client, id);
      const resolved = await resolveGrnBales(client, inputs, current.department, id);

      await client.query(`DELETE FROM public.grn_bales WHERE grn_id = $1`, [id]);
      await insertGrnBales(client, id, resolved);

      await client.query(
        `UPDATE public.grns SET edit_reason = $1, updated_by = $2 WHERE id = $3`,
        [reason, actor.id, id],
      );

      await recordActivity(client, {
        actor,
        action: "edit",
        area: "GRN",
        entityType: "grn",
        department: current.department,
        lotNo: current.grn_no,
        lrNo: [...new Set(resolved.map((bale) => bale.lrNo))].join(", "),
        oldValue: activitySummary({
          "GRN no": current.grn_no,
          bales: oldDetail?.bales.length ?? 0,
          totals: totalsSummary(oldDetail?.bales ?? []),
        }),
        newValue: activitySummary({
          "GRN no": current.grn_no,
          bales: resolved.length,
          totals: totalsSummary(resolved),
          reason,
        }),
      });

      await client.query("COMMIT");
      return res.json({ grn: await loadGrnDetail(pool, id) });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof GrnValidationError) {
        return res.status(error.status).json({ error: error.message });
      }
      if ((error as { code?: string })?.code === "23505") {
        return res.status(409).json({
          error: "A bale in this GRN was already received in another active GRN.",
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
      return res.status(400).json({ error: "Invalid GRN ID." });
    }
    let reason: string;
    try {
      reason = parseReason((req.body ?? {})?.reason, "cancellation reason");
    } catch (error) {
      const grnError = error as GrnValidationError;
      return res.status(grnError.status ?? 400).json({ error: grnError.message });
    }

    const actor = getAuthenticatedUser(req);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingResult = await client.query<GrnRow>(
        `${GRN_SELECT} WHERE g.id = $1 FOR UPDATE OF g`,
        [id],
      );
      const current = existingResult.rows[0];
      if (!current) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "GRN not found." });
      }
      if (current.status === "cancelled") {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "This GRN is already cancelled." });
      }

      await client.query(
        `UPDATE public.grns
         SET status = 'cancelled', cancel_reason = $1,
             cancelled_by = $2, cancelled_at = NOW(), updated_by = $2
         WHERE id = $3`,
        [reason, actor.id, id],
      );
      await client.query(`UPDATE public.grn_bales SET cancelled = true WHERE grn_id = $1`, [id]);

      await recordActivity(client, {
        actor,
        action: "edit",
        area: "GRN",
        entityType: "grn",
        department: current.department,
        lotNo: current.grn_no,
        oldValue: activitySummary({ "GRN no": current.grn_no, status: "active" }),
        newValue: activitySummary({ "GRN no": current.grn_no, status: "cancelled", reason }),
      });

      await client.query("COMMIT");
      return res.json({ grn: await loadGrnDetail(pool, id) });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }),
);

export default router;
