import { useState, useEffect, useMemo, useCallback } from "react";
import {
  GitMerge, PackagePlus, UserPlus, Tag, Download, Upload, RefreshCw,
  CheckCircle2, AlertTriangle, Trash2, FileSpreadsheet, ArrowRight, Scale
} from "lucide-react";
import CustomSelect from "../CustomSelect";

function getTodayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function AdminMergeCompareView({
  masters,
  batches,
  authFetch,
  onDataChanged
}) {
  const [subTab, setSubTab] = useState("merge"); // "merge" | "aliases" | "compare"
  const [showHistory, setShowHistory] = useState(false);

  const [partyTargets, setPartyTargets] = useState({});
  const [itemTargets, setItemTargets] = useState({});
  const [keepAliasFlags, setKeepAliasFlags] = useState({});
  const [busyId, setBusyId] = useState("");
  const [statusMsg, setStatusMsg] = useState(null);

  // Alias creator state
  const [newAliasCanonical, setNewAliasCanonical] = useState("");
  const [newAliasLabel, setNewAliasLabel] = useState("");

  // Compare with IMS / Stock table state
  const [stockCompareRows, setStockCompareRows] = useState([]);
  const [loadingCompare, setLoadingCompare] = useState(false);
  const [compareSearch, setCompareSearch] = useState("");
  const [compareMode, setCompareMode] = useState("ims"); // "ims" | "excel"

  // Compare with uploaded Excel/CSV file state
  const [uploadedFileName, setUploadedFileName] = useState("");
  const [uploadedHeaders, setUploadedHeaders] = useState([]);
  const [uploadedRows, setUploadedRows] = useState([]);
  const [selectedItemCol, setSelectedItemCol] = useState("");
  const [selectedQtyCol, setSelectedQtyCol] = useState("");

  const officialParties = useMemo(() => masters?.officialParties || masters?.parties?.filter(p => !p.isCustomPending) || [], [masters]);
  const officialItems = useMemo(() => masters?.officialItems || masters?.items?.filter(i => !i.isCustomPending) || [], [masters]);
  const customParties = useMemo(() => masters?.customParties || [], [masters]);
  const customItems = useMemo(() => masters?.customItems || [], [masters]);
  const aliases = useMemo(() => masters?.aliases || [], [masters]);

  const pendingCustomParties = useMemo(() => customParties.filter(p => p.status === "pending"), [customParties]);
  const historyCustomParties = useMemo(() => customParties.filter(p => p.status !== "pending"), [customParties]);
  const pendingCustomItems = useMemo(() => customItems.filter(i => i.status === "pending"), [customItems]);
  const historyCustomItems = useMemo(() => customItems.filter(i => i.status !== "pending"), [customItems]);

  const officialPartyOptions = useMemo(
    () =>
      officialParties.map(p => ({
        value: p.name,
        label: p.name,
        sublabel: [p.city, p.state].filter(Boolean).join(", ") || undefined
      })),
    [officialParties]
  );

  const officialItemOptions = useMemo(
    () =>
      officialItems.map(it => ({
        value: it.name,
        label: it.name,
        sublabel: it.category ? `Category: ${it.category}` : "FG Item"
      })),
    [officialItems]
  );

  const loadStockCompare = useCallback(async () => {
    setLoadingCompare(true);
    try {
      const res = await authFetch("/api/returns/admin/compare-stock");
      const data = await res.json();
      if (res.ok && data.success) {
        setStockCompareRows(data.rows || []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingCompare(false);
    }
  }, [authFetch]);

  useEffect(() => {
    if (subTab !== "compare") return;
    let cancelled = false;
    const t = setTimeout(() => {
      if (!cancelled) loadStockCompare();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [subTab, loadStockCompare]);

  const handleMergeParty = async (cp) => {
    const targetPartyName = partyTargets[cp.id];
    if (!targetPartyName) {
      setStatusMsg({ type: "error", text: `Select an existing CRM party to merge "${cp.name}" into.` });
      return;
    }
    setBusyId(cp.id);
    setStatusMsg(null);
    try {
      const res = await authFetch("/api/returns/admin/merge-party", {
        method: "POST",
        body: JSON.stringify({ customPartyId: cp.id, targetPartyName })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMsg({ type: "error", text: data.error || "Merge party failed." });
        return;
      }
      setStatusMsg({
        type: "success",
        text: `Merged "${cp.name}" into "${targetPartyName}" (${data.updatedBatches || 0} return batch(es) updated).`
      });
      await onDataChanged?.();
    } finally {
      setBusyId("");
    }
  };

  const handlePromoteParty = async (cp) => {
    if (!window.confirm(`Add "${cp.name}" as a brand-new official party in CRM Parties database?`)) return;
    setBusyId(cp.id);
    setStatusMsg(null);
    try {
      const res = await authFetch("/api/returns/admin/promote-party", {
        method: "POST",
        body: JSON.stringify({ customPartyId: cp.id })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMsg({ type: "error", text: data.error || "Failed to add party to CRM DB." });
        return;
      }
      setStatusMsg({ type: "success", text: `Added "${cp.name}" as an official CRM Party.` });
      await onDataChanged?.();
    } finally {
      setBusyId("");
    }
  };

  const handleMergeItem = async (ci) => {
    const targetItemName = itemTargets[ci.id];
    if (!targetItemName) {
      setStatusMsg({ type: "error", text: `Select an existing FG item to merge "${ci.name}" into.` });
      return;
    }
    setBusyId(ci.id);
    setStatusMsg(null);
    try {
      const res = await authFetch("/api/returns/admin/merge-item", {
        method: "POST",
        body: JSON.stringify({
          customItemId: ci.id,
          targetItemName,
          keepAsAlias: Boolean(keepAliasFlags[ci.id])
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMsg({ type: "error", text: data.error || "Merge item failed." });
        return;
      }
      setStatusMsg({
        type: "success",
        text: `Merged "${ci.name}" into "${targetItemName}" (${data.updatedRows || 0} return item row(s) updated).`
      });
      await onDataChanged?.();
    } finally {
      setBusyId("");
    }
  };

  const handlePromoteItem = async (ci) => {
    if (!window.confirm(`Add "${ci.name}" as a brand-new official FG Item in the main Item Catalog?`)) return;
    setBusyId(ci.id);
    setStatusMsg(null);
    try {
      const res = await authFetch("/api/returns/admin/promote-item", {
        method: "POST",
        body: JSON.stringify({ customItemId: ci.id })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMsg({ type: "error", text: data.error || "Failed to add item to main catalog." });
        return;
      }
      setStatusMsg({ type: "success", text: `Added "${ci.name}" as an official FG Item.` });
      await onDataChanged?.();
    } finally {
      setBusyId("");
    }
  };

  const handleAddAlias = async (e) => {
    e.preventDefault();
    if (!newAliasCanonical || !newAliasLabel.trim()) {
      setStatusMsg({ type: "error", text: "Select an existing item and enter the Different/Alias name." });
      return;
    }
    setBusyId("add-alias");
    setStatusMsg(null);
    try {
      const res = await authFetch("/api/returns/item-aliases", {
        method: "POST",
        body: JSON.stringify({
          canonicalItemName: newAliasCanonical,
          aliasName: newAliasLabel.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMsg({ type: "error", text: data.error || "Failed to save alias." });
        return;
      }
      setNewAliasLabel("");
      setStatusMsg({
        type: "success",
        text: `Saved Return/Rejection alias "${data.alias?.displayName || `${newAliasLabel.trim()}/${newAliasCanonical}`}" (maps to "${newAliasCanonical}" in Admin exports & comparisons).`
      });
      await onDataChanged?.();
    } finally {
      setBusyId("");
    }
  };

  const handleDeleteAlias = async (al) => {
    if (!window.confirm(`Delete saved alias "${al.displayName}"? Existing return entries will stay intact.`)) return;
    setBusyId(al.id);
    try {
      const res = await authFetch(`/api/returns/item-aliases/${encodeURIComponent(al.id)}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        setStatusMsg({ type: "success", text: `Removed alias "${al.displayName}".` });
        await onDataChanged?.();
      }
    } finally {
      setBusyId("");
    }
  };

  // Canonical Export (Always uses canonical itemName e.g. Dc104 only!)
  const handleExportCanonicalExcel = () => {
    if (!window.XLSX) return;
    const wb = window.XLSX.utils.book_new();

    const lineRows = [];
    const summaryMap = new Map();

    for (const b of batches || []) {
      for (const it of b.items || []) {
        const canonical = String(it.itemName || "").trim();
        const qtyRecv = Number(it.qtyReceived ?? it.qty) || 0;
        const custQty = it.customerQty === null || it.customerQty === undefined || it.customerQty === "" ? "" : Number(it.customerQty);
        const rawOw = it.owQty !== undefined && it.owQty !== null && it.owQty !== "" ? it.owQty : it.ow;
        const parsedOw = rawOw === undefined || rawOw === null || rawOw === "" || String(rawOw).trim().toLowerCase() === "yes" || String(rawOw).trim().toLowerCase() === "no" ? 0 : Number(rawOw);
        const owNum = Number.isFinite(parsedOw) && parsedOw >= 0 ? parsedOw : 0;
        const rplcNum = Math.max(0, qtyRecv - owNum);
        lineRows.push({
          "Replacement No": b.replacementNo,
          "Party Name": b.partyName,
          "Status": b.status === "taken_in" ? "Taken by Store" : b.status === "submitted" ? "Pending at Store" : "Draft",
          "Receive Date": b.receiveDate,
          "Item Name": canonical,
          "Category": it.category || "",
          "Customer Qty": custQty,
          "Qty Received": qtyRecv,
          "OW": owNum,
          "RPLC": rplcNum,
          "Remarks": it.remarks || ""
        });

        const key = `${canonical.toLowerCase()}__${(it.category || "General").toLowerCase()}`;
        if (!summaryMap.has(key)) {
          summaryMap.set(key, {
            "Item Name": canonical,
            "Category": it.category || "General",
            "Customer Qty": 0,
            "Qty Received": 0,
            "OW": 0,
            "RPLC": 0
          });
        }
        const entry = summaryMap.get(key);
        entry["Customer Qty"] += Number(custQty) || 0;
        entry["Qty Received"] += qtyRecv;
        entry["OW"] += owNum;
        entry["RPLC"] += rplcNum;
      }
    }

    const summaryRows = Array.from(summaryMap.values()).sort((a, b) => b["Qty Received"] - a["Qty Received"]);
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(summaryRows), "Canonical_Summary");
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(lineRows), "Canonical_Line_Items");
    window.XLSX.writeFile(wb, `Admin_Canonical_Returns_${getTodayDateStr()}.xlsx`);
  };

  // External Excel/CSV upload parser for comparing with another table
  const handleUploadCompareFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !window.XLSX) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = window.XLSX.read(buf, { type: "array" });
      const firstSheet = wb.SheetNames[0];
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: "" });
      if (!rows || rows.length === 0) {
        setStatusMsg({ type: "error", text: "Uploaded sheet is empty." });
        return;
      }
      const headers = Object.keys(rows[0]);
      setUploadedFileName(file.name);
      setUploadedHeaders(headers);
      setUploadedRows(rows);

      const guessItem =
        headers.find(h => /item|model|sku|product|name|part/i.test(h)) || headers[0] || "";
      const guessQty =
        headers.find(h => /qty|quantity|stock|total|pcs|count|balance/i.test(h)) || headers[1] || headers[0] || "";
      setSelectedItemCol(guessItem);
      setSelectedQtyCol(guessQty);
      setCompareMode("excel");
    } catch (err) {
      setStatusMsg({ type: "error", text: err?.message || "Failed to read Excel/CSV file." });
    }
  };

  // Canonical Return Summary keyed by lowercase canonical itemName (Dc104 only)
  const canonicalReturnMap = useMemo(() => {
    const map = new Map();
    for (const r of stockCompareRows) {
      map.set(String(r.itemName || "").trim().toLowerCase(), r);
    }
    return map;
  }, [stockCompareRows]);

  const excelComparisonRows = useMemo(() => {
    if (!selectedItemCol || uploadedRows.length === 0) return [];
    const extMap = new Map();
    for (const row of uploadedRows) {
      const rawName = String(row[selectedItemCol] ?? "").trim();
      if (!rawName) continue;
      const key = rawName.toLowerCase();
      const qtyVal = selectedQtyCol ? Number(String(row[selectedQtyCol] ?? "0").replace(/,/g, "")) || 0 : 0;
      if (!extMap.has(key)) {
        extMap.set(key, { itemName: rawName, otherQty: 0, rowCount: 0 });
      }
      const prev = extMap.get(key);
      prev.otherQty += qtyVal;
      prev.rowCount += 1;
    }

    const allKeys = new Set([...canonicalReturnMap.keys(), ...extMap.keys()]);
    const result = [];
    for (const key of allKeys) {
      const ret = canonicalReturnMap.get(key);
      const ext = extMap.get(key);
      const retQty = ret ? ret.returnTotalQty : 0;
      const otherQty = ext ? ext.otherQty : 0;
      const diff = retQty - otherQty;
      let matchStatus = "Matched";
      if (ret && !ext) matchStatus = "Only in Return";
      else if (!ret && ext) matchStatus = "Only in Other Table";
      else if (diff !== 0) matchStatus = "Qty Mismatch";

      result.push({
        itemName: ret?.itemName || ext?.itemName || key,
        returnDisplayNames: ret?.returnDisplayNames || [],
        returnQty: retQty,
        takenInQty: ret?.takenInTotalQty || 0,
        otherQty,
        diff,
        matchStatus
      });
    }
    return result.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.itemName.localeCompare(b.itemName));
  }, [selectedItemCol, selectedQtyCol, uploadedRows, canonicalReturnMap]);

  const filteredStockRows = useMemo(() => {
    const q = compareSearch.trim().toLowerCase();
    if (!q) return stockCompareRows;
    return stockCompareRows.filter(
      r =>
        String(r.itemName || "").toLowerCase().includes(q) ||
        String(r.category || "").toLowerCase().includes(q)
    );
  }, [stockCompareRows, compareSearch]);

  const filteredExcelRows = useMemo(() => {
    const q = compareSearch.trim().toLowerCase();
    if (!q) return excelComparisonRows;
    return excelComparisonRows.filter(
      r =>
        String(r.itemName || "").toLowerCase().includes(q) ||
        String(r.matchStatus || "").toLowerCase().includes(q)
    );
  }, [excelComparisonRows, compareSearch]);

  const handleExportCompareExcel = () => {
    if (!window.XLSX) return;
    const wb = window.XLSX.utils.book_new();
    if (compareMode === "excel" && filteredExcelRows.length > 0) {
      const rows = filteredExcelRows.map(r => ({
        "Item Name": r.itemName,
        "Match Status": r.matchStatus,
        "Return Total Qty": r.returnQty,
        "Taken-In Qty": r.takenInQty,
        "Other Table Qty": r.otherQty,
        "Difference (Return - Other)": r.diff
      }));
      window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(rows), "Table_Comparison");
      window.XLSX.writeFile(wb, `Return_vs_External_Compare_${getTodayDateStr()}.xlsx`);
    } else {
      const rows = filteredStockRows.map(r => ({
        "Item Name": r.itemName,
        "Category": r.category,
        "In Main Catalog": r.existsInMasterCatalog ? "Yes" : "Pending Custom",
        "Draft Qty": r.draftQty,
        "Pending Store Qty": r.pendingStoreQty,
        "Taken-In Customer Qty": r.takenInCustomerQty ?? 0,
        "Taken-In Qty Received": r.takenInTotalQty ?? 0,
        "Taken-In OW": r.takenInOwQty ?? 0,
        "Taken-In RPLC": r.takenInRplcQty ?? 0,
        "Return Total Qty": r.returnTotalQty,
        "IMS Net Stock": r.imsNetStock,
        "IMS Inward": r.imsInward,
        "IMS Outward": r.imsOutward
      }));
      window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(rows), "Return_vs_IMS_Stock");
      window.XLSX.writeFile(wb, `Return_vs_IMS_Stock_${getTodayDateStr()}.xlsx`);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Top Sub-Tabs */}
      <div className="glass-panel" style={{ padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`btn btn-sm ${subTab === "merge" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setSubTab("merge")}
          >
            <GitMerge size={14} /> Pending New Parties &amp; Items ({pendingCustomParties.length + pendingCustomItems.length})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${subTab === "aliases" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setSubTab("aliases")}
          >
            <Tag size={14} /> Return Item Aliases ({aliases.length})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${subTab === "compare" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setSubTab("compare")}
          >
            <Scale size={14} /> Canonical Export &amp; Compare
          </button>
        </div>

        <button
          type="button"
          className="btn btn-sm btn-secondary"
          onClick={handleExportCanonicalExcel}
          disabled={!batches || batches.length === 0}
          style={{ borderColor: "rgba(16, 185, 129, 0.45)", color: "#10b981", fontWeight: 700 }}
        >
          <Download size={14} /> Admin Export (Canonical Names Only)
        </button>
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

      {/* TAB 1: PENDING CUSTOM PARTIES & ITEMS */}
      {subTab === "merge" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
            <span style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
              Parties &amp; items added in the Return Dashboard are stored in separate staging tables until Admin merges them with existing master records.
            </span>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => setShowHistory(v => !v)}
            >
              {showHistory ? "Hide Merged History" : `Show Merged History (${historyCustomParties.length + historyCustomItems.length})`}
            </button>
          </div>

          {/* Pending Parties */}
          <div className="glass-panel" style={{ padding: "20px" }}>
            <h4 style={{ margin: "0 0 12px 0", display: "flex", alignItems: "center", gap: "8px", fontSize: "1.05rem" }}>
              <UserPlus size={18} style={{ color: "#38bdf8" }} />
              <span>New Parties Added in Return ({pendingCustomParties.length} pending)</span>
            </h4>
            {pendingCustomParties.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: "0.86rem", padding: "12px 0" }}>
                No pending new parties from Return Dashboard.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="table table-sm align-middle mb-0">
                  <thead>
                    <tr>
                      <th>New Party Name</th>
                      <th>City / State</th>
                      <th>Batches Using</th>
                      <th>Added By</th>
                      <th style={{ minWidth: "260px" }}>Merge Into Existing Party</th>
                      <th style={{ textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingCustomParties.map(cp => (
                      <tr key={cp.id}>
                        <td style={{ fontWeight: 700, color: "#fbbf24" }}>{cp.name}</td>
                        <td>{[cp.city, cp.state].filter(Boolean).join(", ") || "—"}</td>
                        <td><span className="badge" style={{ background: "rgba(56, 189, 248, 0.16)", color: "#38bdf8" }}>{cp.usageCount || 0}</span></td>
                        <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                          {cp.createdByName || "Return Dept"}
                          {cp.createdAt ? ` • ${String(cp.createdAt).slice(0, 10)}` : ""}
                        </td>
                        <td>
                          <CustomSelect
                            value={partyTargets[cp.id] || ""}
                            onChange={val => setPartyTargets(prev => ({ ...prev, [cp.id]: val }))}
                            options={officialPartyOptions}
                            placeholder="Select existing CRM party..."
                            searchable={true}
                            clearable={true}
                            portal={true}
                            size="sm"
                          />
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", gap: "6px" }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={busyId === cp.id || !partyTargets[cp.id]}
                              onClick={() => handleMergeParty(cp)}
                            >
                              <GitMerge size={13} /> Merge
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              disabled={busyId === cp.id}
                              onClick={() => handlePromoteParty(cp)}
                              title="Add as a brand new party to main CRM DB"
                            >
                              <PlusIcon /> New in DB
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {showHistory && historyCustomParties.length > 0 && (
              <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: "1px solid var(--border-glass)" }}>
                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text-muted)", marginBottom: "8px" }}>
                  Merged / Approved Parties History
                </div>
                <table className="table table-sm mb-0">
                  <thead>
                    <tr>
                      <th>Original Name</th>
                      <th>Status</th>
                      <th>Target Party</th>
                      <th>Handled By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyCustomParties.map(cp => (
                      <tr key={cp.id}>
                        <td>{cp.name}</td>
                        <td><span className="badge" style={{ background: "rgba(16, 185, 129, 0.16)", color: "#10b981" }}>{cp.status}</span></td>
                        <td style={{ fontWeight: 600 }}>{cp.mergedIntoPartyName || cp.name}</td>
                        <td style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{cp.mergedByName || "Admin"} ({String(cp.mergedAt || "").slice(0, 10)})</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Pending Items */}
          <div className="glass-panel" style={{ padding: "20px" }}>
            <h4 style={{ margin: "0 0 12px 0", display: "flex", alignItems: "center", gap: "8px", fontSize: "1.05rem" }}>
              <PackagePlus size={18} style={{ color: "#a78bfa" }} />
              <span>New Items Added in Return ({pendingCustomItems.length} pending)</span>
            </h4>
            {pendingCustomItems.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: "0.86rem", padding: "12px 0" }}>
                No pending new items from Return Dashboard.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="table table-sm align-middle mb-0">
                  <thead>
                    <tr>
                      <th>New Item Name</th>
                      <th>Category</th>
                      <th>Usage (Rows / Qty)</th>
                      <th>Added By</th>
                      <th style={{ minWidth: "260px" }}>Merge Into Existing FG Item</th>
                      <th style={{ textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingCustomItems.map(ci => (
                      <tr key={ci.id}>
                        <td style={{ fontWeight: 700, color: "#fbbf24" }}>{ci.name}</td>
                        <td><span className="badge" style={{ background: "rgba(129, 140, 248, 0.16)", color: "#a5b4fc" }}>{ci.category || "General"}</span></td>
                        <td>
                          <span className="badge" style={{ background: "rgba(56, 189, 248, 0.16)", color: "#38bdf8" }}>
                            {ci.usageCount || 0} rows ({ci.totalQty || 0} qty)
                          </span>
                        </td>
                        <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                          {ci.createdByName || "Return Dept"}
                          {ci.createdAt ? ` • ${String(ci.createdAt).slice(0, 10)}` : ""}
                        </td>
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                            <CustomSelect
                              value={itemTargets[ci.id] || ""}
                              onChange={val => setItemTargets(prev => ({ ...prev, [ci.id]: val }))}
                              options={officialItemOptions}
                              placeholder="Select existing FG item..."
                              searchable={true}
                              clearable={true}
                              portal={true}
                              size="sm"
                            />
                            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.74rem", color: "var(--text-muted)", cursor: "pointer" }}>
                              <input
                                type="checkbox"
                                checked={Boolean(keepAliasFlags[ci.id])}
                                onChange={e => setKeepAliasFlags(prev => ({ ...prev, [ci.id]: e.target.checked }))}
                              />
                              <span>Keep &quot;{ci.name}&quot; as Return alias ({ci.name}/{itemTargets[ci.id] || "Item"})</span>
                            </label>
                          </div>
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", gap: "6px" }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={busyId === ci.id || !itemTargets[ci.id]}
                              onClick={() => handleMergeItem(ci)}
                            >
                              <GitMerge size={13} /> Merge
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              disabled={busyId === ci.id}
                              onClick={() => handlePromoteItem(ci)}
                              title="Add as a brand new FG item to main catalog"
                            >
                              <PlusIcon /> New in DB
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {showHistory && historyCustomItems.length > 0 && (
              <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: "1px solid var(--border-glass)" }}>
                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text-muted)", marginBottom: "8px" }}>
                  Merged / Approved Items History
                </div>
                <table className="table table-sm mb-0">
                  <thead>
                    <tr>
                      <th>Original Name</th>
                      <th>Status</th>
                      <th>Target FG Item</th>
                      <th>Handled By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyCustomItems.map(ci => (
                      <tr key={ci.id}>
                        <td>{ci.name}</td>
                        <td><span className="badge" style={{ background: "rgba(16, 185, 129, 0.16)", color: "#10b981" }}>{ci.status}</span></td>
                        <td style={{ fontWeight: 600 }}>{ci.mergedIntoItemName || ci.name}</td>
                        <td style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{ci.mergedByName || "Admin"} ({String(ci.mergedAt || "").slice(0, 10)})</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: RETURN ITEM ALIASES */}
      {subTab === "aliases" && (
        <div className="glass-panel" style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "16px" }}>
          <div>
            <h4 style={{ margin: "0 0 4px 0", display: "flex", alignItems: "center", gap: "8px", fontSize: "1.05rem" }}>
              <Tag size={18} style={{ color: "#38bdf8" }} />
              <span>Return &amp; Rejection Item Aliases (Local Display Only)</span>
            </h4>
            <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-muted)" }}>
              Aliases (e.g. <strong>Tarzan/Dc104</strong>) display only inside Return &amp; Rejection dashboards. Main catalog, Admin exports, and table comparisons always remain <strong>Dc104</strong> only.
            </p>
          </div>

          <form onSubmit={handleAddAlias} style={{ display: "grid", gridTemplateColumns: "1.4fr 1.2fr auto", gap: "10px", alignItems: "end" }}>
            <div>
              <label className="form-label">Existing Item (Canonical DB Name) *</label>
              <CustomSelect
                value={newAliasCanonical}
                onChange={val => setNewAliasCanonical(val || "")}
                options={officialItemOptions}
                placeholder="Select existing FG item (e.g. Dc104)..."
                searchable={true}
                clearable={true}
                portal={true}
                size="sm"
              />
            </div>
            <div>
              <label className="form-label">Different Name (Alias) *</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="e.g. Tarzan"
                value={newAliasLabel}
                onChange={e => setNewAliasLabel(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-sm btn-primary" disabled={busyId === "add-alias"} style={{ height: "34px" }}>
              Save Alias {newAliasCanonical && newAliasLabel.trim() ? `(${newAliasLabel.trim()}/${newAliasCanonical})` : ""}
            </button>
          </form>

          {aliases.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.86rem", padding: "12px 0" }}>
              No item aliases created yet. Return users can type a Different Name next to any existing item when adding return entries.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="table table-sm align-middle mb-0">
                <thead>
                  <tr>
                    <th>Return &amp; Rejection Display</th>
                    <th>Alias Name</th>
                    <th></th>
                    <th>Canonical DB Item (Admin Export / Compare)</th>
                    <th>Added By</th>
                    <th style={{ textAlign: "right" }}>Remove</th>
                  </tr>
                </thead>
                <tbody>
                  {aliases.map(al => (
                    <tr key={al.id}>
                      <td style={{ fontWeight: 700, color: "#38bdf8" }}>{al.displayName}</td>
                      <td>{al.aliasName}</td>
                      <td><ArrowRight size={14} style={{ color: "var(--text-muted)" }} /></td>
                      <td style={{ fontWeight: 700, color: "#10b981" }}>{al.canonicalItemName}</td>
                      <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{al.createdByName || "Return Dept"}</td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          style={{ color: "#ef4444", padding: "3px 8px" }}
                          disabled={busyId === al.id}
                          onClick={() => handleDeleteAlias(al)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CANONICAL EXPORT & COMPARE WITH ANOTHER TABLE */}
      {subTab === "compare" && (
        <div className="glass-panel" style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
            <div>
              <h4 style={{ margin: "0 0 4px 0", display: "flex", alignItems: "center", gap: "8px", fontSize: "1.05rem" }}>
                <Scale size={18} style={{ color: "#10b981" }} />
                <span>Compare Return Items with Another Table (Canonical Names Only)</span>
              </h4>
              <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-muted)" }}>
                All aliased items (e.g. <strong>Tarzan/Dc104</strong>) are matched and exported strictly under their canonical name (<strong>Dc104</strong>).
              </p>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className={`btn btn-sm ${compareMode === "ims" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setCompareMode("ims")}
              >
                Compare vs IMS / Item Master
              </button>
              <label className={`btn btn-sm ${compareMode === "excel" ? "btn-primary" : "btn-secondary"}`} style={{ margin: 0, cursor: "pointer" }}>
                <Upload size={14} /> {uploadedFileName ? `File: ${uploadedFileName}` : "Upload Excel/CSV to Compare"}
                <input type="file" accept=".xlsx,.xls,.csv" style={{ display: "none" }} onChange={handleUploadCompareFile} />
              </label>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={handleExportCompareExcel}
                disabled={compareMode === "ims" ? filteredStockRows.length === 0 : filteredExcelRows.length === 0}
              >
                <Download size={14} /> Export Comparison
              </button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={loadStockCompare} disabled={loadingCompare}>
                <RefreshCw size={14} className={loadingCompare ? "spin-animation" : ""} />
              </button>
            </div>
          </div>

          {compareMode === "excel" && uploadedHeaders.length > 0 && (
            <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", padding: "12px", borderRadius: "10px", background: "rgba(56, 189, 248, 0.05)", border: "1px solid var(--border-glass)", alignItems: "end" }}>
              <div style={{ minWidth: "200px" }}>
                <label className="form-label" style={{ fontSize: "0.75rem" }}>Other Table Item Column</label>
                <select className="form-control form-control-sm" value={selectedItemCol} onChange={e => setSelectedItemCol(e.target.value)}>
                  {uploadedHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
              <div style={{ minWidth: "200px" }}>
                <label className="form-label" style={{ fontSize: "0.75rem" }}>Other Table Qty Column</label>
                <select className="form-control form-control-sm" value={selectedQtyCol} onChange={e => setSelectedQtyCol(e.target.value)}>
                  {uploadedHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                Loaded <strong>{uploadedRows.length}</strong> row(s) from <FileSpreadsheet size={13} style={{ verticalAlign: "middle" }} /> <strong>{uploadedFileName}</strong>
              </div>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="Search canonical item name..."
              value={compareSearch}
              onChange={e => setCompareSearch(e.target.value)}
              style={{ maxWidth: "280px" }}
            />
          </div>

          {compareMode === "ims" ? (
            <div style={{ overflowX: "auto" }}>
              <table className="table table-sm align-middle mb-0">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Canonical Item Name</th>
                    <th>Category</th>
                    <th>Catalog Status</th>
                    <th>Draft Qty</th>
                    <th>Pending Store</th>
                    <th>Taken-In Cust.</th>
                    <th>Taken-In Recv.</th>
                    <th>OW / RPLC</th>
                    <th>Return Total</th>
                    <th>IMS Net Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStockRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} style={{ textAlign: "center", color: "var(--text-muted)", padding: "24px" }}>
                        No return items found to compare.
                      </td>
                    </tr>
                  ) : (
                    filteredStockRows.map((r, idx) => (
                      <tr key={r.itemName}>
                        <td>{idx + 1}</td>
                        <td style={{ fontWeight: 700 }}>{r.itemName}</td>
                        <td>{r.category}</td>
                        <td>
                          {r.existsInMasterCatalog ? (
                            <span className="badge" style={{ background: "rgba(16, 185, 129, 0.16)", color: "#10b981" }}>Master Catalog</span>
                          ) : (
                            <span className="badge" style={{ background: "rgba(245, 158, 11, 0.16)", color: "#fbbf24" }}>Pending Custom</span>
                          )}
                        </td>
                        <td>{r.draftQty}</td>
                        <td>{r.pendingStoreQty}</td>
                        <td style={{ color: "#38bdf8", fontWeight: 700 }}>{r.takenInCustomerQty ?? 0}</td>
                        <td style={{ color: "#10b981", fontWeight: 700 }}>{r.takenInTotalQty ?? 0}</td>
                        <td>
                          <span style={{ color: "#fbbf24", fontWeight: 700 }}>{r.takenInOwQty ?? 0}</span>
                          {" / "}
                          <span style={{ color: "#10b981", fontWeight: 700 }}>{r.takenInRplcQty ?? 0}</span>
                        </td>
                        <td style={{ fontWeight: 800 }}>{r.returnTotalQty}</td>
                        <td style={{ fontWeight: 700, color: "#38bdf8" }}>{r.imsNetStock}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="table table-sm align-middle mb-0">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Canonical Item Name</th>
                    <th>Match Status</th>
                    <th>Return Total Qty</th>
                    <th>Taken-In Qty</th>
                    <th>Other Table Qty</th>
                    <th>Diff (Return - Other)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredExcelRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "24px" }}>
                        Upload an Excel or CSV file above to compare against Return &amp; Rejection canonical items.
                      </td>
                    </tr>
                  ) : (
                    filteredExcelRows.map((r, idx) => (
                      <tr key={r.itemName}>
                        <td>{idx + 1}</td>
                        <td style={{ fontWeight: 700 }}>{r.itemName}</td>
                        <td>
                          <span
                            className="badge"
                            style={{
                              background:
                                r.matchStatus === "Matched"
                                  ? "rgba(16, 185, 129, 0.16)"
                                  : r.matchStatus === "Qty Mismatch"
                                  ? "rgba(245, 158, 11, 0.16)"
                                  : "rgba(56, 189, 248, 0.16)",
                              color:
                                r.matchStatus === "Matched"
                                  ? "#10b981"
                                  : r.matchStatus === "Qty Mismatch"
                                  ? "#fbbf24"
                                  : "#38bdf8"
                            }}
                          >
                            {r.matchStatus}
                          </span>
                        </td>
                        <td style={{ fontWeight: 700 }}>{r.returnQty}</td>
                        <td>{r.takenInQty}</td>
                        <td style={{ fontWeight: 700 }}>{r.otherQty}</td>
                        <td style={{ fontWeight: 800, color: r.diff === 0 ? "#10b981" : "#f87171" }}>
                          {r.diff > 0 ? `+${r.diff}` : r.diff}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PlusIcon() {
  return <span style={{ fontWeight: 800, marginRight: "2px" }}>+</span>;
}
