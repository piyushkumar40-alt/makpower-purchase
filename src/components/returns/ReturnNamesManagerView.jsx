import { useState, useMemo } from "react";
import {
  Tag, Package, UserPlus, Edit3, Trash2, Plus, Search, ArrowLeft, CheckCircle2, AlertTriangle
} from "lucide-react";
import CustomSelect from "../CustomSelect";

const FIELD_STYLE = {
  height: "34px",
  minHeight: "34px",
  padding: "5px 10px",
  fontSize: "0.82rem",
  lineHeight: "1.2",
  boxSizing: "border-box"
};

const LABEL_STYLE = {
  fontSize: "0.74rem",
  marginBottom: "4px",
  display: "block",
  lineHeight: "1.2"
};

function formatAliasDisplayName(aliasName, canonicalName) {
  const cleanCanonical = String(canonicalName || "").trim();
  let cleanAlias = String(aliasName || "").trim();
  if (!cleanAlias) return cleanCanonical;
  if (!cleanCanonical) return cleanAlias;
  const suffix = `/${cleanCanonical}`;
  if (cleanAlias.toLowerCase().endsWith(suffix.toLowerCase())) {
    cleanAlias = cleanAlias.slice(0, cleanAlias.length - suffix.length).trim();
  }
  cleanAlias = cleanAlias.replace(/\/+$/, "").trim();
  if (!cleanAlias) return cleanCanonical;
  return `${cleanAlias}/${cleanCanonical}`;
}

