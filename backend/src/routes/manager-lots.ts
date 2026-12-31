import express, { type Request, type Response } from "express";

import { pool } from "../db";
import {
  authenticate,
  getAuthenticatedUser,
  requireRole,
} from "../middleware/auth";
import type {
  ProductionLotRow,
} from "../types";
import { activitySummary, recordActivity } from "../utils/activity";
import {
  DumpLotError,
  isReservedLotNumber,
  loadDumpInfo,
  lotSeriesBase,
  reservedLotError,
  syncDumpContribution,
} from "../utils/dump-lot";
import { asyncHandler } from "../utils/http";
import {
  allowsStepAndLot,
  loadManagerAssignments,
} from "../utils/manager-assignments";
import { managerScope } from "../utils/manager-scope";
import {
  guidedWorkflowState,
  GUIDED_OPERATIONS,
  MIDDLE_OPERATIONS,
} from "../utils/guided-workflow";
import { toEntry, toProductionLot } from "../utils/serializers";
import {
  cleanText,
  isPositiveInteger,
  isUuid,
} from "../utils/validation";

const router = express.Router();

router.use(authenticate, requireRole("manager"));

const MIDDLE_SET = new Set(MIDDLE_OPERATIONS.map((operation) => operation.toLowerCase()));

type RequestBody = Record<string, unknown>;
type Params = Record<string, string>;

function bodyOf(req: Request): RequestBody {
  return (req.body ?? {}) as RequestBody;
}

function paramsOf(req: Request): Params {
  return req.params as Params;
}

