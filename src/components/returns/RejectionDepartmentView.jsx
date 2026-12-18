import React, { useState, useMemo } from "react";
import {
  CheckCircle2, Clock, PackageCheck, Search, Download, ChevronDown,
  ChevronRight, Layers, RefreshCw, AlertTriangle, Eye, X, FileText, FileDown, Save, Edit3
} from "lucide-react";
import CustomSelect from "../CustomSelect";
import { downloadReturnBatchPdf, downloadReturnDetailPdf } from "./returnPdfExport";

function parseOwVal(rawOwQty, rawLegacyOw) {
  const target = rawOwQty !== undefined && rawOwQty !== null && rawOwQty !== "" ? rawOwQty : rawLegacyOw;
  if (target === undefined || target === null || target === "") return 0;
  const str = String(target).trim().toLowerCase();
  if (str === "yes" || str === "no" || str === "true" || str === "false") return 0;
  const n = Number(str);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function calcRplc(qtyReceived, owQty) {
  return Math.max(0, (Number(qtyReceived) || 0) - (Number(owQty) || 0));
}

function getTodayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function RejectionDepartmentView({
  masters,
  batches,
  isSuperAdmin = false,
  loading,
  onRefresh,
  onTakeInBatch,
  onStoreEditBatch,
  onAdminEditBatch
}) {
  const [activeTab, setActiveTab] = useState("pending"); // pending | taken_in | summary
  const [searchQuery, setSearchQuery] = useState("");
  const [owFilter, setOwFilter] = useState("all"); // all | has_ow | no_ow
  const [expandedIds, setExpandedIds] = useState({});
  const [inspectBatch, setInspectBatch] = useState(null);
  const [editableItems, setEditableItems] = useState([]);
  const [storeRemarks, setStoreRemarks] = useState("");
  const [modalError, setModalError] = useState("");
  const [submittingTakeIn, setSubmittingTakeIn] = useState(false);
  const [savingStoreEdits, setSavingStoreEdits] = useState(false);
  const [actionMsg, setActionMsg] = useState(null);

  const itemsLookup = useMemo(() => {
    const map = new Map();
    for (const it of masters?.items || []) {
      map.set(it.name.toLowerCase(), it);
    }
    return map;
  }, [masters?.items]);

  const aliasLookup = useMemo(() => {
    const map = new Map();
    for (const al of masters?.aliases || []) {
      const disp = al.displayName || (al.aliasName ? `${al.aliasName}/${al.canonicalItemName}` : al.canonicalItemName);
      if (disp) map.set(disp.toLowerCase(), { ...al, displayName: disp });
    }
    return map;
  }, [masters?.aliases]);

  const itemOptions = useMemo(() => {
    const canonicalWithAliasSet = new Set(
      (masters?.aliases || [])
        .map(al => String(al.canonicalItemName || "").trim().toLowerCase())
        .filter(Boolean)
    );
    const aliasOpts = (masters?.aliases || []).map(al => {
      const disp = al.displayName || (al.aliasName ? `${al.aliasName}/${al.canonicalItemName}` : al.canonicalItemName);
      return {
        value: disp,
        label: disp,
        sublabel: `Return Alias → ${al.canonicalItemName}${al.category ? ` • ${al.category}` : ""}`
      };
    });
    const baseOpts = (masters?.items || [])
      .filter(it => !canonicalWithAliasSet.has(String(it.name || "").trim().toLowerCase()))
      .map(it => ({
        value: it.name,
        label: it.isCustomPending ? `${it.name} (New)` : it.name,
        sublabel: it.isCustomPending
          ? `New Item • Pending Admin Merge${it.category ? ` • ${it.category}` : ""}`
          : it.category
          ? `Category: ${it.category}`
          : "FG Item"
      }));
    return [...aliasOpts, ...baseOpts];
  }, [masters?.items, masters?.aliases]);

  const pendingBatches = useMemo(() => (batches || []).filter(b => b.status === "submitted"), [batches]);
  const takenInBatches = useMemo(() => (batches || []).filter(b => b.status === "taken_in"), [batches]);

  const stats = useMemo(() => {
    const pendingQty = pendingBatches.reduce((s, b) => s + (Number(b.totalQtyReceived ?? b.totalQty) || 0), 0);
    const takenInQty = takenInBatches.reduce((s, b) => s + (Number(b.totalQtyReceived ?? b.totalQty) || 0), 0);
    const owTakenIn = takenInBatches.reduce((s, b) => s + (Number(b.totalOwQty) || 0), 0);
    const rplcTakenIn = takenInBatches.reduce(
      (s, b) => s + (b.totalRplcQty !== undefined ? Number(b.totalRplcQty) || 0 : calcRplc(b.totalQtyReceived ?? b.totalQty, b.totalOwQty)),
      0
    );
    return {
      pendingCount: pendingBatches.length,
      pendingQty,
      takenInCount: takenInBatches.length,
      takenInQty,
      owTakenIn,
      rplcTakenIn
    };
  }, [pendingBatches, takenInBatches]);

  const displayedBatches = useMemo(() => {
    const source = activeTab === "pending" ? pendingBatches : takenInBatches;
    const q = searchQuery.trim().toLowerCase();
    return source.filter(b => {
      if (owFilter !== "all") {
        const hasOw = (b.items || []).some(it => parseOwVal(it.owQty, it.ow) > 0);
        if (owFilter === "has_ow" && !hasOw) return false;
        if (owFilter === "no_ow" && hasOw) return false;
      }
      if (!q) return true;
      const headerMatch =
        String(b.partyName || "").toLowerCase().includes(q) ||
        String(b.replacementNo || "").toLowerCase().includes(q) ||
        String(b.receiveDate || "").toLowerCase().includes(q);
      if (headerMatch) return true;
      return (b.items || []).some(
        it =>
          String(it.displayItemName || it.itemName || "").toLowerCase().includes(q) ||
          String(it.itemName || "").toLowerCase().includes(q) ||
          String(it.category || "").toLowerCase().includes(q) ||
          String(it.remarks || "").toLowerCase().includes(q)
      );
    });
  }, [activeTab, pendingBatches, takenInBatches, searchQuery, owFilter]);

  const itemWiseSummary = useMemo(() => {
    const map = new Map();
    const q = searchQuery.trim().toLowerCase();
    for (const b of takenInBatches) {
      for (const it of b.items || []) {
        const owNum = parseOwVal(it.owQty, it.ow);
        if (owFilter === "has_ow" && owNum <= 0) continue;
        if (owFilter === "no_ow" && owNum > 0) continue;
        const dispName = it.displayItemName || it.itemName;
        if (
          q &&
          !String(dispName || "").toLowerCase().includes(q) &&
          !String(it.itemName || "").toLowerCase().includes(q) &&
          !String(it.category || "").toLowerCase().includes(q) &&
          !String(b.partyName || "").toLowerCase().includes(q)
        ) {
          continue;
        }
        const key = `${dispName}__${it.category || "General"}`;
        if (!map.has(key)) {
          map.set(key, {
            itemName: dispName,
            canonicalItemName: it.itemName,
            category: it.category || "General",
            customerQty: 0,
            qtyReceived: 0,
            owQty: 0,
            rplcQty: 0,
            totalQty: 0,
            lotsCount: 0,
            batchIds: new Set()
          });
        }
        const entry = map.get(key);
        const qty = Number(it.qtyReceived ?? it.qty) || 0;
        const custQty = Number(it.customerQty) || 0;
        entry.customerQty += custQty;
        entry.qtyReceived += qty;
        entry.owQty += owNum;
        entry.rplcQty += calcRplc(qty, owNum);
        entry.totalQty += qty;
        entry.batchIds.add(b.id);
        entry.lotsCount = entry.batchIds.size;
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalQty - a.totalQty);
  }, [takenInBatches, searchQuery, owFilter]);

  const handleOpenInspect = (batch) => {
    setInspectBatch(batch);
    setEditableItems(
      (batch.items || []).map(it => {
        const owNum = parseOwVal(it.owQty, it.ow);
        return {
          id: it.id,
          itemName: it.displayItemName || it.itemName || "",
          canonicalItemName: it.itemName || "",
          aliasName: it.aliasName || "",
          displayItemName: it.displayItemName || it.itemName || "",
          category: it.category || "",
          customerQty: it.customerQty === null || it.customerQty === undefined || it.customerQty === "" ? "" : String(it.customerQty),
          qty: String(it.qtyReceived ?? it.qty ?? ""),
          owQty: owNum > 0 ? String(owNum) : "",
          remarks: it.remarks || ""
        };
      })
    );
    setStoreRemarks(batch.storeRemarks || "");
    setModalError("");
    setActionMsg(null);
  };

  const handleUpdateInspectItemName = (index, val) => {
    const cleanVal = String(val || "").trim();
    const matchedAlias = aliasLookup.get(cleanVal.toLowerCase());
    if (matchedAlias) {
      const canonical = itemsLookup.get(String(matchedAlias.canonicalItemName || "").toLowerCase());
      setEditableItems(prev =>
        prev.map((row, i) =>
          i === index
            ? {
                ...row,
                itemName: matchedAlias.displayName,
                canonicalItemName: canonical ? canonical.name : matchedAlias.canonicalItemName,
                aliasName: matchedAlias.aliasName || "",
                displayItemName: matchedAlias.displayName,
                category: canonical ? (canonical.category || row.category) : (matchedAlias.category || row.category)
              }
            : row
        )
      );
      return;
    }
    const matched = itemsLookup.get(cleanVal.toLowerCase());
    setEditableItems(prev =>
      prev.map((row, i) =>
        i === index
          ? {
              ...row,
              itemName: matched ? matched.name : val,
              canonicalItemName: matched ? matched.name : val,
              aliasName: "",
              displayItemName: matched ? matched.name : val,
              category: matched ? (matched.category || row.category) : row.category
            }
          : row
      )
    );
  };

  const handleUpdateInspectItemQty = (index, val) => {
    setEditableItems(prev =>
      prev.map((row, i) => (i === index ? { ...row, qty: val } : row))
    );
  };

  const handleUpdateInspectItemOwQty = (index, val) => {
    setEditableItems(prev =>
      prev.map((row, i) => (i === index ? { ...row, owQty: val } : row))
    );
  };

  const validateEditableItems = () => {
    for (let i = 0; i < editableItems.length; i++) {
      const it = editableItems[i];
      if (!String(it.itemName || "").trim()) {
        return `Row ${i + 1}: Item Name cannot be empty.`;
      }
      const q = Number(it.qty);
      if (!Number.isFinite(q) || q <= 0) {
        return `Row ${i + 1} (${it.itemName}): Qty Received must be greater than 0.`;
      }
      const owN = it.owQty === "" ? 0 : Number(it.owQty);
      if (!Number.isFinite(owN) || owN < 0) {
        return `Row ${i + 1} (${it.itemName}): OW Qty cannot be negative.`;
      }
      if (owN > q) {
        return `Row ${i + 1} (${it.itemName}): OW Qty (${owN}) cannot exceed Qty Received (${q}).`;
      }
    }
    return null;
  };

  const inspectSummary = useMemo(() => {
    const custTotal = editableItems.reduce((s, i) => s + (Number(i.customerQty) || 0), 0);
    const recvTotal = editableItems.reduce((s, i) => s + (Number(i.qty) || 0), 0);
    const owTotal = editableItems.reduce((s, i) => s + (Number(i.owQty) || 0), 0);
    const rplcTotal = editableItems.reduce((s, i) => s + calcRplc(i.qty, i.owQty), 0);
    return { custTotal, recvTotal, owTotal, rplcTotal };
  }, [editableItems]);

  const handleSaveStoreEditsOnly = async () => {
    if (!inspectBatch || !onStoreEditBatch) return;
    setModalError("");
    const err = validateEditableItems();
    if (err) {
      setModalError(err);
      return;
    }
    setSavingStoreEdits(true);
    try {
      const payloadItems = editableItems.map(it => {
        const recv = Number(it.qty);
        const owNum = it.owQty === "" ? 0 : Number(it.owQty) || 0;
        return {
          id: it.id,
          itemName: String(it.displayItemName || it.itemName || "").trim(),
          aliasName: it.aliasName || "",
          displayItemName: it.displayItemName || it.itemName,
          category: it.category,
          customerQty: it.customerQty === "" ? null : Number(it.customerQty),
          qtyReceived: recv,
          qty: recv,
          owQty: owNum,
          rplcQty: calcRplc(recv, owNum)
        };
      });
      const res = await onStoreEditBatch(inspectBatch.id, {
        items: payloadItems,
        storeRemarks
      });
      if (!res.success) {
        setModalError(res.error || "Failed to save store edits.");
        return;
      }
      setActionMsg({
        type: "success",
        text: `Updated items for Replacement #${inspectBatch.replacementNo} and notified Return Department.`
      });
      setInspectBatch(null);
    } finally {
      setSavingStoreEdits(false);
    }
  };

  const handleConfirmTakeIn = async () => {
    if (!inspectBatch) return;
    setModalError("");
    const err = validateEditableItems();
    if (err) {
      setModalError(err);
      return;
    }
    setSubmittingTakeIn(true);
    setActionMsg(null);
    try {
      const payloadItems = editableItems.map(it => {
        const recv = Number(it.qty);
        const owNum = it.owQty === "" ? 0 : Number(it.owQty) || 0;
        return {
          id: it.id,
          itemName: String(it.displayItemName || it.itemName || "").trim(),
          aliasName: it.aliasName || "",
          displayItemName: it.displayItemName || it.itemName,
          category: it.category,
          customerQty: it.customerQty === "" ? null : Number(it.customerQty),
          qtyReceived: recv,
          qty: recv,
          owQty: owNum,
          rplcQty: calcRplc(recv, owNum)
        };
      });
      const res = await onTakeInBatch(inspectBatch.id, storeRemarks, payloadItems);
      if (!res.success) {
        setModalError(res.error || "Failed to take in batch.");
        return;
      }
      setActionMsg({
        type: "success",
        text: `Replacement #${inspectBatch.replacementNo} taken into Rejection Store!`
      });
      setInspectBatch(null);
    } finally {
      setSubmittingTakeIn(false);
    }
  };

  const handleExportExcel = () => {
    if (!window.XLSX) return;
    const wb = window.XLSX.utils.book_new();
    if (activeTab === "summary") {
      let rows;
      if (isSuperAdmin) {
        const canonicalMap = new Map();
        for (const r of itemWiseSummary) {
          const canon = String(r.canonicalItemName || r.itemName || "").trim();
          const key = `${canon.toLowerCase()}__${(r.category || "General").toLowerCase()}`;
          if (!canonicalMap.has(key)) {
            canonicalMap.set(key, {
              "Item Name": canon,
              "Category": r.category,
              "Customer Qty": 0,
              "Qty Received": 0,
              "OW": 0,
              "RPLC": 0,
              "Lots Count": 0
            });
          }
          const entry = canonicalMap.get(key);
          entry["Customer Qty"] += Number(r.customerQty) || 0;
          entry["Qty Received"] += Number(r.qtyReceived ?? r.totalQty) || 0;
          entry["OW"] += Number(r.owQty) || 0;
          entry["RPLC"] += Number(r.rplcQty) || 0;
          entry["Lots Count"] += Number(r.lotsCount) || 0;
        }
        rows = Array.from(canonicalMap.values());
      } else {
        rows = itemWiseSummary.map(r => ({
          "Item Name": r.itemName,
          "Category": r.category,
          "Customer Qty": r.customerQty,
          "Qty Received": r.qtyReceived,
          "OW": r.owQty,
          "RPLC": r.rplcQty,
          "Lots Count": r.lotsCount
        }));
      }
      const ws = window.XLSX.utils.json_to_sheet(rows);
      window.XLSX.utils.book_append_sheet(wb, ws, "Store_Item_Summary");
      window.XLSX.writeFile(wb, `Rejection_Store_Stock_Summary_${getTodayDateStr()}.xlsx`);
      return;
    }
    const rows = [];
    for (const b of displayedBatches) {
      for (const it of b.items || []) {
        const recv = Number(it.qtyReceived ?? it.qty) || 0;
        const owNum = parseOwVal(it.owQty, it.ow);
        rows.push({
          "Status": b.status === "taken_in" ? "Taken In" : "Pending Take-In",
          "Replacement No": b.replacementNo,
          "Party Name": b.partyName,
          "Parcel / Carton Qty": b.parcelQty,
          "Receive Date": b.receiveDate,
          "Open Date": b.openDate || "",
          "Open Time": b.openTime || "",
          "Item Name": isSuperAdmin ? it.itemName : (it.displayItemName || it.itemName),
          "Category": it.category,
          "Customer Qty": it.customerQty ?? "",
          "Qty Received": recv,
          "OW": owNum,
          "RPLC": calcRplc(recv, owNum),
          "Item Remarks": it.remarks || "",
          "Store Remarks": b.storeRemarks || "",
          "Taken In At": b.takenInAt ? new Date(b.takenInAt).toLocaleString() : ""
        });
      }
    }
    const ws = window.XLSX.utils.json_to_sheet(rows);
    window.XLSX.utils.book_append_sheet(wb, ws, activeTab === "pending" ? "Pending_Take_In" : "Taken_In_History");
    window.XLSX.writeFile(wb, `Rejection_Store_${activeTab}_${getTodayDateStr()}.xlsx`);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "14px" }}>
        <div
          className="metric-card glow-cyan-card"
          onClick={() => setActiveTab("pending")}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Pending Store Take-In</div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#38bdf8" }}>{stats.pendingCount}</div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{stats.pendingQty} Pcs waiting</div>
          </div>
          <Clock size={26} style={{ color: "#38bdf8", opacity: 0.85 }} />
        </div>

        <div
          className="metric-card glow-teal-card"
          onClick={() => setActiveTab("taken_in")}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Taken In Lots</div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#10b981" }}>{stats.takenInCount}</div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{stats.takenInQty} total Pcs</div>
          </div>
          <CheckCircle2 size={26} style={{ color: "#10b981", opacity: 0.85 }} />
        </div>

        <div
          className="metric-card glow-blue-card"
          onClick={() => setActiveTab("summary")}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Store RPLC Qty</div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#10b981" }}>{stats.rplcTakenIn}</div>
          </div>
          <PackageCheck size={26} style={{ color: "#10b981", opacity: 0.85 }} />
        </div>

        <div
          className="metric-card glow-purple-card"
          onClick={() => setActiveTab("summary")}
          style={{ border: "1px solid rgba(245, 158, 11, 0.35)" }}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Store OW Qty</div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#fbbf24" }}>{stats.owTakenIn}</div>
          </div>
          <Layers size={26} style={{ color: "#fbbf24", opacity: 0.85 }} />
        </div>
      </div>

      {actionMsg && (
        <div
          className={`alert-strip ${actionMsg.type === "error" ? "alert-danger" : ""}`}
          style={
            actionMsg.type === "success"
              ? { background: "rgba(16, 185, 129, 0.12)", border: "1px solid rgba(16, 185, 129, 0.35)", color: "#10b981" }
              : {}
          }
        >
          {actionMsg.type === "error" ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          <span>{actionMsg.text}</span>
        </div>
      )}

      {/* Main Workboard */}
      <div className="glass-panel" style={{ padding: "22px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "16px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setActiveTab("pending")}
              className={`btn btn-sm ${activeTab === "pending" ? "btn-primary" : "btn-secondary"}`}
            >
              Pending Take-In ({stats.pendingCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("taken_in")}
              className={`btn btn-sm ${activeTab === "taken_in" ? "btn-primary" : "btn-secondary"}`}
            >
              Taken In History ({stats.takenInCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("summary")}
              className={`btn btn-sm ${activeTab === "summary" ? "btn-primary" : "btn-secondary"}`}
            >
              Item-Wise Stock Summary
            </button>
          </div>

          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: "4px" }}>
              {[
                { key: "all", label: "All OW" },
                { key: "has_ow", label: "Has OW (>0)" },
                { key: "no_ow", label: "No OW (0)" }
              ].map(c => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setOwFilter(c.key)}
                  className={`btn btn-sm ${owFilter === c.key ? "btn-primary" : "btn-secondary"}`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div style={{ position: "relative" }}>
              <Search size={15} style={{ position: "absolute", left: "11px", top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Search party, replacement no, item..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{ paddingLeft: "34px", minWidth: "240px" }}
              />
            </div>

            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={handleExportExcel}
              disabled={activeTab === "summary" ? itemWiseSummary.length === 0 : displayedBatches.length === 0}
            >
              <Download size={14} /> Export Excel
            </button>

            <button type="button" className="btn btn-sm btn-secondary" onClick={onRefresh} disabled={loading}>
              <RefreshCw size={14} className={loading ? "spin-animation" : ""} />
            </button>
          </div>
        </div>

        {activeTab === "summary" ? (
          itemWiseSummary.length === 0 ? (
            <div style={{ textAlign: "center", padding: "36px 16px", color: "var(--text-muted)" }}>
              <Layers size={32} style={{ opacity: 0.4, marginBottom: "8px" }} />
              <div>No taken-in items yet in Rejection Store.</div>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="table align-middle mb-0">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Item Name</th>
                    <th>Category</th>
                    <th>Customer Qty</th>
                    <th>Qty Received</th>
                    <th>OW</th>
                    <th>RPLC</th>
                    <th>Replacement Lots</th>
                  </tr>
                </thead>
                <tbody>
                  {itemWiseSummary.map((row, idx) => (
                    <tr key={`${row.itemName}-${row.category}`}>
                      <td>{idx + 1}</td>
                      <td style={{ fontWeight: 700 }}>{row.itemName}</td>
                      <td>
                        <span className="badge" style={{ background: "rgba(129, 140, 248, 0.16)", color: "#a5b4fc" }}>
                          {row.category}
                        </span>
                      </td>
                      <td style={{ color: "#38bdf8", fontWeight: 700 }}>{row.customerQty}</td>
                      <td style={{ fontWeight: 800 }}>{row.qtyReceived}</td>
                      <td style={{ color: "#fbbf24", fontWeight: 700 }}>{row.owQty}</td>
                      <td style={{ color: "#10b981", fontWeight: 800 }}>{row.rplcQty}</td>
                      <td>{row.lotsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : displayedBatches.length === 0 ? (
          <div style={{ textAlign: "center", padding: "36px 16px", color: "var(--text-muted)" }}>
            <FileText size={32} style={{ opacity: 0.4, marginBottom: "8px" }} />
            <div>
              {activeTab === "pending"
                ? "No pending parcels awaiting Take-In. New entries appear automatically when Return Department clicks Final Submit."
                : "No taken-in lots found."}
            </div>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table align-middle mb-0">
              <thead>
                <tr>
                  <th style={{ width: "36px" }}></th>
                  <th>Replacement No</th>
                  <th>Party Name</th>
                  <th>Parcel Qty</th>
                  <th>Receive Date</th>
                  <th>Open Date & Time</th>
                  <th>Items / Qty</th>
                  <th>OW / RPLC</th>
                  <th>{activeTab === "pending" ? "Final Submitted At" : "Taken In At"}</th>
                  <th style={{ textAlign: "center", whiteSpace: "nowrap", width: "1%" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {displayedBatches.map(b => {
                  const isExpanded = !!expandedIds[b.id];
                  return (
                    <React.Fragment key={b.id}>
                      <tr>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            style={{ padding: "3px 6px" }}
                            onClick={() => setExpandedIds(prev => ({ ...prev, [b.id]: !prev[b.id] }))}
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
                          <strong>{b.totalItemsCount}</strong> items ({b.totalQtyReceived ?? b.totalQty} recv
                          {Number(b.totalCustomerQty) > 0 ? ` / ${b.totalCustomerQty} cust` : ""})
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            <span className="badge" style={{ background: "rgba(245, 158, 11, 0.16)", color: "#fbbf24" }}>
                              OW: {b.totalOwQty ?? 0}
                            </span>
                            <span className="badge" style={{ background: "rgba(16, 185, 129, 0.16)", color: "#10b981" }}>
                              RPLC: {b.totalRplcQty ?? calcRplc(b.totalQtyReceived ?? b.totalQty, b.totalOwQty)}
                            </span>
                          </div>
                        </td>
                        <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                          {activeTab === "pending"
                            ? (b.submittedAt ? new Date(b.submittedAt).toLocaleString() : "—")
                            : (b.takenInAt ? new Date(b.takenInAt).toLocaleString() : "—")}
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap", verticalAlign: "middle" }}>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "nowrap", justifyContent: "flex-end", whiteSpace: "nowrap" }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => downloadReturnDetailPdf(b)}
                              title="Download Replacement Detail PDF"
                              style={{ borderColor: "rgba(56, 189, 248, 0.45)", color: "#38bdf8", fontWeight: 700, padding: "5px 8px", fontSize: "0.75rem", whiteSpace: "nowrap" }}
                            >
                              <FileDown size={13} /> Detail PDF
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => downloadReturnBatchPdf(b)}
                              title="Download Store RPLC PDF"
                              style={{ borderColor: "rgba(16, 185, 129, 0.45)", color: "#10b981", fontWeight: 700, padding: "5px 8px", fontSize: "0.75rem", whiteSpace: "nowrap" }}
                            >
                              <FileDown size={13} /> RPLC PDF
                            </button>
                            {b.status === "submitted" ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => handleOpenInspect(b)}
                                style={{ padding: "5px 10px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                              >
                                <PackageCheck size={14} /> Inspect & Take In
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                onClick={() => handleOpenInspect(b)}
                                style={{ padding: "5px 9px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                              >
                                <Eye size={14} /> View / Edit Qty
                              </button>
                            )}
                            {isSuperAdmin && onAdminEditBatch && (
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                onClick={() => onAdminEditBatch(b)}
                                title="Admin Full Edit"
                                style={{ padding: "5px 9px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                              >
                                <Edit3 size={13} /> Admin Edit
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={10} style={{ background: "rgba(15, 23, 42, 0.45)", padding: "12px 18px" }}>
                            <table className="table table-sm mb-0">
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>Item Name</th>
                                    <th>Category</th>
                                    <th>Customer Qty</th>
                                    <th>Qty Received</th>
                                    <th>OW</th>
                                    <th>RPLC</th>
                                    <th>Remarks</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(b.items || []).map((it, idx) => {
                                    const recv = Number(it.qtyReceived ?? it.qty) || 0;
                                    const owNum = parseOwVal(it.owQty, it.ow);
                                    const rplcNum = calcRplc(recv, owNum);
                                    return (
                                      <tr key={it.id || idx}>
                                        <td>{idx + 1}</td>
                                        <td style={{ fontWeight: 600 }}>
                                          <span>{it.displayItemName || it.itemName}</span>
                                          {isSuperAdmin && it.aliasName && (
                                            <span style={{ marginLeft: "6px", fontSize: "0.72rem", color: "var(--text-muted)" }}>
                                              (DB: {it.itemName})
                                            </span>
                                          )}
                                        </td>
                                        <td>{it.category}</td>
                                        <td style={{ fontWeight: 600 }}>{it.customerQty ?? "—"}</td>
                                        <td style={{ fontWeight: 700 }}>{recv}</td>
                                        <td style={{ fontWeight: 700, color: owNum > 0 ? "#fbbf24" : "var(--text-muted)" }}>{owNum}</td>
                                        <td style={{ fontWeight: 800, color: "#10b981" }}>{rplcNum}</td>
                                        <td>{it.remarks || "—"}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                            </table>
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

      {/* Inspect & Take In Modal */}
      {inspectBatch && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.7)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "16px"
          }}
          onClick={() => setInspectBatch(null)}
        >
          <div
            className="glass-panel"
            style={{ maxWidth: "780px", width: "100%", maxHeight: "90vh", overflowY: "auto", padding: "24px" }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <PackageCheck size={24} style={{ color: "var(--primary)" }} />
                <div>
                  <h4 style={{ margin: 0 }}>
                    {inspectBatch.status === "submitted" ? "Inspect & Take In Return Lot" : "Taken-In Lot Details"}
                  </h4>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                    Replacement #{inspectBatch.replacementNo} • {inspectBatch.partyName}
                  </span>
                </div>
              </div>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setInspectBatch(null)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px", marginBottom: "16px", padding: "12px", borderRadius: "10px", background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-glass)", fontSize: "0.84rem" }}>
              <div><span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.74rem" }}>Party Name</span><strong>{inspectBatch.partyName}</strong></div>
              <div><span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.74rem" }}>Replacement No</span><strong>{inspectBatch.replacementNo}</strong></div>
              <div><span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.74rem" }}>Parcel / Carton Qty</span><strong>{inspectBatch.parcelQty}</strong></div>
              <div><span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.74rem" }}>Receive Date</span><strong>{inspectBatch.receiveDate}</strong></div>
              <div><span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.74rem" }}>Open Date & Time</span><strong>{inspectBatch.openDate || "—"} {inspectBatch.openTime || ""}</strong></div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.74rem" }}>Cust / Recv / OW / RPLC</span>
                <strong style={{ color: "#38bdf8" }}>{inspectSummary.custTotal} Cust</strong> /{" "}
                <strong>{inspectSummary.recvTotal} Recv</strong> /{" "}
                <strong style={{ color: "#fbbf24" }}>{inspectSummary.owTotal} OW</strong> /{" "}
                <strong style={{ color: "#10b981" }}>{inspectSummary.rplcTotal} RPLC</strong>
              </div>
            </div>

            {modalError && (
              <div className="alert-strip alert-danger" style={{ marginBottom: "12px" }}>
                <AlertTriangle size={15} />
                <span>{modalError}</span>
              </div>
            )}

            <div style={{ overflowX: "auto", marginBottom: "16px" }}>
              <table className="table table-sm align-middle mb-0">
                <thead>
                  <tr>
                    <th>#</th>
                    <th style={{ minWidth: "200px" }}>Item Name (Editable)</th>
                    <th>Category</th>
                    <th style={{ width: "90px" }}>Customer Qty</th>
                    <th style={{ width: "105px" }}>Qty Received</th>
                    <th style={{ width: "85px" }}>OW</th>
                    <th style={{ width: "75px", textAlign: "center" }}>RPLC</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {editableItems.map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td>{idx + 1}</td>
                      <td>
                        <CustomSelect
                          value={it.itemName}
                          onChange={val => handleUpdateInspectItemName(idx, val)}
                          options={itemOptions}
                          placeholder="Select or edit item..."
                          searchable={true}
                          clearable={false}
                          portal={true}
                          size="sm"
                          displayCustomValue={true}
                        />
                      </td>
                      <td>{it.category || "—"}</td>
                      <td style={{ fontWeight: 600 }}>{it.customerQty === "" ? "—" : it.customerQty}</td>
                      <td>
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          className="form-control form-control-sm"
                          value={it.qty}
                          onChange={e => handleUpdateInspectItemQty(idx, e.target.value)}
                          style={{ fontWeight: 700 }}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="form-control form-control-sm"
                          placeholder="0"
                          value={it.owQty}
                          onChange={e => handleUpdateInspectItemOwQty(idx, e.target.value)}
                          style={{ fontWeight: 700 }}
                        />
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <span
                          className="badge"
                          style={{
                            background: "rgba(16, 185, 129, 0.18)",
                            color: "#10b981",
                            fontWeight: 800
                          }}
                        >
                          {calcRplc(it.qty, it.owQty)}
                        </span>
                      </td>
                      <td>{it.remarks || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ marginBottom: "16px" }}>
              <label className="form-label">Rejection Store Remarks (Optional)</label>
              <textarea
                className="form-control"
                rows={2}
                placeholder="Add store verification / rack / take-in notes..."
                value={storeRemarks}
                onChange={e => setStoreRemarks(e.target.value)}
              />
            </div>

            {inspectBatch.status === "submitted" ? (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => downloadReturnDetailPdf({ ...inspectBatch, items: editableItems.map(i => ({ ...i, qtyReceived: Number(i.qty) || 0, qty: Number(i.qty) || 0, owQty: Number(i.owQty) || 0 })) })}
                    style={{ borderColor: "rgba(56, 189, 248, 0.45)", color: "#38bdf8", fontWeight: 700 }}
                  >
                    <FileDown size={16} /> Detail PDF
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => downloadReturnBatchPdf({ ...inspectBatch, items: editableItems.map(i => ({ ...i, qtyReceived: Number(i.qty) || 0, qty: Number(i.qty) || 0, owQty: Number(i.owQty) || 0 })) })}
                    style={{ borderColor: "rgba(16, 185, 129, 0.45)", color: "#10b981", fontWeight: 700 }}
                  >
                    <FileDown size={16} /> RPLC PDF
                  </button>
                </div>
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setInspectBatch(null)} disabled={submittingTakeIn || savingStoreEdits}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleSaveStoreEditsOnly}
                    disabled={submittingTakeIn || savingStoreEdits}
                    style={{ borderColor: "rgba(56, 189, 248, 0.5)", color: "#38bdf8", fontWeight: 700 }}
                  >
                    <Save size={15} /> {savingStoreEdits ? "Saving..." : "Save Edits Only"}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={handleConfirmTakeIn} disabled={submittingTakeIn || savingStoreEdits}>
                    <CheckCircle2 size={16} /> {submittingTakeIn ? "Taking In..." : "Confirm Take In to Store"}
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", paddingTop: "10px", borderTop: "1px solid var(--border-glass)" }}>
                <div style={{ fontSize: "0.84rem", color: "#10b981" }}>
                  Taken in on {inspectBatch.takenInAt ? new Date(inspectBatch.takenInAt).toLocaleString() : "—"}
                  {inspectBatch.storeRemarks ? ` • Remarks: ${inspectBatch.storeRemarks}` : ""}
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => downloadReturnDetailPdf({ ...inspectBatch, items: editableItems.map(i => ({ ...i, qtyReceived: Number(i.qty) || 0, qty: Number(i.qty) || 0, owQty: Number(i.owQty) || 0 })) })}
                    style={{ borderColor: "rgba(56, 189, 248, 0.45)", color: "#38bdf8", fontWeight: 700 }}
                  >
                    <FileDown size={15} /> Detail PDF
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => downloadReturnBatchPdf({ ...inspectBatch, items: editableItems.map(i => ({ ...i, qtyReceived: Number(i.qty) || 0, qty: Number(i.qty) || 0, owQty: Number(i.owQty) || 0 })) })}
                    style={{ borderColor: "rgba(16, 185, 129, 0.45)", color: "#10b981", fontWeight: 700 }}
                  >
                    <FileDown size={15} /> RPLC PDF
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleSaveStoreEditsOnly}
                    disabled={savingStoreEdits}
                    style={{ fontWeight: 700 }}
                  >
                    <Save size={15} /> {savingStoreEdits ? "Saving..." : "Save Store Edits"}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setInspectBatch(null)}>
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
