export type Department = "PETTICOAT" | "RMG";
export type UserRole = "admin" | "manager";
export type FoldingStatus = "finished" | "unfinished";

export type SessionUser = {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  department: Department | null;
  isActive?: boolean;
  createdAt?: string;
};

export type AdminAccount = {
  id: string;
  name: string;
  username: string;
  role: "admin";
  department: null;
  isActive: boolean;
  createdAt: string;
  lastLoginAt?: string | null;
};

export type CreateAdminInput = {
  name: string;
  username: string;
  password: string;
};

export type Manager = {
  id: string;
  name: string;
  username: string;
  role: "manager";
  department: Department;
  isActive: boolean;
  lastLoginAt?: string | null;
  createdAt: string;
};

export type Employee = {
  id: string;
  name: string;
  department: Department;
  isActive: boolean;
  createdAt: string;
  operations: Operation[];
};

export type Operation = {
  id: string;
  name: string;
  department: Department;
  isActive: boolean;
  createdAt: string;
};

export type WorkEntry = {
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
  foldingStatus?: FoldingStatus | null;
  foldingPcs?: number | null;
};

export type LoginResult = {
  token: string;
  user: SessionUser;
};

export type ProductionLot = {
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
};

export type CreateProductionLotInput = {
  employeeId: string;
  lotNo: string;
  meter: number;
  width: number;
  panel: number;
  remarks?: string;
  quantity: number;
};

export type AdminProductionLot = ProductionLot & {
  managerName: string;
  managerUsername: string;
  managerDepartment: Department;
  entryCount: number;
};

export type CompletedLotFolding = {
  lotId: string;
  lotNo: string;
  quantity: number;
  completedFolding: number;
  unfinishedFolding: number;
  fullyCompleted: boolean;
  employeeName: string;
  updatedAt: string;
};

