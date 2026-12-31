import { Router } from "express";

import { pool } from "../db";
import { getAuthenticatedUser, requireRole, authenticate } from "../middleware/auth";
import type { ActivityRow, Department, TransportNameRow } from "../types";
import { activitySummary, recordActivity, toActivity } from "../utils/activity";
import { isReservedLotNumber, reservedLotError } from "../utils/dump-lot";
import { loadAllAssignments, toManagerAssignment } from "../utils/manager-assignments";
import { asyncHandler } from "../utils/http";
import { buildTransportReportPdf } from "../utils/transport-pdf";
import { isDateKey, loadTransportReportRows } from "../utils/transport-report";
import { isDepartment, isUuid, parseLimit } from "../utils/validation";
import type { ManagerAssignmentRow } from "../types";

const router = Router();

router.use(authenticate, requireRole("admin"));

const LOT_PATTERN = /^[aAbB]*\d+[aAbB]*$/;
const LOT_ERROR = "Lot number can contain only digits and the letters A or B before or after them.";

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function validateName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name.length < 2 || name.length > 80) {
    throw Object.assign(new Error("Enter a transport name between 2 and 80 characters."), {
      status: 400,
    });
  }
  return name;
}

function parseOptionalLot(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string") {
    throw Object.assign(new Error(LOT_ERROR), { status: 400 });
  }
  const lot = raw.trim();
  if (lot.length < 1 || lot.length > 40 || !LOT_PATTERN.test(lot)) {
    throw Object.assign(new Error(LOT_ERROR), { status: 400 });
  }
  if (isReservedLotNumber(lot)) {
    throw Object.assign(new Error(reservedLotError(lot)), { status: 400 });
  }
  return lot;
}

async function resolveWorkStep(
  manager: { id: string; department: Department; name: string },
  rawStep: unknown,
  rawLot: unknown,
): Promise<{ workStep: string; lotNo: string | null }> {
  const step = typeof rawStep === "string" ? rawStep.trim() : "";
  if (!step) {
    throw Object.assign(new Error("Select a work step."), { status: 400 });
  }
  if (step.toLowerCase() === "transport") {
    return { workStep: "Transport", lotNo: null };
  }
  if (step.toLowerCase() === "grn") {
    return { workStep: "GRN", lotNo: null };
  }
  if (step.toLowerCase() === "gss") {
    return { workStep: "GSS", lotNo: null };
  }
  const operationResult = await pool.query<{ name: string }>(
    `SELECT name FROM public.operations
     WHERE department = $1 AND is_active = true AND lower(name) = lower($2)
     LIMIT 1`,
    [manager.department, step],
  );
  if (operationResult.rows.length === 0) {
    throw Object.assign(
      new Error(`"${step}" is not an active work step for ${manager.name}'s section.`),
      { status: 400 },
    );
  }
  return { workStep: operationResult.rows[0].name, lotNo: parseOptionalLot(rawLot) };
}

// ---------------------------------------------------------------------------
// Transport names
// ---------------------------------------------------------------------------

