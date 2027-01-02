import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import express from "express";

import { config } from "../config";
import { pool } from "../db";
import { authenticate, getAuthenticatedUser, requireRole } from "../middleware/auth";
import type {
  AdminProductionLotRow,
  CountRow,
  Department,
  EmployeeRow,
  OperationRow,
  StaffUserRow,
  TodaySummaryRow,
  WorkEntryRow,
} from "../types";
import { activitySummary, recordActivity } from "../utils/activity";
import { isReservedLotNumber, reservedLotError } from "../utils/dump-lot";
import { asyncHandler } from "../utils/http";
import { ENTRY_SELECT, TODAY_FILTER } from "../utils/queries";
import {
  loadEmployeeOperations,
  replaceEmployeeOperations,
  validateOperationIds,
} from "../utils/employee-operations";
import { buildDumpReport, buildEmployeeReport } from "../utils/employee-report";
import {
  toAdminProductionLot,
  toEmployee,
  toEntry,
  toOperation,
  toUser,
} from "../utils/serializers";
import {
  cleanText,
  isDepartment,
  isUuid,
  normalizeDepartment,
  normalizeUsername,
  parseLimit,
  isPositiveInteger,
  USERNAME_PATTERN,
} from "../utils/validation";

const router = express.Router();

router.use(authenticate, requireRole("admin"));

type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

type Pagination = { limit: number | null; offset: number };

function paginationFromQuery(query: express.Request["query"]): Pagination {
  const rawLimit = query.limit;
  const limit =
    rawLimit === undefined || rawLimit === "" || rawLimit === null
      ? null
      : parseLimit(rawLimit, 25, 100);
  const parsedOffset = Number.parseInt(String(query.offset || "0"), 10);
  const offset =
    Number.isFinite(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;
  return { limit, offset };
}

function pageSuffix(pagination: Pagination, paramCount: number) {
  if (pagination.limit === null) return { sql: "", params: [] as unknown[] };
  return {
    sql: ` LIMIT $${paramCount + 1} OFFSET $${paramCount + 2}`,
    params: [pagination.limit + 1, pagination.offset] as unknown[],
  };
}

function hasMoreRows(rows: unknown[], pagination: Pagination): boolean {
  return pagination.limit !== null && rows.length > pagination.limit;
}

function validateName(
  value: unknown,
  label: string,
  maxLength = 80,
): ValidationResult<string> {
  const name = cleanText(value);
  if (name.length < 2 || name.length > maxLength) {
    return {
      ok: false,
      error: `${label} must be between 2 and ${maxLength} characters.`,
    };
  }
  return { ok: true, value: name };
}

function validateUsername(value: unknown): ValidationResult<string> {
  const username = normalizeUsername(value);
  if (!USERNAME_PATTERN.test(username)) {
    return {
      ok: false,
      error:
        "Login ID must be 3-32 characters and can only contain letters, numbers, dots, dashes and underscores.",
    };
  }
  return { ok: true, value: username };
}

function validatePassword(value: unknown): ValidationResult<string> {
  if (typeof value !== "string") {
    return {
      ok: false,
      error: "Password is required.",
    };
  }

  const password = value.trim();
  if (password.length < 4 || password.length > 72) {
    return {
      ok: false,
      error: "Password must be at least 4 characters long.",
    };
  }
  return { ok: true, value: password };
}

function validateDepartment(value: unknown): ValidationResult<Department> {
  const department = normalizeDepartment(value);
  if (!isDepartment(department)) {
    return { ok: false, error: "Department must be Petticoat or RMG." };
  }
  return { ok: true, value: department };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23503"
  );
}

function isValidAdminManagePassword(value: unknown): boolean {
  if (!config.adminMasterPassword) return false;
  if (typeof value !== "string") return false;

  const supplied = Buffer.from(value);
  const expected = Buffer.from(config.adminMasterPassword);

  if (supplied.length !== expected.length) return false;

  return crypto.timingSafeEqual(supplied, expected);
}

const requireAdminManagePassword: express.RequestHandler = (
  req,
  res,
  next,
) => {
  if (!config.adminMasterPassword) {
    return res.status(503).json({
      error:
        "Admin management password is not configured on this server.",
    });
  }

  const supplied = req.get("x-admin-manage-password");
  if (!isValidAdminManagePassword(supplied)) {
    return res.status(403).json({
      error: "Enter the main admin password.",
    });
  }

  next();
};

function requestBody(req: express.Request): Record<string, unknown> {
  return (req.body ?? {}) as Record<string, unknown>;
}

router.get(
  "/dashboard",
  asyncHandler(async (_req, res) => {
    const [managers, employees, operations, today, recent] = await Promise.all([
      pool.query<CountRow>(
        "SELECT count(*)::int AS count FROM staff_users WHERE role = 'manager' AND is_active = true",
      ),
      pool.query<CountRow>(
        "SELECT count(*)::int AS count FROM employees WHERE is_active = true",
      ),
      pool.query<CountRow>(
        "SELECT count(*)::int AS count FROM operations WHERE is_active = true",
      ),
      pool.query<TodaySummaryRow>(
        `SELECT count(*)::int AS entries, coalesce(sum(w.quantity), 0)::int AS pieces
         FROM work_entries w
         WHERE ${TODAY_FILTER}`,
      ),
      pool.query<WorkEntryRow>(
        `${ENTRY_SELECT} ORDER BY w.created_at DESC LIMIT 8`,
      ),
    ]);

    res.json({
      stats: {
        activeManagers: managers.rows[0]?.count ?? 0,
        activeEmployees: employees.rows[0]?.count ?? 0,
        activeOperations: operations.rows[0]?.count ?? 0,
        todayEntries: today.rows[0]?.entries ?? 0,
        todayPieces: today.rows[0]?.pieces ?? 0,
      },
      recentEntries: recent.rows.map(toEntry),
    });
  }),
);

