import { useCallback, useEffect, useState } from "react";
import { Plus, Search } from "lucide-react";
import {
  api,
  type Gss,
  type GssDetail,
  type GssEntry,
  type GssLotSeries,
  type GssSettings,
  type Manager,
  type ManagerAssignment,
} from "../api";

type Tab = "records" | "series" | "settings" | "access";
type PendingRow = { grnShadeId: string; grnNo: string; baleNo: string; itemCode: string; shadeNo: string; meter: number };
type MeterOption = PendingRow & { unit: string };

const PAGE = 25;

export default function Gss() {
  const [tab, setTab] = useState<Tab>("records");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [records, setRecords] = useState<Gss[]>([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "cancelled">("all");
  const [detail, setDetail] = useState<GssDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editTarget, setEditTarget] = useState<GssDetail | null>(null);
  const [editReason, setEditReason] = useState("");
  const [editRows, setEditRows] = useState<PendingRow[]>([]);
  const [newItemCode, setNewItemCode] = useState("");
  const [newShadeNo, setNewShadeNo] = useState("");
  const [meterOptions, setMeterOptions] = useState<MeterOption[]>([]);
  const [selectedMeterId, setSelectedMeterId] = useState("");
  const [meterError, setMeterError] = useState("");
  const [cancelTarget, setCancelTarget] = useState<Gss | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const [series, setSeries] = useState<GssLotSeries[]>([]);
  const [seriesFormOpen, setSeriesFormOpen] = useState(false);
  const [seriesBase, setSeriesBase] = useState("");

  const [settings, setSettings] = useState<GssSettings | null>(null);
  const [settingsDraft, setSettingsDraft] = useState({
    financialYear: "26/27", validUntilMonth: "2027-03",
  });

  const [managers, setManagers] = useState<Manager[]>([]);
  const [assignments, setAssignments] = useState<ManagerAssignment[]>([]);
  const [accessBusy, setAccessBusy] = useState<string | null>(null);

  const loadRecords = useCallback(async (nextOffset = 0, append = false) => {
    try {
      const result = await api.gss(search.trim(), status, PAGE, nextOffset);
      setRecords((current) => (append ? [...current, ...result.gss] : result.gss));
      setOffset(nextOffset + result.gss.length);
      setHasMore(result.hasMore);
      setError("");
    } catch (err) {
      setError((err as Error).message || "Could not load GSS records.");
    }
  }, [search, status]);

  const loadSeries = useCallback(async () => {
    try {
      const result = await api.gssSeries();
      setSeries(result.series);
      setError("");
    } catch (err) {
      setError((err as Error).message || "Could not load lot series.");
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const result = await api.gssSettings();
      setSettings(result.settings);
      setSettingsDraft({
        financialYear: result.settings.financialYear,
        validUntilMonth: result.settings.validUntilMonth,
      });
      setError("");
    } catch (err) {
      setError((err as Error).message || "Could not load GSS settings.");
    }
  }, []);

  const loadAccess = useCallback(async () => {
    try {
      const [managerResult, assignmentResult] = await Promise.all([
        api.managers(100, 0, ""),
        api.assignments("", 100, 0),
      ]);
      setManagers(managerResult.managers);
      setAssignments(assignmentResult.assignments);
      setError("");
    } catch (err) {
      setError((err as Error).message || "Could not load manager access.");
    }
  }, []);

  useEffect(() => {
    if (tab !== "records") return;
    const timeout = setTimeout(() => void loadRecords(0), 250);
    return () => clearTimeout(timeout);
  }, [tab, loadRecords]);

  useEffect(() => {
    if (tab === "series") void loadSeries();
    if (tab === "settings") void loadSettings();
    if (tab === "access") void loadAccess();
  }, [tab, loadSeries, loadSettings, loadAccess]);

  async function openDetail(id: string) {
    setDetailLoading(true);
    setError("");
    try {
      const result = await api.gssDetail(id);
      setDetail(result.gss);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDetailLoading(false);
    }
  }

  function openEdit(item: GssDetail) {
    setError("");
    setEditReason("");
    setEditRows(
      item.rows.filter((row) => !row.cancelled).map((row) => ({
        grnShadeId: row.grnShadeId, grnNo: row.grnNo, baleNo: row.baleNo,
        itemCode: row.itemCode, shadeNo: row.shadeNo, meter: row.meter,
      })),
    );
    setNewItemCode("");
    setNewShadeNo("");
    setMeterOptions([]);
    setSelectedMeterId("");
    setMeterError("");
    setEditTarget(item);
  }

  async function fetchMeterOptions() {
    setMeterError("");
    setMeterOptions([]);
    setSelectedMeterId("");
    try {
      const result = await api.gssMeterOptions(newItemCode.trim(), newShadeNo.trim());
      if (result.options.length === 0) {
        setMeterError("Meter not found in GRN");
        return;
      }
      setMeterOptions(result.options);
      if (result.options.length === 1) setSelectedMeterId(result.options[0].grnShadeId);
    } catch (err) {
      setMeterError((err as Error).message);
    }
  }

  function addEditRow() {
    const chosen = meterOptions.find((option) => option.grnShadeId === selectedMeterId);
    if (!chosen) {
      setMeterError("Select a GRN shade entry.");
      return;
    }
    if (editRows.some((row) => row.grnShadeId === chosen.grnShadeId)) {
      setMeterError("This GRN shade entry is already in the GSS.");
      return;
    }
    setEditRows((current) => [...current, {
      grnShadeId: chosen.grnShadeId, grnNo: chosen.grnNo, baleNo: chosen.baleNo,
      itemCode: chosen.itemCode, shadeNo: chosen.shadeNo, meter: chosen.meter,
    }]);
    setMeterOptions([]);
    setSelectedMeterId("");
    setMeterError("");
  }

  async function saveEdit() {
    if (!editTarget) return;
    if (editReason.trim().length < 2) {
      setError("Enter an edit reason (at least 2 characters).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api.editGss(
        editTarget.id,
        editReason.trim(),
        editRows.map((row) => ({ grnShadeId: row.grnShadeId })),
      );
      setEditTarget(null);
      setDetail(result.gss);
      await loadRecords(0);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmCancel() {
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 2) {
      setError("Enter a cancellation reason (at least 2 characters).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api.cancelGss(cancelTarget.id, cancelReason.trim());
      setCancelTarget(null);
      setCancelReason("");
      setDetail(result.gss);
      await loadRecords(0);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveSeries() {
    const base = Number(seriesBase.trim());
    if (!Number.isInteger(base) || base < 1000 || base % 1000 !== 0) {
      setError("Series base must be a multiple of 1000 (e.g. 1000, 2000, 3000).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.createGssSeries(base);
      setSeriesFormOpen(false);
      setSeriesBase("");
      await loadSeries();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleSeries(item: GssLotSeries) {
    setError("");
    try {
      await api.updateGssSeries(item.id, !item.isActive);
      await loadSeries();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function saveSettings() {
    setBusy(true);
    setError("");
    try {
      await api.updateGssSettings({
        financialYear: settingsDraft.financialYear.trim(),
        validUntilMonth: settingsDraft.validUntilMonth.trim(),
      });
      await loadSettings();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function gssAccessFor(managerId: string): ManagerAssignment | undefined {
    return assignments.find(
      (item) => item.managerId === managerId && item.workStep.trim().toLowerCase() === "gss",
    );
  }

  async function setAccess(manager: Manager, allow: boolean) {
    setAccessBusy(manager.id);
    setError("");
    try {
      if (allow) {
        await api.createAssignment({ managerId: manager.id, workStep: "GSS" });
      } else {
        const existing = gssAccessFor(manager.id);
        if (existing) await api.deleteAssignment(existing.id);
      }
      await loadAccess();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAccessBusy(null);
    }
  }

  function totalsMeters(rows: GssEntry[] | PendingRow[]): number {
    return Number(rows.reduce((sum, row) => sum + Number(row.meter), 0).toFixed(4));
  }

  return (
    <>
      <div className="page-head">
        <div><h1>GSS</h1><p>Goods Stitching/Stock Summary, lot series, numbering and manager access.</p></div>
      </div>

      <div className="toolbar">
        <div className="chips">
          {(["records", "series", "settings", "access"] as Tab[]).map((item) => (
            <button
              key={item}
              className={`chip${tab === item ? " active" : ""}`}
              onClick={() => { setError(""); setTab(item); }}
            >
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {error ? <div className="error">{error}</div> : null}

      {tab === "records" ? (
        <>
          <div className="toolbar">
            <div className="search">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search GSS no., lot no. or item code" />
            </div>
            <div className="chips">
              {(["all", "active", "cancelled"] as const).map((item) => (
                <button key={item} className={`chip${status === item ? " active" : ""}`} onClick={() => setStatus(item)}>
                  {item[0].toUpperCase() + item.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>GSS No.</th><th>Date</th><th>Manager</th><th>Section</th><th>Rows</th><th>Total meters</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {records.map((item) => (
                  <tr key={item.id}>
                    <td><strong>{item.gssNo}</strong></td>
                    <td>{item.gssDate}</td>
                    <td>{item.managerName}</td>
                    <td><span className={`pill ${item.department.toLowerCase()}`}>{item.department === "PETTICOAT" ? "Petticoat" : "RMG"}</span></td>
                    <td>{item.rowCount}</td>
                    <td><strong>{item.totalMeters}</strong></td>
                    <td><span className={`pill ${item.status === "active" ? "active" : "disabled"}`}>{item.status === "active" ? "Active" : "Cancelled"}</span></td>
                    <td>
                      <div className="row-actions">
                        <button className="btn secondary small" disabled={detailLoading} onClick={() => void openDetail(item.id)}>View</button>
                        {item.status === "active" ? (
                          <>
                            <button className="btn secondary small" disabled={detailLoading} onClick={async () => {
                              setDetailLoading(true);
                              setError("");
                              try {
                                const result = await api.gssDetail(item.id);
                                openEdit(result.gss);
                              } catch (err) {
                                setError((err as Error).message);
                              } finally {
                                setDetailLoading(false);
                              }
                            }}>Edit</button>
                            <button className="btn danger small" onClick={() => { setError(""); setCancelReason(""); setCancelTarget(item); }}>Cancel</button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {records.length === 0 ? <div className="empty">No GSS records found.</div> : null}
            {hasMore ? <div className="load-more"><button className="btn secondary" onClick={() => void loadRecords(offset, true)}>Load more GSS</button></div> : null}
          </div>
        </>
      ) : null}

      {tab === "series" ? (
        <>
          <div className="page-head">
            <div><h1 style={{ fontSize: 18 }}>Lot series</h1><p>Each series allocates base+1 through base+999. Used series are never deleted.</p></div>
            <button className="btn" onClick={() => { setError(""); setSeriesBase(""); setSeriesFormOpen(true); }}><Plus size={15} /> Add series</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Base</th><th>Range</th><th>Allocated</th><th>Next lot no.</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {series.map((item) => (
                  <tr key={item.id}>
                    <td><strong>{item.baseNumber}</strong></td>
                    <td>{item.baseNumber + 1} – {item.baseNumber + 999}</td>
                    <td>{item.allocatedCount} / 999</td>
                    <td>{item.nextLotNumber === null ? <span className="pill disabled">Full</span> : <strong>{item.nextLotNumber}</strong>}</td>
                    <td><span className={`pill ${item.isActive ? "active" : "disabled"}`}>{item.isActive ? "Active" : "Inactive"}</span></td>
                    <td><button className="btn secondary small" onClick={() => void toggleSeries(item)}>{item.isActive ? "Deactivate" : "Activate"}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {series.length === 0 ? <div className="empty">No lot series yet. Create 1000, 2000, 3000…</div> : null}
          </div>
        </>
      ) : null}

      {tab === "settings" ? (
        <div className="card" style={{ maxWidth: 560 }}>
          <h3 style={{ marginTop: 0 }}>GSS numbering &amp; validity</h3>
          <p className="modal-sub">The admin controls the year part of the GSS No. (for example GSS/26/27/0001). The unique serial number after the final slash is automatic and is never reused.</p>
          <div className="field"><label>Financial year</label><input value={settingsDraft.financialYear} onChange={(e) => setSettingsDraft({ ...settingsDraft, financialYear: e.target.value })} maxLength={20} placeholder="26/27" /></div>
          <div className="field"><label>Valid until month (YYYY-MM)</label><input value={settingsDraft.validUntilMonth} onChange={(e) => setSettingsDraft({ ...settingsDraft, validUntilMonth: e.target.value })} maxLength={7} placeholder="2027-03" /></div>
          {settings ? <p className="hint">Last updated by {settings.updatedByName || "admin"} on {new Date(settings.updatedAt).toLocaleString("en-IN")}. New GSS entries are blocked after the validity month.</p> : null}
          <button className="btn" disabled={busy} onClick={() => void saveSettings()}>{busy ? "Saving…" : "Save settings"}</button>
        </div>
      ) : null}

      {tab === "access" ? (
        <>
          <div className="page-head">
            <div><h1 style={{ fontSize: 18 }}>Manager GSS access</h1><p>Allow or remove each manager's access to GSS entry.</p></div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Manager</th><th>Login ID</th><th>Section</th><th>GSS access</th><th>Action</th></tr></thead>
              <tbody>
                {managers.map((manager) => {
                  const allowed = Boolean(gssAccessFor(manager.id));
                  return (
                    <tr key={manager.id}>
                      <td><strong>{manager.name}</strong></td>
                      <td>@{manager.username}</td>
                      <td><span className={`pill ${manager.department ? manager.department.toLowerCase() : "disabled"}`}>{manager.department === "PETTICOAT" ? "Petticoat" : "RMG"}</span></td>
                      <td><span className={`pill ${allowed ? "active" : "disabled"}`}>{allowed ? "Allowed" : "Not allowed"}</span></td>
                      <td>
                        <button className={`btn ${allowed ? "danger" : ""} small`} disabled={accessBusy === manager.id} onClick={() => void setAccess(manager, !allowed)}>
                          {accessBusy === manager.id ? "Saving…" : allowed ? "Remove access" : "Allow GSS"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {managers.length === 0 ? <div className="empty">No managers found.</div> : null}
          </div>
        </>
      ) : null}

      {detail && !editTarget && !cancelTarget ? (
        <div className="backdrop" onClick={() => setDetail(null)}>
          <div className="modal" style={{ width: "min(920px, 100%)" }} onClick={(e) => e.stopPropagation()}>
            <h3>{detail.gssNo}</h3>
            <p className="modal-sub">
              {detail.gssDate} · {detail.managerName} · {detail.department === "PETTICOAT" ? "Petticoat" : "RMG"} · {detail.status === "active" ? "Active" : "Cancelled"}
            </p>
            {detail.editReason ? <p className="hint">Edit reason: {detail.editReason}</p> : null}
            {detail.cancelReason ? <p className="hint">Cancel reason: {detail.cancelReason}</p> : null}
            <div className="table-wrap">
              <table>
                <thead><tr><th>Lot No.</th><th>Item Code</th><th>Shade No.</th><th>Meter</th><th>GRN No.</th><th>Bale No.</th></tr></thead>
                <tbody>
                  {detail.rows.map((row) => (
                    <tr key={row.id}>
                      <td><strong>{row.lotNumber}</strong></td>
                      <td>{row.itemCode}</td>
                      <td>{row.shadeNo}</td>
                      <td><strong>{row.meter}</strong></td>
                      <td>{row.grnNo}</td>
                      <td>{row.baleNo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint" style={{ marginTop: 10 }}>Total meters (excluding cancelled GSS): {totalsMeters(detail.rows.filter((row) => !row.cancelled))}</p>
            <div className="modal-actions">
              {detail.status === "active" ? (
                <>
                  <button className="btn secondary" onClick={() => openEdit(detail)}>Edit GSS</button>
                  <button className="btn danger" onClick={() => { setDetail(null); setCancelTarget(detail); setCancelReason(""); }}>Cancel GSS</button>
                </>
              ) : null}
              <button className="btn secondary" onClick={() => setDetail(null)}>Close</button>
            </div>
          </div>
        </div>
      ) : null}

      {editTarget ? (
        <div className="backdrop" onClick={() => setEditTarget(null)}>
          <div className="modal" style={{ width: "min(960px, 100%)" }} onClick={(e) => e.stopPropagation()}>
            <h3>Edit {editTarget.gssNo}</h3>
            <p className="modal-sub">Assigned lot numbers stay unchanged. Removed lot numbers and GSS No. are never reused. Give a reason.</p>
            <div className="field"><label>Edit reason *</label><input value={editReason} onChange={(e) => setEditReason(e.target.value)} maxLength={300} placeholder="Why is this GSS being corrected?" /></div>
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead><tr><th>Lot No.</th><th>Item Code</th><th>Shade No.</th><th>Meter</th><th>GRN No.</th><th>Bale No.</th><th>Action</th></tr></thead>
                <tbody>
                  {editRows.map((row, index) => (
                    <tr key={`${row.grnShadeId}-${index}`}>
                      <td><strong>{editTarget.rows.find((existing) => existing.grnShadeId === row.grnShadeId && !existing.cancelled)?.lotNumber || "New"}</strong></td>
                      <td>{row.itemCode}</td>
                      <td>{row.shadeNo}</td>
                      <td>{row.meter}</td>
                      <td>{row.grnNo}</td>
                      <td>{row.baleNo}</td>
                      <td><button className="btn danger small" onClick={() => setEditRows((current) => current.filter((_, idx) => idx !== index))}>Remove</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {editRows.length === 0 ? <div className="empty">No rows left. Add a row below or cancel this GSS.</div> : null}
            </div>

            <div className="card" style={{ padding: 14, marginBottom: 12 }}>
              <strong>Add row from GRN</strong>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8, marginBottom: 8 }}>
                <div className="field" style={{ width: 150, marginBottom: 0 }}><label>Item Code</label><input value={newItemCode} onChange={(e) => setNewItemCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="AB102" /></div>
                <div className="field" style={{ width: 120, marginBottom: 0 }}><label>Shade No.</label><input value={newShadeNo} onChange={(e) => setNewShadeNo(e.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="001" /></div>
                <button className="btn secondary small" style={{ alignSelf: "end" }} onClick={() => void fetchMeterOptions()}><Search size={14} /> Fetch meter</button>
              </div>
              {meterError ? <div className="error">{meterError}</div> : null}
              {meterOptions.length > 0 ? (
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
                  <div className="field" style={{ flex: 1, minWidth: 240, marginBottom: 0 }}>
                    <label>Matching GRN entries</label>
                    <select value={selectedMeterId} onChange={(e) => setSelectedMeterId(e.target.value)}>
                      {meterOptions.map((option) => (
                        <option key={option.grnShadeId} value={option.grnShadeId}>
                          {option.grnNo} · Bale {option.baleNo} · {option.meter} {option.unit}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button className="btn small" onClick={addEditRow}>+ Add row</button>
                </div>
              ) : null}
            </div>

            <p className="hint">Total meters: {totalsMeters(editRows)}</p>
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setEditTarget(null)}>Cancel</button>
              <button className="btn" disabled={busy} onClick={() => void saveEdit()}>{busy ? "Saving…" : "Save changes"}</button>
            </div>
          </div>
        </div>
      ) : null}

      {cancelTarget ? (
        <div className="backdrop" onClick={() => setCancelTarget(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Cancel {cancelTarget.gssNo}</h3>
            <p className="modal-sub">The GSS, its number and its lot numbers are kept forever for history. Its GRN shade entries become available for a new GSS. This cannot be undone.</p>
            <div className="field"><label>Cancellation reason *</label><input autoFocus value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} maxLength={300} placeholder="Reason for cancelling" /></div>
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setCancelTarget(null)}>Back</button>
              <button className="btn danger" disabled={busy || cancelReason.trim().length < 2} onClick={() => void confirmCancel()}>{busy ? "Cancelling…" : "Cancel GSS"}</button>
            </div>
          </div>
        </div>
      ) : null}

      {seriesFormOpen ? (
        <div className="backdrop" onClick={() => setSeriesFormOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Add lot series</h3>
            <p className="modal-sub">Base must be a multiple of 1000. For base 7000, lot numbers run from 7001 through 7999.</p>
            <div className="field"><label>Series base *</label><input autoFocus inputMode="numeric" value={seriesBase} onChange={(e) => setSeriesBase(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="e.g. 1000, 2000, 7000" /></div>
            <div className="modal-actions">
              <button type="button" className="btn secondary" onClick={() => setSeriesFormOpen(false)}>Cancel</button>
              <button className="btn" disabled={busy || !seriesBase.trim()} onClick={() => void saveSeries()}>{busy ? "Saving…" : "Create series"}</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
