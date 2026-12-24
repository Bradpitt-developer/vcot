import { useCallback, useEffect, useState } from "react";
import { api, type ActivityRecord } from "../api";

const PAGE = 50;

export default function Activity() {
  const [scope, setScope] = useState<"manager" | "admin">("manager");
  const [person, setPerson] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [lotNo, setLotNo] = useState("");
  const [department, setDepartment] = useState("");
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    async (nextOffset: number, append: boolean) => {
      setLoading(true);
      try {
        const result = await api.activity({
          scope,
          person: person.trim(),
          from,
          to,
          lotNo: lotNo.trim(),
          department,
          limit: PAGE,
          offset: nextOffset,
        });
        setActivities((current) =>
          append ? [...current, ...result.activities] : result.activities
        );
        setOffset(nextOffset + result.activities.length);
        setHasMore(result.hasMore);
        setError("");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load activity history.");
      } finally {
        setLoading(false);
      }
    },
    [scope, person, from, to, lotNo, department]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void load(0, false);
    }, 250);
    return () => clearTimeout(timer);
  }, [load]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Activity history</h1>
          <p>Read-only record of creates, edits, deletes and assignments. Entries cannot be changed or removed.</p>
        </div>
      </div>
      {error ? <div className="error">{error}</div> : null}

      <div className="toolbar">
        <div className="chips">
          <button
            className={`chip${scope === "manager" ? " active" : ""}`}
            onClick={() => setScope("manager")}
          >
            Manager activity
          </button>
          <button
            className={`chip${scope === "admin" ? " active" : ""}`}
            onClick={() => setScope("admin")}
          >
            Admin activity
          </button>
        </div>
        <div className="search">
          <input
            value={person}
            onChange={(e) => setPerson(e.target.value)}
            placeholder="Filter by person"
          />
        </div>
      </div>

      <div className="toolbar">
        <div className="field" style={{ marginBottom: 0 }}>
          <label>From date</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>To date</label>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="field" style={{ marginBottom: 0, minWidth: 180 }}>
          <label>Lot no. or LR no.</label>
          <input
            value={lotNo}
            onChange={(e) => setLotNo(e.target.value)}
            placeholder="e.g. 1042"
          />
        </div>
        <div className="field" style={{ marginBottom: 0, minWidth: 150 }}>
          <label>Section</label>
          <select value={department} onChange={(e) => setDepartment(e.target.value)}>
            <option value="">All sections</option>
            <option value="PETTICOAT">Petticoat</option>
            <option value="RMG">RMG</option>
          </select>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Person</th>
              <th>Role</th>
              <th>Date &amp; time</th>
              <th>Section</th>
              <th>Lot / LR no.</th>
              <th>Area</th>
              <th>Action</th>
              <th>Old value</th>
              <th>New value</th>
            </tr>
          </thead>
          <tbody>
            {activities.map((item) => (
              <tr key={item.id}>
                <td><strong>{item.actorName}</strong></td>
                <td><span className={`pill ${item.actorRole === "admin" ? "admin" : "active"}`}>{item.actorRole}</span></td>
                <td>{new Date(item.occurredAt).toLocaleString("en-IN")}</td>
                <td>
                  {item.department ? (
                    <span className={`pill ${item.department.toLowerCase()}`}>{item.department}</span>
                  ) : (
                    <span className="hint">—</span>
                  )}
                </td>
                <td>{item.lrNo || item.lotNo || <span className="hint">—</span>}</td>
                <td>{item.area}</td>
                <td>{item.action}</td>
                <td>{item.oldValue || <span className="hint">—</span>}</td>
                <td>{item.newValue || <span className="hint">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && activities.length === 0 ? (
          <div className="empty">No activity found for these filters.</div>
        ) : null}
      </div>
      {hasMore ? (
        <div className="load-more">
          <button
            className="btn secondary small"
            disabled={loading}
            onClick={() => void load(offset, true)}
          >
            {loading ? "Loading…" : "Load more activity"}
          </button>
        </div>
      ) : null}
    </>
  );
}