// ---------------------------------------------------------------------------
// Admin management (main admin password required)
// ---------------------------------------------------------------------------

router.get(
  "/admins",
  requireAdminManagePassword,
  asyncHandler(async (req, res) => {
    const pagination = paginationFromQuery(req.query);
    const page = pageSuffix(pagination, 0);
    const { rows } = await pool.query<StaffUserRow>(
      `SELECT id, name, username, role, department, is_active, last_login_at, created_at
       FROM staff_users
       WHERE role = 'admin'
       ORDER BY created_at ASC${page.sql}`,
      page.params,
    );
    const pageRows = pagination.limit ? rows.slice(0, pagination.limit) : rows;
    return res.json({
      admins: pageRows.map(toUser),
      hasMore: hasMoreRows(rows, pagination),
    });
  }),
);

router.post(
  "/admins",
  requireAdminManagePassword,
  asyncHandler(async (req, res) => {
    const body = requestBody(req);
    const name = validateName(body.name, "Admin name");
    const username = validateUsername(body.username);
    const password = validatePassword(body.password);

    if (!name.ok) return res.status(400).json({ error: name.error });
    if (!username.ok) return res.status(400).json({ error: username.error });
    if (!password.ok) return res.status(400).json({ error: password.error });

    const passwordHash = await bcrypt.hash(password.value, 10);

    try {
      const { rows } = await pool.query<StaffUserRow>(
        `INSERT INTO staff_users (name, username, password_hash, role, department)
         VALUES ($1, $2, $3, 'admin', NULL)
         RETURNING id, name, username, role, department, is_active, last_login_at, created_at`,
        [name.value, username.value, passwordHash],
      );
      await recordActivity(pool, {
        actor: getAuthenticatedUser(req),
        action: "create",
        area: "Manage admins",
        entityType: "admin account",
        newValue: activitySummary({ name: name.value, "login ID": username.value }),
      });
      return res.status(201).json({ admin: toUser(rows[0]) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return res
          .status(409)
          .json({ error: "That login ID is already in use." });
      }
      throw error;
    }
  }),
);

router.delete(
  "/admins/:id",
  requireAdminManagePassword,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid admin ID." });
    }

    const existing = await pool.query<Pick<StaffUserRow, "id" | "name" | "username">>(
      "SELECT id, name, username FROM staff_users WHERE id = $1 AND role = 'admin'",
      [id],
    );
    if (!existing.rows[0]) {
      return res.status(404).json({ error: "Admin not found." });
    }

    const authenticated = getAuthenticatedUser(req);
    if (authenticated.id === id) {
      return res.status(409).json({
        error: "You cannot delete your own admin account.",
      });
    }

    const count = await pool.query<CountRow>(
      "SELECT count(*)::int AS count FROM staff_users WHERE role = 'admin'",
    );
    if ((count.rows[0]?.count ?? 0) <= 1) {
      return res.status(409).json({
        error: "At least one admin account must remain.",
      });
    }

    await pool.query(
      "DELETE FROM staff_users WHERE id = $1 AND role = 'admin'",
      [id],
    );
    await recordActivity(pool, {
      actor: authenticated,
      action: "delete",
      area: "Manage admins",
      entityType: "admin account",
      oldValue: activitySummary({
        name: existing.rows[0].name,
        "login ID": existing.rows[0].username,
      }),
    });
    return res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Managers
// ---------------------------------------------------------------------------

router.get(
  "/managers",
  asyncHandler(async (req, res) => {
    const pagination = paginationFromQuery(req.query);
    const search = String(req.query.search || "").trim();
    const values: unknown[] = [];
    let where = "WHERE role = 'manager'";
    if (search) {
      values.push(`%${search}%`);
      where += ` AND (name ILIKE $${values.length} OR username ILIKE $${values.length})`;
    }
    const page = pageSuffix(pagination, values.length);
    const { rows } = await pool.query<StaffUserRow>(
      `SELECT id, name, username, role, department, is_active, last_login_at, created_at
       FROM staff_users
       ${where}
       ORDER BY is_active DESC, name ASC${page.sql}`,
      [...values, ...page.params],
    );
    const pageRows = pagination.limit ? rows.slice(0, pagination.limit) : rows;
    res.json({
      managers: pageRows.map((row) => toUser(row)),
      hasMore: hasMoreRows(rows, pagination),
    });
  }),
);

router.post(
  "/managers",
  asyncHandler(async (req, res) => {
    const body = requestBody(req);
    const name = validateName(body.name, "Manager name");
    const username = validateUsername(body.username);
    const password = validatePassword(body.password);
    const department = validateDepartment(body.department);

    if (!name.ok) return res.status(400).json({ error: name.error });
    if (!username.ok) return res.status(400).json({ error: username.error });
    if (!password.ok) return res.status(400).json({ error: password.error });
    if (!department.ok) {
      return res.status(400).json({ error: department.error });
    }

    const passwordHash = await bcrypt.hash(password.value, 10);

    try {
      const { rows } = await pool.query<StaffUserRow>(
        `INSERT INTO staff_users (name, username, password_hash, role, department)
         VALUES ($1, $2, $3, 'manager', $4)
         RETURNING id, name, username, role, department, is_active, last_login_at, created_at`,
        [name.value, username.value, passwordHash, department.value],
      );
      await recordActivity(pool, {
        actor: getAuthenticatedUser(req),
        action: "create",
        area: "People",
        entityType: "manager",
        department: department.value,
        newValue: activitySummary({
          name: name.value,
          "login ID": username.value,
          section: department.value,
        }),
      });
      return res.status(201).json({ manager: toUser(rows[0]) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return res
          .status(409)
          .json({ error: "That login ID is already in use." });
      }
      throw error;
    }
  }),
);

router.patch(
  "/managers/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid manager ID." });
    }

    const body = requestBody(req);
    const sets: string[] = [];
    const values: unknown[] = [];

    if (body.name !== undefined) {
      const name = validateName(body.name, "Manager name");
      if (!name.ok) return res.status(400).json({ error: name.error });
      values.push(name.value);
      sets.push(`name = $${values.length}`);
    }

    if (body.department !== undefined) {
      const department = validateDepartment(body.department);
      if (!department.ok) {
        return res.status(400).json({ error: department.error });
      }
      values.push(department.value);
      sets.push(`department = $${values.length}`);
    }

    if (body.password !== undefined) {
      const password = validatePassword(body.password);
      if (!password.ok) {
        return res.status(400).json({ error: password.error });
      }
      values.push(await bcrypt.hash(password.value, 10));
      sets.push(`password_hash = $${values.length}`);
    }

    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") {
        return res
          .status(400)
          .json({ error: "isActive must be true or false." });
      }
      values.push(body.isActive);
      sets.push(`is_active = $${values.length}`);
    }

    if (sets.length === 0) {
      return res.status(400).json({ error: "No valid changes supplied." });
    }

    const previousResult = await pool.query<StaffUserRow>(
      `SELECT id, name, username, role, department, is_active, last_login_at, created_at
       FROM staff_users WHERE id = $1 AND role = 'manager'`,
      [id],
    );
    const previous = previousResult.rows[0];
    if (!previous) {
      return res.status(404).json({ error: "Manager not found." });
    }

    sets.push("updated_at = NOW()");
    values.push(id);

    const { rows } = await pool.query<StaffUserRow>(
      `UPDATE staff_users
       SET ${sets.join(", ")}
       WHERE id = $${values.length} AND role = 'manager'
       RETURNING id, name, username, role, department, is_active, last_login_at, created_at`,
      values,
    );

    if (!rows[0]) {
      return res.status(404).json({ error: "Manager not found." });
    }
    const after = toUser(rows[0]);
    if (!after) {
      return res.status(404).json({ error: "Manager not found." });
    }
    const oldParts: Record<string, string | null> = {};
    const newParts: Record<string, string | null> = {};
    if (after.name !== previous.name) {
      oldParts.name = previous.name;
      newParts.name = after.name;
    }
    if (after.department !== previous.department) {
      oldParts.section = previous.department;
      newParts.section = after.department;
    }
    if (after.isActive !== previous.is_active) {
      oldParts.status = previous.is_active ? "Active" : "Inactive";
      newParts.status = after.isActive ? "Active" : "Inactive";
    }
    if (body.password !== undefined) {
      oldParts.password = "(previous)";
      newParts.password = "(changed)";
    }
    await recordActivity(pool, {
      actor: getAuthenticatedUser(req),
      action: "edit",
      area: "People",
      entityType: "manager",
      department: after.department ?? previous.department,
      oldValue: Object.keys(oldParts).length ? activitySummary(oldParts) : null,
      newValue: Object.keys(newParts).length ? activitySummary(newParts) : null,
    });
    return res.json({ manager: after });
  }),
);