function numericInput(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function requestManagerScope(req: Request, res: Response) {
  return managerScope(req, res);
}

async function loadLotsWithProgress(department: string) {
  const lotResult = await pool.query<ProductionLotRow>(
    `SELECT id, manager_id, department, lot_number,
            meter::double precision AS meter,
            width::double precision AS width,
            panel::double precision AS panel,
            remarks, quantity, status, is_dump_lot, created_at, updated_at, completed_at
     FROM production_lots
     WHERE department = $1 AND status = 'active'
     ORDER BY created_at ASC`,
    [department],
  );

  if (lotResult.rows.length === 0) return [];

  const ids = lotResult.rows.map((lot) => lot.id);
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

  const dumpIds = lotResult.rows
    .filter((lot) => lot.is_dump_lot)
    .map((lot) => lot.id);
  const dumpCompletedResult = dumpIds.length
    ? await pool.query<{ production_lot_id: string; completed: number | string }>(
        `SELECT w.production_lot_id, COALESCE(SUM(w.quantity), 0)::int AS completed
         FROM work_entries w
         JOIN operations o ON o.id = w.operation_id
         WHERE w.production_lot_id = ANY($1::uuid[]) AND lower(o.name) = 'completed'
         GROUP BY w.production_lot_id`,
        [dumpIds],
      )
    : { rows: [] as Array<{ production_lot_id: string; completed: number | string }> };
  const dumpCompleted = new Map(
    dumpCompletedResult.rows.map((row) => [row.production_lot_id, Number(row.completed)]),
  );

  return lotResult.rows.map((lot) =>
    toProductionLot(
      lot,
      completedByLot.get(lot.id) ?? [],
      lot.is_dump_lot
        ? {
            completed: dumpCompleted.get(lot.id) ?? 0,
            uncompleted: Math.max(0, Number(lot.quantity) - (dumpCompleted.get(lot.id) ?? 0)),
          }
        : null,
    ),
  );
}

function foldingCountsFromEntry(
  foldingStatus: "finished" | "unfinished" | null,
  foldingPcs: number | null,
  quantity: number,
): { completedFolding: number; unfinishedFolding: number } {
  const entered = foldingPcs === null || foldingPcs === undefined ? null : Number(foldingPcs);
  if (entered === null) {
    return foldingStatus === "unfinished"
      ? { completedFolding: 0, unfinishedFolding: quantity }
      : { completedFolding: quantity, unfinishedFolding: 0 };
  }
  return foldingStatus === "unfinished"
    ? {
        completedFolding: Math.max(0, quantity - entered),
        unfinishedFolding: entered,
      }
    : {
        completedFolding: entered,
        unfinishedFolding: Math.max(0, quantity - entered),
      };
}

async function loadCompletedLotFolding(
  db: import("pg").Pool | import("pg").PoolClient,
  scope: { id: string; department: import("../types").Department },
  lotNumber: string,
) {
  const assignments = await loadManagerAssignments(db, scope.id);
  const lotResult = await db.query<ProductionLotRow>(
    `SELECT id, manager_id, department, lot_number,
            meter::double precision AS meter,
            width::double precision AS width,
            panel::double precision AS panel,
            remarks, quantity, status, is_dump_lot, created_at, updated_at, completed_at
     FROM production_lots
     WHERE department = $1 AND status = 'completed'
       AND lower(lot_number) = lower($2)
     ORDER BY completed_at DESC NULLS LAST, created_at DESC
     LIMIT 1`,
    [scope.department, lotNumber],
  );
  const lot = lotResult.rows[0];
  if (!lot) return null;
  if (!allowsStepAndLot(assignments, "Folding", lot.lot_number)) {
    return { forbidden: true as const };
  }

  const entryResult = await db.query<{
    id: string;
    folding_status: "finished" | "unfinished" | null;
    folding_pcs: number | null;
    updated_at: import("../types").Timestamp;
    employee_name: string;
  }>(
    `SELECT w.id, w.folding_status, w.folding_pcs,
            w.created_at AS updated_at,
            emp.name AS employee_name
     FROM work_entries w
     JOIN operations o ON o.id = w.operation_id
     JOIN employees emp ON emp.id = w.employee_id
     WHERE w.production_lot_id = $1 AND lower(o.name) = 'folding'
     ORDER BY w.created_at DESC, w.id DESC
     LIMIT 1`,
    [lot.id],
  );
  const entry = entryResult.rows[0];
  if (!entry) return null;

  const counts = foldingCountsFromEntry(
    entry.folding_status,
    entry.folding_pcs,
    lot.quantity,
  );
  return {
    lotId: lot.id,
    lotNo: lot.lot_number,
    quantity: lot.quantity,
    completedFolding: counts.completedFolding,
    unfinishedFolding: counts.unfinishedFolding,
    fullyCompleted: counts.unfinishedFolding === 0,
    employeeName: entry.employee_name,
    updatedAt: entry.updated_at instanceof Date
      ? entry.updated_at.toISOString()
      : new Date(entry.updated_at).toISOString(),
  };
}

router.get(
  "/lots/folding/:lotNumber",
  asyncHandler(async (req, res) => {
    const scope = requestManagerScope(req, res);
    if (!scope) return;
    const lotNumber = cleanText(req.params.lotNumber);
    if (!lotNumber || lotNumber.length > 40) {
      return res.status(400).json({ error: "Enter a valid lot number." });
    }
    const result = await loadCompletedLotFolding(pool, scope, lotNumber);
    if (!result) return res.json({ folding: null });
    if ("forbidden" in result && result.forbidden) {
      return res.status(403).json({
        error: "Your admin has not assigned the Folding work step and lot number to you.",
      });
    }
    res.json({ folding: result });
  }),
);

router.get(
  "/lots/:lotNumber",
  asyncHandler(async (req, res) => {
    const scope = requestManagerScope(req, res);
    if (!scope) return;

    const lotNumber = cleanText(req.params.lotNumber);
    if (!lotNumber || lotNumber.length > 40) {
      return res.status(400).json({ error: "Enter a valid lot number." });
    }

    const lotResult = await pool.query<ProductionLotRow>(
      `SELECT id, manager_id, department, lot_number,
              meter::double precision AS meter,
                width::double precision AS width,
              panel::double precision AS panel,
              remarks, quantity, status, is_dump_lot, created_at, updated_at, completed_at
       FROM production_lots
       WHERE department = $1
         AND status = 'active'
         AND lower(lot_number) = lower($2)
       LIMIT 1`,
      [scope.department, lotNumber],
    );

    const lot = lotResult.rows[0];
    if (!lot) return res.json({ lot: null });

    const steps = await pool.query<{ operation_name: string }>(
      `SELECT DISTINCT o.name AS operation_name
       FROM work_entries w
       JOIN operations o ON o.id = w.operation_id
       WHERE w.production_lot_id = $1`,
      [lot.id],
    );

    const dump = lot.is_dump_lot ? await loadDumpInfo(pool, lot.id) : null;
    return res.json({
      lot: toProductionLot(
        lot,
        steps.rows.map((step) => step.operation_name),
        dump ? { completed: dump.completed, uncompleted: dump.uncompleted } : null,
      ),
    });
  }),
);

router.get(
  "/lots",
  asyncHandler(async (req, res) => {
    const scope = requestManagerScope(req, res);
    if (!scope) return;

    const lots = await loadLotsWithProgress(scope.department);
    return res.json({ lots });
  }),
);

router.post(
  "/lots",
  asyncHandler(async (req, res) => {
    const scope = requestManagerScope(req, res);
    if (!scope) return;

    const body = bodyOf(req);
    const employeeId = String(body.employeeId || "").trim();
    const lotNumber = cleanText(body.lotNo);
    const meter = numericInput(body.meter);
    const width = numericInput(body.width);
    const panel = numericInput(body.panel);
    const remarks = cleanText(body.remarks);
    const quantity = Number(body.quantity);

    for (const [label, value] of Object.entries({ meter, width, panel })) {
      if (!Number.isFinite(value) || value < 0) {
        return res.status(400).json({
          error: `${label.charAt(0).toUpperCase() + label.slice(1)} must be zero or a positive number.`,
        });
      }
    }

    if (!isUuid(employeeId)) {
      return res.status(400).json({ error: "Please select an employee." });
    }
    if (!lotNumber || lotNumber.length > 40) {
      return res.status(400).json({
        error: "Lot number is required (maximum 40 characters).",
      });
    }
    if (isReservedLotNumber(lotNumber)) {
      return res.status(400).json({ error: reservedLotError(lotNumber) });
    }
    if (remarks.length > 300) {
      return res.status(400).json({
        error: "Remarks must be 300 characters or fewer.",
      });
    }
    if (!isPositiveInteger(quantity) || quantity > 1_000_000) {
      return res.status(400).json({
        error: "Quantity must be a whole number from 1 to 1,000,000.",
      });
    }

    const assignments = await loadManagerAssignments(pool, scope.id);
    if (!allowsStepAndLot(assignments, "Cutting", lotNumber)) {
      return res.status(403).json({
        error: "Your admin has not assigned Cutting for this lot number to you.",
      });
    }

    const cuttingResult = await pool.query<{ id: string }>(
      `SELECT id
       FROM operations
       WHERE department = $1
         AND lower(name) = lower($2)
         AND is_active = true
       LIMIT 1`,
      [scope.department, "Cutting"],
    );

    const cuttingOperation = cuttingResult.rows[0];
    if (!cuttingOperation) {
      return res.status(400).json({
        error: "Cutting operation is not available. Please ask admin to add it.",
      });
    }

    const employeeResult = await pool.query<{
      id: string;
      name: string;
      department: string;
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
      employee.department !== scope.department
    ) {
      return res.status(400).json({
        error: "That employee is not available in your section.",
      });
    }

    const existing = await pool.query<{ id: string }>(
      `SELECT id
       FROM production_lots
       WHERE department = $1
         AND lower(lot_number) = lower($2)
         AND status = 'active'
       LIMIT 1`,
      [scope.department, lotNumber],
    );

    if (existing.rows[0]) {
      return res.status(409).json({
        error: `Lot ${lotNumber} is currently in use. Complete it before reusing it.`,
      });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const inserted = await client.query<ProductionLotRow>(
        `INSERT INTO production_lots
           (manager_id, department, lot_number, meter, width, panel, remarks, quantity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, manager_id, department, lot_number,
                   meter::double precision AS meter,
                          width::double precision AS width,
                   panel::double precision AS panel,
                   remarks, quantity, status, is_dump_lot, created_at, updated_at, completed_at`,
        [
          scope.id,
          scope.department,
          lotNumber,
          meter,
          width,
          panel,
          remarks || null,
          quantity,
        ],
      );

      const lot = inserted.rows[0];
      if (!lot) {
        throw new Error("Production lot was not returned after creation.");
      }

      await client.query(
        `INSERT INTO work_entries
           (employee_id, manager_id, operation_id, department, lot_no, quantity, production_lot_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          employee.id,
          scope.id,
          cuttingOperation.id,
          scope.department,
          lotNumber,
          lot.quantity,
          lot.id,
        ],
      );

      await recordActivity(client, {
        actor: getAuthenticatedUser(req),
        action: "create",
        area: "Production lots",
        entityType: "production lot",
        department: scope.department,
        lotNo: lotNumber,
        newValue: activitySummary({
          "lot no.": lotNumber,
          "work step": "Cutting",
          employee: employee.name,
          pcs: quantity,
          meter,
          width,
          panel,
        }),
      });

      await client.query("COMMIT");
      return res.status(201).json({ lot: toProductionLot(lot, ["Cutting"]) });
    } catch (error: unknown) {
      await client.query("ROLLBACK");

      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: unknown }).code === "23505"
      ) {
        return res.status(409).json({
          error: `Lot ${lotNumber} is currently in use. Complete it before reusing it.`,
        });
      }

      throw error;
    } finally {
      client.release();
    }
  }),
);

router.post(
  "/lots/:lotId/steps",
  asyncHandler(async (req, res) => {
    const scope = requestManagerScope(req, res);
    if (!scope) return;

    const params = paramsOf(req);
    const lotId = String(params.lotId || "").trim();
    const body = bodyOf(req);
    const employeeId = String(body.employeeId || "").trim();
    const operationId = String(body.operationId || "").trim();
    const foldingStatusInput = body.foldingStatus;
    const foldingPcsInput = body.foldingPcs;

    if (
      foldingStatusInput !== undefined &&
      foldingStatusInput !== "finished" &&
      foldingStatusInput !== "unfinished"
    ) {
      return res.status(400).json({
        error: "Choose finished or unfinished folding.",
      });
    }

    if (!isUuid(lotId)) {
      return res.status(400).json({ error: "Invalid lot ID." });
    }
    if (!isUuid(employeeId)) {
      return res.status(400).json({ error: "Please select an employee." });
    }
    if (!isUuid(operationId)) {
      return res.status(400).json({ error: "Please select an operation." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const lotResult = await client.query<ProductionLotRow>(
        `SELECT id, manager_id, department, lot_number,
                meter::double precision AS meter,
                    width::double precision AS width,
                panel::double precision AS panel,
                remarks, quantity, status, is_dump_lot, created_at, updated_at, completed_at
         FROM production_lots
         WHERE id = $1 AND department = $2
         FOR UPDATE`,
        [lotId, scope.department],
      );

      const lot = lotResult.rows[0];
      if (!lot) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Production lot not found." });
      }
      if (lot.is_dump_lot) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error:
            "Dump lots are reserved for uncompleted folding. Record completed pieces using the dump lot entry instead of regular work steps.",
        });
      }
      if (lot.status !== "active") {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: "This lot is completed and locked.",
        });
      }

      const operationResult = await client.query<{
        id: string;
        name: string;
      }>(
        `SELECT id, name
         FROM operations
         WHERE id = $1
           AND department = $2
           AND is_active = true`,
        [operationId, scope.department],
      );

      const operation = operationResult.rows[0];
      if (!operation) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "That operation is not available in your section.",
        });
      }

      const guidedName = GUIDED_OPERATIONS.find(
        (candidate) => candidate.toLowerCase() === operation.name.trim().toLowerCase(),
      );
      if (!guidedName || guidedName === "Cutting") {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "Choose the next guided workflow operation.",
        });
      }

      const assignments = await loadManagerAssignments(client, scope.id);
      if (!allowsStepAndLot(assignments, guidedName, lot.lot_number)) {
        await client.query("ROLLBACK");
        return res.status(403).json({
          error: "Your admin has not assigned this work step and lot number to you.",
        });
      }

      const stepsResult = await client.query<{ operation_name: string }>(
        `SELECT DISTINCT o.name AS operation_name
         FROM work_entries w
         JOIN operations o ON o.id = w.operation_id
         WHERE w.production_lot_id = $1`,
        [lot.id],
      );

      const completed = stepsResult.rows.map((step) => step.operation_name);
      const state = guidedWorkflowState(completed);
      const allowed = state.availableOperations.map((operationName) =>
        operationName.toLowerCase(),
      );

      if (!allowed.includes(guidedName.toLowerCase())) {
        await client.query("ROLLBACK");
        const requiredMiddle = MIDDLE_OPERATIONS.join(", ");
        return res.status(400).json({
          error:
            guidedName === "Dhoka"
              ? `Complete ${requiredMiddle} before Dhoka.`
              : guidedName === "Folding"
                ? "Complete Dhoka before Folding."
                : `This step is not available yet. Complete ${state.availableOperations.join(" or ")} first.`,
        });
      }

      const employeeResult = await client.query<{
        id: string;
        name: string;
        department: string;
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
        employee.department !== scope.department
      ) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "That employee is not available in your section.",
        });
      }

      // Older mobile builds omit foldingStatus / foldingPcs; default them to a
      // fully finished Folding so their submissions keep working unchanged.
      const foldingStatus =
        guidedName === "Folding"
          ? (foldingStatusInput ?? "finished")
          : null;

      let foldingPcs: number | null = null;
      if (guidedName === "Folding") {
        if (foldingPcsInput === undefined || foldingPcsInput === null) {
          foldingPcs = lot.quantity;
        } else {
          const parsed = Number(foldingPcsInput);
          const label = foldingStatus === "finished" ? "finished" : "unfinished";
          if (!Number.isInteger(parsed) || parsed < 0 || parsed > lot.quantity) {
            await client.query("ROLLBACK");
            return res.status(400).json({
              error: `Enter how many pieces are ${label} (0 to ${lot.quantity}).`,
            });
          }
          foldingPcs = parsed;
        }
      }

      await client.query(
        `INSERT INTO work_entries
           (employee_id, manager_id, operation_id, department, lot_no, quantity, production_lot_id, folding_status, folding_pcs)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          employee.id,
          scope.id,
          operation.id,
          scope.department,
          lot.lot_number,
          lot.quantity,
          lot.id,
          foldingStatus,
          foldingPcs,
        ],
      );

      if (guidedName === "Folding") {
        const counts = foldingCountsFromEntry(
          foldingStatus,
          foldingPcs,
          lot.quantity,
        );
        await syncDumpContribution(
          client,
          lot,
          0,
          counts.unfinishedFolding,
          scope.id,
          getAuthenticatedUser(req),
        );
      }

      let updatedLot = lot;
      const newCompleted = [...completed, operation.name];
      const newState = guidedWorkflowState(newCompleted);

      if (newState.isComplete) {
        const completed = await client.query<ProductionLotRow>(
          `UPDATE production_lots
           SET status = 'completed',
               completed_at = NOW(),
               updated_at = NOW()
           WHERE id = $1
           RETURNING id, manager_id, department, lot_number,
                     meter::double precision AS meter,
                              width::double precision AS width,
                     panel::double precision AS panel,
                     remarks, quantity, status, is_dump_lot, created_at, updated_at, completed_at`,
          [lot.id],
        );
        updatedLot = completed.rows[0] ?? updatedLot;
      } else {
        const touched = await client.query<ProductionLotRow>(
          `UPDATE production_lots
           SET updated_at = NOW()
           WHERE id = $1
           RETURNING id, manager_id, department, lot_number,
                     meter::double precision AS meter,
                              width::double precision AS width,
                     panel::double precision AS panel,
                     remarks, quantity, status, is_dump_lot, created_at, updated_at, completed_at`,
          [lot.id],
        );
        updatedLot = touched.rows[0] ?? updatedLot;
      }

      await recordActivity(client, {
        actor: getAuthenticatedUser(req),
        action: "edit",
        area: "Production lots",
        entityType: "guided step",
        department: scope.department,
        lotNo: lot.lot_number,
        oldValue: activitySummary({
          "completed steps": completed.join(", ") || "(none)",
          status: lot.status,
        }),
        newValue: activitySummary({
          "completed steps": newCompleted.join(", "),
          "work step": operation.name,
          ...(foldingStatus
            ? {
                folding: foldingStatus,
                "folding pcs": foldingPcs,
                "finished pcs": foldingStatus === "finished" ? foldingPcs : (lot.quantity - (foldingPcs ?? lot.quantity)),
                "unfinished pcs": foldingStatus === "unfinished" ? foldingPcs : (lot.quantity - (foldingPcs ?? lot.quantity)),
              }
            : {}),
          employee: employee.name,
          pcs: lot.quantity,
          status: updatedLot.status,
        }),
      });

      await client.query("COMMIT");
      return res.status(201).json({ lot: toProductionLot(updatedLot, newCompleted) });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof DumpLotError) {
        return res.status(error.status).json({ error: error.message });
      }
      throw error;
    } finally {
      client.release();
    }
  }),
);

