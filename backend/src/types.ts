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
  foldingPcs: number | null;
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
  isDumpLot: boolean;
  dumpCompleted: number | null;
  dumpUncompleted: number | null;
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
  is_dump_lot: boolean;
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
  folding_pcs: number | null;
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

export interface GrnSettings {
  prefix: string;
  financialYear: string;
  validUntilMonth: string;
  updatedAt: string;
  updatedByName: string | null;
}

export interface GrnSettingsRow {
  prefix: string;
  financial_year: string;
  valid_until_month: string;
  updated_at: Timestamp;
  updated_by_name: string | null;
}

export interface GrnItem {
  id: string;
  name: string;
  itemCode: string;
  unitOfMeasure: string;
  alternateUnit: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GrnItemRow {
  id: string;
  name: string;
  item_code: string;
  unit_of_measure: string;
  alternate_unit: string | null;
  is_active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface GrnShade {
  id: string;
  grnBaleId: string;
  shadeNo: string;
  itemCode: string;
  quantity: number;
}

export interface GrnShadeRow {
  id: string;
  grn_bale_id: string;
  shade_no: string;
  item_code: string;
  quantity: number | string;
}

export interface GrnBale {
  id: string;
  grnId: string;
  lrNo: string;
  baleNo: string;
  transportName: string;
  itemId: string;
  itemName: string;
  itemCode: string;
  unit: string;
  cancelled: boolean;
  shades: GrnShade[];
}

export interface GrnBaleRow {
  id: string;
  grn_id: string;
  lr_no: string;
  bale_no: string;
  transport_name: string;
  item_id: string;
  item_name: string;
  item_code: string;
  unit: string;
  cancelled: boolean;
}

export interface Grn {
  id: string;
  serialNo: number;
  grnNo: string;
  prefix: string;
  financialYear: string;
  grnDate: string;
  department: Department;
  managerId: string;
  managerName: string;
  status: "active" | "cancelled";
  editReason: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  baleCount: number;
}

export interface GrnDetail extends Grn {
  bales: GrnBale[];
}

export interface GrnRow {
  id: string;
  serial_no: number;
  grn_no: string;
  prefix: string;
  financial_year: string;
  grn_date: Date | string;
  department: Department;
  manager_id: string;
  manager_name: string;
  status: "active" | "cancelled";
  edit_reason: string | null;
  cancel_reason: string | null;
  cancelled_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  bale_count: number | string;
}

export interface GrnReportRow {
  slNo: number;
  grnNo: string;
  grnDate: string;
  lrNo: string;
  transportName: string;
  baleNo: string;
  itemName: string;
  itemCode: string;
  shadeNo: string;
  quantity: number;
  unit: string;
}

export interface GssSettings {
  financialYear: string;
  validUntilMonth: string;
  updatedAt: string;
  updatedByName: string | null;
}

export interface GssSettingsRow {
  financial_year: string;
  valid_until_month: string;
  updated_at: Timestamp;
  updated_by_name: string | null;
}

export interface GssLotSeries {
  id: string;
  baseNumber: number;
  isActive: boolean;
  allocatedCount: number;
  nextLotNumber: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface GssLotSeriesRow {
  id: string;
  base_number: number;
  is_active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
  allocated_count: number | string;
}

export interface Gss {
  id: string;
  serialNo: number;
  gssNo: string;
  financialYear: string;
  gssDate: string;
  department: Department;
  managerId: string;
  managerName: string;
  status: "active" | "cancelled";
  editReason: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  rowCount: number;
  totalMeters: number;
}

export interface GssEntry {
  id: string;
  gssId: string;
  grnShadeId: string;
  grnNo: string;
  baleNo: string;
  itemCode: string;
  shadeNo: string;
  meter: number;
  lotNumber: string;
  seriesId: string;
  cancelled: boolean;
}

export interface GssDetail extends Gss {
  rows: GssEntry[];
}

export interface GssRow {
  id: string;
  serial_no: number;
  gss_no: string;
  financial_year: string;
  gss_date: Date | string;
  department: Department;
  manager_id: string;
  manager_name: string;
  status: "active" | "cancelled";
  edit_reason: string | null;
  cancel_reason: string | null;
  cancelled_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  row_count: number | string;
  total_meters: number | string;
}

export interface GssEntryRow {
  id: string;
  gss_id: string;
  grn_shade_id: string;
  grn_no: string;
  bale_no: string;
  item_code: string;
  shade_no: string;
  meter: number | string;
  lot_number: string;
  series_id: string;
  cancelled: boolean;
}

export interface GssMeterOption {
  grnShadeId: string;
  grnNo: string;
  baleNo: string;
  itemCode: string;
  shadeNo: string;
  meter: number;
  unit: string;
}

export interface GssReportRow {
  slNo: number;
  gssNo: string;
  gssDate: string;
  lotNumber: string;
  itemCode: string;
  shadeNo: string;
  meter: number;
}
