import type { Pool, PoolClient } from "pg";

import type {
  ActivityAction,
  ActivityRecord,
  ActivityRow,
  Department,
  StaffRole,
  Timestamp,
} from "../types";

type Queryable = Pool | PoolClient;

export type ActivityInput = {
  actor: { id: string; name: string; role: StaffRole };
  action: ActivityAction;
  area: string;
  entityType: string;
  department?: Department | null;
  lotNo?: string | null;
  lrNo?: string | null;
  oldValue?: string | null;
  newValue?: string | null;
};

/** Human-readable "field: value; field: value" summary for activity values. */
export function activitySummary(
  fields: Record<string, string | number | boolean | null | undefined>,
): string {
  return Object.entries(fields)
    .map(([key, value]) => {
      const text =
        value === null || value === undefined || value === "" ? "(blank)" : String(value);
      return `${key}: ${text}`;
    })
    .join("; ");
}

export async function recordActivity(db: Queryable, input: ActivityInput): Promise<void> {
  await db.query(
    `INSERT INTO public.activity_log (
       actor_id, actor_name, actor_role, department, area, action,
       entity_type, lot_no, lr_no, old_value, new_value
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      input.actor.id,
      input.actor.name,
      input.actor.role,
      input.department ?? null,
      input.area,
      input.action,
      input.entityType,
      input.lotNo ?? null,
      input.lrNo ?? null,
      input.oldValue ?? null,
      input.newValue ?? null,
    ],
  );
}

export function toActivity(row: ActivityRow): ActivityRecord {
  return {
    id: String(row.id),
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorRole: row.actor_role,
    occurredAt:
      (row.occurred_at as Timestamp) instanceof Date
        ? (row.occurred_at as Date).toISOString()
        : new Date(row.occurred_at).toISOString(),
    department: row.department,
    area: row.area,
    action: row.action,
    entityType: row.entity_type,
    lotNo: row.lot_no,
    lrNo: row.lr_no,
    oldValue: row.old_value,
    newValue: row.new_value,
  };
}
