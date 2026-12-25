import { useEffect, useState } from "react";
import { api, type DashboardData } from "../api";

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.dashboard().then(setData).catch((err) => setError(err.message));
  }, []);

  const stats = data?.stats;
  const cards = [
    { label: "Active managers", value: stats?.activeManagers, sub: "Logins that can submit work" },
    { label: "Active employees", value: stats?.activeEmployees, sub: "People available to managers" },
    { label: "Active operations", value: stats?.activeOperations, sub: "Tasks across both sections" },
    { label: "Today's entries", value: stats?.todayEntries, sub: `${stats?.todayPieces ?? 0} pieces recorded today` },
  ];

  return (
    <>
      <div className="page-head">
        <div><h1>Dashboard</h1><p>Live factory overview from the app database.</p></div>
      </div>
      {error ? <div className="error">{error}</div> : null}
      <div className="grid stat-grid" style={{ marginBottom: 22 }}>
        {cards.map((card) => (
          <div className="card stat" key={card.label}>
            <div className="stat-label">{card.label}</div>
            <div className="stat-value">{card.value ?? "—"}</div>
            <div className="stat-sub">{card.sub}</div>
          </div>
        ))}
      </div>
      <div className="card">
        <div className="page-head" style={{ marginBottom: 12 }}>
          <div><h1 style={{ fontSize: 16 }}>Recent production</h1><p>Latest work entries submitted by managers.</p></div>
        </div>
        {data?.recentEntries?.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Employee</th><th>Operation</th><th>Lot</th><th>Section</th><th>Pcs</th><th>Manager</th><th>Time</th></tr></thead>
              <tbody>
                {data.recentEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td><strong>{entry.employeeName}</strong></td>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">No production entries yet.</div>}
      </div>
    </>
  );
}
