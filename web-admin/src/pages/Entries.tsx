import { useEffect, useState } from "react";
import { api, type Department, type WorkEntry } from "../api";

const PAGE = 50;

function today() { return new Date().toISOString().slice(0, 10); }
function daysAgo(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

export default function Entries({ reportsOnly = false }: { reportsOnly?: boolean }) {
  const [entries, setEntries] = useState<WorkEntry[]>([]);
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

  async function download() {
    setDownloading(true);
    setError("");
    try {
      const result = await api.report(from, to, reportDepartment, reportStatus);
      const bytes = Uint8Array.from(atob(result.file.base64), (char) => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: result.file.contentType || "application/vnd.ms-excel" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = result.file.filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) { setError((err as Error).message); }
    finally { setDownloading(false); }
  }

  if (reportsOnly) {
    return (
      <>
        <div className="page-head"><div><h1>Reports</h1><p>Generate an Excel report for a period up to 31 days.</p></div></div>
        {error ? <div className="error">{error}</div> : null}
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
          <thead><tr><th>Employee</th><th>Operation</th><th>Lot</th><th>Section</th><th>Pcs</th><th>Manager</th><th>Time</th></tr></thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td><strong>{entry.employeeName}</strong></td>
                <td>{entry.operationName}</td>
                <td>{entry.lotNo}</td>
                <td><span className={`pill ${entry.department.toLowerCase()}`}>{entry.department === "PETTICOAT" ? "Petticoat" : "RMG"}</span></td>
                <td><strong>{entry.quantity}</strong></td>
                <td>{entry.managerName}</td>
                <td>{new Date(entry.createdAt).toLocaleString("en-IN")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {entries.length === 0 ? <div className="empty">No entries found.</div> : null}
        {hasMore ? <div className="load-more"><button className="btn secondary" onClick={() => void load(offset)}>Load more entries</button></div> : null}
      </div>
    </>
  );
}
