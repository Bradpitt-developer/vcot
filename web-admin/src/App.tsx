import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import {
  ClipboardCheck, ClipboardList, FileCheck, FileSpreadsheet, History, LayoutDashboard,
  LogOut, LockKeyhole, PackageCheck, ShieldCheck, Truck, UsersRound,
} from "lucide-react";
import { api, getToken, setToken, type SessionUser } from "./api";
import Gss from "./pages/Gss";
import Grn from "./pages/Grn";
import Dashboard from "./pages/Dashboard";
import People from "./pages/People";
import Entries from "./pages/Entries";
import Lots from "./pages/Lots";
import Admins from "./pages/Admins";
import TransportNames from "./pages/TransportNames";
import Assignments from "./pages/Assignments";
import Activity from "./pages/Activity";

function Login({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await api.login(username.trim(), password);
      setToken(result.token);
      onLogin(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="login-logo">SS</div>
        <h1>Admin sign in</h1>
        <p>Silai Saathi · factory administration</p>
        {error ? <div className="error">{error}</div> : null}
        <div className="field">
          <label>Login ID</label>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus placeholder="Admin login ID" />
        </div>
        <div className="field">
          <label>Password</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="Password" />
        </div>
        <button className="btn" style={{ width: "100%", minHeight: 44 }} disabled={busy || !username.trim() || !password}>
          {busy ? "Signing in…" : "Sign in as admin"}
        </button>
        <p className="hint" style={{ marginTop: 18, textAlign: "center" }}>
          Use the same admin login as the Silai Saathi app.
        </p>
      </form>
    </div>
  );
}

const nav = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/people", label: "People", icon: UsersRound },
  { to: "/entries", label: "Work entries", icon: ClipboardList },
  { to: "/reports", label: "Reports", icon: FileSpreadsheet },
  { to: "/grn", label: "GRN", icon: PackageCheck },
  { to: "/gss", label: "GSS", icon: FileCheck },
  { to: "/transport", label: "Transport names", icon: Truck },
  { to: "/assignments", label: "Assignments", icon: ClipboardCheck },
  { to: "/activity", label: "Activity history", icon: History },
  { to: "/lots", label: "Manage lots", icon: LockKeyhole },
  { to: "/admins", label: "Manage admins", icon: ShieldCheck },
];

export default function App() {
  const navigate = useNavigate();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(Boolean(getToken()));

  useEffect(() => {
    if (!getToken()) return;
    api.me().then((result) => setUser(result.user)).catch(() => setToken("")).finally(() => setChecking(false));
  }, []);

  if (checking) return <div style={{ padding: 40 }}>Loading…</div>;
  if (!user) return <Login onLogin={setUser} />;

  function logout() {
    setToken("");
    setUser(null);
    navigate("/");
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">SS</span><span>Silai Saathi</span></div>
        {nav.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === "/"} className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}>
            <item.icon size={18} strokeWidth={2.1} />
            <span>{item.label}</span>
          </NavLink>
        ))}
        <div className="sidebar-footer">Live admin console</div>
      </aside>
      <div className="main">
        <header className="topbar">
          <h2>Silai Saathi Admin</h2>
          <div className="topbar-user">
            <div className="avatar">{user.name.slice(0, 2).toUpperCase()}</div>
            <div><strong>{user.name}</strong><br />@{user.username}</div>
            <button className="btn secondary small" onClick={logout}><LogOut size={14} /> Log out</button>
          </div>
        </header>
        <main className="page">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/people" element={<People />} />
            <Route path="/entries" element={<Entries />} />
            <Route path="/reports" element={<Entries reportsOnly />} />
            <Route path="/grn" element={<Grn />} />
            <Route path="/gss" element={<Gss />} />
            <Route path="/transport" element={<TransportNames />} />
            <Route path="/assignments" element={<Assignments />} />
            <Route path="/activity" element={<Activity />} />
            <Route path="/lots" element={<Lots />} />
            <Route path="/admins" element={<Admins />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
