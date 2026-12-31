import type { Pool, PoolClient } from "pg";

import type { Department, StaffUser } from "../types";
import { activitySummary, recordActivity } from "./activity";

type Db = Pool | PoolClient;

export class DumpLotError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type DumpContribution = {
  sourceLotId: string;
  sourceLotNo: string;
  pieces: number;
};

export type DumpLotInfo = {
  dumpLotId: string;
  dumpLotNo: string;
  total: number;
  completed: number;
  uncompleted: number;
  contributions: DumpContribution[];
};

/** Returns the thousand-series base (1000, 2000, …) for a numeric lot number. */
export function lotSeriesBase(raw: string): number | null {
  const trimmed = String(raw ?? "").trim();
  if (!/^[0-9]{1,10}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 1000) return null;
  return Math.floor(value / 1000) * 1000;
}

/** Round thousand numbers are reserved for dump lots. */
export function isReservedLotNumber(raw: string): boolean {
  const trimmed = String(raw ?? "").trim();
  if (!/^[0-9]{4,10}$/.test(trimmed)) return false;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value % 1000 === 0;
}

export const reservedLotError = (lotNo: string) =>
  `Lot number ${lotNo} is reserved for a dump lot and cannot be created, renamed, deleted or reused.`;

export async function loadDumpInfo(db: Db, dumpLotId: string): Promise<DumpLotInfo | null> {
  const lotResult = await db.query<{ id: string; lot_number: string; quantity: number }>(
    `SELECT id, lot_number, quantity FROM public.production_lots WHERE id = $1`,
    [dumpLotId],
  );
  const lot = lotResult.rows[0];
  if (!lot) return null;

  const completedResult = await db.query<{ completed: number | string }>(
    `SELECT COALESCE(SUM(w.quantity), 0)::int AS completed
     FROM public.work_entries w
     JOIN public.operations o ON o.id = w.operation_id
     WHERE w.production_lot_id = $1 AND lower(o.name) = 'completed'`,
    [dumpLotId],
  );
  const contributionsResult = await db.query<{
    source_lot_id: string;
    source_lot_no: string;
    pieces: number | string;
  }>(
    `SELECT source_lot_id, source_lot_no, pieces
     FROM public.dump_lot_contributions
     WHERE dump_lot_id = $1
     ORDER BY created_at ASC`,
    [dumpLotId],
  );

  const total = Number(lot.quantity);
  const completed = Number(completedResult.rows[0]?.completed ?? 0);
  return {
    dumpLotId: lot.id,
    dumpLotNo: lot.lot_number,
    total,
    completed,
    uncompleted: Math.max(0, total - completed),
    contributions: contributionsResult.rows.map((row) => ({
      sourceLotId: row.source_lot_id,
      sourceLotNo: row.source_lot_no,
      pieces: Number(row.pieces),
    })),
  };
}

export async function ensureDumpLot(
  client: PoolClient,
  department: Department,
  seriesBase: number,
  managerId: string,
  actor: StaffUser,
): Promise<{ id: string; lot_number: string; quantity: number; is_dump_lot: boolean }> {
  const lotNumber = String(seriesBase);
  const existing = await client.query<{
    id: string;
    lot_number: string;
    quantity: number;
    is_dump_lot: boolean;
  }>(
    `SELECT id, lot_number, quantity, is_dump_lot
     FROM public.production_lots
     WHERE department = $1 AND lower(lot_number) = lower($2)
     ORDER BY created_at DESC
     LIMIT 1
     FOR UPDATE`,
    [department, lotNumber],
  );
  const row = existing.rows[0];
  if (row) {
    if (!row.is_dump_lot) {
      throw new DumpLotError(
        `Lot ${lotNumber} is already used by an existing normal lot. It cannot be overwritten by a dump lot.`,
        409,
      );
    }
    return row;
  }

  const created = await client.query<{
    id: string;
    lot_number: string;
    quantity: number;
    is_dump_lot: boolean;
  }>(
    `INSERT INTO public.production_lots
       (manager_id, department, lot_number, meter, width, panel,
        remarks, quantity, status, is_dump_lot)
     VALUES ($1, $2, $3, 0, 0, 0, $4, 0, 'active', true)
     RETURNING id, lot_number, quantity, is_dump_lot`,
    [managerId, department, lotNumber, `Dump lot for series ${seriesBase}`],
  );
  const dumpLot = created.rows[0];
  await recordActivity(client, {
    actor,
    action: "create",
    area: "Production lots",
    entityType: "dump lot",
    department,
    lotNo: dumpLot.lot_number,
    newValue: activitySummary({
      "lot no.": dumpLot.lot_number,
      "dump lot": true,
      quantity: 0,
      "series base": seriesBase,
    }),
  });
  return dumpLot;
}