router.delete(
  "/managers/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid manager ID." });
    }

    const existing = await pool.query<Pick<StaffUserRow, "id" | "name" | "username" | "department">>(
      `SELECT id, name, username, department
       FROM staff_users
       WHERE id = $1 AND role = 'manager'`,
      [id],
    );
    if (!existing.rows[0]) {
      return res.status(404).json({ error: "Manager not found." });
    }

    const entryCount = await pool.query<CountRow>(
      "SELECT count(*)::int AS count FROM work_entries WHERE manager_id = $1",
      [id],
    );
    if ((entryCount.rows[0]?.count ?? 0) > 0) {
      return res.status(409).json({
        error: `${existing.rows[0].name} has submitted production entries. Disable the account instead.`,
      });
    }

    try {
      await pool.query(
        "DELETE FROM staff_users WHERE id = $1 AND role = 'manager'",
        [id],
      );
      await recordActivity(pool, {
        actor: getAuthenticatedUser(req),
        action: "delete",
        area: "People",
        entityType: "manager",
        department: existing.rows[0].department,
        oldValue: activitySummary({
          name: existing.rows[0].name,
          "login ID": existing.rows[0].username,
          section: existing.rows[0].department,
        }),
      });
      return res.status(204).end();
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        return res.status(409).json({
          error: "This manager has production entries. Disable the account instead.",
        });
      }
      throw error;
    }
  }),
);

// ---------------------------------------------------------------------------
// Employees
// ---------------------------------------------------------------------------

router.get(
  "/employees",
  asyncHandler(async (req, res) => {
    const department = req.query.department
      ? normalizeDepartment(req.query.department)
      : null;

    if (department && !isDepartment(department)) {
      return res.status(400).json({ error: "Invalid department filter." });
    }

    const pagination = paginationFromQuery(req.query);
    const search = String(req.query.search || "").trim();
    const values: unknown[] = [department];
    let where = "WHERE ($1::text IS NULL OR department = $1)";
    if (search) {
      values.push(`%${search}%`);
      where += ` AND name ILIKE $${values.length}`;
    }
    const page = pageSuffix(pagination, values.length);
    const { rows } = await pool.query<EmployeeRow>(
      `SELECT id, name, department, is_active, created_at
       FROM employees
       ${where}
       ORDER BY is_active DESC, department ASC, name ASC${page.sql}`,
      [...values, ...page.params],
    );
    const pageRows = pagination.limit ? rows.slice(0, pagination.limit) : rows;
    const operationMap = await loadEmployeeOperations(
      pool,
      pageRows.map((row) => row.id),
    );

    res.json({
      employees: pageRows.map((row) =>
        toEmployee(row, operationMap.get(row.id) ?? []),
      ),
      hasMore: hasMoreRows(rows, pagination),
    });
  }),
);

