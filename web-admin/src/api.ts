const BASE = (import.meta.env.VITE_API_URL || "https://api.vcotstitchindustries.com").replace(/\/+$/, "");
const TOKEN_KEY = "silaisaathi.admin.token";
const MAIN_KEY = "silaisaathi.admin.main";

export type Department = "PETTICOAT" | "RMG";

export type SessionUser = {
  id: string;
  name: string;
  username: string;
  role: "admin" | "manager";
  department: Department | null;
};

export type Operation = { id: string; name: string; department: Department; isActive: boolean; createdAt: string };
export type Manager = { id: string; name: string; username: string; department: Department; isActive: boolean; createdAt: string; lastLoginAt?: string | null };
export type Employee = { id: string; name: string; department: Department; isActive: boolean; createdAt: string; operations: Operation[] };
export type AdminAccount = { id: string; name: string; username: string; isActive: boolean; createdAt: string; lastLoginAt?: string | null };
export type WorkEntry = {
  id: string; employeeId: string; employeeName: string; managerName: string; operationName: string;
  lotNo: string; quantity: number; department: Department; createdAt: string;
  foldingStatus?: "finished" | "unfinished" | null;
};
export type ProductionLot = {
  id: string; lotNo: string; department: Department; managerName: string;
  managerUsername: string; meter: number; area: number; width: number; panel: number;
  remarks: string | null; quantity: number; status: "active" | "completed";
  isDumpLot: boolean; dumpCompleted?: number | null; dumpUncompleted?: number | null;
  entryCount: number; createdAt: string; completedOperations: string[];
};
export type DashboardData = {
  stats: { activeManagers: number; activeEmployees: number; activeOperations: number; todayEntries: number; todayPieces: number };
  recentEntries: WorkEntry[];
};
export type Paged<T> = { hasMore: boolean } & T;
export type TransportName = { id: string; name: string; isActive: boolean; createdAt: string; updatedAt: string };
export type ManagerAssignment = {
  id: string; managerId: string; managerName: string; managerUsername: string;
  department: Department; workStep: string; lotNo: string | null;
  createdAt: string; updatedAt: string;
};
export type GrnSettings = {
  prefix: string; financialYear: string; validUntilMonth: string;
  updatedAt: string; updatedByName: string | null;
};
export type GrnItem = {
  id: string; name: string; itemCode: string; unitOfMeasure: string;
  alternateUnit: string | null; isActive: boolean; createdAt: string; updatedAt: string;
};
export type GrnShade = { id: string; grnBaleId: string; shadeNo: string; itemCode: string; quantity: number };
export type GrnBale = {
  id: string; grnId: string; lrNo: string; baleNo: string; transportName: string;
  itemId: string; itemName: string; itemCode: string; unit: string;
  cancelled: boolean; shades: GrnShade[];
};
export type Grn = {
  id: string; serialNo: number; grnNo: string; prefix: string; financialYear: string;
  grnDate: string; department: Department; managerId: string; managerName: string;
  status: "active" | "cancelled"; editReason: string | null; cancelReason: string | null;
  cancelledAt: string | null; createdAt: string; updatedAt: string; baleCount: number;
};
export type GrnDetail = Grn & { bales: GrnBale[] };
export type GrnBaleInput = {
  lrNo: string; baleNo: string; itemId: string; unit: string;
  shades: { quantity: number }[];
};
export type GrnReportFilters = {
  grnNo?: string; from?: string; to?: string;
  item?: string; itemCode?: string; baleNo?: string;
};
export type GssSettings = {
  financialYear: string; validUntilMonth: string;
  updatedAt: string; updatedByName: string | null;
};
export type GssLotSeries = {
  id: string; baseNumber: number; isActive: boolean;
  allocatedCount: number; nextLotNumber: number | null;
  createdAt: string; updatedAt: string;
};
export type Gss = {
  id: string; serialNo: number; gssNo: string; financialYear: string;
  gssDate: string; department: Department; managerId: string; managerName: string;
  status: "active" | "cancelled"; editReason: string | null; cancelReason: string | null;
  cancelledAt: string | null; createdAt: string; updatedAt: string;
  rowCount: number; totalMeters: number;
};
export type GssEntry = {
  id: string; gssId: string; grnShadeId: string; grnNo: string; baleNo: string;
  itemCode: string; shadeNo: string; meter: number;
  lotNumber: string; seriesId: string; cancelled: boolean;
};
export type GssDetail = Gss & { rows: GssEntry[] };
export type GssReportRow = {
  slNo: number; gssNo: string; gssDate: string;
  lotNumber: string; itemCode: string; shadeNo: string; meter: number;
};