export type GrnItem = {
  id: string;
  name: string;
  itemCode: string;
  unitOfMeasure: string;
  alternateUnit: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type GrnBaleOption = {
  lrNo: string;
  transportName: string;
  sheetSerialId: number;
  department: Department;
};

export type GrnShade = {
  id: string;
  grnBaleId: string;
  shadeNo: string;
  itemCode: string;
  quantity: number;
};

export type GrnBale = {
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
};

export type Grn = {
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
};

export type GrnDetail = Grn & { bales: GrnBale[] };

export type GrnConfig = {
  prefix: string;
  financialYear: string;
  validUntilMonth: string;
  expired: boolean;
  grnNo: string;
  date: string;
  items: GrnItem[];
};

export type GrnBaleInput = {
  lrNo: string;
  baleNo: string;
  itemId: string;
  unit: string;
  shades: { quantity: number }[];
};

export type GssSettings = {
  financialYear: string;
  validUntilMonth: string;
  updatedAt: string;
  updatedByName: string | null;
};

export type GssLotSeries = {
  id: string;
  baseNumber: number;
  isActive: boolean;
  allocatedCount: number;
  nextLotNumber: number | null;
  createdAt: string;
  updatedAt: string;
};

export type GssMeterOption = {
  grnShadeId: string;
  grnNo: string;
  baleNo: string;
  itemCode: string;
  shadeNo: string;
  meter: number;
  unit: string;
};

export type GssRow = {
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
};

export type Gss = {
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
};

export type GssDetail = Gss & { rows: GssRow[] };

export type GssConfig = {
  financialYear: string;
  validUntilMonth: string;
  expired: boolean;
  gssNo: string;
  date: string;
  series: GssLotSeries[];
};

export type ManagerAssignment = {
  id: string;
  managerId: string;
  managerName: string;
  managerUsername: string;
  department: Department;
  workStep: string;
  lotNo: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TransportName = {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type TransportEntry = {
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
};

export type TransportSheet = {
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
};

export type ManagerHomeData = {
  employees: Employee[];
  operations: Operation[];
  entries: WorkEntry[];
  stats: {
    todayEntries: number;
    todayPieces: number;
  };
  assignments: ManagerAssignment[];
};

export type AdminDashboardData = {
  stats: {
    activeManagers: number;
    activeEmployees: number;
    activeOperations: number;
    todayEntries: number;
    todayPieces: number;
  };
  recentEntries: WorkEntry[];
};

export type CreateManagerInput = {
  name: string;
  username: string;
  password: string;
  department: Department;
};

export type UpdateManagerInput = {
  name?: string;
  department?: Department;
  password?: string;
  isActive?: boolean;
};

export type CreateEmployeeInput = {
  name: string;
  department: Department;
  operationIds?: string[];
};

export type UpdateEmployeeInput = {
  name?: string;
  department?: Department;
  isActive?: boolean;
  operationIds?: string[];
};

export type CreateOperationInput = {
  name: string;
  department: Department;
};

export type UpdateOperationInput = {
  name?: string;
  department?: Department;
  isActive?: boolean;
};

export type CreateWorkEntryInput = {
  employeeId: string;
  operationId: string;
  lotNo: string;
  quantity: number;
};

export type EmployeeReportQuery = {
  from: string;
  to: string;
  department: "ALL" | Department;
  operationId: string;
  status: "completed" | "uncompleted";
};

export type EmployeeReportFile = {
  filename: string;
  contentType: string;
  base64: string;
};

export type PagedOptions = { limit?: number; offset?: number; search?: string };
export type AdminLotsOptions = PagedOptions & {
  status?: "all" | "active" | "completed";
  search?: string;
};
export type PagedResult<T> = { hasMore: boolean } & T;

export type DataSource = {
  loginAdmin(username: string, password: string): Promise<LoginResult>;
  loginManager(
    department: Department,
    username: string,
    password: string
  ): Promise<LoginResult>;
  me(): Promise<SessionUser>;

  managerHome(): Promise<ManagerHomeData>;
  managerLot(lotNo: string): Promise<ProductionLot | null>;
  createProductionLot(
    input: CreateProductionLotInput,
  ): Promise<ProductionLot>;
  completeProductionStep(input: {
    lotId: string;
    employeeId: string;
    operationId: string;
    foldingStatus?: FoldingStatus;
    foldingPcs?: number;
  }): Promise<ProductionLot>;
  completedLotFolding(lotNo: string): Promise<CompletedLotFolding | null>;
  updateCompletedLotFolding(
    lotId: string,
    input: { completedFolding?: number; unfinishedFolding?: number }
  ): Promise<CompletedLotFolding>;
  managerEntries(limit?: number): Promise<WorkEntry[]>;
  createWorkEntry(input: CreateWorkEntryInput): Promise<WorkEntry>;

  adminDashboard(): Promise<AdminDashboardData>;
  admins(
    masterPassword: string,
    options?: PagedOptions
  ): Promise<PagedResult<{ admins: AdminAccount[] }>>;
  createAdmin(
    input: CreateAdminInput,
    masterPassword: string,
  ): Promise<AdminAccount>;
  deleteAdmin(id: string, masterPassword: string): Promise<void>;
  deleteAdminLot(
    id: string,
    masterPassword: string,
  ): Promise<{ deletedLotNumber: string }>;
  adminLots(
    masterPassword: string,
    options?: AdminLotsOptions
  ): Promise<PagedResult<{ lots: AdminProductionLot[] }>>;
  updateAdminLot(
    id: string,
    input: { quantity?: number; lotNo?: string },
    masterPassword: string,
  ): Promise<AdminProductionLot>;
  managers(
    options?: PagedOptions
  ): Promise<PagedResult<{ managers: Manager[] }>>;
  createManager(input: CreateManagerInput): Promise<Manager>;
  updateManager(id: string, input: UpdateManagerInput): Promise<Manager>;
  deleteManager(id: string): Promise<void>;
  employees(
    options?: PagedOptions
  ): Promise<PagedResult<{ employees: Employee[] }>>;
  createEmployee(input: CreateEmployeeInput): Promise<Employee>;
  updateEmployee(id: string, input: UpdateEmployeeInput): Promise<Employee>;
  deleteEmployee(id: string): Promise<void>;
  operations(): Promise<Operation[]>;
  createOperation(input: CreateOperationInput): Promise<Operation>;
  updateOperation(id: string, input: UpdateOperationInput): Promise<Operation>;
  adminReportEntries(input: {
    date: string;
    department?: Department;
  }): Promise<WorkEntry[]>;
  adminEmployeeReport(input: EmployeeReportQuery): Promise<EmployeeReportFile>;
  entries(
    department?: Department,
    limit?: number,
    search?: string,
    offset?: number
  ): Promise<PagedResult<{ entries: WorkEntry[] }>>;

  transportNames(): Promise<TransportName[]>;
  transportSheets(): Promise<TransportSheet[]>;
  transportSheetBySerial(serialId: number): Promise<TransportSheet | null>;
  createTransportSheet(input: {
    transportNameId: string;
    entries: { lrNo: string; nagNo: number; baleNos?: string[] }[];
  }): Promise<TransportSheet>;
  updateTransportSheet(
    id: string,
    input: {
      baleNos?: Record<string, string[]>;
      addEntries?: { lrNo: string; nagNo: number; baleNos?: string[] }[];
    }
  ): Promise<TransportSheet>;

  grnConfig(): Promise<GrnConfig>;
  grnBaleOptions(baleNo: string): Promise<GrnBaleOption[]>;
  grns(limit?: number): Promise<Grn[]>;
  createGrn(bales: GrnBaleInput[]): Promise<GrnDetail>;

  dumpLotEntry(
    lotId: string,
    input: { employeeId: string; completedQuantity: number }
  ): Promise<{ lot: ProductionLot }>;

  gssConfig(): Promise<GssConfig>;
  gssMeterOptions(itemCode: string, shadeNo: string): Promise<GssMeterOption[]>;
  gss(limit?: number): Promise<Gss[]>;
  createGss(seriesId: string, rows: { grnShadeId: string }[]): Promise<GssDetail>;
};