router.patch(
  "/lots/:lotId/folding",
  asyncHandler(async (req, res) => {
    const scope = requestManagerScope(req, res);
    if (!scope) return;

    const lotId = String(req.params.lotId || "").trim();
    if (!isUuid(lotId)) {
      return res.status(400).json({ error: "Invalid lot ID." });
    }

    const body = bodyOf(req);
    const hasCompleted = body.completedFolding !== undefined && body.completedFolding !== null;
    const hasUnfinished = body.unfinishedFolding !== undefined && body.unfinishedFolding !== null;
    if (!hasCompleted && !hasUnfinished) {
      return res.status(400).json({
        error: "Enter completed folding or unfinished folding pieces.",
      });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const lotResult = await client.query<ProductionLotRow>(
        `SELECT id, manager_id, department, lot_number,
                meter::double precision AS meter,
                width::double precision AS width,
                panel::double precision AS panel,
                remarks, quantity, status, is_dump_lot, created_at, updated_at, completed_at
         FROM production_lots
         WHERE id = $1 AND department = $2 AND status = 'completed'
         FOR UPDATE`,
        [lotId, scope.department],
      );
      const lot = lotResult.rows[0];
      if (!lot) {
        await client.query("ROLLBACK");
        return res.status(404).json({
          error: "Completed lot not found. Finish the lot before updating its folding.",
        });
      }

      const assignments = await loadManagerAssignments(client, scope.id);
      if (!allowsStepAndLot(assignments, "Folding", lot.lot_number)) {
        await client.query("ROLLBACK");
        return res.status(403).json({
          error: "Your admin has not assigned the Folding work step and lot number to you.",
        });
      }

      const rawCompleted = hasCompleted ? Number(body.completedFolding) : null;
      const rawUnfinished = hasUnfinished ? Number(body.unfinishedFolding) : null;
      if (
        (rawCompleted !== null &&
          (!Number.isInteger(rawCompleted) || rawCompleted < 0 || rawCompleted > lot.quantity)) ||
        (rawUnfinished !== null &&
          (!Number.isInteger(rawUnfinished) || rawUnfinished < 0 || rawUnfinished > lot.quantity))
      ) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: `Folding pieces must be whole numbers from 0 to ${lot.quantity}.`,
        });
      }

      let completedFolding: number;
      let unfinishedFolding: number;
      if (rawCompleted !== null && rawUnfinished !== null) {
        if (rawCompleted + rawUnfinished !== lot.quantity) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            error: `Completed folding and unfinished folding must add up to ${lot.quantity} pcs.`,
          });
        }
        completedFolding = rawCompleted;
        unfinishedFolding = rawUnfinished;
      } else if (rawCompleted !== null) {
        completedFolding = rawCompleted;
        unfinishedFolding = lot.quantity - rawCompleted;
      } else {
        unfinishedFolding = rawUnfinished!;
        completedFolding = lot.quantity - rawUnfinished!;
      }

      const entryResult = await client.query<{
        id: string;
        folding_status: "finished" | "unfinished" | null;
        folding_pcs: number | null;
      }>(
        `SELECT w.id, w.folding_status, w.folding_pcs
         FROM work_entries w
         JOIN operations o ON o.id = w.operation_id
         WHERE w.production_lot_id = $1 AND lower(o.name) = 'folding'
         ORDER BY w.created_at DESC, w.id DESC
         LIMIT 1
         FOR UPDATE OF w`,
        [lot.id],
      );
      const entry = entryResult.rows[0];
      if (!entry) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Folding entry not found for this lot." });
      }

      const before = foldingCountsFromEntry(
        entry.folding_status,
        entry.folding_pcs,
        lot.quantity,
      );
      const nextStatus = unfinishedFolding === 0 ? "finished" : "unfinished";
      const nextPcs = unfinishedFolding === 0 ? completedFolding : unfinishedFolding;

      await client.query(
        `UPDATE work_entries
         SET folding_status = $1, folding_pcs = $2
         WHERE id = $3`,
        [nextStatus, nextPcs, entry.id],
      );

      await syncDumpContribution(
        client,
        lot,
        before.unfinishedFolding,
        unfinishedFolding,
        scope.id,
        getAuthenticatedUser(req),
      );

      await recordActivity(client, {
        actor: getAuthenticatedUser(req),
        action: "edit",
        area: "Production lots",
        entityType: "folding revision",
        department: scope.department,
        lotNo: lot.lot_number,
        oldValue: activitySummary({
          "completed folding": before.completedFolding,
          "unfinished folding": before.unfinishedFolding,
        }),
        newValue: activitySummary({
          "completed folding": completedFolding,
          "unfinished folding": unfinishedFolding,
          status: unfinishedFolding === 0 ? "fully completed" : "completed lot",
        }),
      });

      await client.query("COMMIT");
      return res.json({
        folding: {
          lotId: lot.id,
          lotNo: lot.lot_number,
          quantity: lot.quantity,
          completedFolding,
          unfinishedFolding,
          fullyCompleted: unfinishedFolding === 0,
        },
      });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof DumpLotError) {
        return res.status(error.status).json({ error: error.message });
      }
      throw error;
    } finally {
      client.release();
    }
  }),
);

