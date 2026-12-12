import React, { useState, useMemo } from "react";
import {
  Plus, Save, Send, Trash2, Edit3, ChevronDown, ChevronRight,
  PackageCheck, Clock, Search, Download, CheckCircle2,
  AlertTriangle, Package, Layers, FileText, X, RefreshCw
} from "lucide-react";
import CustomSelect from "../CustomSelect";

function getTodayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getCurrentTimeStr() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function createEmptyHeader() {
  return {
    partyName: "",
    replacementNo: "",
    parcelQty: "",
    receiveDate: "",
    openDate: "",
    openTime: ""
  };
}

function createEmptyItemDraft() {
  return {
    itemName: "",
    category: "",
    qty: "",
    condition: "Fresh",
    remarks: ""
  };
}

export default function ReturnDepartmentView({
  masters,
  batches,
  loading,
  onRefresh,
  onSaveBatch,
  onFinalSubmitBatch,
  onDeleteBatch
}) {
  const [editingBatchId, setEditingBatchId] = useState(null);
  const [showForm, setShowForm] = useState(true);
  const [header, setHeader] = useState(createEmptyHeader);
  const [draftItems, setDraftItems] = useState([]);
  const [itemInput, setItemInput] = useState(createEmptyItemDraft);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const [statusTab, setStatusTab] = useState("all"); // all | draft | submitted | taken_in
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedBatchIds, setExpandedBatchIds] = useState({});
  const [confirmSubmitModal, setConfirmSubmitModal] = useState(null); // { mode: 'editor' | 'existing', batch?: object }

  const partyOptions = useMemo(() => {
    return (masters?.parties || []).map(p => ({
      value: p.name,
      label: p.name,
      sublabel: [p.city, p.state].filter(Boolean).join(", ") || undefined
    }));
  }, [masters?.parties]);

  const itemOptions = useMemo(() => {
    return (masters?.items || []).map(it => ({
      value: it.name,
      label: it.name,
      sublabel: it.category ? `Category: ${it.category}` : "FG Item"
    }));
  }, [masters?.items]);

  const categoryOptions = useMemo(() => {
    const cats = new Set(masters?.categories || []);
    for (const it of masters?.items || []) {
      if (it.category && it.category.toUpperCase() !== "GENERAL") {
        cats.add(it.category);
      }
    }
    return Array.from(cats)
      .sort((a, b) => a.localeCompare(b))
      .map(c => ({ value: c, label: c }));
  }, [masters?.categories, masters?.items]);

  const itemsLookup = useMemo(() => {
    const map = new Map();
    for (const it of masters?.items || []) {
      map.set(it.name.toLowerCase(), it);
    }
    return map;
  }, [masters?.items]);

  const stats = useMemo(() => {
    const all = batches || [];
    const drafts = all.filter(b => b.status === "draft");
    const submitted = all.filter(b => b.status === "submitted");
    const takenIn = all.filter(b => b.status === "taken_in");
    const totalFresh = all.reduce((s, b) => s + (Number(b.freshQty) || 0), 0);
    const totalDamage = all.reduce((s, b) => s + (Number(b.damageQty) || 0), 0);
    return {
      totalCount: all.length,
      draftCount: drafts.length,
      submittedCount: submitted.length,
      takenInCount: takenIn.length,
      totalFresh,
      totalDamage
    };
  }, [batches]);

  const editorTotals = useMemo(() => {
    const freshQty = draftItems
      .filter(i => i.condition === "Fresh")
      .reduce((s, i) => s + (Number(i.qty) || 0), 0);
    const damageQty = draftItems
      .filter(i => i.condition === "Damage")
      .reduce((s, i) => s + (Number(i.qty) || 0), 0);
    return {
      count: draftItems.length,
      freshQty,
      damageQty,
      totalQty: freshQty + damageQty
    };
  }, [draftItems]);

  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (batches || []).filter(b => {
      if (statusTab !== "all" && b.status !== statusTab) return false;
      if (!q) return true;
      const headerMatch =
        String(b.partyName || "").toLowerCase().includes(q) ||
        String(b.replacementNo || "").toLowerCase().includes(q) ||
        String(b.receiveDate || "").toLowerCase().includes(q);
      if (headerMatch) return true;
      return (b.items || []).some(
        it =>
          String(it.itemName || "").toLowerCase().includes(q) ||
          String(it.category || "").toLowerCase().includes(q) ||
          String(it.remarks || "").toLowerCase().includes(q)
      );
    });
  }, [batches, statusTab, searchQuery]);

  const resetForm = () => {
    setEditingBatchId(null);
    setHeader(createEmptyHeader());
    setDraftItems([]);
    setItemInput(createEmptyItemDraft());
    setFormError("");
  };

  const handleOpenDraftForEdit = (batch) => {
    setEditingBatchId(batch.id);
    setHeader({
      partyName: batch.partyName || "",
      replacementNo: batch.replacementNo || "",
      parcelQty: String(batch.parcelQty ?? "1"),
      receiveDate: batch.receiveDate || "",
      openDate: batch.openDate || "",
      openTime: batch.openTime || ""
    });
    setDraftItems(
      (batch.items || []).map(it => ({
        id: it.id,
        itemName: it.itemName,
        category: it.category || "General",
        qty: Number(it.qty) || 0,
        condition: it.condition || "Fresh",
        remarks: it.remarks || ""
      }))
    );
    setItemInput(createEmptyItemDraft());
    setFormError("");
    setFormSuccess("");
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSelectItemName = (name) => {
    const matched = itemsLookup.get(String(name || "").trim().toLowerCase());
    setItemInput(prev => ({
      ...prev,
      itemName: matched ? matched.name : name,
      category: matched ? (matched.category || "") : ""
    }));
  };

  const handleAddItemRow = () => {
    setFormError("");
    if (!itemInput.itemName) {
      setFormError("Select an FG Item Name from the database list.");
      return;
    }
    const matched = itemsLookup.get(itemInput.itemName.trim().toLowerCase());
    if (!matched) {
      setFormError("Selected Item Name must be an FG item from the existing database.");
      return;
    }
    const resolvedCategory = String(itemInput.category || matched.category || "").trim();
    if (!resolvedCategory) {
      setFormError("Select a Category for this item.");
      return;
    }
    const qtyNum = Number(itemInput.qty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setFormError("Item Qty must be greater than 0.");
      return;
    }
    const newRow = {
      id: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      itemName: matched.name,
      category: resolvedCategory,
      qty: qtyNum,
      condition: itemInput.condition === "Damage" ? "Damage" : "Fresh",
      remarks: String(itemInput.remarks || "").trim()
    };
    setDraftItems(prev => [...prev, newRow]);
    setItemInput(createEmptyItemDraft());
  };

  const handleUpdateDraftItemField = (index, field, val) => {
    setDraftItems(prev =>
      prev.map((row, i) => (i === index ? { ...row, [field]: val } : row))
    );
  };

  const handleRemoveDraftItem = (index) => {
    setDraftItems(prev => prev.filter((_, i) => i !== index));
  };

  const validateHeader = () => {
    if (!header.partyName) return "Party Name is required (select from existing database).";
    if (!String(header.replacementNo || "").trim()) return "Replacement No is required.";
    const pQty = Number(header.parcelQty);
    if (!Number.isFinite(pQty) || pQty <= 0) return "Parcel / Carton Qty must be greater than 0.";
    if (!header.receiveDate) return "Receive Date is required.";
    return null;
  };

  const handleSave = async (actionMode) => {
    setFormError("");
    setFormSuccess("");
    const headerErr = validateHeader();
    if (headerErr) {
      setFormError(headerErr);
      return;
    }

    // If the user filled itemInput but didn't click "+ Add Item", auto-include it if valid
    let itemsToSave = [...draftItems];
    if (itemInput.itemName && Number(itemInput.qty) > 0) {
      const matched = itemsLookup.get(itemInput.itemName.trim().toLowerCase());
      if (matched) {
        const resolvedCat = String(itemInput.category || matched.category || "").trim();
        if (!resolvedCat) {
          setFormError(`Select a Category for "${matched.name}".`);
          return;
        }
        itemsToSave.push({
          id: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          itemName: matched.name,
          category: resolvedCat,
          qty: Number(itemInput.qty),
          condition: itemInput.condition === "Damage" ? "Damage" : "Fresh",
          remarks: String(itemInput.remarks || "").trim()
        });
      }
    }

    if (actionMode === "submit" && itemsToSave.length === 0) {
      setFormError("Add at least one opened item before Final Submit to Rejection Store.");
      return;
    }

    setIsSaving(true);
    try {
      const res = await onSaveBatch({
        id: editingBatchId,
        action: actionMode,
        payload: {
          partyName: header.partyName,
          replacementNo: header.replacementNo.trim(),
          parcelQty: Number(header.parcelQty),
          receiveDate: header.receiveDate,
          openDate: header.openDate,
          openTime: header.openTime,
          items: itemsToSave.map(r => ({
            id: String(r.id || "").startsWith("tmp-") ? undefined : r.id,
            itemName: r.itemName,
            category: r.category,
            qty: Number(r.qty),
            condition: r.condition,
            remarks: r.remarks
          }))
        }
      });
      if (!res.success) {
        setFormError(res.error || "Failed to save entry.");
        return;
      }
      if (actionMode === "submit") {
        setFormSuccess(`Replacement #${header.replacementNo} final submitted and sent to Rejection Store!`);
        resetForm();
      } else {
        setFormSuccess(
          editingBatchId
            ? `Draft updated for Replacement #${header.replacementNo}. You can add more items anytime.`
            : `Saved as Draft for Replacement #${header.replacementNo}. Reopen anytime to add more items or Final Submit.`
        );
        // Keep editing the saved draft so they see persisted IDs and can keep adding items or reset
        if (res.batch) {
          setEditingBatchId(res.batch.id);
          setDraftItems(
            (res.batch.items || []).map(it => ({
              id: it.id,
              itemName: it.itemName,
              category: it.category,
              qty: Number(it.qty),
              condition: it.condition,
              remarks: it.remarks || ""
            }))
          );
          setItemInput(createEmptyItemDraft());
        }
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmSubmitModal = async () => {
    if (!confirmSubmitModal) return;
    if (confirmSubmitModal.mode === "editor") {
      setConfirmSubmitModal(null);
      await handleSave("submit");
    } else if (confirmSubmitModal.mode === "existing" && confirmSubmitModal.batch) {
      const target = confirmSubmitModal.batch;
      setConfirmSubmitModal(null);
      setIsSaving(true);
      try {
        const res = await onFinalSubmitBatch(target.id);
        if (!res.success) {
          setFormError(res.error || "Final submit failed.");
        } else {
          setFormSuccess(`Replacement #${target.replacementNo} final submitted and sent to Rejection Store!`);
          if (editingBatchId === target.id) resetForm();
        }
      } finally {
        setIsSaving(false);
      }
    }
  };

  const handleExportExcel = () => {
    if (!window.XLSX) return;
    const rows = [];
    for (const b of filteredBatches) {
      if ((b.items || []).length === 0) {
        rows.push({
          "Replacement No": b.replacementNo,
          "Party Name": b.partyName,
          "Parcel / Carton Qty": b.parcelQty,
          "Receive Date": b.receiveDate,
          "Open Date": b.openDate || "",
          "Time": b.openTime || "",
          "Status": b.status === "taken_in" ? "Taken In by Store" : b.status === "submitted" ? "Final Submitted" : "Draft",
          "Item Name": "-",
          "Category": "-",
          "Item Qty": 0,
          "Condition": "-",
          "Remarks": ""
        });
      } else {
        for (const it of b.items) {
          rows.push({
            "Replacement No": b.replacementNo,
            "Party Name": b.partyName,
            "Parcel / Carton Qty": b.parcelQty,
            "Receive Date": b.receiveDate,
            "Open Date": b.openDate || "",
            "Time": b.openTime || "",
            "Status": b.status === "taken_in" ? "Taken In by Store" : b.status === "submitted" ? "Final Submitted" : "Draft",
            "Item Name": it.itemName,
            "Category": it.category,
            "Item Qty": it.qty,
            "Condition": it.condition,
            "Remarks": it.remarks || ""
          });
        }
      }
    }
    const ws = window.XLSX.utils.json_to_sheet(rows);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, "Return_Entries");
    window.XLSX.writeFile(wb, `Return_Department_Report_${getTodayDateStr()}.xlsx`);
  };

  const toggleExpand = (id) => {
    setExpandedBatchIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* KPI Summary Bar */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "14px" }}>
        <div
          className="metric-card glow-blue-card"
          onClick={() => setStatusTab("draft")}
          style={{ border: "1px solid rgba(245, 158, 11, 0.35)" }}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Drafts (In Progress)</div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#f59e0b" }}>{stats.draftCount}</div>
          </div>
          <Edit3 size={26} style={{ color: "#f59e0b", opacity: 0.85 }} />
        </div>

        <div
          className="metric-card glow-cyan-card"
          onClick={() => setStatusTab("submitted")}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Sent to Store (Pending)</div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#38bdf8" }}>{stats.submittedCount}</div>
          </div>
          <Send size={26} style={{ color: "#38bdf8", opacity: 0.85 }} />
        </div>

        <div
          className="metric-card glow-teal-card"
          onClick={() => setStatusTab("taken_in")}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Taken In by Store</div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#10b981" }}>{stats.takenInCount}</div>
          </div>
          <CheckCircle2 size={26} style={{ color: "#10b981", opacity: 0.85 }} />
        </div>

        <div
          className="metric-card glow-purple-card"
          onClick={() => setStatusTab("all")}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Checked Qty (Fresh / Damage)</div>
            <div style={{ fontSize: "1.2rem", fontWeight: 800, display: "flex", gap: "10px", alignItems: "baseline", marginTop: "4px" }}>
              <span style={{ color: "#10b981" }}>{stats.totalFresh} Fresh</span>
              <span style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>/</span>
              <span style={{ color: "#ef4444" }}>{stats.totalDamage} Dmg</span>
            </div>
          </div>
          <Layers size={26} style={{ color: "#8b5cf6", opacity: 0.85 }} />
        </div>
      </div>

      {/* Entry / Draft Form Panel */}
      <div className="glass-panel" style={{ padding: "22px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: showForm ? "18px" : 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Package size={22} style={{ color: "var(--primary)" }} />
            <div>
              <h3 style={{ margin: 0, fontSize: "1.15rem" }}>
                {editingBatchId ? "Edit Draft — Add More Items / Final Submit" : "Receive & Open Return Parcel"}
              </h3>
              <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                Party Name &amp; FG Item Name are loaded strictly from existing database ({partyOptions.length} parties, {itemOptions.length} FG items)
              </span>
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            {editingBatchId && (
              <button type="button" className="btn btn-sm btn-secondary" onClick={resetForm}>
                <Plus size={14} /> New Receipt
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => setShowForm(s => !s)}
            >
              {showForm ? "Collapse Form" : "Open Entry Form"}
            </button>
          </div>
        </div>

        {formError && (
          <div className="alert-strip alert-danger" style={{ marginBottom: "14px" }}>
            <AlertTriangle size={16} />
            <span>{formError}</span>
          </div>
        )}
        {formSuccess && (
          <div
            className="alert-strip"
            style={{
              marginBottom: "14px",
              background: "rgba(16, 185, 129, 0.12)",
              border: "1px solid rgba(16, 185, 129, 0.35)",
              color: "#10b981"
            }}
          >
            <CheckCircle2 size={16} />
            <span>{formSuccess}</span>
          </div>
        )}

        {showForm && (
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            {/* Parcel Header Fields */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "14px" }}>
              <div style={{ gridColumn: "span 2", minWidth: "240px" }}>
                <label className="form-label">Party Name (Existing DB Only) *</label>
                <CustomSelect
                  value={header.partyName}
                  onChange={val => setHeader(prev => ({ ...prev, partyName: val }))}
                  options={partyOptions}
                  placeholder={partyOptions.length ? "Search & select Party Name..." : "No parties found in DB"}
                  searchable={true}
                  clearable={true}
                  portal={true}
                  displayCustomValue={false}
                />
              </div>

              <div>
                <label className="form-label">Replacement No *</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="e.g. REP-2026-001"
                  value={header.replacementNo}
                  onChange={e => setHeader(prev => ({ ...prev, replacementNo: e.target.value }))}
                />
              </div>

              <div>
                <label className="form-label">Parcel / Carton Qty *</label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  className="form-control"
                  placeholder="e.g. 5"
                  value={header.parcelQty}
                  onChange={e => setHeader(prev => ({ ...prev, parcelQty: e.target.value }))}
                />
              </div>

              <div>
                <label className="form-label">Receive Date *</label>
                <input
                  type="date"
                  className="form-control"
                  value={header.receiveDate}
                  onChange={e => setHeader(prev => ({ ...prev, receiveDate: e.target.value }))}
                />
              </div>

              <div>
                <label className="form-label">Open Date</label>
                <input
                  type="date"
                  className="form-control"
                  value={header.openDate}
                  onChange={e => setHeader(prev => ({ ...prev, openDate: e.target.value }))}
                />
              </div>

              <div>
                <label className="form-label">Time</label>
                <div style={{ display: "flex", gap: "6px" }}>
                  <input
                    type="time"
                    className="form-control"
                    value={header.openTime}
                    onChange={e => setHeader(prev => ({ ...prev, openTime: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    title="Set current time"
                    onClick={() => setHeader(prev => ({ ...prev, openTime: getCurrentTimeStr() }))}
                  >
                    <Clock size={14} />
                  </button>
                </div>
              </div>
            </div>

            {/* Opened Items Builder */}
            <div
              style={{
                padding: "16px",
                borderRadius: "12px",
                background: "rgba(56, 189, 248, 0.04)",
                border: "1px solid var(--border-glass)"
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
                <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--primary)" }}>
                  Add Opened / Checked Items
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                  Save partial items as <strong>Draft</strong> anytime, then reopen to add more before <strong>Final Submit</strong>.
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "2fr 1.1fr 0.8fr 1.1fr 1.5fr auto", gap: "10px", alignItems: "end" }} className="return-item-builder-grid">
                <div>
                  <label className="form-label">FG Item Name (Existing DB Only) *</label>
                  <CustomSelect
                    value={itemInput.itemName}
                    onChange={handleSelectItemName}
                    options={itemOptions}
                    placeholder={itemOptions.length ? "Search & select FG Item..." : "No FG items in DB"}
                    searchable={true}
                    clearable={true}
                    portal={true}
                    displayCustomValue={false}
                  />
                </div>

                <div>
                  <label className="form-label">Category *</label>
                  <CustomSelect
                    value={itemInput.category}
                    onChange={val => setItemInput(prev => ({ ...prev, category: val }))}
                    options={categoryOptions}
                    placeholder={categoryOptions.length ? "Select Category..." : "No categories in DB"}
                    searchable={true}
                    clearable={true}
                    portal={true}
                    displayCustomValue={true}
                  />
                </div>

                <div>
                  <label className="form-label">Qty *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    className="form-control"
                    placeholder="Qty"
                    value={itemInput.qty}
                    onChange={e => setItemInput(prev => ({ ...prev, qty: e.target.value }))}
                  />
                </div>

                <div>
                  <label className="form-label">Item Condition *</label>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      type="button"
                      onClick={() => setItemInput(prev => ({ ...prev, condition: "Fresh" }))}
                      className="btn btn-sm"
                      style={{
                        flex: 1,
                        justifyContent: "center",
                        background: itemInput.condition === "Fresh" ? "rgba(16, 185, 129, 0.22)" : "rgba(255,255,255,0.04)",
                        border: itemInput.condition === "Fresh" ? "1px solid #10b981" : "1px solid var(--border-glass)",
                        color: itemInput.condition === "Fresh" ? "#10b981" : "var(--text-muted)",
                        fontWeight: 700
                      }}
                    >
                      Fresh
                    </button>
                    <button
                      type="button"
                      onClick={() => setItemInput(prev => ({ ...prev, condition: "Damage" }))}
                      className="btn btn-sm"
                      style={{
                        flex: 1,
                        justifyContent: "center",
                        background: itemInput.condition === "Damage" ? "rgba(239, 68, 68, 0.22)" : "rgba(255,255,255,0.04)",
                        border: itemInput.condition === "Damage" ? "1px solid #ef4444" : "1px solid var(--border-glass)",
                        color: itemInput.condition === "Damage" ? "#ef4444" : "var(--text-muted)",
                        fontWeight: 700
                      }}
                    >
                      Damage
                    </button>
                  </div>
                </div>

                <div>
                  <label className="form-label">Remarks</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Optional notes..."
                    value={itemInput.remarks}
                    onChange={e => setItemInput(prev => ({ ...prev, remarks: e.target.value }))}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddItemRow();
                      }
                    }}
                  />
                </div>

                <div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleAddItemRow}
                    style={{ height: "40px", whiteSpace: "nowrap" }}
                  >
                    <Plus size={16} /> Add Item
                  </button>
                </div>
              </div>

              {/* Current Draft Items Table */}
              {draftItems.length > 0 && (
                <div style={{ marginTop: "16px", overflowX: "auto" }}>
                  <table className="table table-sm align-middle" style={{ marginBottom: 0 }}>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Item Name</th>
                        <th>Category</th>
                        <th style={{ width: "110px" }}>Qty</th>
                        <th style={{ width: "165px" }}>Condition</th>
                        <th>Remarks</th>
                        <th style={{ width: "60px", textAlign: "center" }}>Remove</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draftItems.map((row, idx) => (
                        <tr key={row.id || idx}>
                          <td>{idx + 1}</td>
                          <td style={{ fontWeight: 600 }}>{row.itemName}</td>
                          <td>
                            <span className="badge" style={{ background: "rgba(129, 140, 248, 0.15)", color: "#a5b4fc" }}>
                              {row.category || "General"}
                            </span>
                          </td>
                          <td>
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              className="form-control form-control-sm"
                              value={row.qty}
                              onChange={e => handleUpdateDraftItemField(idx, "qty", e.target.value)}
                            />
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "4px" }}>
                              {["Fresh", "Damage"].map(cond => (
                                <button
                                  key={cond}
                                  type="button"
                                  onClick={() => handleUpdateDraftItemField(idx, "condition", cond)}
                                  className="btn btn-sm"
                                  style={{
                                    padding: "3px 8px",
                                    fontSize: "0.75rem",
                                    fontWeight: 700,
                                    background: row.condition === cond
                                      ? (cond === "Fresh" ? "rgba(16, 185, 129, 0.2)" : "rgba(239, 68, 68, 0.2)")
                                      : "transparent",
                                    border: row.condition === cond
                                      ? (cond === "Fresh" ? "1px solid #10b981" : "1px solid #ef4444")
                                      : "1px solid var(--border-glass)",
                                    color: row.condition === cond
                                      ? (cond === "Fresh" ? "#10b981" : "#ef4444")
                                      : "var(--text-muted)"
                                  }}
                                >
                                  {cond}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td>
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              value={row.remarks || ""}
                              placeholder="Remarks"
                              onChange={e => handleUpdateDraftItemField(idx, "remarks", e.target.value)}
                            />
                          </td>
                          <td style={{ textAlign: "center" }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => handleRemoveDraftItem(idx)}
                              title="Remove item"
                              style={{ color: "#ef4444", padding: "4px 8px" }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Live Draft Footer & Actions */}
              <div
                style={{
                  marginTop: "16px",
                  paddingTop: "14px",
                  borderTop: "1px solid var(--border-glass)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "12px"
                }}
              >
                <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", fontSize: "0.86rem" }}>
                  <span><strong>Items:</strong> {editorTotals.count}</span>
                  <span><strong>Total Qty:</strong> {editorTotals.totalQty}</span>
                  <span style={{ color: "#10b981", fontWeight: 700 }}>Fresh: {editorTotals.freshQty}</span>
                  <span style={{ color: "#ef4444", fontWeight: 700 }}>Damage: {editorTotals.damageQty}</span>
                </div>

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  {editingBatchId && (
                    <button type="button" className="btn btn-secondary" onClick={resetForm} disabled={isSaving}>
                      <X size={16} /> Cancel Edit
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={isSaving}
                    onClick={() => handleSave("draft")}
                    style={{
                      borderColor: "rgba(245, 158, 11, 0.5)",
                      color: "#fbbf24",
                      fontWeight: 700
                    }}
                  >
                    <Save size={16} /> {editingBatchId ? "Update Draft" : "Save as Draft (Partial)"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isSaving}
                    onClick={() => {
                      const err = validateHeader();
                      if (err) {
                        setFormError(err);
                        return;
                      }
                      const totalCount = draftItems.length + (itemInput.itemName && Number(itemInput.qty) > 0 ? 1 : 0);
                      if (totalCount === 0) {
                        setFormError("Add at least one opened item before Final Submit to Rejection Store.");
                        return;
                      }
                      setFormError("");
                      setConfirmSubmitModal({ mode: "editor" });
                    }}
                    style={{ fontWeight: 700 }}
                  >
                    <Send size={16} /> Final Submit to Store
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Received / Draft / Submitted List */}
      <div className="glass-panel" style={{ padding: "22px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "16px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {[
              { key: "all", label: `All (${stats.totalCount})` },
              { key: "draft", label: `Drafts (${stats.draftCount})` },
              { key: "submitted", label: `Sent to Store (${stats.submittedCount})` },
              { key: "taken_in", label: `Taken In (${stats.takenInCount})` }
            ].map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusTab(tab.key)}
                className={`btn btn-sm ${statusTab === tab.key ? "btn-primary" : "btn-secondary"}`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ position: "relative" }}>
              <Search size={15} style={{ position: "absolute", left: "11px", top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Search party, replacement no, item..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{ paddingLeft: "34px", minWidth: "250px" }}
              />
            </div>
            <button type="button" className="btn btn-sm btn-secondary" onClick={handleExportExcel} disabled={filteredBatches.length === 0}>
              <Download size={14} /> Export Excel
            </button>
            <button type="button" className="btn btn-sm btn-secondary" onClick={onRefresh} disabled={loading}>
              <RefreshCw size={14} className={loading ? "spin-animation" : ""} />
            </button>
          </div>
        </div>

        {filteredBatches.length === 0 ? (
          <div style={{ textAlign: "center", padding: "36px 16px", color: "var(--text-muted)" }}>
            <FileText size={32} style={{ opacity: 0.4, marginBottom: "8px" }} />
            <div>No return entries found in this view.</div>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table align-middle" style={{ marginBottom: 0 }}>
              <thead>
                <tr>
                  <th style={{ width: "36px" }}></th>
                  <th>Replacement No</th>
                  <th>Party Name</th>
                  <th>Parcel Qty</th>
                  <th>Receive Date</th>
                  <th>Open Date & Time</th>
                  <th>Items / Qty</th>
                  <th>Fresh / Damage</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredBatches.map(b => {
                  const isExpanded = !!expandedBatchIds[b.id];
                  const isDraft = b.status === "draft";
                  const isSubmitted = b.status === "submitted";
                  return (
                    <React.Fragment key={b.id}>
                      <tr>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            style={{ padding: "3px 6px" }}
                            onClick={() => toggleExpand(b.id)}
                          >
                            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        </td>
                        <td style={{ fontWeight: 700, color: "var(--primary)" }}>{b.replacementNo}</td>
                        <td style={{ fontWeight: 600 }}>{b.partyName}</td>
                        <td>{b.parcelQty}</td>
                        <td>{b.receiveDate}</td>
                        <td>
                          <div>{b.openDate || "—"}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{b.openTime || ""}</div>
                        </td>
                        <td>
                          <strong>{b.totalItemsCount}</strong> items ({b.totalQty} qty)
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            <span className="badge" style={{ background: "rgba(16, 185, 129, 0.16)", color: "#10b981" }}>
                              Fresh: {b.freshQty}
                            </span>
                            <span className="badge" style={{ background: "rgba(239, 68, 68, 0.16)", color: "#ef4444" }}>
                              Damage: {b.damageQty}
                            </span>
                          </div>
                        </td>
                        <td>
                          {isDraft && (
                            <span className="badge" style={{ background: "rgba(245, 158, 11, 0.18)", color: "#fbbf24" }}>
                              Draft (Editable)
                            </span>
                          )}
                          {isSubmitted && (
                            <span className="badge" style={{ background: "rgba(56, 189, 248, 0.18)", color: "#38bdf8" }}>
                              Sent to Store (Pending Take-In)
                            </span>
                          )}
                          {b.status === "taken_in" && (
                            <div>
                              <span className="badge" style={{ background: "rgba(16, 185, 129, 0.18)", color: "#10b981" }}>
                                Taken In by Store
                              </span>
                              {b.takenInAt && (
                                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "2px" }}>
                                  {new Date(b.takenInAt).toLocaleString()}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "inline-flex", gap: "6px" }}>
                            {isDraft && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-secondary"
                                  onClick={() => handleOpenDraftForEdit(b)}
                                  title="Open draft and add more items"
                                >
                                  <Edit3 size={13} /> Open / Add Items
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  disabled={b.totalItemsCount === 0}
                                  onClick={() => setConfirmSubmitModal({ mode: "existing", batch: b })}
                                  title={b.totalItemsCount === 0 ? "Add at least 1 item first" : "Final Submit to Store"}
                                >
                                  <Send size={13} /> Final Submit
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-secondary"
                                  style={{ color: "#ef4444" }}
                                  onClick={async () => {
                                    if (window.confirm(`Delete draft for Replacement #${b.replacementNo}?`)) {
                                      await onDeleteBatch(b.id);
                                      if (editingBatchId === b.id) resetForm();
                                    }
                                  }}
                                  title="Delete Draft"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                            {!isDraft && (
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                onClick={() => toggleExpand(b.id)}
                              >
                                {isExpanded ? "Hide Items" : "View Items"}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={10} style={{ background: "rgba(15, 23, 42, 0.45)", padding: "12px 18px" }}>
                            {(b.items || []).length === 0 ? (
                              <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                                No items added yet in this draft. Click "Open / Add Items" to add opened items.
                              </div>
                            ) : (
                              <table className="table table-sm mb-0">
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>Item Name</th>
                                    <th>Category</th>
                                    <th>Qty</th>
                                    <th>Condition</th>
                                    <th>Remarks</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {b.items.map((it, idx) => (
                                    <tr key={it.id || idx}>
                                      <td>{idx + 1}</td>
                                      <td style={{ fontWeight: 600 }}>{it.itemName}</td>
                                      <td>{it.category}</td>
                                      <td style={{ fontWeight: 700 }}>{it.qty}</td>
                                      <td>
                                        <span
                                          className="badge"
                                          style={{
                                            background: it.condition === "Fresh" ? "rgba(16, 185, 129, 0.18)" : "rgba(239, 68, 68, 0.18)",
                                            color: it.condition === "Fresh" ? "#10b981" : "#ef4444"
                                          }}
                                        >
                                          {it.condition}
                                        </span>
                                      </td>
                                      <td>{it.remarks || "—"}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                            {b.storeRemarks && (
                              <div style={{ marginTop: "8px", fontSize: "0.82rem", color: "#10b981" }}>
                                <strong>Store Remarks:</strong> {b.storeRemarks}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirmation Modal for Final Submit */}
      {confirmSubmitModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.68)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "16px"
          }}
          onClick={() => setConfirmSubmitModal(null)}
        >
          <div className="glass-panel" style={{ maxWidth: "460px", width: "100%", padding: "24px" }} onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "12px" }}>
              <PackageCheck size={24} style={{ color: "var(--primary)" }} />
              <h4 style={{ margin: 0 }}>Confirm Final Submit to Rejection Store</h4>
            </div>
            <p style={{ fontSize: "0.9rem", color: "var(--text-muted)" }}>
              Once Final Submitted, this entry will be locked from editing and sent directly to Rejection Department / Store for Take-In.
            </p>
            {confirmSubmitModal.mode === "existing" && confirmSubmitModal.batch && (
              <div style={{ padding: "12px", borderRadius: "10px", background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-glass)", fontSize: "0.86rem", marginBottom: "16px" }}>
                <div><strong>Replacement No:</strong> {confirmSubmitModal.batch.replacementNo}</div>
                <div><strong>Party:</strong> {confirmSubmitModal.batch.partyName}</div>
                <div><strong>Items:</strong> {confirmSubmitModal.batch.totalItemsCount} ({confirmSubmitModal.batch.freshQty} Fresh, {confirmSubmitModal.batch.damageQty} Damage)</div>
              </div>
            )}
            {confirmSubmitModal.mode === "editor" && (
              <div style={{ padding: "12px", borderRadius: "10px", background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-glass)", fontSize: "0.86rem", marginBottom: "16px" }}>
                <div><strong>Replacement No:</strong> {header.replacementNo}</div>
                <div><strong>Party:</strong> {header.partyName}</div>
                <div><strong>Items:</strong> {editorTotals.count + (itemInput.itemName && Number(itemInput.qty) > 0 ? 1 : 0)}</div>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmSubmitModal(null)}>
                Keep as Draft
              </button>
              <button type="button" className="btn btn-primary" onClick={handleConfirmSubmitModal}>
                <Send size={15} /> Confirm & Send to Store
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
