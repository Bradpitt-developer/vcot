import { API_URL } from "../constants/config";
import type {
  AdminAccount,
  CompletedLotFolding,
  AdminDashboardData,
  AdminProductionLot,
  CreateAdminInput,
  CreateEmployeeInput,
  CreateManagerInput,
  CreateOperationInput,
  CreateWorkEntryInput,
  DataSource,
  Department,
  Employee,
  EmployeeReportFile,
  EmployeeReportQuery,
  Grn,
  GrnBaleInput,
  GrnBaleOption,
  GrnConfig,
  GrnDetail,
  Gss,
  GssConfig,
  GssDetail,
  GssMeterOption,
  LoginResult,
  Manager,
  ManagerHomeData,
  Operation,
  PagedOptions,
  AdminLotsOptions,
  PagedResult,
  ProductionLot,
  CreateProductionLotInput,
  SessionUser,
  TransportName,
  TransportSheet,
  WorkEntry,
} from "../types";
import { getSessionToken } from "./session";

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!API_URL) {
    throw new Error(
      "The API address is not configured. Set EXPO_PUBLIC_API_URL before building the app."
    );
  }

  const token = getSessionToken();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: options.method || "GET",
      headers: {
        Accept: "application/json",
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const text = await response.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }

    if (!response.ok) {
      const apiError =
        payload &&
        typeof payload === "object" &&
        "error" in payload &&
        typeof (payload as { error?: unknown }).error === "string"
          ? (payload as { error: string }).error
          : null;

      // A reverse proxy or web server can reply with HTML (for example a 403
      // from Apache). Show a useful message instead of hiding the real cause.
      const looksLikeHtml = /^\s*</.test(text);
      const fallback = looksLikeHtml
        ? `The server returned an unexpected response (${response.status}). Please contact support.`
        : text.trim()
          ? text.trim().slice(0, 200)
          : `Request failed (${response.status}). Please try again.`;

      throw new Error(apiError || fallback);
    }

    if (payload === null && response.status !== 204) {
      throw new Error("The server returned an invalid response. Please try again.");
    }

    return payload as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("The server took too long to reply. Check your connection.");
    }
    if (error instanceof TypeError) {
      throw new Error(
        "Cannot reach the server. Check your internet and the API address."
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export const liveDataSource: DataSource = {
  async loginAdmin(username, password): Promise<LoginResult> {
    return request<LoginResult>("/auth/admin/login", {
      method: "POST",
      body: { username, password },
    });
  },

  async loginManager(department, username, password): Promise<LoginResult> {
    return request<LoginResult>("/auth/manager/login", {
      method: "POST",
      body: { department, username, password },
    });
  },

  async me(): Promise<SessionUser> {
    const result = await request<{ user: SessionUser }>("/auth/me");
    return result.user;
  },

  async managerHome(): Promise<ManagerHomeData> {
    return request<ManagerHomeData>("/manager/home");
  },

  async managerLot(lotNo): Promise<ProductionLot | null> {
    const result = await request<{ lot: ProductionLot | null }>(
      `/manager/lots/${encodeURIComponent(lotNo)}`
    );
    return result.lot;
  },

  async createProductionLot(input): Promise<ProductionLot> {
    const result = await request<{ lot: ProductionLot }>("/manager/lots", {
      method: "POST",
      body: input,
    });
    return result.lot;
  },

  async completeProductionStep(input): Promise<ProductionLot> {
    const result = await request<{ lot: ProductionLot }>(
      `/manager/lots/${input.lotId}/steps`,
      {
        method: "POST",
        body: {
          employeeId: input.employeeId,
          operationId: input.operationId,
          ...(input.foldingStatus ? { foldingStatus: input.foldingStatus } : {}),
          ...(input.foldingPcs !== undefined ? { foldingPcs: input.foldingPcs } : {}),
        },
      },
    );
    return result.lot;
  },

  async completedLotFolding(lotNo: string): Promise<CompletedLotFolding | null> {
    const result = await request<{ folding: CompletedLotFolding | null }>(
      `/manager/lots/folding/${encodeURIComponent(lotNo)}`
    );
    return result.folding;
  },

  async updateCompletedLotFolding(
    lotId: string,
    input: { completedFolding?: number; unfinishedFolding?: number }
  ): Promise<CompletedLotFolding> {
    const result = await request<{ folding: CompletedLotFolding }>(
      `/manager/lots/${encodeURIComponent(lotId)}/folding`,
      { method: "PATCH", body: input }
    );
    return result.folding;
  },

  async dumpLotEntry(
    lotId: string,
    input: { employeeId: string; completedQuantity: number }
  ): Promise<{ lot: ProductionLot }> {
    return request<{ lot: ProductionLot }>(
      `/manager/lots/${encodeURIComponent(lotId)}/dump-entry`,
      { method: "POST", body: input }
    );
  },

  async managerEntries(limit = 100): Promise<WorkEntry[]> {
    const result = await request<{ entries: WorkEntry[] }>(
      `/manager/entries?limit=${limit}`
    );
    return result.entries;
  },

  async createWorkEntry(input: CreateWorkEntryInput): Promise<WorkEntry> {
    const result = await request<{ entry: WorkEntry }>("/manager/entries", {
      method: "POST",
      body: input,
    });
    return result.entry;
  },

  async adminDashboard(): Promise<AdminDashboardData> {
    return request<AdminDashboardData>("/admin/dashboard");
  },

  async admins(
    masterPassword,
    options: PagedOptions = {}
  ): Promise<PagedResult<{ admins: AdminAccount[] }>> {
    const query = new URLSearchParams();
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    if (options.offset !== undefined) query.set("offset", String(options.offset));

    return request<PagedResult<{ admins: AdminAccount[] }>>(
      `/admin/admins${query.size ? `?${query.toString()}` : ""}`,
      { headers: { "x-admin-manage-password": masterPassword } },
    );
  },

  async createAdmin(input, masterPassword): Promise<AdminAccount> {
    const result = await request<{ admin: AdminAccount }>("/admin/admins", {
      method: "POST",
      body: input,
      headers: { "x-admin-manage-password": masterPassword },
    });
    return result.admin;
  },

  async deleteAdmin(id, masterPassword) {
    await request<unknown>(`/admin/admins/${id}`, {
      method: "DELETE",
      headers: { "x-admin-manage-password": masterPassword },
    });
  },

  async adminLots(
    masterPassword,
    options: AdminLotsOptions = {}
  ): Promise<PagedResult<{ lots: AdminProductionLot[] }>> {
    const query = new URLSearchParams();
    if (options.status) query.set("status", options.status);
    if (options.search?.trim()) query.set("search", options.search.trim());
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    if (options.offset !== undefined) query.set("offset", String(options.offset));

    return request<PagedResult<{ lots: AdminProductionLot[] }>>(
      `/admin/lots${query.size ? `?${query.toString()}` : ""}`,
      { headers: { "x-admin-manage-password": masterPassword } },
    );
  },

  async updateAdminLot(
    id,
    input,
    masterPassword
  ): Promise<AdminProductionLot> {
    const result = await request<{ lot: AdminProductionLot }>(
      `/admin/lots/${id}`,
      {
        method: "PATCH",
        body: input,
        headers: { "x-admin-manage-password": masterPassword },
      },
    );
    return result.lot;
  },

  async deleteAdminLot(id, masterPassword): Promise<{ deletedLotNumber: string }> {
    const result = await request<{ deletedLotNumber: string }>(
      `/admin/lots/${id}`,
      {
        method: "DELETE",
        headers: { "x-admin-manage-password": masterPassword },
      },
    );
    return result;
  },

  async managers(
    options: PagedOptions = {}
  ): Promise<PagedResult<{ managers: Manager[] }>> {
    const query = new URLSearchParams();
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    if (options.offset !== undefined) query.set("offset", String(options.offset));
    if (options.search?.trim()) query.set("search", options.search.trim());

    return request<PagedResult<{ managers: Manager[] }>>(
      `/admin/managers${query.size ? `?${query.toString()}` : ""}`,
    );
  },

  async createManager(input: CreateManagerInput): Promise<Manager> {
    const result = await request<{ manager: Manager }>("/admin/managers", {
      method: "POST",
      body: input,
    });
    return result.manager;
  },

  async updateManager(id, input): Promise<Manager> {
    const result = await request<{ manager: Manager }>(`/admin/managers/${id}`, {
      method: "PATCH",
      body: input,
    });
    return result.manager;
  },

  async deleteManager(id) {
    await request<unknown>(`/admin/managers/${id}`, { method: "DELETE" });
  },

  async employees(
    options: PagedOptions = {}
  ): Promise<PagedResult<{ employees: Employee[] }>> {
    const query = new URLSearchParams();
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    if (options.offset !== undefined) query.set("offset", String(options.offset));
    if (options.search?.trim()) query.set("search", options.search.trim());

    return request<PagedResult<{ employees: Employee[] }>>(
      `/admin/employees${query.size ? `?${query.toString()}` : ""}`,
    );
  },

  async createEmployee(input: CreateEmployeeInput): Promise<Employee> {
    const result = await request<{ employee: Employee }>("/admin/employees", {
      method: "POST",
      body: input,
    });
    return result.employee;
  },

  async updateEmployee(id, input): Promise<Employee> {
    const result = await request<{ employee: Employee }>(
      `/admin/employees/${id}`,
      { method: "PATCH", body: input }
    );
    return result.employee;
  },

  async deleteEmployee(id) {
    await request<unknown>(`/admin/employees/${id}`, { method: "DELETE" });
  },

  async operations(): Promise<Operation[]> {
    const result = await request<{ operations: Operation[] }>("/admin/operations");
    return result.operations;
  },

  async createOperation(input: CreateOperationInput): Promise<Operation> {
    const result = await request<{ operation: Operation }>("/admin/operations", {
      method: "POST",
      body: input,
    });
    return result.operation;
  },

  async updateOperation(id, input): Promise<Operation> {
    const result = await request<{ operation: Operation }>(
      `/admin/operations/${id}`,
      { method: "PATCH", body: input }
    );
    return result.operation;
  },

  async adminReportEntries(input) {
    const query = new URLSearchParams({
      date: input.date,
    });

    if (input.department) {
      query.set("department", input.department);
    }

    const result = await request<{ entries: WorkEntry[] }>(
      `/admin/entries/report?${query.toString()}`
    );
    return result.entries;
  },

  async adminEmployeeReport(input: EmployeeReportQuery): Promise<EmployeeReportFile> {
    const query = new URLSearchParams({
      from: input.from,
      to: input.to,
      department: input.department === "ALL" ? "" : input.department,
      operationId: input.operationId,
      status: input.status,
    });

    if (!query.get("department")) {
      query.delete("department");
    }

    const result = await request<{ file: EmployeeReportFile }>(
      `/admin/reports/production?${query.toString()}`
    );
    return result.file;
  },

  async entries(
    department?: Department,
    limit = 100,
    search = "",
    offset = 0
  ): Promise<PagedResult<{ entries: WorkEntry[] }>> {
    const query = new URLSearchParams();
    query.set("limit", String(limit));
    if (offset > 0) query.set("offset", String(offset));
    if (department) query.set("department", department);
    const lotNumber = search.trim();
    if (lotNumber) query.set("search", lotNumber);
    return request<PagedResult<{ entries: WorkEntry[] }>>(
      `/admin/entries?${query.toString()}`
    );
  },

  async transportNames(): Promise<TransportName[]> {
    const result = await request<{ names: TransportName[] }>(
      "/manager/transport/names"
    );
    return result.names;
  },

  async transportSheets(): Promise<TransportSheet[]> {
    const result = await request<{ sheets: TransportSheet[] }>(
      "/manager/transport/sheets"
    );
    return result.sheets;
  },

  async transportSheetBySerial(serialId: number): Promise<TransportSheet | null> {
    try {
      const result = await request<{ sheet: TransportSheet }>(
        `/manager/transport/sheets/by-serial/${serialId}`
      );
      return result.sheet;
    } catch (error) {
      if (error instanceof Error && error.message.includes("was not found")) return null;
      throw error;
    }
  },

  async createTransportSheet(input: {
    transportNameId: string;
    entries: { lrNo: string; nagNo: number; baleNos?: string[] }[];
  }): Promise<TransportSheet> {
    const result = await request<{ sheet: TransportSheet }>(
      "/manager/transport/sheets",
      { method: "POST", body: input }
    );
    return result.sheet;
  },

  async updateTransportSheet(
    id: string,
    input: {
      baleNos?: Record<string, string[]>;
      addEntries?: { lrNo: string; nagNo: number; baleNos?: string[] }[];
    }
  ): Promise<TransportSheet> {
    const result = await request<{ sheet: TransportSheet }>(
      `/manager/transport/sheets/${encodeURIComponent(id)}`,
      { method: "PATCH", body: input }
    );
    return result.sheet;
  },

  async grnConfig() {
    return request<GrnConfig>("/manager/grn/config");
  },

  async grnBaleOptions(baleNo: string) {
    const result = await request<{ options: GrnBaleOption[] }>(
      `/manager/grn/bales/${encodeURIComponent(baleNo)}`
    );
    return result.options;
  },

  async grns(limit = 20) {
    const result = await request<{ grns: Grn[] }>(`/manager/grn?limit=${limit}`);
    return result.grns;
  },

  async createGrn(bales: GrnBaleInput[]) {
    const result = await request<{ grn: GrnDetail }>("/manager/grn", {
      method: "POST",
      body: { bales },
    });
    return result.grn;
  },

  async gssConfig() {
    return request<GssConfig>("/manager/gss/config");
  },

  async gssMeterOptions(itemCode: string, shadeNo: string) {
    const query = `?itemCode=${encodeURIComponent(itemCode)}&shadeNo=${encodeURIComponent(shadeNo)}`;
    const result = await request<{ options: GssMeterOption[] }>(`/manager/gss/meter${query}`);
    return result.options;
  },

  async gss(limit = 20) {
    const result = await request<{ gss: Gss[] }>(`/manager/gss?limit=${limit}`);
    return result.gss;
  },

  async createGss(seriesId: string, rows: { grnShadeId: string }[]) {
    const result = await request<{ gss: GssDetail }>("/manager/gss", {
      method: "POST",
      body: { seriesId, rows },
    });
    return result.gss;
  },
};
