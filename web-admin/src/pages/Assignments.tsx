import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import {
  api,
  type Manager,
  type ManagerAssignment,
  type Operation,
} from "../api";

type Draft = { managerId: string; workStep: string; lotNo: string };

export default function Assignments() {
  const [managers, setManagers] = useState<Manager[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [assignments, setAssignments] = useState<ManagerAssignment[]>([]);
  const [selectedManagerId, setSelectedManagerId] = useState("");
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ManagerAssignment | null>(null);
  const [draft, setDraft] = useState<Draft>({ managerId: "", workStep: "", lotNo: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [managerResult, operationResult, assignmentResult] = await Promise.all([
        api.managers(100, 0, ""),
        api.operations(),
        api.assignments("", 100, 0),
      ]);
      setManagers(managerResult.managers);
      setOperations(operationResult.operations);
      setAssignments(assignmentResult.assignments);
      setSelectedManagerId((current) =>
        current || managerResult.managers[0]?.id || ""
      );
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load assignments.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedManager = managers.find((item) => item.id === selectedManagerId);
  const managerAssignments = useMemo(
    () => assignments.filter((item) => item.managerId === selectedManagerId),
    [assignments, selectedManagerId]
  );

  const stepOptions = useMemo(() => {
    if (!selectedManager) return ["Transport", "GRN"];
    return [
      ...operations
        .filter((item) => item.isActive && item.department === selectedManager.department)
        .map((item) => item.name),
      "Transport",
      "GRN",
      "GSS",
    ];
  }, [operations, selectedManager]);

  function openAdd() {
    setEditing(null);
    setDraft({
      managerId: selectedManagerId,
      workStep: stepOptions[0] || "",
      lotNo: "",
    });
    setFormOpen(true);
    setError("");
  }

  function openEdit(item: ManagerAssignment) {
    setEditing(item);
    setDraft({
      managerId: item.managerId,
      workStep: item.workStep,
      lotNo: item.lotNo ?? "",
    });
    setFormOpen(true);
    setError("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const lotNo = draft.workStep.trim().toLowerCase() === "transport"
        ? null
        : draft.lotNo.trim() || null;
      if (editing) {
        await api.updateAssignment(editing.id, { workStep: draft.workStep, lotNo });
      } else {
        await api.createAssignment({
          managerId: draft.managerId,
          workStep: draft.workStep,
          lotNo,
        });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save assignment.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: ManagerAssignment) {
    if (!window.confirm(`Remove ${item.managerName}'s "${item.workStep}"${item.lotNo ? ` · lot ${item.lotNo}` : ""} assignment?`)) {
      return;
    }
    setError("");
    try {
      await api.deleteAssignment(item.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove assignment.");
    }
  }

  const isTransportDraft =
    ["transport", "grn", "gss"].includes(draft.workStep.trim().toLowerCase());

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Manager assignments</h1>
          <p>Managers can work only on the steps and lots assigned here.</p>
        </div>
        <button className="btn" onClick={openAdd} disabled={!selectedManagerId}>
          <Plus size={15} /> Add assignment
        </button>
      </div>
      {error ? <div className="error">{error}</div> : null}
      <div className="toolbar">
        <div className="field" style={{ marginBottom: 0, minWidth: 280 }}>
          <label>Manager</label>
          <select value={selectedManagerId} onChange={(e) => setSelectedManagerId(e.target.value)}>
            {managers.map((manager) => (
              <option key={manager.id} value={manager.id}>
                {manager.name} (@{manager.username}) · {manager.department}
              </option>
            ))}
          </select>
        </div>
      </div>

      {selectedManagerId && managerAssignments.length === 0 ? (
        <div className="error" style={{ background: "var(--warning-soft)", color: "var(--warning)" }}>
          No assignments for this manager yet — all work steps, lots and Transport are disabled in the app.
        </div>
      ) : null}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Manager</th>
              <th>Section</th>
              <th>Work step</th>
              <th>Lot no.</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {managerAssignments.map((item) => (
              <tr key={item.id}>
                <td><strong>{item.managerName}</strong><br /><span className="hint">@{item.managerUsername}</span></td>
                <td><span className={`pill ${item.department.toLowerCase()}`}>{item.department}</span></td>
                <td><strong>{item.workStep}</strong></td>
                <td>{item.lotNo || <span className="hint">Any lot</span>}</td>
                <td>
                  <div className="row-actions">
                    <button className="btn secondary small" onClick={() => openEdit(item)}>Change</button>
                    <button className="btn danger small" onClick={() => void remove(item)}>Remove</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {managerAssignments.length === 0 ? (
          <div className="empty">No assignments for this manager.</div>
        ) : null}
      </div>
      <p className="hint" style={{ marginTop: 14 }}>
        Leave the lot number blank to allow that work step on any lot. Changes take effect on the manager's next request.
      </p>

      {formOpen ? (
        <div className="backdrop" onClick={() => setFormOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{editing ? "Change assignment" : "Add assignment"}</h3>
            <p className="modal-sub">One manager can hold more than one step and lot assignment.</p>
            <form onSubmit={save}>
              {!editing ? (
                <div className="field">
                  <label>Manager</label>
                  <select
                    value={draft.managerId}
                    onChange={(e) => {
                      const manager = managers.find((item) => item.id === e.target.value);
                      const steps = manager
                        ? [
                            ...operations
                              .filter((op) => op.isActive && op.department === manager.department)
                              .map((op) => op.name),
                            "Transport",
                            "GRN",
                            "GSS",
                          ]
                        : ["Transport", "GRN", "GSS"];
                      setDraft({ managerId: e.target.value, workStep: steps[0] || "", lotNo: "" });
                    }}
                  >
                    {managers.map((manager) => (
                      <option key={manager.id} value={manager.id}>
                        {manager.name} (@{manager.username}) · {manager.department}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div className="field">
                <label>Work step</label>
                <select
                  value={draft.workStep}
                  onChange={(e) => setDraft((current) => ({ ...current, workStep: e.target.value }))}
                >
                  {stepOptions.map((step) => (
                    <option key={step} value={step}>{step}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Lot no. {isTransportDraft ? "(not used for Transport)" : "(optional)"}</label>
                <input
                  value={isTransportDraft ? "" : draft.lotNo}
                  onChange={(e) => setDraft((current) => ({ ...current, lotNo: e.target.value }))}
                  disabled={isTransportDraft}
                  placeholder={isTransportDraft ? "Transport needs no lot number" : "e.g. 1042 or 1042A"}
                  maxLength={40}
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn secondary" onClick={() => setFormOpen(false)}>Cancel</button>
                <button type="submit" className="btn" disabled={busy || !draft.workStep}>
                  {busy ? "Saving…" : editing ? "Save changes" : "Add assignment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
