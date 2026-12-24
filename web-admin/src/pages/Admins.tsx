import { useEffect, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { api, getMainPassword, setMainPassword, type AdminAccount } from "../api";

export default function Admins() {
  const [master, setMaster] = useState(() => getMainPassword());
  const [admins, setAdmins] = useState<AdminAccount[] | null>(null);
  const [checkingSaved, setCheckingSaved] = useState(() => Boolean(getMainPassword()));
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ name: "", username: "", password: "" });
  const [busy, setBusy] = useState(false);

  async function unlock() {
    const password = master.trim();
    if (!password) { setError("Enter the main admin password."); return; }
    try {
      const result = await api.admins(password);
      setAdmins(result.admins);
      setMainPassword(password);
      setError("");
    } catch (err) {
      setError((err as Error).message);
      setMainPassword("");
    }
  }

  useEffect(() => {
    const saved = getMainPassword();
    if (!saved) return;
    void api.admins(saved).then((result) => {
      setAdmins(result.admins);
      setError("");
    }).catch(() => setMainPassword("")).finally(() => setCheckingSaved(false));
  }, []);

  function forget() {
    setMainPassword("");
    setMaster("");
    setAdmins(null);
    setError("");
  }

  async function create() {
    setBusy(true);
    try {
      const result = await api.createAdmin(
        { name: form.name.trim(), username: form.username.trim().toLowerCase(), password: form.password },
        master.trim(),
      );
      setAdmins((current) => [...(current || []), result.admin]);
      setFormOpen(false);
      setForm({ name: "", username: "", password: "" });
      setError("");
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function remove(admin: AdminAccount) {
    if (!window.confirm(`Delete admin ${admin.name}?`)) return;
    try {
      await api.deleteAdmin(admin.id, master.trim());
      setAdmins((current) => (current || []).filter((item) => item.id !== admin.id));
      setError("");
    } catch (err) { setError((err as Error).message); }
  }

  if (checkingSaved) {
    return (
      <>
        <div className="page-head"><div><h1>Manage admins</h1><p>Restoring main admin access…</p></div></div>
        <div className="card gate"><p className="hint">Please wait…</p></div>
      </>
    );
  }

  if (admins === null) {
    return (
      <>
        <div className="page-head"><div><h1>Manage admins</h1><p>Add or remove administrator accounts.</p></div></div>
        <div className="card gate">
          <div className="gate-icon"><LockKeyhole size={28} /></div>
          <h3>Main admin access</h3>
          <p>Enter the main admin password to manage administrator accounts. It is remembered on this browser until you log out or tap Lock.</p>
          <div className="field" style={{ textAlign: "left" }}>
            <label>Main admin password</label>
            <input type="password" value={master} onChange={(e) => { setMaster(e.target.value); setError(""); }} onKeyDown={(e) => { if (e.key === "Enter") void unlock(); }} />
          </div>
          {error ? <div className="error">{error}</div> : null}
          <button className="btn" style={{ width: "100%" }} onClick={() => void unlock()}>Unlock admin management</button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div><h1>Manage admins</h1><p>{admins.length} admin account{admins.length === 1 ? "" : "s"}.</p></div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="btn secondary small" onClick={forget}>Lock main admin access</button>
          <button className="btn" onClick={() => setFormOpen(true)}>+ Add admin</button>
        </div>
      </div>
      {error ? <div className="error">{error}</div> : null}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Login ID</th><th>Status</th><th>Created</th><th>Last login</th><th>Action</th></tr></thead>
          <tbody>
            {admins.map((admin) => (
              <tr key={admin.id}>
                <td><strong>{admin.name}</strong></td>
                <td>@{admin.username}</td>
                <td><span className={`pill ${admin.isActive ? "active" : "disabled"}`}>{admin.isActive ? "Active" : "Disabled"}</span></td>
                <td>{new Date(admin.createdAt).toLocaleDateString("en-IN")}</td>
                <td>{admin.lastLoginAt ? new Date(admin.lastLoginAt).toLocaleString("en-IN") : "—"}</td>
                <td><button className="btn danger small" onClick={() => void remove(admin)} disabled={admins.length <= 1}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {formOpen ? (
        <div className="backdrop" onClick={() => setFormOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Add admin</h3><p className="modal-sub">The new admin can sign in to the app and this website.</p>
            <div className="field"><label>Full name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="field"><label>Login ID</label><input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })} /></div>
            <div className="field"><label>Password</label><input value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setFormOpen(false)}>Cancel</button>
              <button className="btn" onClick={() => void create()} disabled={busy}>Create admin</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
