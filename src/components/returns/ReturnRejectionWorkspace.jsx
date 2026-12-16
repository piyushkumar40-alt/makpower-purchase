import { useState, useEffect, useCallback, useRef } from "react";
import { PackageCheck, RefreshCw, Radio, Layers, ShieldCheck } from "lucide-react";
import ReturnDepartmentView from "./ReturnDepartmentView";
import RejectionDepartmentView from "./RejectionDepartmentView";
import AdminMergeCompareView from "./AdminMergeCompareView";

export default function ReturnRejectionWorkspace({
  currentUser,
  pageMode = "home",
  initialStatusTab = "all",
  editBatchId = null,
  onNavigatePage
}) {
  const isSuperAdmin = currentUser?.role === "superadmin";
  const isRejectionOnly = currentUser?.role === "rejection_dept";

  const [adminSubView, setAdminSubView] = useState("return_dept"); // "return_dept" | "rejection_dept" | "admin_merge"
  const [internalPageMode, setInternalPageMode] = useState("home");
  const [internalEditId, setInternalEditId] = useState(null);
  const [masters, setMasters] = useState({
    parties: [],
    officialParties: [],
    items: [],
    officialItems: [],
    categories: [],
    aliases: [],
    customParties: [],
    customItems: []
  });
  const [batches, setBatches] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loadingData, setLoadingData] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [loadError, setLoadError] = useState("");
  const sseRef = useRef(null);

  const getToken = useCallback(() => {
    return currentUser?.returnToken || localStorage.getItem("ret_sys_token") || "";
  }, [currentUser?.returnToken]);

  const authFetch = useCallback(async (url, options = {}) => {
    const headers = {
      "Content-Type": "application/json",
      ...(options.headers || {})
    };
    if (isSuperAdmin) {
      headers["X-Admin-Id"] = currentUser?.id || currentUser?.email || "u-admin";
    } else {
      const token = getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    return fetch(url, { ...options, headers });
  }, [isSuperAdmin, currentUser?.id, currentUser?.email, getToken]);

  const loadSystemData = useCallback(async (silent = false) => {
    if (!currentUser) return;
    if (!silent) setLoadingData(true);
    setLoadError("");
    try {
      const shouldLoadNotifications = !isRejectionOnly;
      const [mastersRes, batchesRes, notifRes] = await Promise.all([
        authFetch("/api/returns/masters"),
        authFetch("/api/returns/batches"),
        shouldLoadNotifications ? authFetch("/api/returns/notifications") : Promise.resolve(null)
      ]);
      const mastersData = await mastersRes.json();
      const batchesData = await batchesRes.json();
      const notifData = notifRes ? await notifRes.json().catch(() => null) : null;
      if (!mastersRes.ok || !mastersData?.success) {
        setLoadError(mastersData?.error || "Unable to load Party & Item database lists.");
      } else {
        setMasters({
          parties: mastersData.parties || [],
          officialParties: mastersData.officialParties || [],
          items: mastersData.items || [],
          officialItems: mastersData.officialItems || [],
          categories: mastersData.categories || [],
          aliases: mastersData.aliases || [],
          customParties: mastersData.customParties || [],
          customItems: mastersData.customItems || []
        });
      }
      if (!batchesRes.ok || !batchesData?.success) {
        setLoadError(batchesData?.error || "Unable to load Return & Rejection records.");
      } else {
        setBatches(batchesData.batches || []);
      }
      if (notifData?.success && Array.isArray(notifData.notifications)) {
        setNotifications(notifData.notifications);
        window.dispatchEvent(new CustomEvent("makpower_returns_notifications_updated", {
          detail: { notifications: notifData.notifications }
        }));
      }
    } catch (err) {
      setLoadError(err?.message || "Failed to load Return & Rejection data.");
    } finally {
      if (!silent) setLoadingData(false);
    }
  }, [currentUser, authFetch, isRejectionOnly]);

  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    const t = setTimeout(() => {
      if (!cancelled) loadSystemData(false);
    }, 0);

    const sseQuery = isSuperAdmin
      ? `adminId=${encodeURIComponent(currentUser?.id || currentUser?.email || "u-admin")}`
      : `token=${encodeURIComponent(getToken())}`;

    const es = new EventSource(`/api/returns/events?${sseQuery}`);
    sseRef.current = es;
    es.onopen = () => setSseConnected(true);
    es.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === "RETURN_UPDATE") {
          loadSystemData(true);
        }
      } catch {
        // ignore keepalive
      }
    };
    es.onerror = () => setSseConnected(false);

    return () => {
      cancelled = true;
      clearTimeout(t);
      es.close();
      sseRef.current = null;
      setSseConnected(false);
    };
  }, [currentUser, isSuperAdmin, getToken, loadSystemData]);

  const handleSaveBatch = async ({ id, action, payload }) => {
    try {
      const url = id ? `/api/returns/batches/${encodeURIComponent(id)}` : "/api/returns/batches";
      const method = id ? "PUT" : "POST";
      const res = await authFetch(url, {
        method,
        body: JSON.stringify({ ...payload, action })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || "Save failed." };
      }
      await loadSystemData(true);
      return { success: true, batch: data.batch };
    } catch (err) {
      return { success: false, error: err.message || "Save failed." };
    }
  };

  const handleFinalSubmitBatch = async (id) => {
    try {
      const res = await authFetch(`/api/returns/batches/${encodeURIComponent(id)}/submit`, {
        method: "POST",
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || "Final submit failed." };
      }
      await loadSystemData(true);
      return { success: true, batch: data.batch };
    } catch (err) {
      return { success: false, error: err.message || "Final submit failed." };
    }
  };

  const handleDeleteBatch = async (id) => {
    try {
      const res = await authFetch(`/api/returns/batches/${encodeURIComponent(id)}`, {
        method: "DELETE"
      });
      const data = await res.json();
      if (data.success) {
        await loadSystemData(true);
      }
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  };

  const handleTakeInBatch = async (id, storeRemarks, items = undefined) => {
    try {
      const res = await authFetch(`/api/returns/batches/${encodeURIComponent(id)}/take-in`, {
        method: "POST",
        body: JSON.stringify({ storeRemarks, items })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || "Take In failed." };
      }
      await loadSystemData(true);
      return { success: true, batch: data.batch };
    } catch (err) {
      return { success: false, error: err.message || "Take In failed." };
    }
  };

  const handleStoreEditBatch = async (id, { items, storeRemarks }) => {
    try {
      const res = await authFetch(`/api/returns/batches/${encodeURIComponent(id)}/store-edit`, {
        method: "PUT",
        body: JSON.stringify({ items, storeRemarks })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || "Failed to save store edits." };
      }
      await loadSystemData(true);
      return { success: true, batch: data.batch };
    } catch (err) {
      return { success: false, error: err.message || "Failed to save store edits." };
    }
  };

  const handleMarkNotificationsRead = async (ids = null) => {
    try {
      await authFetch("/api/returns/notifications/read", {
        method: "POST",
        body: JSON.stringify({ ids })
      });
      setNotifications(prev => {
        const idSet = Array.isArray(ids) && ids.length > 0 ? new Set(ids) : null;
        const next = prev.map(n => (!idSet || idSet.has(n.id) ? { ...n, isRead: true } : n));
        window.dispatchEvent(new CustomEvent("makpower_returns_notifications_updated", {
          detail: { notifications: next }
        }));
        return next;
      });
    } catch {
      // ignore
    }
  };

  const handleAddCustomParty = async (payload) => {
    try {
      const res = await authFetch("/api/returns/custom-parties", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || "Failed to add new party." };
      }
      await loadSystemData(true);
      return data;
    } catch (err) {
      return { success: false, error: err.message || "Failed to add new party." };
    }
  };

  const handleAddCustomItem = async (payload) => {
    try {
      const res = await authFetch("/api/returns/custom-items", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || "Failed to add new item." };
      }
      await loadSystemData(true);
      return data;
    } catch (err) {
      return { success: false, error: err.message || "Failed to add new item." };
    }
  };

  const handleAddItemAlias = async (payload) => {
    try {
      const res = await authFetch("/api/returns/item-aliases", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || "Failed to save item alias." };
      }
      await loadSystemData(true);
      return data;
    } catch (err) {
      return { success: false, error: err.message || "Failed to save item alias." };
    }
  };

  const handleUpdateItemAlias = async (id, payload) => {
    try {
      const res = await authFetch(`/api/returns/item-aliases/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || "Failed to update item alias." };
      }
      await loadSystemData(true);
      return data;
    } catch (err) {
      return { success: false, error: err.message || "Failed to update item alias." };
    }
  };

  const handleDeleteItemAlias = async (id) => {
    try {
      const res = await authFetch(`/api/returns/item-aliases/${encodeURIComponent(id)}`, {
        method: "DELETE"
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || "Failed to delete item alias." };
      }
      await loadSystemData(true);
      return data;
    } catch (err) {
      return { success: false, error: err.message || "Failed to delete item alias." };
    }
  };

  const pendingMergeCount =
    (masters.customParties || []).filter(p => p.status === "pending").length +
    (masters.customItems || []).filter(i => i.status === "pending").length;

  const activeDepartmentMode = isSuperAdmin
    ? adminSubView
    : isRejectionOnly
    ? "rejection_dept"
    : "return_dept";

  const effectivePageMode = onNavigatePage ? pageMode : internalPageMode;
  const effectiveEditBatchId = onNavigatePage ? editBatchId : internalEditId;

  const handleNavigateReturnPage = (mode, batchId = null) => {
    if (onNavigatePage) {
      onNavigatePage(mode, batchId);
    } else {
      setInternalEditId(batchId);
      setInternalPageMode(mode);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <style>{`
        @media (max-width: 960px) {
          .return-item-builder-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>

      {/* Workspace Header Strip */}
      <div
        className="glass-panel"
        style={{
          padding: "16px 22px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <PackageCheck size={26} style={{ color: "var(--primary)" }} />
          <div>
            <h2 style={{ margin: 0, fontSize: "1.25rem", display: "flex", alignItems: "center", gap: "8px" }}>
              <span>Return &amp; Rejection Items System</span>
              {isSuperAdmin && (
                <span className="badge" style={{ background: "rgba(245, 158, 11, 0.16)", color: "#fbbf24", fontSize: "0.72rem" }}>
                  <ShieldCheck size={12} style={{ marginRight: "4px" }} /> Admin Control
                </span>
              )}
            </h2>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {isSuperAdmin && (
            <div style={{ display: "inline-flex", gap: "6px", padding: "4px", borderRadius: "10px", background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-glass)", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => {
                  setAdminSubView("return_dept");
                  handleNavigateReturnPage("home", null);
                }}
                className={`btn btn-sm ${adminSubView === "return_dept" && effectivePageMode === "home" ? "btn-primary" : "btn-secondary"}`}
              >
                📥 Return Reports
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdminSubView("return_dept");
                  handleNavigateReturnPage("create", null);
                }}
                className={`btn btn-sm ${adminSubView === "return_dept" && effectivePageMode === "create" ? "btn-primary" : "btn-secondary"}`}
              >
                ➕ Create New
              </button>
              <button
                type="button"
                onClick={() => setAdminSubView("rejection_dept")}
                className={`btn btn-sm ${adminSubView === "rejection_dept" ? "btn-primary" : "btn-secondary"}`}
              >
                🏬 Rejection Store
              </button>
              <button
                type="button"
                onClick={() => setAdminSubView("admin_merge")}
                className={`btn btn-sm ${adminSubView === "admin_merge" ? "btn-primary" : "btn-secondary"}`}
              >
                🔀 Merge &amp; Compare
                {pendingMergeCount > 0 && (
                  <span
                    className="badge"
                    style={{
                      marginLeft: "6px",
                      background: "rgba(245, 158, 11, 0.28)",
                      color: "#fbbf24",
                      fontSize: "0.7rem"
                    }}
                  >
                    {pendingMergeCount}
                  </span>
                )}
              </button>
            </div>
          )}

          <span
            className="badge"
            style={{
              background: sseConnected ? "rgba(16, 185, 129, 0.14)" : "rgba(148, 163, 184, 0.14)",
              color: sseConnected ? "#10b981" : "var(--text-muted)",
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              padding: "6px 10px"
            }}
          >
            <Radio size={12} /> {sseConnected ? "Live Sync" : "Connected"}
          </span>

          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => loadSystemData(false)}
            disabled={loadingData}
          >
            <RefreshCw size={14} className={loadingData ? "spin-animation" : ""} /> Refresh
          </button>
        </div>
      </div>

      {loadError && (
        <div className="alert-strip alert-danger">
          <Layers size={16} />
          <span>{loadError}</span>
        </div>
      )}

      {activeDepartmentMode === "return_dept" ? (
        <ReturnDepartmentView
          key={`${effectivePageMode}-${initialStatusTab}-${effectiveEditBatchId || "new"}`}
          masters={masters}
          batches={batches}
          notifications={notifications}
          isSuperAdmin={isSuperAdmin}
          loading={loadingData}
          pageMode={effectivePageMode}
          initialStatusTab={initialStatusTab}
          initialEditBatchId={effectiveEditBatchId}
          onNavigatePage={handleNavigateReturnPage}
          onRefresh={() => loadSystemData(false)}
          onSaveBatch={handleSaveBatch}
          onFinalSubmitBatch={handleFinalSubmitBatch}
          onDeleteBatch={handleDeleteBatch}
          onMarkNotificationsRead={handleMarkNotificationsRead}
          onAddCustomParty={handleAddCustomParty}
          onAddCustomItem={handleAddCustomItem}
          onAddItemAlias={handleAddItemAlias}
          onUpdateItemAlias={handleUpdateItemAlias}
          onDeleteItemAlias={handleDeleteItemAlias}
        />
      ) : activeDepartmentMode === "admin_merge" && isSuperAdmin ? (
        <AdminMergeCompareView
          masters={masters}
          batches={batches}
          authFetch={authFetch}
          onDataChanged={() => loadSystemData(true)}
        />
      ) : (
        <RejectionDepartmentView
          masters={masters}
          batches={batches}
          isSuperAdmin={isSuperAdmin}
          loading={loadingData}
          onRefresh={() => loadSystemData(false)}
          onTakeInBatch={handleTakeInBatch}
          onStoreEditBatch={handleStoreEditBatch}
          onAdminEditBatch={(batch) => {
            setAdminSubView("return_dept");
            handleNavigateReturnPage("create", batch.id);
          }}
        />
      )}
    </div>
  );
}
