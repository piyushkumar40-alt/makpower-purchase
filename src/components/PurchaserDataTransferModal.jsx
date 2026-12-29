import React, { useState, useMemo, useEffect } from "react";
import {
  ArrowRightLeft,
  AlertTriangle,
  Check,
  CheckCircle2,
  ShieldCheck,
  X,
  Building2,
  Package,
  Truck,
  History,
  Layers,
  UserX
} from "lucide-react";
import { useModalEscape } from "../utils/useModalEscape";
import { isRequestForUser } from "../utils/formatters";

function cleanPersonName(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/^(mr|mrs|ms|miss|dr|shri|smt)\.?\s+/i, "")
    .trim();
}

function buildClientMatchers(user) {
  const userId = String(user?.id || "").trim().toLowerCase();
  const userName = String(user?.name || "").trim().toLowerCase();
  const cleanName = cleanPersonName(user?.name);
  const userEmail = String(user?.email || "").trim().toLowerCase();
  const userRole = String(user?.role || "").trim().toLowerCase();

  const isRahulMann = userRole === "rahul" ||
    userId === "u-rahul" ||
    userEmail === "rahul@makpowerindia.com" ||
    (cleanName.includes("rahul") && cleanName.includes("mann"));

  const isRahulKumar = !isRahulMann && (
    userId === "u-rahul-kumar" ||
    userId === "u-1787201271219" ||
    (cleanName.includes("rahul") && cleanName.includes("kumar")) ||
    userEmail.includes("rahulkumar")
  );

  const isHimanshi = userId === "u-himanshi" ||
    userId === "u-1787024560912" ||
    cleanName.includes("himanshi") ||
    userEmail.includes("himanshi");

  const isAnees = userId === "u-anees" ||
    cleanName.includes("anees") ||
    userEmail.includes("anees");

  const requestTokens = new Set([userId, userName, cleanName].filter(Boolean));
  const strictTokens = new Set([userId, userName, cleanName, userEmail].filter(Boolean));

  if (isRahulKumar) {
    ["u-rahul-kumar", "u-1787201271219", "u-rahul", "rahul", "rahul kumar"].forEach(t => requestTokens.add(t));
    ["u-rahul-kumar", "u-1787201271219", "rahul kumar"].forEach(t => strictTokens.add(t));
  }
  if (isHimanshi) {
    ["u-himanshi", "u-1787024560912", "himanshi", "himanshi wadhwa"].forEach(t => {
      requestTokens.add(t);
      strictTokens.add(t);
    });
  }
  if (isAnees) {
    ["u-anees", "anees"].forEach(t => {
      requestTokens.add(t);
      strictTokens.add(t);
    });
  }

  const matchesVendorToken = (val) => {
    const raw = String(val || "").trim().toLowerCase();
    if (!raw) return false;
    const cleaned = cleanPersonName(raw);
    if (requestTokens.has(raw) || requestTokens.has(cleaned)) return true;
    if (isRahulKumar && raw.includes("rahul") && !raw.includes("mann")) return true;
    if (isHimanshi && raw.includes("himanshi")) return true;
    if (isAnees && raw.includes("anees")) return true;
    if (cleanName && cleanName.length >= 4 && (raw === cleanName || cleaned === cleanName)) return true;
    return false;
  };

  const matchesStrictToken = (val) => {
    const raw = String(val || "").trim().toLowerCase();
    if (!raw) return false;
    const cleaned = cleanPersonName(raw);
    return strictTokens.has(raw) || strictTokens.has(cleaned);
  };

  return { matchesVendorToken, matchesStrictToken, isRahulKumar, isHimanshi };
}