router.get("/transport-names", asyncHandler(async (req, res) => {
  const activeOnly = String(req.query.activeOnly ?? "") === "true";
  const result = await pool.query<TransportNameRow>(
    `SELECT id, name, is_active, created_at, updated_at
     FROM public.transport_names
     ${activeOnly ? "WHERE is_active = true" : ""}
     ORDER BY is_active DESC, name ASC`,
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

router.post("/transport-names", asyncHandler(async (req, res) => {
  const actor = getAuthenticatedUser(req);
  let name: string;
  try {
    name = validateName((req.body ?? {}).name);
  } catch (error) {
    res.status((error as { status?: number }).status ?? 400).json({ error: (error as Error).message });
    return;
  }
  try {
    const result = await pool.query<TransportNameRow>(
      `INSERT INTO public.transport_names (name) VALUES ($1)
       RETURNING id, name, is_active, created_at, updated_at`,
      [name],
    );
    const row = result.rows[0];
    await recordActivity(pool, {
      actor,
      action: "create",
      area: "Transport",
      entityType: "transport name",
      newValue: activitySummary({ name }),
    });
    res.status(201).json({
      name: {
        id: row.id,
        name: row.name,
        isActive: row.is_active,
        createdAt: iso(row.created_at),
        updatedAt: iso(row.updated_at),
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "That transport name already exists." });
      return;
    }
    throw error;
  }
}));

router.patch("/transport-names/:id", asyncHandler(async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!isUuid(req.params.id)) {
    res.status(400).json({ error: "Invalid transport name ID." });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const hasName = body.name !== undefined;
  const hasActive = body.isActive !== undefined;
  if (!hasName && !hasActive) {
    res.status(400).json({ error: "Provide a name or active status to update." });
    return;
  }
  if (hasActive && typeof body.isActive !== "boolean") {
    res.status(400).json({ error: "Active status must be true or false." });
    return;
  }
  let name: string | null = null;
  if (hasName) {
    try {
      name = validateName(body.name);
    } catch (error) {
      res.status((error as { status?: number }).status ?? 400).json({ error: (error as Error).message });
      return;
    }
  }
  const beforeResult = await pool.query<TransportNameRow>(
    `SELECT id, name, is_active, created_at, updated_at FROM public.transport_names WHERE id = $1`,
    [req.params.id],
  );
  if (beforeResult.rows.length === 0) {
    res.status(404).json({ error: "Transport name not found." });
    return;
  }
  const before = beforeResult.rows[0];
  try {
    const result = await pool.query<TransportNameRow>(
      `UPDATE public.transport_names
       SET name = COALESCE($2, name), is_active = COALESCE($3, is_active), updated_at = now()
       WHERE id = $1
       RETURNING id, name, is_active, created_at, updated_at`,
      [req.params.id, name, hasActive ? body.isActive : null],
    );
    const row = result.rows[0];
    await recordActivity(pool, {
      actor,
      action: "edit",
      area: "Transport",
      entityType: "transport name",
      oldValue: activitySummary({ name: before.name, status: before.is_active ? "Active" : "Inactive" }),
      newValue: activitySummary({ name: row.name, status: row.is_active ? "Active" : "Inactive" }),
    });
    res.json({
      name: {
        id: row.id,
        name: row.name,
        isActive: row.is_active,
        createdAt: iso(row.created_at),
        updatedAt: iso(row.updated_at),
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "That transport name already exists." });
      return;
    }
    throw error;
  }
}));

// ---------------------------------------------------------------------------
// Manager work assignments
// ---------------------------------------------------------------------------

router.get("/assignments", asyncHandler(async (req, res) => {
  const managerId = typeof req.query.managerId === "string" ? req.query.managerId.trim() : "";
  if (managerId && !isUuid(managerId)) {
    res.status(400).json({ error: "Invalid manager ID." });
    return;
  }
  const limit = parseLimit(String(req.query.limit ?? ""), 100, 100);
  const offset = Number.parseInt(String(req.query.offset ?? ""), 10);
  const result = await loadAllAssignments(pool, {
    managerId: managerId || undefined,
    limit,
    offset: Number.isInteger(offset) && offset > 0 ? offset : 0,
  });
  res.json(result);
}));

router.post("/assignments", asyncHandler(async (req, res) => {
  const actor = getAuthenticatedUser(req);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const managerId = typeof body.managerId === "string" ? body.managerId.trim() : "";
  if (!isUuid(managerId)) {
    res.status(400).json({ error: "Select a manager." });
    return;
  }
  const managerResult = await pool.query<{ id: string; name: string; department: Department; is_active: boolean }>(
    `SELECT id, name, department, is_active FROM public.staff_users WHERE id = $1 AND role = 'manager'`,
    [managerId],
  );
  if (managerResult.rows.length === 0) {
    res.status(404).json({ error: "Manager not found." });
    return;
  }
  const manager = managerResult.rows[0];
  let resolved: { workStep: string; lotNo: string | null };
  try {
    resolved = await resolveWorkStep(manager, body.workStep, body.lotNo);
  } catch (error) {
    res.status((error as { status?: number }).status ?? 400).json({ error: (error as Error).message });
    return;
  }
  try {
    const result = await pool.query<ManagerAssignmentRow>(
      `INSERT INTO public.manager_assignments (manager_id, department, work_step, lot_no)
       VALUES ($1, $2, $3, $4)
       RETURNING id, manager_id, department, work_step, lot_no, created_at, updated_at`,
      [manager.id, manager.department, resolved.workStep, resolved.lotNo],
    );
    const row = result.rows[0];
    await recordActivity(pool, {
      actor,
      action: "assign",
      area: "Assignments",
      entityType: "manager assignment",
      department: manager.department,
      lotNo: resolved.lotNo,
      newValue: activitySummary({
        manager: manager.name,
        "work step": resolved.workStep,
        "lot no.": resolved.lotNo,
      }),
    });
    const full = await pool.query<ManagerAssignmentRow>(
      `SELECT a.id, a.manager_id, s.name AS manager_name, s.username AS manager_username,
              a.department, a.work_step, a.lot_no, a.created_at, a.updated_at
       FROM public.manager_assignments a
       JOIN public.staff_users s ON s.id = a.manager_id
       WHERE a.id = $1`,
      [row.id],
    );
    res.status(201).json({ assignment: toManagerAssignment(full.rows[0]) });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "This manager already has that work step and lot assignment." });
      return;
    }
    throw error;
  }
}));