export default function ReturnNamesManagerView({
  masters,
  onNavigatePage,
  onAddCustomParty,
  onUpdateCustomParty,
  onAddCustomItem,
  onUpdateCustomItem,
  onAddItemAlias,
  onUpdateItemAlias,
  onDeleteItemAlias
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  // Add Alias form
  const [aliasForm, setAliasForm] = useState({ canonicalItemName: "", aliasName: "" });
  const [editingAliasId, setEditingAliasId] = useState(null);
  const [editAliasForm, setEditAliasForm] = useState({ canonicalItemName: "", aliasName: "" });

  // Add/Edit New Item
  const [itemForm, setItemForm] = useState({ name: "", category: "", unit: "Pcs" });
  const [editingItemId, setEditingItemId] = useState(null);
  const [editItemForm, setEditItemForm] = useState({ name: "", category: "", unit: "Pcs" });

  // Add/Edit New Party
  const [partyForm, setPartyForm] = useState({ name: "", city: "", state: "", phone: "" });
  const [editingPartyId, setEditingPartyId] = useState(null);
  const [editPartyForm, setEditPartyForm] = useState({ name: "", city: "", state: "", phone: "" });

  const allItemsOptions = useMemo(
    () =>
      (masters?.items || []).map(it => ({
        value: it.name,
        label: it.isCustomPending ? `${it.name} (New)` : it.name,
        sublabel: it.category ? `Category: ${it.category}` : undefined
      })),
    [masters?.items]
  );

  const categoryOptions = useMemo(() => {
    const cats = new Set(masters?.categories || []);
    for (const it of masters?.items || []) {
      if (it.category && it.category.toUpperCase() !== "GENERAL") cats.add(it.category);
    }
    return Array.from(cats).sort((a, b) => a.localeCompare(b));
  }, [masters?.categories, masters?.items]);

  const q = searchQuery.trim().toLowerCase();

  const aliases = useMemo(() => {
    const list = masters?.aliases || [];
    if (!q) return list;
    return list.filter(
      a =>
        String(a.displayName || "").toLowerCase().includes(q) ||
        String(a.aliasName || "").toLowerCase().includes(q) ||
        String(a.canonicalItemName || "").toLowerCase().includes(q)
    );
  }, [masters?.aliases, q]);

  const customItems = useMemo(() => {
    const list = masters?.customItems || [];
    if (!q) return list;
    return list.filter(
      i =>
        String(i.name || "").toLowerCase().includes(q) ||
        String(i.category || "").toLowerCase().includes(q) ||
        String(i.mergedIntoItemName || "").toLowerCase().includes(q)
    );
  }, [masters?.customItems, q]);

  const customParties = useMemo(() => {
    const list = masters?.customParties || [];
    if (!q) return list;
    return list.filter(
      p =>
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.city || "").toLowerCase().includes(q) ||
        String(p.state || "").toLowerCase().includes(q) ||
        String(p.mergedIntoPartyName || "").toLowerCase().includes(q)
    );
  }, [masters?.customParties, q]);

  const runAction = async (fn, successText) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fn();
      if (!res?.success) {
        setStatusMsg({ type: "error", text: res?.error || "Operation failed." });
        return null;
      }
      setStatusMsg({ type: "success", text: typeof successText === "function" ? successText(res) : successText });
      return res;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Header & Search Bar */}
      <div
        className="glass-panel"
        style={{
          padding: "18px 22px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px"
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: "1.15rem", display: "flex", alignItems: "center", gap: "8px" }}>
            <Tag size={20} style={{ color: "var(--primary)" }} />
            <span>New Names &amp; Merged Item Names</span>
          </h3>
          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            View and edit all Return item aliases (e.g. Tarzan/Dc104), new items, and new parties in one place.
          </span>
        </div>

        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ position: "relative" }}>
            <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="Search items, aliases, parties..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{ ...FIELD_STYLE, paddingLeft: "32px", minWidth: "230px" }}
            />
          </div>
          {onNavigatePage && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              style={{ height: "34px" }}
              onClick={() => onNavigatePage("home", null)}
            >
              <ArrowLeft size={14} /> Back to Reports
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div
          className={`alert-strip ${statusMsg.type === "error" ? "alert-danger" : ""}`}
          style={
            statusMsg.type === "success"
              ? { background: "rgba(16, 185, 129, 0.12)", border: "1px solid rgba(16, 185, 129, 0.35)", color: "#10b981" }
              : {}
          }
        >
          {statusMsg.type === "error" ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* 1. LINKED / MERGED ITEM NAMES (ALIASES) */}
      <div className="glass-panel" style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "14px" }}>
        <div>
          <h4 style={{ margin: "0 0 4px 0", fontSize: "1.02rem", display: "flex", alignItems: "center", gap: "8px" }}>
            <Tag size={17} style={{ color: "#38bdf8" }} />
            <span>Merged / Different Names for Existing Items ({aliases.length})</span>
          </h4>
          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
            Shows as <strong>Tarzan/Dc104</strong> in Return &amp; Rejection only; Admin exports &amp; table comparisons remain <strong>Dc104</strong>.
          </span>
        </div>

        {onAddItemAlias && (
          <form
            onSubmit={async e => {
              e.preventDefault();
              if (!aliasForm.canonicalItemName || !aliasForm.aliasName.trim()) {
                setStatusMsg({ type: "error", text: "Select an existing item and enter the Return name." });
                return;
              }
              const ok = await runAction(
                () => onAddItemAlias({ canonicalItemName: aliasForm.canonicalItemName, aliasName: aliasForm.aliasName.trim() }),
                res => `Saved "${res.alias?.displayName || formatAliasDisplayName(aliasForm.aliasName, aliasForm.canonicalItemName)}".`
              );
              if (ok) setAliasForm(p => ({ ...p, aliasName: "" }));
            }}
            style={{ display: "grid", gridTemplateColumns: "1.3fr 1.1fr auto", gap: "10px", alignItems: "end" }}
          >
            <div>
              <label className="form-label" style={LABEL_STYLE}>Existing Item *</label>
              <CustomSelect
                value={aliasForm.canonicalItemName}
                onChange={val => setAliasForm(p => ({ ...p, canonicalItemName: val || "" }))}
                options={allItemsOptions}
                placeholder="Select existing item (e.g. Dc104)..."
                searchable={true}
                clearable={true}
                portal={true}
                size="md"
                style={{ height: "34px" }}
              />
            </div>
            <div>
              <label className="form-label" style={LABEL_STYLE}>Return Name (Alias) *</label>
              <input
                type="text"
                className="form-control form-control-sm"
                style={FIELD_STYLE}
                placeholder="e.g. Tarzan"
                value={aliasForm.aliasName}
                onChange={e => setAliasForm(p => ({ ...p, aliasName: e.target.value }))}
              />
            </div>
            <button type="submit" className="btn btn-sm btn-primary" disabled={busy} style={{ height: "34px", whiteSpace: "nowrap" }}>
              <Plus size={14} /> Add Merge Name
            </button>
          </form>
        )}

        {aliases.length === 0 ? (
          <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>No item aliases found.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Return &amp; Rejection Display</th>
                  <th>Alias Name</th>
                  <th>Existing Item</th>
                  <th>Category</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {aliases.map(al => {
                  const isEditing = editingAliasId === al.id;
                  return (
                    <tr key={al.id}>
                      <td style={{ fontWeight: 700, color: "var(--primary)" }}>{al.displayName}</td>
                      <td>
                        {isEditing ? (
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            style={FIELD_STYLE}
                            value={editAliasForm.aliasName}
                            onChange={e => setEditAliasForm(p => ({ ...p, aliasName: e.target.value }))}
                          />
                        ) : (
                          al.aliasName
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <CustomSelect
                            value={editAliasForm.canonicalItemName}
                            onChange={val => setEditAliasForm(p => ({ ...p, canonicalItemName: val || "" }))}
                            options={allItemsOptions}
                            searchable={true}
                            portal={true}
                            size="md"
                            style={{ height: "34px" }}
                          />
                        ) : (
                          al.canonicalItemName
                        )}
                      </td>
                      <td>{al.category || "—"}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {isEditing ? (
                          <div style={{ display: "inline-flex", gap: "6px" }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={busy}
                              onClick={async () => {
                                const ok = await runAction(
                                  () => onUpdateItemAlias(al.id, {
                                    canonicalItemName: editAliasForm.canonicalItemName,
                                    aliasName: editAliasForm.aliasName.trim()
                                  }),
                                  res => `Updated alias to "${res.alias?.displayName || editAliasForm.aliasName}".`
                                );
                                if (ok) setEditingAliasId(null);
                              }}
                            >
                              Save
                            </button>
                            <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditingAliasId(null)}>
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div style={{ display: "inline-flex", gap: "6px" }}>
                            {onUpdateItemAlias && (
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                onClick={() => {
                                  setEditingAliasId(al.id);
                                  setEditAliasForm({ canonicalItemName: al.canonicalItemName, aliasName: al.aliasName });
                                }}
                              >
                                <Edit3 size={13} /> Edit
                              </button>
                            )}
                            {onDeleteItemAlias && (
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                style={{ color: "#ef4444" }}
                                disabled={busy}
                                onClick={async () => {
                                  if (!window.confirm(`Delete alias "${al.displayName}"?`)) return;
                                  await runAction(() => onDeleteItemAlias(al.id), `Removed alias "${al.displayName}".`);
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. NEW ITEMS ADDED IN RETURN */}
      <div className="glass-panel" style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "14px" }}>
        <div>
          <h4 style={{ margin: "0 0 4px 0", fontSize: "1.02rem", display: "flex", alignItems: "center", gap: "8px" }}>
            <Package size={17} style={{ color: "#a78bfa" }} />
            <span>New Items Added ({customItems.length})</span>
          </h4>
          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
            New items added in Return can be edited here while pending Admin merge.
          </span>
        </div>

        {onAddCustomItem && (
          <form
            onSubmit={async e => {
              e.preventDefault();
              if (!itemForm.name.trim()) {
                setStatusMsg({ type: "error", text: "Enter new Item Name." });
                return;
              }
              const ok = await runAction(
                () => onAddCustomItem({
                  name: itemForm.name.trim(),
                  category: itemForm.category.trim() || "General",
                  unit: itemForm.unit.trim() || "Pcs"
                }),
                res => res.message || `Added new item "${res.resolvedName || itemForm.name.trim()}".`
              );
              if (ok) setItemForm({ name: "", category: "", unit: "Pcs" });
            }}
            style={{ display: "grid", gridTemplateColumns: "1.4fr 1.1fr 0.7fr auto", gap: "10px", alignItems: "end" }}
          >
            <div>
              <label className="form-label" style={LABEL_STYLE}>New Item Name *</label>
              <input
                type="text"
                className="form-control form-control-sm"
                style={FIELD_STYLE}
                placeholder="Enter item name..."
                value={itemForm.name}
                onChange={e => setItemForm(p => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" style={LABEL_STYLE}>Category *</label>
              <input
                type="text"
                list="names-page-item-cats"
                className="form-control form-control-sm"
                style={FIELD_STYLE}
                placeholder="Category..."
                value={itemForm.category}
                onChange={e => setItemForm(p => ({ ...p, category: e.target.value }))}
              />
              <datalist id="names-page-item-cats">
                {categoryOptions.map(c => <option key={c} value={c} />)}
              </datalist>
            </div>
            <div>
              <label className="form-label" style={LABEL_STYLE}>Unit</label>
              <input
                type="text"
                className="form-control form-control-sm"
                style={FIELD_STYLE}
                value={itemForm.unit}
                onChange={e => setItemForm(p => ({ ...p, unit: e.target.value }))}
              />
            </div>
            <button type="submit" className="btn btn-sm btn-primary" disabled={busy} style={{ height: "34px", whiteSpace: "nowrap" }}>
              <Plus size={14} /> Add New Item
            </button>
          </form>
        )}

        {customItems.length === 0 ? (
          <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>No new items added yet.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Item Name</th>
                  <th>Category</th>
                  <th>Unit</th>
                  <th>Usage</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {customItems.map(ci => {
                  const isEditing = editingItemId === ci.id;
                  const isPending = ci.status === "pending";
                  return (
                    <tr key={ci.id}>
                      <td style={{ fontWeight: 700 }}>
                        {isEditing ? (
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            style={FIELD_STYLE}
                            value={editItemForm.name}
                            onChange={e => setEditItemForm(p => ({ ...p, name: e.target.value }))}
                          />
                        ) : (
                          ci.name
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            type="text"
                            list="names-page-item-cats"
                            className="form-control form-control-sm"
                            style={FIELD_STYLE}
                            value={editItemForm.category}
                            onChange={e => setEditItemForm(p => ({ ...p, category: e.target.value }))}
                          />
                        ) : (
                          ci.category || "General"
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            style={FIELD_STYLE}
                            value={editItemForm.unit}
                            onChange={e => setEditItemForm(p => ({ ...p, unit: e.target.value }))}
                          />
                        ) : (
                          ci.unit || "Pcs"
                        )}
                      </td>
                      <td>{ci.usageCount || 0} rows ({ci.totalQty || 0} qty)</td>
                      <td>
                        {isPending ? (
                          <span className="badge" style={{ background: "rgba(245, 158, 11, 0.16)", color: "#d97706" }}>
                            Pending Admin Merge
                          </span>
                        ) : (
                          <span className="badge" style={{ background: "rgba(16, 185, 129, 0.16)", color: "#10b981" }}>
                            {ci.status} → {ci.mergedIntoItemName || ci.name}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {isPending && onUpdateCustomItem ? (
                          isEditing ? (
                            <div style={{ display: "inline-flex", gap: "6px" }}>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={busy}
                                onClick={async () => {
                                  const ok = await runAction(
                                    () => onUpdateCustomItem(ci.id, {
                                      name: editItemForm.name.trim(),
                                      category: editItemForm.category.trim() || "General",
                                      unit: editItemForm.unit.trim() || "Pcs"
                                    }),
                                    `Updated item "${editItemForm.name.trim()}".`
                                  );
                                  if (ok) setEditingItemId(null);
                                }}
                              >
                                Save
                              </button>
                              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditingItemId(null)}>
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => {
                                setEditingItemId(ci.id);
                                setEditItemForm({ name: ci.name, category: ci.category || "", unit: ci.unit || "Pcs" });
                              }}
                            >
                              <Edit3 size={13} /> Edit
                            </button>
                          )
                        ) : (
                          <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Locked</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 3. NEW PARTIES ADDED IN RETURN */}
      <div className="glass-panel" style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "14px" }}>
        <div>
          <h4 style={{ margin: "0 0 4px 0", fontSize: "1.02rem", display: "flex", alignItems: "center", gap: "8px" }}>
            <UserPlus size={17} style={{ color: "#10b981" }} />
            <span>New Parties Added ({customParties.length})</span>
          </h4>
          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
            New parties added in Return can be edited here while pending Admin merge.
          </span>
        </div>

        {onAddCustomParty && (
          <form
            onSubmit={async e => {
              e.preventDefault();
              if (!partyForm.name.trim()) {
                setStatusMsg({ type: "error", text: "Enter new Party Name." });
                return;
              }
              const ok = await runAction(
                () => onAddCustomParty({
                  name: partyForm.name.trim(),
                  city: partyForm.city.trim(),
                  state: partyForm.state.trim(),
                  phone: partyForm.phone.trim()
                }),
                res => res.message || `Added new party "${res.resolvedName || partyForm.name.trim()}".`
              );
              if (ok) setPartyForm({ name: "", city: "", state: "", phone: "" });
            }}
            style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr 1fr 1fr auto", gap: "10px", alignItems: "end" }}
          >
            <div>
              <label className="form-label" style={LABEL_STYLE}>New Party Name *</label>
              <input
                type="text"
                className="form-control form-control-sm"
                style={FIELD_STYLE}
                placeholder="Enter party name..."
                value={partyForm.name}
                onChange={e => setPartyForm(p => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" style={LABEL_STYLE}>City</label>
              <input
                type="text"
                className="form-control form-control-sm"
                style={FIELD_STYLE}
                placeholder="Optional"
                value={partyForm.city}
                onChange={e => setPartyForm(p => ({ ...p, city: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" style={LABEL_STYLE}>State</label>
              <input
                type="text"
                className="form-control form-control-sm"
                style={FIELD_STYLE}
                placeholder="Optional"
                value={partyForm.state}
                onChange={e => setPartyForm(p => ({ ...p, state: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" style={LABEL_STYLE}>Phone</label>
              <input
                type="text"
                className="form-control form-control-sm"
                style={FIELD_STYLE}
                placeholder="Optional"
                value={partyForm.phone}
                onChange={e => setPartyForm(p => ({ ...p, phone: e.target.value }))}
              />
            </div>
            <button type="submit" className="btn btn-sm btn-primary" disabled={busy} style={{ height: "34px", whiteSpace: "nowrap" }}>
              <Plus size={14} /> Add New Party
            </button>
          </form>
        )}

        {customParties.length === 0 ? (
          <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>No new parties added yet.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Party Name</th>
                  <th>City</th>
                  <th>State</th>
                  <th>Phone</th>
                  <th>Batches</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {customParties.map(cp => {
                  const isEditing = editingPartyId === cp.id;
                  const isPending = cp.status === "pending";
                  return (
                    <tr key={cp.id}>
                      <td style={{ fontWeight: 700 }}>
                        {isEditing ? (
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            style={FIELD_STYLE}
                            value={editPartyForm.name}
                            onChange={e => setEditPartyForm(p => ({ ...p, name: e.target.value }))}
                          />
                        ) : (
                          cp.name
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            style={FIELD_STYLE}
                            value={editPartyForm.city}
                            onChange={e => setEditPartyForm(p => ({ ...p, city: e.target.value }))}
                          />
                        ) : (
                          cp.city || "—"
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            style={FIELD_STYLE}
                            value={editPartyForm.state}
                            onChange={e => setEditPartyForm(p => ({ ...p, state: e.target.value }))}
                          />
                        ) : (
                          cp.state || "—"
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            style={FIELD_STYLE}
                            value={editPartyForm.phone}
                            onChange={e => setEditPartyForm(p => ({ ...p, phone: e.target.value }))}
                          />
                        ) : (
                          cp.phone || "—"
                        )}
                      </td>
                      <td>{cp.usageCount || 0}</td>
                      <td>
                        {isPending ? (
                          <span className="badge" style={{ background: "rgba(245, 158, 11, 0.16)", color: "#d97706" }}>
                            Pending Admin Merge
                          </span>
                        ) : (
                          <span className="badge" style={{ background: "rgba(16, 185, 129, 0.16)", color: "#10b981" }}>
                            {cp.status} → {cp.mergedIntoPartyName || cp.name}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {isPending && onUpdateCustomParty ? (
                          isEditing ? (
                            <div style={{ display: "inline-flex", gap: "6px" }}>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={busy}
                                onClick={async () => {
                                  const ok = await runAction(
                                    () => onUpdateCustomParty(cp.id, {
                                      name: editPartyForm.name.trim(),
                                      city: editPartyForm.city.trim(),
                                      state: editPartyForm.state.trim(),
                                      phone: editPartyForm.phone.trim()
                                    }),
                                    `Updated party "${editPartyForm.name.trim()}".`
                                  );
                                  if (ok) setEditingPartyId(null);
                                }}
                              >
                                Save
                              </button>
                              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditingPartyId(null)}>
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => {
                                setEditingPartyId(cp.id);
                                setEditPartyForm({
                                  name: cp.name,
                                  city: cp.city || "",
                                  state: cp.state || "",
                                  phone: cp.phone || ""
                                });
                              }}
                            >
                              <Edit3 size={13} /> Edit
                            </button>
                          )
                        ) : (
                          <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Locked</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
