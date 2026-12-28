import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import {
  api,
  type Grn,
  type GrnBaleInput,
  type GrnDetail,
  type GrnItem,
  type GrnSettings,
  type Manager,
  type ManagerAssignment,
} from "../api";

type Tab = "grns" | "items" | "settings" | "access";
type DraftShade = { quantity: string };
type DraftBale = {
  lrNo: string;
  baleNo: string;
  itemId: string;
  unit: string;
  shades: DraftShade[];
};

const PAGE = 25;

function totalsByUnit(bales: { unit: string; shades: { quantity: number | string }[] }[]): string {
  const totals = new Map<string, number>();
  for (const bale of bales) {
    for (const shade of bale.shades) {
      totals.set(bale.unit, (totals.get(bale.unit) ?? 0) + Number(shade.quantity));
    }
  }
  return [...totals.entries()]
    .map(([unit, value]) => `${Number(value.toFixed(4))} ${unit}`)
    .join(", ");
}

export default function Grn() {
  const [tab, setTab] = useState<Tab>("grns");
  const [error, setError] = useState("");

  const [grns, setGrns] = useState<Grn[]>([]);
  const [grnOffset, setGrnOffset] = useState(0);
  const [grnHasMore, setGrnHasMore] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "cancelled">("all");
  const [detail, setDetail] = useState<GrnDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editTarget, setEditTarget] = useState<GrnDetail | null>(null);
  const [editReason, setEditReason] = useState("");
  const [editBales, setEditBales] = useState<DraftBale[]>([]);
  const [newBale, setNewBale] = useState({ lrNo: "", baleNo: "", itemId: "", unit: "", quantity: "" });
  const [cancelTarget, setCancelTarget] = useState<Grn | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [busy, setBusy] = useState(false);

  const [items, setItems] = useState<GrnItem[]>([]);
  const [itemSearch, setItemSearch] = useState("");
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<GrnItem | null>(null);
  const [itemDraft, setItemDraft] = useState({
    name: "", itemCode: "", unitOfMeasure: "", alternateUnit: "",
  });

  const [settings, setSettings] = useState<GrnSettings | null>(null);
  const [settingsDraft, setSettingsDraft] = useState({
    prefix: "GRN", financialYear: "26/27", validUntilMonth: "2027-03",
  });

  const [managers, setManagers] = useState<Manager[]>([]);
  const [assignments, setAssignments] = useState<ManagerAssignment[]>([]);
  const [accessBusy, setAccessBusy] = useState<string | null>(null);

  const loadGrns = useCallback(async (offset = 0, append = false) => {
    try {
      const result = await api.grns(search.trim(), status, PAGE, offset);
      setGrns((current) => (append ? [...current, ...result.grns] : result.grns));
      setGrnOffset(offset + result.grns.length);
      setGrnHasMore(result.hasMore);
      setError("");
    } catch (err) {
      setError((err as Error).message || "Could not load GRNs.");
    }
  }, [search, status]);

  const loadItems = useCallback(async () => {
    try {
      const result = await api.grnItems(itemSearch.trim(), false, 100, 0);
      setItems(result.items);
      setError("");
    } catch (err) {
      setError((err as Error).message || "Could not load GRN items.");
    }
  }, [itemSearch]);

  const loadSettings = useCallback(async () => {
    try {
      const result = await api.grnSettings();
      setSettings(result.settings);
      setSettingsDraft({
        prefix: result.settings.prefix,
        financialYear: result.settings.financialYear,
        validUntilMonth: result.settings.validUntilMonth,
      });
      setError("");
    } catch (err) {
      setError((err as Error).message || "Could not load GRN settings.");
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
    if (tab !== "grns") return;
    const timeout = setTimeout(() => void loadGrns(0), 250);
    return () => clearTimeout(timeout);
  }, [tab, loadGrns]);

  useEffect(() => {
    if (tab === "items") void loadItems();
    if (tab === "settings") void loadSettings();
    if (tab === "access") void loadAccess();
  }, [tab, loadItems, loadSettings, loadAccess]);

  async function openDetail(id: string) {
    setDetailLoading(true);
    setError("");
    try {
      const result = await api.grn(id);
      setDetail(result.grn);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDetailLoading(false);
    }
  }

  function openEdit(grn: GrnDetail) {
    setError("");
    setEditReason("");
    setEditBales(
      grn.bales.map((bale) => ({
        lrNo: bale.lrNo,
        baleNo: bale.baleNo,
        itemId: bale.itemId,
        unit: bale.unit,
        shades: bale.shades.map((shade) => ({ quantity: String(shade.quantity) })),
      })),
    );
    setNewBale({ lrNo: "", baleNo: "", itemId: "", unit: "", quantity: "" });
    setEditTarget(grn);
  }

  function unitsFor(itemId: string): string[] {
    const item = items.find((candidate) => candidate.id === itemId);
    if (!item) return [];
    return [item.unitOfMeasure, ...(item.alternateUnit ? [item.alternateUnit] : [])];
  }

  function updateBale(index: number, update: Partial<DraftBale>) {
    setEditBales((current) =>
      current.map((bale, idx) => (idx === index ? { ...bale, ...update } : bale)),
    );
  }

  async function saveEdit() {
    if (!editTarget) return;
    if (editReason.trim().length < 2) {
      setError("Enter an edit reason (at least 2 characters).");
      return;
    }
    const bales: GrnBaleInput[] = editBales.map((bale) => ({
      lrNo: bale.lrNo.trim(),
      baleNo: bale.baleNo.trim(),
      itemId: bale.itemId,
      unit: bale.unit,
      shades: bale.shades.map((shade) => ({ quantity: Number(shade.quantity) })),
    }));
    setBusy(true);
    setError("");
    try {
      const result = await api.editGrn(editTarget.id, editReason.trim(), bales);
      setEditTarget(null);
      setDetail(result.grn);
      await loadGrns(0);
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
      const result = await api.cancelGrn(cancelTarget.id, cancelReason.trim());
      setCancelTarget(null);
      setCancelReason("");
      setDetail(result.grn);
      await loadGrns(0);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function openItemForm(item: GrnItem | null) {
    setError("");
    setEditingItem(item);
    setItemDraft(
      item
        ? {
            name: item.name,
            itemCode: item.itemCode,
            unitOfMeasure: item.unitOfMeasure,
            alternateUnit: item.alternateUnit ?? "",
          }
        : { name: "", itemCode: "", unitOfMeasure: "", alternateUnit: "" },
    );
    setItemFormOpen(true);
  }

  async function saveItem() {
    setBusy(true);
    setError("");
    try {
      const body = {
        name: itemDraft.name.trim(),
        itemCode: itemDraft.itemCode.trim(),
        unitOfMeasure: itemDraft.unitOfMeasure.trim(),
        alternateUnit: itemDraft.alternateUnit.trim() || null,
      };
      if (editingItem) {
        await api.updateGrnItem(editingItem.id, body);
      } else {
        await api.createGrnItem(body);
      }
      setItemFormOpen(false);
      await loadItems();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleItem(item: GrnItem) {
    setError("");
    try {
      await api.updateGrnItem(item.id, { isActive: !item.isActive });
      await loadItems();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function saveSettings() {
    setBusy(true);
    setError("");
    try {
      await api.updateGrnSettings({
        prefix: settingsDraft.prefix.trim(),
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

  function grnAccessFor(managerId: string): ManagerAssignment | undefined {
    return assignments.find(
      (item) => item.managerId === managerId && item.workStep.trim().toLowerCase() === "grn",
    );
  }

  async function setAccess(manager: Manager, allow: boolean) {
    setAccessBusy(manager.id);
    setError("");
    try {
      if (allow) {
        await api.createAssignment({ managerId: manager.id, workStep: "GRN" });
      } else {
        const existing = grnAccessFor(manager.id);
        if (existing) await api.deleteAssignment(existing.id);
      }
      await loadAccess();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAccessBusy(null);
    }
  }

  return (
    <>
      <div className="page-head">
        <div><h1>GRN</h1><p>Goods Receipt Notes, item master, numbering and manager access.</p></div>
      </div>

      <div className="toolbar">
        <div className="chips">
          {(["grns", "items", "settings", "access"] as Tab[]).map((item) => (
            <button
              key={item}
              className={`chip${tab === item ? " active" : ""}`}
              onClick={() => { setError(""); setTab(item); }}
            >
              {item === "grns" ? "GRNs" : item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {error ? <div className="error">{error}</div> : null}

      {tab === "grns" ? (
        <>
          <div className="toolbar">
            <div className="search">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search GRN no., LR no. or Bale no." />
            </div>
            <div className="chips">
              {(["all", "active", "cancelled"] as const).map((item) => (
                <button
                  key={item}
                  className={`chip${status === item ? " active" : ""}`}
                  onClick={() => setStatus(item)}
                >
                  {item[0].toUpperCase() + item.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>GRN No.</th><th>Date</th><th>Manager</th><th>Section</th><th>Bales</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {grns.map((grn) => (
                  <tr key={grn.id}>
                    <td><strong>{grn.grnNo}</strong></td>
                    <td>{grn.grnDate}</td>
                    <td>{grn.managerName}</td>
                    <td><span className={`pill ${grn.department.toLowerCase()}`}>{grn.department === "PETTICOAT" ? "Petticoat" : "RMG"}</span></td>
                    <td>{grn.baleCount}</td>
                    <td><span className={`pill ${grn.status === "active" ? "active" : "disabled"}`}>{grn.status === "active" ? "Active" : "Cancelled"}</span></td>
                    <td>
                      <div className="row-actions">
                        <button className="btn secondary small" disabled={detailLoading} onClick={() => void openDetail(grn.id)}>View</button>
                        {grn.status === "active" ? (
                          <>
                            <button className="btn secondary small" disabled={detailLoading} onClick={async () => {
                              setDetailLoading(true);
                              setError("");
                              try {
                                const result = await api.grn(grn.id);
                                openEdit(result.grn);
                              } catch (err) {
                                setError((err as Error).message);
                              } finally {
                                setDetailLoading(false);
                              }
                            }}>Edit</button>
                            <button className="btn danger small" onClick={() => { setError(""); setCancelReason(""); setCancelTarget(grn); }}>Cancel</button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {grns.length === 0 ? <div className="empty">No GRNs found.</div> : null}
            {grnHasMore ? <div className="load-more"><button className="btn secondary" onClick={() => void loadGrns(grnOffset, true)}>Load more GRNs</button></div> : null}
          </div>
        </>
      ) : null}

      {tab === "items" ? (
        <>
          <div className="page-head">
            <div><h1 style={{ fontSize: 18 }}>Item master</h1><p>Item codes are unique and entered by the admin.</p></div>
            <button className="btn" onClick={() => openItemForm(null)}><Plus size={15} /> Add item</button>
          </div>
          <div className="toolbar">
            <div className="search"><input value={itemSearch} onChange={(e) => setItemSearch(e.target.value)} placeholder="Search item name or code" /></div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Item name</th><th>Item code</th><th>Unit of measure</th><th>Alternate unit</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td><strong>{item.name}</strong></td>
                    <td>{item.itemCode}</td>
                    <td>{item.unitOfMeasure}</td>
                    <td>{item.alternateUnit || <span className="hint">—</span>}</td>
                    <td><span className={`pill ${item.isActive ? "active" : "disabled"}`}>{item.isActive ? "Active" : "Inactive"}</span></td>
                    <td>
                      <div className="row-actions">
                        <button className="btn secondary small" onClick={() => openItemForm(item)}>Edit</button>
                        <button className="btn secondary small" onClick={() => void toggleItem(item)}>{item.isActive ? "Deactivate" : "Activate"}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {items.length === 0 ? <div className="empty">No items yet.</div> : null}
          </div>
        </>
      ) : null}

      {tab === "settings" ? (
        <div className="card" style={{ maxWidth: 560 }}>
          <h3 style={{ marginTop: 0 }}>GRN numbering &amp; validity</h3>
          <p className="modal-sub">The admin controls the prefix, financial year label and the last valid month. The unique number after the final slash is generated automatically (GRN/26/27/0001) and is never reused.</p>
          <div className="field"><label>GRN prefix</label><input value={settingsDraft.prefix} onChange={(e) => setSettingsDraft({ ...settingsDraft, prefix: e.target.value })} maxLength={12} placeholder="GRN" /></div>
          <div className="field"><label>Financial year</label><input value={settingsDraft.financialYear} onChange={(e) => setSettingsDraft({ ...settingsDraft, financialYear: e.target.value })} maxLength={20} placeholder="26/27" /></div>
          <div className="field"><label>Valid until month (YYYY-MM)</label><input value={settingsDraft.validUntilMonth} onChange={(e) => setSettingsDraft({ ...settingsDraft, validUntilMonth: e.target.value })} maxLength={7} placeholder="2027-03" /></div>
          {settings ? <p className="hint">Last updated by {settings.updatedByName || "admin"} on {new Date(settings.updatedAt).toLocaleString("en-IN")}. New GRNs are blocked after the validity month.</p> : null}
          <button className="btn" disabled={busy} onClick={() => void saveSettings()}>{busy ? "Saving…" : "Save settings"}</button>
        </div>
      ) : null}

      {tab === "access" ? (
        <>
          <div className="page-head">
            <div><h1 style={{ fontSize: 18 }}>Manager GRN access</h1><p>Allow or remove each manager's access to GRN entry.</p></div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Manager</th><th>Login ID</th><th>Section</th><th>GRN access</th><th>Action</th></tr></thead>
              <tbody>
                {managers.map((manager) => {
                  const allowed = Boolean(grnAccessFor(manager.id));
                  return (
                    <tr key={manager.id}>
                      <td><strong>{manager.name}</strong></td>
                      <td>@{manager.username}</td>
                      <td><span className={`pill ${manager.department ? manager.department.toLowerCase() : "disabled"}`}>{manager.department === "PETTICOAT" ? "Petticoat" : "RMG"}</span></td>
                      <td><span className={`pill ${allowed ? "active" : "disabled"}`}>{allowed ? "Allowed" : "Not allowed"}</span></td>
                      <td>
                        <button
                          className={`btn ${allowed ? "danger" : ""} small`}
                          disabled={accessBusy === manager.id}
                          onClick={() => void setAccess(manager, !allowed)}
                        >
                          {accessBusy === manager.id ? "Saving…" : allowed ? "Remove access" : "Allow GRN"}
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
          <div className="modal" style={{ width: "min(900px, 100%)" }} onClick={(e) => e.stopPropagation()}>
            <h3>{detail.grnNo}</h3>
            <p className="modal-sub">
              {detail.grnDate} · {detail.managerName} · {detail.department === "PETTICOAT" ? "Petticoat" : "RMG"} · {detail.status === "active" ? "Active" : "Cancelled"}
            </p>
            {detail.editReason ? <p className="hint">Edit reason: {detail.editReason}</p> : null}
            {detail.cancelReason ? <p className="hint">Cancel reason: {detail.cancelReason}</p> : null}
            <div className="table-wrap">
              <table>
                <thead><tr><th>LR No.</th><th>Transport</th><th>Bale</th><th>Item</th><th>Code</th><th>Shade</th><th>Quantity</th><th>Unit</th></tr></thead>
                <tbody>
                  {detail.bales.flatMap((bale) =>
                    bale.shades.map((shade) => (
                      <tr key={shade.id}>
                        <td>{bale.lrNo}</td>
                        <td>{bale.transportName}</td>
                        <td>{bale.baleNo}</td>
                        <td>{bale.itemName}</td>
                        <td>{bale.itemCode}</td>
                        <td>{shade.shadeNo}</td>
                        <td><strong>{Number(shade.quantity)}</strong></td>
                        <td>{bale.unit}</td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
            <p className="hint" style={{ marginTop: 10 }}>
              Totals: {totalsByUnit(detail.bales.map((bale) => ({
                lrNo: bale.lrNo, baleNo: bale.baleNo, itemId: bale.itemId, unit: bale.unit,
                shades: bale.shades.map((shade) => ({ quantity: shade.quantity })),
              }))) || "—"}
            </p>
            <div className="modal-actions">
              {detail.status === "active" ? (
                <>
                  <button className="btn secondary" onClick={() => openEdit(detail)}>Edit GRN</button>
                  <button className="btn danger" onClick={() => { setDetail(null); setCancelTarget(detail); setCancelReason(""); }}>Cancel GRN</button>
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
            <h3>Edit {editTarget.grnNo}</h3>
            <p className="modal-sub">Update bales, items, units and shade quantities. Give a reason; the GRN number never changes.</p>
            <div className="field"><label>Edit reason *</label><input value={editReason} onChange={(e) => setEditReason(e.target.value)} maxLength={300} placeholder="Why is this GRN being corrected?" /></div>
            {editBales.map((bale, index) => {
              const options = unitsFor(bale.itemId);
              return (
                <div key={`${bale.lrNo}-${bale.baleNo}-${index}`} className="card" style={{ marginBottom: 12, padding: 14 }}>
                  <div className="toolbar" style={{ marginBottom: 8 }}>
                    <strong>Bale {bale.baleNo} · LR {bale.lrNo}</strong>
                    <button className="btn danger small" onClick={() => setEditBales((current) => current.filter((_, idx) => idx !== index))}>Remove bale</button>
                  </div>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <div className="field" style={{ flex: 1, minWidth: 180, marginBottom: 8 }}>
                      <label>Item</label>
                      <select className="input" value={bale.itemId} onChange={(e) => {
                        const itemId = e.target.value;
                        const units = unitsFor(itemId);
                        updateBale(index, { itemId, unit: units[0] || "" });
                      }}>
                        {items.map((item) => (
                          <option key={item.id} value={item.id}>{item.name} ({item.itemCode})</option>
                        ))}
                      </select>
                    </div>
                    <div className="field" style={{ width: 160, marginBottom: 8 }}>
                      <label>Unit</label>
                      <select className="input" value={bale.unit} onChange={(e) => updateBale(index, { unit: e.target.value })}>
                        {options.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                      </select>
                    </div>
                  </div>
                  {bale.shades.map((shade, shadeIndex) => (
                    <div key={shadeIndex} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      <span className="hint" style={{ width: 56 }}>{String(shadeIndex + 1).padStart(3, "0")}</span>
                      <input
                        className="input"
                        style={{ maxWidth: 160 }}
                        inputMode="decimal"
                        value={shade.quantity}
                        onChange={(e) => {
                          const next = bale.shades.map((row, idx) =>
                            idx === shadeIndex ? { quantity: e.target.value } : row,
                          );
                          updateBale(index, { shades: next });
                        }}
                        placeholder="Quantity"
                      />
                      {bale.shades.length > 1 ? (
                        <button className="btn danger small" onClick={() => updateBale(index, { shades: bale.shades.filter((_, idx) => idx !== shadeIndex) })}>Remove</button>
                      ) : null}
                    </div>
                  ))}
                  <button className="btn secondary small" onClick={() => updateBale(index, { shades: [...bale.shades, { quantity: "" }] })}>+ Add shade</button>
                </div>
              );
            })}

            <div className="card" style={{ padding: 14, marginBottom: 12 }}>
              <strong>Add bale</strong>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
                <div className="field" style={{ width: 140, marginBottom: 8 }}><label>LR No. (15)</label><input value={newBale.lrNo} onChange={(e) => setNewBale({ ...newBale, lrNo: e.target.value.replace(/\D/g, "").slice(0, 15) })} /></div>
                <div className="field" style={{ width: 110, marginBottom: 8 }}><label>Bale No.</label><input value={newBale.baleNo} onChange={(e) => setNewBale({ ...newBale, baleNo: e.target.value.replace(/\D/g, "").slice(0, 6) })} /></div>
                <div className="field" style={{ flex: 1, minWidth: 160, marginBottom: 8 }}>
                  <label>Item</label>
                  <select value={newBale.itemId} onChange={(e) => setNewBale({ ...newBale, itemId: e.target.value, unit: unitsFor(e.target.value)[0] || "" })}>
                    <option value="">Select item</option>
                    {items.filter((item) => item.isActive).map((item) => (
                      <option key={item.id} value={item.id}>{item.name} ({item.itemCode})</option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ width: 140, marginBottom: 8 }}>
                  <label>Unit</label>
                  <select value={newBale.unit} onChange={(e) => setNewBale({ ...newBale, unit: e.target.value })}>
                    <option value="">Select unit</option>
                    {unitsFor(newBale.itemId).map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                  </select>
                </div>
                <div className="field" style={{ width: 130, marginBottom: 8 }}><label>Shade 001 qty</label><input inputMode="decimal" value={newBale.quantity} onChange={(e) => setNewBale({ ...newBale, quantity: e.target.value })} /></div>
              </div>
              <button
                className="btn secondary small"
                onClick={() => {
                  if (!newBale.lrNo || !newBale.baleNo || !newBale.itemId || !newBale.unit || !newBale.quantity) {
                    setError("Fill LR No., Bale No., item, unit and first shade quantity.");
                    return;
                  }
                  setEditBales((current) => [...current, {
                    lrNo: newBale.lrNo, baleNo: newBale.baleNo, itemId: newBale.itemId,
                    unit: newBale.unit, shades: [{ quantity: newBale.quantity }],
                  }]);
                  setNewBale({ lrNo: "", baleNo: "", itemId: "", unit: "", quantity: "" });
                  setError("");
                }}
              >+ Add bale to GRN</button>
            </div>

            <p className="hint">Totals: {totalsByUnit(editBales) || "—"}</p>
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setEditTarget(null)}>Cancel</button>
              <button className="btn" disabled={busy || editBales.length === 0} onClick={() => void saveEdit()}>{busy ? "Saving…" : "Save changes"}</button>
            </div>
          </div>
        </div>
      ) : null}

      {cancelTarget ? (
        <div className="backdrop" onClick={() => setCancelTarget(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Cancel {cancelTarget.grnNo}</h3>
            <p className="modal-sub">The GRN and its number are kept forever for history, and its bales become available to receive again. This cannot be undone.</p>
            <div className="field"><label>Cancellation reason *</label><input autoFocus value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} maxLength={300} placeholder="Reason for cancelling" /></div>
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setCancelTarget(null)}>Back</button>
              <button className="btn danger" disabled={busy || cancelReason.trim().length < 2} onClick={() => void confirmCancel()}>{busy ? "Cancelling…" : "Cancel GRN"}</button>
            </div>
          </div>
        </div>
      ) : null}

      {itemFormOpen ? (
        <div className="backdrop" onClick={() => setItemFormOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{editingItem ? "Edit item" : "Add item"}</h3>
            <p className="modal-sub">Item Code is alphanumeric and unique across all GRNs.</p>
            <form onSubmit={(event) => { event.preventDefault(); void saveItem(); }}>
              <div className="field"><label>Item name *</label><input autoFocus value={itemDraft.name} onChange={(e) => setItemDraft({ ...itemDraft, name: e.target.value })} maxLength={120} /></div>
              <div className="field"><label>Item Code *</label><input value={itemDraft.itemCode} onChange={(e) => setItemDraft({ ...itemDraft, itemCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} maxLength={40} placeholder="e.g. AB102" /></div>
              <div className="field"><label>Unit of Measure *</label><input value={itemDraft.unitOfMeasure} onChange={(e) => setItemDraft({ ...itemDraft, unitOfMeasure: e.target.value })} maxLength={40} placeholder="e.g. Mtrs" /></div>
              <div className="field"><label>Alternate Unit (optional)</label><input value={itemDraft.alternateUnit} onChange={(e) => setItemDraft({ ...itemDraft, alternateUnit: e.target.value })} maxLength={40} placeholder="e.g. Dozen" /></div>
              <div className="modal-actions">
                <button type="button" className="btn secondary" onClick={() => setItemFormOpen(false)}>Cancel</button>
                <button type="submit" className="btn" disabled={busy || !itemDraft.name.trim() || !itemDraft.itemCode.trim() || !itemDraft.unitOfMeasure.trim()}>
                  {busy ? "Saving…" : editingItem ? "Save changes" : "Create item"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
