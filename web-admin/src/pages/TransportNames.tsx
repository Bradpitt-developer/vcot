import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { api, type TransportName } from "../api";

export default function TransportNames() {
  const [names, setNames] = useState<TransportName[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TransportName | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const result = await api.transportNames();
      setNames(result.names);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load transport names.");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function openAdd() {
    setEditing(null);
    setName("");
    setFormOpen(true);
    setError("");
  }

  function openEdit(item: TransportName) {
    setEditing(item);
    setName(item.name);
    setFormOpen(true);
    setError("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (editing) {
        await api.updateTransportName(editing.id, { name: name.trim() });
      } else {
        await api.createTransportName(name.trim());
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save transport name.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(item: TransportName) {
    if (item.isActive && !window.confirm(`Deactivate "${item.name}"? It will disappear from manager dropdowns, but past sheets stay intact.`)) {
      return;
    }
    setError("");
    try {
      await api.updateTransportName(item.id, { isActive: !item.isActive });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update transport name.");
    }
  }

  const visible = names.filter((item) =>
    item.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Transport names</h1>
          <p>Carriers managers can choose on a transport sheet.</p>
        </div>
        <button className="btn" onClick={openAdd}><Plus size={15} /> Add transport name</button>
      </div>
      {error ? <div className="error">{error}</div> : null}
      <div className="toolbar">
        <div className="search">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search transport names"
          />
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Transport name</th>
              <th>Status</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => (
              <tr key={item.id}>
                <td><strong>{item.name}</strong></td>
                <td><span className={`pill ${item.isActive ? "active" : "disabled"}`}>{item.isActive ? "Active" : "Inactive"}</span></td>
                <td>{new Date(item.createdAt).toLocaleDateString("en-IN")}</td>
                <td>
                  <div className="row-actions">
                    <button className="btn secondary small" onClick={() => openEdit(item)}>Edit</button>
                    <button className="btn secondary small" onClick={() => void toggleActive(item)}>
                      {item.isActive ? "Deactivate" : "Activate"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 ? <div className="empty">No transport names yet.</div> : null}
      </div>
      <p className="hint" style={{ marginTop: 14 }}>
        Deactivating a name hides it from new sheets. Existing transport sheets keep their original name.
      </p>

      {formOpen ? (
        <div className="backdrop" onClick={() => setFormOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{editing ? "Edit transport name" : "Add transport name"}</h3>
            <p className="modal-sub">Available in the manager Transport dropdown.</p>
            <form onSubmit={save}>
              <div className="field">
                <label>Transport name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. VRL Logistics"
                  autoFocus
                  maxLength={80}
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn secondary" onClick={() => setFormOpen(false)}>Cancel</button>
                <button type="submit" className="btn" disabled={busy || name.trim().length < 2}>
                  {busy ? "Saving…" : editing ? "Save changes" : "Create transport name"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
