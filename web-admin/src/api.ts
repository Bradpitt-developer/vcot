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
  id: string; employeeName: string; managerName: string; operationName: string;
  lotNo: string; quantity: number; department: Department; createdAt: string;
};
export type ProductionLot = {
  id: string; lotNo: string; department: Department; managerName: string;
  managerUsername: string; meter: number; area: number; width: number; panel: number;
  remarks: string | null; quantity: number; status: "active" | "completed";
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
export type TransportReportRow = {
  slNo: number; lrNo: string; transportName: string;
  sheetSerialId: number; managerName: string; department: Department;
  nagNo: number; baleNos: string[];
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
  transportReport: (date: string) =>
    request<{ date: string; claimed: TransportReportRow[]; unclaimed: TransportReportRow[] }>(
      `/admin/transport/report?date=${encodeURIComponent(date)}`,
    ),
  transportReportPdf: (date: string) =>
    request<{ file: { filename: string; contentType: string; base64: string } }>(
      `/admin/transport/report/pdf?date=${encodeURIComponent(date)}`,
    ),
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
