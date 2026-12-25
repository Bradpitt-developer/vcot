import { useEffect, useState } from "react";
import { api, type Department, type Employee, type WorkEntry } from "../api";

const PAGE = 50;

function today() { return new Date().toISOString().slice(0, 10); }
function daysAgo(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

export default function Entries({ reportsOnly = false }: { reportsOnly?: boolean }) {
  const [entries, setEntries] = useState<WorkEntry[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingEmployeeId, setEditingEmployeeId] = useState("");
  const [saving, setSaving] = useState(false);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState<Department | "ALL">("ALL");
  const [error, setError] = useState("");
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());
  const [reportDepartment, setReportDepartment] = useState<Department | "ALL">("ALL");
  const [reportStatus, setReportStatus] = useState<"completed" | "uncompleted">("completed");
  const [downloading, setDownloading] = useState(false);
  const [reportTab, setReportTab] = useState<"production" | "transport">("production");
  const [transportDate, setTransportDate] = useState(today());

  async function load(nextOffset = 0, term = search, dept = department) {
    try {
      const result = await api.entries(PAGE, nextOffset, term, dept === "ALL" ? "" : dept);
      setEntries((current) => (nextOffset === 0 ? result.entries : [...current, ...result.entries]));
      setOffset(nextOffset + result.entries.length);
      setHasMore(result.hasMore);
    } catch (err) { setError((err as Error).message); }
  }

  useEffect(() => {
    if (reportsOnly) return;
    const timeout = setTimeout(() => void load(0, search, department), 250);
    return () => clearTimeout(timeout);
  }, [search, department, reportsOnly]);

  useEffect(() => {
    if (reportsOnly) return;
    api.employees(100, 0)
      .then((result) => setEmployees(result.employees))
      .catch((err) => setError((err as Error).message));
  }, [reportsOnly]);

  async function saveEmployee(entryId: string) {
    if (!editingEmployeeId) {
      setError("Select an employee.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await api.updateEntryEmployee(entryId, editingEmployeeId);
      setEntries((current) =>
        current.map((entry) => (entry.id === result.entry.id ? result.entry : entry)),
      );
      setEditingId(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function saveFile(base64: string, contentType: string, filename: string) {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: contentType || "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function download() {
    setDownloading(true);
    setError("");
    try {
      const result = await api.report(from, to, reportDepartment, reportStatus);
      saveFile(result.file.base64, result.file.contentType, result.file.filename);
    } catch (err) { setError((err as Error).message); }
    finally { setDownloading(false); }
  }

  async function downloadTransportPdf(section: "claimed" | "unclaimed") {
    setDownloading(true);
    setError("");
    try {
      const result = await api.transportReportPdf(transportDate, section);
      saveFile(result.file.base64, result.file.contentType || "application/pdf", result.file.filename);
    } catch (err) { setError((err as Error).message); }
    finally { setDownloading(false); }
  }

  if (reportsOnly) {
    return (
      <>
        <div className="page-head"><div><h1>Reports</h1><p>Factory reports for production and transport.</p></div></div>
        <div className="toolbar">
          <div className="chips">
            <button className={`chip${reportTab === "production" ? " active" : ""}`} onClick={() => setReportTab("production")}>Production report</button>
            <button className={`chip${reportTab === "transport" ? " active" : ""}`} onClick={() => setReportTab("transport")}>Transport Report</button>
          </div>
        </div>
        {error ? <div className="error">{error}</div> : null}
        {reportTab === "production" ? (
          <div className="card" style={{ maxWidth: 620 }}>
            <div className="field"><label>From (YYYY-MM-DD)</label><input value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="field"><label>To (YYYY-MM-DD)</label><input value={to} onChange={(e) => setTo(e.target.value)} /></div>
            <div className="field"><label>Section</label>
              <select value={reportDepartment} onChange={(e) => setReportDepartment(e.target.value as Department | "ALL")}>
                <option value="ALL">All sections</option><option value="PETTICOAT">Petticoat</option><option value="RMG">RMG</option>
              </select>
            </div>
            <div className="field"><label>Lot status</label>
              <select value={reportStatus} onChange={(e) => setReportStatus(e.target.value as "completed" | "uncompleted")}>
                <option value="completed">Completed</option><option value="uncompleted">Uncompleted</option>
              </select>
            </div>
            <button className="btn" onClick={() => void download()} disabled={downloading}>{downloading ? "Preparing…" : "Download Excel report"}</button>
            <p className="hint" style={{ marginTop: 14 }}>The report contains one sheet per operation, matching the app's report format.</p>
          </div>
        ) : (
          <div className="card" style={{ maxWidth: 620 }}>
            <div className="field"><label>Report date</label><input type="date" value={transportDate} onChange={(e) => setTransportDate(e.target.value)} /></div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button className="btn" onClick={() => void downloadTransportPdf("claimed")} disabled={downloading || !transportDate}>
                {downloading ? "Preparing…" : "Download Claimed PDF"}
              </button>
              <button className="btn secondary" onClick={() => void downloadTransportPdf("unclaimed")} disabled={downloading || !transportDate}>
                {downloading ? "Preparing…" : "Download Unclaimed PDF"}
              </button>
            </div>
            <p className="hint" style={{ marginTop: 14 }}>
              Each PDF uses SL No., auto start Date, Transport name, LR No., blank Starting date, NAG, blank Ending date, Bale No. cells and Bales completed. Multi-page reports repeat the header on every page.
            </p>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="page-head"><div><h1>Work entries</h1><p>All production submitted by managers. Search by lot number.</p></div></div>
      {error ? <div className="error">{error}</div> : null}
      <div className="toolbar">
        <div className="search"><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search lot number" /></div>
        <div className="chips">
          {(["ALL", "PETTICOAT", "RMG"] as const).map((item) => (
            <button key={item} className={`chip${department === item ? " active" : ""}`} onClick={() => setDepartment(item)}>
              {item === "ALL" ? "All" : item === "PETTICOAT" ? "Petticoat" : "RMG"}
            </button>
          ))}
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Employee</th><th>Operation</th><th>Lot</th><th>Section</th><th>Pcs</th><th>Manager</th><th>Time</th><th>Edit</th></tr></thead>
          <tbody>
            {entries.map((entry) => {
              const isEditing = editingId === entry.id;
              const options = employees.filter(
                (employee) => employee.department === entry.department,
              );
              return (
                <tr key={entry.id}>
                  <td>
                    {isEditing ? (
                      <select
                        className="input"
                        value={editingEmployeeId}
                        onChange={(e) => setEditingEmployeeId(e.target.value)}
                        style={{ minHeight: 32, minWidth: 150 }}
                      >
                        {options.map((employee) => (
                          <option key={employee.id} value={employee.id}>{employee.name}</option>
                        ))}
                      </select>
                    ) : (
                      <strong>{entry.employeeName}</strong>
                    )}
                  </td>
                  <td>
                    {entry.operationName}
                    {entry.foldingStatus === "unfinished" ? (
                      <span className="pill unfinished" style={{ marginLeft: 8 }}>Unfinished</span>
                    ) : null}
                  </td>
                  <td>{entry.lotNo}</td>
                  <td><span className={`pill ${entry.department.toLowerCase()}`}>{entry.department === "PETTICOAT" ? "Petticoat" : "RMG"}</span></td>
                  <td><strong>{entry.quantity}</strong></td>
                  <td>{entry.managerName}</td>
                  <td>{new Date(entry.createdAt).toLocaleString("en-IN")}</td>
                  <td>
                    {isEditing ? (
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          className="btn small"
                          disabled={saving}
                          onClick={() => void saveEmployee(entry.id)}
                        >
                          {saving ? "Saving…" : "Save"}
                        </button>
                        <button
                          className="btn secondary small"
                          disabled={saving}
                          onClick={() => { setEditingId(null); setError(""); }}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        className="btn secondary small"
                        onClick={() => { setEditingId(entry.id); setEditingEmployeeId(entry.employeeId); setError(""); }}
                      >
                        Edit
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {entries.length === 0 ? <div className="empty">No entries found.</div> : null}
        {hasMore ? <div className="load-more"><button className="btn secondary" onClick={() => void load(offset)}>Load more entries</button></div> : null}
      </div>
    </>
  );
}