router.patch("/assignments/:id", asyncHandler(async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!isUuid(req.params.id)) {
    res.status(400).json({ error: "Invalid assignment ID." });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (body.workStep === undefined && body.lotNo === undefined) {
    res.status(400).json({ error: "Provide a work step or lot number to change." });
    return;
  }
  const existingResult = await pool.query<ManagerAssignmentRow>(
    `SELECT a.id, a.manager_id, s.name AS manager_name, s.username AS manager_username,
            a.department, a.work_step, a.lot_no, a.created_at, a.updated_at
     FROM public.manager_assignments a
     JOIN public.staff_users s ON s.id = a.manager_id
     WHERE a.id = $1`,
    [req.params.id],
  );
  if (existingResult.rows.length === 0) {
    res.status(404).json({ error: "Assignment not found." });
    return;
  }
  const before = existingResult.rows[0];
  let resolved: { workStep: string; lotNo: string | null };
  try {
    resolved = await resolveWorkStep(
      { id: before.manager_id, name: before.manager_name, department: before.department },
      body.workStep ?? before.work_step,
      body.lotNo !== undefined ? body.lotNo : before.lot_no,
    );
  } catch (error) {
    res.status((error as { status?: number }).status ?? 400).json({ error: (error as Error).message });
    return;
  }
  try {
    await pool.query(
      `UPDATE public.manager_assignments
       SET work_step = $2, lot_no = $3, updated_at = now()
       WHERE id = $1`,
      [req.params.id, resolved.workStep, resolved.lotNo],
    );
    await recordActivity(pool, {
      actor,
      action: "assign",
      area: "Assignments",
      entityType: "manager assignment",
      department: before.department,
      lotNo: resolved.lotNo ?? before.lot_no,
      oldValue: activitySummary({
        manager: before.manager_name,
        "work step": before.work_step,
        "lot no.": before.lot_no,
      }),
      newValue: activitySummary({
        manager: before.manager_name,
        "work step": resolved.workStep,
        "lot no.": resolved.lotNo,
      }),
    });
    const full = await pool.query<ManagerAssignmentRow>(
      `SELECT a.id, a.manager_id, s.name AS manager_name, s.username AS manager_username,
              a.department, a.work_step, a.lot_no, a.created_at, a.updated_at
       FROM public.manager_assignments a
       JOIN public.staff_users s ON s.id = a.manager_id
       WHERE a.id = $1`,
      [req.params.id],
    );
    res.json({ assignment: toManagerAssignment(full.rows[0]) });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "This manager already has that work step and lot assignment." });
      return;
    }
    throw error;
  }
}));

router.delete("/assignments/:id", asyncHandler(async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!isUuid(req.params.id)) {
    res.status(400).json({ error: "Invalid assignment ID." });
    return;
  }
  const result = await pool.query<ManagerAssignmentRow>(
    `SELECT a.id, a.manager_id, s.name AS manager_name, s.username AS manager_username,
            a.department, a.work_step, a.lot_no, a.created_at, a.updated_at
     FROM public.manager_assignments a
     JOIN public.staff_users s ON s.id = a.manager_id
     WHERE a.id = $1`,
    [req.params.id],
  );
  if (result.rows.length === 0) {
    res.status(404).json({ error: "Assignment not found." });
    return;
  }
  const before = result.rows[0];
  await pool.query(`DELETE FROM public.manager_assignments WHERE id = $1`, [req.params.id]);
  await recordActivity(pool, {
    actor,
    action: "delete",
    area: "Assignments",
    entityType: "manager assignment",
    department: before.department,
    lotNo: before.lot_no,
    oldValue: activitySummary({
      manager: before.manager_name,
      "work step": before.work_step,
      "lot no.": before.lot_no,
    }),
  });
  res.status(204).end();
}));