router.post(
  "/employees",
  asyncHandler(async (req, res) => {
    const body = requestBody(req);
    const name = validateName(body.name, "Employee name");
    const department = validateDepartment(body.department);

    if (!name.ok) return res.status(400).json({ error: name.error });
    if (!department.ok) {
      return res.status(400).json({ error: department.error });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const operationIds = await validateOperationIds(
        client,
        body.operationIds,
        department.value,
      );
      if (!operationIds.ok) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: operationIds.error });
      }

      const { rows } = await client.query<EmployeeRow>(
        `INSERT INTO employees (name, department)
         VALUES ($1, $2)
         RETURNING id, name, department, is_active, created_at`,
        [name.value, department.value],
      );

      const employee = rows[0];
      if (!employee) {
        throw new Error("Employee was not returned after creation.");
      }

      await replaceEmployeeOperations(
        client,
        employee.id,
        operationIds.value,
      );
      await recordActivity(client, {
        actor: getAuthenticatedUser(req),
        action: "create",
        area: "People",
        entityType: "employee",
        department: employee.department,
        newValue: activitySummary({
          name: employee.name,
          section: employee.department,
          "assigned operations": operationIds.value.length,
        }),
      });
      await client.query("COMMIT");

      const operationMap = await loadEmployeeOperations(pool, [employee.id]);
      return res.status(201).json({
        employee: toEmployee(employee, operationMap.get(employee.id) ?? []),
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }),
);

router.patch(
  "/employees/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid employee ID." });
    }

    const body = requestBody(req);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const existingResult = await client.query<EmployeeRow>(
        `SELECT id, name, department, is_active, created_at
         FROM employees
         WHERE id = $1
         FOR UPDATE`,
        [id],
      );
      const existing = existingResult.rows[0];
      if (!existing) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Employee not found." });
      }

      let desiredDepartment: Department = existing.department;
      const sets: string[] = [];
      const values: unknown[] = [];

      if (body.name !== undefined) {
        const name = validateName(body.name, "Employee name");
        if (!name.ok) {
          await client.query("ROLLBACK");
          return res.status(400).json({ error: name.error });
        }
        values.push(name.value);
        sets.push(`name = $${values.length}`);
      }

      if (body.department !== undefined) {
        const department = validateDepartment(body.department);
        if (!department.ok) {
          await client.query("ROLLBACK");
          return res.status(400).json({ error: department.error });
        }
        desiredDepartment = department.value;
        values.push(department.value);
        sets.push(`department = $${values.length}`);
      }

      if (body.isActive !== undefined) {
        if (typeof body.isActive !== "boolean") {
          await client.query("ROLLBACK");
          return res
            .status(400)
            .json({ error: "isActive must be true or false." });
        }
        values.push(body.isActive);
        sets.push(`is_active = $${values.length}`);
      }

      const requestedOperations =
        body.operationIds !== undefined ? body.operationIds : undefined;
      const shouldValidateOperations =
        requestedOperations !== undefined ||
        desiredDepartment !== existing.department;

      let operationIdsResult: Awaited<
        ReturnType<typeof validateOperationIds>
      > = { ok: true, value: [] };

      if (shouldValidateOperations) {
        if (
          requestedOperations === undefined &&
          desiredDepartment !== existing.department
        ) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            error: `Select at least one operation for this ${desiredDepartment} employee.`,
          });
        }

        operationIdsResult = await validateOperationIds(
          client,
          requestedOperations,
          desiredDepartment,
        );
      }

      if (!operationIdsResult.ok) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: operationIdsResult.error });
      }

      if (sets.length === 0 && !shouldValidateOperations) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "No valid changes supplied." });
      }

      let updated: EmployeeRow = existing;

      if (sets.length > 0) {
        sets.push("updated_at = NOW()");
        values.push(id);

        const { rows } = await client.query<EmployeeRow>(
          `UPDATE employees
           SET ${sets.join(", ")}
           WHERE id = $${values.length}
           RETURNING id, name, department, is_active, created_at`,
          values,
        );
        if (!rows[0]) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Employee not found." });
        }
        updated = rows[0];
      }

      const oldParts: Record<string, string | null> = {};
      const newParts: Record<string, string | null> = {};
      if (updated.name !== existing.name) {
        oldParts.name = existing.name;
        newParts.name = updated.name;
      }
      if (updated.department !== existing.department) {
        oldParts.section = existing.department;
        newParts.section = updated.department;
      }
      if (updated.is_active !== existing.is_active) {
        oldParts.status = existing.is_active ? "Active" : "Inactive";
        newParts.status = updated.is_active ? "Active" : "Inactive";
      }

      const beforeOps = shouldValidateOperations
        ? await loadEmployeeOperations(client, [existing.id])
        : new Map<string, { name: string }[]>();
      const beforeNames = (beforeOps.get(existing.id) ?? [])
        .map((operation) => operation.name)
        .join(", ");

      if (shouldValidateOperations) {
        await replaceEmployeeOperations(
          client,
          updated.id,
          operationIdsResult.value,
        );
        const afterOpsMap = await loadEmployeeOperations(client, [updated.id]);
        const afterNames = (afterOpsMap.get(updated.id) ?? [])
          .map((operation) => operation.name)
          .join(", ");
        if (afterNames !== beforeNames) {
          oldParts["assigned operations"] = beforeNames || "(none)";
          newParts["assigned operations"] = afterNames || "(none)";
        }
      }

      if (Object.keys(oldParts).length > 0) {
        await recordActivity(client, {
          actor: getAuthenticatedUser(req),
          action: "edit",
          area: "People",
          entityType: "employee",
          department: updated.department,
          oldValue: activitySummary(oldParts),
          newValue: activitySummary(newParts),
        });
      }

      await client.query("COMMIT");
      const operationMap = await loadEmployeeOperations(pool, [updated.id]);
      return res.json({
        employee: toEmployee(updated, operationMap.get(updated.id) ?? []),
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }),
);

