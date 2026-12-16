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

function extractAliasPart(rawAliasOrDisplay, canonicalName) {
  const cleanCanonical = String(canonicalName || "").trim();
  let cleanAlias = String(rawAliasOrDisplay || "").trim();
  if (!cleanAlias) return "";
  if (cleanCanonical) {
    const suffix = `/${cleanCanonical}`;
    if (cleanAlias.toLowerCase().endsWith(suffix.toLowerCase())) {
      cleanAlias = cleanAlias.slice(0, cleanAlias.length - suffix.length).trim();
    }
  }
  return cleanAlias.replace(/\/+$/, "").trim();
}

function formatAliasDisplayName(aliasName, canonicalName) {
  const cleanCanonical = String(canonicalName || "").trim();
  const cleanAlias = extractAliasPart(aliasName, cleanCanonical);
  if (!cleanAlias) return cleanCanonical;
  if (!cleanCanonical) return cleanAlias;
  return `${cleanAlias}/${cleanCanonical}`;
}

const TYPE_OPTIONS = [
  { value: "alias", label: "Merge / Alias Name" },
  { value: "item", label: "New Item" },
  { value: "party", label: "New Party" }
];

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
  const [typeFilter, setTypeFilter] = useState("all");
  const [addType, setAddType] = useState("alias");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  // Add forms
  const [aliasForm, setAliasForm] = useState({ canonicalItemName: "", aliasName: "" });
  const [itemForm, setItemForm] = useState({ name: "", category: "", unit: "Pcs" });
  const [partyForm, setPartyForm] = useState({ name: "", city: "", state: "", phone: "" });

  // Single inline edit target across unified table: "alias:<id>" | "item:<id>" | "party:<id>"
  const [editingKey, setEditingKey] = useState(null);
  const [editAliasForm, setEditAliasForm] = useState({ canonicalItemName: "", aliasName: "" });
  const [editItemForm, setEditItemForm] = useState({ name: "", category: "", unit: "Pcs" });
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

  const rawAliases = useMemo(() => masters?.aliases || [], [masters?.aliases]);
  const rawCustomItems = useMemo(() => masters?.customItems || [], [masters?.customItems]);
  const rawCustomParties = useMemo(() => masters?.customParties || [], [masters?.customParties]);

  const unifiedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const rows = [];

    if (typeFilter === "all" || typeFilter === "alias") {
      for (const al of rawAliases) {
        const displayName = al.displayName || formatAliasDisplayName(al.aliasName, al.canonicalItemName);
        if (
          q &&
          !String(displayName).toLowerCase().includes(q) &&
          !String(al.aliasName || "").toLowerCase().includes(q) &&
          !String(al.canonicalItemName || "").toLowerCase().includes(q) &&
          !String(al.category || "").toLowerCase().includes(q)
        ) {
          continue;
        }
        rows.push({
          rowKey: `alias:${al.id}`,
          kind: "alias",
          id: al.id,
          data: { ...al, displayName }
        });
      }
    }

    if (typeFilter === "all" || typeFilter === "item") {
      for (const ci of rawCustomItems) {
        if (
          q &&
          !String(ci.name || "").toLowerCase().includes(q) &&
          !String(ci.category || "").toLowerCase().includes(q) &&
          !String(ci.mergedIntoItemName || "").toLowerCase().includes(q)
        ) {
          continue;
        }
        rows.push({
          rowKey: `item:${ci.id}`,
          kind: "item",
          id: ci.id,
          data: ci
        });
      }
    }

    if (typeFilter === "all" || typeFilter === "party") {
      for (const cp of rawCustomParties) {
        if (
          q &&
          !String(cp.name || "").toLowerCase().includes(q) &&
          !String(cp.city || "").toLowerCase().includes(q) &&
          !String(cp.state || "").toLowerCase().includes(q) &&
          !String(cp.phone || "").toLowerCase().includes(q) &&
          !String(cp.mergedIntoPartyName || "").toLowerCase().includes(q)
        ) {
          continue;
        }
        rows.push({
          rowKey: `party:${cp.id}`,
          kind: "party",
          id: cp.id,
          data: cp
        });
      }
    }

    return rows;
  }, [rawAliases, rawCustomItems, rawCustomParties, typeFilter, searchQuery]);

  const totalAllCount = rawAliases.length + rawCustomItems.length + rawCustomParties.length;

  const runAction = async (fn, successText) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fn();
      if (!res?.success) {
        setStatusMsg({ type: "error", text: res?.error || "Operation failed." });
        return null;
      }
      setStatusMsg({
        type: "success",
        text: typeof successText === "function" ? successText(res) : successText
      });
      return res;
    } finally {
      setBusy(false);
    }
  };

  const handleSelectFilterTab = (nextFilter) => {
    setTypeFilter(nextFilter);
    setEditingKey(null);
    if (nextFilter !== "all") {
      setAddType(nextFilter);
    }
  };

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    if (addType === "alias") {
      if (!onAddItemAlias) return;
      if (!aliasForm.canonicalItemName || !aliasForm.aliasName.trim()) {
        setStatusMsg({ type: "error", text: "Select an existing item and enter the Return alias name." });
        return;
      }
      const cleanAlias = extractAliasPart(aliasForm.aliasName, aliasForm.canonicalItemName);
      const ok = await runAction(
        () => onAddItemAlias({ canonicalItemName: aliasForm.canonicalItemName, aliasName: cleanAlias || aliasForm.aliasName.trim() }),
        res => `Saved "${res.alias?.displayName || formatAliasDisplayName(aliasForm.aliasName, aliasForm.canonicalItemName)}".`
      );
      if (ok) setAliasForm(p => ({ ...p, aliasName: "" }));
      return;
    }

    if (addType === "item") {
      if (!onAddCustomItem) return;
      if (!itemForm.name.trim()) {
        setStatusMsg({ type: "error", text: "Enter new Item Name." });
        return;
      }
      const ok = await runAction(
        () =>
          onAddCustomItem({
            name: itemForm.name.trim(),
            category: itemForm.category.trim() || "General",
            unit: itemForm.unit.trim() || "Pcs"
          }),
        res => res.message || `Added new item "${res.resolvedName || itemForm.name.trim()}".`
      );
      if (ok) setItemForm({ name: "", category: "", unit: "Pcs" });
      return;
    }

    if (addType === "party") {
      if (!onAddCustomParty) return;
      if (!partyForm.name.trim()) {
        setStatusMsg({ type: "error", text: "Enter new Party Name." });
        return;
      }
      const ok = await runAction(
        () =>
          onAddCustomParty({
            name: partyForm.name.trim(),
            city: partyForm.city.trim(),
            state: partyForm.state.trim(),
            phone: partyForm.phone.trim()
          }),
        res => res.message || `Added new party "${res.resolvedName || partyForm.name.trim()}".`
      );
      if (ok) setPartyForm({ name: "", city: "", state: "", phone: "" });
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* Header & Search Bar */}
      <div
        className="glass-panel"
        style={{
          padding: "16px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px"
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: "1.12rem", display: "flex", alignItems: "center", gap: "8px" }}>
            <Tag size={19} style={{ color: "var(--primary)" }} />
            <span>New Names &amp; Merged Item Names</span>
          </h3>
          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
            Merged names (e.g. <strong>Tarzan/Dc104</strong>) show in Return &amp; Rejection only; Admin exports &amp; comparisons remain <strong>Dc104</strong>.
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

      {/* UNIFIED TABLE PANEL */}
      <div className="glass-panel" style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: "14px" }}>
        {/* Filter Tabs + Counts */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            <button
              type="button"
              className={`btn btn-sm ${typeFilter === "all" ? "btn-primary" : "btn-secondary"}`}
              style={{ height: "32px" }}
              onClick={() => handleSelectFilterTab("all")}
            >
              All ({totalAllCount})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${typeFilter === "alias" ? "btn-primary" : "btn-secondary"}`}
              style={{ height: "32px" }}
              onClick={() => handleSelectFilterTab("alias")}
            >
              <Tag size={13} /> Merge / Alias ({rawAliases.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${typeFilter === "item" ? "btn-primary" : "btn-secondary"}`}
              style={{ height: "32px" }}
              onClick={() => handleSelectFilterTab("item")}
            >
              <Package size={13} /> New Items ({rawCustomItems.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${typeFilter === "party" ? "btn-primary" : "btn-secondary"}`}
              style={{ height: "32px" }}
              onClick={() => handleSelectFilterTab("party")}
            >
              <UserPlus size={13} /> New Parties ({rawCustomParties.length})
            </button>
          </div>
          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
            Showing {unifiedRows.length} {unifiedRows.length === 1 ? "entry" : "entries"}
          </span>
        </div>

        {/* Shared Quick-Add Row inside the same panel */}
        <form
          onSubmit={handleAddSubmit}
          style={{
            display: "flex",
            gap: "10px",
            alignItems: "flex-end",
            flexWrap: "wrap",
            padding: "12px",
            borderRadius: "10px",
            background: "rgba(15, 23, 42, 0.03)",
            border: "1px solid var(--border-subtle, rgba(148, 163, 184, 0.25))"
          }}
        >
          <div style={{ minWidth: "170px", flex: "0 0 auto" }}>
            <label className="form-label" style={LABEL_STYLE}>Entry Type</label>
            <select
              className="form-control form-control-sm"
              style={FIELD_STYLE}
              value={addType}
              onChange={e => setAddType(e.target.value)}
            >
              {TYPE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          {addType === "alias" && (
            <>
              <div style={{ flex: "1.3 1 220px", minWidth: "200px" }}>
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
              <div style={{ flex: "1 1 180px", minWidth: "160px" }}>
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
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                disabled={busy || !onAddItemAlias}
                style={{ height: "34px", whiteSpace: "nowrap" }}
              >
                <Plus size={14} /> Add Merge Name
              </button>
            </>
          )}

          {addType === "item" && (
            <>
              <div style={{ flex: "1.3 1 200px", minWidth: "180px" }}>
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
              <div style={{ flex: "1 1 160px", minWidth: "140px" }}>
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
              </div>
              <div style={{ width: "90px", flex: "0 0 auto" }}>
                <label className="form-label" style={LABEL_STYLE}>Unit</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  style={FIELD_STYLE}
                  value={itemForm.unit}
                  onChange={e => setItemForm(p => ({ ...p, unit: e.target.value }))}
                />
              </div>
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                disabled={busy || !onAddCustomItem}
                style={{ height: "34px", whiteSpace: "nowrap" }}
              >
                <Plus size={14} /> Add New Item
              </button>
            </>
          )}

          {addType === "party" && (
            <>
              <div style={{ flex: "1.4 1 190px", minWidth: "170px" }}>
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
              <div style={{ flex: "1 1 120px", minWidth: "110px" }}>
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
              <div style={{ flex: "1 1 110px", minWidth: "100px" }}>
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
              <div style={{ flex: "1 1 120px", minWidth: "110px" }}>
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
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                disabled={busy || !onAddCustomParty}
                style={{ height: "34px", whiteSpace: "nowrap" }}
              >
                <Plus size={14} /> Add New Party
              </button>
            </>
          )}
        </form>

        <datalist id="names-page-item-cats">
          {categoryOptions.map(c => <option key={c} value={c} />)}
        </datalist>

        {/* Unified Single Table */}
        <div style={{ overflowX: "auto" }}>
          <table className="table table-sm align-middle mb-0">
            <thead>
              <tr>
                <th style={{ width: "44px" }}>#</th>
                <th style={{ width: "130px" }}>Type</th>
                <th>Return Display / Name</th>
                <th>Mapped / Existing Name</th>
                <th>Details</th>
                <th>Status</th>
                <th style={{ textAlign: "right", width: "150px" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {unifiedRows.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", padding: "24px 12px", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                    No entries found. Add a merge/alias name, new item, or new party above.
                  </td>
                </tr>
              ) : (
                unifiedRows.map((row, idx) => {
                  const isEditing = editingKey === row.rowKey;

                  if (row.kind === "alias") {
                    const al = row.data;
                    return (
                      <tr key={row.rowKey}>
                        <td style={{ color: "var(--text-muted)" }}>{idx + 1}</td>
                        <td>
                          <span className="badge" style={{ background: "rgba(56, 189, 248, 0.14)", color: "#0284c7" }}>
                            Merge / Alias
                          </span>
                        </td>
                        <td style={{ fontWeight: 700, color: "var(--primary)" }}>
                          {isEditing ? (
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              style={FIELD_STYLE}
                              placeholder="Alias (e.g. Tarzan)"
                              value={editAliasForm.aliasName}
                              onChange={e => setEditAliasForm(p => ({ ...p, aliasName: e.target.value }))}
                            />
                          ) : (
                            al.displayName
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
                            <span>
                              <strong>{al.canonicalItemName}</strong>
                              <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginLeft: "6px" }}>
                                (Alias: {al.aliasName})
                              </span>
                            </span>
                          )}
                        </td>
                        <td>{al.category || "—"}</td>
                        <td>
                          <span className="badge" style={{ background: "rgba(16, 185, 129, 0.14)", color: "#10b981" }}>
                            Synced (Old + Current + Future)
                          </span>
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          {isEditing ? (
                            <div style={{ display: "inline-flex", gap: "6px" }}>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={busy}
                                onClick={async () => {
                                  const cleanAlias = extractAliasPart(editAliasForm.aliasName, editAliasForm.canonicalItemName);
                                  const ok = await runAction(
                                    () =>
                                      onUpdateItemAlias(al.id, {
                                        canonicalItemName: editAliasForm.canonicalItemName,
                                        aliasName: cleanAlias || editAliasForm.aliasName.trim()
                                      }),
                                    res => `Updated alias to "${res.alias?.displayName || editAliasForm.aliasName}".`
                                  );
                                  if (ok) setEditingKey(null);
                                }}
                              >
                                Save
                              </button>
                              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditingKey(null)}>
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
                                    setEditingKey(row.rowKey);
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
                  }

                  if (row.kind === "item") {
                    const ci = row.data;
                    const isPending = ci.status === "pending";
                    return (
                      <tr key={row.rowKey}>
                        <td style={{ color: "var(--text-muted)" }}>{idx + 1}</td>
                        <td>
                          <span className="badge" style={{ background: "rgba(139, 92, 246, 0.14)", color: "#7c3aed" }}>
                            New Item
                          </span>
                        </td>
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
                          {ci.mergedIntoItemName ? (
                            <span>→ <strong>{ci.mergedIntoItemName}</strong></span>
                          ) : (
                            <span style={{ color: "var(--text-muted)" }}>—</span>
                          )}
                        </td>
                        <td>
                          {isEditing ? (
                            <div style={{ display: "flex", gap: "6px" }}>
                              <input
                                type="text"
                                list="names-page-item-cats"
                                className="form-control form-control-sm"
                                style={{ ...FIELD_STYLE, minWidth: "110px" }}
                                value={editItemForm.category}
                                onChange={e => setEditItemForm(p => ({ ...p, category: e.target.value }))}
                              />
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                style={{ ...FIELD_STYLE, width: "70px" }}
                                value={editItemForm.unit}
                                onChange={e => setEditItemForm(p => ({ ...p, unit: e.target.value }))}
                              />
                            </div>
                          ) : (
                            `${ci.category || "General"} • ${ci.unit || "Pcs"} (${ci.usageCount || 0} rows / ${ci.totalQty || 0} qty)`
                          )}
                        </td>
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
                                      () =>
                                        onUpdateCustomItem(ci.id, {
                                          name: editItemForm.name.trim(),
                                          category: editItemForm.category.trim() || "General",
                                          unit: editItemForm.unit.trim() || "Pcs"
                                        }),
                                      `Updated item "${editItemForm.name.trim()}".`
                                    );
                                    if (ok) setEditingKey(null);
                                  }}
                                >
                                  Save
                                </button>
                                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditingKey(null)}>
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                onClick={() => {
                                  setEditingKey(row.rowKey);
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
                  }

                  const cp = row.data;
                  const isPending = cp.status === "pending";
                  return (
                    <tr key={row.rowKey}>
                      <td style={{ color: "var(--text-muted)" }}>{idx + 1}</td>
                      <td>
                        <span className="badge" style={{ background: "rgba(16, 185, 129, 0.14)", color: "#059669" }}>
                          New Party
                        </span>
                      </td>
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
                        {cp.mergedIntoPartyName ? (
                          <span>→ <strong>{cp.mergedIntoPartyName}</strong></span>
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>—</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <div style={{ display: "flex", gap: "6px" }}>
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              style={{ ...FIELD_STYLE, minWidth: "90px" }}
                              placeholder="City"
                              value={editPartyForm.city}
                              onChange={e => setEditPartyForm(p => ({ ...p, city: e.target.value }))}
                            />
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              style={{ ...FIELD_STYLE, minWidth: "80px" }}
                              placeholder="State"
                              value={editPartyForm.state}
                              onChange={e => setEditPartyForm(p => ({ ...p, state: e.target.value }))}
                            />
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              style={{ ...FIELD_STYLE, minWidth: "95px" }}
                              placeholder="Phone"
                              value={editPartyForm.phone}
                              onChange={e => setEditPartyForm(p => ({ ...p, phone: e.target.value }))}
                            />
                          </div>
                        ) : (
                          [cp.city, cp.state, cp.phone].filter(Boolean).join(" • ") || `${cp.usageCount || 0} batches`
                        )}
                      </td>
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
                                    () =>
                                      onUpdateCustomParty(cp.id, {
                                        name: editPartyForm.name.trim(),
                                        city: editPartyForm.city.trim(),
                                        state: editPartyForm.state.trim(),
                                        phone: editPartyForm.phone.trim()
                                      }),
                                    `Updated party "${editPartyForm.name.trim()}".`
                                  );
                                  if (ok) setEditingKey(null);
                                }}
                              >
                                Save
                              </button>
                              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditingKey(null)}>
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => {
                                setEditingKey(row.rowKey);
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
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
