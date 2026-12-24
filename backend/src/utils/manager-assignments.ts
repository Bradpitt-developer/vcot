import type { Pool, PoolClient } from "pg";

import type { ManagerAssignment, ManagerAssignmentRow, Timestamp } from "../types";

type Queryable = Pool | PoolClient;

const ASSIGNMENT_SELECT = `
  SELECT a.id, a.manager_id, s.name AS manager_name, s.username AS manager_username,
         a.department, a.work_step, a.lot_no, a.created_at, a.updated_at
  FROM public.manager_assignments a
  JOIN public.staff_users s ON s.id = a.manager_id
`;

function iso(value: Timestamp): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function toManagerAssignment(row: ManagerAssignmentRow): ManagerAssignment {
  return {
    id: row.id,
    managerId: row.manager_id,
    managerName: row.manager_name,
    managerUsername: row.manager_username,
    department: row.department,
    workStep: row.work_step,
    lotNo: row.lot_no,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export async function loadManagerAssignments(
  db: Queryable,
  managerId: string,
): Promise<ManagerAssignment[]> {
  const result = await db.query<ManagerAssignmentRow>(
    `${ASSIGNMENT_SELECT} WHERE a.manager_id = $1
     ORDER BY lower(trim(a.work_step)), a.lot_no NULLS FIRST, a.created_at`,
    [managerId],
  );
  return result.rows.map(toManagerAssignment);
}

export async function loadAllAssignments(
  db: Queryable,
  options?: { managerId?: string; limit?: number; offset?: number },
): Promise<{ assignments: ManagerAssignment[]; hasMore: boolean }> {
  const params: unknown[] = [];
  const clauses: string[] = [];
  if (options?.managerId) {
    params.push(options.managerId);
    clauses.push(`a.manager_id = $${params.length}`);
  }
  const limit = options?.limit ?? 100;
  const offset = options?.offset ?? 0;
  params.push(limit + 1);
  const limitParam = params.length;
  params.push(offset);
  const offsetParam = params.length;

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const result = await db.query<ManagerAssignmentRow>(
    `${ASSIGNMENT_SELECT} ${where}
     ORDER BY lower(trim(a.work_step)), a.lot_no NULLS FIRST, a.created_at
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    params,
  );
  const hasMore = result.rows.length > limit;
  return {
    assignments: result.rows.slice(0, limit).map(toManagerAssignment),
    hasMore,
  };
}

/** True if the manager holds a matching (step, lot?) assignment. */
export function allowsStepAndLot(
  assignments: ManagerAssignment[],
  step: string,
  lotNo?: string | null,
): boolean {
  const wantedStep = step.trim().toLowerCase();
  const wantedLot = lotNo?.trim().toLowerCase() ?? null;
  return assignments.some((assignment) => {
    if (assignment.workStep.trim().toLowerCase() !== wantedStep) return false;
    if (assignment.lotNo === null) return true;
    return wantedLot !== null && assignment.lotNo.trim().toLowerCase() === wantedLot;
  });
}

export function hasTransportAccess(assignments: ManagerAssignment[]): boolean {
  return assignments.some((assignment) => assignment.workStep.trim().toLowerCase() === "transport");
}