/**
 * Synchronises a normal lot's uncompleted folding pieces with its series dump lot.
 * `oldUncompleted` is 0 when Folding is saved for the first time; on later edits
 * pass the previous uncompleted count so only the difference is applied.
 */
export async function syncDumpContribution(
  client: PoolClient,
  sourceLot: { id: string; lot_number: string; department: Department },
  oldUncompleted: number,
  newUncompleted: number,
  managerId: string,
  actor: StaffUser,
): Promise<DumpLotInfo | null> {
  if (oldUncompleted === newUncompleted) return null;
  const base = lotSeriesBase(sourceLot.lot_number);
  if (base === null) return null;

  let dumpLot: { id: string; lot_number: string; quantity: number; is_dump_lot: boolean } | null = null;
  if (newUncompleted > 0) {
    dumpLot = await ensureDumpLot(client, sourceLot.department, base, managerId, actor);
  } else {
    const found = await client.query<{
      id: string;
      lot_number: string;
      quantity: number;
      is_dump_lot: boolean;
    }>(
      `SELECT id, lot_number, quantity, is_dump_lot
       FROM public.production_lots
       WHERE department = $1 AND lower(lot_number) = lower($2) AND is_dump_lot = true
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [sourceLot.department, String(base)],
    );
    dumpLot = found.rows[0] ?? null;
  }
  if (!dumpLot) return null;

  const before = await loadDumpInfo(client, dumpLot.id);
  if (!before) return null;

  const oldPieces =
    before.contributions.find((item) => item.sourceLotId === sourceLot.id)?.pieces ?? 0;
  const delta = newUncompleted - oldUncompleted;
  const newPieces = oldPieces + delta;
  if (newPieces < 0) {
    throw new DumpLotError(
      `Cannot reduce dump lot ${dumpLot.lot_number} below zero for lot ${sourceLot.lot_number}.`,
      409,
    );
  }
  const newTotal = Number(dumpLot.quantity) + delta;
  if (newTotal < 0 || newTotal < before.completed) {
    throw new DumpLotError(
      `Cannot reduce dump lot ${dumpLot.lot_number}: ${before.completed} pcs are already completed there.`,
      409,
    );
  }

  await client.query(
    `UPDATE public.production_lots SET quantity = $1, updated_at = NOW() WHERE id = $2`,
    [newTotal, dumpLot.id],
  );
  await client.query(
    `INSERT INTO public.dump_lot_contributions
       (dump_lot_id, source_lot_id, source_lot_no, pieces)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (dump_lot_id, source_lot_id)
     DO UPDATE SET pieces = EXCLUDED.pieces,
                   source_lot_no = EXCLUDED.source_lot_no,
                   updated_at = NOW()`,
    [dumpLot.id, sourceLot.id, sourceLot.lot_number, newPieces],
  );

  await recordActivity(client, {
    actor,
    action: "edit",
    area: "Production lots",
    entityType: "dump lot",
    department: sourceLot.department,
    lotNo: dumpLot.lot_number,
    oldValue: activitySummary({
      "total uncompleted": before.total,
      "source lot": sourceLot.lot_number,
      "from source": oldPieces,
    }),
    newValue: activitySummary({
      "total uncompleted": newTotal,
      "source lot": sourceLot.lot_number,
      "from source": newPieces,
      "dump completed": before.completed,
      "dump uncompleted": Math.max(0, newTotal - before.completed),
    }),
  });

  return loadDumpInfo(client, dumpLot.id);
}
