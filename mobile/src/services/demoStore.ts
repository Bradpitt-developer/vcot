import AsyncStorage from "@react-native-async-storage/async-storage";

import type {
  CompletedLotFolding,
  CreateProductionLotInput,
  DataSource,
  Department,
  Employee,
  GrnBaleInput,
  GrnBaleOption,
  GrnConfig,
  GrnDetail,
  GrnItem,
  Gss,
  GssConfig,
  GssDetail,
  GssLotSeries,
  GssMeterOption,
  LoginResult,
  Manager,
  ManagerAssignment,
  Operation,
  ProductionLot,
  SessionUser,
  TransportName,
  TransportSheet,
  WorkEntry,
} from "../types";
import { getSessionToken } from "./session";
import { dateKeyInTimeZone } from "../utils/report";

type DemoUser = SessionUser & {
  password: string;
  isActive: boolean;
  createdAt: string;
  lastLoginAt?: string | null;
};

type DemoProductionLot = ProductionLot & {
  completedOperations: string[];
};

type DemoDatabase = {
  version: 1 | 2;
  users: DemoUser[];
  employees: Employee[];
  operations: Operation[];
  entries: WorkEntry[];
  productionLots?: DemoProductionLot[];
  assignments?: ManagerAssignment[];
  transportNames?: TransportName[];
  transportSheets?: TransportSheet[];
  grns?: GrnDetail[];
  grnItems?: GrnItem[];
  grnNextSerial?: number;
  gss?: GssDetail[];
  gssNextSerial?: number;
  gssSeries?: GssLotSeries[];
  gssAllocations?: string[];
};

const DEFAULT_TRANSPORT_NAMES = ["VRL Logistics", "Delhivery", "Safe Express"];
const DEFAULT_GRN_ITEMS: Omit<GrnItem, "createdAt" | "updatedAt">[] = [
  { id: "demo_grn_item_1", name: "Cotton Fabric", itemCode: "AB102", unitOfMeasure: "Mtrs", alternateUnit: "Dozen", isActive: true },
  { id: "demo_grn_item_2", name: "Elastic Band", itemCode: "EB201", unitOfMeasure: "Mtrs", alternateUnit: null, isActive: true },
];

