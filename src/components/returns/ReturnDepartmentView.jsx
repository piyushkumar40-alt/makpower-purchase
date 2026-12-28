import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import {
  Plus, Save, Send, Trash2, Edit3, ChevronDown, ChevronRight,
  PackageCheck, Clock, Search, Download, CheckCircle2,
  AlertTriangle, Package, FileText, X, RefreshCw, ArrowLeft, FileDown, Bell, Lock, ShieldCheck, Tag,
  ArrowUpToLine, ArrowDownToLine
} from "lucide-react";
import CustomSelect from "../CustomSelect";
import { downloadReturnBatchPdf, downloadReturnDetailPdf, getDraftPendencyInfo } from "./returnPdfExport";
import ReturnNamesManagerView from "./ReturnNamesManagerView";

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

function parseOwInputValue(rawOwQty, rawLegacyOw) {
  const target = rawOwQty !== undefined && rawOwQty !== null && rawOwQty !== "" ? rawOwQty : rawLegacyOw;
  if (target === undefined || target === null || target === "") return "";
  const str = String(target).trim().toLowerCase();
  if (str === "yes" || str === "no" || str === "true" || str === "false") return "";
  const n = Number(str);
  return Number.isFinite(n) && n > 0 ? n : "";
}

function calcRplcQty(qtyReceived, owQty) {
  return Math.max(0, (Number(qtyReceived) || 0) - (Number(owQty) || 0));
}

