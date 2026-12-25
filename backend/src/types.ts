export const DEPARTMENTS = ["PETTICOAT", "RMG"] as const;

export type Department = (typeof DEPARTMENTS)[number];
export type StaffRole = "admin" | "manager";
export type FoldingStatus = "finished" | "unfinished";
export type Timestamp = Date | string;

/**
 * Shape returned by the API. Timestamps are normalized to ISO strings by the
 * serializers before they are sent to the mobile app.
 */
export interface StaffUser {
  id: string;
  name: string;
  username: string;
  role: StaffRole;
  department: Department | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Employee {
  id: string;
  name: string;
  department: Department;
  isActive: boolean;
  createdAt: string;
  operations: Operation[];
}

export interface Operation {
  id: string;
  name: string;
  department: Department;
  isActive: boolean;
  createdAt: string;
}

export interface WorkEntry {
  id: string;
  employeeId: string;
  employeeName: string;
  managerId: string;
  managerName: string;
  operationId: string;
  operationName: string;
  lotNo: string;
  quantity: number;
  department: Department;
  createdAt: string;
  foldingStatus: FoldingStatus | null;
}

export interface StaffUserRow {
  id: string;
  name: string;
  username: string;
  role: StaffRole;
  department: Department | null;
  is_active: boolean;
  last_login_at: Timestamp | null;
  created_at: Timestamp;
}

export interface LoginUserRow extends StaffUserRow {
  password_hash: string;
}

export interface EmployeeBaseRow {
  id: string;
  name: string;
  department: Department;
  is_active: boolean;
}

export interface EmployeeRow extends EmployeeBaseRow {
  created_at: Timestamp;
}

export interface OperationBaseRow {
  id: string;
  name: string;
  department: Department;
  is_active: boolean;
}

export interface OperationRow extends OperationBaseRow {
  created_at: Timestamp;
}

export interface ProductionLot {
  id: string;
  managerId: string;
  department: Department;
  lotNo: string;
  meter: number;
  width: number;
  panel: number;
  remarks: string | null;
  quantity: number;
  status: "active" | "completed";
  currentStage: string;
  completedOperations: string[];
  availableOperations: string[];
  createdAt: string;
  completedAt: string | null;
}

export interface AdminProductionLot extends ProductionLot {
  managerName: string;
  managerUsername: string;
  managerDepartment: Department;
  entryCount: number;
}

export interface AdminProductionLotRow extends ProductionLotRow {
  manager_name: string;
  manager_username: string;
  manager_department: Department;
  entry_count: string | number;
}

export interface ProductionLotRow {
  id: string;
  manager_id: string;
  department: Department;
  lot_number: string;
  meter: number;
  width: number;
  panel: number;
  remarks: string | null;
  quantity: number;
  status: "active" | "completed";
  created_at: Timestamp;
  completed_at: Timestamp | null;
}

export interface WorkEntryRow {
  id: string;
  employee_id: string;
  employee_name: string;
  manager_id: string;
  manager_name: string;
  operation_id: string;
  operation_name: string;
  lot_no: string;
  quantity: number;
  department: Department;
  created_at: Timestamp;
  folding_status: FoldingStatus | null;
}

export interface CountRow {
  count: number;
}

export interface TodaySummaryRow {
  entries: number;
  pieces: number;
}

export interface TransportName {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TransportNameRow {
  id: string;
  name: string;
  is_active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ManagerAssignment {
  id: string;
  managerId: string;
  managerName: string;
  managerUsername: string;
  department: Department;
  workStep: string;
  lotNo: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ManagerAssignmentRow {
  id: string;
  manager_id: string;
  manager_name: string;
  manager_username: string;
  department: Department;
  work_step: string;
  lot_no: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface TransportEntry {
  id: string;
  sheetId: string;
  slNo: number;
  lrNo: string;
  nagNo: number;
  baleNos: string[];
  baleCount: number;
  status: "Claimed" | "Unclaimed";
  createdAt: string;
  updatedAt: string;
}

export interface TransportEntryRow {
  id: string;
  sheet_id: string;
  sl_no: number;
  lr_no: string;
  nag_no: number;
  bale_nos: string[];
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface TransportSheet {
  id: string;
  serialId: number;
  sheetDate: string;
  sheetAt: string;
  department: Department;
  managerId: string;
  managerName: string;
  transportNameId: string;
  transportName: string;
  entries: TransportEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface TransportReportRow {
  slNo: number;
  lrNo: string;
  transportName: string;
  sheetSerialId: number;
  managerName: string;
  department: Department;
}

export type ActivityAction = "create" | "edit" | "delete" | "assign";

export interface ActivityRecord {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: StaffRole;
  occurredAt: string;
  department: Department | null;
  area: string;
  action: ActivityAction;
  entityType: string;
  lotNo: string | null;
  lrNo: string | null;
  oldValue: string | null;
  newValue: string | null;
}

export interface ActivityRow {
  id: string | number;
  actor_id: string;
  actor_name: string;
  actor_role: StaffRole;
  occurred_at: Timestamp;
  department: Department | null;
  area: string;
  action: ActivityAction;
  entity_type: string;
  lot_no: string | null;
  lr_no: string | null;
  old_value: string | null;
  new_value: string | null;
}