router.delete(
  "/employees/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid employee ID." });
    }

    const existing = await pool.query<Pick<EmployeeRow, "id" | "name" | "department">>(
      `SELECT id, name, department
       FROM employees
       WHERE id = $1`,
      [id],
    );
    if (!existing.rows[0]) {
      return res.status(404).json({ error: "Employee not found." });
    }

    const entryCount = await pool.query<CountRow>(
      "SELECT count(*)::int AS count FROM work_entries WHERE employee_id = $1",
      [id],
    );
    if ((entryCount.rows[0]?.count ?? 0) > 0) {
      return res.status(409).json({
        error: `${existing.rows[0].name} has submitted production entries. Disable the employee instead.`,
      });
    }

    try {
      await pool.query("DELETE FROM employees WHERE id = $1", [id]);
      await recordActivity(pool, {
        actor: getAuthenticatedUser(req),
        action: "delete",
        area: "People",
        entityType: "employee",
        department: existing.rows[0].department,
        oldValue: activitySummary({
          name: existing.rows[0].name,
          section: existing.rows[0].department,
        }),
      });
      return res.status(204).end();
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        return res.status(409).json({
          error: "This employee has production entries. Disable the employee instead.",
        });
      }
      throw error;
    }
  }),
);

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

router.get(
  "/operations",
  asyncHandler(async (req, res) => {
    const pagination = paginationFromQuery(req.query);
    const page = pageSuffix(pagination, 0);
    const { rows } = await pool.query<OperationRow>(
      `SELECT id, name, department, is_active, created_at
       FROM operations
       ORDER BY is_active DESC, department ASC, name ASC${page.sql}`,
      page.params,
    );
    const pageRows = pagination.limit ? rows.slice(0, pagination.limit) : rows;
    res.json({
      operations: pageRows.map(toOperation),
      hasMore: hasMoreRows(rows, pagination),
    });
  }),
);

router.post(
  "/operations",
  asyncHandler(async (req, res) => {
    const body = requestBody(req);
    const name = validateName(body.name, "Operation name", 60);
    const department = validateDepartment(body.department);

    if (!name.ok) return res.status(400).json({ error: name.error });
    if (!department.ok) {
      return res.status(400).json({ error: department.error });
    }

    try {
      const { rows } = await pool.query<OperationRow>(
        `INSERT INTO operations (name, department)
         VALUES ($1, $2)
         RETURNING id, name, department, is_active, created_at`,
        [name.value, department.value],
      );
      await recordActivity(pool, {
        actor: getAuthenticatedUser(req),
        action: "create",
        area: "People",
        entityType: "work step",
        department: department.value,
        newValue: activitySummary({ name: name.value, section: department.value }),
      });
      return res.status(201).json({ operation: toOperation(rows[0]) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return res.status(409).json({
          error: "That operation already exists for this department.",
        });
      }
      throw error;
    }
  }),
);

router.patch(
  "/operations/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid operation ID." });
    }

    const body = requestBody(req);
    const sets: string[] = [];
    const values: unknown[] = [];

    if (body.name !== undefined) {
      const name = validateName(body.name, "Operation name", 60);
      if (!name.ok) return res.status(400).json({ error: name.error });
      values.push(name.value);
      sets.push(`name = $${values.length}`);
    }

    if (body.department !== undefined) {
      const department = validateDepartment(body.department);
      if (!department.ok) {
        return res.status(400).json({ error: department.error });
      }
      values.push(department.value);
      sets.push(`department = $${values.length}`);
    }

    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") {
        return res
          .status(400)
          .json({ error: "isActive must be true or false." });
      }
      values.push(body.isActive);
      sets.push(`is_active = $${values.length}`);
    }

    if (sets.length === 0) {
      return res.status(400).json({ error: "No valid changes supplied." });
    }

    const previousResult = await pool.query<OperationRow>(
      `SELECT id, name, department, is_active, created_at FROM operations WHERE id = $1`,
      [id],
    );
    const previous = previousResult.rows[0];
    if (!previous) {
      return res.status(404).json({ error: "Operation not found." });
    }

    sets.push("updated_at = NOW()");
    values.push(id);

    try {
      const { rows } = await pool.query<OperationRow>(
        `UPDATE operations
         SET ${sets.join(", ")}
         WHERE id = $${values.length}
         RETURNING id, name, department, is_active, created_at`,
        values,
      );

      if (!rows[0]) {
        return res.status(404).json({ error: "Operation not found." });
      }
      const after = toOperation(rows[0]);
      const oldParts: Record<string, string | null> = {};
      const newParts: Record<string, string | null> = {};
      if (after.name !== previous.name) {
        oldParts.name = previous.name;
        newParts.name = after.name;
      }
      if (after.department !== previous.department) {
        oldParts.section = previous.department;
        newParts.section = after.department;
      }
      if (after.isActive !== previous.is_active) {
        oldParts.status = previous.is_active ? "Active" : "Inactive";
        newParts.status = after.isActive ? "Active" : "Inactive";
      }
      await recordActivity(pool, {
        actor: getAuthenticatedUser(req),
        action: "edit",
        area: "People",
        entityType: "work step",
        department: after.department,
        oldValue: Object.keys(oldParts).length ? activitySummary(oldParts) : null,
        newValue: Object.keys(newParts).length ? activitySummary(newParts) : null,
      });
      return res.json({ operation: after });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return res.status(409).json({
          error: "That operation already exists for this department.",
        });
      }
      throw error;
    }
  }),
);

const REPORT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const REPORT_DAY_MS = 86_400_000;