function formatSavedClockTime(date = new Date()) {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function buildDraftSavePayload(hdr, rows, idMap = null) {
  const sentClientIds = [];
  const items = [];
  for (const r of rows || []) {
    if (!r) continue;
    const rawName = String(r.itemName || "").trim();
    const rawDisp = String(r.displayItemName || "").trim();
    if (!rawName && !rawDisp) continue;
    const clientId = r.id;
    const mappedId = idMap && clientId ? idMap.get(clientId) : undefined;
    const resolvedId = mappedId || (String(clientId || "").startsWith("tmp-") ? undefined : clientId);
    const qtyRecv = r.qtyReceived === "" || r.qtyReceived === null || r.qtyReceived === undefined ? 0 : Number(r.qtyReceived);
    const custQty = r.customerQty === "" || r.customerQty === null || r.customerQty === undefined ? null : Number(r.customerQty);
    const owNum = r.owQty === "" || r.owQty === null || r.owQty === undefined ? 0 : Number(r.owQty) || 0;
    sentClientIds.push(clientId);
    items.push({
      id: resolvedId,
      itemName: r.itemName,
      aliasName: r.aliasName || "",
      displayItemName: r.displayItemName || r.itemName,
      category: r.category,
      customerQty: custQty,
      qtyReceived: qtyRecv,
      qty: qtyRecv,
      owQty: owNum,
      rplcQty: calcRplcQty(qtyRecv, owNum),
      remarks: r.remarks || ""
    });
  }
  const rawParcel = hdr?.parcelQty;
  const parcelQty = rawParcel === "" || rawParcel === null || rawParcel === undefined ? 0 : Number(rawParcel);
  const payload = {
    partyName: String(hdr?.partyName || "").trim(),
    replacementNo: String(hdr?.replacementNo || "").trim(),
    parcelQty: Number.isFinite(parcelQty) ? parcelQty : 0,
    receiveDate: String(hdr?.receiveDate || "").trim(),
    openDate: String(hdr?.openDate || "").trim(),
    openTime: String(hdr?.openTime || "").trim(),
    items
  };
  const signature = JSON.stringify({
    ...payload,
    items: payload.items.map(it => ({
      itemName: it.itemName,
      aliasName: it.aliasName,
      displayItemName: it.displayItemName,
      category: it.category,
      customerQty: it.customerQty,
      qtyReceived: it.qtyReceived,
      qty: it.qty,
      owQty: it.owQty,
      rplcQty: it.rplcQty,
      remarks: it.remarks
    }))
  });
  return { payload, sentClientIds, signature };
}

function createEmptyItemDraft() {
  return {
    itemName: "",
    aliasName: "",
    displayItemName: "",
    category: "",
    customerQty: "",
    qtyReceived: "",
    owQty: "",
    remarks: ""
  };
}

const FILTER_CONTROL_STYLE = {
  height: "34px",
  minHeight: "34px",
  padding: "5px 10px",
  fontSize: "0.82rem",
  lineHeight: "1.2",
  boxSizing: "border-box"
};

const FILTER_LABEL_STYLE = {
  fontSize: "0.74rem",
  marginBottom: "4px",
  display: "block",
  lineHeight: "1.2"
};

const FORM_FIELD_STYLE = {
  height: "40px",
  minHeight: "40px",
  padding: "6px 12px",
  fontSize: "0.9rem",
  lineHeight: "1.25",
  boxSizing: "border-box"
};

export default function ReturnDepartmentView({
  masters,
  batches,
  notifications = [],
  isSuperAdmin = false,
  loading,
  pageMode = "home", // "home" (reports) | "create" (separate create/edit page)
  initialStatusTab = "all",
  initialEditBatchId = null,
  onNavigatePage,
  onRefresh,
  onSaveBatch,
  onFinalSubmitBatch,
  onDeleteBatch,
  onMarkNotificationsRead,
  onAddCustomParty,
  onUpdateCustomParty,
  onAddCustomItem,
  onUpdateCustomItem,
  onAddItemAlias,
  onUpdateItemAlias,
  onDeleteItemAlias
}) {
  const initialBatch = useMemo(() => {
    if (pageMode !== "create" || !initialEditBatchId) return null;
    return (batches || []).find(b => b.id === initialEditBatchId) || null;
  }, [pageMode, initialEditBatchId, batches]);

  const [editingBatchId, setEditingBatchId] = useState(() => initialBatch?.id || null);
  const [editingBatchStatus, setEditingBatchStatus] = useState(() => initialBatch?.status || null);
  const isPostSubmitAppendMode = Boolean(editingBatchId && editingBatchStatus === "submitted" && !isSuperAdmin);
  const isAdminEditingFinalized = Boolean(editingBatchId && editingBatchStatus && editingBatchStatus !== "draft" && isSuperAdmin);

  const [header, setHeader] = useState(() =>
    initialBatch
      ? {
          partyName: initialBatch.partyName || "",
          replacementNo: initialBatch.replacementNo || "",
          parcelQty: String(initialBatch.parcelQty ?? ""),
          receiveDate: initialBatch.receiveDate || "",
          openDate: initialBatch.openDate || "",
          openTime: initialBatch.openTime || ""
        }
      : createEmptyHeader()
  );
  const [draftItems, setDraftItems] = useState(() =>
    initialBatch
      ? (initialBatch.items || []).map(it => ({
          id: it.id,
          itemName: it.itemName,
          aliasName: it.aliasName || "",
          displayItemName: it.displayItemName || it.itemName,
          category: it.category || "",
          customerQty: it.customerQty === null || it.customerQty === undefined || it.customerQty === "" ? "" : Number(it.customerQty),
          qtyReceived: Number(it.qtyReceived ?? it.qty) || 0,
          owQty: parseOwInputValue(it.owQty, it.ow),
          remarks: it.remarks || "",
          locked: Boolean(initialBatch.status === "submitted" && !isSuperAdmin)
        }))
      : []
  );
  const [itemInput, setItemInput] = useState(createEmptyItemDraft);
  const [insertAtIndex, setInsertAtIndex] = useState(null);
  const [showNewPartyModal, setShowNewPartyModal] = useState(false);
  const [newPartyForm, setNewPartyForm] = useState({ name: "", city: "", state: "", phone: "" });
  const [savingNewParty, setSavingNewParty] = useState(false);
  const [showNewItemModal, setShowNewItemModal] = useState(false);
  const [newItemModalTab, setNewItemModalTab] = useState("new"); // "new" | "alias"
  const [newItemForm, setNewItemForm] = useState({ name: "", category: "", unit: "Pcs" });
  const [savingNewItem, setSavingNewItem] = useState(false);
  const [aliasCreateForm, setAliasCreateForm] = useState({ canonicalItemName: "", aliasName: "" });
  const [editingAliasId, setEditingAliasId] = useState(null);
  const [editingAliasForm, setEditingAliasForm] = useState({ canonicalItemName: "", aliasName: "" });
  const [aliasModalError, setAliasModalError] = useState("");
  const [aliasModalSuccess, setAliasModalSuccess] = useState("");
  const [savingAliasModal, setSavingAliasModal] = useState(false);
  const [editingRowAliasIdx, setEditingRowAliasIdx] = useState(null);
  const [editingRowAliasValue, setEditingRowAliasValue] = useState("");
  const [selectedRowIds, setSelectedRowIds] = useState([]);
  const [bulkCustomerQtyInput, setBulkCustomerQtyInput] = useState("");
  const [bulkQtyReceivedInput, setBulkQtyReceivedInput] = useState("");
  const [bulkOwQtyInput, setBulkOwQtyInput] = useState("");
  const [bulkRemarksInput, setBulkRemarksInput] = useState("");
  const lastSelectedIdxRef = useRef(null);
  const selectAllCheckboxRef = useRef(null);
  const itemSelectTriggerRef = useRef(null);
  const customerQtyInputRef = useRef(null);
  const qtyReceivedInputRef = useRef(null);
  const owQtyInputRef = useRef(null);
  const lastQuickAddRef = useRef({ value: "", ts: 0 });
  const prevAliasesRef = useRef(masters?.aliases || []);
  const tableCellRefs = useRef({});
  const remarksInputRef = useRef(null);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [autosaveState, setAutosaveState] = useState(() =>
    initialBatch?.id && initialBatch?.status === "draft"
      ? { status: "saved", text: "Auto-saved", time: "" }
      : { status: "idle", text: "Auto-save ready", time: "" }
  );
  const isAutosaveEnabled = pageMode === "create" && !isPostSubmitAppendMode && !isAdminEditingFinalized;
  const editingBatchIdRef = useRef(initialBatch?.id || null);
  const editingBatchStatusRef = useRef(initialBatch?.status || null);
  const isAutosaveEnabledRef = useRef(isAutosaveEnabled);
  const autosaveInFlightRef = useRef(false);
  const autosavePendingRef = useRef(false);
  const autosavePromiseRef = useRef(null);
  const autosaveTimerRef = useRef(null);
  const autosaveSuppressedRef = useRef(false);
  const persistedItemIdMapRef = useRef(new Map());
  const latestSnapshotRef = useRef({ header, draftItems });
  const batchesRef = useRef(batches);
  const onSaveBatchRef = useRef(onSaveBatch);
  const isMountedRef = useRef(true);
  const lastSavedSignatureRef = useRef(
    initialBatch
      ? buildDraftSavePayload(
          {
            partyName: initialBatch.partyName || "",
            replacementNo: initialBatch.replacementNo || "",
            parcelQty: String(initialBatch.parcelQty ?? ""),
            receiveDate: initialBatch.receiveDate || "",
            openDate: initialBatch.openDate || "",
            openTime: initialBatch.openTime || ""
          },
          (initialBatch.items || []).map(it => ({
            id: it.id,
            itemName: it.itemName,
            aliasName: it.aliasName || "",
            displayItemName: it.displayItemName || it.itemName,
            category: it.category || "",
            customerQty: it.customerQty === null || it.customerQty === undefined || it.customerQty === "" ? "" : Number(it.customerQty),
            qtyReceived: Number(it.qtyReceived ?? it.qty) || 0,
            owQty: parseOwInputValue(it.owQty, it.ow),
            remarks: it.remarks || ""
          }))
        ).signature
      : ""
  );

  useEffect(() => {
    latestSnapshotRef.current = { header, draftItems };
  }, [header, draftItems]);

  useEffect(() => {
    editingBatchIdRef.current = editingBatchId;
    editingBatchStatusRef.current = editingBatchStatus;
  }, [editingBatchId, editingBatchStatus]);

  useEffect(() => {
    isAutosaveEnabledRef.current = isAutosaveEnabled;
  }, [isAutosaveEnabled]);

  useEffect(() => {
    batchesRef.current = batches;
  }, [batches]);

  useEffect(() => {
    onSaveBatchRef.current = onSaveBatch;
  }, [onSaveBatch]);

  const runAutosave = useCallback(function executeAutosave() {
    if (!isAutosaveEnabledRef.current || autosaveSuppressedRef.current) return Promise.resolve();
    if (!onSaveBatchRef.current) return Promise.resolve();
    if (autosaveInFlightRef.current) {
      autosavePendingRef.current = true;
      return autosavePromiseRef.current || Promise.resolve();
    }

    const { header: snapHeader, draftItems: snapItems } = latestSnapshotRef.current;
    const cleanRepNo = String(snapHeader?.replacementNo || "").trim();
    if (!cleanRepNo) {
      if (isMountedRef.current) {
        setAutosaveState(
          editingBatchIdRef.current
            ? { status: "waiting", text: "Enter Replacement No to auto-save", time: "" }
            : { status: "idle", text: "Enter Replacement No to auto-save", time: "" }
        );
      }
      return Promise.resolve();
    }

    const duplicate = (batchesRef.current || []).find(
      b =>
        b.id !== editingBatchIdRef.current &&
        String(b.replacementNo || "").trim().toLowerCase() === cleanRepNo.toLowerCase()
    );
    if (duplicate) {
      if (isMountedRef.current) {
        setAutosaveState({ status: "error", text: `Duplicate Replacement No "${cleanRepNo}"`, time: "" });
      }
      return Promise.resolve();
    }

    const rawParcel = snapHeader?.parcelQty;
    if (rawParcel !== "" && rawParcel !== null && rawParcel !== undefined) {
      const pNum = Number(rawParcel);
      if (!Number.isFinite(pNum) || pNum < 0) {
        if (isMountedRef.current) {
          setAutosaveState({ status: "error", text: "Parcel Qty cannot be negative", time: "" });
        }
        return Promise.resolve();
      }
    }

    const { payload, sentClientIds, signature } = buildDraftSavePayload(
      snapHeader,
      snapItems,
      persistedItemIdMapRef.current
    );

    if (signature === lastSavedSignatureRef.current && editingBatchIdRef.current) {
      return Promise.resolve();
    }

    autosaveInFlightRef.current = true;
    autosavePendingRef.current = false;
    if (isMountedRef.current) {
      setAutosaveState(prev => ({ ...prev, status: "saving", text: "Saving..." }));
    }

    const p = (async () => {
      try {
        const res = await onSaveBatchRef.current({
          id: editingBatchIdRef.current,
          action: "draft",
          payload,
          autosave: true
        });
        if (!res?.success) {
          if (res?.status === 409) {
            autosaveSuppressedRef.current = true;
            if (isMountedRef.current) {
              setAutosaveState({ status: "error", text: "Finalized elsewhere — auto-save paused", time: "" });
            }
          } else if (isMountedRef.current) {
            setAutosaveState({ status: "error", text: res?.error || "Auto-save failed", time: "" });
          }
          return;
        }
        if (res.batch) {
          lastSavedSignatureRef.current = signature;
          if (Array.isArray(res.batch.items)) {
            for (let i = 0; i < sentClientIds.length; i++) {
              const cid = sentClientIds[i];
              const sid = res.batch.items[i]?.id;
              if (cid && sid) {
                persistedItemIdMapRef.current.set(cid, sid);
              }
            }
          }
          if (!editingBatchIdRef.current) {
            editingBatchIdRef.current = res.batch.id;
            editingBatchStatusRef.current = res.batch.status || "draft";
            if (isMountedRef.current) {
              setEditingBatchId(res.batch.id);
              setEditingBatchStatus(res.batch.status || "draft");
            }
          }
          if (isMountedRef.current) {
            setAutosaveState({ status: "saved", text: "Saved", time: formatSavedClockTime() });
          }
        }
      } catch (err) {
        if (isMountedRef.current) {
          setAutosaveState({ status: "error", text: err?.message || "Auto-save failed", time: "" });
        }
      } finally {
        autosaveInFlightRef.current = false;
        autosavePromiseRef.current = null;
        if (autosavePendingRef.current && !autosaveSuppressedRef.current && isAutosaveEnabledRef.current) {
          autosavePendingRef.current = false;
          executeAutosave();
        }
      }
    })();

    autosavePromiseRef.current = p;
    return p;
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
        if (isAutosaveEnabledRef.current && !autosaveSuppressedRef.current) {
          runAutosave();
        }
      }
    };
  }, [runAutosave]);

  const flushAutosaveNow = async () => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    if (!isAutosaveEnabledRef.current || autosaveSuppressedRef.current) return;
    await runAutosave();
  };

  useEffect(() => {
    if (!isAutosaveEnabled || autosaveSuppressedRef.current) return;
    const cleanRepNo = String(header.replacementNo || "").trim();
    if (!cleanRepNo) {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      setAutosaveState({ status: editingBatchIdRef.current ? "waiting" : "idle", text: "Enter Replacement No to auto-save", time: "" });
      return;
    }

    const { signature } = buildDraftSavePayload(header, draftItems, persistedItemIdMapRef.current);
    if (signature === lastSavedSignatureRef.current && editingBatchIdRef.current) return;

    const duplicate = (batchesRef.current || []).find(
      b =>
        b.id !== editingBatchIdRef.current &&
        String(b.replacementNo || "").trim().toLowerCase() === cleanRepNo.toLowerCase()
    );
    if (duplicate) {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      setAutosaveState({ status: "error", text: `Duplicate Replacement No "${cleanRepNo}"`, time: "" });
      return;
    }

    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      runAutosave();
    }, 300);

    return () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [isAutosaveEnabled, header, draftItems, runAutosave]);

  useEffect(() => {
    if (!isAutosaveEnabled) return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        if (autosaveTimerRef.current) {
          clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
        runAutosave();
      }
    };
    const handleBeforeUnload = () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      runAutosave();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [isAutosaveEnabled, runAutosave]);

  const editableDraftItems = useMemo(() => draftItems.filter(r => !r.locked), [draftItems]);
  const selectedIdSet = useMemo(() => {
    const validIds = new Set(editableDraftItems.map(r => r.id));
    return new Set(selectedRowIds.filter(id => validIds.has(id)));
  }, [selectedRowIds, editableDraftItems]);
  const allRowsSelected = editableDraftItems.length > 0 && editableDraftItems.every(r => selectedIdSet.has(r.id));
  const someRowsSelected = editableDraftItems.some(r => selectedIdSet.has(r.id));

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someRowsSelected && !allRowsSelected;
    }
  }, [someRowsSelected, allRowsSelected]);

  const [statusTab, setStatusTab] = useState(initialStatusTab); // all | draft | finalized | submitted | taken_in | overdue
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFieldFilter, setDateFieldFilter] = useState("receiveDate"); // "receiveDate" | "openDate"
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [filterReplacementNo, setFilterReplacementNo] = useState("");
  const [filterParty, setFilterParty] = useState("");
  const [filterItem, setFilterItem] = useState("");
  const [filterCategory, setFilterCategory] = useState("");
  const [showNotifPanel, setShowNotifPanel] = useState(true);
  const [expandedBatchIds, setExpandedBatchIds] = useState({});
  const [confirmSubmitModal, setConfirmSubmitModal] = useState(null); // { mode: 'editor' | 'existing', batch?: object }

  const partyOptions = useMemo(() => {
    return (masters?.parties || []).map(p => ({
      value: p.name,
      label: p.isCustomPending ? `${p.name} (New)` : p.name,
      sublabel: p.isCustomPending
        ? `New Party • Pending Admin Merge${[p.city, p.state].filter(Boolean).length ? ` • ${[p.city, p.state].filter(Boolean).join(", ")}` : ""}`
        : [p.city, p.state].filter(Boolean).join(", ") || undefined
    }));
  }, [masters?.parties]);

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
      const disp = formatAliasDisplayName(al.aliasName, al.canonicalItemName);
      map.set(disp.toLowerCase(), { ...al, displayName: disp });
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
      const disp = formatAliasDisplayName(al.aliasName, al.canonicalItemName);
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

  const batchesWithPendency = useMemo(() => {
    return (batches || []).map(b => ({
      ...b,
      pendency: getDraftPendencyInfo(b)
    }));
  }, [batches]);

  const stats = useMemo(() => {
    const all = batchesWithPendency;
    const drafts = all.filter(b => b.status === "draft");
    const overdueDrafts = drafts.filter(b => b.pendency?.isOverdue);
    const finalized = all.filter(b => b.status === "submitted" || b.status === "taken_in");
    const pendingStore = all.filter(b => b.status === "submitted");
    const takenByStore = all.filter(b => b.status === "taken_in");
    return {
      totalCount: all.length,
      draftCount: drafts.length,
      overdueDraftCount: overdueDrafts.length,
      finalizedCount: finalized.length,
      pendingStoreCount: pendingStore.length,
      takenByStoreCount: takenByStore.length
    };
  }, [batchesWithPendency]);

  const editorTotals = useMemo(() => {
    const totalCustomerQty = draftItems.reduce((s, i) => s + (Number(i.customerQty) || 0), 0);
    const totalQtyReceived = draftItems.reduce((s, i) => s + (Number(i.qtyReceived) || 0), 0);
    const totalOwQty = draftItems.reduce((s, i) => s + (Number(i.owQty) || 0), 0);
    const totalRplcQty = draftItems.reduce((s, i) => s + calcRplcQty(i.qtyReceived, i.owQty), 0);
    return {
      count: draftItems.length,
      totalCustomerQty,
      totalQtyReceived,
      totalOwQty,
      totalRplcQty
    };
  }, [draftItems]);

  const filterPartyOptions = useMemo(() => {
    const names = new Set((masters?.parties || []).map(p => p.name).filter(Boolean));
    for (const b of batches || []) {
      if (b.partyName) names.add(b.partyName);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b)).map(v => ({ value: v, label: v }));
  }, [masters?.parties, batches]);

  const filterItemOptions = useMemo(() => {
    const names = new Set((masters?.items || []).map(i => i.name).filter(Boolean));
    for (const al of masters?.aliases || []) {
      const disp = formatAliasDisplayName(al.aliasName, al.canonicalItemName);
      if (disp) names.add(disp);
    }
    for (const b of batches || []) {
      for (const it of b.items || []) {
        if (it.displayItemName) names.add(it.displayItemName);
        if (it.itemName) names.add(it.itemName);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b)).map(v => ({ value: v, label: v }));
  }, [masters?.items, masters?.aliases, batches]);

  const filterCategoryOptions = useMemo(() => {
    const cats = new Set(categoryOptions.map(c => c.value));
    for (const b of batches || []) {
      for (const it of b.items || []) {
        if (it.category) cats.add(it.category);
      }
    }
    return Array.from(cats).sort((a, b) => a.localeCompare(b)).map(v => ({ value: v, label: v }));
  }, [categoryOptions, batches]);

  const hasActiveFilters = Boolean(
    fromDate || toDate || filterReplacementNo.trim() || filterParty || filterItem || filterCategory || searchQuery.trim()
  );

  const handleClearFilters = () => {
    setFromDate("");
    setToDate("");
    setFilterReplacementNo("");
    setFilterParty("");
    setFilterItem("");
    setFilterCategory("");
    setSearchQuery("");
  };

  const unreadNotifications = useMemo(
    () => (notifications || []).filter(n => !n.isRead),
    [notifications]
  );

  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const repQ = filterReplacementNo.trim().toLowerCase();
    const partyQ = filterParty.trim().toLowerCase();
    const itemQ = filterItem.trim().toLowerCase();
    const catQ = filterCategory.trim().toLowerCase();

    return batchesWithPendency.filter(b => {
      if (statusTab === "draft" && b.status !== "draft") return false;
      if (statusTab === "finalized" && b.status !== "submitted" && b.status !== "taken_in") return false;
      if (statusTab === "submitted" && b.status !== "submitted") return false;
      if (statusTab === "taken_in" && b.status !== "taken_in") return false;
      if (statusTab === "overdue" && !(b.status === "draft" && b.pendency?.isOverdue)) return false;

      if (fromDate || toDate) {
        const targetDate = String(dateFieldFilter === "openDate" ? (b.openDate || "") : (b.receiveDate || "")).trim();
        if (!targetDate) return false;
        if (fromDate && targetDate < fromDate) return false;
        if (toDate && targetDate > toDate) return false;
      }

      if (repQ && !String(b.replacementNo || "").toLowerCase().includes(repQ)) return false;
      if (partyQ && String(b.partyName || "").trim().toLowerCase() !== partyQ) return false;
      if (
        itemQ &&
        !(b.items || []).some(
          it =>
            String(it.displayItemName || it.itemName || "").trim().toLowerCase() === itemQ ||
            String(it.itemName || "").trim().toLowerCase() === itemQ
        )
      ) {
        return false;
      }
      if (catQ && !(b.items || []).some(it => String(it.category || "").trim().toLowerCase() === catQ)) return false;

      if (!q) return true;
      const headerMatch =
        String(b.partyName || "").toLowerCase().includes(q) ||
        String(b.replacementNo || "").toLowerCase().includes(q) ||
        String(b.receiveDate || "").toLowerCase().includes(q) ||
        String(b.openDate || "").toLowerCase().includes(q);
      if (headerMatch) return true;
      return (b.items || []).some(
        it =>
          String(it.displayItemName || it.itemName || "").toLowerCase().includes(q) ||
          String(it.itemName || "").toLowerCase().includes(q) ||
          String(it.category || "").toLowerCase().includes(q) ||
          String(it.remarks || "").toLowerCase().includes(q)
      );
    });
  }, [
    batchesWithPendency,
    statusTab,
    searchQuery,
    dateFieldFilter,
    fromDate,
    toDate,
    filterReplacementNo,
    filterParty,
    filterItem,
    filterCategory
  ]);

  const resetForm = () => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    autosavePendingRef.current = false;
    autosaveSuppressedRef.current = false;
    persistedItemIdMapRef.current = new Map();
    lastSavedSignatureRef.current = "";
    editingBatchIdRef.current = null;
    editingBatchStatusRef.current = null;
    setEditingBatchId(null);
    setEditingBatchStatus(null);
    setHeader(createEmptyHeader());
    setDraftItems([]);
    setSelectedRowIds([]);
    setBulkCustomerQtyInput("");
    setBulkQtyReceivedInput("");
    setBulkOwQtyInput("");
    setBulkRemarksInput("");
    setInsertAtIndex(null);
    lastSelectedIdxRef.current = null;
    setItemInput(createEmptyItemDraft());
    setFormError("");
    setFormSuccess("");
    setAutosaveState({ status: "idle", text: "Enter Replacement No to auto-save", time: "" });
  };

  const handleOpenDraftForEdit = (batch) => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    autosavePendingRef.current = false;
    autosaveSuppressedRef.current = false;
    persistedItemIdMapRef.current = new Map();
    editingBatchIdRef.current = batch.id;
    editingBatchStatusRef.current = batch.status || "draft";
    setEditingBatchId(batch.id);
    setEditingBatchStatus(batch.status || "draft");
    const nextHeader = {
      partyName: batch.partyName || "",
      replacementNo: batch.replacementNo || "",
      parcelQty: String(batch.parcelQty ?? ""),
      receiveDate: batch.receiveDate || "",
      openDate: batch.openDate || "",
      openTime: batch.openTime || ""
    };
    setHeader(nextHeader);
    const lockOldItems = Boolean(batch.status === "submitted" && !isSuperAdmin);
    const nextItems = (batch.items || []).map(it => ({
      id: it.id,
      itemName: it.itemName,
      aliasName: it.aliasName || "",
      displayItemName: it.displayItemName || it.itemName,
      category: it.category || "",
      customerQty: it.customerQty === null || it.customerQty === undefined || it.customerQty === "" ? "" : Number(it.customerQty),
      qtyReceived: Number(it.qtyReceived ?? it.qty) || 0,
      owQty: parseOwInputValue(it.owQty, it.ow),
      remarks: it.remarks || "",
      locked: lockOldItems
    }));
    lastSavedSignatureRef.current = buildDraftSavePayload(nextHeader, nextItems).signature;
    setDraftItems(nextItems);
    setItemInput(createEmptyItemDraft());
    setInsertAtIndex(null);
    setSelectedRowIds([]);
    setBulkCustomerQtyInput("");
    setBulkQtyReceivedInput("");
    setBulkOwQtyInput("");
    setBulkRemarksInput("");
    lastSelectedIdxRef.current = null;
    setFormError("");
    setFormSuccess("");
    setAutosaveState(
      batch.status === "draft"
        ? { status: "saved", text: "Auto-saved", time: "" }
        : { status: "idle", text: "Auto-save paused", time: "" }
    );
    if (onNavigatePage) {
      onNavigatePage("create", batch.id);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const resolveSelectedItemInput = (rawName, rawAlias = "") => {
    const cleanVal = String(rawName || "").trim();
    const matchedDirect = itemsLookup.get(cleanVal.toLowerCase());
    if (matchedDirect) {
      const normalizedAlias = extractAliasPart(rawAlias, matchedDirect.name);
      const disp = normalizedAlias ? formatAliasDisplayName(normalizedAlias, matchedDirect.name) : matchedDirect.name;
      return {
        canonicalItem: matchedDirect,
        aliasName: normalizedAlias,
        displayItemName: disp
      };
    }
    const matchedAlias = aliasLookup.get(cleanVal.toLowerCase());
    if (matchedAlias) {
      const canonical = itemsLookup.get(String(matchedAlias.canonicalItemName || "").toLowerCase());
      if (canonical) {
        const effectiveAlias = String(rawAlias || matchedAlias.aliasName || "").trim();
        const normalizedAlias = extractAliasPart(effectiveAlias, canonical.name);
        const disp = normalizedAlias ? formatAliasDisplayName(normalizedAlias, canonical.name) : canonical.name;
        return {
          canonicalItem: canonical,
          aliasName: normalizedAlias,
          displayItemName: disp
        };
      }
    }
    return null;
  };

  const handleSelectItemName = (name) => {
    const cleanVal = String(name || "").trim();
    const matchedAlias = aliasLookup.get(cleanVal.toLowerCase());
    if (matchedAlias) {
      const canonical = itemsLookup.get(String(matchedAlias.canonicalItemName || "").toLowerCase());
      setItemInput(prev => ({
        ...prev,
        itemName: canonical ? canonical.name : matchedAlias.canonicalItemName,
        aliasName: matchedAlias.aliasName || "",
        displayItemName: formatAliasDisplayName(matchedAlias.aliasName, canonical ? canonical.name : matchedAlias.canonicalItemName),
        category: canonical ? (canonical.category || "") : (matchedAlias.category || "")
      }));
      return;
    }
    const matched = itemsLookup.get(cleanVal.toLowerCase());
    setItemInput(prev => ({
      ...prev,
      itemName: matched ? matched.name : name,
      aliasName: "",
      displayItemName: matched ? matched.name : name,
      category: matched ? (matched.category || "") : ""
    }));
  };

  const insertRowAtTarget = (newRow) => {
    setDraftItems(prev => {
      if (insertAtIndex === null || insertAtIndex < 0 || insertAtIndex > prev.length) {
        return [...prev, newRow];
      }
      const next = [...prev];
      next.splice(insertAtIndex, 0, newRow);
      return next;
    });
    if (insertAtIndex !== null) {
      setInsertAtIndex(prev => (prev === null ? null : prev + 1));
    }
  };

  const handleAddItemRow = () => {
    setFormError("");
    if (!itemInput.itemName) {
      setFormError("Select an FG Item Name or add a new item.");
      setTimeout(() => itemSelectTriggerRef.current?.focus(), 10);
      return false;
    }
    const resolved = resolveSelectedItemInput(itemInput.displayItemName || itemInput.itemName, itemInput.aliasName);
    if (!resolved) {
      setFormError("Selected Item Name must be from the list or added via \"+ New Item\".");
      setTimeout(() => itemSelectTriggerRef.current?.focus(), 10);
      return false;
    }
    const { canonicalItem, aliasName, displayItemName } = resolved;
    const resolvedCategory = String(itemInput.category || canonicalItem.category || "General").trim();
    const hasCust = itemInput.customerQty !== "" && itemInput.customerQty !== null && itemInput.customerQty !== undefined;
    const custQtyNum = hasCust ? Number(itemInput.customerQty) : "";
    if (hasCust && (!Number.isFinite(custQtyNum) || custQtyNum < 0)) {
      setFormError("Customer Qty cannot be negative.");
      setTimeout(() => customerQtyInputRef.current?.focus(), 10);
      return false;
    }
    const qtyRecvNum = Number(itemInput.qtyReceived);
    if (!Number.isFinite(qtyRecvNum) || qtyRecvNum <= 0) {
      setFormError("Qty Received must be greater than 0.");
      setTimeout(() => qtyReceivedInputRef.current?.focus(), 10);
      return false;
    }
    const hasOw = itemInput.owQty !== "" && itemInput.owQty !== null && itemInput.owQty !== undefined;
    const owNum = hasOw ? Number(itemInput.owQty) : 0;
    if (!Number.isFinite(owNum) || owNum < 0) {
      setFormError("OW Qty cannot be negative.");
      setTimeout(() => owQtyInputRef.current?.focus(), 10);
      return false;
    }
    if (owNum > qtyRecvNum) {
      setFormError(`OW Qty (${owNum}) cannot exceed Qty Received (${qtyRecvNum}).`);
      setTimeout(() => owQtyInputRef.current?.focus(), 10);
      return false;
    }
    const newRow = {
      id: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      itemName: canonicalItem.name,
      aliasName,
      displayItemName,
      category: resolvedCategory,
      customerQty: custQtyNum,
      qtyReceived: qtyRecvNum,
      owQty: hasOw && owNum > 0 ? owNum : "",
      remarks: String(itemInput.remarks || "").trim()
    };
    insertRowAtTarget(newRow);
    setItemInput(createEmptyItemDraft());
    return true;
  };

  const syncAliasAcrossCurrentDraft = (canonicalName, oldAlias, newAlias) => {
    const canonLower = String(canonicalName || "").trim().toLowerCase();
    if (!canonLower) return;
    const oldCleanLower = extractAliasPart(oldAlias, canonicalName).toLowerCase();
    const cleanNew = extractAliasPart(newAlias, canonicalName);
    const shouldMatchBlank = Boolean(cleanNew) && !oldCleanLower;

    const applyToRow = (r) => {
      if (!r || String(r.itemName || "").trim().toLowerCase() !== canonLower) return r;
      const rowAliasClean = extractAliasPart(r.aliasName || "", r.itemName);
      const rowAliasLower = rowAliasClean.toLowerCase();
      const matches = oldCleanLower
        ? rowAliasLower === oldCleanLower || (!rowAliasLower && Boolean(cleanNew))
        : !rowAliasLower || shouldMatchBlank;
      if (!matches) return r;
      const nextDisplay = cleanNew ? formatAliasDisplayName(cleanNew, r.itemName) : r.itemName;
      return {
        ...r,
        aliasName: cleanNew,
        displayItemName: nextDisplay
      };
    };

    setDraftItems(prev => prev.map(r => (r.locked ? r : applyToRow(r))));
    setItemInput(prev => {
      if (String(prev.itemName || "").trim().toLowerCase() !== canonLower) return prev;
      const nextRow = applyToRow(prev);
      return nextRow === prev ? prev : nextRow;
    });
  };

  useEffect(() => {
    const prevList = prevAliasesRef.current || [];
    const nextList = masters?.aliases || [];
    const prevById = new Map(prevList.map(a => [a.id, a]));
    const nextById = new Map(nextList.map(a => [a.id, a]));

    for (const nextAl of nextList) {
      const prevAl = prevById.get(nextAl.id);
      if (!prevAl) {
        syncAliasAcrossCurrentDraft(nextAl.canonicalItemName, "", nextAl.aliasName);
      } else if (
        prevAl.aliasName !== nextAl.aliasName ||
        String(prevAl.canonicalItemName || "").toLowerCase() !== String(nextAl.canonicalItemName || "").toLowerCase()
      ) {
        if (String(prevAl.canonicalItemName || "").toLowerCase() === String(nextAl.canonicalItemName || "").toLowerCase()) {
          syncAliasAcrossCurrentDraft(nextAl.canonicalItemName, prevAl.aliasName, nextAl.aliasName);
        } else {
          syncAliasAcrossCurrentDraft(prevAl.canonicalItemName, prevAl.aliasName, "");
          syncAliasAcrossCurrentDraft(nextAl.canonicalItemName, "", nextAl.aliasName);
        }
      }
    }

    for (const prevAl of prevList) {
      if (!nextById.has(prevAl.id)) {
        syncAliasAcrossCurrentDraft(prevAl.canonicalItemName, prevAl.aliasName, "");
      }
    }

    prevAliasesRef.current = nextList;
  }, [masters?.aliases]);

  const handleQuickEnterAddWithoutQty = (selectedVal) => {
    const cleanSelected = String(selectedVal || "").trim();
    const now = Date.now();
    if (
      cleanSelected &&
      lastQuickAddRef.current.value === cleanSelected.toLowerCase() &&
      now - lastQuickAddRef.current.ts < 200
    ) {
      return;
    }
    lastQuickAddRef.current = { value: cleanSelected.toLowerCase(), ts: now };
    setFormError("");
    const resolved = resolveSelectedItemInput(selectedVal, "");
    if (!resolved) {
      setFormError("Selected Item Name must be from the list or added via \"+ New Item\".");
      return;
    }
    const { canonicalItem, aliasName, displayItemName } = resolved;
    const resolvedCategory = String(canonicalItem.category || "General").trim();
    const typedCust = Number(itemInput.customerQty);
    const initialCust = itemInput.customerQty !== "" && Number.isFinite(typedCust) && typedCust >= 0 ? typedCust : "";
    const typedRecv = Number(itemInput.qtyReceived);
    const initialRecv = itemInput.qtyReceived !== "" && Number.isFinite(typedRecv) && typedRecv > 0 ? typedRecv : "";
    const typedOw = Number(itemInput.owQty);
    const initialOw = itemInput.owQty !== "" && Number.isFinite(typedOw) && typedOw > 0 ? typedOw : "";
    const newRow = {
      id: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      itemName: canonicalItem.name,
      aliasName,
      displayItemName,
      category: resolvedCategory,
      customerQty: initialCust,
      qtyReceived: initialRecv,
      owQty: initialOw,
      remarks: String(itemInput.remarks || "").trim()
    };
    insertRowAtTarget(newRow);
    setItemInput(createEmptyItemDraft());
    setTimeout(() => itemSelectTriggerRef.current?.focus(), 20);
  };

  const handleOpenItemModal = (tab = "new", prefillCanonical = "") => {
    setAliasModalError("");
    setAliasModalSuccess("");
    setEditingAliasId(null);
    setNewItemModalTab(tab);
    setAliasCreateForm({
      canonicalItemName: prefillCanonical || itemInput.itemName || "",
      aliasName: ""
    });
    setShowNewItemModal(true);
  };

  const handleCreateAliasFromModal = async (e, selectAfterSave = false) => {
    e.preventDefault();
    if (!onAddItemAlias) return;
    setAliasModalError("");
    setAliasModalSuccess("");
    if (!aliasCreateForm.canonicalItemName || !aliasCreateForm.aliasName.trim()) {
      setAliasModalError("Select an existing item and enter the Different/Alias name.");
      return;
    }
    setSavingAliasModal(true);
    try {
      const res = await onAddItemAlias({
        canonicalItemName: aliasCreateForm.canonicalItemName,
        aliasName: aliasCreateForm.aliasName.trim()
      });
      if (!res.success) {
        setAliasModalError(res.error || "Failed to save alias.");
        return;
      }
      const matchedItem = itemsLookup.get(aliasCreateForm.canonicalItemName.toLowerCase());
      const canonical = matchedItem ? matchedItem.name : aliasCreateForm.canonicalItemName;
      const cleanAlias = extractAliasPart(res.alias?.aliasName || aliasCreateForm.aliasName, canonical);
      const disp = res.alias?.displayName || formatAliasDisplayName(cleanAlias, canonical);
      syncAliasAcrossCurrentDraft(canonical, "", cleanAlias);
      setAliasModalSuccess(`Saved "${disp}" (maps to "${canonical}"). All related items updated.`);
      setAliasCreateForm(prev => ({ ...prev, aliasName: "" }));
      if (selectAfterSave && pageMode === "create") {
        setItemInput(prev => ({
          ...prev,
          itemName: matchedItem ? matchedItem.name : aliasCreateForm.canonicalItemName,
          aliasName: cleanAlias,
          displayItemName: disp,
          category: matchedItem ? (matchedItem.category || "") : prev.category
        }));
        setShowNewItemModal(false);
        setTimeout(() => customerQtyInputRef.current?.focus(), 20);
      }
    } finally {
      setSavingAliasModal(false);
    }
  };

  const handleSaveEditedAlias = async (id) => {
    if (!onUpdateItemAlias) return;
    setAliasModalError("");
    setAliasModalSuccess("");
    if (!editingAliasForm.canonicalItemName || !editingAliasForm.aliasName.trim()) {
      setAliasModalError("Existing item and Different/Alias name are required.");
      return;
    }
    const existingAlias = (masters?.aliases || []).find(a => a.id === id);
    setSavingAliasModal(true);
    try {
      const res = await onUpdateItemAlias(id, {
        canonicalItemName: editingAliasForm.canonicalItemName,
        aliasName: editingAliasForm.aliasName.trim()
      });
      if (!res.success) {
        setAliasModalError(res.error || "Failed to update alias.");
        return;
      }
      const nextCanonical = editingAliasForm.canonicalItemName;
      const nextAlias = extractAliasPart(res.alias?.aliasName || editingAliasForm.aliasName, nextCanonical);
      if (existingAlias && String(existingAlias.canonicalItemName || "").toLowerCase() !== String(nextCanonical || "").toLowerCase()) {
        syncAliasAcrossCurrentDraft(existingAlias.canonicalItemName, existingAlias.aliasName, "");
        syncAliasAcrossCurrentDraft(nextCanonical, "", nextAlias);
      } else {
        syncAliasAcrossCurrentDraft(nextCanonical, existingAlias?.aliasName || "", nextAlias);
      }
      const oldDisp = res.alias?.displayName || formatAliasDisplayName(nextAlias, nextCanonical);
      setEditingAliasId(null);
      setAliasModalSuccess(`Updated alias to "${oldDisp}" across all related items.`);
    } finally {
      setSavingAliasModal(false);
    }
  };

  const handleDeleteAliasFromModal = async (al) => {
    if (!onDeleteItemAlias) return;
    if (!window.confirm(`Delete alias "${al.displayName}"?`)) return;
    setAliasModalError("");
    setAliasModalSuccess("");
    setSavingAliasModal(true);
    try {
      const res = await onDeleteItemAlias(al.id);
      if (!res.success) {
        setAliasModalError(res.error || "Failed to delete alias.");
        return;
      }
      syncAliasAcrossCurrentDraft(al.canonicalItemName, al.aliasName, "");
      setAliasModalSuccess(`Removed alias "${al.displayName}" from all related items.`);
    } finally {
      setSavingAliasModal(false);
    }
  };

  const handleSaveInlineRowAlias = async (idx) => {
    const row = draftItems[idx];
    if (!row || row.locked) {
      setEditingRowAliasIdx(null);
      return;
    }
    const oldRowAlias = extractAliasPart(row.aliasName || "", row.itemName);
    const normalizedAlias = extractAliasPart(editingRowAliasValue, row.itemName);

    syncAliasAcrossCurrentDraft(row.itemName, oldRowAlias, normalizedAlias);
    setEditingRowAliasIdx(null);
    setEditingRowAliasValue("");

    const canonLower = String(row.itemName || "").trim().toLowerCase();
    const matchedAlias =
      (masters?.aliases || []).find(
        a =>
          String(a.canonicalItemName || "").trim().toLowerCase() === canonLower &&
          (!oldRowAlias || String(a.aliasName || "").trim().toLowerCase() === oldRowAlias.toLowerCase())
      ) ||
      (masters?.aliases || []).find(
        a => String(a.canonicalItemName || "").trim().toLowerCase() === canonLower
      );

    if (normalizedAlias) {
      if (matchedAlias && onUpdateItemAlias) {
        await onUpdateItemAlias(matchedAlias.id, {
          canonicalItemName: row.itemName,
          aliasName: normalizedAlias
        });
      } else if (onAddItemAlias) {
        await onAddItemAlias({
          canonicalItemName: row.itemName,
          aliasName: normalizedAlias
        });
      }
    } else if (matchedAlias && onDeleteItemAlias) {
      await onDeleteItemAlias(matchedAlias.id);
    }
  };

  const handleCreateNewPartySubmit = async (e) => {
    e.preventDefault();
    if (!onAddCustomParty) return;
    setFormError("");
    if (!newPartyForm.name.trim()) {
      setFormError("Enter the new Party Name.");
      return;
    }
    setSavingNewParty(true);
    try {
      const res = await onAddCustomParty({
        name: newPartyForm.name.trim(),
        city: newPartyForm.city.trim(),
        state: newPartyForm.state.trim(),
        phone: newPartyForm.phone.trim()
      });
      if (!res.success) {
        setFormError(res.error || "Failed to add new party.");
        return;
      }
      const chosen = res.resolvedName || res.party?.name || newPartyForm.name.trim();
      setHeader(prev => ({ ...prev, partyName: chosen }));
      setFormSuccess(
        res.message || `Added new party "${chosen}" (saved in staging table for Admin merge).`
      );
      setNewPartyForm({ name: "", city: "", state: "", phone: "" });
      setShowNewPartyModal(false);
    } finally {
      setSavingNewParty(false);
    }
  };

  const handleCreateNewItemSubmit = async (e) => {
    e.preventDefault();
    if (!onAddCustomItem) return;
    setFormError("");
    if (!newItemForm.name.trim()) {
      setFormError("Enter the new Item Name.");
      return;
    }
    setSavingNewItem(true);
    try {
      const res = await onAddCustomItem({
        name: newItemForm.name.trim(),
        category: newItemForm.category.trim() || "General",
        unit: newItemForm.unit.trim() || "Pcs"
      });
      if (!res.success) {
        setFormError(res.error || "Failed to add new item.");
        return;
      }
      const chosenName = res.resolvedName || res.item?.name || newItemForm.name.trim();
      const chosenCat = res.resolvedCategory || res.item?.category || newItemForm.category.trim() || "General";
      setItemInput(prev => ({
        ...prev,
        itemName: chosenName,
        aliasName: "",
        displayItemName: chosenName,
        category: chosenCat
      }));
      setFormSuccess(
        res.message || `Added new item "${chosenName}" (saved in staging table for Admin merge).`
      );
      setNewItemForm({ name: "", category: "", unit: "Pcs" });
      setShowNewItemModal(false);
    } finally {
      setSavingNewItem(false);
    }
  };

  const handleUpdateDraftItemField = (index, field, val) => {
    setDraftItems(prev =>
      prev.map((row, i) => (i === index && !row.locked ? { ...row, [field]: val } : row))
    );
  };

  const handleUpdateDraftItemSelection = (index, selectedVal) => {
    const cleanVal = String(selectedVal || "").trim();
    if (!cleanVal) return;
    const matchedAlias = aliasLookup.get(cleanVal.toLowerCase());
    if (matchedAlias) {
      const canonical = itemsLookup.get(String(matchedAlias.canonicalItemName || "").toLowerCase());
      const canonName = canonical ? canonical.name : matchedAlias.canonicalItemName;
      const disp = formatAliasDisplayName(matchedAlias.aliasName, canonName);
      const cat = canonical ? (canonical.category || "") : (matchedAlias.category || "");
      setDraftItems(prev =>
        prev.map((row, i) =>
          i === index && !row.locked
            ? {
                ...row,
                itemName: canonName,
                aliasName: matchedAlias.aliasName || "",
                displayItemName: disp,
                category: cat || row.category || "General"
              }
            : row
        )
      );
      return;
    }
    const matched = itemsLookup.get(cleanVal.toLowerCase());
    setDraftItems(prev =>
      prev.map((row, i) =>
        i === index && !row.locked
          ? {
              ...row,
              itemName: matched ? matched.name : cleanVal,
              aliasName: "",
              displayItemName: matched ? matched.name : cleanVal,
              category: matched ? (matched.category || "General") : (row.category || "General")
            }
          : row
      )
    );
  };

  const handleInsertBlankRowAt = (targetIdx) => {
    const newId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const safeIdx = Math.max(0, Math.min(targetIdx, draftItems.length));
    const blankRow = {
      id: newId,
      itemName: "",
      aliasName: "",
      displayItemName: "",
      category: "",
      customerQty: "",
      qtyReceived: "",
      owQty: "",
      remarks: "",
      locked: false
    };
    setDraftItems(prev => {
      const next = [...prev];
      next.splice(safeIdx, 0, blankRow);
      return next;
    });
    setTimeout(() => {
      tableCellRefs.current[`${safeIdx}:itemName`]?.focus();
    }, 30);
  };

  const handleRemoveDraftItem = (index) => {
    const target = draftItems[index];
    if (!target || target.locked) return;
    setDraftItems(prev => prev.filter((_, i) => i !== index));
    if (target.id) {
      setSelectedRowIds(prev => prev.filter(id => id !== target.id));
    }
  };

  const handleToggleSelectAllRows = () => {
    if (allRowsSelected) {
      setSelectedRowIds([]);
    } else {
      setSelectedRowIds(editableDraftItems.map(r => r.id));
    }
    lastSelectedIdxRef.current = null;
  };

  const handleToggleRowSelection = (idx, rowId, shiftKey = false) => {
    if (draftItems[idx]?.locked) return;
    if (shiftKey && lastSelectedIdxRef.current !== null && lastSelectedIdxRef.current !== idx) {
      const start = Math.min(lastSelectedIdxRef.current, idx);
      const end = Math.max(lastSelectedIdxRef.current, idx);
      const rangeIds = draftItems.slice(start, end + 1).filter(r => !r.locked).map(r => r.id);
      setSelectedRowIds(prev => Array.from(new Set([...prev, ...rangeIds])));
    } else {
      setSelectedRowIds(prev =>
        prev.includes(rowId) ? prev.filter(id => id !== rowId) : [...prev, rowId]
      );
      lastSelectedIdxRef.current = idx;
    }
  };

  const handleBulkApplyField = (field, value) => {
    if (selectedIdSet.size === 0) return;
    setDraftItems(prev =>
      prev.map(row => (!row.locked && selectedIdSet.has(row.id) ? { ...row, [field]: value } : row))
    );
  };

  const handleBulkRemoveSelected = () => {
    if (selectedIdSet.size === 0) return;
    setDraftItems(prev => prev.filter(row => row.locked || !selectedIdSet.has(row.id)));
    setSelectedRowIds([]);
    lastSelectedIdxRef.current = null;
  };

  const handleFillDownSelected = (fields = ["customerQty", "qtyReceived", "owQty", "remarks"]) => {
    if (selectedIdSet.size < 2) return;
    const firstSelectedRow = draftItems.find(r => !r.locked && selectedIdSet.has(r.id));
    if (!firstSelectedRow) return;
    setDraftItems(prev =>
      prev.map(row => {
        if (row.locked || !selectedIdSet.has(row.id)) return row;
        const next = { ...row };
        for (const f of fields) {
          next[f] = firstSelectedRow[f];
        }
        return next;
      })
    );
  };

  const handleCellCtrlD = (e, idx, field) => {
    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      const direction = e.shiftKey ? -1 : 1;
      let nextIdx = -1;
      for (let i = idx + direction; i >= 0 && i < draftItems.length; i += direction) {
        if (!draftItems[i]?.locked) {
          nextIdx = i;
          break;
        }
      }
      if (nextIdx !== -1) {
        const targetEl = tableCellRefs.current[`${nextIdx}:${field}`];
        if (targetEl) {
          targetEl.focus();
          if (typeof targetEl.select === "function") targetEl.select();
        }
      }
      return;
    }

    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "d") return;
    e.preventDefault();
    e.stopPropagation();

    const row = draftItems[idx];
    if (!row || row.locked) return;

    if (selectedIdSet.size >= 2 && selectedIdSet.has(row.id)) {
      const sourceRow = draftItems.find(r => !r.locked && selectedIdSet.has(r.id)) || row;
      setDraftItems(prev =>
        prev.map(r => (!r.locked && selectedIdSet.has(r.id) ? { ...r, [field]: sourceRow[field] } : r))
      );
      return;
    }

    if (idx > 0) {
      const aboveVal = draftItems[idx - 1]?.[field];
      setDraftItems(prev =>
        prev.map((r, i) => (i === idx && !r.locked ? { ...r, [field]: aboveVal } : r))
      );
    }
  };

  const validateHeader = (isDraftMode = false) => {
    const cleanRepNo = String(header.replacementNo || "").trim();
    if (!cleanRepNo) return "Replacement No is required.";
    const duplicate = (batches || []).find(
      b => b.id !== editingBatchIdRef.current && String(b.replacementNo || "").trim().toLowerCase() === cleanRepNo.toLowerCase()
    );
    if (duplicate) {
      return `Replacement No "${cleanRepNo}" already exists. Replacement No must be unique.`;
    }
    if (!isDraftMode) {
      if (!header.partyName) return "Party Name is required (select from existing database).";
      const pQty = Number(header.parcelQty);
      if (!Number.isFinite(pQty) || pQty <= 0) return "Parcel / Carton Qty must be greater than 0.";
      if (!header.receiveDate) return "Receive Date is required.";
    } else if (header.parcelQty !== "" && header.parcelQty !== null && header.parcelQty !== undefined) {
      const pQty = Number(header.parcelQty);
      if (!Number.isFinite(pQty) || pQty < 0) return "Parcel / Carton Qty cannot be negative.";
    }
    return null;
  };

  const buildCurrentPreviewBatch = () => {
    let itemsToPreview = [...draftItems].filter(r => Boolean(r.itemName));
    if (itemInput.itemName && (Number(itemInput.qtyReceived) > 0 || Number(itemInput.customerQty) > 0)) {
      const resolved = resolveSelectedItemInput(itemInput.displayItemName || itemInput.itemName, itemInput.aliasName);
      if (resolved) {
        const pendingRow = {
          itemName: resolved.canonicalItem.name,
          aliasName: resolved.aliasName,
          displayItemName: resolved.displayItemName,
          category: String(itemInput.category || resolved.canonicalItem.category || "").trim(),
          customerQty: itemInput.customerQty === "" ? null : Number(itemInput.customerQty),
          qtyReceived: Number(itemInput.qtyReceived) || 0,
          qty: Number(itemInput.qtyReceived) || 0,
          owQty: itemInput.owQty === "" ? 0 : Number(itemInput.owQty) || 0,
          rplcQty: calcRplcQty(itemInput.qtyReceived, itemInput.owQty),
          remarks: String(itemInput.remarks || "").trim()
        };
        if (insertAtIndex !== null && insertAtIndex >= 0 && insertAtIndex <= itemsToPreview.length) {
          itemsToPreview.splice(insertAtIndex, 0, pendingRow);
        } else {
          itemsToPreview.push(pendingRow);
        }
      }
    }
    return {
      partyName: header.partyName,
      replacementNo: header.replacementNo,
      parcelQty: header.parcelQty,
      receiveDate: header.receiveDate,
      openDate: header.openDate,
      openTime: header.openTime,
      items: itemsToPreview
    };
  };

  const handleSave = async (actionMode) => {
    setFormError("");
    setFormSuccess("");
    const isDraftMode = actionMode === "draft";
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    if (autosavePromiseRef.current) {
      await autosavePromiseRef.current;
    }
    const headerErr = validateHeader(isDraftMode);
    if (headerErr) {
      setFormError(headerErr);
      return;
    }

    let itemsToSave = [...draftItems];
    if (itemInput.itemName && (Number(itemInput.qtyReceived) > 0 || Number(itemInput.customerQty) > 0)) {
      const resolved = resolveSelectedItemInput(itemInput.displayItemName || itemInput.itemName, itemInput.aliasName);
      if (resolved) {
        const resolvedCat = String(itemInput.category || resolved.canonicalItem.category || "").trim();
        if (!resolvedCat) {
          setFormError(`Select a Category for "${resolved.displayItemName}".`);
          return;
        }
        const pendingRow = {
          id: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          itemName: resolved.canonicalItem.name,
          aliasName: resolved.aliasName,
          displayItemName: resolved.displayItemName,
          category: resolvedCat,
          customerQty: itemInput.customerQty === "" ? "" : Number(itemInput.customerQty),
          qtyReceived: Number(itemInput.qtyReceived) || 0,
          owQty: itemInput.owQty === "" ? "" : Number(itemInput.owQty) || 0,
          remarks: String(itemInput.remarks || "").trim()
        };
        if (insertAtIndex !== null && insertAtIndex >= 0 && insertAtIndex <= itemsToSave.length) {
          itemsToSave.splice(insertAtIndex, 0, pendingRow);
        } else {
          itemsToSave.push(pendingRow);
        }
      }
    }

    if (!isDraftMode) {
      const blankRowIdx = itemsToSave.findIndex(r => !String(r.itemName || "").trim());
      if (blankRowIdx !== -1) {
        setFormError(`Row ${blankRowIdx + 1}: Select an FG Item Name or remove the empty row before saving.`);
        setTimeout(() => tableCellRefs.current[`${blankRowIdx}:itemName`]?.focus(), 10);
        return;
      }

      const badOwIdx = itemsToSave.findIndex(r => {
        const recv = Number(r.qtyReceived) || 0;
        const owN = Number(r.owQty) || 0;
        return owN < 0 || (recv > 0 && owN > recv);
      });
      if (badOwIdx !== -1) {
        const badRow = itemsToSave[badOwIdx];
        setFormError(`Row ${badOwIdx + 1} (${badRow.displayItemName || badRow.itemName}): OW Qty cannot be negative or exceed Qty Received.`);
        setTimeout(() => tableCellRefs.current[`${badOwIdx}:owQty`]?.focus(), 10);
        return;
      }
    } else {
      itemsToSave = itemsToSave.filter(r => String(r.itemName || "").trim() || String(r.displayItemName || "").trim());
    }

    if (actionMode === "submit") {
      if (itemsToSave.length === 0) {
        setFormError("Add at least one opened item before Final Submit to Rejection Store.");
        return;
      }
      const missingQtyIdx = itemsToSave.findIndex(r => !(Number(r.qtyReceived) > 0));
      if (missingQtyIdx !== -1) {
        const badRow = itemsToSave[missingQtyIdx];
        setFormError(`Row ${missingQtyIdx + 1} (${badRow.displayItemName || badRow.itemName}): Enter Qty Received (> 0) before Final Submit.`);
        setTimeout(() => tableCellRefs.current[`${missingQtyIdx}:qtyReceived`]?.focus(), 10);
        return;
      }
    }

    const activeBatchId = editingBatchIdRef.current;
    const { payload, signature } = buildDraftSavePayload(header, itemsToSave, persistedItemIdMapRef.current);
    setIsSaving(true);
    try {
      const res = await onSaveBatch({
        id: activeBatchId,
        action: actionMode,
        payload
      });
      if (!res.success) {
        setFormError(res.error || "Failed to save entry.");
        return;
      }
      if (actionMode === "submit") {
        autosaveSuppressedRef.current = true;
        setFormSuccess(`Replacement #${header.replacementNo} final submitted and sent to Rejection Store!`);
        resetForm();
        if (onNavigatePage) onNavigatePage("home", null);
      } else {
        const successLabel =
          actionMode === "append"
            ? `New items added to Final Submitted Replacement #${header.replacementNo}.`
            : actionMode === "admin_update"
            ? `Admin changes saved for Replacement #${header.replacementNo}.`
            : activeBatchId
            ? `Draft updated for Replacement #${header.replacementNo}. You have 5 days from Receive Date to finalize.`
            : `Saved as Draft for Replacement #${header.replacementNo}. Reopen anytime within 5 days to add more items or Final Submit.`;
        setFormSuccess(successLabel);
        if (res.batch) {
          persistedItemIdMapRef.current = new Map();
          lastSavedSignatureRef.current = signature;
          editingBatchIdRef.current = res.batch.id;
          editingBatchStatusRef.current = res.batch.status || "draft";
          setEditingBatchId(res.batch.id);
          setEditingBatchStatus(res.batch.status || "draft");
          const lockOldItems = Boolean(res.batch.status === "submitted" && !isSuperAdmin);
          setDraftItems(
            (res.batch.items || []).map(it => ({
              id: it.id,
              itemName: it.itemName,
              aliasName: it.aliasName || "",
              displayItemName: it.displayItemName || it.itemName,
              category: it.category,
              customerQty: it.customerQty === null || it.customerQty === undefined || it.customerQty === "" ? "" : Number(it.customerQty),
              qtyReceived: Number(it.qtyReceived ?? it.qty) || 0,
              owQty: parseOwInputValue(it.owQty, it.ow),
              remarks: it.remarks || "",
              locked: lockOldItems
            }))
          );
          setItemInput(createEmptyItemDraft());
          setInsertAtIndex(null);
          setSelectedRowIds([]);
          if (isDraftMode) {
            setAutosaveState({ status: "saved", text: "Saved", time: formatSavedClockTime() });
          }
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
      const pendencyText = b.pendency ? b.pendency.label : "Cleared";
      if ((b.items || []).length === 0) {
        rows.push({
          "Replacement No": b.replacementNo,
          "Party Name": b.partyName,
          "Parcel / Carton Qty": b.parcelQty,
          "Receive Date": b.receiveDate,
          "Open Date": b.openDate || "",
          "Time": b.openTime || "",
          "Status": b.status === "taken_in" ? "Taken by Store" : b.status === "submitted" ? "Pending at Store" : "Draft",
          "5-Day Pendency": pendencyText,
          "Item Name": "-",
          "Category": "-",
          "Customer Qty": 0,
          "Qty Received": 0,
          "OW": 0,
          "RPLC": 0,
          "Remarks": ""
        });
      } else {
        for (const it of b.items) {
          const recv = Number(it.qtyReceived ?? it.qty) || 0;
          const owNum = Number(it.owQty ?? 0) || 0;
          rows.push({
            "Replacement No": b.replacementNo,
            "Party Name": b.partyName,
            "Parcel / Carton Qty": b.parcelQty,
            "Receive Date": b.receiveDate,
            "Open Date": b.openDate || "",
            "Time": b.openTime || "",
            "Status": b.status === "taken_in" ? "Taken by Store" : b.status === "submitted" ? "Pending at Store" : "Draft",
            "5-Day Pendency": pendencyText,
            "Item Name": isSuperAdmin ? it.itemName : (it.displayItemName || it.itemName),
            "Category": it.category,
            "Customer Qty": it.customerQty ?? "",
            "Qty Received": recv,
            "OW": owNum,
            "RPLC": calcRplcQty(recv, owNum),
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

  const submitConfirmationDialog = confirmSubmitModal && (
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
            <div>
              <strong>Items:</strong> {confirmSubmitModal.batch.totalItemsCount} ({confirmSubmitModal.batch.totalQtyReceived ?? confirmSubmitModal.batch.totalQty} Qty Received
              {Number(confirmSubmitModal.batch.totalCustomerQty) > 0 ? `, ${confirmSubmitModal.batch.totalCustomerQty} Customer Qty` : ""}
              {Number(confirmSubmitModal.batch.totalOwQty) > 0 ? `, ${confirmSubmitModal.batch.totalOwQty} OW` : ""}, {confirmSubmitModal.batch.totalRplcQty ?? calcRplcQty(confirmSubmitModal.batch.totalQtyReceived ?? confirmSubmitModal.batch.totalQty, confirmSubmitModal.batch.totalOwQty)} RPLC)
            </div>
          </div>
        )}
        {confirmSubmitModal.mode === "editor" && (
          <div style={{ padding: "12px", borderRadius: "10px", background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-glass)", fontSize: "0.86rem", marginBottom: "16px" }}>
            <div><strong>Replacement No:</strong> {header.replacementNo}</div>
            <div><strong>Party:</strong> {header.partyName}</div>
            <div><strong>Items:</strong> {editorTotals.count + (itemInput.itemName && (Number(itemInput.qtyReceived) > 0 || Number(itemInput.customerQty) > 0) ? 1 : 0)}</div>
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmSubmitModal(null)}>
            Keep as Draft
          </button>
          <button type="button" className="btn btn-primary" onClick={handleConfirmSubmitModal}>
            <Send size={15} /> Confirm &amp; Send to Store
          </button>
        </div>
      </div>
    </div>
  );

  const newItemHelperDialog = showNewItemModal && (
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
      onClick={() => setShowNewItemModal(false)}
    >
      <div className="glass-panel" style={{ maxWidth: "620px", width: "100%", maxHeight: "90vh", overflowY: "auto", padding: "22px" }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h4 style={{ margin: 0, fontSize: "1.05rem" }}>
            {newItemModalTab === "new" ? "Add New Item" : "Link / Merge Name to Existing Item"}
          </h4>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setShowNewItemModal(false)}>
            <X size={14} />
          </button>
        </div>

        <div style={{ display: "flex", gap: "8px", marginBottom: "14px", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`btn btn-sm ${newItemModalTab === "new" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setNewItemModalTab("new")}
          >
            <Plus size={14} /> Create New Item
          </button>
          <button
            type="button"
            className={`btn btn-sm ${newItemModalTab === "alias" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setNewItemModalTab("alias")}
          >
            <Tag size={14} /> Link / Merge to Existing Item ({(masters?.aliases || []).length})
          </button>
        </div>

        {newItemModalTab === "new" ? (
          <>
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "12px" }}>
              Add a new item for Return entries. Admin can merge it with an existing catalog item later.
            </p>
            <form onSubmit={handleCreateNewItemSubmit} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div>
                <label className="form-label">Item Name *</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Enter new item name..."
                  value={newItemForm.name}
                  onChange={e => setNewItemForm(p => ({ ...p, name: e.target.value }))}
                  autoFocus
                  required
                />
              </div>
              <div>
                <label className="form-label">Category *</label>
                <input
                  type="text"
                  list="return-new-item-categories"
                  className="form-control form-control-sm"
                  placeholder="Select or type category (e.g. Polymer, Data Cable)"
                  value={newItemForm.category}
                  onChange={e => setNewItemForm(p => ({ ...p, category: e.target.value }))}
                  required
                />
                <datalist id="return-new-item-categories">
                  {categoryOptions.map(c => (
                    <option key={c.value} value={c.value} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="form-label">Unit</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Pcs"
                  value={newItemForm.unit}
                  onChange={e => setNewItemForm(p => ({ ...p, unit: e.target.value }))}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "6px" }}>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setShowNewItemModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-sm btn-primary" disabled={savingNewItem}>
                  <Plus size={14} /> {savingNewItem ? "Saving..." : "Save & Select Item"}
                </button>
              </div>
            </form>
          </>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: 0 }}>
              Give an existing item (e.g. <strong>Dc104</strong>) a different Return name (e.g. <strong>Tarzan</strong> → <strong>Tarzan/Dc104</strong>). Only visible in Return &amp; Rejection; Admin exports &amp; table comparisons remain <strong>Dc104</strong>.
            </p>

            {aliasModalError && (
              <div className="alert-strip alert-danger" style={{ padding: "8px 12px", fontSize: "0.82rem" }}>
                <AlertTriangle size={14} /> <span>{aliasModalError}</span>
              </div>
            )}
            {aliasModalSuccess && (
              <div className="alert-strip" style={{ padding: "8px 12px", fontSize: "0.82rem", background: "rgba(16, 185, 129, 0.12)", border: "1px solid rgba(16, 185, 129, 0.35)", color: "#10b981" }}>
                <CheckCircle2 size={14} /> <span>{aliasModalSuccess}</span>
              </div>
            )}

            <form onSubmit={e => handleCreateAliasFromModal(e, pageMode === "create")} style={{ display: "grid", gridTemplateColumns: "1.3fr 1.1fr auto", gap: "8px", alignItems: "end" }}>
              <div>
                <label className="form-label" style={FILTER_LABEL_STYLE}>Existing Item *</label>
                <CustomSelect
                  value={aliasCreateForm.canonicalItemName}
                  onChange={val => setAliasCreateForm(p => ({ ...p, canonicalItemName: val || "" }))}
                  options={(masters?.items || []).map(it => ({
                    value: it.name,
                    label: it.name,
                    sublabel: it.category ? `Category: ${it.category}` : undefined
                  }))}
                  placeholder="Select existing item (e.g. Dc104)..."
                  searchable={true}
                  clearable={true}
                  portal={true}
                  size="md"
                  style={{ height: "34px" }}
                />
              </div>
              <div>
                <label className="form-label" style={FILTER_LABEL_STYLE}>Return Name (Alias) *</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  style={FILTER_CONTROL_STYLE}
                  placeholder="e.g. Tarzan"
                  value={aliasCreateForm.aliasName}
                  onChange={e => setAliasCreateForm(p => ({ ...p, aliasName: e.target.value }))}
                />
              </div>
              <button type="submit" className="btn btn-sm btn-primary" disabled={savingAliasModal} style={{ height: "34px", whiteSpace: "nowrap" }}>
                {pageMode === "create" ? "Save & Select" : "Save Alias"}
              </button>
            </form>

            {aliasCreateForm.canonicalItemName && aliasCreateForm.aliasName.trim() && (
              <div style={{ fontSize: "0.78rem", color: "#0284c7", fontWeight: 700 }}>
                Preview: {formatAliasDisplayName(aliasCreateForm.aliasName, aliasCreateForm.canonicalItemName)} (DB: {aliasCreateForm.canonicalItemName})
              </div>
            )}

            <div style={{ borderTop: "1px solid var(--border-glass)", paddingTop: "12px" }}>
              <div style={{ fontSize: "0.82rem", fontWeight: 700, marginBottom: "8px" }}>
                Saved Return Item Aliases ({(masters?.aliases || []).length})
              </div>
              {(masters?.aliases || []).length === 0 ? (
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>No aliases saved yet.</div>
              ) : (
                <div style={{ maxHeight: "240px", overflowY: "auto" }}>
                  <table className="table table-sm align-middle mb-0">
                    <thead>
                      <tr>
                        <th>Return Display</th>
                        <th>Existing Item</th>
                        <th style={{ textAlign: "right" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(masters?.aliases || []).map(al => {
                        const isEditing = editingAliasId === al.id;
                        return (
                          <tr key={al.id}>
                            <td>
                              {isEditing ? (
                                <input
                                  type="text"
                                  className="form-control form-control-sm"
                                  value={editingAliasForm.aliasName}
                                  onChange={e => setEditingAliasForm(p => ({ ...p, aliasName: e.target.value }))}
                                  placeholder="Alias name"
                                />
                              ) : (
                                <strong style={{ color: "var(--primary)" }}>{al.displayName}</strong>
                              )}
                            </td>
                            <td>
                              {isEditing ? (
                                <CustomSelect
                                  value={editingAliasForm.canonicalItemName}
                                  onChange={val => setEditingAliasForm(p => ({ ...p, canonicalItemName: val || "" }))}
                                  options={(masters?.items || []).map(it => ({ value: it.name, label: it.name }))}
                                  searchable={true}
                                  portal={true}
                                  size="sm"
                                />
                              ) : (
                                <span>{al.canonicalItemName}</span>
                              )}
                            </td>
                            <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                              {isEditing ? (
                                <div style={{ display: "inline-flex", gap: "4px" }}>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-primary"
                                    disabled={savingAliasModal}
                                    onClick={() => handleSaveEditedAlias(al.id)}
                                    style={{ padding: "2px 8px", fontSize: "0.72rem" }}
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-secondary"
                                    onClick={() => setEditingAliasId(null)}
                                    style={{ padding: "2px 6px", fontSize: "0.72rem" }}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div style={{ display: "inline-flex", gap: "4px" }}>
                                  {onUpdateItemAlias && (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-secondary"
                                      onClick={() => {
                                        setEditingAliasId(al.id);
                                        setEditingAliasForm({
                                          canonicalItemName: al.canonicalItemName,
                                          aliasName: al.aliasName
                                        });
                                      }}
                                      style={{ padding: "2px 7px", fontSize: "0.72rem" }}
                                      title="Edit alias"
                                    >
                                      <Edit3 size={12} /> Edit
                                    </button>
                                  )}
                                  {onDeleteItemAlias && (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-secondary"
                                      disabled={savingAliasModal}
                                      onClick={() => handleDeleteAliasFromModal(al)}
                                      style={{ color: "#ef4444", padding: "2px 6px", fontSize: "0.72rem" }}
                                      title="Delete alias"
                                    >
                                      <Trash2 size={12} />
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
          </div>
        )}
      </div>
    </div>
  );

  // ==================== NAMES & ALIASES PAGE ====================
  if (pageMode === "names") {
    return (
      <ReturnNamesManagerView
        masters={masters}
        onNavigatePage={onNavigatePage}
        onAddCustomParty={onAddCustomParty}
        onUpdateCustomParty={onUpdateCustomParty}
        onAddCustomItem={onAddCustomItem}
        onUpdateCustomItem={onUpdateCustomItem}
        onAddItemAlias={onAddItemAlias}
        onUpdateItemAlias={onUpdateItemAlias}
        onDeleteItemAlias={onDeleteItemAlias}
      />
    );
  }

  // ==================== SEPARATE CREATE / EDIT PAGE ====================
  if (pageMode === "create") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
        <div className="glass-panel" style={{ padding: "22px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "18px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <Package size={22} style={{ color: "var(--primary)" }} />
              <div>
                <h3 style={{ margin: 0, fontSize: "1.15rem", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <span>
                    {isPostSubmitAppendMode
                      ? "Add New Items to Finalized Entry"
                      : isAdminEditingFinalized
                      ? "Admin Full Edit — Finalized Return Entry"
                      : editingBatchId
                      ? "Edit Draft — Add More Items / Final Submit"
                      : "Create New Return Entry"}
                  </span>
                  {isPostSubmitAppendMode && (
                    <span className="badge" style={{ background: "rgba(56, 189, 248, 0.16)", color: "#38bdf8", fontSize: "0.72rem" }}>
                      <Lock size={11} style={{ marginRight: "4px" }} /> Header &amp; Old Items Locked
                    </span>
                  )}
                  {isAdminEditingFinalized && (
                    <span className="badge" style={{ background: "rgba(245, 158, 11, 0.16)", color: "#fbbf24", fontSize: "0.72rem" }}>
                      <ShieldCheck size={11} style={{ marginRight: "4px" }} /> Admin Full Edit
                    </span>
                  )}
                  {isAutosaveEnabled && (
                    <span
                      className="badge"
                      title="Every change saves automatically once Replacement No is entered"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        background:
                          autosaveState.status === "saved"
                            ? "rgba(16, 185, 129, 0.14)"
                            : autosaveState.status === "saving"
                            ? "rgba(56, 189, 248, 0.16)"
                            : autosaveState.status === "error"
                            ? "rgba(239, 68, 68, 0.16)"
                            : autosaveState.status === "waiting"
                            ? "rgba(245, 158, 11, 0.16)"
                            : "rgba(148, 163, 184, 0.14)",
                        color:
                          autosaveState.status === "saved"
                            ? "#10b981"
                            : autosaveState.status === "saving"
                            ? "#38bdf8"
                            : autosaveState.status === "error"
                            ? "#f87171"
                            : autosaveState.status === "waiting"
                            ? "#fbbf24"
                            : "var(--text-muted)"
                      }}
                    >
                      {autosaveState.status === "saving" && <RefreshCw size={11} className="spin-animation" />}
                      {autosaveState.status === "saved" && <CheckCircle2 size={11} />}
                      {autosaveState.status === "error" && <AlertTriangle size={11} />}
                      {(autosaveState.status === "idle" || autosaveState.status === "waiting") && <Clock size={11} />}
                      <span>
                        {autosaveState.status === "saved" && autosaveState.time
                          ? `Saved ${autosaveState.time}`
                          : autosaveState.text}
                      </span>
                    </span>
                  )}
                </h3>
                <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                  {isPostSubmitAppendMode
                    ? "Existing items, quantities, and header details are locked after Final Submit. You can add new items below."
                    : `Party Name & FG Item Name are loaded strictly from existing database (${partyOptions.length} parties, ${itemOptions.length} FG items)`}
                </span>
              </div>
            </div>
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
              {(header.partyName || header.replacementNo || draftItems.length > 0) && (
                <>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => downloadReturnDetailPdf(buildCurrentPreviewBatch())}
                    title="Download Replacement Detail PDF (Customer Qty, Received, Diff, O/W, RPLC)"
                    style={{ borderColor: "rgba(56, 189, 248, 0.45)", color: "#38bdf8", fontWeight: 700 }}
                  >
                    <FileDown size={14} /> Detail PDF
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => downloadReturnBatchPdf(buildCurrentPreviewBatch())}
                    title="Download Store RPLC PDF (Model, Category, RPLC, Location)"
                    style={{ borderColor: "rgba(16, 185, 129, 0.45)", color: "#10b981", fontWeight: 700 }}
                  >
                    <FileDown size={14} /> RPLC PDF
                  </button>
                </>
              )}
              {editingBatchId && (
                <button type="button" className="btn btn-sm btn-secondary" onClick={resetForm}>
                  <Plus size={14} /> Clear / New Entry
                </button>
              )}
              {onAddItemAlias && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => handleOpenItemModal("alias", "")}
                style={{ borderColor: "rgba(56, 189, 248, 0.45)", color: "#38bdf8", fontWeight: 700 }}
              >
                <Tag size={14} /> Item Aliases ({(masters?.aliases || []).length})
              </button>
            )}
            {onNavigatePage && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={async () => {
                    await flushAutosaveNow();
                    onNavigatePage("home", null);
                  }}
                >
                  <ArrowLeft size={14} /> Back to Return Reports
                </button>
              )}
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

          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "14px", alignItems: "end" }}>
              <div style={{ gridColumn: "span 2", minWidth: "240px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>Party Name *</label>
                  {!isPostSubmitAppendMode && onAddCustomParty && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => setShowNewPartyModal(true)}
                      style={{ padding: "2px 8px", fontSize: "0.73rem", borderColor: "rgba(56, 189, 248, 0.45)", color: "#38bdf8", fontWeight: 700 }}
                    >
                      <Plus size={12} /> New Party
                    </button>
                  )}
                </div>
                <CustomSelect
                  value={header.partyName}
                  onChange={val => setHeader(prev => ({ ...prev, partyName: val }))}
                  options={partyOptions}
                  placeholder={partyOptions.length ? "Search & select Party Name..." : "No parties found in DB"}
                  searchable={true}
                  clearable={!isPostSubmitAppendMode}
                  disabled={isPostSubmitAppendMode}
                  portal={true}
                  displayCustomValue={false}
                  style={{ height: "40px" }}
                />
              </div>

              <div>
                <label className="form-label">Replacement No *</label>
                <input
                  type="text"
                  className="form-control"
                  style={FORM_FIELD_STYLE}
                  placeholder="e.g. REP-2026-001"
                  value={header.replacementNo}
                  disabled={isPostSubmitAppendMode}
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
                  style={FORM_FIELD_STYLE}
                  placeholder="e.g. 5"
                  value={header.parcelQty}
                  disabled={isPostSubmitAppendMode}
                  onChange={e => setHeader(prev => ({ ...prev, parcelQty: e.target.value }))}
                />
              </div>

              <div>
                <label className="form-label">Receive Date *</label>
                <input
                  type="date"
                  className="form-control"
                  style={FORM_FIELD_STYLE}
                  value={header.receiveDate}
                  disabled={isPostSubmitAppendMode}
                  onChange={e => setHeader(prev => ({ ...prev, receiveDate: e.target.value }))}
                />
              </div>

              <div>
                <label className="form-label">Open Date</label>
                <input
                  type="date"
                  className="form-control"
                  style={FORM_FIELD_STYLE}
                  value={header.openDate}
                  disabled={isPostSubmitAppendMode}
                  onChange={e => setHeader(prev => ({ ...prev, openDate: e.target.value }))}
                />
              </div>

              <div>
                <label className="form-label">Time</label>
                <div style={{ display: "flex", gap: "6px" }}>
                  <input
                    type="time"
                    className="form-control"
                    style={FORM_FIELD_STYLE}
                    value={header.openTime}
                    disabled={isPostSubmitAppendMode}
                    onChange={e => setHeader(prev => ({ ...prev, openTime: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    style={{ height: "40px", minHeight: "40px" }}
                    title="Set current time"
                    disabled={isPostSubmitAppendMode}
                    onClick={() => setHeader(prev => ({ ...prev, openTime: getCurrentTimeStr() }))}
                  >
                    <Clock size={14} />
                  </button>
                </div>
              </div>
            </div>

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
              </div>

              {draftItems.length > 0 && (
                <div style={{ marginBottom: "16px" }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "10px",
                      padding: "10px 12px",
                      marginBottom: "8px",
                      borderRadius: "10px",
                      background: selectedIdSet.size > 0 ? "rgba(56, 189, 248, 0.1)" : "rgba(148, 163, 184, 0.08)",
                      border: selectedIdSet.size > 0 ? "1px solid rgba(56, 189, 248, 0.4)" : "1px solid var(--border-glass)"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", fontSize: "0.8rem" }}>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", fontWeight: 700, margin: 0 }}>
                        <input
                          ref={selectAllCheckboxRef}
                          type="checkbox"
                          checked={allRowsSelected}
                          onChange={handleToggleSelectAllRows}
                          style={{ width: "15px", height: "15px", cursor: "pointer" }}
                        />
                        <span>
                          {selectedIdSet.size > 0
                            ? `${selectedIdSet.size} of ${editableDraftItems.length} selected`
                            : "Select Multiple Rows"}
                        </span>
                      </label>
                      {selectedIdSet.size > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          onClick={() => setSelectedRowIds([])}
                          style={{ padding: "2px 8px", fontSize: "0.74rem" }}
                        >
                          Clear
                        </button>
                      )}
                      <span style={{ color: "var(--text-muted)", fontSize: "0.75rem" }}>
                        Tip: Use <strong>Ctrl + D</strong> in Customer Qty, Qty Received, OW, or Remarks to fill down
                      </span>
                    </div>

                    {selectedIdSet.size > 0 && (
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            className="form-control form-control-sm"
                            placeholder="Bulk Cust Qty"
                            value={bulkCustomerQtyInput}
                            onChange={e => setBulkCustomerQtyInput(e.target.value)}
                            style={{ width: "100px" }}
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => {
                              const n = Number(bulkCustomerQtyInput);
                              if (bulkCustomerQtyInput !== "" && Number.isFinite(n) && n >= 0) {
                                handleBulkApplyField("customerQty", n);
                                setBulkCustomerQtyInput("");
                              }
                            }}
                            style={{ padding: "4px 8px", fontSize: "0.75rem" }}
                          >
                            Apply Cust
                          </button>
                        </div>

                        <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            className="form-control form-control-sm"
                            placeholder="Bulk Recv Qty"
                            value={bulkQtyReceivedInput}
                            onChange={e => setBulkQtyReceivedInput(e.target.value)}
                            style={{ width: "102px" }}
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => {
                              const n = Number(bulkQtyReceivedInput);
                              if (Number.isFinite(n) && n > 0) {
                                handleBulkApplyField("qtyReceived", n);
                                setBulkQtyReceivedInput("");
                              }
                            }}
                            style={{ padding: "4px 8px", fontSize: "0.75rem" }}
                          >
                            Apply Recv
                          </button>
                        </div>

                        <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            className="form-control form-control-sm"
                            placeholder="Bulk OW Qty"
                            value={bulkOwQtyInput}
                            onChange={e => setBulkOwQtyInput(e.target.value)}
                            style={{ width: "96px" }}
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => {
                              const n = Number(bulkOwQtyInput);
                              if (bulkOwQtyInput !== "" && Number.isFinite(n) && n >= 0) {
                                handleBulkApplyField("owQty", n > 0 ? n : "");
                                setBulkOwQtyInput("");
                              }
                            }}
                            style={{ padding: "4px 8px", fontSize: "0.75rem" }}
                          >
                            Apply OW
                          </button>
                        </div>

                        <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            placeholder="Bulk Remarks"
                            value={bulkRemarksInput}
                            onChange={e => setBulkRemarksInput(e.target.value)}
                            style={{ width: "130px" }}
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => {
                              handleBulkApplyField("remarks", bulkRemarksInput.trim());
                              setBulkRemarksInput("");
                            }}
                            style={{ padding: "4px 8px", fontSize: "0.75rem" }}
                          >
                            Apply Remarks
                          </button>
                        </div>

                        {selectedIdSet.size >= 2 && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => handleFillDownSelected(["customerQty", "qtyReceived", "owQty", "remarks"])}
                            title="Copy Customer Qty, Qty Received, OW, and Remarks from first selected row down to all selected rows (Ctrl+D)"
                            style={{ padding: "4px 10px", fontSize: "0.75rem", fontWeight: 700 }}
                          >
                            Fill Down (Ctrl+D)
                          </button>
                        )}

                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          onClick={handleBulkRemoveSelected}
                          title="Remove selected rows"
                          style={{ color: "#ef4444", padding: "4px 8px", fontSize: "0.75rem" }}
                        >
                          <Trash2 size={13} /> Delete ({selectedIdSet.size})
                        </button>
                      </div>
                    )}
                  </div>

                  <div
                    style={{ overflowX: "auto" }}
                    onKeyDown={e => {
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && selectedIdSet.size >= 2) {
                        e.preventDefault();
                        handleFillDownSelected(["customerQty", "qtyReceived", "owQty", "remarks"]);
                      }
                    }}
                  >
                    <table className="table table-sm align-middle" style={{ marginBottom: 0 }}>
                      <thead>
                        <tr>
                          <th style={{ width: "38px", textAlign: "center" }}>
                            <input
                              type="checkbox"
                              checked={allRowsSelected}
                              onChange={handleToggleSelectAllRows}
                              title="Select / Deselect All"
                              style={{ width: "15px", height: "15px", cursor: "pointer" }}
                            />
                          </th>
                          <th>#</th>
                          <th style={{ minWidth: "220px" }}>Item Name</th>
                          <th>Category</th>
                          <th style={{ width: "105px" }}>Customer Qty</th>
                          <th style={{ width: "105px" }}>Qty Received</th>
                          <th style={{ width: "95px" }}>OW</th>
                          <th style={{ width: "85px", textAlign: "center" }}>RPLC</th>
                          <th style={{ minWidth: "130px" }}>Remarks</th>
                          <th style={{ width: "120px", textAlign: "center" }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {draftItems.map((row, idx) => {
                          const isSelected = selectedIdSet.has(row.id);
                          const isLocked = Boolean(row.locked);
                          const canInsertAround = !isPostSubmitAppendMode;
                          return (
                            <tr
                              key={row.id || idx}
                              style={isSelected ? { backgroundColor: "rgba(56, 189, 248, 0.08)" } : undefined}
                            >
                              <td style={{ textAlign: "center" }}>
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  disabled={isLocked}
                                  onChange={e => handleToggleRowSelection(idx, row.id, e.nativeEvent?.shiftKey)}
                                  onClick={e => {
                                    if (!isLocked && e.shiftKey && lastSelectedIdxRef.current !== null && lastSelectedIdxRef.current !== idx) {
                                      e.preventDefault();
                                      handleToggleRowSelection(idx, row.id, true);
                                    }
                                  }}
                                  title={isLocked ? "Locked after Final Submit" : "Select row (Shift+Click for range)"}
                                  style={{ width: "15px", height: "15px", cursor: isLocked ? "not-allowed" : "pointer" }}
                                />
                              </td>
                              <td>{idx + 1}</td>
                              <td style={{ fontWeight: 600 }}>
                                {editingRowAliasIdx === idx && !isLocked ? (
                                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                                    <input
                                      type="text"
                                      className="form-control form-control-sm"
                                      placeholder={`Diff name for ${row.itemName} (blank = none)`}
                                      value={editingRowAliasValue}
                                      onChange={e => setEditingRowAliasValue(e.target.value)}
                                      onKeyDown={e => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          handleSaveInlineRowAlias(idx);
                                        } else if (e.key === "Escape") {
                                          setEditingRowAliasIdx(null);
                                        }
                                      }}
                                      autoFocus
                                      style={{ maxWidth: "180px" }}
                                    />
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-primary"
                                      onClick={() => handleSaveInlineRowAlias(idx)}
                                      style={{ padding: "2px 8px", fontSize: "0.72rem" }}
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-secondary"
                                      onClick={() => setEditingRowAliasIdx(null)}
                                      style={{ padding: "2px 6px", fontSize: "0.72rem" }}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : isLocked ? (
                                  <div>
                                    <div>{row.displayItemName || row.itemName}</div>
                                    {row.aliasName && (
                                      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                                        DB Item: {row.itemName}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                      <div style={{ flex: 1, minWidth: "170px" }}>
                                        <CustomSelect
                                          triggerRef={el => {
                                            tableCellRefs.current[`${idx}:itemName`] = el;
                                          }}
                                          value={row.displayItemName || row.itemName}
                                          onChange={val => handleUpdateDraftItemSelection(idx, val)}
                                          options={itemOptions}
                                          placeholder="Select FG Item..."
                                          searchable={true}
                                          clearable={false}
                                          portal={true}
                                          size="sm"
                                          displayCustomValue={true}
                                          openOnType={true}
                                          selectOnTab={true}
                                          onSelectComplete={() => {
                                            setTimeout(() => {
                                              const el = tableCellRefs.current[`${idx}:customerQty`];
                                              el?.focus();
                                              el?.select?.();
                                            }, 15);
                                          }}
                                          onTabNext={() => {
                                            setTimeout(() => {
                                              const el = tableCellRefs.current[`${idx}:customerQty`];
                                              el?.focus();
                                              el?.select?.();
                                            }, 15);
                                          }}
                                        />
                                      </div>
                                      {row.itemName && (
                                        <button
                                          type="button"
                                          className="btn btn-sm btn-secondary"
                                          onClick={() => {
                                            setEditingRowAliasIdx(idx);
                                            setEditingRowAliasValue(row.aliasName || "");
                                          }}
                                          title={`Add or edit different name for ${row.itemName}`}
                                          style={{ padding: "2px 6px", fontSize: "0.68rem", opacity: 0.9, whiteSpace: "nowrap" }}
                                        >
                                          <Tag size={10} /> {row.aliasName ? "Alias" : "+ Alias"}
                                        </button>
                                      )}
                                    </div>
                                    {row.aliasName && (
                                      <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                                        DB Item: {row.itemName}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td>
                                <span className="badge" style={{ background: "rgba(129, 140, 248, 0.15)", color: "#a5b4fc" }}>
                                  {row.category || "—"}
                                </span>
                              </td>
                              <td>
                                <input
                                  ref={el => {
                                    tableCellRefs.current[`${idx}:customerQty`] = el;
                                  }}
                                  type="number"
                                  min="0"
                                  step="any"
                                  className="form-control form-control-sm"
                                  placeholder="Cust Qty"
                                  value={row.customerQty === null || row.customerQty === undefined ? "" : row.customerQty}
                                  disabled={isLocked}
                                  onChange={e => handleUpdateDraftItemField(idx, "customerQty", e.target.value)}
                                  onKeyDown={e => handleCellCtrlD(e, idx, "customerQty")}
                                  title={isLocked ? "Locked after Final Submit" : "Enter = Next Customer Qty row • Ctrl+D = Fill down"}
                                />
                              </td>
                              <td>
                                <input
                                  ref={el => {
                                    tableCellRefs.current[`${idx}:qtyReceived`] = el;
                                  }}
                                  type="number"
                                  min="0.01"
                                  step="any"
                                  className="form-control form-control-sm"
                                  placeholder="Qty Recv"
                                  value={row.qtyReceived === 0 || row.qtyReceived === "" ? "" : row.qtyReceived}
                                  disabled={isLocked}
                                  onChange={e => handleUpdateDraftItemField(idx, "qtyReceived", e.target.value)}
                                  onKeyDown={e => handleCellCtrlD(e, idx, "qtyReceived")}
                                  style={
                                    !isLocked && !(Number(row.qtyReceived) > 0)
                                      ? { borderColor: "#f59e0b", boxShadow: "0 0 0 1px rgba(245, 158, 11, 0.3)" }
                                      : undefined
                                  }
                                  title={isLocked ? "Locked after Final Submit" : "Enter = Next Qty Received row • Ctrl+D = Fill down"}
                                />
                              </td>
                              <td>
                                <input
                                  ref={el => {
                                    tableCellRefs.current[`${idx}:owQty`] = el;
                                  }}
                                  type="number"
                                  min="0"
                                  step="any"
                                  className="form-control form-control-sm"
                                  placeholder="0"
                                  value={row.owQty === null || row.owQty === undefined || row.owQty === 0 ? "" : row.owQty}
                                  disabled={isLocked}
                                  onChange={e => handleUpdateDraftItemField(idx, "owQty", e.target.value)}
                                  onKeyDown={e => handleCellCtrlD(e, idx, "owQty")}
                                  style={
                                    !isLocked && Number(row.owQty) > Number(row.qtyReceived || 0)
                                      ? { borderColor: "#ef4444", boxShadow: "0 0 0 1px rgba(239, 68, 68, 0.35)" }
                                      : undefined
                                  }
                                  title={isLocked ? "Locked after Final Submit" : "OW Qty • Enter = Next OW row • Ctrl+D = Fill down"}
                                />
                              </td>
                              <td style={{ textAlign: "center" }}>
                                <span
                                  className="badge"
                                  style={{
                                    background: "rgba(16, 185, 129, 0.16)",
                                    color: "#10b981",
                                    fontWeight: 800,
                                    fontSize: "0.82rem",
                                    minWidth: "44px",
                                    display: "inline-block"
                                  }}
                                  title="Auto-calculated: Qty Received - OW"
                                >
                                  {calcRplcQty(row.qtyReceived, row.owQty)}
                                </span>
                              </td>
                              <td>
                                <input
                                  ref={el => {
                                    tableCellRefs.current[`${idx}:remarks`] = el;
                                  }}
                                  type="text"
                                  className="form-control form-control-sm"
                                  value={row.remarks || ""}
                                  placeholder="Remarks"
                                  disabled={isLocked}
                                  onChange={e => handleUpdateDraftItemField(idx, "remarks", e.target.value)}
                                  onKeyDown={e => handleCellCtrlD(e, idx, "remarks")}
                                  title={isLocked ? "Locked after Final Submit" : "Enter = Next Remarks row • Ctrl+D = Fill down"}
                                />
                              </td>
                              <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                                {isLocked ? (
                                  <span className="badge" style={{ background: "rgba(148, 163, 184, 0.14)", color: "var(--text-muted)", fontSize: "0.7rem" }}>
                                    <Lock size={11} />
                                  </span>
                                ) : (
                                  <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                                    {canInsertAround && (
                                      <>
                                        <button
                                          type="button"
                                          className="btn btn-sm btn-secondary"
                                          onClick={() => handleInsertBlankRowAt(idx)}
                                          title={`Insert new item above Row #${idx + 1}`}
                                          style={{ color: "#38bdf8", padding: "4px 6px" }}
                                        >
                                          <ArrowUpToLine size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-sm btn-secondary"
                                          onClick={() => handleInsertBlankRowAt(idx + 1)}
                                          title={`Insert new item below Row #${idx + 1}`}
                                          style={{ color: "#38bdf8", padding: "4px 6px" }}
                                        >
                                          <ArrowDownToLine size={13} />
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-secondary"
                                      onClick={() => handleRemoveDraftItem(idx)}
                                      title="Remove item"
                                      style={{ color: "#ef4444", padding: "4px 7px" }}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {!isPostSubmitAppendMode && draftItems.length > 0 && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "10px", padding: "8px 12px", borderRadius: "8px", background: "rgba(56, 189, 248, 0.06)", border: "1px solid var(--border-glass)", fontSize: "0.8rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 700, color: "var(--text-muted)" }}>Insert Position for Add Bar:</span>
                    <select
                      className="form-control form-control-sm"
                      value={insertAtIndex === null ? "end" : String(insertAtIndex)}
                      onChange={e => setInsertAtIndex(e.target.value === "end" ? null : Number(e.target.value))}
                      style={{ width: "auto", minWidth: "180px", height: "30px", padding: "2px 8px", fontSize: "0.78rem" }}
                    >
                      <option value="end">At End (Row #{draftItems.length + 1})</option>
                      <option value="0">At Top (Before Row #1)</option>
                      {draftItems.map((r, i) => (
                        <option key={r.id || i} value={String(i + 1)}>
                          After Row #{i + 1} ({(r.displayItemName || r.itemName || "Blank").slice(0, 24)})
                        </option>
                      ))}
                    </select>
                    {insertAtIndex !== null && (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() => setInsertAtIndex(null)}
                        style={{ padding: "2px 8px", fontSize: "0.73rem" }}
                      >
                        Reset to End
                      </button>
                    )}
                  </div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.75rem" }}>
                    Tip: You can also edit any existing item directly in the table above or click{" "}
                    <ArrowUpToLine size={11} style={{ verticalAlign: "middle", color: "#38bdf8" }} /> /{" "}
                    <ArrowDownToLine size={11} style={{ verticalAlign: "middle", color: "#38bdf8" }} /> to insert in between.
                  </span>
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1.8fr 0.9fr 0.72fr 0.72fr 0.65fr 0.62fr 1.2fr auto", gap: "10px", alignItems: "end" }} className="return-item-builder-grid">
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px", gap: "6px" }}>
                    <label className="form-label" style={{ marginBottom: 0 }}>FG Item Name *</label>
                    <div style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}>
                      {onAddItemAlias && (
                        <button
                          type="button"
                          tabIndex={-1}
                          className="btn btn-sm btn-secondary"
                          onClick={() => handleOpenItemModal("alias", itemInput.itemName)}
                          title="Add or edit different name (alias) for existing item (e.g. Tarzan/Dc104)"
                          style={{ padding: "2px 7px", fontSize: "0.72rem", borderColor: "rgba(56, 189, 248, 0.45)", color: "#38bdf8", fontWeight: 700 }}
                        >
                          <Tag size={11} /> Aliases ({(masters?.aliases || []).length})
                        </button>
                      )}
                      {onAddCustomItem && (
                        <button
                          type="button"
                          tabIndex={-1}
                          className="btn btn-sm btn-secondary"
                          onClick={() => handleOpenItemModal("new", itemInput.itemName)}
                          style={{ padding: "2px 7px", fontSize: "0.72rem", borderColor: "rgba(167, 139, 250, 0.45)", color: "#a78bfa", fontWeight: 700 }}
                        >
                          <Plus size={12} /> New Item
                        </button>
                      )}
                    </div>
                  </div>
                  <CustomSelect
                    triggerRef={itemSelectTriggerRef}
                    value={itemInput.displayItemName || itemInput.itemName}
                    onChange={handleSelectItemName}
                    options={itemOptions}
                    placeholder={itemOptions.length ? "Enter = Add without Qty • Tab = Cust Qty" : "No FG items in DB"}
                    searchable={true}
                    clearable={true}
                    portal={true}
                    displayCustomValue={false}
                    selectOnTab={true}
                    openOnType={true}
                    style={{ height: "40px" }}
                    onSelectComplete={(trigger, targetOpt) => {
                      if (trigger === "enter" && targetOpt?.value) {
                        handleQuickEnterAddWithoutQty(targetOpt.value);
                        return;
                      }
                      setTimeout(() => {
                        customerQtyInputRef.current?.focus();
                        customerQtyInputRef.current?.select?.();
                      }, 15);
                    }}
                    onTabNext={() => {
                      setTimeout(() => {
                        customerQtyInputRef.current?.focus();
                        customerQtyInputRef.current?.select?.();
                      }, 15);
                    }}
                  />
                </div>

                <div>
                  <label className="form-label">Category</label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    className="form-control"
                    value={itemInput.category || ""}
                    placeholder="Auto from item"
                    style={{ ...FORM_FIELD_STYLE, opacity: itemInput.category ? 1 : 0.65, cursor: "default", fontWeight: 600 }}
                  />
                </div>

                <div>
                  <label className="form-label">Customer Qty</label>
                  <input
                    ref={customerQtyInputRef}
                    type="number"
                    min="0"
                    step="any"
                    className="form-control"
                    style={FORM_FIELD_STYLE}
                    placeholder="Cust Qty"
                    value={itemInput.customerQty}
                    onChange={e => setItemInput(prev => ({ ...prev, customerQty: e.target.value }))}
                    onKeyDown={e => {
                      if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) {
                        e.preventDefault();
                        qtyReceivedInputRef.current?.focus();
                        qtyReceivedInputRef.current?.select?.();
                      }
                    }}
                    title="Enter or Tab = Qty Received"
                  />
                </div>

                <div>
                  <label className="form-label">Qty Received *</label>
                  <input
                    ref={qtyReceivedInputRef}
                    type="number"
                    min="0.01"
                    step="any"
                    className="form-control"
                    style={FORM_FIELD_STYLE}
                    placeholder="Qty Recv"
                    value={itemInput.qtyReceived}
                    onChange={e => setItemInput(prev => ({ ...prev, qtyReceived: e.target.value }))}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (handleAddItemRow()) {
                          setTimeout(() => itemSelectTriggerRef.current?.focus(), 15);
                        }
                      } else if (e.key === "Tab" && !e.shiftKey) {
                        e.preventDefault();
                        owQtyInputRef.current?.focus();
                        owQtyInputRef.current?.select?.();
                      }
                    }}
                    title="Enter = Add Item • Tab = OW Qty"
                  />
                </div>

                <div>
                  <label className="form-label">OW</label>
                  <input
                    ref={owQtyInputRef}
                    type="number"
                    min="0"
                    step="any"
                    className="form-control"
                    style={FORM_FIELD_STYLE}
                    placeholder="0"
                    value={itemInput.owQty}
                    onChange={e => setItemInput(prev => ({ ...prev, owQty: e.target.value }))}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (handleAddItemRow()) {
                          setTimeout(() => itemSelectTriggerRef.current?.focus(), 15);
                        }
                      } else if (e.key === "Tab" && !e.shiftKey) {
                        e.preventDefault();
                        remarksInputRef.current?.focus();
                      } else if (e.key === "Tab" && e.shiftKey) {
                        e.preventDefault();
                        qtyReceivedInputRef.current?.focus();
                      }
                    }}
                    title="OW Qty • Enter = Add Item • Tab = Remarks"
                  />
                </div>

                <div>
                  <label className="form-label">RPLC</label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    className="form-control"
                    value={itemInput.qtyReceived !== "" ? String(calcRplcQty(itemInput.qtyReceived, itemInput.owQty)) : "0"}
                    style={{
                      ...FORM_FIELD_STYLE,
                      textAlign: "center",
                      fontWeight: 800,
                      color: "#10b981",
                      background: "rgba(16, 185, 129, 0.08)",
                      cursor: "default"
                    }}
                    title="Auto-calculated: Qty Received - OW"
                  />
                </div>

                <div>
                  <label className="form-label">Remarks</label>
                  <input
                    ref={remarksInputRef}
                    type="text"
                    className="form-control"
                    style={FORM_FIELD_STYLE}
                    placeholder="Optional notes..."
                    value={itemInput.remarks}
                    onChange={e => setItemInput(prev => ({ ...prev, remarks: e.target.value }))}
                    onKeyDown={e => {
                      if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) {
                        e.preventDefault();
                        if (handleAddItemRow()) {
                          setTimeout(() => itemSelectTriggerRef.current?.focus(), 15);
                        }
                      }
                    }}
                    title="Tab or Enter = Add Item & jump to FG Item Name"
                  />
                </div>

                <div>
                  <button
                    type="button"
                    tabIndex={-1}
                    className="btn btn-primary"
                    onClick={() => {
                      if (handleAddItemRow()) {
                        setTimeout(() => itemSelectTriggerRef.current?.focus(), 15);
                      }
                    }}
                    style={{ height: "40px", whiteSpace: "nowrap" }}
                  >
                    <Plus size={16} /> {insertAtIndex !== null ? `Insert @ #${insertAtIndex + 1}` : "Add Item"}
                  </button>
                </div>
              </div>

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
                  <span><strong>Customer Qty:</strong> {editorTotals.totalCustomerQty}</span>
                  <span><strong>Qty Received:</strong> {editorTotals.totalQtyReceived}</span>
                  <span><strong>OW:</strong> {editorTotals.totalOwQty}</span>
                  <span style={{ color: "#10b981" }}><strong>RPLC:</strong> {editorTotals.totalRplcQty}</span>
                </div>

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  {editingBatchId && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        resetForm();
                        if (onNavigatePage) onNavigatePage("home", null);
                      }}
                      disabled={isSaving}
                    >
                      <X size={16} /> Cancel Edit
                    </button>
                  )}
                  {isPostSubmitAppendMode ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={isSaving}
                      onClick={() => handleSave("append")}
                      style={{ fontWeight: 700 }}
                    >
                      <Save size={16} /> {isSaving ? "Saving..." : "Save Added Items"}
                    </button>
                  ) : isAdminEditingFinalized ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={isSaving}
                      onClick={() => handleSave("admin_update")}
                      style={{ fontWeight: 700 }}
                    >
                      <Save size={16} /> {isSaving ? "Saving..." : "Save Admin Changes"}
                    </button>
                  ) : (
                    <>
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
                        <Save size={16} /> {editingBatchId ? "Save Draft Now" : "Save as Draft (Partial)"}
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
                          const totalCount = draftItems.length + (itemInput.itemName && (Number(itemInput.qtyReceived) > 0 || Number(itemInput.customerQty) > 0) ? 1 : 0);
                          if (totalCount === 0) {
                            setFormError("Add at least one opened item before Final Submit to Rejection Store.");
                            return;
                          }
                          const blankIdx = draftItems.findIndex(r => !String(r.itemName || "").trim());
                          if (blankIdx !== -1) {
                            setFormError(`Row ${blankIdx + 1}: Select an FG Item Name or remove the empty row before Final Submit.`);
                            return;
                          }
                          const missingQtyIdx = draftItems.findIndex(r => !(Number(r.qtyReceived) > 0));
                          if (missingQtyIdx !== -1) {
                            const bad = draftItems[missingQtyIdx];
                            setFormError(`Row ${missingQtyIdx + 1} (${bad.displayItemName || bad.itemName}): Enter Qty Received (> 0) before Final Submit.`);
                            return;
                          }
                          setFormError("");
                          setConfirmSubmitModal({ mode: "editor" });
                        }}
                        style={{ fontWeight: 700 }}
                      >
                        <Send size={16} /> Final Submit to Store
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        {submitConfirmationDialog}
        {newItemHelperDialog}
        {showNewPartyModal && (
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
            onClick={() => setShowNewPartyModal(false)}
          >
            <div className="glass-panel" style={{ maxWidth: "440px", width: "100%", padding: "22px" }} onClick={e => e.stopPropagation()}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                <h4 style={{ margin: 0, fontSize: "1.05rem" }}>Add New Party</h4>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setShowNewPartyModal(false)}>
                  <X size={14} />
                </button>
              </div>
              <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "12px" }}>
                Add a new party for Return entries. Admin can merge it with an existing CRM party later.
              </p>
              <form onSubmit={handleCreateNewPartySubmit} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div>
                  <label className="form-label">Party Name *</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="Enter new party name..."
                    value={newPartyForm.name}
                    onChange={e => setNewPartyForm(p => ({ ...p, name: e.target.value }))}
                    autoFocus
                    required
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  <div>
                    <label className="form-label">City</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Optional"
                      value={newPartyForm.city}
                      onChange={e => setNewPartyForm(p => ({ ...p, city: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="form-label">State</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Optional"
                      value={newPartyForm.state}
                      onChange={e => setNewPartyForm(p => ({ ...p, state: e.target.value }))}
                    />
                  </div>
                </div>
                <div>
                  <label className="form-label">Phone</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="Optional"
                    value={newPartyForm.phone}
                    onChange={e => setNewPartyForm(p => ({ ...p, phone: e.target.value }))}
                  />
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "6px" }}>
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => setShowNewPartyModal(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-sm btn-primary" disabled={savingNewParty}>
                    <Plus size={14} /> {savingNewParty ? "Saving..." : "Save & Select Party"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== HOMEPAGE / REPORTS VIEW ====================
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Report Summary KPI Cards (No Checked Qty!) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "14px" }}>
        <div
          className="metric-card glow-blue-card"
          onClick={() => setStatusTab("draft")}
          style={{ border: "1px solid rgba(245, 158, 11, 0.35)" }}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Orders in Drafts</div>
            <div style={{ fontSize: "1.7rem", fontWeight: 800, color: "#f59e0b" }}>{stats.draftCount}</div>
            <div style={{ fontSize: "0.72rem", color: stats.overdueDraftCount > 0 ? "#ef4444" : "var(--text-muted)", fontWeight: 600 }}>
              {stats.overdueDraftCount > 0 ? `${stats.overdueDraftCount} overdue (>5 days)` : "5-day clearing window"}
            </div>
          </div>
          <Edit3 size={26} style={{ color: "#f59e0b", opacity: 0.85 }} />
        </div>

        <div
          className="metric-card glow-purple-card"
          onClick={() => setStatusTab("finalized")}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Finalized Orders</div>
            <div style={{ fontSize: "1.7rem", fontWeight: 800, color: "#a78bfa" }}>{stats.finalizedCount}</div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Total sent to store</div>
          </div>
          <PackageCheck size={26} style={{ color: "#a78bfa", opacity: 0.85 }} />
        </div>

        <div
          className="metric-card glow-cyan-card"
          onClick={() => setStatusTab("submitted")}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Pending at Store</div>
            <div style={{ fontSize: "1.7rem", fontWeight: 800, color: "#38bdf8" }}>{stats.pendingStoreCount}</div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Awaiting Store Take-In</div>
          </div>
          <Clock size={26} style={{ color: "#38bdf8", opacity: 0.85 }} />
        </div>

        <div
          className="metric-card glow-teal-card"
          onClick={() => setStatusTab("taken_in")}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Taken by Store</div>
            <div style={{ fontSize: "1.7rem", fontWeight: 800, color: "#10b981" }}>{stats.takenByStoreCount}</div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Completed &amp; received</div>
          </div>
          <CheckCircle2 size={26} style={{ color: "#10b981", opacity: 0.85 }} />
        </div>

        <div
          className={`metric-card ${stats.overdueDraftCount > 0 ? "glow-danger-card" : "glow-emerald-card"}`}
          onClick={() => setStatusTab("overdue")}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>Draft Pendency (&gt;5d)</div>
            <div style={{ fontSize: "1.7rem", fontWeight: 800, color: stats.overdueDraftCount > 0 ? "#ef4444" : "#10b981" }}>
              {stats.overdueDraftCount}
            </div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
              {stats.overdueDraftCount > 0 ? "Needs immediate clearing" : "All drafts within 5 days"}
            </div>
          </div>
          <AlertTriangle size={26} style={{ color: stats.overdueDraftCount > 0 ? "#ef4444" : "#10b981", opacity: 0.85 }} />
        </div>
      </div>

      {formError && (
        <div className="alert-strip alert-danger">
          <AlertTriangle size={16} />
          <span>{formError}</span>
        </div>
      )}
      {formSuccess && (
        <div
          className="alert-strip"
          style={{
            background: "rgba(16, 185, 129, 0.12)",
            border: "1px solid rgba(16, 185, 129, 0.35)",
            color: "#10b981"
          }}
        >
          <CheckCircle2 size={16} />
          <span>{formSuccess}</span>
        </div>
      )}

      {/* Rejection Store Activity Notifications */}
      {notifications.length > 0 && (
        <div
          className="glass-panel"
          style={{
            padding: "14px 18px",
            border: unreadNotifications.length > 0 ? "1px solid rgba(56, 189, 248, 0.45)" : "1px solid var(--border-glass)"
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <div
              onClick={() => setShowNotifPanel(p => !p)}
              style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}
            >
              <Bell size={18} style={{ color: unreadNotifications.length > 0 ? "#38bdf8" : "var(--text-muted)" }} />
              <strong style={{ fontSize: "0.92rem" }}>Rejection Store Updates &amp; Notifications</strong>
              {unreadNotifications.length > 0 && (
                <span className="badge badge-primary" style={{ fontSize: "0.72rem" }}>
                  {unreadNotifications.length} new
                </span>
              )}
              {showNotifPanel ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </div>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              {unreadNotifications.length > 0 && onMarkNotificationsRead && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => onMarkNotificationsRead(unreadNotifications.map(n => n.id))}
                  style={{ fontSize: "0.75rem", padding: "3px 10px" }}
                >
                  Mark All Read
                </button>
              )}
            </div>
          </div>

          {showNotifPanel && (
            <div style={{ marginTop: "10px", display: "flex", flexDirection: "column", gap: "6px", maxHeight: "200px", overflowY: "auto" }}>
              {notifications.slice(0, 12).map(n => (
                <div
                  key={n.id}
                  onClick={() => {
                    if (!n.isRead && onMarkNotificationsRead) onMarkNotificationsRead([n.id]);
                  }}
                  style={{
                    padding: "8px 12px",
                    borderRadius: "8px",
                    border: "1px solid var(--border-glass)",
                    background: n.isRead
                      ? "transparent"
                      : n.type === "taken_in"
                      ? "rgba(16, 185, 129, 0.08)"
                      : "rgba(56, 189, 248, 0.08)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "12px",
                    cursor: "pointer"
                  }}
                >
                  <div style={{ fontSize: "0.82rem" }}>
                    <div style={{ fontWeight: 700, color: n.type === "taken_in" ? "#10b981" : "#38bdf8" }}>
                      {n.title} {!n.isRead && <span style={{ fontSize: "0.7rem", color: "#ef4444", marginLeft: "6px" }}>• NEW</span>}
                    </div>
                    <div style={{ color: "var(--text-main)", marginTop: "2px" }}>{n.description}</div>
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                    {n.createdDate || ""} {n.createdTime || ""}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Orders & Draft Pendency Report Table */}
      <div className="glass-panel" style={{ padding: "22px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "14px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {[
              { key: "all", label: `All (${stats.totalCount})` },
              { key: "draft", label: `Drafts (${stats.draftCount})` },
              { key: "finalized", label: `Finalized (${stats.finalizedCount})` },
              { key: "submitted", label: `Pending at Store (${stats.pendingStoreCount})` },
              { key: "taken_in", label: `Taken by Store (${stats.takenByStoreCount})` },
              { key: "overdue", label: `Overdue >5d (${stats.overdueDraftCount})` }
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
                placeholder="Quick search..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{ ...FILTER_CONTROL_STYLE, paddingLeft: "34px", minWidth: "180px" }}
              />
            </div>
            {onAddItemAlias && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => handleOpenItemModal("alias", "")}
                style={{ borderColor: "rgba(56, 189, 248, 0.45)", color: "#38bdf8", fontWeight: 700 }}
              >
                <Tag size={14} /> Item Aliases ({(masters?.aliases || []).length})
              </button>
            )}
            {onNavigatePage && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onNavigatePage("create", null)}
                style={{ fontWeight: 700 }}
              >
                <Plus size={14} /> Create New
              </button>
            )}
            <button type="button" className="btn btn-sm btn-secondary" onClick={handleExportExcel} disabled={filteredBatches.length === 0}>
              <Download size={14} /> Excel
            </button>
            <button type="button" className="btn btn-sm btn-secondary" onClick={onRefresh} disabled={loading}>
              <RefreshCw size={14} className={loading ? "spin-animation" : ""} />
            </button>
          </div>
        </div>

        {/* Return Store Dashboard Filters: Date Type, From-To Date, Replacement No, Party Name, Item, Category */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "10px",
            alignItems: "end",
            padding: "12px",
            marginBottom: "14px",
            borderRadius: "10px",
            background: "rgba(56, 189, 248, 0.04)",
            border: "1px solid var(--border-glass)"
          }}
        >
          <div>
            <label className="form-label" style={FILTER_LABEL_STYLE}>Date Type</label>
            <select
              className="form-control form-control-sm"
              style={FILTER_CONTROL_STYLE}
              value={dateFieldFilter}
              onChange={e => setDateFieldFilter(e.target.value)}
            >
              <option value="receiveDate">Receive Date</option>
              <option value="openDate">Open Date</option>
            </select>
          </div>
          <div>
            <label className="form-label" style={FILTER_LABEL_STYLE}>From Date</label>
            <input
              type="date"
              className="form-control form-control-sm"
              style={FILTER_CONTROL_STYLE}
              value={fromDate}
              onChange={e => setFromDate(e.target.value)}
            />
          </div>
          <div>
            <label className="form-label" style={FILTER_LABEL_STYLE}>To Date</label>
            <input
              type="date"
              className="form-control form-control-sm"
              style={FILTER_CONTROL_STYLE}
              value={toDate}
              onChange={e => setToDate(e.target.value)}
            />
          </div>
          <div>
            <label className="form-label" style={FILTER_LABEL_STYLE}>Replacement No</label>
            <input
              type="text"
              className="form-control form-control-sm"
              style={FILTER_CONTROL_STYLE}
              placeholder="Filter Rep No..."
              value={filterReplacementNo}
              onChange={e => setFilterReplacementNo(e.target.value)}
            />
          </div>
          <div>
            <label className="form-label" style={FILTER_LABEL_STYLE}>Party Name</label>
            <CustomSelect
              value={filterParty}
              onChange={val => setFilterParty(val || "")}
              options={filterPartyOptions}
              placeholder="All Parties"
              searchable={true}
              clearable={true}
              portal={true}
              size="md"
              style={{ height: "34px" }}
            />
          </div>
          <div>
            <label className="form-label" style={FILTER_LABEL_STYLE}>Item Name</label>
            <CustomSelect
              value={filterItem}
              onChange={val => setFilterItem(val || "")}
              options={filterItemOptions}
              placeholder="All Items"
              searchable={true}
              clearable={true}
              portal={true}
              size="md"
              style={{ height: "34px" }}
            />
          </div>
          <div>
            <label className="form-label" style={FILTER_LABEL_STYLE}>Category</label>
            <CustomSelect
              value={filterCategory}
              onChange={val => setFilterCategory(val || "")}
              options={filterCategoryOptions}
              placeholder="All Categories"
              searchable={true}
              clearable={true}
              portal={true}
              size="md"
              style={{ height: "34px" }}
            />
          </div>
          {hasActiveFilters && (
            <div>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={handleClearFilters}
                style={{ ...FILTER_CONTROL_STYLE, width: "100%", color: "#ef4444", fontWeight: 600 }}
              >
                <X size={13} /> Clear Filters
              </button>
            </div>
          )}
        </div>

        {filteredBatches.length === 0 ? (
          <div style={{ textAlign: "center", padding: "36px 16px", color: "var(--text-muted)" }}>
            <FileText size={32} style={{ opacity: 0.4, marginBottom: "8px" }} />
            <div>No return orders found in this view.</div>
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
                  <th>Open Date &amp; Time</th>
                  <th>Items / Qty</th>
                  <th>Status</th>
                  <th>Pendency (5-Day SLA)</th>
                  <th style={{ textAlign: "center", whiteSpace: "nowrap", width: "1%" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredBatches.map(b => {
                  const isExpanded = !!expandedBatchIds[b.id];
                  const isDraft = b.status === "draft";
                  const isSubmitted = b.status === "submitted";
                  const pInfo = b.pendency;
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
                        <td style={{ fontWeight: 600 }}>{b.partyName || "—"}</td>
                        <td>{Number(b.parcelQty) > 0 ? b.parcelQty : "—"}</td>
                        <td>{b.receiveDate || "—"}</td>
                        <td>
                          <div>{b.openDate || "—"}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{b.openTime || ""}</div>
                        </td>
                        <td>
                          <strong>{b.totalItemsCount}</strong> items ({b.totalQtyReceived ?? b.totalQty} recv
                          {Number(b.totalCustomerQty) > 0 ? ` / ${b.totalCustomerQty} cust` : ""})
                        </td>
                        <td>
                          {isDraft && (
                            <span className="badge" style={{ background: "rgba(245, 158, 11, 0.18)", color: "#fbbf24" }}>
                              Draft (Editable)
                            </span>
                          )}
                          {isSubmitted && (
                            <span className="badge" style={{ background: "rgba(56, 189, 248, 0.18)", color: "#38bdf8" }}>
                              Finalized • Pending at Store
                            </span>
                          )}
                          {b.status === "taken_in" && (
                            <div>
                              <span className="badge" style={{ background: "rgba(16, 185, 129, 0.18)", color: "#10b981" }}>
                                Taken by Store
                              </span>
                              {b.takenInAt && (
                                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "2px" }}>
                                  {new Date(b.takenInAt).toLocaleString()}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td>
                          {pInfo ? (
                            <span
                              className="badge"
                              style={{
                                background:
                                  pInfo.level === "overdue"
                                    ? "rgba(239, 68, 68, 0.2)"
                                    : pInfo.level === "warning"
                                    ? "rgba(245, 158, 11, 0.2)"
                                    : "rgba(56, 189, 248, 0.16)",
                                color:
                                  pInfo.level === "overdue"
                                    ? "#f87171"
                                    : pInfo.level === "warning"
                                    ? "#fbbf24"
                                    : "#38bdf8",
                                fontWeight: 700
                              }}
                            >
                              {pInfo.label}
                            </span>
                          ) : (
                            <span className="badge" style={{ background: "rgba(16, 185, 129, 0.14)", color: "#10b981" }}>
                              Cleared
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap", verticalAlign: "middle" }}>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "nowrap", justifyContent: "flex-end", whiteSpace: "nowrap" }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => downloadReturnDetailPdf(b)}
                              title="Download Replacement Detail PDF (Customer Qty, Received, Diff, O/W, RPLC)"
                              style={{ borderColor: "rgba(56, 189, 248, 0.45)", color: "#38bdf8", fontWeight: 700, padding: "5px 8px", fontSize: "0.75rem", whiteSpace: "nowrap" }}
                            >
                              <FileDown size={13} /> Detail PDF
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => downloadReturnBatchPdf(b)}
                              title="Download Store RPLC PDF (Model, Category, RPLC, Location)"
                              style={{ borderColor: "rgba(16, 185, 129, 0.45)", color: "#10b981", fontWeight: 700, padding: "5px 8px", fontSize: "0.75rem", whiteSpace: "nowrap" }}
                            >
                              <FileDown size={13} /> RPLC PDF
                            </button>
                            {isDraft && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-secondary"
                                  onClick={() => handleOpenDraftForEdit(b)}
                                  title="Open draft and add more items"
                                  style={{ padding: "5px 9px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                                >
                                  <Edit3 size={13} /> Open / Add Items
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  disabled={
                                    b.totalItemsCount === 0 ||
                                    !String(b.partyName || "").trim() ||
                                    !(Number(b.parcelQty) > 0) ||
                                    !String(b.receiveDate || "").trim()
                                  }
                                  onClick={() => setConfirmSubmitModal({ mode: "existing", batch: b })}
                                  title={
                                    !String(b.partyName || "").trim() ||
                                    !(Number(b.parcelQty) > 0) ||
                                    !String(b.receiveDate || "").trim()
                                      ? "Open Draft to complete Party Name, Parcel Qty, and Receive Date"
                                      : b.totalItemsCount === 0
                                      ? "Add at least 1 item first"
                                      : "Final Submit to Store"
                                  }
                                  style={{ padding: "5px 10px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                                >
                                  <Send size={13} /> Final Submit
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-secondary"
                                  style={{ color: "#ef4444", padding: "5px 8px", whiteSpace: "nowrap" }}
                                  onClick={async () => {
                                    if (window.confirm(`Delete draft for Replacement #${b.replacementNo}?`)) {
                                      await onDeleteBatch(b.id);
                                    }
                                  }}
                                  title="Delete Draft"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                            {!isDraft && (
                              <>
                                {isSubmitted && !isSuperAdmin && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-secondary"
                                    onClick={() => handleOpenDraftForEdit(b)}
                                    title="Add new items (existing items locked)"
                                    style={{ borderColor: "rgba(56, 189, 248, 0.45)", color: "#38bdf8", fontWeight: 700, padding: "5px 9px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                                  >
                                    <Plus size={13} /> Add Items
                                  </button>
                                )}
                                {isSuperAdmin && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-secondary"
                                    onClick={() => handleOpenDraftForEdit(b)}
                                    title="Admin Full Edit (Party, Items, Qty)"
                                    style={{ borderColor: "rgba(245, 158, 11, 0.45)", color: "#fbbf24", fontWeight: 700, padding: "5px 9px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                                  >
                                    <Edit3 size={13} /> Edit
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-sm btn-secondary"
                                  onClick={() => toggleExpand(b.id)}
                                  style={{ padding: "5px 9px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                                >
                                  {isExpanded ? "Hide Items" : "View Items"}
                                </button>
                                {isSuperAdmin && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-secondary"
                                    style={{ color: "#ef4444", padding: "5px 8px", whiteSpace: "nowrap" }}
                                    onClick={async () => {
                                      if (window.confirm(`Admin Delete: Remove Replacement #${b.replacementNo} permanently?`)) {
                                        await onDeleteBatch(b.id);
                                      }
                                    }}
                                    title="Admin Delete Entry"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={10} style={{ background: "rgba(15, 23, 42, 0.45)", padding: "12px 18px" }}>
                            {(b.items || []).length === 0 ? (
                              <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                                No items added yet in this draft. Click &quot;Open / Add Items&quot; to add opened items.
                              </div>
                            ) : (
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
                                  {b.items.map((it, idx) => {
                                    const recv = Number(it.qtyReceived ?? it.qty) || 0;
                                    const owNum = Number(it.owQty ?? 0) || 0;
                                    const rplcNum = it.rplcQty !== undefined && it.rplcQty !== null ? Number(it.rplcQty) : calcRplcQty(recv, owNum);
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
                            )}
                            {b.storeRemarks && (
                              <div style={{ marginTop: "8px", fontSize: "0.82rem", color: "#10b981" }}>
                                <strong>Store Remarks:</strong> {b.storeRemarks}
                              </div>
                            )}
                            {(() => {
                              let logs = [];
                              try {
                                const parsed = JSON.parse(b.storeEditLog || "[]");
                                if (Array.isArray(parsed)) logs = parsed;
                              } catch {
                                logs = [];
                              }
                              if (logs.length === 0) return null;
                              return (
                                <div style={{ marginTop: "8px", padding: "8px 10px", borderRadius: "8px", background: "rgba(56, 189, 248, 0.08)", border: "1px solid rgba(56, 189, 248, 0.25)", fontSize: "0.8rem" }}>
                                  <strong style={{ color: "#38bdf8" }}>Rejection Store Edit History:</strong>
                                  <ul style={{ margin: "4px 0 0 18px", padding: 0 }}>
                                    {logs.map((entry, li) => (
                                      <li key={li}>
                                        <span>{(entry.changes || []).join("; ")}</span>
                                        <span style={{ color: "var(--text-muted)", marginLeft: "6px" }}>
                                          ({entry.by || "Store"} • {entry.date || ""} {entry.time || ""})
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              );
                            })()}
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

      {submitConfirmationDialog}
      {newItemHelperDialog}
    </div>
  );
}