router.post(
  "/lots/:lotId/dump-entry",
  asyncHandler(async (req, res) => {
    const scope = requestManagerScope(req, res);
    if (!scope) return;
    const lotId = String(req.params.lotId || "").trim();
    const body = bodyOf(req);
    const employeeId = String(body.employeeId || "").trim();
    const completedQuantity = Number(body.completedQuantity);

    if (!isUuid(lotId)) {
      return res.status(400).json({ error: "Invalid lot ID." });
    }
    if (!isUuid(employeeId)) {
      return res.status(400).json({ error: "Please select an employee." });
    }
    if (
      body.completedQuantity === undefined ||
      body.completedQuantity === null ||
      !Number.isInteger(completedQuantity) ||
      completedQuantity < 0
    ) {
      return res.status(400).json({
        error: "Completed quantity must be a whole number, 0 or more.",
      });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const lotResult = await client.query<ProductionLotRow>(
        `SELECT id, manager_id, department, lot_number,
                meter::double precision AS meter,
                width::double precision AS width,
                panel::double precision AS panel,
                remarks, quantity, status, is_dump_lot, created_at, updated_at, completed_at
         FROM production_lots
         WHERE id = $1 AND department = $2 AND is_dump_lot = true
         FOR UPDATE`,
        [lotId, scope.department],
      );
      const lot = lotResult.rows[0];
      if (!lot) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Dump lot not found." });
      }

      const assignments = await loadManagerAssignments(client, scope.id);
      if (!allowsStepAndLot(assignments, "Folding", lot.lot_number)) {
        await client.query("ROLLBACK");
        return res.status(403).json({
          error: "Your admin has not assigned the Folding work step and lot number to you.",
        });
      }

      const employeeResult = await client.query<{
        id: string;
        name: string;
        department: string;
        is_active: boolean;
      }>(`SELECT id, name, department, is_active FROM employees WHERE id = $1`, [employeeId]);
      const employee = employeeResult.rows[0];
      if (!employee || !employee.is_active || employee.department !== scope.department) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "That employee is not available in your section.",
        });
      }

      const info = await loadDumpInfo(client, lot.id);
      if (!info) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Dump lot not found." });
      }
      if (completedQuantity > info.uncompleted) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: `Completed cannot be more than the remaining uncompleted quantity (${info.uncompleted}).`,
        });
      }

      if (completedQuantity > 0) {
        const operationResult = await client.query<{ id: string }>(
          `SELECT id FROM operations
           WHERE department = $1 AND is_active = true AND lower(name) = 'completed'
           LIMIT 1`,
          [scope.department],
        );
        const operation = operationResult.rows[0];
        if (!operation) {
          await client.query("ROLLBACK");
          return res.status(503).json({
            error: "Completed operation is not configured. Re-run the database schema.",
          });
        }
        await client.query(
          `INSERT INTO work_entries
             (employee_id, manager_id, operation_id, department, lot_no, quantity, production_lot_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            employee.id,
            scope.id,
            operation.id,
            scope.department,
            lot.lot_number,
            completedQuantity,
            lot.id,
          ],
        );
        await client.query(`UPDATE production_lots SET updated_at = NOW() WHERE id = $1`, [lot.id]);

        await recordActivity(client, {
          actor: getAuthenticatedUser(req),
          action: "edit",
          area: "Production lots",
          entityType: "dump lot entry",
          department: scope.department,
          lotNo: lot.lot_number,
          oldValue: activitySummary({
            "dump completed": info.completed,
            "dump uncompleted": info.uncompleted,
          }),
          newValue: activitySummary({
            "dump completed": info.completed + completedQuantity,
            "dump uncompleted": Math.max(0, info.uncompleted - completedQuantity),
            employee: employee.name,
            pcs: completedQuantity,
          }),
        });
      }

      await client.query("COMMIT");
      const updated = await loadDumpInfo(pool, lot.id);
      return res.json({
        lot: toProductionLot(lot, [], {
          completed: updated?.completed ?? info.completed + completedQuantity,
          uncompleted: updated?.uncompleted ?? Math.max(0, info.uncompleted - completedQuantity),
        }),
        dump: updated,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof DumpLotError) {
        return res.status(error.status).json({ error: error.message });
      }
      throw error;
    } finally {
      client.release();
    }
  }),
);

export default router;
