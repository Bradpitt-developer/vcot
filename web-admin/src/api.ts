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

export function getToken(): string {
  return sessionStorage.getItem(TOKEN_KEY) || "";
}
export function setToken(token: string): void {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(MAIN_KEY);
  }
}

export function getMainPassword(): string {
  return sessionStorage.getItem(MAIN_KEY) || "";
}
export function setMainPassword(password: string): void {
  if (password) sessionStorage.setItem(MAIN_KEY, password);
  else sessionStorage.removeItem(MAIN_KEY);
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
};
