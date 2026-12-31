import { useEffect, useRef, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { api, getMainPassword, setMainPassword, type ProductionLot } from "../api";

const PAGE = 25;

export default function Lots() {
  const [master, setMaster] = useState(() => getMainPassword());
  const [unlocked, setUnlocked] = useState(false);
  const [checkingSaved, setCheckingSaved] = useState(() => Boolean(getMainPassword()));
  const [error, setError] = useState("");
  const [lots, setLots] = useState<ProductionLot[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, { lotNo: string; quantity: string }>>({});
  const skipRef = useRef(true);

  async function load(nextOffset = 0, term = search, nextStatus = status, password = master): Promise<boolean> {
    try {
      const result = await api.lots(password, PAGE, nextOffset, term, nextStatus);
      setLots((current) => (nextOffset === 0 ? result.lots : [...current, ...result.lots]));
      setOffset(nextOffset + result.lots.length);
      setHasMore(result.hasMore);
      setDrafts((current) => ({
        ...(nextOffset === 0 ? {} : current),
        ...Object.fromEntries(result.lots.map((lot) => [lot.id, { lotNo: lot.lotNo, quantity: String(lot.quantity) }])),
      }));
      setError("");
      return true;
    } catch (err) { setError((err as Error).message); return false; }
  }

  async function unlock() {
    const password = master.trim();
    if (!password) { setError("Enter the main admin password."); return; }
    const ok = await load(0, "", "all", password);
    if (ok) {
      setMainPassword(password);
      skipRef.current = true;
      setUnlocked(true);
    } else {
      setMainPassword("");
    }
  }

  useEffect(() => {
    const saved = getMainPassword();
    if (!saved) return;
    void (async () => {
      try {
        const ok = await load(0, "", "all", saved);
        if (ok) { skipRef.current = true; setUnlocked(true); }
        else setMainPassword("");
      } finally {
        setCheckingSaved(false);
      }
    })();
  }, []);

  function forget() {
    setMainPassword("");
    setMaster("");
    setUnlocked(false);
    setLots([]);
    setHasMore(false);
    setError("");
  }

  useEffect(() => {
    if (!unlocked) return;
    if (skipRef.current) { skipRef.current = false; return; }
    const timeout = setTimeout(() => void load(0, search, status), 250);
    return () => clearTimeout(timeout);
  }, [search, status, unlocked]);

  async function save(lot: ProductionLot, field: "lotNo" | "quantity") {
    const draft = drafts[lot.id];
    if (!draft) return;
    const input = field === "lotNo"
      ? { lotNo: draft.lotNo.trim() }
      : { quantity: Number(draft.quantity) };
    if (field === "lotNo" && !/^[aAbB]*\d+[aAbB]*$/.test(draft.lotNo.trim())) {
      setError("Lot number can contain only digits and optional A/B at the front or back.");
      return;
    }
    if (
      field === "lotNo" &&
      /^\d{4,}$/.test(draft.lotNo.trim()) &&
      Number(draft.lotNo.trim()) % 1000 === 0
    ) {
      setError(`Lot number ${draft.lotNo.trim()} is reserved for a dump lot and cannot be used.`);
      return;
    }
    try {
      const result = await api.updateLot(lot.id, input, master.trim());
      setLots((current) => current.map((item) => (item.id === result.lot.id ? result.lot : item)));
      setDrafts((current) => ({ ...current, [lot.id]: { lotNo: result.lot.lotNo, quantity: String(result.lot.quantity) } }));
      setError("");
    } catch (err) { setError((err as Error).message); }
  }

  async function remove(lot: ProductionLot) {
    if (lot.status !== "active" || lot.isDumpLot) return;
    if (!window.confirm(`Delete lot ${lot.lotNo} and its saved entries?`)) return;
    try {
      await api.deleteLot(lot.id, master.trim());
      setLots((current) => current.filter((item) => item.id !== lot.id));
      setOffset((current) => Math.max(0, current - 1));
    } catch (err) { setError((err as Error).message); }
  }

  if (checkingSaved) {
    return (
      <>
        <div className="page-head"><div><h1>Manage lots</h1><p>Restoring main admin access…</p></div></div>
        <div className="card gate"><p className="hint">Please wait…</p></div>
      </>
    );
  }

  if (!unlocked) {
    return (
      <>
        <div className="page-head"><div><h1>Manage lots</h1><p>Full lot control at factory level.</p></div></div>
        <div className="card gate">
          <div className="gate-icon"><LockKeyhole size={28} /></div>
          <h3>Main admin access</h3>
          <p>Enter the main admin password to view and correct lots. It is remembered on this browser until you log out or tap Lock.</p>
          <div className="field" style={{ textAlign: "left" }}>
            <label>Main admin password</label>
            <input type="password" value={master} onChange={(e) => { setMaster(e.target.value); setError(""); }} onKeyDown={(e) => { if (e.key === "Enter") void unlock(); }} placeholder="Main admin password" />
          </div>
          {error ? <div className="error">{error}</div> : null}
          <button className="btn" style={{ width: "100%" }} onClick={() => void unlock()}>Unlock lot management</button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div><h1>Manage lots</h1><p>{lots.length} lot{lots.length === 1 ? "" : "s"} loaded · edit pcs or lot number.</p></div>
        <button className="btn secondary small" onClick={forget}>Lock main admin access</button>
      </div>
      {error ? <div className="error">{error}</div> : null}
      <div className="toolbar">
        <div className="search"><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search lot number or manager" /></div>
        <div className="chips">
          {["all", "active", "completed"].map((item) => (
            <button key={item} className={`chip${status === item ? " active" : ""}`} onClick={() => setStatus(item)}>{item[0].toUpperCase() + item.slice(1)}</button>
          ))}
        </div>
      </div>
      <div className="lot-grid">
        {lots.map((lot) => {
          const draft = drafts[lot.id] || { lotNo: lot.lotNo, quantity: String(lot.quantity) };
          return (
            <div className="lot-card" key={lot.id}>
              <div className="lot-title"><strong>Lot {lot.lotNo}</strong>{lot.isDumpLot ? <span className="pill unfinished">Dump lot</span> : null}<span className={`pill ${lot.status === "completed" ? "active" : "disabled"}`}>{lot.status}</span></div>
              <div className="lot-meta">@{lot.managerUsername} · {lot.managerName}<br />{lot.entryCount} records · Meter {lot.meter} · Width {lot.width} · Panel {lot.panel}</div>
              {lot.isDumpLot ? (
                <p className="hint">Reserved dump lot · completed {lot.dumpCompleted ?? 0} / uncompleted {lot.dumpUncompleted ?? lot.quantity} pcs. Managed automatically from uncompleted folding; cannot be renamed, edited or deleted.</p>
              ) : (
                <>
                  <div className="lot-edit">
                    <label>Lot no.</label>
                    <input value={draft.lotNo} onChange={(e) => setDrafts((current) => ({ ...current, [lot.id]: { ...draft, lotNo: e.target.value } }))} />
                    <button className="btn small" onClick={() => void save(lot, "lotNo")}>Save</button>
                  </div>
                  <div className="lot-edit">
                    <label>Pcs</label>
                    <input value={draft.quantity} inputMode="numeric" onChange={(e) => setDrafts((current) => ({ ...current, [lot.id]: { ...draft, quantity: e.target.value.replace(/[^0-9]/g, "") } }))} />
                    <button className="btn small" onClick={() => void save(lot, "quantity")}>Save</button>
                    {lot.status === "active" ? <button className="btn danger small" onClick={() => void remove(lot)}>Delete</button> : null}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      {lots.length === 0 ? <div className="empty">No lots matched.</div> : null}
      {hasMore ? <div className="load-more"><button className="btn secondary" onClick={() => void load(offset)}>Load more lots</button></div> : null}
    </>
  );
}