function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !REPORT_DATE_PATTERN.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function dateKeyToUtc(key: string): number {
  const [year, month, day] = key.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function utcKey(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

function todayInKolkata(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

// ---------------------------------------------------------------------------
// Production lot override (main admin password required)
// ---------------------------------------------------------------------------

router.get(
  "/lots",
  requireAdminManagePassword,
  asyncHandler(async (req, res) => {
    const status = String(req.query.status || "all").trim().toLowerCase();
    if (status !== "all" && status !== "active" && status !== "completed") {
      return res.status(400).json({ error: "Invalid lot status filter." });
    }

    const search = String(req.query.search || "").trim();
    const pagination = paginationFromQuery(req.query);
    const params: unknown[] = [];
    let where = "";

    if (status !== "all") {
      params.push(status);
      where += `${where ? " AND" : " WHERE"} p.status = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      where += `${where ? " AND" : " WHERE"} (
        p.lot_number ILIKE $${params.length}
        OR s.name ILIKE $${params.length}
        OR s.username ILIKE $${params.length}
      )`;
    }

    const page = pageSuffix(pagination, params.length);
    const { rows } = await pool.query<AdminProductionLotRow>(
      `SELECT p.id, p.manager_id, p.department, p.lot_number,
              p.meter::double precision AS meter,
              p.width::double precision AS width,
              p.panel::double precision AS panel,
              p.remarks, p.quantity, p.status, p.is_dump_lot, p.created_at, p.updated_at, p.completed_at,
              s.name AS manager_name,
              s.username AS manager_username,
              s.department AS manager_department,
              (SELECT count(*)::int FROM work_entries e WHERE e.production_lot_id = p.id) AS entry_count
       FROM production_lots p
       JOIN staff_users s ON s.id = p.manager_id
       ${where}
       ORDER BY p.updated_at DESC, p.created_at DESC${page.sql}`,
      [...params, ...page.params],
    );

    if (rows.length === 0) {
      return res.json({ lots: [], hasMore: false });
    }

    const ids = rows.map((row) => row.id);
    const steps = await pool.query<{ production_lot_id: string; operation_name: string }>(
      `SELECT DISTINCT w.production_lot_id, o.name AS operation_name
       FROM work_entries w
       JOIN operations o ON o.id = w.operation_id
       WHERE w.production_lot_id = ANY($1::uuid[])`,
      [ids],
    );

    const completedByLot = new Map<string, string[]>();
    for (const step of steps.rows) {
      const names = completedByLot.get(step.production_lot_id) ?? [];
      names.push(step.operation_name);
      completedByLot.set(step.production_lot_id, names);
    }

    const pageRows = pagination.limit ? rows.slice(0, pagination.limit) : rows;
    return res.json({
      lots: pageRows.map((row) =>
        toAdminProductionLot(row, completedByLot.get(row.id) ?? [])
      ),
      hasMore: hasMoreRows(rows, pagination),
    });
  }),
);

router.patch(
  "/lots/:lotId",
  requireAdminManagePassword,
  asyncHandler(async (req, res) => {
    const { lotId } = req.params;
    if (!isUuid(lotId)) {
      return res.status(400).json({ error: "Invalid lot ID." });
    }

    const body = requestBody(req);
    const hasQuantity = body.quantity !== undefined;
    const hasLotNo = body.lotNo !== undefined;

    if (!hasQuantity && !hasLotNo) {
      return res.status(400).json({
        error: "Provide a quantity or a lot number to update.",
      });
    }

    const quantity = hasQuantity ? Number(body.quantity) : null;
    if (hasQuantity && (!isPositiveInteger(quantity) || quantity! > 1_000_000)) {
      return res.status(400).json({
        error: "Quantity must be a whole number from 1 to 1,000,000.",
      });
    }

    let lotNo: string | null = null;
    if (hasLotNo) {
      const raw = String(body.lotNo ?? "").trim();
      if (raw.length < 1 || raw.length > 40 || !/^[aAbB]*\d+[aAbB]*$/.test(raw)) {
        return res.status(400).json({
          error:
            "Lot number can contain only digits and the letters A or B before or after them.",
        });
      }
      lotNo = raw;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const existing = await client.query<
        Pick<AdminProductionLotRow, "id" | "lot_number" | "department" | "status" | "quantity" | "is_dump_lot">
      >(
        "SELECT id, lot_number, department, status, quantity, is_dump_lot FROM production_lots WHERE id = $1 FOR UPDATE",
        [lotId],
      );

      if (!existing.rows[0]) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Production lot not found." });
      }
      if (existing.rows[0].is_dump_lot) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "Dump lots cannot be renamed or edited directly. Their quantities are managed from uncompleted folding.",
        });
      }
      if (lotNo && isReservedLotNumber(lotNo)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: reservedLotError(lotNo) });
      }

      if (lotNo && existing.rows[0].status === "active") {
        const duplicate = await client.query<CountRow>(
          `SELECT count(*)::int AS count
           FROM production_lots
           WHERE department = $1 AND status = 'active'
             AND lower(lot_number) = lower($2) AND id <> $3`,
          [existing.rows[0].department, lotNo, lotId],
        );
        if ((duplicate.rows[0]?.count ?? 0) > 0) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "That lot number is already used by another active lot.",
          });
        }
      }

      const sets = ["updated_at = NOW()"];
      const values: unknown[] = [];
      if (quantity !== null) {
        values.push(quantity);
        sets.push(`quantity = $${values.length}`);
      }
      if (lotNo !== null) {
        values.push(lotNo);
        sets.push(`lot_number = $${values.length}`);
      }
      values.push(lotId);

      try {
        await client.query(
          `UPDATE production_lots SET ${sets.join(", ")} WHERE id = $${values.length}`,
          values,
        );
      } catch (updateError) {
        if (isUniqueViolation(updateError)) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "That lot number is already used by another active lot.",
          });
        }
        throw updateError;
      }

      if (quantity !== null) {
        await client.query(
          `UPDATE work_entries
           SET quantity = $1
           WHERE production_lot_id = $2`,
          [quantity, lotId],
        );
      }
      if (lotNo !== null) {
        await client.query(
          `UPDATE work_entries
           SET lot_no = $1
           WHERE production_lot_id = $2`,
          [lotNo, lotId],
        );
      }

      const updated = await client.query<AdminProductionLotRow>(
        `SELECT p.id, p.manager_id, p.department, p.lot_number,
                p.meter::double precision AS meter,
                  p.width::double precision AS width,
                p.panel::double precision AS panel,
                p.remarks, p.quantity, p.status, p.created_at, p.updated_at, p.completed_at,
                s.name AS manager_name,
                s.username AS manager_username,
                s.department AS manager_department,
                (SELECT count(*)::int FROM work_entries e WHERE e.production_lot_id = p.id) AS entry_count
         FROM production_lots p
         JOIN staff_users s ON s.id = p.manager_id
         WHERE p.id = $1`,
        [lotId],
      );

      const row = updated.rows[0];
      if (!row) {
        throw new Error("Updated production lot could not be loaded.");
      }

      const steps = await client.query<{ operation_name: string }>(
        `SELECT DISTINCT o.name AS operation_name
         FROM work_entries w
         JOIN operations o ON o.id = w.operation_id
         WHERE w.production_lot_id = $1`,
        [lotId],
      );

      const beforeLot = existing.rows[0];
      await recordActivity(client, {
        actor: getAuthenticatedUser(req),
        action: "edit",
        area: "Manage lots",
        entityType: "production lot",
        department: row.department,
        lotNo: row.lot_number,
        oldValue: activitySummary({
          "lot no.": beforeLot.lot_number,
          quantity: beforeLot.quantity,
          status: beforeLot.status,
        }),
        newValue: activitySummary({
          "lot no.": row.lot_number,
          quantity: row.quantity,
          status: row.status,
        }),
      });

      await client.query("COMMIT");
      return res.json({
        lot: toAdminProductionLot(
          row,
          steps.rows.map((step) => step.operation_name),
        ),
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }),
);

router.delete(
  "/lots/:lotId",
  requireAdminManagePassword,
  asyncHandler(async (req, res) => {
    const { lotId } = req.params;
    if (!isUuid(lotId)) {
      return res.status(400).json({ error: "Invalid lot ID." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const existing = await client.query<
        Pick<AdminProductionLotRow, "id" | "lot_number" | "status" | "department" | "quantity" | "is_dump_lot">
      >(
        "SELECT id, lot_number, status, department, quantity, is_dump_lot FROM production_lots WHERE id = $1 FOR UPDATE",
        [lotId],
      );

      const lot = existing.rows[0];
      if (!lot) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Production lot not found." });
      }
      if (lot.is_dump_lot) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "Dump lots cannot be deleted." });
      }

      if (lot.status !== "active") {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: "Completed lots cannot be deleted. Only uncompleted lots can be removed.",
        });
      }

      const entryCount = await client.query<CountRow>(
        "SELECT count(*)::int AS count FROM work_entries WHERE production_lot_id = $1",
        [lotId],
      );
      await client.query(
        "DELETE FROM work_entries WHERE production_lot_id = $1",
        [lotId],
      );
      await client.query("DELETE FROM production_lots WHERE id = $1", [lotId]);
      await recordActivity(client, {
        actor: getAuthenticatedUser(req),
        action: "delete",
        area: "Manage lots",
        entityType: "production lot",
        department: lot.department,
        lotNo: lot.lot_number,
        oldValue: activitySummary({
          "lot no.": lot.lot_number,
          quantity: lot.quantity,
          "saved entries": entryCount.rows[0]?.count ?? 0,
        }),
      });
      await client.query("COMMIT");

      return res.json({ deletedLotNumber: lot.lot_number });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }),
);

// ---------------------------------------------------------------------------
// Work entries
// ---------------------------------------------------------------------------

router.get(
  "/entries/report",
  asyncHandler(async (req, res) => {
    const date = req.query.date;
    const department = req.query.department
      ? normalizeDepartment(req.query.department)
      : null;

    if (!isDateKey(date)) {
      return res.status(400).json({
        error: "Choose a report date in YYYY-MM-DD format.",
      });
    }

    if (
      department === null &&
      typeof req.query.department === "string" &&
      req.query.department.trim() !== ""
    ) {
      return res.status(400).json({ error: "Invalid department filter." });
    }

    if (department && !isDepartment(department)) {
      return res.status(400).json({ error: "Invalid department filter." });
    }

    const today = todayInKolkata();
    if (date > today) {
      return res.status(400).json({
        error: "Reports cannot be generated for a future date.",
      });
    }

    const oldestAllowed = utcKey(dateKeyToUtc(today) - 30 * REPORT_DAY_MS);
    if (date < oldestAllowed) {
      return res.status(400).json({
        error: "Reports are limited to the last 31 calendar days.",
      });
    }

    const values: Array<string> = [date];
    let where =
      "WHERE DATE(w.created_at AT TIME ZONE 'Asia/Kolkata') = $1::date";

    if (department) {
      values.push(department);
      where += ` AND w.department = $${values.length}`;
    }

    const { rows } = await pool.query<WorkEntryRow>(
      `${ENTRY_SELECT} ${where} ORDER BY w.created_at ASC`,
      values,
    );

    return res.json({ entries: rows.map(toEntry) });
  }),
);

router.get(
  "/reports/production",
  asyncHandler(async (req, res) => {
    const from = req.query.from;
    const to = req.query.to;
    const status = String(req.query.status || "").trim().toLowerCase();
    const departmentQuery = req.query.department;
    const operationId = String(req.query.operationId || "all").trim();

    if (!isDateKey(from) || !isDateKey(to)) {
      return res.status(400).json({
        error: "Choose the report start and end dates in YYYY-MM-DD format.",
      });
    }
    if (from > to) {
      return res.status(400).json({
        error: "The start date cannot be after the end date.",
      });
    }

    const today = todayInKolkata();
    if (to > today) {
      return res.status(400).json({
        error: "Reports cannot be generated for future dates.",
      });
    }

    const inclusiveDays = (dateKeyToUtc(to) - dateKeyToUtc(from)) / 86_400_000 + 1;
    if (inclusiveDays > 31) {
      return res.status(400).json({
        error: "The selected report period cannot exceed 31 calendar days.",
      });
    }

    if (status !== "completed" && status !== "uncompleted") {
      return res.status(400).json({
        error: "Choose Completed or Uncompleted.",
      });
    }

    const department =
      typeof departmentQuery === "string" && departmentQuery.trim()
        ? normalizeDepartment(departmentQuery)
        : null;

    if (
      department === null &&
      typeof departmentQuery === "string" &&
      departmentQuery.trim()
    ) {
      return res.status(400).json({ error: "Invalid department filter." });
    }
    if (department && !isDepartment(department)) {
      return res.status(400).json({ error: "Invalid department filter." });
    }

    if (
      operationId !== "all" &&
      !isUuid(operationId)
    ) {
      return res.status(400).json({ error: "Invalid operation selection." });
    }

    const report = await buildEmployeeReport(pool, {
      from,
      to,
      department: (department ?? "ALL") as Department | "ALL",
      operationId,
      status,
    });

    return res.json({
      file: {
        filename: report.filename,
        contentType: report.contentType,
        base64: report.base64,
      },
    });
  }),
);

router.get(
  "/reports/dump",
  asyncHandler(async (req, res) => {
    const from = req.query.from;
    const to = req.query.to;
    if (!isDateKey(from) || !isDateKey(to)) {
      return res.status(400).json({
        error: "Choose the report start and end dates in YYYY-MM-DD format.",
      });
    }
    if (from > to) {
      return res.status(400).json({
        error: "The start date cannot be after the end date.",
      });
    }
    if (to > todayInKolkata()) {
      return res.status(400).json({
        error: "Reports cannot be generated for future dates.",
      });
    }
    const inclusiveDays = (dateKeyToUtc(to) - dateKeyToUtc(from)) / 86_400_000 + 1;
    if (inclusiveDays > 31) {
      return res.status(400).json({
        error: "The selected report period cannot exceed 31 calendar days.",
      });
    }
    const department =
      typeof req.query.department === "string" && req.query.department.trim()
        ? normalizeDepartment(req.query.department)
        : null;
    if (
      department === null &&
      typeof req.query.department === "string" &&
      req.query.department.trim()
    ) {
      return res.status(400).json({ error: "Invalid department filter." });
    }
    if (department && !isDepartment(department)) {
      return res.status(400).json({ error: "Invalid department filter." });
    }

    const report = await buildDumpReport(pool, {
      from,
      to,
      department: (department ?? "ALL") as Department | "ALL",
    });
    return res.json({
      file: {
        filename: report.filename,
        contentType: report.contentType,
        base64: report.base64,
      },
    });
  }),
);

router.get(
  "/entries",
  asyncHandler(async (req, res) => {
    const department = req.query.department
      ? normalizeDepartment(req.query.department)
      : null;

    if (department && !isDepartment(department)) {
      return res.status(400).json({ error: "Invalid department filter." });
    }

    const search = String(req.query.search || "").trim();
    const pagination = paginationFromQuery(req.query);
    const values: unknown[] = [];
    const conditions: string[] = [];

    if (department) {
      values.push(department);
      conditions.push(`w.department = $${values.length}`);
    }

    if (search) {
      values.push(`%${search}%`);
      conditions.push(`w.lot_no ILIKE $${values.length}`);
    }

    const where = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const page = pageSuffix(pagination, values.length);
    const { rows } = await pool.query<WorkEntryRow>(
      `${ENTRY_SELECT} ${where} ORDER BY w.created_at DESC${page.sql}`,
      [...values, ...page.params],
    );
    const pageRows = pagination.limit ? rows.slice(0, pagination.limit) : rows;

    res.json({
      entries: pageRows.map(toEntry),
      hasMore: hasMoreRows(rows, pagination),
    });
  }),
);

router.patch(
  "/entries/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const employeeId = String(requestBody(req).employeeId || "").trim();

    if (!isUuid(id)) {
      return res.status(400).json({ error: "Invalid work entry ID." });
    }
    if (!isUuid(employeeId)) {
      return res.status(400).json({ error: "Select an employee." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const existingResult = await client.query<{
        id: string;
        employee_id: string;
        employee_name: string;
        department: Department;
        lot_no: string;
      }>(
        `${ENTRY_SELECT} WHERE w.id = $1 FOR UPDATE OF w`,
        [id],
      );
      const existing = existingResult.rows[0];
      if (!existing) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Work entry not found." });
      }

      const employeeResult = await client.query<{
        id: string;
        name: string;
        department: Department;
        is_active: boolean;
      }>(
        `SELECT id, name, department, is_active
         FROM employees
         WHERE id = $1`,
        [employeeId],
      );
      const employee = employeeResult.rows[0];
      if (
        !employee ||
        !employee.is_active ||
        employee.department !== existing.department
      ) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "That employee is not active in this entry's section.",
        });
      }

      if (employee.id !== existing.employee_id) {
        await client.query(
          `UPDATE work_entries SET employee_id = $1 WHERE id = $2`,
          [employee.id, existing.id],
        );
      }

      await recordActivity(client, {
        actor: getAuthenticatedUser(req),
        action: "edit",
        area: "Work entries",
        entityType: "work entry",
        department: existing.department,
        lotNo: existing.lot_no,
        oldValue: activitySummary({ employee: existing.employee_name }),
        newValue: activitySummary({ employee: employee.name }),
      });

      const updated = await client.query<WorkEntryRow>(
        `${ENTRY_SELECT} WHERE w.id = $1`,
        [id],
      );

      await client.query("COMMIT");
      return res.json({ entry: toEntry(updated.rows[0]) });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }),
);

export default router;
