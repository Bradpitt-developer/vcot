import { useEffect, useState } from "react";
import {
  api, type Department, type Employee, type Manager, type Operation,
} from "../api";

type Tab = "managers" | "employees" | "operations";
const PAGE = 25;

export default function People() {
  const [tab, setTab] = useState<Tab>("managers");
  const [search, setSearch] = useState("");
  const [managers, setManagers] = useState<Manager[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [mHasMore, setMHasMore] = useState(false);
  const [eHasMore, setEHasMore] = useState(false);
  const [mOffset, setMOffset] = useState(0);
  const [eOffset, setEOffset] = useState(0);
  const [error, setError] = useState("");
  const [managerForm, setManagerForm] = useState(false);
  const [employeeForm, setEmployeeForm] = useState(false);
  const [operationForm, setOperationForm] = useState(false);
  const [editEmployee, setEditEmployee] = useState<Employee | null>(null);
  const [resetManager, setResetManager] = useState<Manager | null>(null);
  const [form, setForm] = useState({ name: "", username: "", password: "", department: "PETTICOAT" as Department });
  const [employeeOps, setEmployeeOps] = useState<string[]>([]);

  async function loadManagers(offset = 0, term = search) {
    try {
      const result = await api.managers(PAGE, offset, term);
      setManagers((current) => (offset === 0 ? result.managers : [...current, ...result.managers]));
      setMOffset(offset + result.managers.length);
      setMHasMore(result.hasMore);
    } catch (err) { setError((err as Error).message); }
  }
  async function loadEmployees(offset = 0, term = search) {
    try {
      const result = await api.employees(PAGE, offset, term);
      setEmployees((current) => (offset === 0 ? result.employees : [...current, ...result.employees]));
      setEOffset(offset + result.employees.length);
      setEHasMore(result.hasMore);
    } catch (err) { setError((err as Error).message); }
  }
  async function loadOperations() {
    try { setOperations((await api.operations()).operations); } catch (err) { setError((err as Error).message); }
  }

  useEffect(() => { void loadManagers(); void loadEmployees(); void loadOperations(); }, []);
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (tab === "managers") void loadManagers(0, search);
      if (tab === "employees") void loadEmployees(0, search);
    }, 250);
    return () => clearTimeout(timeout);
  }, [search, tab]);

  function openManagerForm() {
    setForm({ name: "", username: "", password: "", department: "PETTICOAT" });
    setManagerForm(true);
  }
  function openEmployeeForm() {
    setForm({ name: "", username: "", password: "", department: "PETTICOAT" });
    setEmployeeOps([]);
    setEmployeeForm(true);
  }
  function openOperationForm() {
    setForm({ name: "", username: "", password: "", department: "PETTICOAT" });
    setOperationForm(true);
  }

  async function createManager() {
    try {
      await api.createManager({ name: form.name.trim(), username: form.username.trim().toLowerCase(), password: form.password, department: form.department });
      setManagerForm(false);
      void loadManagers(0, search);
    } catch (err) { setError((err as Error).message); }
  }
  async function createEmployee() {
    try {
      await api.createEmployee({ name: form.name.trim(), department: form.department, operationIds: employeeOps });
      setEmployeeForm(false);
      void loadEmployees(0, search);
    } catch (err) { setError((err as Error).message); }
  }
  async function createOperation() {
    try {
      await api.createOperation({ name: form.name.trim(), department: form.department });
      setOperationForm(false);
      void loadOperations();
    } catch (err) { setError((err as Error).message); }
  }
  async function saveEmployee() {
    if (!editEmployee) return;
    try {
      await api.updateEmployee(editEmployee.id, { name: form.name.trim(), operationIds: employeeOps });
      setEditEmployee(null);
      void loadEmployees(0, search);
    } catch (err) { setError((err as Error).message); }
  }
  async function saveManagerPassword() {
    if (!resetManager) return;
    try {
      await api.updateManager(resetManager.id, { password: form.password });
      setResetManager(null);
    } catch (err) { setError((err as Error).message); }
  }
  async function removeManager(id: string) {
    if (!window.confirm("Delete this manager? This cannot be undone.")) return;
    try { await api.deleteManager(id); void loadManagers(0, search); } catch (err) { setError((err as Error).message); }
  }
  async function removeEmployee(id: string) {
    if (!window.confirm("Delete this employee? This cannot be undone.")) return;
    try { await api.deleteEmployee(id); void loadEmployees(0, search); } catch (err) { setError((err as Error).message); }
  }
  async function toggleOperation(operation: Operation) {
    try { await api.updateOperation(operation.id, { isActive: !operation.isActive }); void loadOperations(); }
    catch (err) { setError((err as Error).message); }
  }

  const activeOps = operations.filter((operation) => operation.isActive);

  return (
    <>
      <div className="page-head">
        <div><h1>People</h1><p>Managers, employees and operations across both sections.</p></div>
        <button className="btn" onClick={tab === "managers" ? openManagerForm : tab === "employees" ? openEmployeeForm : openOperationForm}>
          + Add {tab === "managers" ? "manager" : tab === "employees" ? "employee" : "operation"}
        </button>
      </div>
      {error ? <div className="error">{error}</div> : null}
      <div className="toolbar">
        <div className="chips">
          {(["managers", "employees", "operations"] as Tab[]).map((item) => (
            <button key={item} className={`chip${tab === item ? " active" : ""}`} onClick={() => setTab(item)}>
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
        {tab !== "operations" ? (
          <div className="search"><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${tab}`} /></div>
        ) : null}
      </div>

      {tab === "managers" ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Login ID</th><th>Section</th><th>Status</th><th>Last login</th><th>Actions</th></tr></thead>
            <tbody>
              {managers.map((manager) => (
                <tr key={manager.id}>
                  <td><strong>{manager.name}</strong></td><td>@{manager.username}</td>
                  <td><span className={`pill ${manager.department.toLowerCase()}`}>{manager.department === "PETTICOAT" ? "Petticoat" : "RMG"}</span></td>
                  <td><span className={`pill ${manager.isActive ? "active" : "disabled"}`}>{manager.isActive ? "Active" : "Disabled"}</span></td>
                  <td>{manager.lastLoginAt ? new Date(manager.lastLoginAt).toLocaleString("en-IN") : "—"}</td>
                  <td><div className="row-actions">
                    <button className="btn secondary small" onClick={() => { setResetManager(manager); setForm({ ...form, password: "" }); }}>Reset password</button>
                    <button className="btn danger small" onClick={() => void removeManager(manager.id)}>Delete</button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {mHasMore ? <div className="load-more"><button className="btn secondary" onClick={() => void loadManagers(mOffset)}>Load more managers</button></div> : null}
        </div>
      ) : null}

      {tab === "employees" ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Section</th><th>Assigned operations</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {employees.map((employee) => (
                <tr key={employee.id}>
                  <td><strong>{employee.name}</strong></td>
                  <td><span className={`pill ${employee.department.toLowerCase()}`}>{employee.department === "PETTICOAT" ? "Petticoat" : "RMG"}</span></td>
                  <td>{employee.operations.map((o) => o.name).join(", ") || "—"}</td>
                  <td><span className={`pill ${employee.isActive ? "active" : "disabled"}`}>{employee.isActive ? "Active" : "Disabled"}</span></td>
                  <td><div className="row-actions">
                    <button className="btn secondary small" onClick={() => { setEditEmployee(employee); setForm({ ...form, name: employee.name }); setEmployeeOps(employee.operations.map((o) => o.id)); }}>Edit</button>
                    <button className="btn danger small" onClick={() => void removeEmployee(employee.id)}>Delete</button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {eHasMore ? <div className="load-more"><button className="btn secondary" onClick={() => void loadEmployees(eOffset)}>Load more employees</button></div> : null}
        </div>
      ) : null}

      {tab === "operations" ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Operation</th><th>Section</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {operations.map((operation) => (
                <tr key={operation.id}>
                  <td><strong>{operation.name}</strong></td>
                  <td><span className={`pill ${operation.department.toLowerCase()}`}>{operation.department === "PETTICOAT" ? "Petticoat" : "RMG"}</span></td>
                  <td><span className={`pill ${operation.isActive ? "active" : "disabled"}`}>{operation.isActive ? "Active" : "Disabled"}</span></td>
                  <td><button className="btn secondary small" onClick={() => void toggleOperation(operation)}>{operation.isActive ? "Disable" : "Enable"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {managerForm || employeeForm || operationForm ? (
        <div className="backdrop" onClick={() => { setManagerForm(false); setEmployeeForm(false); setOperationForm(false); }}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Add {managerForm ? "manager" : employeeForm ? "employee" : "operation"}</h3>
            <p className="modal-sub">This saves directly to the app database.</p>
            {managerForm ? (
              <>
                <div className="field"><label>Full name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name" /></div>
                <div className="field"><label>Login ID</label><input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })} placeholder="login.id" /></div>
                <div className="field"><label>Password</label><input value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 4 characters" /></div>
              </>
            ) : null}
            {employeeForm ? (
              <div className="field"><label>Employee name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name" /></div>
            ) : null}
            {operationForm ? (
              <div className="field"><label>Operation name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Kamarpatti" /></div>
            ) : null}
            <div className="field"><label>Section</label>
              <select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value as Department })}>
                <option value="PETTICOAT">Petticoat</option><option value="RMG">RMG</option>
              </select>
            </div>
            {employeeForm ? (
              <div className="field"><label>Assigned operations</label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {activeOps.filter((o) => o.department === form.department).map((o) => (
                    <button key={o.id} className={`chip${employeeOps.includes(o.id) ? " active" : ""}`} onClick={() => setEmployeeOps((current) => current.includes(o.id) ? current.filter((id) => id !== o.id) : [...current, o.id])}>{o.name}</button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => { setManagerForm(false); setEmployeeForm(false); setOperationForm(false); }}>Cancel</button>
              <button className="btn" onClick={managerForm ? () => void createManager() : employeeForm ? () => void createEmployee() : () => void createOperation()}>Save</button>
            </div>
          </div>
        </div>
      ) : null}

      {editEmployee ? (
        <div className="backdrop" onClick={() => setEditEmployee(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Edit employee</h3><p className="modal-sub">Rename them or change assigned tasks.</p>
            <div className="field"><label>Employee name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="field"><label>Assigned operations</label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {activeOps.filter((o) => o.department === editEmployee.department).map((o) => (
                  <button key={o.id} className={`chip${employeeOps.includes(o.id) ? " active" : ""}`} onClick={() => setEmployeeOps((current) => current.includes(o.id) ? current.filter((id) => id !== o.id) : [...current, o.id])}>{o.name}</button>
                ))}
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setEditEmployee(null)}>Cancel</button>
              <button className="btn" onClick={() => void saveEmployee()}>Save</button>
            </div>
          </div>
        </div>
      ) : null}

      {resetManager ? (
        <div className="backdrop" onClick={() => setResetManager(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Reset password</h3><p className="modal-sub">{resetManager.name} · @{resetManager.username}</p>
            <div className="field"><label>New password</label><input value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setResetManager(null)}>Cancel</button>
              <button className="btn" onClick={() => void saveManagerPassword()}>Reset password</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