function demoAssignments(db: DemoDatabase): ManagerAssignment[] {
  if (Array.isArray(db.assignments)) return db.assignments;
  const now = new Date().toISOString();
  return db.users
    .filter((user) => user.role === "manager" && user.department)
    .flatMap((user) => [
      ...db.operations
        .filter((operation) => operation.isActive && operation.department === user.department)
        .map((operation): ManagerAssignment => ({
          id: `demo_assign_${user.id}_${operation.id}`,
          managerId: user.id,
          managerName: user.name,
          managerUsername: user.username,
          department: user.department as Department,
          workStep: operation.name,
          lotNo: null,
          createdAt: now,
          updatedAt: now,
        })),
      {
        id: `demo_assign_${user.id}_transport`,
        managerId: user.id,
        managerName: user.name,
        managerUsername: user.username,
        department: user.department as Department,
        workStep: "Transport",
        lotNo: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: `demo_assign_${user.id}_grn`,
        managerId: user.id,
        managerName: user.name,
        managerUsername: user.username,
        department: user.department as Department,
        workStep: "GRN",
        lotNo: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: `demo_assign_${user.id}_gss`,
        managerId: user.id,
        managerName: user.name,
        managerUsername: user.username,
        department: user.department as Department,
        workStep: "GSS",
        lotNo: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);
}

function allowsDemoStepAndLot(
  db: DemoDatabase,
  managerId: string,
  step: string,
  lotNo?: string | null
): boolean {
  const normalizedStep = step.trim().toLowerCase();
  const normalizedLot = lotNo?.trim().toLowerCase() ?? null;
  return demoAssignments(db).some((assignment) => {
    if (assignment.managerId !== managerId) return false;
    if (assignment.workStep.trim().toLowerCase() !== normalizedStep) return false;
    if (assignment.lotNo === null) return true;
    return normalizedLot !== null && assignment.lotNo.trim().toLowerCase() === normalizedLot;
  });
}

const STORAGE_KEY = "@silai-saathi/demo-db-v1";
const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;

const STARTER_OPERATIONS: Record<Department, string[]> = {
  PETTICOAT: [
    "Cutting",
    "Kamarpatti",
    "Interlock",
    "Bottom",
    "Dhoka",
    "Folding",
    "Dori",
    "Nada",
  ],
  RMG: [
    "Kamarpatti",
    "Interlock",
    "Bottom",
    "Dhoka",
    "Folding",
    "Dori",
    "Nada",
  ],
};

const RETIRED_STARTER_OPERATION_IDS = new Set([
  "op_pet_cutting",
  "op_pet_stitching",
  "op_pet_elastic",
  "op_pet_finishing",
  "op_pet_packing",
  "op_rmg_cutting",
  "op_rmg_stitching",
  "op_rmg_checking",
  "op_rmg_ironing",
  "op_rmg_packing",
]);

function starterOperationId(department: Department, name: string): string {
  return `op_${department.toLowerCase()}_${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")}`;
}

let cache: DemoDatabase | null = null;

class DemoError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "DemoError";
    this.status = status;
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();
}

function isToday(value: string): boolean {
  const date = new Date(value);
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function latestFirst(entries: WorkEntry[]): WorkEntry[] {
  return [...entries].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

function seedDatabase(): DemoDatabase {
  const petticoatManager: DemoUser = {
    id: "mgr_petticoat_demo",
    name: "Ramesh Yadav",
    username: "petticoat",
    password: "Petticoat@123",
    role: "manager",
    department: "PETTICOAT",
    isActive: true,
    createdAt: daysAgo(45),
    lastLoginAt: null,
  };

  const rmgManager: DemoUser = {
    id: "mgr_rmg_demo",
    name: "Sunita Devi",
    username: "rmg",
    password: "Rmg@123",
    role: "manager",
    department: "RMG",
    isActive: true,
    createdAt: daysAgo(40),
    lastLoginAt: null,
  };

  const admin: DemoUser = {
    id: "admin_demo",
    name: "Factory Admin",
    username: "admin",
    password: "Admin@123",
    role: "admin",
    department: null,
    isActive: true,
    createdAt: daysAgo(90),
    lastLoginAt: null,
  };

  const employees: Employee[] = [
    {
      id: "emp_anil",
      name: "Anil Kumar",
      department: "PETTICOAT",
      isActive: true,
      createdAt: daysAgo(35),
      operations: [],
    },
    {
      id: "emp_meena",
      name: "Meena Kumari",
      department: "PETTICOAT",
      isActive: true,
      createdAt: daysAgo(32),
      operations: [],
    },
    {
      id: "emp_rahul",
      name: "Rahul Singh",
      department: "PETTICOAT",
      isActive: true,
      createdAt: daysAgo(28),
      operations: [],
    },
    {
      id: "emp_pooja",
      name: "Pooja Sharma",
      department: "RMG",
      isActive: true,
      createdAt: daysAgo(26),
      operations: [],
    },
    {
      id: "emp_vikas",
      name: "Vikas Gupta",
      department: "RMG",
      isActive: true,
      createdAt: daysAgo(22),
      operations: [],
    },
    {
      id: "emp_neha",
      name: "Neha Verma",
      department: "RMG",
      isActive: true,
      createdAt: daysAgo(18),
      operations: [],
    },
  ];

  const operations: Operation[] = (
    Object.keys(STARTER_OPERATIONS) as Department[]
  ).flatMap((department) =>
    STARTER_OPERATIONS[department].map((name, index) => ({
      id: starterOperationId(department, name),
      name,
      department,
      isActive: true,
      createdAt: daysAgo(44 - index),
    }))
  );

  const operationByName = new Map(
    operations.map((operation) => [
      `${operation.department}:${operation.name}`,
      operation,
    ]),
  );
  const petticoatOperation = (name: string) =>
    operationByName.get(`PETTICOAT:${name}`);
  const rmgOperation = (name: string) => operationByName.get(`RMG:${name}`);

  employees[0].operations = [
    petticoatOperation("Cutting"),
    petticoatOperation("Kamarpatti"),
    petticoatOperation("Bottom"),
  ].filter((operation): operation is Operation => Boolean(operation));
  employees[1].operations = [
    petticoatOperation("Interlock"),
    petticoatOperation("Dori"),
  ].filter((operation): operation is Operation => Boolean(operation));
  employees[2].operations = [
    petticoatOperation("Nada"),
    petticoatOperation("Dhoka"),
    petticoatOperation("Folding"),
  ].filter((operation): operation is Operation => Boolean(operation));
  employees[3].operations = [
    rmgOperation("Cutting"),
    rmgOperation("Kamarpatti"),
    rmgOperation("Bottom"),
  ].filter((operation): operation is Operation => Boolean(operation));
  employees[4].operations = [
    rmgOperation("Interlock"),
    rmgOperation("Dori"),
  ].filter((operation): operation is Operation => Boolean(operation));
  employees[5].operations = [
    rmgOperation("Nada"),
    rmgOperation("Dhoka"),
    rmgOperation("Folding"),
  ].filter((operation): operation is Operation => Boolean(operation));

  const entries: WorkEntry[] = [
    {
      id: "entry_seed_1",
      employeeId: "emp_anil",
      employeeName: "Anil Kumar",
      managerId: petticoatManager.id,
      managerName: petticoatManager.name,
      operationId: "op_petticoat_kamarpatti",
      operationName: "Kamarpatti",
      lotNo: "P-1042",
      quantity: 120,
      department: "PETTICOAT",
      createdAt: minutesAgo(55),
    },
    {
      id: "entry_seed_2",
      employeeId: "emp_pooja",
      employeeName: "Pooja Sharma",
      managerId: rmgManager.id,
      managerName: rmgManager.name,
      operationId: "op_rmg_interlock",
      operationName: "Interlock",
      lotNo: "R-208",
      quantity: 200,
      department: "RMG",
      createdAt: minutesAgo(120),
    },
    {
      id: "entry_seed_3",
      employeeId: "emp_meena",
      employeeName: "Meena Kumari",
      managerId: petticoatManager.id,
      managerName: petticoatManager.name,
      operationId: "op_petticoat_bottom",
      operationName: "Bottom",
      lotNo: "P-1039",
      quantity: 85,
      department: "PETTICOAT",
      createdAt: minutesAgo(310),
    },
    {
      id: "entry_seed_4",
      employeeId: "emp_vikas",
      employeeName: "Vikas Gupta",
      managerId: rmgManager.id,
      managerName: rmgManager.name,
      operationId: "op_rmg_folding",
      operationName: "Folding",
      lotNo: "R-207",
      quantity: 144,
      department: "RMG",
      createdAt: daysAgo(1),
    },
    {
      id: "entry_seed_5",
      employeeId: "emp_rahul",
      employeeName: "Rahul Singh",
      managerId: petticoatManager.id,
      managerName: petticoatManager.name,
      operationId: "op_petticoat_dhoka",
      operationName: "Dhoka",
      lotNo: "P-1038",
      quantity: 60,
      department: "PETTICOAT",
      createdAt: daysAgo(1),
    },
  ];

  return {
    version: 2,
    users: [admin, petticoatManager, rmgManager],
    employees,
    operations,
    entries,
  };
}

const GUIDED_OPERATIONS = [
  "Cutting",
  "Interlock",
  "Kamarpatti",
  "Bottom",
  "Dori",
  "Nada",
  "Dhoka",
  "Folding",
] as const;

const MIDDLE_OPERATIONS = ["Kamarpatti", "Bottom", "Dori", "Nada"] as const;

type GuidedOperation = (typeof GUIDED_OPERATIONS)[number];

function guidedWorkflowState(completedOperationNames: string[]) {
  const wanted = new Set(
    completedOperationNames.map((name) => name.trim().toLowerCase()),
  );
  const completed = GUIDED_OPERATIONS.filter((operation) =>
    wanted.has(operation.toLowerCase()),
  );
  const missingMiddle = MIDDLE_OPERATIONS.filter(
    (operation) => !wanted.has(operation.toLowerCase()),
  );

  let availableOperations: GuidedOperation[] = [];

  if (!wanted.has("interlock")) {
    availableOperations = ["Interlock"];
  } else if (missingMiddle.length > 0) {
    availableOperations = [...missingMiddle];
  } else if (!wanted.has("dhoka")) {
    availableOperations = ["Dhoka"];
  } else if (!wanted.has("folding")) {
    availableOperations = ["Folding"];
  }

  return {
    completedOperations: completed,
    availableOperations,
    currentStage: availableOperations.length
      ? availableOperations.length > 1
        ? MIDDLE_OPERATIONS.join(" / ")
        : availableOperations[0]
      : "Completed",
    isComplete: availableOperations.length === 0,
  };
}

function toDemoProductionLot(lot: DemoProductionLot): ProductionLot {
  const state = guidedWorkflowState(lot.completedOperations);

  return {
    ...lot,
    currentStage: state.currentStage,
    completedOperations: state.completedOperations,
    availableOperations: state.availableOperations,
  };
}

function productionLots(db: DemoDatabase): DemoProductionLot[] {
  db.productionLots ??= [];
  return db.productionLots;
}

function migrateOperations(db: DemoDatabase): void {
  const createdAt = new Date().toISOString();

  for (const department of Object.keys(STARTER_OPERATIONS) as Department[]) {
    for (const name of STARTER_OPERATIONS[department]) {
      const exists = db.operations.some(
        (operation) =>
          operation.department === department &&
          operation.name.toLowerCase() === name.toLowerCase()
      );
      if (!exists) {
        db.operations.push({
          id: starterOperationId(department, name),
          name,
          department,
          isActive: true,
          createdAt,
        });
      }
    }
  }

  for (const operation of db.operations) {
    if (RETIRED_STARTER_OPERATION_IDS.has(operation.id)) {
      operation.isActive = false;
    }
  }
}

async function persist(db: DemoDatabase): Promise<void> {
  cache = db;
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch (error) {
    console.warn("Preview data could not be saved on this device.", error);
  }
}

async function getDatabase(): Promise<DemoDatabase> {
  if (cache) return cache;

  let saved: string | null = null;
  try {
    saved = await AsyncStorage.getItem(STORAGE_KEY);
  } catch (error) {
    console.warn("Preview data could not be loaded.", error);
  }

  if (saved) {
    try {
      const parsed = JSON.parse(saved) as DemoDatabase;
      if (
        (parsed.version === 1 || parsed.version === 2) &&
        Array.isArray(parsed.users) &&
        Array.isArray(parsed.employees) &&
        Array.isArray(parsed.operations) &&
        Array.isArray(parsed.entries)
      ) {
        const normalizedEmployees = (parsed.employees as Array<
          Employee & { operations?: Operation[] }
        >);
        parsed.employees = normalizedEmployees.map((employee) => ({
          ...employee,
          operations: Array.isArray(employee.operations)
            ? employee.operations
            : [],
        }));

        if (parsed.version === 1) {
          migrateOperations(parsed);
          parsed.version = 2;
          parsed.productionLots ??= [];
          await persist(parsed);
          return parsed;
        }

        parsed.productionLots ??= [];
        cache = parsed;
        return parsed;
      }
    } catch {
      // A broken preview store is replaced with fresh sample data.
    }
  }

  const seeded = seedDatabase();
  await persist(seeded);
  return seeded;
}

function sessionUser(user: DemoUser): SessionUser {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    role: user.role,
    department: user.department,
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

function managerFromUser(user: DemoUser): Manager {
  if (!user.department) {
    throw new DemoError("Manager department is missing.", 500);
  }
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    role: "manager",
    department: user.department,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ?? null,
    createdAt: user.createdAt,
  };
}

function currentUser(db: DemoDatabase): DemoUser {
  const token = getSessionToken();
  if (!token || !token.startsWith("demo:")) {
    throw new DemoError("Please log in to continue.", 401);
  }

  const id = token.slice("demo:".length);
  const user = db.users.find((candidate) => candidate.id === id);
  if (!user || !user.isActive) {
    throw new DemoError("This account is no longer active.", 401);
  }
  return user;
}

function requireAdmin(db: DemoDatabase): DemoUser {
  const user = currentUser(db);
  if (user.role !== "admin") {
    throw new DemoError("You do not have access to this action.", 403);
  }
  return user;
}

function requireManager(db: DemoDatabase): DemoUser {
  const user = currentUser(db);
  if (user.role !== "manager" || !user.department) {
    throw new DemoError("You do not have access to this action.", 403);
  }
  return user;
}

function validateName(value: unknown, label: string, max = 80): string {
  const name = String(value ?? "").trim();
  if (name.length < 2 || name.length > max) {
    throw new DemoError(`${label} must be between 2 and ${max} characters.`);
  }
  return name;
}

function validateUsername(value: unknown): string {
  const username = String(value ?? "").trim().toLowerCase();
  if (!USERNAME_PATTERN.test(username)) {
    throw new DemoError(
      "Login ID must be 3-32 characters and can only contain letters, numbers, dots, dashes and underscores."
    );
  }
  return username;
}

function validatePassword(value: unknown): string {
  if (typeof value !== "string") {
    throw new DemoError("Password is required.");
  }

  const password = value.trim();
  if (password.length < 4 || password.length > 72) {
    throw new DemoError("Password must be at least 4 characters long.");
  }
  return password;
}

function validateDepartment(value: unknown): Department {
  if (value !== "PETTICOAT" && value !== "RMG") {
    throw new DemoError("Department must be Petticoat or RMG.");
  }
  return value;
}

function validateLotNo(value: unknown): string {
  const lotNo = String(value ?? "").trim();
  if (!lotNo || lotNo.length > 40) {
    throw new DemoError("Lot number is required (maximum 40 characters).");
  }
  return lotNo;
}

function validateQuantity(value: unknown): number {
  const quantity = Number(value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
    throw new DemoError("Quantity must be a whole number greater than zero.");
  }
  return quantity;
}

export const demoDataSource: DataSource = {
  async loginAdmin(username, password): Promise<LoginResult> {
    const db = await getDatabase();
    const normalized = username.trim().toLowerCase();
    const user = db.users.find(
      (candidate) =>
        candidate.username === normalized &&
        candidate.role === "admin" &&
        candidate.password === password
    );

    if (!user) {
      throw new DemoError("Invalid admin login ID or password.", 401);
    }
    if (!user.isActive) {
      throw new DemoError("This admin account is disabled.", 403);
    }

    user.lastLoginAt = new Date().toISOString();
    await persist(db);
    return { token: `demo:${user.id}`, user: sessionUser(user) };
  },

  async loginManager(department, username, password): Promise<LoginResult> {
    const db = await getDatabase();
    const selectedDepartment = validateDepartment(department);
    const normalized = username.trim().toLowerCase();
    const user = db.users.find(
      (candidate) =>
        candidate.username === normalized &&
        candidate.role === "manager" &&
        candidate.department === selectedDepartment &&
        candidate.password === password
    );

    if (!user) {
      throw new DemoError("Invalid login ID or password.", 401);
    }
    if (!user.isActive) {
      throw new DemoError(
        "This account is disabled. Please contact your admin.",
        403
      );
    }

    user.lastLoginAt = new Date().toISOString();
    await persist(db);
    return { token: `demo:${user.id}`, user: sessionUser(user) };
  },

  async me(): Promise<SessionUser> {
    const db = await getDatabase();
    return sessionUser(currentUser(db));
  },

  async managerHome() {
    const db = await getDatabase();
    const manager = requireManager(db);
    const department = manager.department as Department;
    const managerEntries = latestFirst(
      db.entries.filter((entry) => entry.managerId === manager.id)
    );
    const today = managerEntries.filter((entry) => isToday(entry.createdAt));

    return {
      employees: db.employees
        .filter(
          (employee) =>
            employee.department === department && employee.isActive
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
      operations: db.operations
        .filter(
          (operation) =>
            operation.department === department && operation.isActive
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
      entries: managerEntries.slice(0, 20),
      stats: {
        todayEntries: today.length,
        todayPieces: today.reduce((sum, entry) => sum + entry.quantity, 0),
      },
      assignments: demoAssignments(db).filter(
        (assignment) => assignment.managerId === manager.id
      ),
    };
  },

  async managerLot(lotNo): Promise<ProductionLot | null> {
    const db = await getDatabase();
    const manager = requireManager(db);
    const department = manager.department as Department;

    if (department !== "PETTICOAT" && department !== "RMG") return null;

    const lot = productionLots(db).find(
      (candidate) =>
        candidate.department === department &&
        candidate.status === "active" &&
        candidate.lotNo.toLowerCase() === lotNo.trim().toLowerCase()
    );

    return lot ? toDemoProductionLot(lot) : null;
  },

  async createProductionLot(input: CreateProductionLotInput) {
    const db = await getDatabase();
    const manager = requireManager(db);
    const department = manager.department as Department;

    if (department !== "PETTICOAT" && department !== "RMG") {
      throw new DemoError(
        "The guided production workflow is available only in Petticoat.",
        403
      );
    }

    const employee = db.employees.find(
      (candidate) => candidate.id === input.employeeId
    );
    if (!employee || !employee.isActive || employee.department !== department) {
      throw new DemoError(
        "That employee is not available in your section.",
        400
      );
    }

    const lotNo = validateLotNo(input.lotNo);
    if (!allowsDemoStepAndLot(db, manager.id, "Cutting", lotNo)) {
      throw new DemoError(
        "Your admin has not assigned Cutting for this lot number to you.",
        403
      );
    }
    const duplicate = productionLots(db).some(
      (lot) =>
        lot.status === "active" &&
        lot.department === department &&
        lot.lotNo.toLowerCase() === lotNo.toLowerCase()
    );

    if (duplicate) {
      throw new DemoError(
        `Lot ${lotNo} is currently in use. Complete it before reusing it.`,
        409
      );
    }

    const cuttingOperation = db.operations.find(
      (operation) =>
        operation.department === department &&
        operation.name.toLowerCase() === "cutting" &&
        operation.isActive
    );

    if (!cuttingOperation) {
      throw new DemoError(
        "Cutting operation is not available. Please ask admin to add it.",
        400
      );
    }

    const meter = Number(input.meter);
    const width = Number(input.width);
    const panel = Number(input.panel);
    const quantity = validateQuantity(input.quantity);

    if (
      !Number.isFinite(meter) ||
      !Number.isFinite(width) ||
      !Number.isFinite(panel) ||
      meter < 0 ||
      width < 0 ||
      panel < 0
    ) {
      throw new DemoError("Meter, width and panel are required and must be valid numbers.");
    }

    const now = new Date().toISOString();
    const lot: DemoProductionLot = {
      id: makeId("lot"),
      managerId: manager.id,
      department,
      lotNo,
      meter,
      width,
      panel,
      remarks: typeof input.remarks === "string" ? input.remarks.trim() || null : null,
      quantity,
      status: "active",
      currentStage: "Interlock",
      completedOperations: ["Cutting"],
      availableOperations: ["Interlock"],
      createdAt: now,
      completedAt: null,
      isDumpLot: false,
      dumpCompleted: null,
      dumpUncompleted: null,
    };

    productionLots(db).push(lot);
    db.entries.push({
      id: makeId("entry"),
      employeeId: employee.id,
      employeeName: employee.name,
      managerId: manager.id,
      managerName: manager.name,
      operationId: cuttingOperation.id,
      operationName: cuttingOperation.name,
      lotNo,
      quantity,
      department,
      createdAt: now,
    });
    await persist(db);
    return toDemoProductionLot(lot);
  },

  async completeProductionStep(input) {
    const db = await getDatabase();
    const manager = requireManager(db);
    const department = manager.department as Department;
    const lot = productionLots(db).find(
      (candidate) => candidate.id === input.lotId
    );

    if (!lot || lot.department !== department || lot.status !== "active") {
      throw new DemoError("Production lot not found.", 404);
    }

    const employee = db.employees.find(
      (candidate) => candidate.id === input.employeeId
    );
    if (
      !employee ||
      !employee.isActive ||
      employee.department !== department
    ) {
      throw new DemoError(
        "That employee is not available in your section.",
        400
      );
    }

    const operation = db.operations.find(
      (candidate) => candidate.id === input.operationId
    );
    if (!operation || !operation.isActive || operation.department !== department) {
      throw new DemoError(
        "That operation is not available in your section.",
        400
      );
    }

    if (!allowsDemoStepAndLot(db, manager.id, operation.name, lot.lotNo)) {
      throw new DemoError(
        "Your admin has not assigned this work step and lot number to you.",
        403
      );
    }

    const state = guidedWorkflowState(lot.completedOperations);
    if (
      !state.availableOperations.some(
        (candidate) => candidate.toLowerCase() === operation.name.toLowerCase()
      )
    ) {
      throw new DemoError(
        `Complete ${state.availableOperations.join(" or ")} first.`,
        400
      );
    }

    const completedOperations = [...lot.completedOperations, operation.name];
    const finalState = guidedWorkflowState(completedOperations);
    const now = new Date().toISOString();

    lot.completedOperations = completedOperations;
    lot.currentStage = finalState.currentStage;
    lot.availableOperations = finalState.availableOperations;

    if (finalState.isComplete) {
      lot.status = "completed";
      lot.completedAt = now;
    }

    db.entries.push({
      id: makeId("entry"),
      employeeId: employee.id,
      employeeName: employee.name,
      managerId: manager.id,
      managerName: manager.name,
      operationId: operation.id,
      operationName: operation.name,
      lotNo: lot.lotNo,
      quantity: lot.quantity,
      department,
      createdAt: now,
      foldingStatus:
        operation.name.toLowerCase() === "folding"
          ? (input.foldingStatus ?? "finished")
          : null,
      foldingPcs:
        operation.name.toLowerCase() === "folding"
          ? (input.foldingPcs ?? lot.quantity)
          : null,
    });
    await persist(db);
    return toDemoProductionLot(lot);
  },

  async completedLotFolding(lotNo: string): Promise<CompletedLotFolding | null> {
    const db = await getDatabase();
    const manager = requireManager(db);
    const lot = productionLots(db)
      .filter((candidate) => candidate.status === "completed" && candidate.department === manager.department)
      .find((candidate) => candidate.lotNo.trim().toLowerCase() === lotNo.trim().toLowerCase());
    if (!lot || !allowsDemoStepAndLot(db, manager.id, "Folding", lot.lotNo)) return null;
    const entry = latestFirst(
      db.entries.filter(
        (item) => item.lotNo.trim().toLowerCase() === lot.lotNo.trim().toLowerCase() && item.operationName.toLowerCase() === "folding"
      )
    )[0];
    if (!entry) return null;
    const entered = entry.foldingPcs ?? null;
    const completedFolding =
      entry.foldingStatus === "unfinished"
        ? entered === null ? 0 : Math.max(0, lot.quantity - entered)
        : (entered ?? lot.quantity);
    const unfinishedFolding = Math.max(0, lot.quantity - completedFolding);
    return {
      lotId: lot.id,
      lotNo: lot.lotNo,
      quantity: lot.quantity,
      completedFolding,
      unfinishedFolding,
      fullyCompleted: unfinishedFolding === 0,
      employeeName: entry.employeeName,
      updatedAt: entry.createdAt,
    };
  },

  async updateCompletedLotFolding(
    lotId: string,
    input: { completedFolding?: number; unfinishedFolding?: number }
  ): Promise<CompletedLotFolding> {
    const db = await getDatabase();
    const manager = requireManager(db);
    const lot = productionLots(db).find(
      (candidate) => candidate.id === lotId && candidate.status === "completed" && candidate.department === manager.department
    );
    if (!lot || !allowsDemoStepAndLot(db, manager.id, "Folding", lot.lotNo)) {
      throw new DemoError("Completed lot not found or Folding not assigned.", 403);
    }
    const entry = latestFirst(
      db.entries.filter(
        (item) => item.lotNo.trim().toLowerCase() === lot.lotNo.trim().toLowerCase() && item.operationName.toLowerCase() === "folding"
      )
    )[0];
    if (!entry) throw new DemoError("Folding entry not found for this lot.", 404);

    const completed = input.completedFolding !== undefined
      ? Number(input.completedFolding)
      : lot.quantity - Number(input.unfinishedFolding ?? 0);
    const unfinished = lot.quantity - completed;
    entry.foldingStatus = unfinished === 0 ? "finished" : "unfinished";
    entry.foldingPcs = unfinished === 0 ? completed : unfinished;
    await persist(db);
    return {
      lotId: lot.id,
      lotNo: lot.lotNo,
      quantity: lot.quantity,
      completedFolding: completed,
      unfinishedFolding: unfinished,
      fullyCompleted: unfinished === 0,
      employeeName: entry.employeeName,
      updatedAt: entry.createdAt,
    };
  },

  async dumpLotEntry(): Promise<{ lot: ProductionLot }> {
    throw new DemoError("Dump lots are available only in live mode.", 400);
  },

  async managerEntries(limit = 100) {
    const db = await getDatabase();
    const manager = requireManager(db);
    return latestFirst(
      db.entries.filter((entry) => entry.managerId === manager.id)
    ).slice(0, limit);
  },

  async createWorkEntry(input) {
    const db = await getDatabase();
    const manager = requireManager(db);
    const employee = db.employees.find(
      (candidate) => candidate.id === input.employeeId
    );
    const operation = db.operations.find(
      (candidate) => candidate.id === input.operationId
    );

    if (
      !employee ||
      !employee.isActive ||
      employee.department !== manager.department
    ) {
      throw new DemoError(
        "That employee is not available in your section."
      );
    }
    if (
      !operation ||
      !operation.isActive ||
      operation.department !== manager.department
    ) {
      throw new DemoError(
        "That operation is not available in your section."
      );
    }

    const lotNo = validateLotNo(input.lotNo);
    if (!allowsDemoStepAndLot(db, manager.id, operation.name, lotNo)) {
      throw new DemoError(
        "Your admin has not assigned this work step and lot number to you.",
        403
      );
    }

    const entry: WorkEntry = {
      id: makeId("entry"),
      employeeId: employee.id,
      employeeName: employee.name,
      managerId: manager.id,
      managerName: manager.name,
      operationId: operation.id,
      operationName: operation.name,
      lotNo,
      quantity: validateQuantity(input.quantity),
      department: manager.department as Department,
      createdAt: new Date().toISOString(),
    };

    db.entries.push(entry);
    await persist(db);
    return entry;
  },

  async adminDashboard() {
    const db = await getDatabase();
    requireAdmin(db);
    const today = db.entries.filter((entry) => isToday(entry.createdAt));
    return {
      stats: {
        activeManagers: db.users.filter(
          (user) => user.role === "manager" && user.isActive
        ).length,
        activeEmployees: db.employees.filter((employee) => employee.isActive)
          .length,
        activeOperations: db.operations.filter(
          (operation) => operation.isActive
        ).length,
        todayEntries: today.length,
        todayPieces: today.reduce((sum, entry) => sum + entry.quantity, 0),
      },
      recentEntries: latestFirst(db.entries).slice(0, 8),
    };
  },

  async admins() {
    throw new DemoError(
      "Admin accounts can be managed only in live mode.",
      403
    );
  },

  async createAdmin() {
    throw new DemoError(
      "Admin accounts can be managed only in live mode.",
      403
    );
  },

  async deleteAdmin() {
    throw new DemoError(
      "Admin accounts can be managed only in live mode.",
      403
    );
  },

  async adminLots() {
    throw new DemoError(
      "Admin lots can be managed only in live mode.",
      403
    );
  },

  async updateAdminLot() {
    throw new DemoError(
      "Admin lots can be managed only in live mode.",
      403
    );
  },

  async deleteAdminLot() {
    throw new DemoError(
      "Admin lots can be managed only in live mode.",
      403
    );
  },

  async managers(options = {}) {
    const db = await getDatabase();
    requireAdmin(db);
    const search = options.search?.trim().toLowerCase() ?? "";
    const list = db.users
      .filter((user) => user.role === "manager")
      .filter(
        (user) =>
          !search ||
          user.name.toLowerCase().includes(search) ||
          user.username.toLowerCase().includes(search)
      )
      .map(managerFromUser)
      .sort((a, b) => {
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    const offset = options.offset ?? 0;
    const limit = options.limit;
    return {
      managers: limit ? list.slice(offset, offset + limit) : list,
      hasMore: limit ? offset + limit < list.length : false,
    };
  },

  async createManager(input) {
    const db = await getDatabase();
    requireAdmin(db);
    const username = validateUsername(input.username);
    if (db.users.some((user) => user.username === username)) {
      throw new DemoError("That login ID is already in use.", 409);
    }

    const user: DemoUser = {
      id: makeId("mgr"),
      name: validateName(input.name, "Manager name"),
      username,
      password: validatePassword(input.password),
      role: "manager",
      department: validateDepartment(input.department),
      isActive: true,
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
    };

    db.users.push(user);
    await persist(db);
    return managerFromUser(user);
  },

  async deleteManager(id) {
    const db = await getDatabase();
    requireAdmin(db);
    const user = db.users.find(
      (candidate) => candidate.id === id && candidate.role === "manager"
    );
    if (!user) throw new DemoError("Manager not found.", 404);

    if (db.entries.some((entry) => entry.managerId === id)) {
      throw new DemoError(
        `${user.name} has submitted production entries. Disable the account instead.`,
        409
      );
    }

    db.users = db.users.filter((candidate) => candidate.id !== user.id);
    await persist(db);
  },

  async updateManager(id, input) {
    const db = await getDatabase();
    requireAdmin(db);
    const user = db.users.find(
      (candidate) => candidate.id === id && candidate.role === "manager"
    );
    if (!user) throw new DemoError("Manager not found.", 404);

    if (input.name !== undefined) {
      user.name = validateName(input.name, "Manager name");
    }
    if (input.department !== undefined) {
      user.department = validateDepartment(input.department);
    }
    if (input.password !== undefined) {
      user.password = validatePassword(input.password);
    }
    if (input.isActive !== undefined) {
      user.isActive = Boolean(input.isActive);
    }

    await persist(db);
    return managerFromUser(user);
  },

  async employees(options = {}) {
    const db = await getDatabase();
    requireAdmin(db);
    const search = options.search?.trim().toLowerCase() ?? "";
    const list = db.employees
      .filter((employee) => !search || employee.name.toLowerCase().includes(search))
      .sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      if (a.department !== b.department) {
        return a.department.localeCompare(b.department);
      }
      return a.name.localeCompare(b.name);
    });
    const offset = options.offset ?? 0;
    const limit = options.limit;
    return {
      employees: limit ? list.slice(offset, offset + limit) : list,
      hasMore: limit ? offset + limit < list.length : false,
    };
  },

  async createEmployee(input) {
    const db = await getDatabase();
    requireAdmin(db);
    const operationIds = Array.isArray(input.operationIds)
      ? input.operationIds
      : [];
    const department = validateDepartment(input.department);

    if (operationIds.length === 0) {
      throw new DemoError(
        `Select at least one operation for this ${department} employee.`,
        400
      );
    }

    const employee: Employee = {
      id: makeId("emp"),
      name: validateName(input.name, "Employee name"),
      department,
      isActive: true,
      createdAt: new Date().toISOString(),
      operations: db.operations.filter((operation) =>
        operationIds.includes(operation.id) &&
        operation.department === department
      ),
    };
    db.employees.push(employee);
    await persist(db);
    return employee;
  },

  async updateEmployee(id, input) {
    const db = await getDatabase();
    requireAdmin(db);
    const employee = db.employees.find((candidate) => candidate.id === id);
    if (!employee) throw new DemoError("Employee not found.", 404);

    if (input.name !== undefined) {
      employee.name = validateName(input.name, "Employee name");
    }
    if (input.department !== undefined) {
      employee.department = validateDepartment(input.department);
    }
    if (input.isActive !== undefined) {
      employee.isActive = Boolean(input.isActive);
    }
    if (input.operationIds !== undefined) {
      const department = employee.department;
      if (input.operationIds.length === 0) {
        throw new DemoError(
          `Select at least one operation for this ${department} employee.`,
          400
        );
      }
      employee.operations = db.operations.filter((operation) =>
        input.operationIds?.includes(operation.id) &&
        operation.department === department
      );
    }

    await persist(db);
    return employee;
  },

  async deleteEmployee(id) {
    const db = await getDatabase();
    requireAdmin(db);
    const employee = db.employees.find((candidate) => candidate.id === id);
    if (!employee) throw new DemoError("Employee not found.", 404);

    if (db.entries.some((entry) => entry.employeeId === id)) {
      throw new DemoError(
        `${employee.name} has submitted production entries. Disable the employee instead.`,
        409
      );
    }

    db.employees = db.employees.filter((candidate) => candidate.id !== employee.id);
    await persist(db);
  },

  async operations() {
    const db = await getDatabase();
    requireAdmin(db);
    return [...db.operations].sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      if (a.department !== b.department) {
        return a.department.localeCompare(b.department);
      }
      return a.name.localeCompare(b.name);
    });
  },

  async createOperation(input) {
    const db = await getDatabase();
    requireAdmin(db);
    const name = validateName(input.name, "Operation name", 60);
    const department = validateDepartment(input.department);
    if (
      db.operations.some(
        (operation) =>
          operation.department === department &&
          operation.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      throw new DemoError(
        "That operation already exists for this department.",
        409
      );
    }

    const operation: Operation = {
      id: makeId("op"),
      name,
      department,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    db.operations.push(operation);
    await persist(db);
    return operation;
  },

  async updateOperation(id, input) {
    const db = await getDatabase();
    requireAdmin(db);
    const operation = db.operations.find((candidate) => candidate.id === id);
    if (!operation) throw new DemoError("Operation not found.", 404);

    if (input.name !== undefined) {
      operation.name = validateName(input.name, "Operation name", 60);
    }
    if (input.department !== undefined) {
      operation.department = validateDepartment(input.department);
    }
    if (input.isActive !== undefined) {
      operation.isActive = Boolean(input.isActive);
    }

    const duplicate = db.operations.some(
      (candidate) =>
        candidate.id !== operation.id &&
        candidate.department === operation.department &&
        candidate.name.toLowerCase() === operation.name.toLowerCase()
    );
    if (duplicate) {
      throw new DemoError(
        "That operation already exists for this department.",
        409
      );
    }

    await persist(db);
    return operation;
  },

  async adminEmployeeReport() {
    throw new DemoError(
      "Excel reports are available only in live mode.",
      403
    );
  },

  async adminReportEntries(input) {
    const db = await getDatabase();
    requireAdmin(db);

    return db.entries
      .filter((entry) => {
        const key = dateKeyInTimeZone(new Date(entry.createdAt));

        if (key !== input.date) return false;
        if (input.department && entry.department !== input.department) {
          return false;
        }

        return true;
      })
      .sort(
        (left, right) =>
          new Date(left.createdAt).getTime() -
          new Date(right.createdAt).getTime()
      );
  },

  async entries(department, limit = 100, search = "", offset = 0) {
    const db = await getDatabase();
    requireAdmin(db);
    const lotNumber = search.trim().toLowerCase();
    const list = latestFirst(
      db.entries.filter(
        (entry) =>
          (!department || entry.department === department) &&
          (!lotNumber || entry.lotNo.toLowerCase().includes(lotNumber))
      )
    );
    return {
      entries: list.slice(offset, offset + limit),
      hasMore: offset + limit < list.length,
    };
  },

  async transportNames(): Promise<TransportName[]> {
    const db = await getDatabase();
    requireManager(db);
    return demoTransportNames(db);
  },

  async transportSheets(): Promise<TransportSheet[]> {
    const db = await getDatabase();
    const manager = requireManager(db);
    return (db.transportSheets ?? [])
      .filter((sheet) => sheet.managerId === manager.id)
      .sort((a, b) => b.serialId - a.serialId);
  },

  async transportSheetBySerial(serialId: number): Promise<TransportSheet | null> {
    const db = await getDatabase();
    const manager = requireManager(db);
    return (
      (db.transportSheets ?? []).find(
        (sheet) => sheet.serialId === serialId && sheet.managerId === manager.id
      ) ?? null
    );
  },

  async createTransportSheet(input) {
    const db = await getDatabase();
    const manager = requireManager(db);
    if (!allowsDemoStepAndLot(db, manager.id, "Transport")) {
      throw new DemoError(
        "Transport is not enabled for your account. Ask your admin to assign it.",
        403
      );
    }
    const name = demoTransportNames(db).find(
      (candidate) => candidate.id === input.transportNameId && candidate.isActive
    );
    if (!name) throw new DemoError("Select an active transport name.", 400);

    const entries = validateDemoTransportEntries(input.entries, db.transportSheets ?? []);
    const sheets = db.transportSheets ?? [];
    const serialId = sheets.reduce((max, sheet) => Math.max(max, sheet.serialId), 0) + 1;
    const now = new Date().toISOString();
    const sheet: TransportSheet = {
      id: makeId("tsheet"),
      serialId,
      sheetDate: dateKeyInTimeZone(new Date()),
      sheetAt: now,
      department: manager.department as Department,
      managerId: manager.id,
      managerName: manager.name,
      transportNameId: name.id,
      transportName: name.name,
      entries: entries.map((entry, index) => ({
        id: makeId("tentry"),
        sheetId: "",
        slNo: index + 1,
        lrNo: entry.lrNo,
        nagNo: entry.nagNo,
        baleNos: entry.baleNos,
        baleCount: entry.baleNos.filter(Boolean).length,
        status: entry.baleNos.filter(Boolean).length === entry.nagNo ? "Claimed" : "Unclaimed",
        createdAt: now,
        updatedAt: now,
      })),
      createdAt: now,
      updatedAt: now,
    };
    sheet.entries = sheet.entries.map((entry) => ({ ...entry, sheetId: sheet.id }));
    db.transportSheets = [sheet, ...sheets];
    await persist(db);
    return sheet;
  },

  async updateTransportSheet(id, input) {
    const db = await getDatabase();
    const manager = requireManager(db);
    if (!allowsDemoStepAndLot(db, manager.id, "Transport")) {
      throw new DemoError(
        "Transport is not enabled for your account. Ask your admin to assign it.",
        403
      );
    }
    const sheet = (db.transportSheets ?? []).find(
      (candidate) => candidate.id === id && candidate.managerId === manager.id
    );
    if (!sheet) throw new DemoError("Transport sheet not found.", 404);

    if (input.baleNos) {
      for (const [entryId, rawValues] of Object.entries(input.baleNos)) {
        const entry = sheet.entries.find((candidate) => candidate.id === entryId);
        if (!entry) {
          throw new DemoError("A bale update refers to an entry not on this sheet.", 400);
        }
        if (!Array.isArray(rawValues) || rawValues.length !== entry.nagNo) {
          throw new DemoError(
            `Provide exactly ${entry.nagNo} bale box(es) for LR No. ${entry.lrNo}.`,
            400
          );
        }
        if (rawValues.some((value) => value !== "" && !/^\d{1,6}$/.test(value))) {
          throw new DemoError(
            `Each filled Bale No. for LR No. ${entry.lrNo} must be 1 to 6 digits.`,
            400
          );
        }
        entry.baleNos = rawValues;
        entry.baleCount = rawValues.filter((value) => value !== "").length;
        entry.status = entry.baleCount === entry.nagNo ? "Claimed" : "Unclaimed";
        entry.updatedAt = new Date().toISOString();
      }
    }

    if (input.addEntries && input.addEntries.length > 0) {
      const additions = validateDemoTransportEntries(
        input.addEntries,
        db.transportSheets ?? []
      );
      const nextSl =
        sheet.entries.reduce((max, entry) => Math.max(max, entry.slNo), 0) + 1;
      const now = new Date().toISOString();
      additions.forEach((addition, index) => {
        const baleCount = addition.baleNos.filter(Boolean).length;
        sheet.entries.push({
          id: makeId("tentry"),
          sheetId: sheet.id,
          slNo: nextSl + index,
          lrNo: addition.lrNo,
          nagNo: addition.nagNo,
          baleNos: addition.baleNos,
          baleCount,
          status: baleCount === addition.nagNo ? "Claimed" : "Unclaimed",
          createdAt: now,
          updatedAt: now,
        });
      });
    }
    sheet.updatedAt = new Date().toISOString();
    await persist(db);
    return sheet;
  },

  async grnConfig() {
    const db = await getDatabase();
    requireManager(db);
    const items = demoGrnItems(db);
    const serial = db.grnNextSerial ?? 1;
    return {
      prefix: "GRN",
      financialYear: "26/27",
      validUntilMonth: "2027-03",
      expired: false,
      grnNo: `GRN/26/27/${String(serial).padStart(4, "0")}`,
      date: dateKeyInTimeZone(new Date()),
      items,
    };
  },

  async grnBaleOptions(baleNo: string) {
    const db = await getDatabase();
    requireManager(db);
    return demoGrnBaleOptions(db, baleNo);
  },

  async grns(limit = 20) {
    const db = await getDatabase();
    const manager = requireManager(db);
    return (db.grns ?? [])
      .filter((grn) => grn.managerId === manager.id)
      .sort((a, b) => b.serialNo - a.serialNo)
      .slice(0, limit);
  },

  async createGrn(baleInputs: GrnBaleInput[]) {
    const db = await getDatabase();
    const manager = requireManager(db);
    const department = manager.department as Department;

    if (!allowsDemoStepAndLot(db, manager.id, "GRN", null)) {
      throw new DemoError("GRN is not enabled for your account. Ask your admin to allow it.", 403);
    }
    if (!Array.isArray(baleInputs) || baleInputs.length < 1 || baleInputs.length > 100) {
      throw new DemoError("A GRN must contain between 1 and 100 bales.", 400);
    }

    const items = demoGrnItems(db);
    const itemMap = new Map(items.map((item) => [item.id, item]));
    const activeGrns = db.grns ?? [];
    const used = new Set(
      activeGrns
        .filter((grn) => grn.status === "active")
        .flatMap((grn) => grn.bales.map((bale) => `${bale.lrNo}:${bale.baleNo}`)),
    );
    const seen = new Set<string>();

    const resolved = baleInputs.map((bale) => {
      if (!/^\d{15}$/.test(bale.lrNo) || !/^\d{1,6}$/.test(bale.baleNo)) {
        throw new DemoError("Invalid LR No. or Bale No.", 400);
      }
      const key = `${bale.lrNo}:${bale.baleNo}`;
      const options = demoGrnBaleOptions(db, bale.baleNo);
      if (!options.some((option) => option.lrNo === bale.lrNo)) {
        throw new DemoError("Bale not found in Transport Sheet", 400);
      }
      if (seen.has(key) || used.has(key)) {
        throw new DemoError(
          `Bale ${bale.baleNo} under LR No. ${bale.lrNo} is already received.`,
          409,
        );
      }
      seen.add(key);

      const item = itemMap.get(bale.itemId);
      if (!item || !item.isActive) {
        throw new DemoError("Select an active item.", 400);
      }
      const allowedUnits = [item.unitOfMeasure, item.alternateUnit].filter(Boolean);
      if (!allowedUnits.includes(bale.unit)) {
        throw new DemoError(`Unit must be ${allowedUnits.join(" or ")}.`, 400);
      }
      if (!Array.isArray(bale.shades) || bale.shades.length < 1 || bale.shades.length > 50) {
        throw new DemoError("Add between 1 and 50 shade rows per bale.", 400);
      }
      const transportName =
        options.find((option) => option.lrNo === bale.lrNo)?.transportName ?? "";
      return {
        ...bale,
        transportName,
        itemCode: item.itemCode,
        shades: bale.shades.map((shade, index) => {
          const quantity = Number(shade.quantity);
          if (!Number.isFinite(quantity) || quantity <= 0 || Math.round(quantity * 10000) / 10000 !== quantity) {
            throw new DemoError("Shade quantity must be positive with up to 4 decimals.", 400);
          }
          return {
            shadeNo: String(index + 1).padStart(3, "0"),
            itemCode: item.itemCode,
            quantity,
          };
        }),
      };
    });

    const serialNo = db.grnNextSerial ?? 1;
    const grnNo = `GRN/26/27/${String(serialNo).padStart(4, "0")}`;
    const now = new Date().toISOString();
    const grnId = makeId("grn");

    const bales = resolved.map((bale, index) => {
      const baleId = makeId(`grn_bale_${index}`);
      return {
        id: baleId,
        grnId,
        lrNo: bale.lrNo,
        baleNo: bale.baleNo,
        transportName: bale.transportName,
        itemId: bale.itemId,
        itemName: itemMap.get(bale.itemId)?.name ?? "",
        itemCode: bale.itemCode,
        unit: bale.unit,
        cancelled: false,
        shades: bale.shades.map((shade, shadeIndex) => ({
          id: makeId(`grn_shade_${index}_${shadeIndex}`),
          grnBaleId: baleId,
          shadeNo: shade.shadeNo,
          itemCode: shade.itemCode,
          quantity: shade.quantity,
        })),
      };
    });

    const grn: GrnDetail = {
      id: grnId,
      serialNo,
      grnNo,
      prefix: "GRN",
      financialYear: "26/27",
      grnDate: dateKeyInTimeZone(new Date()),
      department,
      managerId: manager.id,
      managerName: manager.name,
      status: "active",
      editReason: null,
      cancelReason: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
      baleCount: bales.length,
      bales,
    };

    db.grns = [...activeGrns, grn];
    db.grnNextSerial = serialNo + 1;
    await persist(db);
    return grn;
  },

  async gssConfig() {
    const db = await getDatabase();
    requireManager(db);
    const series = demoGssSeries(db);
    return {
      financialYear: "26/27",
      validUntilMonth: "2027-03",
      expired: false,
      gssNo: `GSS/26/27/${String(db.gssNextSerial ?? 1).padStart(4, "0")}`,
      date: dateKeyInTimeZone(new Date()),
      series,
    };
  },

  async gssMeterOptions(itemCode: string, shadeNo: string) {
    const db = await getDatabase();
    requireManager(db);
    return demoGssMeterOptions(db)
      .filter(
        (option) =>
          option.itemCode.trim().toLowerCase() === itemCode.trim().toLowerCase() &&
          option.shadeNo === shadeNo,
      )
      .sort((a, b) => a.grnNo.localeCompare(b.grnNo));
  },

  async gss(limit = 20) {
    const db = await getDatabase();
    const manager = requireManager(db);
    return (db.gss ?? [])
      .filter((item) => item.managerId === manager.id)
      .sort((a, b) => b.serialNo - a.serialNo)
      .slice(0, limit);
  },

  async createGss(seriesId: string, rows: { grnShadeId: string }[]) {
    const db = await getDatabase();
    const manager = requireManager(db);
    const department = manager.department as Department;

    if (!allowsDemoStepAndLot(db, manager.id, "GSS", null)) {
      throw new DemoError("GSS is not enabled for your account. Ask your admin to allow it.", 403);
    }
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
      throw new DemoError("A GSS must contain between 1 and 100 rows.", 400);
    }
    const series = demoGssSeries(db).find((item) => item.id === seriesId && item.isActive);
    if (!series) {
      throw new DemoError("Selected lot series is not available.", 400);
    }

    const allOptions = demoGssMeterOptions(db);
    const optionMap = new Map(allOptions.map((option) => [option.grnShadeId, option]));
    const activeGss = db.gss ?? [];
    const usedShades = new Set(
      activeGss
        .filter((item) => item.status === "active")
        .flatMap((item) => item.rows.filter((row) => !row.cancelled).map((row) => row.grnShadeId)),
    );
    const seen = new Set<string>();
    const resolved = rows.map((row) => {
      const option = optionMap.get(row.grnShadeId);
      if (!option) {
        throw new DemoError("Meter not found in GRN", 400);
      }
      if (seen.has(option.grnShadeId) || usedShades.has(option.grnShadeId)) {
        throw new DemoError("A GRN shade entry in this GSS is already used.", 409);
      }
      seen.add(option.grnShadeId);
      return option;
    });

    const occupied = new Set([
      ...(db.gssAllocations ?? []),
      ...productionLots(db).map((lot) => lot.lotNo),
    ]);
    const lotNumbers: string[] = [];
    for (
      let candidate = series.baseNumber + 1;
      candidate <= series.baseNumber + 999 && lotNumbers.length < resolved.length;
      candidate += 1
    ) {
      if (!occupied.has(String(candidate))) lotNumbers.push(String(candidate));
    }
    if (lotNumbers.length < resolved.length) {
      throw new DemoError(
        `Selected series ${series.baseNumber} is full. Choose another series.`,
        409,
      );
    }

    const serialNo = db.gssNextSerial ?? 1;
    const gssNo = `GSS/26/27/${String(serialNo).padStart(4, "0")}`;
    const now = new Date().toISOString();
    const gssId = makeId("gss");

    const gssRows: GssDetail["rows"] = resolved.map((option, index) => ({
      id: makeId(`gss_row_${index}`),
      gssId,
      grnShadeId: option.grnShadeId,
      grnNo: option.grnNo,
      baleNo: option.baleNo,
      itemCode: option.itemCode,
      shadeNo: option.shadeNo,
      meter: option.meter,
      lotNumber: lotNumbers[index],
      seriesId: series.id,
      cancelled: false,
    }));

    const gss: GssDetail = {
      id: gssId,
      serialNo,
      gssNo,
      financialYear: "26/27",
      gssDate: dateKeyInTimeZone(new Date()),
      department,
      managerId: manager.id,
      managerName: manager.name,
      status: "active",
      editReason: null,
      cancelReason: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
      rowCount: gssRows.length,
      totalMeters: Number(gssRows.reduce((sum, row) => sum + row.meter, 0).toFixed(4)),
      rows: gssRows,
    };

    db.gss = [...activeGss, gss];
    db.gssAllocations = [...(db.gssAllocations ?? []), ...lotNumbers];
    db.gssNextSerial = serialNo + 1;
    await persist(db);
    return gss;
  },
};

function demoGssSeries(db: DemoDatabase): GssLotSeries[] {
  if (!Array.isArray(db.gssSeries)) {
    const now = new Date().toISOString();
    const occupied = new Set([
      ...(db.gssAllocations ?? []),
      ...productionLots(db).map((lot) => lot.lotNo),
    ]);
    db.gssSeries = [1000, 2000, 3000, 7000].map((baseNumber): GssLotSeries => {
      let nextLotNumber: number | null = null;
      for (let candidate = baseNumber + 1; candidate <= baseNumber + 999; candidate += 1) {
        if (!occupied.has(String(candidate))) {
          nextLotNumber = candidate;
          break;
        }
      }
      return {
        id: `demo_gss_series_${baseNumber}`,
        baseNumber,
        isActive: true,
        allocatedCount: 0,
        nextLotNumber,
        createdAt: now,
        updatedAt: now,
      };
    });
  }
  return db.gssSeries.filter((series) => series.isActive);
}

function demoGssMeterOptions(db: DemoDatabase): GssMeterOption[] {
  return (db.grns ?? [])
    .filter((grn) => grn.status === "active")
    .flatMap((grn) =>
      grn.bales
        .filter((bale) => !bale.cancelled)
        .flatMap((bale) =>
          bale.shades.map((shade) => ({
            grnShadeId: shade.id,
            grnNo: grn.grnNo,
            baleNo: bale.baleNo,
            itemCode: shade.itemCode,
            shadeNo: shade.shadeNo,
            meter: shade.quantity,
            unit: bale.unit,
          })),
        ),
    );
}

function demoGrnItems(db: DemoDatabase): GrnItem[] {
  if (!Array.isArray(db.grnItems)) {
    const now = new Date().toISOString();
    db.grnItems = DEFAULT_GRN_ITEMS.map((item) => ({ ...item, createdAt: now, updatedAt: now }));
  }
  return db.grnItems.filter((item) => item.isActive).sort((a, b) => a.name.localeCompare(b.name));
}

function demoGrnBaleOptions(db: DemoDatabase, baleNo: string): GrnBaleOption[] {
  const found = new Map<string, GrnBaleOption>();
  for (const sheet of db.transportSheets ?? []) {
    for (const entry of sheet.entries) {
      if (entry.baleNos.includes(baleNo)) {
        const key = `${entry.lrNo}:${sheet.serialId}`;
        if (!found.has(key)) {
          found.set(key, {
            lrNo: entry.lrNo,
            transportName: sheet.transportName,
            sheetSerialId: sheet.serialId,
            department: sheet.department,
          });
        }
      }
    }
  }
  return [...found.values()].sort((a, b) => a.lrNo.localeCompare(b.lrNo));
}

function demoTransportNames(db: DemoDatabase): TransportName[] {
  if (!Array.isArray(db.transportNames)) {
    const now = new Date().toISOString();
    db.transportNames = DEFAULT_TRANSPORT_NAMES.map((name, index) => ({
      id: `demo_transport_${index + 1}`,
      name,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    }));
  }
  return [...db.transportNames]
    .filter((name) => name.isActive)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function validateDemoTransportEntries(
  entries: { lrNo: string; nagNo: number; baleNos?: string[] }[],
  sheets: TransportSheet[]
): { lrNo: string; nagNo: number; baleNos: string[] }[] {
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 50) {
    throw new DemoError("Add between 1 and 50 entries at a time.", 400);
  }
  const usedLrs = new Set(sheets.flatMap((sheet) => sheet.entries.map((entry) => entry.lrNo)));
  const seen = new Set<string>();
  return entries.map((entry) => {
    const lrNo = String(entry.lrNo ?? "").trim();
    if (!/^\d{15}$/.test(lrNo)) {
      throw new DemoError("LR No. must be exactly 15 digits.", 400);
    }
    if (seen.has(lrNo) || usedLrs.has(lrNo)) {
      throw new DemoError(`LR No. ${lrNo} is already used on another sheet.`, 409);
    }
    seen.add(lrNo);
    const nagNo = Number(entry.nagNo);
    if (!Number.isInteger(nagNo) || nagNo < 1 || nagNo > 100) {
      throw new DemoError("NAG No. must be a whole number from 1 to 100.", 400);
    }
    const baleNos = Array.isArray(entry.baleNos) ? [...entry.baleNos] : Array(nagNo).fill("");
    if (baleNos.length !== nagNo) {
      throw new DemoError(`Provide exactly ${nagNo} bale box(es) for LR No. ${lrNo}.`, 400);
    }
    if (baleNos.some((value) => value !== "" && !/^\d{1,6}$/.test(value))) {
      throw new DemoError(`Each filled Bale No. for LR No. ${lrNo} must be 1 to 6 digits.`, 400);
    }
    return { lrNo, nagNo, baleNos };
  });
}