export default function PurchaserDataTransferModal({
  sourcePurchaser,
  activeUsers = [],
  allUsers = [],
  requests = [],
  vendors = [],
  cargos = [],
  items = [],
  onClose,
  onConfirm
}) {
  useModalEscape(onClose);

  const potentialDestinations = useMemo(() => {
    return (activeUsers || []).filter(u =>
      u &&
      sourcePurchaser &&
      u.id !== sourcePurchaser.id &&
      (u.role === "purchaser" || u.role === "purchase_manager" || u.role === "superadmin")
    );
  }, [activeUsers, sourcePurchaser]);

  const [targetPurchaserId, setTargetPurchaserId] = useState("");
  const [transferVendors, setTransferVendors] = useState(true);
  const [transferCargos, setTransferCargos] = useState(true);
  const [transferItems, setTransferItems] = useState(true);
  const [transferEntryBy, setTransferEntryBy] = useState(true);
  const [deactivateSource, setDeactivateSource] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Smart default target: prefer Himanshi when transferring from Rahul Kumar
  useEffect(() => {
    if (potentialDestinations.length === 0) return;
    if (targetPurchaserId && potentialDestinations.some(u => u.id === targetPurchaserId)) return;

    const srcName = String(sourcePurchaser?.name || "").toLowerCase();
    const himanshi = potentialDestinations.find(u =>
      u.id === "u-himanshi" ||
      String(u.name || "").toLowerCase().includes("himanshi") ||
      String(u.email || "").toLowerCase().includes("himanshi")
    );
    if (srcName.includes("rahul") && himanshi) {
      setTargetPurchaserId(himanshi.id);
    } else {
      const firstPurchaser = potentialDestinations.find(u => u.role === "purchaser");
      setTargetPurchaserId((firstPurchaser || potentialDestinations[0]).id);
    }
  }, [potentialDestinations, sourcePurchaser, targetPurchaserId]);

  const matchers = useMemo(() => buildClientMatchers(sourcePurchaser), [sourcePurchaser]);

  const stats = useMemo(() => {
    const matchedRequests = (requests || []).filter(r =>
      isRequestForUser(r, sourcePurchaser, allUsers.length > 0 ? allUsers : activeUsers)
    );
    // Avoid counting completely blank/unassigned requests when estimating Himanshi's transfer
    const explicitRequests = matchedRequests.filter(r => {
      const pid = String(r?.purchaserId || "").trim();
      const pname = String(r?.purchaserName || r?.assignedPurchaser || "").trim();
      return Boolean(pid || pname);
    });

    const activeOrders = explicitRequests.filter(r => r.status !== "Cancelled" && r.isMaterialRec !== "Yes").length;
    const completedOrders = explicitRequests.filter(r => r.status !== "Cancelled" && r.isMaterialRec === "Yes").length;
    const cancelledOrders = explicitRequests.filter(r => r.status === "Cancelled").length;

    const entryByCount = (requests || []).filter(r => matchers.matchesStrictToken(r.entryBy)).length;

    const assignedVendors = (vendors || []).filter(v => {
      const pids = Array.isArray(v?.purchaserIds) ? v.purchaserIds : [];
      return pids.length > 0 && pids.some(pid => matchers.matchesVendorToken(pid));
    }).length;

    const assignedCargos = (cargos || []).filter(c =>
      matchers.matchesStrictToken(c?.createdBy) || matchers.matchesStrictToken(c?.createdByName)
    ).length;

    const createdItems = (items || []).filter(it =>
      matchers.matchesStrictToken(it?.createdBy)
    ).length;

    return {
      totalOrders: explicitRequests.length,
      activeOrders,
      completedOrders,
      cancelledOrders,
      entryByCount,
      assignedVendors,
      assignedCargos,
      createdItems
    };
  }, [requests, vendors, cargos, items, sourcePurchaser, allUsers, activeUsers, matchers]);

  const targetUser = useMemo(() => {
    return potentialDestinations.find(u => u.id === targetPurchaserId) || null;
  }, [potentialDestinations, targetPurchaserId]);

  if (!sourcePurchaser) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!targetPurchaserId) {
      setError("Please select a destination purchaser.");
      return;
    }
    if (targetPurchaserId === sourcePurchaser.id) {
      setError("Source and destination purchaser cannot be the same.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await onConfirm({
        sourcePurchaserId: sourcePurchaser.id,
        targetPurchaserId,
        transferVendors,
        transferCargos,
        transferItems,
        transferEntryBy,
        deactivateSource
      });

      if (res && res.success) {
        setSuccess(res.message || `All data moved from ${sourcePurchaser.name} to ${targetUser?.name || "target purchaser"}!`);
        setTimeout(() => {
          onClose();
        }, 1600);
      } else {
        setError(res?.error || res?.message || "Failed to transfer purchaser data.");
      }
    } catch (err) {
      setError(err.message || "Unexpected error during full data transfer.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 10000 }}>
      <div
        className="glass-panel modal-content"
        style={{
          maxWidth: "620px",
          width: "95%",
          maxHeight: "92vh",
          overflowY: "auto",
          border: "1px solid rgba(56, 189, 248, 0.35)",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.55)"
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "1px solid var(--border-glass)", paddingBottom: "14px", marginBottom: "18px" }}>
          <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
            <div style={{
              width: "44px",
              height: "44px",
              borderRadius: "10px",
              background: "rgba(56, 189, 248, 0.14)",
              color: "#0284c7",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0
            }}>
              <ArrowRightLeft size={22} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "1.28rem", color: "var(--text-main)", fontWeight: 700 }}>
                Transfer All Purchaser Data
              </h3>
              <p style={{ margin: "3px 0 0 0", fontSize: "0.82rem", color: "var(--text-muted)" }}>
                Move past orders, current tracking, vendors, cargos &amp; history safely
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="btn btn-secondary btn-sm"
            style={{ padding: "4px 8px", borderRadius: "50%", minWidth: "32px", height: "32px" }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Source summary banner */}
        <div style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px",
          padding: "12px 16px",
          borderRadius: "10px",
          background: "rgba(56, 189, 248, 0.06)",
          border: "1px solid rgba(56, 189, 248, 0.25)",
          marginBottom: "16px"
        }}>
          <div>
            <div style={{ fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-muted)", fontWeight: 700 }}>
              Transferring From
            </div>
            <div style={{ fontSize: "1.05rem", fontWeight: 700, color: "var(--text-main)", marginTop: "2px" }}>
              {sourcePurchaser.name}
            </div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
              {sourcePurchaser.email}
            </div>
          </div>
          <span className="badge" style={{
            background: "rgba(56, 189, 248, 0.14)",
            color: "#0284c7",
            border: "1px solid rgba(56, 189, 248, 0.3)",
            fontSize: "0.76rem",
            fontWeight: 700
          }}>
            {stats.totalOrders.toLocaleString()} Total Orders
          </span>
        </div>

        {error && (
          <div className="alert-strip alert-danger" style={{ marginBottom: "16px" }}>
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="alert-strip alert-success" style={{ marginBottom: "16px" }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
            <span>{success}</span>
          </div>
        )}

        {/* Complete Impact Breakdown */}
        <div style={{
          padding: "16px",
          borderRadius: "10px",
          background: "rgba(0, 0, 0, 0.03)",
          border: "1px solid var(--border-glass)",
          marginBottom: "18px"
        }}>
          <div style={{ fontSize: "0.78rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--primary)", marginBottom: "12px", display: "flex", alignItems: "center", gap: "6px" }}>
            <Layers size={14} /> Complete Data Breakdown to Move
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "10px", textAlign: "center" }}>
            <div style={{ padding: "10px 8px", borderRadius: "8px", border: "1px solid var(--border-glass)", background: "rgba(245, 158, 11, 0.06)" }}>
              <div style={{ fontSize: "1.4rem", fontWeight: 700, color: "#d97706" }}>{stats.activeOrders.toLocaleString()}</div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", display: "flex", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                <Package size={11} /> Active Orders
              </div>
            </div>
            <div style={{ padding: "10px 8px", borderRadius: "8px", border: "1px solid var(--border-glass)", background: "rgba(16, 185, 129, 0.06)" }}>
              <div style={{ fontSize: "1.4rem", fontWeight: 700, color: "#059669" }}>{stats.completedOrders.toLocaleString()}</div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", display: "flex", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                <History size={11} /> Past / Completed
              </div>
            </div>
            <div style={{ padding: "10px 8px", borderRadius: "8px", border: "1px solid var(--border-glass)", background: "rgba(56, 189, 248, 0.06)" }}>
              <div style={{ fontSize: "1.4rem", fontWeight: 700, color: "#0284c7" }}>{stats.assignedVendors.toLocaleString()}</div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", display: "flex", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                <Building2 size={11} /> Assigned Vendors
              </div>
            </div>
            <div style={{ padding: "8px", borderRadius: "8px", border: "1px solid var(--border-glass)", background: "rgba(148, 163, 184, 0.06)" }}>
              <div style={{ fontSize: "1.15rem", fontWeight: 700, color: "var(--text-muted)" }}>{stats.cancelledOrders.toLocaleString()}</div>
              <div style={{ fontSize: "0.71rem", color: "var(--text-muted)" }}>Cancelled History</div>
            </div>
            <div style={{ padding: "8px", borderRadius: "8px", border: "1px solid var(--border-glass)", background: "rgba(99, 102, 241, 0.06)" }}>
              <div style={{ fontSize: "1.15rem", fontWeight: 700, color: "#6366f1" }}>{stats.assignedCargos.toLocaleString()}</div>
              <div style={{ fontSize: "0.71rem", color: "var(--text-muted)", display: "flex", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                <Truck size={11} /> Cargos Created
              </div>
            </div>
            <div style={{ padding: "8px", borderRadius: "8px", border: "1px solid var(--border-glass)", background: "rgba(168, 85, 247, 0.06)" }}>
              <div style={{ fontSize: "1.15rem", fontWeight: 700, color: "#9333ea" }}>{stats.createdItems.toLocaleString()}</div>
              <div style={{ fontSize: "0.71rem", color: "var(--text-muted)" }}>Items Created</div>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* Destination Picker */}
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" style={{ fontWeight: 600, fontSize: "0.88rem" }}>
              Transfer Everything To (Destination Purchaser):
            </label>
            <select
              className="form-control"
              value={targetPurchaserId}
              onChange={e => setTargetPurchaserId(e.target.value)}
              disabled={isSubmitting}
              required
            >
              {potentialDestinations.map(u => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role === "superadmin" ? "Super Admin" : u.role === "purchase_manager" ? "Purchase Manager" : "Purchaser"} — {u.email})
                </option>
              ))}
            </select>
          </div>

          {/* What to include */}
          <div style={{
            padding: "12px 14px",
            borderRadius: "8px",
            border: "1px solid var(--border-glass)",
            display: "flex",
            flexDirection: "column",
            gap: "9px",
            fontSize: "0.84rem"
          }}>
            <div style={{ fontWeight: 700, fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)" }}>
              Include in Transfer
            </div>

            <label style={{ display: "flex", alignItems: "center", gap: "8px", opacity: 0.9 }}>
              <input type="checkbox" checked={true} disabled />
              <span>
                All <strong>{stats.totalOrders.toLocaleString()}</strong> purchase orders (active, past/completed, and cancelled history)
              </span>
            </label>

            <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={transferVendors}
                onChange={e => setTransferVendors(e.target.checked)}
                disabled={isSubmitting}
              />
              <span>
                All <strong>{stats.assignedVendors.toLocaleString()}</strong> assigned vendors (keeps other co-assigned purchasers intact)
              </span>
            </label>

            <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={transferCargos}
                onChange={e => setTransferCargos(e.target.checked)}
                disabled={isSubmitting}
              />
              <span>
                Reassign <strong>{stats.assignedCargos.toLocaleString()}</strong> cargo creator records
              </span>
            </label>

            <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={transferItems}
                onChange={e => setTransferItems(e.target.checked)}
                disabled={isSubmitting}
              />
              <span>
                Reassign <strong>{stats.createdItems.toLocaleString()}</strong> item catalog creator records
              </span>
            </label>

            <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={transferEntryBy}
                onChange={e => setTransferEntryBy(e.target.checked)}
                disabled={isSubmitting}
              />
              <span>
                Reassign <strong>{stats.entryByCount.toLocaleString()}</strong> order &ldquo;Entry By&rdquo; references
              </span>
            </label>

            <div style={{ borderTop: "1px dashed var(--border-glass)", paddingTop: "9px", marginTop: "2px" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", color: deactivateSource ? "#ef4444" : "var(--text-main)" }}>
                <input
                  type="checkbox"
                  checked={deactivateSource}
                  onChange={e => setDeactivateSource(e.target.checked)}
                  disabled={isSubmitting}
                />
                <UserX size={14} style={{ flexShrink: 0 }} />
                <span>
                  Also deactivate <strong>{sourcePurchaser.name}</strong>&rsquo;s login account after transfer (optional)
                </span>
              </label>
            </div>
          </div>

          {/* Safety Note */}
          <div style={{
            display: "flex",
            gap: "10px",
            alignItems: "flex-start",
            padding: "11px 14px",
            borderRadius: "8px",
            background: "rgba(16, 185, 129, 0.08)",
            border: "1px solid rgba(16, 185, 129, 0.25)",
            fontSize: "0.8rem",
            color: "var(--text-main)",
            lineHeight: 1.45
          }}>
            <ShieldCheck size={18} style={{ color: "#10b981", flexShrink: 0, marginTop: "1px" }} />
            <div>
              <strong>Zero Data Loss &amp; Atomic Transaction:</strong> All prices, quantities, cargo links, EDD revisions, packing/accounts stamps, and vendor notes stay 100% intact. <strong>Mr. Rahul Mann (Accounts)</strong> records are completely untouched. This action is logged in Audit Logs.
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "4px" }}>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-secondary"
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ fontWeight: 700, display: "inline-flex", alignItems: "center", gap: "8px" }}
              disabled={isSubmitting || !targetPurchaserId || Boolean(success)}
            >
              {isSubmitting ? (
                <>Transferring All Data...</>
              ) : success ? (
                <><Check size={16} /> Transfer Complete</>
              ) : (
                <><ArrowRightLeft size={16} /> Transfer All to {targetUser ? targetUser.name : "Target"}</>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