export type ActivityRecord = {
  id: string; actorId: string; actorName: string; actorRole: "admin" | "manager";
  occurredAt: string; department: Department | null; area: string;
  action: "create" | "edit" | "delete" | "assign";
  entityType: string; lotNo: string | null; lrNo: string | null;
  oldValue: string | null; newValue: string | null;
};

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) || "";
}
export function setToken(token: string): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(MAIN_KEY);
  }
}

export function getMainPassword(): string {
  return localStorage.getItem(MAIN_KEY) || "";
}
export function setMainPassword(password: string): void {
  if (password) localStorage.setItem(MAIN_KEY, password);
  else localStorage.removeItem(MAIN_KEY);
}

type Options = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  masterPassword?: string;
};

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  const token = getToken();
  const response = await fetch(`${BASE}${path}`, {
    method: options.method || "GET",
    headers: {
      Accept: "application/json",
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.masterPassword ? { "x-admin-manage-password": options.masterPassword } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try { payload = JSON.parse(text); } catch { payload = null; }
  }
  if (!response.ok) {
    const error =
      payload && typeof payload === "object" && "error" in payload && typeof (payload as { error?: unknown }).error === "string"
        ? (payload as { error: string }).error
        : `Request failed (${response.status}).`;
    throw new Error(error);
  }
  return payload as T;
}

export const api = {
  login: (username: string, password: string) =>
    request<{ token: string; user: SessionUser }>("/auth/admin/login", {
      method: "POST", body: { username, password },
    }),
  me: () => request<{ user: SessionUser }>("/auth/me"),
  dashboard: () => request<DashboardData>("/admin/dashboard"),
  managers: (limit = 25, offset = 0, search = "") =>
    request<Paged<{ managers: Manager[] }>>(`/admin/managers?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}`),
  employees: (limit = 25, offset = 0, search = "") =>
    request<Paged<{ employees: Employee[] }>>(`/admin/employees?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}`),
  operations: () => request<{ operations: Operation[] }>("/admin/operations"),
  createManager: (input: { name: string; username: string; password: string; department: Department }) =>
    request<{ manager: Manager }>("/admin/managers", { method: "POST", body: input }),
  updateManager: (id: string, input: { password?: string; department?: Department; isActive?: boolean }) =>
    request<{ manager: Manager }>(`/admin/managers/${id}`, { method: "PATCH", body: input }),
  deleteManager: (id: string) => request<unknown>(`/admin/managers/${id}`, { method: "DELETE" }),
  createEmployee: (input: { name: string; department: Department; operationIds: string[] }) =>
    request<{ employee: Employee }>("/admin/employees", { method: "POST", body: input }),
  updateEmployee: (id: string, input: { name?: string; isActive?: boolean; operationIds?: string[] }) =>
    request<{ employee: Employee }>(`/admin/employees/${id}`, { method: "PATCH", body: input }),
  deleteEmployee: (id: string) => request<unknown>(`/admin/employees/${id}`, { method: "DELETE" }),
  createOperation: (input: { name: string; department: Department }) =>
    request<{ operation: Operation }>("/admin/operations", { method: "POST", body: input }),
  updateOperation: (id: string, input: { isActive?: boolean }) =>
    request<{ operation: Operation }>(`/admin/operations/${id}`, { method: "PATCH", body: input }),
  entries: (limit = 50, offset = 0, search = "", department = "") =>
    request<Paged<{ entries: WorkEntry[] }>>(`/admin/entries?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}&department=${department}`),
  updateEntryEmployee: (id: string, employeeId: string) =>
    request<{ entry: WorkEntry }>(`/admin/entries/${id}`, { method: "PATCH", body: { employeeId } }),
  lots: (masterPassword: string, limit = 25, offset = 0, search = "", status = "all") =>
    request<Paged<{ lots: ProductionLot[] }>>(`/admin/lots?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}&status=${status}`, { masterPassword }),
  updateLot: (id: string, input: { quantity?: number; lotNo?: string }, masterPassword: string) =>
    request<{ lot: ProductionLot }>(`/admin/lots/${id}`, { method: "PATCH", body: input, masterPassword }),
  deleteLot: (id: string, masterPassword: string) =>
    request<unknown>(`/admin/lots/${id}`, { method: "DELETE", masterPassword }),
  admins: (masterPassword: string) =>
    request<{ admins: AdminAccount[] }>("/admin/admins", { masterPassword }),
  createAdmin: (input: { name: string; username: string; password: string }, masterPassword: string) =>
    request<{ admin: AdminAccount }>("/admin/admins", { method: "POST", body: input, masterPassword }),
  deleteAdmin: (id: string, masterPassword: string) =>
    request<unknown>(`/admin/admins/${id}`, { method: "DELETE", masterPassword }),
  report: (from: string, to: string, department: Department | "ALL", status: "completed" | "uncompleted") =>
    request<{ file: { filename: string; contentType: string; base64: string } }>(
      `/admin/reports/production?from=${from}&to=${to}&department=${department === "ALL" ? "" : department}&operationId=all&status=${status}`,
    ),
  dumpReport: (from: string, to: string, department: Department | "ALL") =>
    request<{ file: { filename: string; contentType: string; base64: string } }>(
      `/admin/reports/dump?from=${from}&to=${to}&department=${department === "ALL" ? "" : department}`,
    ),
  transportReportPdf: (date: string, section: "claimed" | "unclaimed") =>
    request<{ file: { filename: string; contentType: string; base64: string } }>(
      `/admin/transport/report/pdf?date=${encodeURIComponent(date)}&section=${section}`,
    ),
  grnSettings: () => request<{ settings: GrnSettings }>("/admin/grn/settings"),
  updateGrnSettings: (input: { prefix?: string; financialYear?: string; validUntilMonth?: string }) =>
    request<{ settings: GrnSettings }>("/admin/grn/settings", { method: "PATCH", body: input }),
  grnItems: (search = "", activeOnly = false, limit = 100, offset = 0) =>
    request<Paged<{ items: GrnItem[] }>>(
      `/admin/grn/items?search=${encodeURIComponent(search)}&activeOnly=${activeOnly ? "true" : ""}&limit=${limit}&offset=${offset}`,
    ),
  createGrnItem: (input: { name: string; itemCode: string; unitOfMeasure: string; alternateUnit?: string | null }) =>
    request<{ item: GrnItem }>("/admin/grn/items", { method: "POST", body: input }),
  updateGrnItem: (id: string, input: { name?: string; itemCode?: string; unitOfMeasure?: string; alternateUnit?: string | null; isActive?: boolean }) =>
    request<{ item: GrnItem }>(`/admin/grn/items/${id}`, { method: "PATCH", body: input }),
  grns: (search = "", status = "all", limit = 25, offset = 0) =>
    request<Paged<{ grns: Grn[] }>>(
      `/admin/grn?search=${encodeURIComponent(search)}&status=${status}&limit=${limit}&offset=${offset}`,
    ),
  grn: (id: string) => request<{ grn: GrnDetail }>(`/admin/grn/${id}`),
  editGrn: (id: string, reason: string, bales: GrnBaleInput[]) =>
    request<{ grn: GrnDetail }>(`/admin/grn/${id}`, { method: "PATCH", body: { reason, bales } }),
  cancelGrn: (id: string, reason: string) =>
    request<{ grn: GrnDetail }>(`/admin/grn/${id}/cancel`, { method: "POST", body: { reason } }),
  grnReportPdf: (filters: GrnReportFilters) => {
    const query = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    return request<{ file: { filename: string; contentType: string; base64: string } }>(
      `/admin/grn/report/pdf?${query.toString()}`,
    );
  },
  gssSettings: () => request<{ settings: GssSettings }>("/admin/gss/settings"),
  updateGssSettings: (input: { financialYear?: string; validUntilMonth?: string }) =>
    request<{ settings: GssSettings }>("/admin/gss/settings", { method: "PATCH", body: input }),
  gssSeries: () => request<{ series: GssLotSeries[] }>("/admin/gss/series"),
  createGssSeries: (baseNumber: number) =>
    request<{ series: GssLotSeries }>("/admin/gss/series", { method: "POST", body: { baseNumber } }),
  updateGssSeries: (id: string, isActive: boolean) =>
    request<{ series: GssLotSeries }>(`/admin/gss/series/${id}`, { method: "PATCH", body: { isActive } }),
  gss: (search = "", status = "all", limit = 25, offset = 0) =>
    request<Paged<{ gss: Gss[] }>>(
      `/admin/gss?search=${encodeURIComponent(search)}&status=${status}&limit=${limit}&offset=${offset}`,
    ),
  gssDetail: (id: string) => request<{ gss: GssDetail }>(`/admin/gss/${id}`),
  editGss: (id: string, reason: string, rows: { grnShadeId: string }[], seriesId?: string) =>
    request<{ gss: GssDetail }>(`/admin/gss/${id}`, {
      method: "PATCH", body: { reason, rows, ...(seriesId ? { seriesId } : {}) },
    }),
  cancelGss: (id: string, reason: string) =>
    request<{ gss: GssDetail }>(`/admin/gss/${id}/cancel`, { method: "POST", body: { reason } }),
  gssMeterOptions: (itemCode: string, shadeNo: string) =>
    request<{ options: { grnShadeId: string; grnNo: string; baleNo: string; itemCode: string; shadeNo: string; meter: number; unit: string }[] }>(
      `/admin/gss/meter?itemCode=${encodeURIComponent(itemCode)}&shadeNo=${encodeURIComponent(shadeNo)}`,
    ),
  gssReportRows: (from: string, to: string) => {
    const query = new URLSearchParams();
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    return request<{ rows: GssReportRow[]; totalMeters: number }>(`/admin/gss/report/rows?${query.toString()}`);
  },
  gssReportPdf: (from: string, to: string) => {
    const query = new URLSearchParams();
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    return request<{ file: { filename: string; contentType: string; base64: string } }>(
      `/admin/gss/report/pdf?${query.toString()}`,
    );
  },
  transportNames: (activeOnly = false) =>
    request<{ names: TransportName[] }>(`/admin/transport-names?activeOnly=${activeOnly ? "true" : "false"}`),
  createTransportName: (name: string) =>
    request<{ name: TransportName }>("/admin/transport-names", { method: "POST", body: { name } }),
  updateTransportName: (id: string, input: { name?: string; isActive?: boolean }) =>
    request<{ name: TransportName }>(`/admin/transport-names/${id}`, { method: "PATCH", body: input }),
  assignments: (managerId = "", limit = 100, offset = 0) =>
    request<Paged<{ assignments: ManagerAssignment[] }>>(
      `/admin/assignments?managerId=${encodeURIComponent(managerId)}&limit=${limit}&offset=${offset}`,
    ),
  createAssignment: (input: { managerId: string; workStep: string; lotNo?: string | null }) =>
    request<{ assignment: ManagerAssignment }>("/admin/assignments", { method: "POST", body: input }),
  updateAssignment: (id: string, input: { workStep?: string; lotNo?: string | null }) =>
    request<{ assignment: ManagerAssignment }>(`/admin/assignments/${id}`, { method: "PATCH", body: input }),
  deleteAssignment: (id: string) =>
    request<unknown>(`/admin/assignments/${id}`, { method: "DELETE" }),
  activity: (filters: {
    scope?: "all" | "admin" | "manager"; person?: string; from?: string;
    to?: string; lotNo?: string; department?: string; limit?: number; offset?: number;
  }) => {
    const query = new URLSearchParams();
    if (filters.scope) query.set("scope", filters.scope);
    if (filters.person) query.set("person", filters.person);
    if (filters.from) query.set("from", filters.from);
    if (filters.to) query.set("to", filters.to);
    if (filters.lotNo) query.set("lotNo", filters.lotNo);
    if (filters.department) query.set("department", filters.department);
    query.set("limit", String(filters.limit ?? 50));
    if (filters.offset) query.set("offset", String(filters.offset));
    return request<Paged<{ activities: ActivityRecord[] }>>(`/admin/activity?${query.toString()}`);
  },
};