// ---------------------------------------------------------------------------
// Transport report (admin dashboard only)
// ---------------------------------------------------------------------------

router.get("/transport/report", asyncHandler(async (req, res) => {
  const date = String(req.query.date ?? "");
  if (!isDateKey(date)) {
    res.status(400).json({ error: "Choose a valid date (YYYY-MM-DD)." });
    return;
  }
  res.json({ date, ...(await loadTransportReportRows(date)) });
}));

router.get("/transport/report/pdf", asyncHandler(async (req, res) => {
  const date = String(req.query.date ?? "");
  const section = String(req.query.section ?? "");
  if (!isDateKey(date)) {
    res.status(400).json({ error: "Choose a valid date (YYYY-MM-DD)." });
    return;
  }
  if (section !== "claimed" && section !== "unclaimed") {
    res.status(400).json({ error: "Choose Claimed or Unclaimed." });
    return;
  }
  const rows = (await loadTransportReportRows(date))[section];
  const file = await buildTransportReportPdf(date, section, rows);
  res.json({ file });
}));

// ---------------------------------------------------------------------------
// Activity history (read-only)
// ---------------------------------------------------------------------------

router.get("/activity", asyncHandler(async (req, res) => {
  const scope = String(req.query.scope ?? "all");
  if (!["all", "admin", "manager"].includes(scope)) {
    res.status(400).json({ error: "Invalid activity scope." });
    return;
  }
  const person = typeof req.query.person === "string" ? req.query.person.trim() : "";
  const lotNo = typeof req.query.lotNo === "string" ? req.query.lotNo.trim() : "";
  const from = req.query.from;
  const to = req.query.to;
  const department = typeof req.query.department === "string" ? req.query.department.trim() : "";
  if (department && !isDepartment(department)) {
    res.status(400).json({ error: "Invalid department filter." });
    return;
  }
  if (from !== undefined && from !== "" && !isDateKey(from)) {
    res.status(400).json({ error: "Invalid from date." });
    return;
  }
  if (to !== undefined && to !== "" && !isDateKey(to)) {
    res.status(400).json({ error: "Invalid to date." });
    return;
  }
  const params: unknown[] = [];
  const clauses: string[] = [];
  if (scope !== "all") {
    params.push(scope);
    clauses.push(`actor_role = $${params.length}`);
  }
  if (person) {
    params.push(`%${person}%`);
    clauses.push(`actor_name ILIKE $${params.length}`);
  }
  if (lotNo) {
    params.push(`%${lotNo}%`);
    const paramIndex = params.length;
    clauses.push(`(coalesce(lot_no, '') ILIKE $${paramIndex} OR coalesce(lr_no, '') ILIKE $${paramIndex})`);
  }
  if (from) {
    params.push(from);
    clauses.push(`(occurred_at AT TIME ZONE 'Asia/Kolkata')::date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    clauses.push(`(occurred_at AT TIME ZONE 'Asia/Kolkata')::date <= $${params.length}::date`);
  }
  if (department) {
    params.push(department);
    clauses.push(`department = $${params.length}`);
  }
  const limit = parseLimit(String(req.query.limit ?? ""), 50, 100);
  const offset = Number.parseInt(String(req.query.offset ?? ""), 10);
  params.push(limit + 1);
  const limitParam = params.length;
  params.push(Number.isInteger(offset) && offset > 0 ? offset : 0);
  const offsetParam = params.length;

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const result = await pool.query<ActivityRow>(
    `SELECT * FROM public.activity_log ${where}
     ORDER BY occurred_at DESC, id DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    params,
  );
  const hasMore = result.rows.length > limit;
  res.json({
    activities: result.rows.slice(0, limit).map(toActivity),
    hasMore,
  });
}));

export default router;
