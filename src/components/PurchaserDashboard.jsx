import React, { useState, useMemo, useEffect, useRef } from "react";
import { AlertTriangle, Clock, Plus, HelpCircle, Upload, Eye, FileText, CheckCircle2, ChevronRight, ChevronDown, Check, Edit3, ArrowRight, Truck, XCircle, Ban, RotateCcw, Layers, Folder, Sparkles, Copy, Clipboard, Download, FileSpreadsheet, UploadCloud, CheckSquare, Calendar, Trash2, Search, ArrowUpDown, Filter, Building2, Package, Lock, X, ExternalLink, ShieldAlert, ShieldCheck, RefreshCw, User, ArrowRightLeft } from "lucide-react";
import AnalyticsPanel from "./AnalyticsPanel";
import { uploadToCloudinary } from "../utils/upload";
import ItemMasterView from "./ItemMasterView";
import DateRangeFilter, { isDateInBetween } from "./DateRangeFilter";
import { useSortableData } from "../utils/useSortableData";
import { ColumnSelectorModal, EnhancedSortHeader, useTableManager } from "./TableEnhancements";
import ItemCatalogPanel from "./ItemCatalogPanel";
import AuditLogsPanel from "./AuditLogsPanel";
import CapitalPipelineStudio from "./CapitalPipelineStudio";
import { QuickCreateVendorModal, QuickCreateCargoCompanyModal } from "./QuickCreateModals";
import { downloadCsv, downloadExcelOrCsv, parseFlexibleDate, getDateVariants, cleanCategoryName, isRequestForUser, isVendorForUser, getPurchaserDisplayName, downloadOrOpenBlob, calculateTotalCargoPrice, calculateCargoTotalCartons, calculateItemCartons, calculateDefaultCargoEta, formatCancelDate, formatCancelTime, parsePastedPriceLine, isModelMatch, isCargoMatch, reconcileCargosWithRequests, getOfficialPurchasersList, getCargoRates, resolveCargoVendorName, resolveItemVendor, resolveItemVendorName, CARGO_UOM_OPTIONS, calculateCargoRateLineCost, getCargoUomUnit } from "../utils/formatters";
import { useModalEscape, pushBackHandler } from "../utils/useModalEscape";
import MasterOrderTracker from "./MasterOrderTracker";
import VendorTransferModal from "./VendorTransferModal";
import { AdminDeleteConfirmModal } from "./AdminDeleteConfirmModal";
import AddEddModal from "./AddEddModal";
import CargoDocumentModal from "./CargoDocumentModal";
import CustomSelect from "./CustomSelect";
import CargoRatesBreakdown from "./CargoRatesBreakdown";

export { isRequestForUser, isVendorForUser, getPurchaserDisplayName, isCargoMatch, reconcileCargosWithRequests, resolveCargoVendorName, resolveItemVendor, resolveItemVendorName };

// ==================== TOP-LEVEL UTILITIES & METRIC CALCULATION HELPERS ====================
export function MdbCustomDropdown({ label, icon: Icon, options, value, onChange, placeholder, accentColor = "var(--primary)", style }) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = React.useRef(null);

  React.useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (e) => {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen]);

  const selectedOpt = options.find(o => o.value === value);

  return (
    <div 
      ref={dropdownRef} 
      style={{ 
        display: "flex", 
        alignItems: "center", 
        gap: "10px", 
        flex: "1 1 300px", 
        minWidth: 0, 
        position: "relative",
        ...style 
      }}
    >
      {label && (
        <label 
          style={{ 
            fontSize: "0.85rem", 
            fontWeight: 700, 
            color: accentColor, 
            whiteSpace: "nowrap", 
            display: "flex", 
            alignItems: "center", 
            gap: "6px",
            flexShrink: 0 
          }}
        >
          {Icon && <Icon size={16} />} {label}:
        </label>
      )}
      <div style={{ position: "relative", flex: "1 1 auto", minWidth: 0 }}>
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="form-control mdb-custom-dropdown-btn"
          title={selectedOpt ? selectedOpt.label : placeholder}
          style={{
            border: selectedOpt ? `1px solid ${accentColor}` : undefined,
            boxShadow: selectedOpt ? `0 0 10px ${accentColor}25` : undefined,
            minWidth: 0,
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between"
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, minWidth: 0, textAlign: "left" }}>
            {selectedOpt ? selectedOpt.label : placeholder}
          </span>
          <ChevronDown size={14} style={{ transform: isOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s ease", color: "var(--text-muted)", flexShrink: 0, marginLeft: "8px" }} />
        </button>

        {isOpen && (
          <ul className="mdb-custom-dropdown-menu">
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <li key={opt.value}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setIsOpen(false);
                    }}
                    className="mdb-custom-dropdown-item"
                    style={{
                      fontWeight: isSelected ? 700 : 500,
                      color: isSelected ? accentColor : undefined,
                      background: isSelected ? "rgba(56, 189, 248, 0.12)" : undefined
                    }}
                  >
                    <span>{opt.label}</span>
                    {isSelected && <Check size={14} style={{ color: accentColor, flexShrink: 0 }} />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export const getCurrencySymbol = (cur) => {
  const c = (cur || "").toString().toUpperCase().trim();
  if (c === "USD" || c === "$") return "$";
  if (c === "INR" || c === "RS" || c === "₹") return "₹";
  return "¥";
};

export const getDelayDays = (date1Str, date2Str) => {
  if (!date1Str || !date2Str) return 0;
  const d1 = new Date(date1Str);
  const d2 = new Date(date2Str);
  const diffTime = d1 - d2;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : 0;
};

export const calculateVendorMetrics = (vendor, requests = []) => {
  if (!vendor || !vendor.id) {
    return {
      score: null,
      scorePending: true,
      completedCount: 0,
      otdRate: 100,
      avgDelay: 0,
      totalOrders: 0,
      delayedOrders: 0,
      categoryData: [],
      statusData: [],
      delays: [],
      eddRevisions: [],
      totalPostponedDays: 0,
      totalRevisionCount: 0,
      badImpactLevel: "Reliable",
      badImpactColor: "var(--success)",
      badImpactDesc: "Consistently fulfills according to committed dates."
    };
  }

  const safeReqs = Array.isArray(requests) ? requests : [];
  const vendorRequests = safeReqs.filter(r => r && r.vendorId === vendor.id && (r.vendorEdd || (r.vendorEddHistory && r.vendorEddHistory.length > 0)));
  const totalOrders = vendorRequests.length;
  const completedCount = safeReqs.filter(r => r && r.vendorId === vendor.id && r.isMaterialRec === "Yes").length;
  const scorePending = completedCount < 5;

  let delayedOrdersCount = 0;
  let totalDelayDays = 0;
  let totalRevisionCount = 0;
  let totalPostponedDays = 0;
  const delays = [];
  const eddRevisions = [];
  const categoryCount = {};
  const statusCount = { awaitingPrice: 0, inTransit: 0, received: 0 };

  vendorRequests.forEach(r => {
    if (r.isMaterialRec === "Yes") {
      statusCount.received += 1;
    } else if (r.cargoId) {
      statusCount.inTransit += 1;
    } else {
      statusCount.awaitingPrice += 1;
    }

    const cat = cleanCategoryName(r.category) || "Other";
    categoryCount[cat] = (categoryCount[cat] || 0) + 1;

    // Track EDD revision history & bad impact
    const history = Array.isArray(r.vendorEddHistory)
      ? r.vendorEddHistory
      : (() => {
          try { return JSON.parse(r.vendorEddHistory || "[]"); } catch (e) { return []; }
        })();

    if (history.length > 0) {
      history.forEach((h, idx) => {
        totalRevisionCount += 1;
        const slip = parseInt(h.postponedDays || 0);
        totalPostponedDays += slip;
        eddRevisions.push({
          requestId: r.id,
          model: r.model || "PO Item",
          orderDate: r.orderDate || "",
          revisionNo: idx + 1,
          previousEdd: h.previousEdd || "—",
          newEdd: h.edd || "—",
          slipDays: slip,
          reason: h.reason || "Delivery rescheduled",
          changedBy: h.changedBy || "Staff",
          changedAt: h.changedAt ? h.changedAt.split("T")[0] : ""
        });
      });
    }

    let delay = 0;
    const systemDate = new Date().toISOString().split("T")[0];
    if (r.isMaterialRec === "Yes") {
      const recDate = r.actualReceivedDate || systemDate;
      delay = getDelayDays(recDate, r.vendorEdd);
      if (delay > 0) {
        delayedOrdersCount += 1;
        totalDelayDays += delay;
        delays.push({
          model: r.model,
          edd: r.vendorEdd,
          received: recDate,
          days: delay,
          status: "Received"
        });
      }
    } else {
      delay = getDelayDays(systemDate, r.vendorEdd);
      if (delay > 0) {
        delayedOrdersCount += 1;
        totalDelayDays += delay;
        delays.push({
          model: r.model,
          edd: r.vendorEdd,
          received: "Overdue (Expected)",
          days: delay,
          status: "Overdue"
        });
      }
    }
  });

  const otdRate = totalOrders > 0 ? Math.round(((totalOrders - delayedOrdersCount) / totalOrders) * 100) : 100;
  const avgDelay = totalOrders > 0 ? parseFloat((totalDelayDays / totalOrders).toFixed(1)) : 0;

  // Calculate Bad Impact level based on cumulative delays and revisions
  const badImpactScore = (totalDelayDays * 2) + (totalPostponedDays * 3) + (totalRevisionCount * 5);
  let badImpactLevel = "Reliable";
  let badImpactColor = "var(--success)";
  let badImpactDesc = "Consistently fulfills according to committed dates.";

  if (badImpactScore > 30 || totalRevisionCount >= 3 || totalPostponedDays > 15) {
    badImpactLevel = "Critical Bad Impact";
    badImpactColor = "var(--danger)";
    badImpactDesc = "Severe delivery postponements & chronic fulfillment delays causing downstream bottleneck.";
  } else if (badImpactScore > 10 || totalRevisionCount >= 2 || totalPostponedDays > 5) {
    badImpactLevel = "High Bad Impact";
    badImpactColor = "#f97316"; // orange
    badImpactDesc = "Multiple revised EDDs and moderate delays impacting production planning.";
  } else if (badImpactScore > 0 || totalRevisionCount >= 1 || totalDelayDays > 0) {
    badImpactLevel = "Moderate Impact";
    badImpactColor = "var(--warning)";
    badImpactDesc = "Minor EDD shift or slight delays noticed on past orders.";
  }

  // Factor in revisions into overall performance score
  const revisionPenalty = Math.min(25, totalRevisionCount * 5 + Math.round(totalPostponedDays / 2));
  const baseScore = totalOrders > 0 
    ? Math.max(0, Math.min(100, Math.round(100 - (avgDelay * 4) - ((delayedOrdersCount / totalOrders) * 50) - revisionPenalty)))
    : 100;

  const score = scorePending ? null : baseScore;

  return {
    score,
    scorePending,
    completedCount,
    otdRate,
    avgDelay,
    totalOrders,
    delayedOrders: delayedOrdersCount,
    totalRevisionCount,
    totalPostponedDays,
    badImpactScore,
    badImpactLevel,
    badImpactColor,
    badImpactDesc,
    categoryData: Object.entries(categoryCount).map(([name, value]) => ({ name, value })),
    statusData: [
      { name: "Awaiting Price", value: statusCount.awaitingPrice },
      { name: "In Transit", value: statusCount.inTransit },
      { name: "Received", value: statusCount.received }
    ],
    delays,
    eddRevisions
  };
};

export const calculateCargoCompanyMetrics = (company, cargos = [], requests = []) => {
  const safeCargos = Array.isArray(cargos) ? cargos : [];
  const safeRequests = Array.isArray(requests) ? requests : [];
  const companyCargos = safeCargos.filter(c => c && c.cargoCompanyId === company?.id);
  const totalCargos = companyCargos.length;
  const completedCount = companyCargos.filter(c => c.isMaterialRec === "Yes").length;
  const scorePending = completedCount < 5;

  let delayedCargosCount = 0;
  let totalDelayDays = 0;
  let totalRevisionCount = 0;
  let totalPostponedDays = 0;
  const delays = [];
  const etaRevisions = [];
  const modeCount = { Sea: 0, Air: 0, Land: 0, Express: 0 };

  companyCargos.forEach(c => {
    const mode = c.modeOfTransport || "Sea";
    if (modeCount[mode] !== undefined) {
      modeCount[mode] += 1;
    }

    const history = Array.isArray(c.cargoEtaHistory)
      ? c.cargoEtaHistory
      : (() => {
          try { return JSON.parse(c.cargoEtaHistory || "[]"); } catch (e) { return []; }
        })();

    if (history.length > 0) {
      history.forEach((h, idx) => {
        totalRevisionCount += 1;
        const slip = parseInt(h.postponedDays || 0);
        totalPostponedDays += slip;
        etaRevisions.push({
          cargoId: c.id,
          cargoDetail: c.cargoDetail || `Cargo #${c.id}`,
          shippingDate: c.cargoShippingDate,
          revisionNo: idx + 1,
          previousEta: h.previousEta || "—",
          newEta: h.eta || "—",
          slipDays: slip,
          reason: h.reason || "Transit ETA rescheduled",
          changedBy: h.changedBy || "Staff",
          changedAt: h.changedAt ? h.changedAt.split("T")[0] : ""
        });
      });
    }

    let delay = 0;
    const systemDate = new Date().toISOString().split("T")[0];
    if (c.isMaterialRec === "Yes") {
      const recDate = c.receivedDate || systemDate;
      delay = getDelayDays(recDate, c.cargoEta);
      if (delay > 0) {
        delayedCargosCount += 1;
        totalDelayDays += delay;
        delays.push({
          id: c.id,
          eta: c.cargoEta,
          received: recDate,
          days: delay,
          status: "Arrived Late"
        });
      }
    } else {
      if (c.cargoEta) {
        delay = getDelayDays(systemDate, c.cargoEta);
        if (delay > 0) {
          delayedCargosCount += 1;
          totalDelayDays += delay;
          delays.push({
            id: c.id,
            eta: c.cargoEta,
            received: "Overdue (Transit)",
            days: delay,
            status: "Overdue"
          });
        }
      }
    }
  });

  const otaRate = totalCargos > 0 ? Math.round(((totalCargos - delayedCargosCount) / totalCargos) * 100) : 100;
  const avgDelay = totalCargos > 0 ? parseFloat((totalDelayDays / totalCargos).toFixed(1)) : 0;

  const badImpactScore = (totalDelayDays * 2) + (totalPostponedDays * 3) + (totalRevisionCount * 5);
  let badImpactLevel = "Reliable";
  let badImpactColor = "var(--success)";
  let badImpactDesc = "Shipments arrive consistently on or before expected transit ETA.";

  if (badImpactScore > 30 || totalRevisionCount >= 3 || totalPostponedDays > 15) {
    badImpactLevel = "Critical Bad Impact";
    badImpactColor = "var(--danger)";
    badImpactDesc = "Severe freight delays and recurrent ETA pushes disrupting arrival schedules.";
  } else if (badImpactScore > 10 || totalRevisionCount >= 2 || totalPostponedDays > 5) {
    badImpactLevel = "High Bad Impact";
    badImpactColor = "#f97316";
    badImpactDesc = "Multiple ETA revisions and transit delays impacting warehouse receipt.";
  } else if (badImpactScore > 0 || totalRevisionCount >= 1 || totalDelayDays > 0) {
    badImpactLevel = "Moderate Impact";
    badImpactColor = "var(--warning)";
    badImpactDesc = "Minor ETA adjustments or slight delay noticed.";
  }

  const revisionPenalty = Math.min(25, totalRevisionCount * 5 + Math.round(totalPostponedDays / 2));
  const baseScore = totalCargos > 0 
    ? Math.max(0, Math.min(100, Math.round(100 - (avgDelay * 5) - ((delayedCargosCount / totalCargos) * 50) - revisionPenalty)))
    : 100;

  const score = scorePending ? null : baseScore;

  return {
    score,
    scorePending,
    completedCount,
    otaRate,
    avgDelay,
    totalCargos,
    delayedCargos: delayedCargosCount,
    totalRevisionCount,
    totalPostponedDays,
    badImpactScore,
    badImpactLevel,
    badImpactColor,
    badImpactDesc,
    modeData: Object.entries(modeCount).map(([name, value]) => ({ name, value })).filter(x => x.value > 0),
    delays,
    etaRevisions
  };
};

export default function PurchaserDashboard({
  onRefreshData,
  isRefreshingData,
  currentUser = {},
  requests = [],
  vendors = [],
  cargos = [],
  cargoCompanies = [],
  purchasers = [],
  auditLogs = [],
  onUpdateRequest,
  batchUpdateRequests,
  onCancelOrder,
  onCancelRequests,
  onReactivateRequests,
  onDeleteRequests,
  onDeleteRequestsByDate,
  onUndoCargoAssignment,
  onUndoPricing,
  onBatchUndoPricing,
  onBatchUndoCargo,
  onBatchUndoVendorReady,
  onAddCargo,
  onUpdateCargo,
  onDeleteCargo,
  onPurgeEmptyCargos,
  onAddVendor,
  onUpdateVendor,
  onRemoveVendor,
  onTransferVendor,
  onAddCargoCompany,
  onUpdateCargoCompany,
  onRemoveCargoCompany,
  items = [],
  onAddItem,
  onBulkAddItems,
  onDeleteItems,
  onUpdateItem,
  onMergeItems,
  onUpdateEdd,
  onNavigateView,
  loading = false,
  initialLoadComplete = false,
  isMasterDataSilentlyLoading = false,
  loadingModules = {}
}) {
  const [eddModalConfig, setEddModalConfig] = useState(null);
  const isDataLoading = Boolean(
    loading || 
    !initialLoadComplete || 
    isMasterDataSilentlyLoading ||
    loadingModules?.requests ||
    loadingModules?.cargos ||
    loadingModules?.vendors
  );

  const renderTabLoader = (tabTitle, tabSubtitle) => (
    <div className="card-fade-in" style={{ padding: "56px 24px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "16px", border: "1px dashed var(--border-glass)", background: "rgba(15, 23, 42, 0.4)", borderRadius: "16px", margin: "16px 0" }}>
      <div style={{ width: "44px", height: "44px", border: "4px solid rgba(56, 189, 248, 0.2)", borderTopColor: "#38bdf8", borderRadius: "50%", animation: "spin 1s linear infinite" }} />
      <div>
        <div style={{ fontSize: "1.2rem", fontWeight: 700, color: "var(--text-main)", marginBottom: "6px" }}>
          {tabTitle || "Loading Records..."}
        </div>
        <div style={{ fontSize: "0.88rem", color: "var(--text-muted)", maxWidth: "460px", lineHeight: "1.5" }}>
          {tabSubtitle || "Synchronizing records with database. Content will appear automatically."}
        </div>
      </div>
    </div>
  );
  const [activeTab, setActiveTab] = useState(() => {
    return localStorage.getItem("makpower_purchaser_tab") || "alerts";
  });

  // Workflow tab history for back button navigation
  const tabHistoryRef = useRef([localStorage.getItem("makpower_purchaser_tab") || "alerts"]);
  useEffect(() => {
    const last = tabHistoryRef.current[tabHistoryRef.current.length - 1];
    if (last !== activeTab) {
      tabHistoryRef.current.push(activeTab);
    }
  }, [activeTab]);

  useEffect(() => {
    const unregister = pushBackHandler(() => {
      // Step back one tab if history exists
      if (tabHistoryRef.current.length > 1) {
        tabHistoryRef.current.pop();
        const prevTab = tabHistoryRef.current[tabHistoryRef.current.length - 1];
        if (prevTab) {
          setActiveTab(prevTab);
          return true; // Handled!
        }
      }
      return false; // Let parent handle view back navigation
    });
    return unregister;
  }, []);

  // Admin and Purchase Manager role flags (Only admin and manager see all orders; purchasers see ONLY their own orders)
  const isAdmin = currentUser?.role === "superadmin" || currentUser?.role === "owner" || currentUser?.role === "admin";
  const isSuperAdmin = currentUser?.role === "superadmin" || currentUser?.role === "owner";
  const isPurchaserRole = currentUser?.role === "purchaser";
  const isPurchaseManager = !isPurchaserRole && (
    currentUser?.role === "purchase_manager" || 
    currentUser?.role === "purchase-manager" || 
    (currentUser?.designation && currentUser.designation.toLowerCase().trim().includes("purchase manager"))
  );
  const hasFullPurchaseAccess = isAdmin || isPurchaseManager;
  const isAneesUser = currentUser?.id === "u-anees" || String(currentUser?.name || "").toLowerCase().includes("anees");
  const officialPurchasersList = useMemo(() => {
    return getOfficialPurchasersList(purchasers);
  }, [purchasers]);

  // Default purchaser filter for purchase manager Anees
  const [dashboardPurchaserFilter, setDashboardPurchaserFilter] = useState(() => {
    if (isAneesUser) return currentUser?.id || "u-anees";
    return "all";
  });

  // Admin delete confirmation modal state
  const [adminDeleteConfirm, setAdminDeleteConfirm] = useState(null);

  // Step 3 (Cargo Planner) multi-factor selection & filtering states
  const [step3SelectedOrderDate, setStep3SelectedOrderDate] = useState("");
  const [step3SelectedCategory, setStep3SelectedCategory] = useState("");
  const [step3ModelSearch, setStep3ModelSearch] = useState("");

  // Accessible vendors: In Makpower, all purchasers can view and select any vendor
  const accessibleVendors = useMemo(() => {
    return vendors || [];
  }, [vendors]);

  React.useEffect(() => {
    localStorage.setItem("makpower_purchaser_tab", activeTab);
  }, [activeTab]);

  // Requirement 5: Missed Target Date Filter State
  const [missedTargetOnly, setMissedTargetOnly] = useState(false);
  const [copiedModelText, setCopiedModelText] = useState("");

  const handleCopyModelName = (name, e) => {
    if (e) e.stopPropagation();
    if (!name) return;
    const cleanStr = String(name).replace(/^["'\s]+|["'\s]+$/g, "").trim();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(cleanStr);
    }
    setCopiedModelText(cleanStr);
    setTimeout(() => setCopiedModelText(""), 2000);
  };
  
  // Modals state
  const [editingRequest, setEditingRequest] = useState(null);
  const [viewingRequest, setViewingRequest] = useState(null);
  const [creatingCargo, setCreatingCargo] = useState(false);
  const [editingCargo, setEditingCargo] = useState(null);
  const [selectedVendorForDetail, setSelectedVendorForDetail] = useState(null);
  const [transferTargetVendor, setTransferTargetVendor] = useState(null);
  const [selectedCargoCompanyForDetail, setSelectedCargoCompanyForDetail] = useState(null);
  const [cancellingRequest, setCancellingRequest] = useState(null);
  const [receivingCargo, setReceivingCargo] = useState(null); // cargo awaiting receive date
  const [viewingCargoDoc, setViewingCargoDoc] = useState(null);
  useModalEscape(() => setViewingCargoDoc(null), !!viewingCargoDoc);

  const handleOpenDocument = (cargo, docType, fileName, fileData, field, dataField) => {
    if (!fileName) return;

    let effectiveData = fileData;
    // Check if any bundled item has packing list data as fallback
    if ((!effectiveData || effectiveData === "AVAILABLE") && docType?.toLowerCase().includes("packing")) {
      const match = (requests || []).find(r => r.cargoId === cargo?.id && r.itemPackingListData);
      if (match && match.itemPackingListData) {
        effectiveData = match.itemPackingListData;
      }
    }

    setViewingCargoDoc({
      cargo,
      docType,
      fileName,
      fileData: effectiveData || "",
      field,
      dataField,
      isMissing: !effectiveData && !fileName
    });
  };

  const handlePurchaserBillUpload = async (cargoObj, file) => {
    if (!file || !onUpdateCargo) return;
    const url = await uploadToCloudinary(file, "makpower_docs");
    const now = new Date().toISOString();
    onUpdateCargo({
      ...cargoObj,
      invoiceFile: file.name,
      invoiceData: url,
      billUploadedAt: now,
      billUploadedBy: currentUser?.name || currentUser?.id || "Purchaser",
      billStatus: "pending_verification",
      billVerifiedAt: "",
      billVerifiedBy: ""
    });
  };

  const handlePurchaserPackingUpload = async (cargoObj, file) => {
    if (!file || !onUpdateCargo) return;
    const url = await uploadToCloudinary(file, "makpower_docs");
    onUpdateCargo({
      ...cargoObj,
      packingListFile: file.name,
      packingListData: url
    });
  };

  const handlePurchaserReceiptUpload = async (cargoObj, file) => {
    if (!file || !onUpdateCargo) return;
    const url = await uploadToCloudinary(file, "makpower_docs");
    onUpdateCargo({
      ...cargoObj,
      cargoReceiptFile: file.name,
      cargoReceiptData: url
    });
  };
  // Vendor-ready bulk selection
  const [vrFilter, setVrFilter] = useState("");        // vendor filter for vendor-ready tab
  const [vrSelectedOrderDate, setVrSelectedOrderDate] = useState(""); // order date filter for vendor-ready tab
  const [vrChecked, setVrChecked] = useState([]);     // checked request ids
  const [vrDate, setVrDate] = useState(new Date().toISOString().split("T")[0]);
  const [vrNewQtyMap, setVrNewQtyMap] = useState({}); // { [reqId]: number }
  const [vrNewPriceMap, setVrNewPriceMap] = useState({}); // { [reqId]: number }
  const [vrNewReadyDateMap, setVrNewReadyDateMap] = useState({}); // { [reqId]: string }
  const [showVrExcelModal, setShowVrExcelModal] = useState(false);
  const [vrExcelNotification, setVrExcelNotification] = useState(null); // { matchedCount, dateAdjustedCount, unmatchedCount, unmatchedList, timestamp }
  const [vrSortDiffTop, setVrSortDiffTop] = useState(false);
  // Cargo-pickup bulk selection
  const [cpFilter, setCpFilter] = useState("");        // vendor filter for cargo-pickup tab
  const [cpChecked, setCpChecked] = useState([]);     // checked request ids
  const [cpDate, setCpDate] = useState(new Date().toISOString().split("T")[0]); // request to cancel

  // Form states for cargo planner
  const [plannerVendorId, setPlannerVendorId] = useState("");
  const [plannerPurchaserFilter, setPlannerPurchaserFilter] = useState(() => isAneesUser ? (currentUser?.id || "u-anees") : "all");
  const [checkedRequestIds, setCheckedRequestIds] = useState([]);
  const [plannerNewQtyMap, setPlannerNewQtyMap] = useState({}); // { [reqId]: number }
  const [plannerNewPriceMap, setPlannerNewPriceMap] = useState({}); // { [reqId]: number }
  const [plannerItemsPerCartonMap, setPlannerItemsPerCartonMap] = useState({}); // { [reqId]: number }
  const [cartonModalConfig, setCartonModalConfig] = useState(null); // { isOpen: boolean, targetMode: 'selected' | 'all' | 'missing' | 'single', singleItem?: object }
  const [plannerSortDiffTop, setPlannerSortDiffTop] = useState(false);
  const [showExcelUpdateModal, setShowExcelUpdateModal] = useState(false);
  const [excelNotification, setExcelNotification] = useState(null); // { matchedCount, unmatchedCount, unmatchedList, timestamp }

  // Step 5: Transit Tracking & Warehouse Receipting filters
  const [shipmentStatusFilter, setShipmentStatusFilter] = useState("in_transit"); // autoselected default: 'in_transit' | 'received' | 'all'
  const [shipmentVendorFilter, setShipmentVendorFilter] = useState("all");
  const [shipmentCargoSearch, setShipmentCargoSearch] = useState("");

  const handleNavigateStep = (stepKey, targetCargoId) => {
    const effectiveTab = (stepKey === "cargos" || stepKey === "shipments") ? "shipments" : stepKey;
    setActiveTab(effectiveTab);
    if (targetCargoId) {
      setShipmentStatusFilter("all");
      setShipmentVendorFilter("all");
      setShipmentCargoSearch(String(targetCargoId));
      setTimeout(() => {
        const el = document.getElementById(`step5-cargo-${targetCargoId}`) || 
                   document.getElementById(`cargo-card-${targetCargoId}`) ||
                   document.querySelector(`[id*="${targetCargoId}"]`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.style.transition = "all 0.4s ease";
          el.style.boxShadow = "0 0 30px rgba(56, 189, 248, 0.8), 0 0 10px #38bdf8";
          el.style.border = "2px solid #38bdf8";
          setTimeout(() => {
            el.style.boxShadow = "";
            el.style.border = "";
          }, 4500);
        }
      }, 350);
    }
  };

  // Upcoming Dates Dashboard states (First Page / Alerts Tab)
  const [upcomingViewMode, setUpcomingViewMode] = useState("all"); // 'all' | 'vendor_lots' | 'cargos' | 'alerts'
  const [upcomingSearch, setUpcomingSearch] = useState("");
  const [upcomingVendorFilter, setUpcomingVendorFilter] = useState("all");
  const [expandedUpcomingLots, setExpandedUpcomingLots] = useState({}); // { [lotKey]: boolean }
  const [expandedUpcomingCargos, setExpandedUpcomingCargos] = useState({}); // { [cargoId]: boolean }

  const handleExecuteAdminDelete = async (reason) => {
    if (!adminDeleteConfirm) return;
    try {
      const { requestIds, orderDate, title } = adminDeleteConfirm;
      if (orderDate && (!requestIds || requestIds.length === 0)) {
        if (onDeleteRequestsByDate) {
          await onDeleteRequestsByDate(orderDate, reason || `Admin deleted all orders for date ${orderDate}`);
        }
      } else if (requestIds && requestIds.length > 0) {
        if (onDeleteRequests) {
          await onDeleteRequests(requestIds, reason || `Admin deleted ${requestIds.length} order(s): ${title || ''}`);
        }
      }
      // Clear checked selections across all tabs
      if (requestIds && requestIds.length > 0) {
        const idSet = new Set(requestIds);
        setStep1CheckedIds(prev => prev.filter(id => !idSet.has(id)));
        setVrChecked(prev => prev.filter(id => !idSet.has(id)));
        setCheckedRequestIds(prev => prev.filter(id => !idSet.has(id)));
      }
      setAdminDeleteConfirm(null);
    } catch (err) {
      console.error("Admin delete failed:", err);
      alert("Failed to delete orders: " + (err.message || "Unknown error"));
    }
  };

  const downloadOrdersSampleFile = ({
    availableItems = [],
    targetDate = "",
    isExplicitSelection = false,
    newQtyMap = {},
    newPriceMap = {},
    filePrefix = "Sample_Shipping"
  }) => {
    const headers = ["Item Name", "Qty", "Price"];
    let pool = availableItems;
    if (!isExplicitSelection && targetDate && targetDate !== "all") {
      const filtered = availableItems.filter(r => {
        const rDateClean = parseFlexibleDate(r.orderDate);
        const selDateClean = parseFlexibleDate(targetDate);
        return r.orderDate === targetDate || (rDateClean && selDateClean && rDateClean === selDateClean);
      });
      if (filtered.length > 0) pool = filtered;
    }
    const rows = (pool && pool.length > 0)
      ? pool.map(r => {
          const customQty = newQtyMap[r.id];
          const effQty = (customQty !== undefined && customQty !== null && customQty !== "")
            ? customQty
            : (r.vendorOrderQuantity || r.orderQuantity || 50);
          const customPrice = newPriceMap[r.id];
          const effPrice = (customPrice !== undefined && customPrice !== null && customPrice !== "")
            ? customPrice
            : (r.priceRmb || 10);
          return [
            r.model || "Item Model",
            effQty,
            effPrice
          ];
        })
      : [
          ["M11", 50, 15.5],
          ["39LX", 100, 22.0],
          ["BLP837", 30, 8.5],
          ["BN51", 352, 12.0],
          ["BN5M", 50, 14.2]
        ];
    const filename = isExplicitSelection && pool.length > 0
      ? `${filePrefix}_Selected_${pool.length}_Items`
      : ((targetDate && targetDate !== "all") ? `${filePrefix}_${targetDate}` : `${filePrefix}_All_Dates`);
    downloadExcelOrCsv(headers, rows, filename);
  };

  const handleDownloadShippingSampleFile = (availableItems = [], targetDate = "", isExplicitSelection = false) => {
    downloadOrdersSampleFile({
      availableItems,
      targetDate,
      isExplicitSelection,
      newQtyMap: plannerNewQtyMap,
      newPriceMap: plannerNewPriceMap,
      filePrefix: "Sample_Shipping"
    });
  };

  const handleDownloadVrSampleFile = (availableItems = [], targetDate = "", isExplicitSelection = false) => {
    downloadOrdersSampleFile({
      availableItems,
      targetDate,
      isExplicitSelection,
      newQtyMap: vrNewQtyMap,
      newPriceMap: vrNewPriceMap,
      filePrefix: "Sample_Vendor_Ready"
    });
  };

  // Step 1 Batch Update & Paste State
  const [step1CheckedIds, setStep1CheckedIds] = useState([]);
  const [step1Mode, setStep1Mode] = useState("inline"); // "inline" | "standard"
  const [step1InlineEdits, setStep1InlineEdits] = useState({}); // { [reqId]: { vendorId, vendorSearchText, priceRmb, vendorEdd } }
  const [showStep1PasteModal, setShowStep1PasteModal] = useState(false);
  useModalEscape(() => setShowStep1PasteModal(false), showStep1PasteModal);
  const [step1PasteText, setStep1PasteText] = useState("");
  const [step1BatchVendorId, setStep1BatchVendorId] = useState("");
  const [step1BatchCurrency, setStep1BatchCurrency] = useState("RMB");
  const [step1BatchPrice, setStep1BatchPrice] = useState("");
  const [step1BatchEdd, setStep1BatchEdd] = useState("");
  const [step1SelectedOrderDate, setStep1SelectedOrderDate] = useState("");
  const [step1FeedbackMsg, setStep1FeedbackMsg] = useState("");
  const [lastFocusedStep1Index, setLastFocusedStep1Index] = useState(null);
  const [lastFocusedStep1Field, setLastFocusedStep1Field] = useState("price");

  const handleStep1PricePaste = (e, startRowIdx, pendingReqs) => {
    const clipboardData = e.clipboardData || window.clipboardData;
    if (!clipboardData) return;
    const pastedText = clipboardData.getData("text");
    if (!pastedText) return;

    e.preventDefault();
    e.stopPropagation();

    const lines = pastedText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return;

    const activeReqs = (sortedPendingReqs && sortedPendingReqs.length > 0) ? sortedPendingReqs : pendingReqs;
    let updatedCount = 0;

    setStep1InlineEdits(prev => {
      const updated = { ...prev };
      lines.forEach((line, lineIdx) => {
        const parsed = parsePastedPriceLine(line);
        if (!parsed) return;

        if (parsed.type === "model_price") {
          const matching = activeReqs.filter(r => isModelMatch(r.model, parsed.model));
          if (matching.length > 0) {
            matching.forEach(m => {
              updated[m.id] = {
                ...updated[m.id],
                priceRmb: parsed.price,
                ...(parsed.currency ? { currency: parsed.currency } : {})
              };
              updatedCount++;
            });
          }
        } else if (parsed.type === "price_only") {
          const targetReq = activeReqs[startRowIdx + lineIdx];
          if (targetReq) {
            updated[targetReq.id] = {
              ...updated[targetReq.id],
              priceRmb: parsed.price,
              ...(parsed.currency ? { currency: parsed.currency } : {})
            };
            updatedCount++;
          }
        }
      });
      return updated;
    });

    if (updatedCount > 0) {
      setStep1FeedbackMsg(`Pasted prices applied to ${updatedCount} item(s)`);
      setTimeout(() => setStep1FeedbackMsg(""), 3500);
    }
  };

  const handleApplyStep1PasteModal = (pendingReqs) => {
    if (!step1PasteText.trim()) return;
    const lines = step1PasteText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return;

    // Use sortedPendingReqs so order matches current table display, fallback to pendingReqs
    const activeReqs = (sortedPendingReqs && sortedPendingReqs.length > 0) ? sortedPendingReqs : pendingReqs;

    // Checked pool: if rows are selected via checkboxes, sequential prices apply to checked items first
    const checkedPool = step1CheckedIds.length > 0
      ? activeReqs.filter(r => step1CheckedIds.includes(r.id))
      : activeReqs;

    let matchedModelCount = 0;
    let sequentialCount = 0;
    let sequentialIdx = 0;
    const unmatchedModels = [];

    setStep1InlineEdits(prev => {
      const updated = { ...prev };

      lines.forEach((line) => {
        const parsed = parsePastedPriceLine(line);
        if (!parsed) return;

        if (parsed.type === "model_price") {
          const matching = activeReqs.filter(r => isModelMatch(r.model, parsed.model));
          if (matching.length > 0) {
            matching.forEach(m => {
              updated[m.id] = {
                ...updated[m.id],
                priceRmb: parsed.price,
                ...(parsed.currency ? { currency: parsed.currency } : {})
              };
              matchedModelCount++;
            });
          } else {
            unmatchedModels.push(parsed.model);
          }
        } else if (parsed.type === "price_only") {
          if (sequentialIdx < checkedPool.length) {
            const targetReq = checkedPool[sequentialIdx];
            updated[targetReq.id] = {
              ...updated[targetReq.id],
              priceRmb: parsed.price,
              ...(parsed.currency ? { currency: parsed.currency } : {})
            };
            sequentialCount++;
            sequentialIdx++;
          }
        }
      });

      return updated;
    });

    setStep1PasteText("");
    setShowStep1PasteModal(false);

    const totalApplied = matchedModelCount + sequentialCount;
    if (totalApplied > 0) {
      const parts = [];
      if (matchedModelCount > 0) parts.push(`${matchedModelCount} item(s) by Model`);
      if (sequentialCount > 0) parts.push(`${sequentialCount} item(s) in order`);
      let msg = `Applied prices to ${parts.join(" and ")}`;
      if (unmatchedModels.length > 0) {
        msg += ` (${unmatchedModels.length} model(s) not found: ${unmatchedModels.slice(0, 2).join(", ")})`;
      }
      setStep1FeedbackMsg(msg);
      setTimeout(() => setStep1FeedbackMsg(""), 4500);
    } else if (unmatchedModels.length > 0) {
      setStep1FeedbackMsg(`No matching unpriced orders found for model: ${unmatchedModels.join(", ")}`);
      setTimeout(() => setStep1FeedbackMsg(""), 4500);
    }
  };

  const handleSaveStep1Batch = (pendingReqs, reqIdsToSave = null) => {
    const targetIds = reqIdsToSave || (step1CheckedIds.length > 0 ? step1CheckedIds : pendingReqs.map(r => r.id));
    const toUpdate = [];

    targetIds.forEach(id => {
      const r = pendingReqs.find(x => x.id === id);
      if (!r) return;

      const edit = step1InlineEdits[id] || {};
      const searchVendor = edit.vendorSearchText
        ? vendors.find(v => v.name.toLowerCase() === edit.vendorSearchText.trim().toLowerCase())?.id
        : null;
      const finalVendorId = searchVendor || edit.vendorId || r.vendorId || (vendors[0]?.id || "");
      const finalPrice = edit.priceRmb !== undefined ? edit.priceRmb : r.priceRmb;
      const finalEdd = edit.vendorEdd || r.vendorEdd;
      const finalVendorOrderQty = edit.vendorOrderQuantity !== undefined 
        ? parseInt(edit.vendorOrderQuantity, 10) 
        : (r.vendorOrderQuantity ? parseInt(r.vendorOrderQuantity, 10) : parseInt(r.orderQuantity, 10));

      if (!finalVendorId || !finalPrice || !finalEdd) return;

      const qty = finalVendorOrderQty || 1;
      const priceNum = parseFloat(finalPrice);
      const totalRmb = priceNum * qty;
      const advance = parseFloat(r.advancePayment || 0);

      const finalCurrency = edit.currency || r.currency || step1BatchCurrency || "RMB";

      toUpdate.push({
        ...r,
        purchaserId: r.purchaserId || currentUser?.id,
        vendorId: finalVendorId,
        vendorOrderQuantity: finalVendorOrderQty,
        currency: finalCurrency,
        priceRmb: priceNum,
        totalRmb: totalRmb,
        advancePayment: advance,
        balancePayment: totalRmb - advance,
        vendorEdd: finalEdd,
        purchaseUpdated: r.purchaseUpdated || "No",
        purchaseUpdatedAt: r.purchaseUpdatedAt || "",
        purchaseUpdatedBy: r.purchaseUpdatedBy || "",
        purchaseUpdatedById: r.purchaseUpdatedById || "",
        pricedAt: r.pricedAt || new Date().toISOString(),
        vendorAssignedAt: r.vendorAssignedAt || new Date().toISOString(),
        vendorAssignedBy: r.vendorAssignedBy || currentUser?.id || "",
        vendorAssignedByName: r.vendorAssignedByName || currentUser?.name || currentUser?.role || "Purchaser"
      });
    });

    if (toUpdate.length > 0) {
      if (batchUpdateRequests) {
        batchUpdateRequests(toUpdate, "PRICE_REQUEST_BATCH", `Updated pricing & EDD for ${toUpdate.length} item(s)`);
      } else {
        toUpdate.forEach(item => onUpdateRequest(item));
      }
      setStep1CheckedIds([]);
      setStep1InlineEdits(prev => {
        const copy = { ...prev };
        toUpdate.forEach(u => delete copy[u.id]);
        return copy;
      });
    }
  };

  // Calculate today's date for alerts & missed target checks
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = today.toISOString().split("T")[0];

  // Helper to ensure dates are valid and 00xx years are fixed to 20xx
  const cleanDateVal = (d) => {
    if (!d) return "";
    return parseFlexibleDate(d) || d;
  };

  // Sanitize requests to guarantee 00xx or 2-digit years are corrected across all purchasers
  const sanitizedRequests = useMemo(() => {
    return (requests || []).map(r => {
      const vEdd = cleanDateVal(r.vendorEdd);
      const oDate = cleanDateVal(r.orderDate);
      const reqDate = cleanDateVal(r.requiredByDate);
      const vrDate = cleanDateVal(r.vendorReadyDate);
      const recDate = cleanDateVal(r.actualReceivedDate);
      if (
        (r.vendorEdd && vEdd !== r.vendorEdd) ||
        (r.orderDate && oDate !== r.orderDate) ||
        (r.requiredByDate && reqDate !== r.requiredByDate) ||
        (r.vendorReadyDate && vrDate !== r.vendorReadyDate) ||
        (r.actualReceivedDate && recDate !== r.actualReceivedDate)
      ) {
        return {
          ...r,
          vendorEdd: vEdd || r.vendorEdd,
          orderDate: oDate || r.orderDate,
          requiredByDate: reqDate || r.requiredByDate,
          vendorReadyDate: vrDate || r.vendorReadyDate,
          actualReceivedDate: recDate || r.actualReceivedDate
        };
      }
      return r;
    });
  }, [requests]);

  // Filter requests based on user role and dashboard purchaser filter
  const isSearchAdmin = hasFullPurchaseAccess;
  const rawMyRequests = useMemo(() => {
    if (!hasFullPurchaseAccess) {
      return sanitizedRequests.filter(r => isRequestForUser(r, currentUser, purchasers));
    }
    if (dashboardPurchaserFilter && dashboardPurchaserFilter !== "all") {
      const targetP = (purchasers || []).find(p => p.id === dashboardPurchaserFilter) || { id: dashboardPurchaserFilter };
      return sanitizedRequests.filter(r => isRequestForUser(r, targetP, purchasers));
    }
    return sanitizedRequests;
  }, [sanitizedRequests, hasFullPurchaseAccess, dashboardPurchaserFilter, currentUser, purchasers]);

  // Helper: check if target date is missed
  const isTargetDateMissed = (r) => {
    if (r.isMaterialRec === "Yes" || r.status === "Cancelled") return false;
    const targetDateStr = cleanDateVal(r.vendorEdd) || cleanDateVal(r.requiredByDate);
    if (!targetDateStr) return false;
    const dt = new Date(targetDateStr);
    let yr = dt.getFullYear();
    if (yr < 100) yr = 2000 + yr;
    else if (yr >= 1900 && yr < 1950) yr = yr + 100;
    const target = new Date(yr, dt.getMonth(), dt.getDate());
    return target < today;
  };

  // Requirement 5: Filter items whose target date is missed when toggle is active
  const allMyRequests = missedTargetOnly 
    ? rawMyRequests.filter(r => isTargetDateMissed(r))
    : rawMyRequests;

  // Active requests (not cancelled)
  const myRequests = allMyRequests.filter(r => r.status !== "Cancelled");
  // Cancelled requests
  const cancelledRequests = allMyRequests.filter(r => r.status === "Cancelled");
  
  // 1. Reconcile all available cargos (base + synthesized from active requests)
  const allAvailableCargos = useMemo(() => {
    return reconcileCargosWithRequests(cargos, requests, vendors);
  }, [cargos, requests, vendors]);

  // 2. Scoped cargos: Exclude ghost/empty cargos with 0 items, and isolate to current purchaser
  const myCargos = useMemo(() => {
    return allAvailableCargos.filter(c => {
      const cargoItems = (requests || []).filter(r => isCargoMatch(r.cargoId, c) && r.status !== "Cancelled");
      if (cargoItems.length === 0) return false; // Filter out empty/ghost cargos with 0 items
      if (!hasFullPurchaseAccess) {
        return cargoItems.some(r => isRequestForUser(r, currentUser, purchasers));
      }
      if (dashboardPurchaserFilter && dashboardPurchaserFilter !== "all") {
        const targetP = (purchasers || []).find(p => p.id === dashboardPurchaserFilter) || { id: dashboardPurchaserFilter };
        return cargoItems.some(r => isRequestForUser(r, targetP, purchasers));
      }
      return true;
    });
  }, [allAvailableCargos, requests, hasFullPurchaseAccess, dashboardPurchaserFilter, currentUser, purchasers]);

  // Step 5 shipments counts
  const step5InTransitCount = useMemo(() => {
    return (myCargos || []).filter(c => c.isMaterialRec !== "Yes").length;
  }, [myCargos]);

  const step5ReceivedCount = useMemo(() => {
    return (myCargos || []).filter(c => c.isMaterialRec === "Yes").length;
  }, [myCargos]);

  // Unique vendors present in Step 5 cargos for the vendor filter dropdown
  const step5VendorOptions = useMemo(() => {
    const baseCargos = (myCargos || []).filter(cargo => {
      if (shipmentStatusFilter === "in_transit" && cargo.isMaterialRec === "Yes") return false;
      if (shipmentStatusFilter === "received" && cargo.isMaterialRec !== "Yes") return false;
      return true;
    });
    const vendorMap = new Map();
    baseCargos.forEach(cargo => {
      const name = resolveCargoVendorName(cargo, vendors, requests);
      const vKey = cargo.vendorId || name;
      if (vKey) {
        const currentCount = vendorMap.get(vKey)?.count || 0;
        vendorMap.set(vKey, { id: vKey, name, count: currentCount + 1 });
      }
    });
    return Array.from(vendorMap.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [myCargos, shipmentStatusFilter, vendors, requests]);

  // Step 5 filtered cargos
  const filteredStep5Cargos = useMemo(() => {
    return (myCargos || []).filter(cargo => {
      // 1. Status Filter (autoselected default: "in_transit")
      if (shipmentStatusFilter === "in_transit" && cargo.isMaterialRec === "Yes") return false;
      if (shipmentStatusFilter === "received" && cargo.isMaterialRec !== "Yes") return false;

      // 2. Vendor Filter
      if (shipmentVendorFilter !== "all") {
        const resolvedName = resolveCargoVendorName(cargo, vendors, requests);
        if (cargo.vendorId !== shipmentVendorFilter && resolvedName !== shipmentVendorFilter) return false;
      }

      // 3. Cargo Name / Code / Detail / Item search
      if (shipmentCargoSearch && shipmentCargoSearch.trim()) {
        const q = shipmentCargoSearch.trim().toLowerCase();
        const cargoCode = (cargo.id || "").toLowerCase();
        const cargoDetail = (cargo.cargoDetail || "").toLowerCase();
        const ccName = ((cargoCompanies || []).find(cc => cc.id === cargo.cargoCompanyId)?.name || cargo.cargoCompanyName || "").toLowerCase();
        const vName = resolveCargoVendorName(cargo, vendors, requests).toLowerCase();

        const matchesCargo = cargoCode.includes(q) || cargoDetail.includes(q) || ccName.includes(q) || vName.includes(q);
        if (!matchesCargo) {
          const items = (requests || []).filter(r => isCargoMatch(r.cargoId, cargo) && r.status !== "Cancelled");
          const matchesItem = items.some(it => (it.model || "").toLowerCase().includes(q));
          if (!matchesItem) return false;
        }
      }

      return true;
    });
  }, [myCargos, shipmentStatusFilter, shipmentVendorFilter, shipmentCargoSearch, cargoCompanies, vendors, requests]);

  // Aggregate metrics for filtered Step 5
  const step5FilteredMetrics = useMemo(() => {
    let totalPieces = 0;
    let totalCartons = 0;
    let totalCost = 0;

    filteredStep5Cargos.forEach(cargo => {
      const cargoItems = hasFullPurchaseAccess
        ? (requests || []).filter(r => isCargoMatch(r.cargoId, cargo) && r.status !== "Cancelled")
        : (requests || []).filter(r => isCargoMatch(r.cargoId, cargo) && isRequestForUser(r, currentUser, purchasers) && r.status !== "Cancelled");

      const pcs = cargoItems.reduce((acc, r) => acc + (Number(r.vendorOrderQuantity || r.orderQuantity) || 0), 0);
      totalPieces += pcs;
      totalCartons += calculateCargoTotalCartons(cargo, requests);
      totalCost += Number(calculateTotalCargoPrice(cargo) || 0);
    });

    return { totalPieces, totalCartons, totalCost };
  }, [filteredStep5Cargos, requests, hasFullPurchaseAccess, currentUser, purchasers]);

  // Step 1: All unpriced pending requests
  const allStep1UnpricedReqs = useMemo(() => {
    return (myRequests || []).filter(r => !r.priceRmb && r.status !== "Cancelled");
  }, [myRequests]);

  // Step 1: Filtered unpriced requests (filtered by Order Date when selected)
  const step1PendingReqs = useMemo(() => {
    if (!step1SelectedOrderDate) return allStep1UnpricedReqs;
    const cleanDate = step1SelectedOrderDate.trim();
    return allStep1UnpricedReqs.filter(r => {
      const d = (r.orderDate || (r.createdAt ? r.createdAt.split("T")[0] : "") || "").trim();
      return d === cleanDate;
    });
  }, [allStep1UnpricedReqs, step1SelectedOrderDate]);

  const pendingReqs = step1PendingReqs;

  const { items: sortedPendingReqs, copyToastMessage: step1Toast, RenderSortHeader: RenderStep1SortHeader } = useSortableData(step1PendingReqs);
  const allStep1Checked = step1PendingReqs.length > 0 && step1CheckedIds.length === step1PendingReqs.length;

  const handleStep1FillDown = (currentRowIndex, field = "price") => {
    if (!sortedPendingReqs || sortedPendingReqs.length === 0) return;

    const currentReq = sortedPendingReqs[currentRowIndex];
    if (!currentReq) return;

    const isCurrentChecked = step1CheckedIds.includes(currentReq.id);
    let targetIds = [];
    let sourceReq = null;

    if (step1CheckedIds.length > 0 && isCurrentChecked) {
      sourceReq = currentReq;
      targetIds = step1CheckedIds;
    } else if (step1CheckedIds.length > 0 && !isCurrentChecked) {
      if (currentRowIndex > 0) {
        sourceReq = sortedPendingReqs[currentRowIndex - 1];
        targetIds = [currentReq.id];
      }
    } else {
      if (currentRowIndex > 0) {
        sourceReq = sortedPendingReqs[currentRowIndex - 1];
        targetIds = [currentReq.id];
      } else {
        setStep1FeedbackMsg("Top row has no row above to copy from (Ctrl+D)");
        setTimeout(() => setStep1FeedbackMsg(""), 3000);
        return;
      }
    }

    if (!sourceReq || targetIds.length === 0) return;

    const sourceEdits = step1InlineEdits[sourceReq.id] || {};
    const srcVendorId = sourceEdits.vendorId !== undefined ? sourceEdits.vendorId : (sourceReq.vendorId || "");
    const srcVendorSearchText = sourceEdits.vendorSearchText !== undefined 
      ? sourceEdits.vendorSearchText 
      : (accessibleVendors.find(v => v.id === srcVendorId)?.name || "");
    const srcPrice = sourceEdits.priceRmb !== undefined ? sourceEdits.priceRmb : (sourceReq.priceRmb || "");
    const srcCurrency = sourceEdits.currency || sourceReq.currency || "RMB";
    const srcEdd = sourceEdits.vendorEdd !== undefined ? sourceEdits.vendorEdd : (sourceReq.vendorEdd || "");
    const srcQty = sourceEdits.vendorOrderQuantity !== undefined ? sourceEdits.vendorOrderQuantity : (sourceReq.vendorOrderQuantity || sourceReq.orderQuantity || "");

    setStep1InlineEdits(prev => {
      const updated = { ...prev };
      targetIds.forEach(id => {
        const prevEdit = updated[id] || {};
        if (field === "price" || field === "currency") {
          updated[id] = {
            ...prevEdit,
            priceRmb: srcPrice,
            currency: srcCurrency
          };
        } else if (field === "vendor") {
          updated[id] = {
            ...prevEdit,
            vendorId: srcVendorId,
            vendorSearchText: srcVendorSearchText
          };
        } else if (field === "edd") {
          updated[id] = {
            ...prevEdit,
            vendorEdd: srcEdd
          };
        } else if (field === "qty") {
          updated[id] = {
            ...prevEdit,
            vendorOrderQuantity: srcQty
          };
        } else {
          updated[id] = {
            ...prevEdit,
            priceRmb: srcPrice,
            currency: srcCurrency,
            vendorId: srcVendorId,
            vendorSearchText: srcVendorSearchText,
            vendorEdd: srcEdd
          };
        }
      });
      return updated;
    });

    const fieldLabel = (field === "price" || field === "currency") 
      ? "Price & Currency" 
      : field === "vendor" 
        ? "Vendor" 
        : field === "edd" 
          ? "EDD" 
          : field === "qty" 
            ? "Quantity" 
            : "Details";

    const feedback = targetIds.length > 1 
      ? `Filled down ${fieldLabel} to ${targetIds.length} items (Ctrl+D)` 
      : `Copied ${fieldLabel} from row above (Ctrl+D)`;
    setStep1FeedbackMsg(feedback);
    setTimeout(() => setStep1FeedbackMsg(""), 3500);
  };

  // Keyboard shortcut listener for Ctrl+D in Step 1
  React.useEffect(() => {
    const handleGlobalStep1KeyDown = (e) => {
      if (activeTab !== "pending") return;
      if ((e.ctrlKey || e.metaKey) && (e.key === "d" || e.key === "D")) {
        if (lastFocusedStep1Index !== null && lastFocusedStep1Index >= 0) {
          e.preventDefault();
          e.stopPropagation();
          handleStep1FillDown(lastFocusedStep1Index, lastFocusedStep1Field || "price");
        } else if (step1CheckedIds.length > 0 && sortedPendingReqs && sortedPendingReqs.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          const firstCheckedIdx = sortedPendingReqs.findIndex(r => step1CheckedIds.includes(r.id));
          handleStep1FillDown(firstCheckedIdx >= 0 ? firstCheckedIdx : 0, "price");
        }
      }
    };

    window.addEventListener("keydown", handleGlobalStep1KeyDown, true);
    return () => window.removeEventListener("keydown", handleGlobalStep1KeyDown, true);
  }, [activeTab, lastFocusedStep1Index, lastFocusedStep1Field, step1CheckedIds, sortedPendingReqs, step1InlineEdits, accessibleVendors]);

  // Unique order dates present in ALL Step 1 pending unpriced requests
  const step1AvailableOrderDates = useMemo(() => {
    const countMap = {};
    (allStep1UnpricedReqs || []).forEach(r => {
      const d = (r.orderDate || (r.createdAt ? r.createdAt.split("T")[0] : "") || "").trim();
      if (d) {
        countMap[d] = (countMap[d] || 0) + 1;
      }
    });
    return Object.entries(countMap)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, count]) => ({ date, count }));
  }, [allStep1UnpricedReqs]);

  // Active vendors & options for CustomSelect dropdowns
  const activeVendors = useMemo(() => {
    return (accessibleVendors || []).filter(v => String(v.status || "Active").trim().toLowerCase() !== "inactive");
  }, [accessibleVendors]);

  const vendorSelectOptions = useMemo(() => {
    return activeVendors.map(v => ({
      value: v.id,
      label: v.name,
      sublabel: v.contactPerson ? `${v.contactPerson}${v.phone ? ` • ${v.phone}` : ""}` : undefined
    }));
  }, [activeVendors]);

  const step1OrderDateOptions = useMemo(() => {
    return [
      { value: "", label: `All Order Dates (${allStep1UnpricedReqs.length})` },
      ...step1AvailableOrderDates.map(({ date, count }) => ({
        value: date,
        label: `${date} (${count} item${count !== 1 ? "s" : ""})`,
        count: count
      }))
    ];
  }, [step1AvailableOrderDates, allStep1UnpricedReqs.length]);

  const currencyOptions = useMemo(() => [
    { value: "RMB", label: "RMB (¥)" },
    { value: "USD", label: "USD ($)" },
    { value: "INR", label: "INR (₹)" }
  ], []);

  const rowCurrencyOptions = useMemo(() => [
    { value: "RMB", label: "¥ RMB" },
    { value: "USD", label: "$ USD" },
    { value: "INR", label: "₹ INR" }
  ], []);

  const handleOrderDateFilterChange = (val) => {
    const cleanVal = (val || "").trim();
    setStep1SelectedOrderDate(cleanVal);
    setStep1CheckedIds([]);
    if (cleanVal) {
      const count = allStep1UnpricedReqs.filter(r => {
        const d = (r.orderDate || (r.createdAt ? r.createdAt.split("T")[0] : "") || "").trim();
        return d === cleanVal;
      }).length;
      setStep1FeedbackMsg(`Filtered to ${count} order(s) for ${cleanVal}`);
    } else {
      setStep1FeedbackMsg("Showing all order dates");
    }
    setTimeout(() => setStep1FeedbackMsg(""), 3000);
  };

  // Step 2: Candidate pool of all priced orders not yet vendor ready for the chosen vendor
  const vrCandidatePool = useMemo(() => {
    return myRequests.filter(r =>
      r.priceRmb && !r.vendorReadyDate && !r.cargoId && r.status !== "Cancelled" &&
      (vrFilter === "" || r.vendorId === vrFilter)
    );
  }, [myRequests, vrFilter]);

  // Step 2: Available order dates for the filtered vendor
  const vrAvailableDates = useMemo(() => {
    const dateMap = {};
    vrCandidatePool.forEach(r => {
      const d = r.orderDate || "No Date";
      if (!dateMap[d]) dateMap[d] = { date: d, count: 0, qty: 0 };
      dateMap[d].count++;
      dateMap[d].qty += parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
    });
    return Object.values(dateMap).sort((a, b) => b.date.localeCompare(a.date));
  }, [vrCandidatePool]);

  // Step 2: Vendor Ready sorting (filtered by selected Order Date if any)
  const rawVrItems = useMemo(() => {
    return vrCandidatePool.filter(r => {
      if (vrSelectedOrderDate) {
        const rDateClean = parseFlexibleDate(r.orderDate);
        const selDateClean = parseFlexibleDate(vrSelectedOrderDate);
        const matches = r.orderDate === vrSelectedOrderDate || (rDateClean && selDateClean && rDateClean === selDateClean);
        if (!matches) return false;
      }
      return true;
    });
  }, [vrCandidatePool, vrSelectedOrderDate]);
  const { items: vrItems, copyToastMessage: vrToast, RenderSortHeader: RenderStep2SortHeader } = useSortableData(rawVrItems);

  // Step 3 Planner candidate requests (Cross-purchaser for Purchase Manager, Himanshi, and Admin)
  const plannerCandidateRequests = useMemo(() => {
    if (hasFullPurchaseAccess) {
      return (requests || []).filter(r => {
        if (!r.priceRmb || r.cargoId || r.status === "Cancelled") return false;
        if (plannerPurchaserFilter === "all") return true;
        const targetPurchaser = (purchasers || []).find(p => p.id === plannerPurchaserFilter) || { id: plannerPurchaserFilter };
        return isRequestForUser(r, targetPurchaser, purchasers);
      });
    }
    return (myRequests || []).filter(r => r.priceRmb && !r.cargoId && r.status !== "Cancelled");
  }, [requests, myRequests, hasFullPurchaseAccess, currentUser, plannerPurchaserFilter, purchasers]);

  // Step 3 Vendors available in dropdown (only vendors with pending orders ready for cargo consolidation)
  const plannerAvailableVendors = useMemo(() => {
    const targetPurchaser = hasFullPurchaseAccess
      ? (plannerPurchaserFilter === "all" ? null : ((purchasers || []).find(p => p.id === plannerPurchaserFilter) || { id: plannerPurchaserFilter }))
      : currentUser;

    const vendorCandidateMap = new Map();
    plannerCandidateRequests.forEach(r => {
      if (r.vendorId) {
        vendorCandidateMap.set(r.vendorId, (vendorCandidateMap.get(r.vendorId) || 0) + 1);
      }
    });

    return (vendors || [])
      .filter(v => String(v.status || "Active").trim().toLowerCase() !== "inactive")
      .filter(v => {
        if (!targetPurchaser && hasFullPurchaseAccess) return true;
        return isVendorForUser(v, targetPurchaser || currentUser, requests);
      })
      .filter(v => (vendorCandidateMap.get(v.id) || 0) > 0)
      .sort((a, b) => {
        const countA = vendorCandidateMap.get(a.id) || 0;
        const countB = vendorCandidateMap.get(b.id) || 0;
        if (countB !== countA) return countB - countA;
        return (a.name || "").localeCompare(b.name || "");
      });
  }, [vendors, hasFullPurchaseAccess, currentUser, plannerPurchaserFilter, plannerCandidateRequests, requests, purchasers]);

  // If the currently selected vendor no longer has pending orders in Step 3, reset selection cleanly
  useEffect(() => {
    if (plannerVendorId && !plannerAvailableVendors.some(v => v.id === plannerVendorId)) {
      setPlannerVendorId("");
      setCheckedRequestIds([]);
      setPlannerNewQtyMap({});
      setPlannerNewPriceMap({});
      setPlannerItemsPerCartonMap({});
      setStep3SelectedOrderDate("");
      setStep3SelectedCategory("");
      setStep3ModelSearch("");
      setExcelNotification(null);
    }
  }, [plannerVendorId, plannerAvailableVendors]);

  // Step 4: Cargo Pickup sorting
  const rawCpItems = useMemo(() => {
    return myRequests.filter(r =>
      r.priceRmb && r.vendorReadyDate && !r.cargoPickupDate && r.status !== "Cancelled" &&
      (cpFilter === "" || r.vendorId === cpFilter)
    );
  }, [myRequests, cpFilter]);
  const { items: cpItems, copyToastMessage: cpToast, RenderSortHeader: RenderStep4SortHeader } = useSortableData(rawCpItems);

  // Received History sorting
  const rawReceivedRequests = useMemo(() => {
    const base = isSearchAdmin
      ? requests
      : isPurchaseManager
        ? (requests || []).filter(r => isRequestForUser(r, currentUser, purchasers) || r.cargoReceivedBy === currentUser?.id)
        : myRequests;
    return (base || []).filter(r => r.isMaterialRec === "Yes");
  }, [requests, myRequests, isSearchAdmin, isPurchaseManager, currentUser, purchasers]);
  const { items: sortedReceivedRequests, copyToastMessage: receivedToast, RenderSortHeader: RenderReceivedSortHeader } = useSortableData(rawReceivedRequests);

  // Cancelled Orders sorting
  const { items: sortedCancelledRequests, copyToastMessage: cancelledToast, RenderSortHeader: RenderCancelledSortHeader } = useSortableData(cancelledRequests);

  // Helper: check due status for pricing items
  const getEddAlertStatus = (r) => {
    if (r.isMaterialRec === "Yes" || r.status === "Cancelled" || r.cargoId) return null;
    const targetDate = r.vendorReadyDate || r.vendorEdd || (!r.priceRmb ? r.requiredByDate : null);
    if (!targetDate) return null;
    const edd = new Date(targetDate);
    const diffTime = edd - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays < 0) return { label: "OVERDUE", type: "danger", days: Math.abs(diffDays) };
    if (diffDays <= 3) return { label: "DUE SOON", type: "warning", days: diffDays };
    return null;
  };

  // Helper: check cargo ETA status
  const getEtaAlertStatus = (c) => {
    if (!c.cargoEta || c.isMaterialRec === "Yes") return null;
    const eta = new Date(c.cargoEta);
    const diffTime = eta - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays < 0) return { label: "CARGO OVERDUE", type: "danger", days: Math.abs(diffDays) };
    if (diffDays <= 3) return { label: "CARGO ETA SOON", type: "warning", days: diffDays };
    return null;
  };

  // Compile alerts
  const overdueRequests = myRequests.map(r => ({ req: r, alert: getEddAlertStatus(r) })).filter(x => x.alert !== null);
  const overdueCargos = myCargos.map(c => ({ cargo: c, alert: getEtaAlertStatus(c) })).filter(x => x.alert !== null);

  const totalAlertsCount = overdueRequests.length + overdueCargos.length;

  // Upcoming Vendor Lots: active orders pending with vendors (not received and not in cargo)
  const upcomingVendorLots = useMemo(() => {
    const pendingOrders = (myRequests || []).filter(r => 
      r.status !== "Cancelled" && 
      r.isMaterialRec !== "Yes" && 
      !r.cargoId
    );

    const lotMap = new Map();

    pendingOrders.forEach(r => {
      // 1. Direct match with vendors table:
      const directVendor = (vendors || []).find(v => v && (v.id === r.vendorId || (v.name && v.name.trim().toLowerCase() === String(r.vendorName || '').trim().toLowerCase())));
      let vId = directVendor ? directVendor.id : (r.vendorId || "unknown");
      let vName = directVendor ? directVendor.name : (r.vendorName || "Unknown Vendor");

      // 2. Only if vendor is genuinely unknown:
      if (!directVendor || vName === "Unknown Vendor" || vName === "—" || vName === "Unassigned Vendor") {
        const resV = resolveItemVendor(r, vendors, requests, cargos);
        if (resV && resV.name && resV.name !== "Unknown Vendor") {
          vId = resV.id || vId;
          vName = resV.name;
        }
      }

      const lotDate = r.orderDate || "No Date";
      const lotKey = `${vId}__${lotDate}`;

      if (!lotMap.has(lotKey)) {
        lotMap.set(lotKey, {
          lotKey,
          vendorId: vId,
          vendorName: vName,
          orderDate: lotDate,
          items: [],
          totalQty: 0,
          totalPcs: 0,
          totalAmountRmb: 0,
          vendorEdds: new Set(),
          modelsList: [],
          stageCounts: { pendingPrice: 0, vendorReady: 0, cargoPlanner: 0 }
        });
      }

      const lot = lotMap.get(lotKey);
      lot.items.push(r);
      const qty = Number(r.vendorOrderQuantity || r.orderQuantity) || 0;
      lot.totalQty += qty;
      lot.totalPcs += qty;
      if (r.totalRmb) {
        lot.totalAmountRmb += Number(r.totalRmb) || 0;
      }
      if (r.vendorEdd) {
        const cleanEdd = parseFlexibleDate(r.vendorEdd) || r.vendorEdd;
        lot.vendorEdds.add(cleanEdd);
      }
      if (!lot.modelsList.includes(r.model)) {
        lot.modelsList.push(r.model);
      }

      if (!r.priceRmb) {
        lot.stageCounts.pendingPrice++;
      } else if (!r.vendorReadyDate) {
        lot.stageCounts.vendorReady++;
      } else {
        lot.stageCounts.cargoPlanner++;
      }
    });

    const cleanPrimaryEdd = (raw) => {
      if (!raw) return "";
      let s = String(raw).trim();
      if (/^00\d{2}[-\/\.]/.test(s)) s = "20" + s.slice(2);
      return parseFlexibleDate(s) || s;
    };

    const lots = Array.from(lotMap.values()).map(lot => {
      const eddArray = Array.from(lot.vendorEdds).filter(Boolean).map(cleanPrimaryEdd).sort();
      const primaryEdd = eddArray.length > 0 ? eddArray[0] : "";
      
      let diffDays = null;
      let statusLabel = "Awaiting EDD";
      let statusType = "secondary";

      if (primaryEdd) {
        const cleanEdd = parseFlexibleDate(primaryEdd) || primaryEdd;
        const eddDate = new Date(cleanEdd);
        if (!isNaN(eddDate.getTime())) {
          const now = new Date();
          now.setHours(0, 0, 0, 0);
          let yr = eddDate.getFullYear();
          if (yr < 100) yr = 2000 + yr;
          else if (yr >= 1900 && yr < 1950) yr = yr + 100;
          const target = new Date(yr, eddDate.getMonth(), eddDate.getDate());
          diffDays = Math.round((target - now) / (1000 * 60 * 60 * 24));

          if (diffDays < 0) {
            statusLabel = `Overdue by ${Math.abs(diffDays)}d`;
            statusType = "danger";
          } else if (diffDays === 0) {
            statusLabel = "Ready Today";
            statusType = "warning";
          } else if (diffDays === 1) {
            statusLabel = "Ready Tomorrow";
            statusType = "warning";
          } else if (diffDays <= 5) {
            statusLabel = `Due in ${diffDays}d`;
            statusType = "info";
          } else {
            statusLabel = `In ${diffDays}d`;
            statusType = "success";
          }
        }
      }

      return {
        ...lot,
        primaryEdd,
        allEdds: eddArray,
        diffDays,
        statusLabel,
        statusType
      };
    });

    return lots.sort((a, b) => {
      if (a.primaryEdd && b.primaryEdd) {
        return a.primaryEdd.localeCompare(b.primaryEdd);
      }
      if (a.primaryEdd) return -1;
      if (b.primaryEdd) return 1;
      return b.orderDate.localeCompare(a.orderDate);
    });
  }, [myRequests, vendors]);

  // Upcoming Cargo Lots: active in-transit cargos
  const upcomingCargoLots = useMemo(() => {
    const inTransit = (myCargos || []).filter(c => c.isMaterialRec !== "Yes");

    const cargosList = inTransit.map(cargo => {
      const vName = resolveCargoVendorName(cargo, vendors, requests);
      const cargoName = (cargoCompanies || []).find(cc => cc.id === cargo.cargoCompanyId)?.name || (cargo.cargoDetail && !cargo.cargoDetail.startsWith("cargo-") ? cargo.cargoDetail : null) || (cargo.carrierName && cargo.carrierName !== "—" ? cargo.carrierName : null) || cargo.cargoCompanyName || (cargo.vendorName ? `${cargo.vendorName} Cargo` : (cargo.id ? `Cargo #${cargo.id.slice(-6)}` : "—"));
      
      const cargoItems = hasFullPurchaseAccess
        ? (requests || []).filter(r => isCargoMatch(r.cargoId, cargo) && r.status !== "Cancelled")
        : (requests || []).filter(r => isCargoMatch(r.cargoId, cargo) && isRequestForUser(r, currentUser, purchasers) && r.status !== "Cancelled");

      const totalPcs = cargoItems.reduce((acc, r) => acc + (Number(r.vendorOrderQuantity || r.orderQuantity) || 0), 0);
      const totalCartons = calculateCargoTotalCartons(cargo, requests);

      let diffDays = null;
      let statusLabel = cargo.cargoEta ? "In Transit" : "Dispatched";
      let statusType = "info";

      if (cargo.cargoEta) {
        const cleanEta = parseFlexibleDate(cargo.cargoEta) || cargo.cargoEta;
        const etaDate = new Date(cleanEta);
        if (!isNaN(etaDate.getTime())) {
          const now = new Date();
          now.setHours(0, 0, 0, 0);
          let yr = etaDate.getFullYear();
          if (yr < 100) yr = 2000 + yr;
          else if (yr >= 1900 && yr < 1950) yr = yr + 100;
          const target = new Date(yr, etaDate.getMonth(), etaDate.getDate());
          diffDays = Math.round((target - now) / (1000 * 60 * 60 * 24));

          if (diffDays < 0) {
            statusLabel = `Overdue by ${Math.abs(diffDays)}d`;
            statusType = "danger";
          } else if (diffDays === 0) {
            statusLabel = "Arriving Today!";
            statusType = "warning";
          } else if (diffDays === 1) {
            statusLabel = "Arriving Tomorrow";
            statusType = "warning";
          } else if (diffDays <= 5) {
            statusLabel = `Arriving in ${diffDays}d`;
            statusType = "info";
          } else {
            statusLabel = `In Transit (${diffDays}d)`;
            statusType = "success";
          }
        }
      }

      return {
        ...cargo,
        vendorName: vName,
        cargoName,
        cargoItems,
        totalPcs,
        totalCartons,
        diffDays,
        statusLabel,
        statusType
      };
    });

    return cargosList.sort((a, b) => {
      if (a.cargoEta && b.cargoEta) {
        return a.cargoEta.localeCompare(b.cargoEta);
      }
      if (a.cargoEta) return -1;
      if (b.cargoEta) return 1;
      return (b.cargoShippingDate || "").localeCompare(a.cargoShippingDate || "");
    });
  }, [myCargos, vendors, cargoCompanies, requests, hasFullPurchaseAccess, currentUser, purchasers]);

  // Filtered upcoming vendor lots
  const filteredUpcomingVendorLots = useMemo(() => {
    return upcomingVendorLots.filter(lot => {
      if (upcomingVendorFilter !== "all" && lot.vendorId !== upcomingVendorFilter) {
        return false;
      }
      if (upcomingSearch && upcomingSearch.trim()) {
        const q = upcomingSearch.trim().toLowerCase();
        const matchesVendor = lot.vendorName.toLowerCase().includes(q);
        const matchesDate = (lot.orderDate || "").includes(q) || (lot.primaryEdd || "").includes(q);
        const matchesModel = lot.modelsList.some(m => (m || "").toLowerCase().includes(q));
        if (!matchesVendor && !matchesDate && !matchesModel) return false;
      }
      return true;
    });
  }, [upcomingVendorLots, upcomingVendorFilter, upcomingSearch]);

  // Filtered upcoming cargo lots
  const filteredUpcomingCargoLots = useMemo(() => {
    return upcomingCargoLots.filter(cargo => {
      if (upcomingVendorFilter !== "all" && cargo.vendorId !== upcomingVendorFilter) {
        return false;
      }
      if (upcomingSearch && upcomingSearch.trim()) {
        const q = upcomingSearch.trim().toLowerCase();
        const matchesCargo = (cargo.id || "").toLowerCase().includes(q) || cargo.cargoName.toLowerCase().includes(q) || (cargo.cargoDetail || "").toLowerCase().includes(q);
        const matchesVendor = cargo.vendorName.toLowerCase().includes(q);
        const matchesDate = (cargo.cargoShippingDate || "").includes(q) || (cargo.cargoEta || "").includes(q);
        const matchesItem = cargo.cargoItems.some(it => (it.model || "").toLowerCase().includes(q));
        if (!matchesCargo && !matchesVendor && !matchesDate && !matchesItem) return false;
      }
      return true;
    });
  }, [upcomingCargoLots, upcomingVendorFilter, upcomingSearch]);

  // Combined upcoming vendors options for the filter dropdown
  const upcomingVendorOptions = useMemo(() => {
    const map = new Map();
    upcomingVendorLots.forEach(lot => {
      if (lot.vendorId) {
        map.set(lot.vendorId, { id: lot.vendorId, name: lot.vendorName });
      }
    });
    upcomingCargoLots.forEach(cargo => {
      if (cargo.vendorId && !map.has(cargo.vendorId)) {
        map.set(cargo.vendorId, { id: cargo.vendorId, name: cargo.vendorName });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [upcomingVendorLots, upcomingCargoLots]);

  // Earliest upcoming dates
  const earliestUpcomingVendorLot = upcomingVendorLots.find(l => l.primaryEdd) || null;
  const earliestUpcomingCargo = upcomingCargoLots.find(c => c.cargoEta) || null;

  // 48-hour window helper — returns hours remaining (or 0 if expired)
  const hoursRemaining48 = (timestamp) => {
    if (!timestamp) return 0;
    const ms = 48 * 60 * 60 * 1000 - (Date.now() - new Date(timestamp).getTime());
    return ms > 0 ? Math.ceil(ms / (1000 * 60 * 60)) : 0;
  };

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      
      {/* Top Dual Dropdown Navigation Bar (Desktop & Mobile) */}
      <div style={{ background: "var(--bg-card)", borderBottom: "1px solid var(--border-glass)", padding: "12px 24px" }}>
        <div style={{ maxWidth: "1400px", margin: "0 auto", width: "100%", display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
          
          {/* Quick Tab: Master Order Tracker Button */}
          <button
            type="button"
            onClick={() => setActiveTab("masterorder")}
            className={`btn btn-sm ${activeTab === "masterorder" ? "btn-primary" : "btn-secondary"}`}
            style={{ 
              display: "flex", 
              alignItems: "center", 
              gap: "6px", 
              fontWeight: 700, 
              padding: "8px 14px",
              background: activeTab === "masterorder" ? "linear-gradient(135deg, #0284c7 0%, #0369a1 100%)" : undefined,
              borderColor: activeTab === "masterorder" ? "#38bdf8" : "rgba(56, 189, 248, 0.4)",
              color: activeTab === "masterorder" ? "#fff" : "#38bdf8",
              flexShrink: 0
            }}
            title="Open Master Order Tracker to see all orders item-wise across every stage"
          >
            <Layers size={15} /> 📋 Master Orders
          </button>

          {/* Dropdown 1: Workflow Steps & Order Stages */}
          <MdbCustomDropdown
            label="Workflow Steps"
            icon={Layers}
            options={[
              { value: "masterorder", label: "📋 Master Order Tracker (All Stages)" },
              { value: "pending", label: "Step 1: Commercial & Timeline Specification" },
              { value: "vendorready", label: "Step 2: Vendor Ready" },
              { value: "planner", label: "Step 3: Cargo Consolidation" },
              { value: "cargopickup", label: "Step 4: Cargo Pickup" },
              { value: "shipments", label: "Step 5: Transit Tracking & Warehouse Receipting" },
              { value: "docs", label: `Step 6: Pending Document Uploads ${myCargos.filter(c => !(c.packingListFile && c.packingListData) || !(c.invoiceFile && c.invoiceData) || !(c.cargoReceiptFile && c.cargoReceiptData)).length > 0 ? `(${myCargos.filter(c => !(c.packingListFile && c.packingListData) || !(c.invoiceFile && c.invoiceData) || !(c.cargoReceiptFile && c.cargoReceiptData)).length} Missing)` : ""}` },
              { value: "all", label: "Received History (Warehouse Archive)" },
              { value: "cancelled", label: "Cancelled Orders" }
            ]}
            value={["masterorder", "pending", "vendorready", "planner", "cargopickup", "shipments", "docs", "all", "cancelled"].includes(activeTab) ? activeTab : ""}
            onChange={(val) => setActiveTab(val)}
            placeholder="-- Select Workflow Step --"
            accentColor="#0284c7"
          />

          {/* Clean Vertical Divider */}
          <div className="nav-separator" />

          {/* Dropdown 2: Directories, Records & Modules */}
          <MdbCustomDropdown
            label="Directories & Modules"
            icon={Folder}
            options={[
              { value: "alerts", label: `Operations & Upcoming Timelines ${totalAlertsCount > 0 ? `(${totalAlertsCount} Alerts)` : ""}` },
              { value: "vendors", label: "Vendor Registry" },
              { value: "cargocompanies", label: "Logistics Carriers" },
              { value: "itemmaster", label: "Item Catalog & Stock" },
              ...(isAdmin ? [{ value: "auditlogs", label: `System Audit Logs & Version History (${auditLogs.length})` }] : []),
              { value: "studiopipeline", label: "📊 Purchase Report" }
            ]}
            value={["alerts", "vendors", "cargocompanies", "itemmaster", ...(isAdmin ? ["auditlogs"] : []), "studiopipeline"].includes(activeTab) ? activeTab : ""}
            onChange={(val) => {
              if (val === "itemmaster" && onNavigateView) {
                onNavigateView("itemcatalog");
              } else {
                setActiveTab(val);
              }
            }}
            placeholder="-- Select Directory / Module --"
            accentColor="#818cf8"
          />

          {/* Dropdown 3: Purchaser Scope (Managers & Admins) */}
          {hasFullPurchaseAccess && (
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <div className="nav-separator" />
              <div className="purchaser-scope-container">
                <User size={14} style={{ color: "var(--primary)" }} />
                <span className="purchaser-scope-label">Purchaser:</span>
                <select
                  className="purchaser-scope-select"
                  value={dashboardPurchaserFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDashboardPurchaserFilter(val);
                    setPlannerPurchaserFilter(val);
                  }}
                >
                  <option value="all">🌐 All Purchasers</option>
                  {officialPurchasersList.map(p => (
                    <option key={p.id} value={p.id}>
                      👤 {p.name} {isAneesUser && (p.id === "u-anees" || String(p.name).toLowerCase().includes("anees")) ? "(Default)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Quick Filter: Missed Target Date */}
          {onRefreshData && (
            <button
              type="button"
              onClick={onRefreshData}
              disabled={isRefreshingData}
              className="btn btn-sm btn-secondary"
              style={{
                marginLeft: "auto",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontWeight: 600,
                padding: "8px 14px",
                flexShrink: 0,
                borderColor: "rgba(14, 165, 233, 0.4)",
                color: "var(--primary)"
              }}
              title="Refresh purchase data & latest updates"
            >
              <RefreshCw size={13} style={{ animation: isRefreshingData ? "spin 0.8s linear infinite" : "none" }} />
              <span>{isRefreshingData ? "Refreshing..." : "Refresh Data"}</span>
            </button>
          )}

          <button 
            onClick={() => setMissedTargetOnly(!missedTargetOnly)}
            className={`btn btn-sm ${missedTargetOnly ? "btn-danger" : "btn-secondary"}`}
            style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 600, padding: "8px 14px", flexShrink: 0 }}
            title="Filter dashboard to show only items that missed target dates"
          >
            <AlertTriangle size={14} style={{ color: missedTargetOnly ? "#fff" : "var(--danger)" }} />
            <span>{missedTargetOnly ? "Showing Missed Target Only" : "Show Missed Target Only"}</span>
          </button>

        </div>
      </div>

      <div className="main-content" style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
        {/* Core Analytics bar visible across all panels */}
        <AnalyticsPanel requests={myRequests} vendors={vendors} cargos={myCargos} onSelectTab={setActiveTab} loading={isDataLoading} />

        {/* ==================== ALERTS & UPCOMING TIMELINES TAB ==================== */}
        {activeTab === "alerts" && (isDataLoading ? renderTabLoader("Loading Action Alerts & Timelines...", "Evaluating required dates, EDDs, and pending purchase operations...") : (
          <div className="card-fade-in">
            {/* Header with Title and Mode Switcher */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "16px", flexWrap: "wrap", gap: "12px" }}>
              <div>
                <h3 style={{ fontSize: "1.4rem", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                  <Calendar size={22} style={{ color: "var(--primary)" }} /> Operations & Upcoming Timelines
                </h3>
                <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "4px" }}>
                  Track upcoming vendor delivery dates, lot schedules, active in-transit cargo ETAs, and critical operations alerts.
                </div>
              </div>

              {/* View Mode Pills */}
              <div style={{ display: "inline-flex", background: "rgba(255, 255, 255, 0.04)", padding: "4px", borderRadius: "10px", border: "1px solid var(--border-glass)", gap: "4px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setUpcomingViewMode("all")}
                  className={`btn btn-sm ${upcomingViewMode === "all" ? "btn-primary" : "btn-secondary"}`}
                  style={{ borderRadius: "7px", padding: "6px 12px", fontWeight: upcomingViewMode === "all" ? 700 : 500, fontSize: "0.82rem" }}
                >
                  📋 All Upcoming
                </button>
                <button
                  type="button"
                  onClick={() => setUpcomingViewMode("vendor_lots")}
                  className={`btn btn-sm ${upcomingViewMode === "vendor_lots" ? "btn-primary" : "btn-secondary"}`}
                  style={{ borderRadius: "7px", padding: "6px 12px", fontWeight: upcomingViewMode === "vendor_lots" ? 700 : 500, fontSize: "0.82rem" }}
                >
                  🏭 Vendor Lots ({upcomingVendorLots.length})
                </button>
                <button
                  type="button"
                  onClick={() => setUpcomingViewMode("cargos")}
                  className={`btn btn-sm ${upcomingViewMode === "cargos" ? "btn-primary" : "btn-secondary"}`}
                  style={{ borderRadius: "7px", padding: "6px 12px", fontWeight: upcomingViewMode === "cargos" ? 700 : 500, fontSize: "0.82rem" }}
                >
                  🚢 Cargo In-Transit ({upcomingCargoLots.length})
                </button>
                <button
                  type="button"
                  onClick={() => setUpcomingViewMode("alerts")}
                  className={`btn btn-sm ${upcomingViewMode === "alerts" ? "btn-primary" : "btn-secondary"}`}
                  style={{ 
                    borderRadius: "7px", 
                    padding: "6px 12px", 
                    fontWeight: upcomingViewMode === "alerts" ? 700 : 500, 
                    fontSize: "0.82rem",
                    color: totalAlertsCount > 0 && upcomingViewMode !== "alerts" ? "#f87171" : undefined
                  }}
                >
                  ⚠️ Alerts ({totalAlertsCount})
                </button>
              </div>
            </div>

            {/* Quick KPI Cards Row */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px", marginBottom: "20px" }}>
              <div 
                className="glass-panel" 
                onClick={() => setUpcomingViewMode("vendor_lots")}
                style={{ padding: "14px 18px", cursor: "pointer", border: upcomingViewMode === "vendor_lots" ? "1px solid var(--primary)" : undefined }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>🏭 UPCOMING VENDOR ORDERS (LOTS)</span>
                  <Package size={16} style={{ color: "var(--primary)" }} />
                </div>
                <div style={{ fontSize: "1.4rem", fontWeight: 700, marginTop: "4px" }}>
                  {upcomingVendorLots.length} Orders (Lots)
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "2px" }}>
                  {upcomingVendorLots.reduce((acc, l) => acc + l.items.length, 0)} Items ({upcomingVendorLots.reduce((acc, l) => acc + l.totalPcs, 0).toLocaleString()} Pcs)
                </div>
              </div>

              <div 
                className="glass-panel" 
                onClick={() => setUpcomingViewMode("cargos")}
                style={{ padding: "14px 18px", cursor: "pointer", border: upcomingViewMode === "cargos" ? "1px solid var(--primary)" : undefined }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>🚢 IN-TRANSIT CARGO ORDERS</span>
                  <Truck size={16} style={{ color: "#38bdf8" }} />
                </div>
                <div style={{ fontSize: "1.4rem", fontWeight: 700, marginTop: "4px" }}>
                  {upcomingCargoLots.length} Cargo Orders
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "2px" }}>
                  {upcomingCargoLots.reduce((acc, c) => acc + c.cargoItems.length, 0)} Items ({upcomingCargoLots.reduce((acc, c) => acc + c.totalPcs, 0).toLocaleString()} Pcs | 📦 {upcomingCargoLots.reduce((acc, c) => acc + c.totalCartons, 0)} Cartons)
                </div>
              </div>

              <div className="glass-panel" style={{ padding: "14px 18px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>⏱️ NEXT VENDOR READY</span>
                  <Clock size={16} style={{ color: "#f59e0b" }} />
                </div>
                <div style={{ fontSize: "1.2rem", fontWeight: 700, marginTop: "4px", color: earliestUpcomingVendorLot ? "var(--text-main)" : "var(--text-muted)" }}>
                  {earliestUpcomingVendorLot ? (earliestUpcomingVendorLot.primaryEdd || "—") : "None scheduled"}
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "2px" }}>
                  {earliestUpcomingVendorLot ? `Vendor: ${earliestUpcomingVendorLot.vendorName} (${earliestUpcomingVendorLot.statusLabel})` : "All vendor orders ready"}
                </div>
              </div>

              <div className="glass-panel" style={{ padding: "14px 18px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>🏁 NEXT CARGO ARRIVAL (ETA)</span>
                  <Calendar size={16} style={{ color: "var(--success)" }} />
                </div>
                <div style={{ fontSize: "1.2rem", fontWeight: 700, marginTop: "4px", color: earliestUpcomingCargo ? "var(--text-main)" : "var(--text-muted)" }}>
                  {earliestUpcomingCargo ? (earliestUpcomingCargo.cargoEta || "—") : "No active cargo"}
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "2px" }}>
                  {earliestUpcomingCargo ? `${earliestUpcomingCargo.cargoName} (${earliestUpcomingCargo.statusLabel})` : "No in-transit cargo"}
                </div>
              </div>
            </div>

            {/* Filter & Search Toolbar */}
            <div className="glass-panel" style={{ padding: "14px 18px", marginBottom: "20px" }}>
              <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", alignItems: "flex-end" }}>
                {/* Vendor Filter */}
                <div className="form-group" style={{ minWidth: "220px", marginBottom: 0, flex: "1 1 240px" }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: "0.82rem", display: "flex", alignItems: "center", gap: "5px" }}>
                    <Building2 size={13} style={{ color: "var(--primary)" }} /> Filter by Vendor
                  </label>
                  <select
                    className="form-control"
                    value={upcomingVendorFilter}
                    onChange={e => setUpcomingVendorFilter(e.target.value)}
                    style={{ fontWeight: 600, borderColor: upcomingVendorFilter !== "all" ? "var(--primary)" : undefined }}
                  >
                    <option value="all">🏢 All Vendors ({upcomingVendorOptions.length})</option>
                    {upcomingVendorOptions.map(opt => (
                      <option key={opt.id} value={opt.id}>{opt.name}</option>
                    ))}
                  </select>
                </div>

                {/* Search Input */}
                <div className="form-group" style={{ minWidth: "240px", marginBottom: 0, flex: "1 1 280px", position: "relative" }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: "0.82rem", display: "flex", alignItems: "center", gap: "5px" }}>
                    <Search size={13} style={{ color: "var(--primary)" }} /> Search Vendor, Cargo, Model, or Date
                  </label>
                  <div style={{ position: "relative" }}>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Type vendor name, cargo code, model, or date..."
                      value={upcomingSearch}
                      onChange={e => setUpcomingSearch(e.target.value)}
                      style={{ paddingRight: upcomingSearch ? "30px" : "10px", borderColor: upcomingSearch ? "var(--primary)" : undefined }}
                    />
                    {upcomingSearch && (
                      <button
                        type="button"
                        onClick={() => setUpcomingSearch("")}
                        style={{
                          position: "absolute",
                          right: "8px",
                          top: "50%",
                          transform: "translateY(-50%)",
                          background: "none",
                          border: "none",
                          color: "var(--text-muted)",
                          cursor: "pointer"
                        }}
                        title="Clear search"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Reset button */}
                {(upcomingVendorFilter !== "all" || upcomingSearch || upcomingViewMode !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setUpcomingVendorFilter("all");
                      setUpcomingSearch("");
                      setUpcomingViewMode("all");
                    }}
                    className="btn btn-secondary btn-sm"
                    style={{ height: "38px", display: "inline-flex", alignItems: "center", gap: "5px", alignSelf: "flex-end" }}
                  >
                    <RotateCcw size={12} /> Reset
                  </button>
                )}
              </div>
            </div>

            {/* ACTION ALERTS BANNER / SECTION */}
            {(upcomingViewMode === "alerts" || (upcomingViewMode === "all" && totalAlertsCount > 0)) && (
              <div style={{ marginBottom: "24px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                  <h4 style={{ fontSize: "1.1rem", fontWeight: 700, margin: 0, display: "flex", alignItems: "center", gap: "8px", color: totalAlertsCount > 0 ? "var(--danger)" : "var(--success)" }}>
                    <AlertTriangle size={18} /> Urgent Action Alerts ({totalAlertsCount})
                  </h4>
                </div>

                {totalAlertsCount === 0 ? (
                  <div className="glass-panel" style={{ padding: "20px", textAlign: "center", color: "var(--text-muted)" }}>
                    <CheckCircle2 size={32} style={{ color: "var(--success)", marginBottom: "8px", display: "inline" }} /><br/>
                    All vendor delivery dates and cargo transit shipments are currently on track. No pending alerts!
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                    {/* Vendor EDD alerts */}
                    {overdueRequests.map(({ req, alert }) => {
                      const vName = resolveItemVendorName(req, vendors, requests, cargos);
                      return (
                        <div 
                          key={req.id} 
                          className={`alert-strip glass-panel ${alert.type === "danger" ? "alert-danger" : "alert-warning"}`} 
                          style={{ padding: "14px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}
                        >
                          <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                            <Clock size={18} />
                            <div>
                              <span className={`badge ${alert.type === "danger" ? "badge-rejected" : "badge-pending"}`} style={{ marginRight: "10px" }}>
                                {alert.label}
                              </span>
                              <strong>{req.model}</strong> ({req.orderQuantity} units) — Vendor: <strong>{vName}</strong>
                              <div style={{ fontSize: "0.8rem", opacity: 0.85, marginTop: "3px" }}>
                                {alert.type === "danger" 
                                  ? `Overdue by ${alert.days} days (${req.vendorEdd ? `Vendor EDD: ${req.vendorEdd}` : (req.vendorReadyDate ? `Ready Date: ${req.vendorReadyDate}` : `Required By: ${req.requiredByDate}`)})`
                                  : `Due in ${alert.days} days (${req.vendorEdd ? `Vendor EDD: ${req.vendorEdd}` : (req.vendorReadyDate ? `Ready Date: ${req.vendorReadyDate}` : `Required By: ${req.requiredByDate}`)})`
                                }
                              </div>
                            </div>
                          </div>
                          
                          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                            <button
                              type="button"
                              onClick={() => setEddModalConfig({ isOpen: true, type: "vendor", item: req })}
                              className="btn btn-secondary btn-sm"
                              style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                            >
                              <Clock size={12} /> +EDD
                            </button>
                            <button onClick={() => setEditingRequest(req)} className="btn btn-primary btn-sm" style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                              <Edit3 size={13} /> Fulfill
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {/* Cargo ETA alerts */}
                    {overdueCargos.map(({ cargo, alert }) => {
                      const vName = resolveCargoVendorName(cargo, vendors, requests);
                      const cargoItems = requests.filter(r => r.cargoId === cargo.id);
                      return (
                        <div 
                          key={cargo.id} 
                          className={`alert-strip glass-panel ${alert.type === "danger" ? "alert-danger" : "alert-warning"}`} 
                          style={{ padding: "14px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}
                        >
                          <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                            <AlertTriangle size={18} />
                            <div>
                              <span className={`badge ${alert.type === "danger" ? "badge-rejected" : "badge-pending"}`} style={{ marginRight: "10px" }}>
                                {alert.label}
                              </span>
                              <strong
                                onClick={() => {
                                  const fullCargo = (cargos || []).find(c => c.id === cargo.id || String(c.id) === String(cargo.id)) || cargo;
                                  setEditingCargo(fullCargo);
                                }}
                                style={{ cursor: "pointer", color: "var(--primary, #38bdf8)", textDecoration: "underline" }}
                                title="Click to view and edit cargo details"
                              >
                                Cargo: {cargo.cargoDetail || cargo.id}
                              </strong> — Vendor: <strong>{vName}</strong> ({cargoItems.length} items bundled)
                              <div style={{ fontSize: "0.8rem", opacity: 0.85, marginTop: "3px" }}>
                                {alert.type === "danger" 
                                  ? `Arrival Overdue by ${alert.days} days (Cargo ETA: ${cargo.cargoEta})`
                                  : `Arrival Expected in ${alert.days} days (Cargo ETA: ${cargo.cargoEta})`
                                }
                              </div>
                            </div>
                          </div>
                          
                          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                            <button
                              type="button"
                              onClick={() => setEddModalConfig({ isOpen: true, type: "cargo", item: cargo })}
                              className="btn btn-secondary btn-sm"
                              style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                            >
                              <Clock size={12} /> +ETA
                            </button>
                            <button onClick={() => setReceivingCargo(cargo)} className="btn btn-success btn-sm" style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                              <Truck size={13} /> Receive Cargo
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* In "all" mode when 0 alerts, show clean compact status banner */}
            {upcomingViewMode === "all" && totalAlertsCount === 0 && (
              <div 
                className="glass-panel" 
                style={{ 
                  padding: "10px 16px", 
                  display: "flex", 
                  alignItems: "center", 
                  justifyContent: "space-between", 
                  background: "rgba(34, 197, 94, 0.08)", 
                  border: "1px solid rgba(34, 197, 94, 0.25)", 
                  borderRadius: "8px", 
                  marginBottom: "24px" 
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <CheckCircle2 size={18} style={{ color: "var(--success)" }} />
                  <span style={{ fontWeight: 600, color: "var(--text-main)", fontSize: "0.88rem" }}>
                    Operations On Schedule: 0 Overdue Alerts
                  </span>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>
                    All vendor delivery commitments and cargo transit arrivals are on track.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setUpcomingViewMode("alerts")}
                  className="btn btn-secondary btn-sm"
                  style={{ padding: "2px 8px", fontSize: "0.75rem" }}
                >
                  View Details
                </button>
              </div>
            )}

            {/* SECTION 1: UPCOMING VENDOR READY DATES (LOT-WISE) */}
            {(upcomingViewMode === "all" || upcomingViewMode === "vendor_lots") && (
              <div style={{ marginBottom: "32px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h4 style={{ fontSize: "1.2rem", fontWeight: 700, margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                      <Building2 size={18} style={{ color: "var(--primary)" }} />
                      Upcoming Vendor Ready Dates (Lot-wise) ({filteredUpcomingVendorLots.length} Orders / Lots)
                    </h4>
                    <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: "2px" }}>
                      Orders grouped by Vendor and Order Lot Date, tracking vendor delivery commitments before cargo assignment.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("pending")}
                    className="btn btn-secondary btn-sm"
                    style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                  >
                    Manage Orders in Step 1 & 2 <ArrowRight size={13} />
                  </button>
                </div>

                {filteredUpcomingVendorLots.length === 0 ? (
                  <div className="glass-panel" style={{ padding: "30px", textAlign: "center", color: "var(--text-muted)" }}>
                    No upcoming vendor lots match the current filter criteria.
                  </div>
                ) : (
                  <div className="glass-panel" style={{ padding: 0, overflow: "hidden" }}>
                    <div className="table-container">
                      <table className="custom-table" style={{ margin: 0 }}>
                        <thead>
                          <tr>
                            <th style={{ width: "20%" }}>Vendor Name</th>
                            <th style={{ width: "14%" }}>Order Lot Date</th>
                            <th style={{ width: "16%" }}>Upcoming Vendor EDD</th>
                            <th style={{ width: "14%" }}>Timeline Status</th>
                            <th style={{ width: "14%" }}>Items & Quantity</th>
                            <th style={{ width: "12%" }}>Current Stage</th>
                            <th style={{ width: "10%", textAlign: "right" }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredUpcomingVendorLots.map(lot => {
                            const isExpanded = !!expandedUpcomingLots[lot.lotKey];
                            return (
                              <React.Fragment key={lot.lotKey}>
                                <tr style={{ background: isExpanded ? "rgba(56, 189, 248, 0.04)" : undefined }}>
                                  <td>
                                    <div style={{ fontWeight: 700, color: "var(--text-main)", fontSize: "0.92rem" }}>
                                      {lot.vendorName}
                                    </div>
                                    <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "2px" }}>
                                      {lot.items.length} order line(s) • {lot.modelsList.length} model(s)
                                    </div>
                                  </td>

                                  <td>
                                    <span style={{ fontWeight: 600, color: "var(--text-main)" }}>
                                      📅 {lot.orderDate}
                                    </span>
                                  </td>

                                  <td>
                                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                                      <span style={{ fontWeight: 700, color: lot.primaryEdd ? "var(--primary)" : "var(--text-muted)" }}>
                                        {lot.primaryEdd || "Not Set"}
                                      </span>
                                      {lot.allEdds.length > 1 && (
                                        <span className="badge" style={{ fontSize: "0.7rem", padding: "1px 5px" }} title={`Multiple EDDs: ${lot.allEdds.join(", ")}`}>
                                          +{lot.allEdds.length - 1} more
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setEddModalConfig({ isOpen: true, type: "vendor", item: lot.items[0], items: lot.items })}
                                        className="btn btn-secondary btn-sm"
                                        style={{ padding: "1px 6px", height: "20px", fontSize: "0.7rem", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                        title="Update Vendor EDD with Revision History"
                                      >
                                        <Clock size={11} /> +EDD
                                      </button>
                                    </div>
                                  </td>

                                  <td>
                                    <span 
                                      className={`badge ${
                                        lot.statusType === "danger" 
                                          ? "badge-rejected" 
                                          : lot.statusType === "warning" 
                                            ? "badge-pending" 
                                            : lot.statusType === "info" 
                                              ? "badge-cargo" 
                                              : "badge-received"
                                      }`}
                                      style={{ fontWeight: 700 }}
                                    >
                                      {lot.statusLabel}
                                    </span>
                                  </td>

                                  <td>
                                    <div style={{ fontWeight: 700, color: "var(--text-main)", fontSize: "0.92rem" }}>
                                      {lot.totalPcs.toLocaleString()} Pcs
                                    </div>
                                    {lot.totalAmountRmb > 0 && (
                                      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                                        ¥{Math.round(lot.totalAmountRmb).toLocaleString()}
                                      </div>
                                    )}
                                  </td>

                                  <td>
                                    {lot.stageCounts.pendingPrice > 0 ? (
                                      <span className="badge" style={{ background: "rgba(239, 68, 68, 0.12)", color: "#ef4444", fontSize: "0.72rem" }}>
                                        Step 1: Pricing Pending ({lot.stageCounts.pendingPrice})
                                      </span>
                                    ) : lot.stageCounts.vendorReady > 0 ? (
                                      <span className="badge" style={{ background: "rgba(245, 158, 11, 0.12)", color: "#f59e0b", fontSize: "0.72rem" }}>
                                        Step 2: Production ({lot.stageCounts.vendorReady})
                                      </span>
                                    ) : (
                                      <span className="badge" style={{ background: "rgba(34, 197, 94, 0.12)", color: "#22c55e", fontSize: "0.72rem" }}>
                                        Step 3: Ready for Cargo
                                      </span>
                                    )}
                                  </td>

                                  <td style={{ textAlign: "right" }}>
                                    <div style={{ display: "inline-flex", gap: "6px", alignItems: "center" }}>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setExpandedUpcomingLots(prev => ({
                                            ...prev,
                                            [lot.lotKey]: !prev[lot.lotKey]
                                          }));
                                        }}
                                        className="btn btn-secondary btn-sm"
                                        style={{ padding: "3px 8px", fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                        title="Toggle model breakdown"
                                      >
                                        <Eye size={12} /> {isExpanded ? "Hide" : "Models"}
                                      </button>
                                      {lot.stageCounts.pendingPrice > 0 ? (
                                        <button
                                          type="button"
                                          onClick={() => setActiveTab("pending")}
                                          className="btn btn-primary btn-sm"
                                          style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                                          title="Go to Step 1 to fulfill price"
                                        >
                                          Step 1
                                        </button>
                                      ) : lot.stageCounts.vendorReady > 0 ? (
                                        <button
                                          type="button"
                                          onClick={() => setActiveTab("vendorready")}
                                          className="btn btn-secondary btn-sm"
                                          style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                                          title="Go to Step 2 to confirm vendor ready"
                                        >
                                          Step 2
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setActiveTab("planner")}
                                          className="btn btn-primary btn-sm"
                                          style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                                          title="Go to Step 3 to plan cargo"
                                        >
                                          Step 3
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>

                                {/* Expanded Models Drawer for this Lot */}
                                {isExpanded && (
                                  <tr style={{ background: "rgba(56, 189, 248, 0.02)" }}>
                                    <td colSpan="7" style={{ padding: "12px 20px" }}>
                                      <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--primary)", marginBottom: "8px" }}>
                                        Bundled Models in Lot ({lot.orderDate} - {lot.vendorName}):
                                      </div>
                                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "8px" }}>
                                        {lot.items.map(item => (
                                          <div 
                                            key={item.id} 
                                            style={{ 
                                              display: "flex", 
                                              justifyContent: "space-between", 
                                              alignItems: "center", 
                                              background: "rgba(0,0,0,0.12)", 
                                              padding: "6px 10px", 
                                              borderRadius: "6px", 
                                              border: "1px solid var(--border-glass)", 
                                              fontSize: "0.8rem" 
                                            }}
                                          >
                                            <div>
                                              <strong style={{ color: "var(--text-main)" }}>{item.model}</strong>
                                              <div style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>
                                                Order Qty: {item.vendorOrderQuantity || item.orderQuantity} Pcs
                                                {item.priceRmb ? ` • ¥${item.priceRmb}` : " • Unpriced"}
                                              </div>
                                            </div>
                                            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                                              <button
                                                type="button"
                                                onClick={() => setViewingRequest(item)}
                                                className="btn btn-secondary btn-sm"
                                                style={{ padding: "2px 6px", fontSize: "0.7rem" }}
                                              >
                                                Details
                                              </button>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SECTION 2: UPCOMING CARGO SHIPMENTS (IN-TRANSIT & ETAS) */}
            {(upcomingViewMode === "all" || upcomingViewMode === "cargos") && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h4 style={{ fontSize: "1.2rem", fontWeight: 700, margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                      <Truck size={18} style={{ color: "#38bdf8" }} />
                      Upcoming Cargo Shipments (In-Transit & ETAs) ({filteredUpcomingCargoLots.length} Cargo Orders)
                    </h4>
                    <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: "2px" }}>
                      Active dispatched shipments in transit with carrier company, tracking departure and warehouse arrival ETAs.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("shipments")}
                    className="btn btn-secondary btn-sm"
                    style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                  >
                    View in Step 5 (Shipments) <ArrowRight size={13} />
                  </button>
                </div>

                {filteredUpcomingCargoLots.length === 0 ? (
                  <div className="glass-panel" style={{ padding: "30px", textAlign: "center", color: "var(--text-muted)" }}>
                    No in-transit cargo shipments match the current filter criteria.
                  </div>
                ) : (
                  <div className="glass-panel" style={{ padding: 0, overflow: "hidden" }}>
                    <div className="table-container">
                      <table className="custom-table" style={{ margin: 0 }}>
                        <thead>
                          <tr>
                            <th style={{ width: "20%" }}>Cargo Company / Detail</th>
                            <th style={{ width: "16%" }}>Vendor Name</th>
                            <th style={{ width: "13%" }}>Dispatched Date</th>
                            <th style={{ width: "15%" }}>Upcoming Cargo ETA</th>
                            <th style={{ width: "14%" }}>Arrival Status</th>
                            <th style={{ width: "12%" }}>Items & Cartons</th>
                            <th style={{ width: "10%", textAlign: "right" }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredUpcomingCargoLots.map(cargo => {
                            const isExpanded = !!expandedUpcomingCargos[cargo.id];
                            return (
                              <React.Fragment key={cargo.id}>
                                <tr style={{ background: isExpanded ? "rgba(56, 189, 248, 0.04)" : undefined }}>
                                  <td>
                                    <div style={{ fontWeight: 700, color: "var(--text-main)", fontSize: "0.92rem", display: "flex", alignItems: "center", gap: "6px" }}>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const fullCargo = (cargos || []).find(c => c.id === cargo.id || String(c.id) === String(cargo.id)) || cargo;
                                          setEditingCargo(fullCargo);
                                        }}
                                        style={{
                                          background: "none",
                                          border: "none",
                                          padding: 0,
                                          font: "inherit",
                                          fontWeight: 700,
                                          color: "var(--primary, #38bdf8)",
                                          cursor: "pointer",
                                          textAlign: "left",
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: "4px",
                                          textDecoration: "underline",
                                          textUnderlineOffset: "3px"
                                        }}
                                        title={`Click to view and edit details for cargo ${cargo.cargoName || cargo.id}`}
                                      >
                                        <span>📦 {cargo.cargoName}</span>
                                      </button>
                                      <span className="badge badge-cargo" style={{ fontSize: "0.68rem", padding: "1px 5px" }}>
                                        {cargo.modeOfTransport || "Sea"}
                                      </span>
                                    </div>
                                    <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "2px" }}>
                                      Tracking Code:{" "}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const fullCargo = (cargos || []).find(c => c.id === cargo.id || String(c.id) === String(cargo.id)) || cargo;
                                          setEditingCargo(fullCargo);
                                        }}
                                        style={{
                                          background: "none",
                                          border: "none",
                                          padding: 0,
                                          fontFamily: "monospace",
                                          fontSize: "0.78rem",
                                          color: "#06b6d4",
                                          cursor: "pointer",
                                          textDecoration: "underline",
                                          textUnderlineOffset: "2px"
                                        }}
                                        title={`Click to view and edit details for cargo #${cargo.id}`}
                                      >
                                        {cargo.id}
                                      </button>
                                    </div>
                                  </td>

                                  <td>
                                    <span style={{ fontWeight: 600, color: "var(--text-main)" }}>
                                      🏢 {cargo.vendorName}
                                    </span>
                                  </td>

                                  <td>
                                    <span style={{ color: "var(--text-main)", fontWeight: 500 }}>
                                      {cargo.cargoShippingDate || "—"}
                                    </span>
                                  </td>

                                  <td>
                                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                                      <span style={{ fontWeight: 700, color: cargo.cargoEta ? "var(--primary)" : "var(--text-muted)" }}>
                                        🏁 {cargo.cargoEta || "No ETA"}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setEddModalConfig({ isOpen: true, type: "cargo", item: cargo })}
                                        className="btn btn-secondary btn-sm"
                                        style={{ padding: "1px 6px", height: "20px", fontSize: "0.7rem", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                        title="Update Cargo ETA with Revision History"
                                      >
                                        <Clock size={11} /> +ETA
                                      </button>
                                    </div>
                                  </td>

                                  <td>
                                    <span 
                                      className={`badge ${
                                        cargo.statusType === "danger" 
                                          ? "badge-rejected" 
                                          : cargo.statusType === "warning" 
                                            ? "badge-pending" 
                                            : cargo.statusType === "info" 
                                              ? "badge-cargo" 
                                              : "badge-received"
                                      }`}
                                      style={{ fontWeight: 700 }}
                                    >
                                      {cargo.statusLabel}
                                    </span>
                                  </td>

                                  <td>
                                    <div style={{ fontWeight: 700, color: "var(--text-main)", fontSize: "0.92rem" }}>
                                      {cargo.totalPcs.toLocaleString()} Pcs
                                    </div>
                                    <div style={{ fontSize: "0.76rem", color: "var(--warning, #f59e0b)", fontWeight: 600 }}>
                                      📦 {cargo.totalCartons} Cartons
                                    </div>
                                  </td>

                                  <td style={{ textAlign: "right" }}>
                                    <div style={{ display: "inline-flex", gap: "6px", alignItems: "center" }}>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setExpandedUpcomingCargos(prev => ({
                                            ...prev,
                                            [cargo.id]: !prev[cargo.id]
                                          }));
                                        }}
                                        className="btn btn-secondary btn-sm"
                                        style={{ padding: "3px 8px", fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                        title="Toggle bundled items"
                                      >
                                        <Eye size={12} /> {isExpanded ? "Hide" : "Items"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setReceivingCargo(cargo)}
                                        className="btn btn-success btn-sm"
                                        style={{ padding: "3px 8px", fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                        title="Receive Cargo in Warehouse"
                                      >
                                        <Check size={12} /> Receive
                                      </button>
                                    </div>
                                  </td>
                                </tr>

                                {/* Expanded Bundled Items Drawer for this Cargo */}
                                {isExpanded && (
                                  <tr style={{ background: "rgba(56, 189, 248, 0.02)" }}>
                                    <td colSpan="7" style={{ padding: "12px 20px" }}>
                                      <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--primary)", marginBottom: "8px", display: "flex", alignItems: "center", gap: "6px" }}>
                                        <span>Bundled Items in Cargo (</span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const fullCargo = (cargos || []).find(c => c.id === cargo.id || String(c.id) === String(cargo.id)) || cargo;
                                            setEditingCargo(fullCargo);
                                          }}
                                          style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 700, color: "var(--primary, #38bdf8)", cursor: "pointer", textDecoration: "underline" }}
                                          title="Click to view and edit cargo details"
                                        >
                                          {cargo.cargoName} - {cargo.id}
                                        </button>
                                        <span>):</span>
                                      </div>
                                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "8px" }}>
                                        {cargo.cargoItems.map(item => (
                                          <div 
                                            key={item.id} 
                                            style={{ 
                                              display: "flex", 
                                              justifyContent: "space-between", 
                                              alignItems: "center", 
                                              background: "rgba(0,0,0,0.12)", 
                                              padding: "6px 10px", 
                                              borderRadius: "6px", 
                                              border: "1px solid var(--border-glass)", 
                                              fontSize: "0.8rem" 
                                            }}
                                          >
                                            <div>
                                              <strong style={{ color: "var(--text-main)" }}>{item.model}</strong>
                                              <div style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>
                                                Qty: {item.vendorOrderQuantity || item.orderQuantity} Pcs
                                                {calculateItemCartons(item) ? ` • 📦 ${calculateItemCartons(item)} ctns` : ""}
                                              </div>
                                            </div>
                                            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                                              <button
                                                type="button"
                                                onClick={() => setViewingRequest(item)}
                                                className="btn btn-secondary btn-sm"
                                                style={{ padding: "2px 6px", fontSize: "0.7rem" }}
                                              >
                                                Details
                                              </button>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

{/* ==================== MASTER ORDER TRACKER TAB ==================== */}
        {activeTab === "masterorder" && (
          <MasterOrderTracker
            requests={requests}
            vendors={vendors}
            cargos={cargos}
            cargoCompanies={cargoCompanies}
            purchasers={purchasers}
            currentUser={currentUser}
            isPurchaseManager={isPurchaseManager}
            isSearchAdmin={isSearchAdmin || isAdmin}
            isAdmin={isAdmin}
            onEditRequest={(r) => setEditingRequest(r)}
            onNavigateStep={handleNavigateStep}
            onDeleteRequests={onDeleteRequests}
            onCancelRequests={onCancelRequests}
            onReactivateRequests={onReactivateRequests}
            onUndoPricing={onUndoPricing}
            onBatchUndoPricing={onBatchUndoPricing}
            onUndoCargoAssignment={onUndoCargoAssignment}
            onBatchUndoCargo={onBatchUndoCargo}
            onBatchUndoVendorReady={onBatchUndoVendorReady}
            onTransferVendor={onTransferVendor}
            onOpenVendorTransfer={(v, pId) => setTransferTargetVendor({ vendor: v, sourcePurchaserId: pId })}
            loading={loading}
            initialLoadComplete={initialLoadComplete}
            isMasterDataSilentlyLoading={isMasterDataSilentlyLoading}
          />
        )}

        {/* ==================== AWAITING DETAILS (STEP 1) TAB ==================== */}
        {activeTab === "pending" && (isDataLoading ? renderTabLoader("Loading Step 1 Commercial & Timeline Orders...", "Retrieving unpriced order requests from server...") : (
          <div className="card-fade-in">
              {/* Header controls & Batch Edit toolbar */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "16px" }}>
                <div>
                  <h3 style={{ fontSize: "1.4rem", margin: 0 }}>Step 1: Commercial & Timeline Specification</h3>
                  <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginTop: "4px" }}>
                    Assign Vendors, Prices (RMB), and Estimated Delivery Dates (EDD) for unpriced orders.
                  </p>
                </div>

                <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                  {/* Paste Amounts from Excel Button */}
                  <button 
                    onClick={() => setShowStep1PasteModal(true)} 
                    className="btn btn-secondary btn-sm"
                    style={{ color: "#38bdf8", borderColor: "rgba(56, 189, 248, 0.4)" }}
                  >
                    <Clipboard size={14} /> Bulk Paste Amounts / Prices
                  </button>

                  {/* Toggle View Mode Button */}
                  <button 
                    onClick={() => setStep1Mode(prev => prev === "inline" ? "standard" : "inline")} 
                    className="btn btn-secondary btn-sm"
                    style={{ color: step1Mode === "inline" ? "var(--success)" : "var(--text-main)", borderColor: step1Mode === "inline" ? "rgba(16, 185, 129, 0.4)" : "var(--border-glass)" }}
                  >
                    {step1Mode === "inline" ? "⚡ Spreadsheet Batch Edit (ON)" : "📋 Standard Table View"}
                  </button>
                </div>
              </div>

              {/* Batch Actions Toolbar for Checked Items */}
              {pendingReqs.length > 0 && (
                <div className="glass-panel batch-controls-toolbar">
                  <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "0.88rem", fontWeight: 700, color: "#38bdf8" }}>
                        Batch Controls ({step1CheckedIds.length > 0 ? `${step1CheckedIds.length} Selected` : "All Unpriced Items"}):
                      </span>
                      <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", padding: "2px 8px", borderRadius: "4px", background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        Tip: <kbd style={{ padding: "1px 5px", background: "rgba(56,189,248,0.2)", borderRadius: "3px", color: "#38bdf8", fontWeight: 700 }}>Ctrl+D</kbd> Fill Down
                      </span>
                      {step1FeedbackMsg && (
                        <span style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "3px 10px",
                          borderRadius: "5px",
                          background: "rgba(16, 185, 129, 0.2)",
                          border: "1px solid rgba(16, 185, 129, 0.4)",
                          color: "var(--success)",
                          fontSize: "0.8rem",
                          fontWeight: 600
                        }}>
                          <Check size={13} /> {step1FeedbackMsg}
                        </span>
                      )}
                    </div>

                    {/* Filter by Order Date Control */}
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", background: "rgba(56, 189, 248, 0.08)", border: "1px solid rgba(56, 189, 248, 0.25)", padding: "4px 10px", borderRadius: "8px", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "0.8rem", color: "#38bdf8", fontWeight: 700, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        <Calendar size={14} /> Filter by Order Date:
                      </span>
                      <div style={{ width: "205px" }}>
                        <CustomSelect
                          size="sm"
                          value={step1SelectedOrderDate}
                          onChange={handleOrderDateFilterChange}
                          options={step1OrderDateOptions}
                          placeholder="All Order Dates..."
                          searchable={true}
                          clearable={true}
                        />
                      </div>
                      <input 
                        type="date"
                        className="form-control"
                        value={step1SelectedOrderDate}
                        onChange={e => handleOrderDateFilterChange(e.target.value)}
                        style={{ width: "135px", padding: "4px 6px", fontSize: "0.82rem", height: "30px" }}
                        title="Pick date to filter table"
                      />
                      {step1SelectedOrderDate && (
                        <button
                          type="button"
                          onClick={() => handleOrderDateFilterChange("")}
                          className="btn btn-secondary btn-sm"
                          style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap", color: "#38bdf8" }}
                          title="Show all order dates"
                        >
                          ✕ Show All ({allStep1UnpricedReqs.length})
                        </button>
                      )}
                      {step1CheckedIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setStep1CheckedIds([])}
                          className="btn btn-secondary btn-sm"
                          style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap", color: "var(--text-muted)" }}
                          title="Deselect all selected items"
                        >
                          Deselect ({step1CheckedIds.length})
                        </button>
                      )}
                      {isAdmin && step1SelectedOrderDate && (
                        <button
                          type="button"
                          onClick={() => {
                            const forDate = allStep1UnpricedReqs.filter(r => r.orderDate === step1SelectedOrderDate);
                            if (forDate.length === 0) {
                              alert(`No unpriced orders found for date ${step1SelectedOrderDate}`);
                              return;
                            }
                            setAdminDeleteConfirm({
                              title: `Delete All Orders for Date: ${step1SelectedOrderDate}`,
                              description: `Permanently delete all ${forDate.length} unpriced order(s) placed on ${step1SelectedOrderDate}. This cannot be undone.`,
                              requestIds: forDate.map(r => r.id),
                              orderDate: step1SelectedOrderDate,
                              targets: forDate
                            });
                          }}
                          className="btn btn-danger btn-sm"
                          style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: "4px", background: "rgba(239, 68, 68, 0.2)", border: "1px solid rgba(239, 68, 68, 0.4)", color: "#f87171" }}
                          title={`Permanently delete all unpriced orders for date ${step1SelectedOrderDate}`}
                        >
                          <Trash2 size={12} /> Delete Date ({allStep1UnpricedReqs.filter(r => r.orderDate === step1SelectedOrderDate).length})
                        </button>
                      )}
                      {isAdmin && step1CheckedIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const selectedReqs = pendingReqs.filter(r => step1CheckedIds.includes(r.id));
                            setAdminDeleteConfirm({
                              title: `Delete Selected Orders (${step1CheckedIds.length})`,
                              description: `Permanently delete ${step1CheckedIds.length} selected unpriced order(s). This action cannot be undone.`,
                              requestIds: step1CheckedIds,
                              targets: selectedReqs
                            });
                          }}
                          className="btn btn-danger btn-sm"
                          style={{ padding: "4px 9px", fontSize: "0.76rem", whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: "4px" }}
                          title="Permanently delete all selected orders at once"
                        >
                          <Trash2 size={12} /> Delete Selected ({step1CheckedIds.length})
                        </button>
                      )}
                    </div>

                    {/* Batch Vendor Selector */}
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>Vendor:</span>
                      <div style={{ width: "210px" }}>
                        <CustomSelect
                          size="sm"
                          value={step1BatchVendorId}
                          onChange={val => setStep1BatchVendorId(val)}
                          options={vendorSelectOptions}
                          placeholder="Select Vendor..."
                          searchable={true}
                          clearable={true}
                        />
                      </div>
                      <button 
                        type="button"
                        onClick={() => {
                          if (!step1BatchVendorId) return;
                          const targetIds = step1CheckedIds.length > 0 ? step1CheckedIds : pendingReqs.map(r => r.id);
                          const vName = accessibleVendors.find(v => v.id === step1BatchVendorId)?.name || "";
                          setStep1InlineEdits(prev => {
                            const updated = { ...prev };
                            targetIds.forEach(id => {
                              updated[id] = { 
                                ...updated[id], 
                                vendorId: step1BatchVendorId,
                                vendorSearchText: vName
                              };
                            });
                            return updated;
                          });
                          setStep1FeedbackMsg(`Applied vendor "${vName}" to ${targetIds.length} item(s)`);
                          setTimeout(() => setStep1FeedbackMsg(""), 3000);
                        }}
                        className="btn btn-secondary btn-sm"
                        style={{ padding: "4px 10px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                      >
                        Apply Vendor
                      </button>
                    </div>

                    {/* Batch Currency & Price/Amount Selector */}
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>Currency & Price:</span>
                      <div style={{ width: "115px" }}>
                        <CustomSelect
                          size="sm"
                          value={step1BatchCurrency}
                          onChange={val => setStep1BatchCurrency(val)}
                          options={currencyOptions}
                          searchable={false}
                        />
                      </div>
                      <input 
                        type="text" 
                        inputMode="decimal"
                        className="form-control"
                        placeholder={`Amount (${getCurrencySymbol(step1BatchCurrency)})`}
                        value={step1BatchPrice}
                        onChange={e => setStep1BatchPrice(e.target.value.replace(/[^0-9.]/g, ""))}
                        style={{ width: "105px", padding: "4px 8px", fontSize: "0.82rem", height: "30px" }}
                      />
                      <button 
                        type="button"
                        onClick={() => {
                          const targetIds = step1CheckedIds.length > 0 ? step1CheckedIds : pendingReqs.map(r => r.id);
                          const parsedPrice = step1BatchPrice.trim() !== "" ? parseFloat(step1BatchPrice) : null;
                          setStep1InlineEdits(prev => {
                            const updated = { ...prev };
                            targetIds.forEach(id => {
                              updated[id] = { 
                                ...updated[id], 
                                currency: step1BatchCurrency,
                                ...(parsedPrice !== null && !isNaN(parsedPrice) ? { priceRmb: parsedPrice } : {})
                              };
                            });
                            return updated;
                          });
                          const label = parsedPrice !== null && !isNaN(parsedPrice) 
                            ? `Applied ${step1BatchCurrency} ${parsedPrice}` 
                            : `Applied ${step1BatchCurrency}`;
                          setStep1FeedbackMsg(`${label} to ${targetIds.length} item(s)`);
                          setTimeout(() => setStep1FeedbackMsg(""), 3500);
                        }}
                        className="btn btn-secondary btn-sm"
                        style={{ padding: "4px 10px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                        title={step1CheckedIds.length > 0 ? `Apply to ${step1CheckedIds.length} selected items` : "Apply to all pending items"}
                      >
                        {step1CheckedIds.length > 0 ? `Apply Selected (${step1CheckedIds.length})` : "Apply to All"}
                      </button>
                      {step1CheckedIds.length > 0 && step1CheckedIds.length < pendingReqs.length && (
                        <button 
                          type="button"
                          onClick={() => {
                            const targetIds = pendingReqs.map(r => r.id);
                            const parsedPrice = step1BatchPrice.trim() !== "" ? parseFloat(step1BatchPrice) : null;
                            setStep1InlineEdits(prev => {
                              const updated = { ...prev };
                              targetIds.forEach(id => {
                                updated[id] = { 
                                  ...updated[id], 
                                  currency: step1BatchCurrency,
                                  ...(parsedPrice !== null && !isNaN(parsedPrice) ? { priceRmb: parsedPrice } : {})
                                };
                              });
                              return updated;
                            });
                            const label = parsedPrice !== null && !isNaN(parsedPrice) 
                              ? `Applied ${step1BatchCurrency} ${parsedPrice}` 
                              : `Applied ${step1BatchCurrency}`;
                            setStep1FeedbackMsg(`${label} to all ${targetIds.length} items`);
                            setTimeout(() => setStep1FeedbackMsg(""), 3500);
                          }}
                          className="btn btn-secondary btn-sm"
                          style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap", opacity: 0.9 }}
                          title="Apply currency & price to ALL pending unpriced items"
                        >
                          Apply for All ({pendingReqs.length})
                        </button>
                      )}
                    </div>

                    {/* Batch EDD Date Picker */}
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>EDD:</span>
                      <input 
                        type="date"
                        className="form-control"
                        value={step1BatchEdd}
                        onChange={e => setStep1BatchEdd(e.target.value)}
                        style={{ width: "140px", padding: "4px 8px", fontSize: "0.82rem", height: "auto" }}
                      />
                      <button 
                        type="button"
                        onClick={() => {
                          if (!step1BatchEdd) return;
                          const targetIds = step1CheckedIds.length > 0 ? step1CheckedIds : pendingReqs.map(r => r.id);
                          setStep1InlineEdits(prev => {
                            const updated = { ...prev };
                            targetIds.forEach(id => {
                              updated[id] = { ...updated[id], vendorEdd: step1BatchEdd };
                            });
                            return updated;
                          });
                        }}
                        className="btn btn-secondary btn-sm"
                        style={{ padding: "4px 10px", fontSize: "0.78rem" }}
                      >
                        Apply EDD
                      </button>
                    </div>
                  </div>

                  {/* Export / Download Selected and Save All Batch Updates Button */}
                  <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                    <button
                      type="button"
                      onClick={() => {
                        const targetIds = step1CheckedIds.length > 0 ? step1CheckedIds : pendingReqs.map(r => r.id);
                        const targetRows = pendingReqs.filter(r => targetIds.includes(r.id));
                        const headers = ["Order ID", "Date", "Model / Item", "Order Qty", "Vendor", "Currency", "Unit Price", "Total Amount", "Advance", "Balance", "Vendor EDD"];
                        const rows = targetRows.map(r => {
                          const edits = step1InlineEdits[r.id] || {};
                          const cur = edits.currency || r.currency || "RMB";
                          const price = edits.priceRmb !== undefined ? edits.priceRmb : (r.priceRmb || 0);
                          const qty = r.orderQuantity || 0;
                          const total = edits.totalRmb !== undefined ? edits.totalRmb : (r.totalRmb || price * qty);
                          const adv = edits.advancePayment !== undefined ? edits.advancePayment : (r.advancePayment || 0);
                          const bal = edits.balancePayment !== undefined ? edits.balancePayment : (r.balancePayment || (total - adv));
                          const edd = edits.vendorEdd !== undefined ? edits.vendorEdd : (r.vendorEdd || "");
                          const v = edits.vendor !== undefined ? edits.vendor : (r.vendor || "");
                          return [
                            r.id || "",
                            r.orderDate || "",
                            r.model || "",
                            qty,
                            v,
                            cur,
                            price,
                            total,
                            adv,
                            bal,
                            edd
                          ];
                        });
                        const isSelected = step1CheckedIds.length > 0;
                        downloadCsv(headers, rows, isSelected ? `Unpriced_Requests_Selected_${targetRows.length}` : `Unpriced_Requests_All_${targetRows.length}`);
                      }}
                      className="btn btn-secondary btn-sm"
                      style={{ height: "36px", display: "inline-flex", alignItems: "center", gap: "6px", color: "#38bdf8", borderColor: "rgba(56, 189, 248, 0.45)", background: "rgba(56, 189, 248, 0.1)", fontWeight: 700 }}
                      title={step1CheckedIds.length > 0 ? "Download selected requests as CSV" : "Download all pending unpriced requests as CSV"}
                    >
                      <Download size={15} /> {step1CheckedIds.length > 0 ? `Download Selected (${step1CheckedIds.length})` : `Download All (${pendingReqs.length})`}
                    </button>

                    <button 
                      type="button"
                      onClick={() => handleSaveStep1Batch(pendingReqs)}
                      className="btn btn-success btn-sm"
                      style={{ fontWeight: 700, padding: "8px 18px", height: "36px", boxShadow: "0 4px 14px rgba(16, 185, 129, 0.25)" }}
                    >
                      <CheckCircle2 size={16} /> Save All Updated Prices & Details
                    </button>
                  </div>
                </div>
              )}

              {/* Spreadsheet / Table View */}
              <div className="glass-panel" style={{ padding: "4px" }}>
                <div 
                  className="table-container" 
                  style={{ maxHeight: "60vh", overflowY: "auto" }}
                  tabIndex={0}
                  onKeyDown={e => {
                    if ((e.ctrlKey || e.metaKey) && (e.key === "d" || e.key === "D")) {
                      e.preventDefault();
                      e.stopPropagation();
                      if (lastFocusedStep1Index !== null && lastFocusedStep1Index >= 0) {
                        handleStep1FillDown(lastFocusedStep1Index, lastFocusedStep1Field || "price");
                      } else if (step1CheckedIds.length > 0 && sortedPendingReqs && sortedPendingReqs.length > 0) {
                        const firstCheckedIdx = sortedPendingReqs.findIndex(r => step1CheckedIds.includes(r.id));
                        handleStep1FillDown(firstCheckedIdx >= 0 ? firstCheckedIdx : 0, "price");
                      }
                    }
                  }}
                >
                  <table className="custom-table" style={{ fontSize: "0.85rem" }}>
                    <thead>
                      <tr style={{ position: "sticky", top: 0, zIndex: 10, background: "var(--bg-card)" }}>
                        <th style={{ width: "40px", minWidth: "40px", textAlign: "center" }}>
                          <input 
                            type="checkbox"
                            className="checkbox-input"
                            checked={allStep1Checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setStep1CheckedIds(pendingReqs.map(r => r.id));
                              } else {
                                setStep1CheckedIds([]);
                              }
                            }}
                          />
                        </th>
                        <RenderStep1SortHeader colKey="orderDate" title="Order Date" style={{ width: "95px", minWidth: "95px" }} />
                        <RenderStep1SortHeader colKey="model" title="Model / Description" style={{ minWidth: "150px" }} />
                        <RenderStep1SortHeader colKey="orderQuantity" title="Qty" style={{ width: "80px", minWidth: "80px", textAlign: "center" }} />
                        <RenderStep1SortHeader colKey="vendorId" title="Vendor / Supplier" getValue={r => accessibleVendors.find(v => v.id === (step1InlineEdits[r.id]?.vendorId || r.vendorId))?.name || ""} style={{ width: "195px", minWidth: "195px" }} />
                        <RenderStep1SortHeader colKey="priceRmb" title="Price / Currency" style={{ width: "215px", minWidth: "215px" }} />
                        <RenderStep1SortHeader colKey="totalRmb" title="Total Amount" style={{ width: "125px", minWidth: "125px", textAlign: "right" }} />
                        <RenderStep1SortHeader colKey="vendorEdd" title="Vendor EDD" style={{ width: "185px", minWidth: "185px" }} />
                        <th style={{ width: "90px", minWidth: "90px", textAlign: "center" }}>Actions</th>
                        <th style={{ width: "70px", minWidth: "70px", textAlign: "center" }}>Cancel</th>
                      </tr>
                    </thead>
                        <tbody>
                          {sortedPendingReqs.length === 0 ? (
                            <tr>
                              <td colSpan="10" style={{ textAlign: "center", padding: "40px", color: "var(--text-muted)" }}>
                                <CheckCircle2 size={28} style={{ color: "var(--success)", marginBottom: "8px", display: "inline" }} /><br />
                                No pending unpriced requests! All items have pricing and supplier details populated.
                              </td>
                            </tr>
                          ) : (
                            sortedPendingReqs.map((r, index) => {
                          const isChecked = step1CheckedIds.includes(r.id);
                          const edits = step1InlineEdits[r.id] || {};

                          // Effective values (inline edit fallback to request state)
                          const currentVendorId = edits.vendorId !== undefined ? edits.vendorId : (r.vendorId || "");
                          const currentVendorText = edits.vendorSearchText !== undefined 
                            ? edits.vendorSearchText 
                            : (accessibleVendors.find(v => v.id === currentVendorId)?.name || "");
                          const currentCurrency = edits.currency || r.currency || "RMB";
                          const currentPrice = edits.priceRmb !== undefined ? edits.priceRmb : (r.priceRmb || "");
                          const currentEdd = edits.vendorEdd !== undefined ? edits.vendorEdd : (r.vendorEdd || "");
                          const currentVendorOrderQty = edits.vendorOrderQuantity !== undefined 
                            ? edits.vendorOrderQuantity 
                            : (r.vendorOrderQuantity || r.orderQuantity || "");

                          const qty = parseInt(currentVendorOrderQty, 10) || parseInt(r.orderQuantity, 10) || 1;
                          const priceNum = parseFloat(currentPrice);
                          const totalCalc = !isNaN(priceNum) ? priceNum * qty : 0;

                          if (step1Mode === "standard") {
                            const vName = resolveItemVendorName(r, accessibleVendors, requests, cargos);
                            return (
                              <tr key={r.id} className={isChecked ? "planner-row-selected" : ""}>
                                <td style={{ textAlign: "center" }}>
                                  <input 
                                    type="checkbox"
                                    className="checkbox-input"
                                    checked={isChecked}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setStep1CheckedIds(prev => [...prev, r.id]);
                                      } else {
                                        setStep1CheckedIds(prev => prev.filter(id => id !== r.id));
                                      }
                                    }}
                                  />
                                </td>
                              <td 
                                style={{ cursor: "pointer" }}
                                title={`Click to filter table by Order Date ${r.orderDate}`}
                                onClick={() => handleOrderDateFilterChange(r.orderDate)}
                              >
                                <span style={{ borderBottom: "1px dashed rgba(56, 189, 248, 0.45)" }}>
                                  {r.orderDate}
                                </span>
                              </td>
                                <td style={{ fontWeight: 600 }}>{r.model}</td>
                                <td>
                                  <div style={{ fontWeight: 700 }}>{qty} Pcs</div>
                                  {r.vendorOrderQuantity && parseInt(r.vendorOrderQuantity) !== parseInt(r.orderQuantity) && (
                                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                                      Req: {r.orderQuantity} Pcs
                                    </span>
                                  )}
                                </td>
                                <td>{vName}</td>
                                <td style={{ fontWeight: 700, color: r.priceRmb ? "var(--primary)" : "var(--text-muted)" }}>
                                  {r.priceRmb ? `${getCurrencySymbol(r.currency)}${r.priceRmb}` : "—"}
                                </td>
                                <td>{r.totalRmb ? `${getCurrencySymbol(r.currency)}${Number(r.totalRmb).toLocaleString()}` : "—"}</td>
                                <td>{r.vendorEdd || "—"}</td>
                                <td style={{ textAlign: "center" }}>
                                  <button onClick={() => setEditingRequest(r)} className="btn btn-primary btn-sm">
                                    <Plus size={14} /> Edit Details
                                  </button>
                                </td>
                                <td style={{ textAlign: "center" }}>
                                  <div style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}>
                                    <button onClick={() => setCancellingRequest(r)} className="btn btn-secondary btn-sm" style={{ padding: "4px 6px" }} title="Cancel Order">
                                      <XCircle size={14} />
                                    </button>
                                    {isAdmin && (
                                      <button 
                                        onClick={() => setAdminDeleteConfirm({
                                          title: `Delete Complete Order: ${r.model}`,
                                          description: `Permanently delete unpriced order #${r.id} (${r.model}, ${r.orderQuantity} Pcs, Order Date: ${r.orderDate}). This action cannot be undone.`,
                                          requestIds: [r.id],
                                          targets: [r]
                                        })} 
                                        className="btn btn-danger btn-sm" 
                                        style={{ padding: "4px 6px" }} 
                                        title="Permanently Delete Complete Order (Admin only)"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    )}
                                  </div>
                                </td>
                               </tr>
                            );
                          }

                          return (
                            <tr key={r.id} className={isChecked ? "planner-row-selected" : ""}>
                              <td style={{ textAlign: "center" }}>
                                <input 
                                  type="checkbox"
                                  className="checkbox-input"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setStep1CheckedIds(prev => [...prev, r.id]);
                                    } else {
                                      setStep1CheckedIds(prev => prev.filter(id => id !== r.id));
                                    }
                                  }}
                                />
                              </td>
                              <td 
                                style={{ width: "95px", minWidth: "95px", whiteSpace: "nowrap", cursor: "pointer" }}
                                title={`Click to filter table by Order Date ${r.orderDate}`}
                                onClick={() => handleOrderDateFilterChange(r.orderDate)}
                              >
                                <span style={{ borderBottom: "1px dashed rgba(56, 189, 248, 0.45)", color: "var(--text-main)" }}>
                                  {r.orderDate}
                                </span>
                              </td>
                              <td style={{ fontWeight: 600, color: "var(--text-main)" }}>
                                <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                                  <span>{r.model}</span>
                                  <button
                                    type="button"
                                    title="Copy Model Name"
                                    onClick={(e) => handleCopyModelName(r.model, e)}
                                    style={{
                                      background: "rgba(255, 255, 255, 0.06)",
                                      border: "1px solid rgba(255, 255, 255, 0.12)",
                                      color: copiedModelText === r.model ? "var(--success)" : "var(--text-muted)",
                                      borderRadius: "4px",
                                      padding: "2px 6px",
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "3px",
                                      fontSize: "0.72rem"
                                    }}
                                  >
                                    {copiedModelText === r.model ? <Check size={11} /> : <Copy size={11} />}
                                  </button>
                                </div>
                              </td>

                              {/* Editable Quantity Field (Original req qty saved, vendor qty processed ahead) */}
                              <td style={{ width: "80px", minWidth: "80px", textAlign: "center" }}>
                                <div style={{ display: "flex", flexDirection: "column", gap: "2px", alignItems: "center" }}>
                                  <input 
                                    type="number"
                                    min="1"
                                    className="form-control"
                                    placeholder={String(r.orderQuantity)}
                                    value={currentVendorOrderQty}
                                    onChange={e => {
                                      const val = e.target.value;
                                      setStep1InlineEdits(prev => ({
                                        ...prev,
                                        [r.id]: {
                                          ...prev[r.id],
                                          vendorOrderQuantity: val
                                        }
                                      }));
                                    }}
                                    onFocus={() => {
                                      setLastFocusedStep1Index(index);
                                      setLastFocusedStep1Field("qty");
                                    }}
                                    onKeyDown={e => {
                                      if ((e.ctrlKey || e.metaKey) && (e.key === "d" || e.key === "D")) {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleStep1FillDown(index, "qty");
                                      }
                                    }}
                                    style={{ padding: "4px 6px", fontSize: "0.85rem", height: "32px", width: "75px", fontWeight: 700, boxSizing: "border-box", textAlign: "center" }}
                                  />
                                  {r.vendorOrderQuantity && parseInt(r.vendorOrderQuantity) !== parseInt(r.orderQuantity) ? (
                                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                                      Req: {r.orderQuantity} Pcs
                                    </span>
                                  ) : null}
                                </div>
                              </td>

                              {/* Vendor Selection (Inline) */}
                              <td style={{ width: "195px", minWidth: "195px", boxSizing: "border-box" }}>
                                <CustomSelect
                                  portal={true}
                                  size="sm"
                                  value={currentVendorId}
                                  onChange={(val, opt) => {
                                    const vName = opt?.label || (accessibleVendors.find(v => v.id === val)?.name || "");
                                    setStep1InlineEdits(prev => ({
                                      ...prev,
                                      [r.id]: {
                                        ...prev[r.id],
                                        vendorId: val,
                                        vendorSearchText: vName
                                      }
                                    }));
                                    setLastFocusedStep1Index(index);
                                    setLastFocusedStep1Field("vendor");
                                  }}
                                  options={vendorSelectOptions}
                                  placeholder="Select Vendor..."
                                  searchable={true}
                                  clearable={true}
                                  menuWidth="240px"
                                />
                              </td>

                              {/* Price & Currency Input with Paste Handler */}
                              <td style={{ width: "215px", minWidth: "215px", maxWidth: "215px", boxSizing: "border-box" }}>
                                <div style={{ display: "flex", gap: "6px", alignItems: "center", width: "100%", maxWidth: "100%", boxSizing: "border-box" }}>
                                  <div style={{ width: "88px", minWidth: "88px", flexShrink: 0 }}>
                                    <CustomSelect
                                      portal={true}
                                      size="sm"
                                      value={currentCurrency}
                                      onChange={val => {
                                        setStep1InlineEdits(prev => ({
                                          ...prev,
                                          [r.id]: {
                                            ...prev[r.id],
                                            currency: val
                                          }
                                        }));
                                        setLastFocusedStep1Index(index);
                                        setLastFocusedStep1Field("price");
                                      }}
                                      options={rowCurrencyOptions}
                                      searchable={false}
                                      menuWidth="95px"
                                    />
                                  </div>
                                  <input 
                                    type="text" 
                                    inputMode="decimal"
                                    className="form-control"
                                    placeholder={`Price (${getCurrencySymbol(currentCurrency)})`}
                                    value={currentPrice}
                                    onChange={e => {
                                      const raw = e.target.value;
                                      // If user pasted/entered multi-token or currency-tagged text like "dx45 20" or "¥ 15.5"
                                      if (raw.includes(" ") || raw.includes("\t") || /[a-zA-Z]/.test(raw) || /[$¥₹€]/.test(raw)) {
                                        const parsed = parsePastedPriceLine(raw);
                                        if (parsed && parsed.price !== undefined) {
                                          setStep1InlineEdits(prev => ({
                                            ...prev,
                                            [r.id]: {
                                              ...prev[r.id],
                                              priceRmb: String(parsed.price),
                                              ...(parsed.currency ? { currency: parsed.currency } : {})
                                            }
                                          }));
                                          return;
                                        }
                                      }

                                      // Normal typing: keep digits and decimal point intact without numeric truncation
                                      let val = raw.replace(/[^0-9.]/g, "");
                                      const parts = val.split(".");
                                      if (parts.length > 2) {
                                        val = parts[0] + "." + parts.slice(1).join("");
                                      }
                                      setStep1InlineEdits(prev => ({
                                        ...prev,
                                        [r.id]: {
                                          ...prev[r.id],
                                          priceRmb: val
                                        }
                                      }));
                                    }}
                                    onFocus={() => {
                                      setLastFocusedStep1Index(index);
                                      setLastFocusedStep1Field("price");
                                    }}
                                    onPaste={e => handleStep1PricePaste(e, index, pendingReqs)}
                                    onKeyDown={e => {
                                      if ((e.ctrlKey || e.metaKey) && (e.key === "d" || e.key === "D")) {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleStep1FillDown(index, "price");
                                      }
                                    }}
                                    style={{ 
                                      flex: "1 1 0%",
                                      minWidth: 0,
                                      width: "100%",
                                      flexShrink: 1,
                                      padding: "4px 8px", 
                                      fontSize: "0.85rem", 
                                      height: "30px",
                                      boxSizing: "border-box",
                                      borderColor: currentPrice ? "rgba(16, 185, 129, 0.4)" : undefined,
                                      background: currentPrice ? "rgba(16, 185, 129, 0.05)" : undefined
                                    }}
                                  />
                                </div>
                              </td>

                              {/* Total Calculated Amount */}
                              <td style={{ 
                                width: "125px", 
                                minWidth: "125px", 
                                maxWidth: "125px", 
                                fontWeight: 700, 
                                color: totalCalc > 0 ? "var(--primary)" : "var(--text-muted)", 
                                textAlign: "right", 
                                whiteSpace: "nowrap", 
                                paddingRight: "14px", 
                                boxSizing: "border-box" 
                              }}>
                                {totalCalc > 0 ? `${getCurrencySymbol(currentCurrency)}${totalCalc.toLocaleString()}` : "—"}
                              </td>

                              {/* EDD Date Selector (Inline) & Revision History */}
                              <td style={{ width: "185px", minWidth: "185px", maxWidth: "185px", boxSizing: "border-box" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: "6px", width: "100%" }}>
                                  <input 
                                    type="date"
                                    className="form-control"
                                    value={currentEdd}
                                    onChange={e => {
                                      setStep1InlineEdits(prev => ({
                                        ...prev,
                                        [r.id]: {
                                          ...prev[r.id],
                                          vendorEdd: e.target.value
                                        }
                                      }));
                                    }}
                                    onFocus={() => {
                                      setLastFocusedStep1Index(index);
                                      setLastFocusedStep1Field("edd");
                                    }}
                                    onKeyDown={e => {
                                      if ((e.ctrlKey || e.metaKey) && (e.key === "d" || e.key === "D")) {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleStep1FillDown(index, "edd");
                                      }
                                    }}
                                    style={{ flex: "1 1 0%", minWidth: 0, width: "auto", padding: "4px 6px", fontSize: "0.82rem", height: "32px", boxSizing: "border-box" }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setEddModalConfig({ isOpen: true, type: "vendor", item: r })}
                                    className="btn btn-secondary btn-sm"
                                    style={{ padding: "2px 6px", height: "32px", fontSize: "0.72rem", display: "inline-flex", alignItems: "center", gap: "3px", flexShrink: 0 }}
                                    title="Add/Update Vendor EDD with Revision History"
                                  >
                                    <Clock size={12} />
                                    {(() => {
                                      const hist = Array.isArray(r.vendorEddHistory) ? r.vendorEddHistory : (typeof r.vendorEddHistory === "string" ? JSON.parse(r.vendorEddHistory || "[]") : []);
                                      return hist.length > 0 ? (
                                        <span style={{ fontSize: "0.7rem", color: "#f87171", fontWeight: "bold" }}>({hist.length})</span>
                                      ) : <span>+</span>;
                                    })()}
                                  </button>
                                </div>
                              </td>

                              {/* Actions */}
                              <td style={{ width: "90px", minWidth: "90px", textAlign: "center", boxSizing: "border-box" }}>
                                <button 
                                  onClick={() => handleSaveStep1Batch(pendingReqs, [r.id])} 
                                  disabled={!currentPrice || !currentEdd || (!currentVendorId && !currentVendorText)}
                                  className="btn btn-primary btn-sm"
                                  style={{ padding: "4px 12px", fontSize: "0.78rem" }}
                                >
                                  Save
                                </button>
                              </td>

                              {/* Cancel / Delete */}
                              <td style={{ width: isAdmin ? "85px" : "70px", minWidth: isAdmin ? "85px" : "70px", textAlign: "center" }}>
                                <div style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}>
                                  <button onClick={() => setCancellingRequest(r)} className="btn btn-secondary btn-sm" style={{ padding: "4px 6px" }} title="Cancel Order">
                                    <XCircle size={14} />
                                  </button>
                                  {isAdmin && (
                                    <button 
                                      onClick={() => setAdminDeleteConfirm({
                                        title: `Delete Complete Order: ${r.model}`,
                                        description: `Permanently delete unpriced order #${r.id} (${r.model}, ${r.orderQuantity} Pcs, Order Date: ${r.orderDate}). This action cannot be undone.`,
                                        requestIds: [r.id],
                                        targets: [r]
                                      })} 
                                      className="btn btn-danger btn-sm" 
                                      style={{ padding: "4px 6px" }} 
                                      title="Permanently Delete Complete Order (Admin only)"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    {step1CheckedIds.length > 0 && (() => {
                      const step1SelectedReqs = pendingReqs.filter(r => step1CheckedIds.includes(r.id));
                      const step1SelectedCount = step1SelectedReqs.length;
                      const step1SelectedOrigQty = step1SelectedReqs.reduce((acc, r) => acc + parseInt(r.orderQuantity || 0, 10), 0);
                      const step1SelectedQty = step1SelectedReqs.reduce((acc, r) => {
                        const edits = step1InlineEdits[r.id] || {};
                        const qty = parseInt(edits.vendorOrderQuantity !== undefined ? edits.vendorOrderQuantity : (r.vendorOrderQuantity || r.orderQuantity || 0), 10);
                        return acc + (isNaN(qty) ? 0 : qty);
                      }, 0);
                      const step1SelectedTotal = step1SelectedReqs.reduce((acc, r) => {
                        const edits = step1InlineEdits[r.id] || {};
                        const priceNum = parseFloat(edits.priceRmb !== undefined ? edits.priceRmb : (r.priceRmb || 0));
                        const qty = parseInt(edits.vendorOrderQuantity !== undefined ? edits.vendorOrderQuantity : (r.vendorOrderQuantity || r.orderQuantity || 0), 10);
                        return acc + (!isNaN(priceNum) && !isNaN(qty) ? priceNum * qty : 0);
                      }, 0);

                      return (
                        <tfoot>
                          <tr style={{
                            background: "var(--primary-glow, rgba(56, 189, 248, 0.12))",
                            borderTop: "2px solid var(--primary, #0284c7)",
                            fontWeight: 800
                          }}>
                            <td style={{ textAlign: "center" }}>
                              <Check size={16} style={{ color: "var(--primary, #0284c7)" }} />
                            </td>
                            <td></td>
                            <td style={{ color: "var(--primary, #0284c7)", fontWeight: 800 }}>
                              Total Selected ({step1SelectedCount} item{step1SelectedCount !== 1 ? "s" : ""})
                            </td>
                            <td>
                              <strong style={{ fontSize: "0.95rem" }}>{step1SelectedQty.toLocaleString()} Pcs</strong>
                              {step1SelectedOrigQty !== step1SelectedQty && (
                                <span style={{ fontSize: "0.72rem", color: "#38bdf8", display: "block" }}>
                                  (Req: {step1SelectedOrigQty.toLocaleString()} Pcs)
                                </span>
                              )}
                            </td>
                            <td></td>
                            <td></td>
                            <td style={{ color: "var(--primary, #0284c7)", fontWeight: 800 }}>
                              {step1SelectedTotal > 0 ? `${step1SelectedTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : "—"}
                            </td>
                            <td colSpan="3"></td>
                          </tr>
                        </tfoot>
                      );
                    })()}
                  </table>
                </div>
              </div>
            </div>
        ))}

        {/* ==================== CARGO PLANNER (STEP 3) TAB ==================== */}
        {activeTab === "planner" && (isDataLoading ? renderTabLoader("Loading Step 3 Cargo Consolidation...", "Retrieving available orders and cargo batches...") : (
          <div className="card-fade-in">
            <h3 style={{ fontSize: "1.4rem", marginBottom: "16px" }}>Step 3: Cargo Consolidation</h3>
            
            <div className="glass-panel" style={{ padding: "24px", marginBottom: "20px" }}>
              <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", alignItems: "flex-end" }}>
                {hasFullPurchaseAccess && (
                  <div className="form-group" style={{ minWidth: "280px", marginBottom: 0, flex: "0 1 320px" }}>
                    <label className="form-label" style={{ fontWeight: 600 }}>Filter Orders by Purchaser</label>
                    <select
                      className="form-control"
                      value={plannerPurchaserFilter}
                      onChange={e => {
                        setPlannerPurchaserFilter(e.target.value);
                        setPlannerVendorId(""); // Vendor selection is immediately reset to empty
                        setCheckedRequestIds([]);
                        setPlannerNewQtyMap({});
                        setPlannerNewPriceMap({});
                        setPlannerItemsPerCartonMap({});
                        setExcelNotification(null);
                      }}
                      style={{ fontWeight: 600, borderColor: plannerPurchaserFilter !== "all" ? "var(--primary)" : undefined }}
                    >
                      <option value="all">📦 All Purchasers (Cross-Consolidated)</option>
                      <option value={currentUser?.id}>👤 My Orders Only ({currentUser?.name})</option>
                      {officialPurchasersList.filter(p => p.id !== currentUser?.id).map(p => (
                        <option key={p.id} value={p.id}>👤 {p.name} ({p.designation || "Purchaser"})</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="form-group" style={{ maxWidth: "450px", marginBottom: 0, flex: 1 }}>
                  <label className="form-label" style={{ fontWeight: 600 }}>Select Vendor to Plan Shipment</label>
                  <select 
                    className="form-control"
                    value={plannerVendorId}
                    onChange={e => {
                      setPlannerVendorId(e.target.value);
                      setCheckedRequestIds([]);
                      setPlannerNewQtyMap({});
                      setPlannerNewPriceMap({});
                      setPlannerItemsPerCartonMap({});
                      setStep3SelectedOrderDate("");
                      setStep3SelectedCategory("");
                      setStep3ModelSearch("");
                      setExcelNotification(null);
                    }}
                  >
                    <option value="">{plannerAvailableVendors.length === 0 ? "No Vendors with Pending Orders in Step 3" : "Select Vendor..."}</option>
                    {plannerAvailableVendors.map(v => {
                      const readyOrders = plannerCandidateRequests.filter(r => r.vendorId === v.id);
                      const uniqueOrdersCount = new Set(readyOrders.map(r => r.orderDate || "no_date")).size;
                      const itemCount = readyOrders.length;
                      const orderQty = readyOrders.reduce((sum, r) => sum + parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10), 0);
                      return (
                        <option key={v.id} value={v.id}>
                          {v.name} ({uniqueOrdersCount} {uniqueOrdersCount === 1 ? "order" : "orders"}, {itemCount} {itemCount === 1 ? "item" : "items"}, {orderQty.toLocaleString()} Pcs)
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>
            </div>

            {plannerVendorId && (() => {
              const readyRequests = plannerCandidateRequests.filter(r => r.vendorId === plannerVendorId);

              // Distinct order dates available for this vendor
              const step3DateMap = {};
              readyRequests.forEach(r => {
                const d = r.orderDate || "Unknown";
                const q = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                if (!step3DateMap[d]) step3DateMap[d] = { date: d, count: 0, qty: 0 };
                step3DateMap[d].count += 1;
                step3DateMap[d].qty += (isNaN(q) ? 0 : q);
              });
              const step3AvailableDates = Object.values(step3DateMap).sort((a, b) => b.date.localeCompare(a.date));

              // Distinct categories available for this vendor
              const step3CatMap = {};
              readyRequests.forEach(r => {
                const c = cleanCategoryName(r.category) || "Uncategorized";
                step3CatMap[c] = (step3CatMap[c] || 0) + 1;
              });
              const step3AvailableCategories = Object.entries(step3CatMap)
                .map(([name, count]) => ({ name, count }))
                .sort((a, b) => b.count - a.count);

              // Filter ready requests by order date, category, and model search
              const step3FilteredRequests = readyRequests.filter(r => {
                if (step3SelectedOrderDate) {
                  const rDateClean = parseFlexibleDate(r.orderDate);
                  const selDateClean = parseFlexibleDate(step3SelectedOrderDate);
                  const matchesDate = r.orderDate === step3SelectedOrderDate || 
                    (rDateClean && selDateClean && rDateClean === selDateClean);
                  if (!matchesDate) return false;
                }
                if (step3SelectedCategory) {
                  const c = cleanCategoryName(r.category) || "Uncategorized";
                  if (c.toLowerCase() !== step3SelectedCategory.toLowerCase()) return false;
                }
                if (step3ModelSearch.trim()) {
                  const q = step3ModelSearch.trim().toLowerCase();
                  const m = (r.model || "").toLowerCase();
                  if (!m.includes(q)) return false;
                }
                return true;
              });

              const selectedReadyRequests = readyRequests.filter(r => checkedRequestIds.includes(r.id));
              const selectedCount = selectedReadyRequests.length;
              const selectedOrigQty = selectedReadyRequests.reduce((acc, r) => acc + parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10), 0);
              const selectedNewQty = selectedReadyRequests.reduce((acc, r) => {
                const custom = plannerNewQtyMap[r.id];
                const val = (custom !== undefined && custom !== null && custom !== "") ? parseInt(custom, 10) : parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                return acc + (isNaN(val) ? 0 : val);
              }, 0);
              const selectedTotalPrice = selectedReadyRequests.reduce((acc, r) => {
                const orig = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                const customQ = plannerNewQtyMap[r.id];
                const effQ = (customQ !== undefined && customQ !== null && customQ !== "") ? parseInt(customQ, 10) : orig;
                const origP = parseFloat(r.priceRmb || 0);
                const customP = plannerNewPriceMap[r.id];
                const effP = (customP !== undefined && customP !== null && customP !== "") ? parseFloat(customP) : origP;
                const total = effP > 0 ? effP * effQ : parseFloat(r.totalRmb || 0);
                return acc + (isNaN(total) ? 0 : total);
              }, 0);
              const selectedDiffCount = selectedReadyRequests.filter(r => {
                const origQ = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                const customQ = plannerNewQtyMap[r.id];
                const hasQ = customQ !== undefined && customQ !== null && customQ !== "";
                const effQ = hasQ ? parseInt(customQ, 10) : origQ;

                const origP = parseFloat(r.priceRmb || 0);
                const customP = plannerNewPriceMap[r.id];
                const hasP = customP !== undefined && customP !== null && customP !== "";
                const effP = hasP ? parseFloat(customP) : origP;

                return (hasQ && effQ !== origQ) || (hasP && Math.abs(effP - origP) > 0.0001);
              }).length;
              const selectedTotalCartons = selectedReadyRequests.reduce((acc, r) => {
                const customQ = plannerNewQtyMap[r.id];
                const effQ = (customQ !== undefined && customQ !== null && customQ !== "") ? parseInt(customQ, 10) : parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                const ctnSize = plannerItemsPerCartonMap[r.id] ?? r.itemsPerCarton;
                const ctnVal = parseInt(ctnSize, 10);
                if (!isNaN(ctnVal) && ctnVal > 0) {
                  return acc + Math.ceil(effQ / ctnVal);
                }
                return acc;
              }, 0);
              const selectedMissingCartonCount = selectedReadyRequests.filter(r => {
                const ctnSize = plannerItemsPerCartonMap[r.id] ?? r.itemsPerCarton;
                const ctnVal = parseInt(ctnSize, 10);
                return isNaN(ctnVal) || ctnVal <= 0;
              }).length;
              const selectedCurrency = selectedReadyRequests[0]?.currency || "RMB";

              return (
              <div className="glass-panel card-fade-in" style={{ padding: "24px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px", flexWrap: "wrap", gap: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                    <h4 style={{ fontSize: "1.1rem", margin: 0, color: "var(--primary)" }}>
                      Available Items ready for Shipping (No active Cargo)
                    </h4>
                    {(() => {
                      const selVendor = plannerAvailableVendors.find(v => v.id === plannerVendorId);
                      const selOrdersCount = new Set(readyRequests.map(r => r.orderDate || "no_date")).size;
                      const selTotalQty = readyRequests.reduce((sum, r) => sum + parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10), 0);
                      return selVendor ? (
                        <span className="badge" style={{ background: "rgba(56, 189, 248, 0.15)", color: "#38bdf8", border: "1px solid rgba(56, 189, 248, 0.3)", padding: "4px 10px", fontSize: "0.82rem", fontWeight: 600 }}>
                          {selVendor.name}: {selOrdersCount} {selOrdersCount === 1 ? "Order" : "Orders"} | {readyRequests.length} {readyRequests.length === 1 ? "Item" : "Items"} | {selTotalQty.toLocaleString()} Pcs
                        </span>
                      ) : null;
                    })()}
                  </div>
                  <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                    <button 
                      type="button"
                      onClick={() => {
                        const itemsToExport = selectedReadyRequests.length > 0 ? selectedReadyRequests : step3FilteredRequests;
                        handleDownloadShippingSampleFile(itemsToExport, step3SelectedOrderDate, selectedReadyRequests.length > 0);
                      }}
                      className="btn btn-secondary btn-sm"
                      style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", padding: "6px 12px" }}
                      title={selectedReadyRequests.length > 0
                        ? `Download sample Excel file with ${selectedReadyRequests.length} selected order(s)`
                        : "Download sample Excel template (Item Name, Qty, Price)"}
                    >
                      <Download size={14} /> Download Sample File{selectedReadyRequests.length > 0 ? ` (${selectedReadyRequests.length})` : ""}
                    </button>
                    <button 
                      type="button"
                      onClick={() => setShowExcelUpdateModal(true)}
                      className="btn btn-primary btn-sm"
                      style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", padding: "6px 14px", fontWeight: 600 }}
                    >
                      <FileSpreadsheet size={15} /> Update from Excel File
                    </button>
                    <button 
                      type="button"
                      disabled={step3FilteredRequests.length === 0}
                      onClick={() => {
                        const targets = checkedRequestIds.length > 0 
                          ? readyRequests.filter(r => checkedRequestIds.includes(r.id))
                          : step3FilteredRequests;
                        if (targets.length === 1) {
                          setEddModalConfig({ isOpen: true, type: "vendor", item: targets[0] });
                        } else if (targets.length > 1) {
                          setEddModalConfig({ isOpen: true, type: "vendor", items: targets });
                        }
                      }}
                      className="btn btn-secondary btn-sm"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                        fontSize: "0.82rem",
                        padding: "6px 12px",
                        fontWeight: 600,
                        borderColor: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "#38bdf8" : undefined,
                        color: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "#38bdf8" : undefined,
                        background: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "rgba(56, 189, 248, 0.12)" : undefined
                      }}
                      title="Add or update Vendor EDD in bulk for selected or all filtered orders"
                    >
                      <Calendar size={14} /> Update Vendor EDD ({checkedRequestIds.length > 0 ? checkedRequestIds.length : step3FilteredRequests.length})
                    </button>
                    <button 
                      type="button"
                      disabled={step3FilteredRequests.length === 0}
                      onClick={() => setCartonModalConfig({
                        isOpen: true,
                        targetMode: checkedRequestIds.length > 0 ? "selected" : "all"
                      })}
                      className="btn btn-secondary btn-sm"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                        fontSize: "0.82rem",
                        padding: "6px 12px",
                        fontWeight: 600,
                        borderColor: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "#f59e0b" : undefined,
                        color: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "#f59e0b" : undefined,
                        background: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "rgba(245, 158, 11, 0.12)" : undefined
                      }}
                      title="Compulsory: Set items per carton for selected or all filtered orders"
                    >
                      <Package size={14} /> Set Items / Carton ({checkedRequestIds.length > 0 ? checkedRequestIds.length : step3FilteredRequests.length})
                    </button>
                  </div>
                </div>

                {/* Step 3 Multi-Factor Selection & Filter Toolbar */}
                <div 
                  style={{ 
                    display: "flex", 
                    alignItems: "center", 
                    gap: "10px", 
                    flexWrap: "wrap", 
                    background: "rgba(255, 255, 255, 0.03)", 
                    padding: "10px 14px", 
                    borderRadius: "10px", 
                    border: "1px solid var(--border-glass, rgba(255,255,255,0.1))",
                    marginBottom: "16px"
                  }}
                >
                  {/* Select by Order Date */}
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                    <Calendar size={15} style={{ color: "var(--primary, #38bdf8)" }} />
                    <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-main)", whiteSpace: "nowrap" }}>
                      Order Date:
                    </span>
                    <select
                      className="form-control"
                      style={{ width: "auto", minWidth: "150px", maxWidth: "210px", padding: "4px 8px", fontSize: "0.8rem" }}
                      value={step3SelectedOrderDate}
                      onChange={e => setStep3SelectedOrderDate(e.target.value)}
                    >
                      <option value="">All Dates ({readyRequests.length})</option>
                      {step3AvailableDates.map(d => (
                        <option key={d.date} value={d.date}>
                          {d.date} ({d.count} items, {d.qty.toLocaleString()} Pcs)
                        </option>
                      ))}
                    </select>
                    {step3SelectedOrderDate && (
                      <>
                        <button
                          type="button"
                          onClick={() => setStep3SelectedOrderDate("")}
                          className="btn btn-secondary btn-sm"
                          style={{ padding: "2px 6px", fontSize: "0.75rem" }}
                          title="Clear date filter (show all dates)"
                        >
                          ✕
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const matching = readyRequests.filter(r => {
                              const rDateClean = parseFlexibleDate(r.orderDate);
                              const selDateClean = parseFlexibleDate(step3SelectedOrderDate);
                              return r.orderDate === step3SelectedOrderDate || (rDateClean && selDateClean && rDateClean === selDateClean);
                            });
                            setCheckedRequestIds(matching.map(r => r.id));
                          }}
                          className="btn btn-primary btn-sm"
                          style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap" }}
                          title={`Select all items for ${step3SelectedOrderDate}`}
                        >
                          Select Date ({readyRequests.filter(r => {
                            const rDateClean = parseFlexibleDate(r.orderDate);
                            const selDateClean = parseFlexibleDate(step3SelectedOrderDate);
                            return r.orderDate === step3SelectedOrderDate || (rDateClean && selDateClean && rDateClean === selDateClean);
                          }).length})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const matchingIds = readyRequests.filter(r => {
                              const rDateClean = parseFlexibleDate(r.orderDate);
                              const selDateClean = parseFlexibleDate(step3SelectedOrderDate);
                              return r.orderDate === step3SelectedOrderDate || (rDateClean && selDateClean && rDateClean === selDateClean);
                            }).map(r => r.id);
                            setCheckedRequestIds(prev => Array.from(new Set([...prev, ...matchingIds])));
                          }}
                          className="btn btn-secondary btn-sm"
                          style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap" }}
                          title={`Add items for ${step3SelectedOrderDate} to current selection`}
                        >
                          + Add
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              const forDate = readyRequests.filter(r => {
                                const rDateClean = parseFlexibleDate(r.orderDate);
                                const selDateClean = parseFlexibleDate(step3SelectedOrderDate);
                                return r.orderDate === step3SelectedOrderDate || (rDateClean && selDateClean && rDateClean === selDateClean);
                              });
                              if (forDate.length === 0) {
                                alert(`No orders found for date ${step3SelectedOrderDate}`);
                                return;
                              }
                              setAdminDeleteConfirm({
                                title: `Delete All Orders for Date: ${step3SelectedOrderDate}`,
                                description: `Permanently delete all ${forDate.length} order(s) placed on ${step3SelectedOrderDate} for this vendor. This cannot be undone.`,
                                requestIds: forDate.map(r => r.id),
                                orderDate: step3SelectedOrderDate,
                                targets: forDate
                              });
                            }}
                            className="btn btn-danger btn-sm"
                            style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: "4px", background: "rgba(239, 68, 68, 0.2)", border: "1px solid rgba(239, 68, 68, 0.4)", color: "#f87171" }}
                            title={`Permanently delete all orders for date ${step3SelectedOrderDate}`}
                          >
                            <Trash2 size={12} /> Delete Date ({readyRequests.filter(r => {
                              const rDateClean = parseFlexibleDate(r.orderDate);
                              const selDateClean = parseFlexibleDate(step3SelectedOrderDate);
                              return r.orderDate === step3SelectedOrderDate || (rDateClean && selDateClean && rDateClean === selDateClean);
                            }).length})
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  <span style={{ color: "var(--border-glass)", opacity: 0.6 }}>|</span>

                  {/* Select by Category */}
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                    <Layers size={15} style={{ color: "var(--primary, #38bdf8)" }} />
                    <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-main)", whiteSpace: "nowrap" }}>
                      Category:
                    </span>
                    <select
                      className="form-control"
                      style={{ width: "auto", minWidth: "130px", maxWidth: "180px", padding: "4px 8px", fontSize: "0.8rem" }}
                      value={step3SelectedCategory}
                      onChange={e => setStep3SelectedCategory(e.target.value)}
                    >
                      <option value="">All Categories ({readyRequests.length})</option>
                      {step3AvailableCategories.map(c => (
                        <option key={c.name} value={c.name}>
                          {c.name} ({c.count})
                        </option>
                      ))}
                    </select>
                    {step3SelectedCategory && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const matching = readyRequests.filter(r => (cleanCategoryName(r.category) || "Uncategorized").toLowerCase() === step3SelectedCategory.toLowerCase());
                            setCheckedRequestIds(matching.map(r => r.id));
                          }}
                          className="btn btn-primary btn-sm"
                          style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap" }}
                          title={`Select all items in category "${step3SelectedCategory}"`}
                        >
                          Select Cat ({readyRequests.filter(r => (cleanCategoryName(r.category) || "Uncategorized").toLowerCase() === step3SelectedCategory.toLowerCase()).length})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const matchingIds = readyRequests
                              .filter(r => (cleanCategoryName(r.category) || "Uncategorized").toLowerCase() === step3SelectedCategory.toLowerCase())
                              .map(r => r.id);
                            setCheckedRequestIds(prev => Array.from(new Set([...prev, ...matchingIds])));
                          }}
                          className="btn btn-secondary btn-sm"
                          style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap" }}
                          title={`Add items in category "${step3SelectedCategory}" to selection`}
                        >
                          + Add
                        </button>
                      </>
                    )}
                  </div>

                  <span style={{ color: "var(--border-glass)", opacity: 0.6 }}>|</span>

                  {/* Model Search */}
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <input
                      type="text"
                      className="form-control"
                      style={{ width: "130px", padding: "4px 8px", fontSize: "0.8rem" }}
                      placeholder="Search model..."
                      value={step3ModelSearch}
                      onChange={e => setStep3ModelSearch(e.target.value)}
                    />
                    {step3ModelSearch && (
                      <button
                        type="button"
                        onClick={() => setStep3ModelSearch("")}
                        className="btn btn-secondary btn-sm"
                        style={{ padding: "2px 6px", fontSize: "0.75rem" }}
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Action buttons */}
                  <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => {
                        setCheckedRequestIds(step3FilteredRequests.map(r => r.id));
                      }}
                      className="btn btn-secondary btn-sm"
                      style={{ padding: "4px 10px", fontSize: "0.76rem", whiteSpace: "nowrap" }}
                      title="Select all currently visible filtered items"
                    >
                      Select All Filtered ({step3FilteredRequests.length})
                    </button>
                    <button
                      type="button"
                      disabled={step3FilteredRequests.length === 0}
                      onClick={() => {
                        const targets = checkedRequestIds.length > 0 
                          ? readyRequests.filter(r => checkedRequestIds.includes(r.id))
                          : step3FilteredRequests;
                        if (targets.length === 1) {
                          setEddModalConfig({ isOpen: true, type: "vendor", item: targets[0] });
                        } else if (targets.length > 1) {
                          setEddModalConfig({ isOpen: true, type: "vendor", items: targets });
                        }
                      }}
                      className="btn btn-secondary btn-sm"
                      style={{
                        padding: "4px 10px",
                        fontSize: "0.76rem",
                        whiteSpace: "nowrap",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        fontWeight: 600,
                        borderColor: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "#38bdf8" : undefined,
                        color: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "#38bdf8" : undefined,
                        background: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "rgba(56, 189, 248, 0.12)" : undefined
                      }}
                      title="Add or update Vendor EDD in bulk for selected or all filtered items"
                    >
                      <Calendar size={13} /> Update Vendor EDD ({checkedRequestIds.length > 0 ? checkedRequestIds.length : step3FilteredRequests.length})
                    </button>
                    <button
                      type="button"
                      disabled={step3FilteredRequests.length === 0}
                      onClick={() => setCartonModalConfig({
                        isOpen: true,
                        targetMode: checkedRequestIds.length > 0 ? "selected" : "all"
                      })}
                      className="btn btn-secondary btn-sm"
                      style={{
                        padding: "4px 10px",
                        fontSize: "0.76rem",
                        whiteSpace: "nowrap",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        fontWeight: 600,
                        borderColor: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "#f59e0b" : undefined,
                        color: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "#f59e0b" : undefined,
                        background: (checkedRequestIds.length > 0 || step3FilteredRequests.length > 0) ? "rgba(245, 158, 11, 0.12)" : undefined
                      }}
                      title="Set items per carton in bulk for selected or all filtered items"
                    >
                      <Package size={13} /> Set Items / Carton ({checkedRequestIds.length > 0 ? checkedRequestIds.length : step3FilteredRequests.length})
                    </button>
                    {checkedRequestIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckedRequestIds([]);
                          setStep3SelectedOrderDate("");
                        }}
                        className="btn btn-secondary btn-sm"
                        style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap", color: "var(--text-muted)" }}
                        title="Clear selection"
                      >
                        Deselect All
                      </button>
                    )}
                    {isAdmin && checkedRequestIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const selectedReqs = readyRequests.filter(r => checkedRequestIds.includes(r.id));
                          setAdminDeleteConfirm({
                            title: `Delete Selected Orders (${checkedRequestIds.length})`,
                            description: `Permanently delete ${checkedRequestIds.length} selected order(s) for this vendor. This action cannot be undone.`,
                            requestIds: checkedRequestIds,
                            targets: selectedReqs
                          });
                        }}
                        className="btn btn-danger btn-sm"
                        style={{ padding: "4px 10px", fontSize: "0.76rem", whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: "4px" }}
                        title="Permanently delete all selected orders at once"
                      >
                        <Trash2 size={12} /> Delete Selected ({checkedRequestIds.length})
                      </button>
                    )}
                    {isAdmin && checkedRequestIds.length > 0 && onBatchUndoPricing && (
                      <button
                        type="button"
                        onClick={() => {
                          const count = checkedRequestIds.length;
                          if (window.confirm(`⚠️ Reset ${count} selected order(s) back to Step 1 (Unpriced)?\n\nThis will remove assigned vendors, prices, and EDDs, allowing fresh pricing & vendor assignment.`)) {
                            onBatchUndoPricing(checkedRequestIds);
                            setCheckedRequestIds([]);
                          }
                        }}
                        className="btn btn-sm"
                        style={{
                          padding: "4px 10px",
                          fontSize: "0.76rem",
                          whiteSpace: "nowrap",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          background: "rgba(245, 158, 11, 0.2)",
                          border: "1px solid rgba(245, 158, 11, 0.45)",
                          color: "#fbbf24",
                          cursor: "pointer"
                        }}
                        title="Admin Bulk Undo: Reset selected orders back to Step 1 (Remove vendor & pricing)"
                      >
                        <RotateCcw size={12} /> Reset to Step 1 ({checkedRequestIds.length})
                      </button>
                    )}
                  </div>
                </div>

                {excelNotification && (
                  <div 
                    style={{ 
                      marginBottom: "16px", 
                      padding: "12px 16px", 
                      borderRadius: "10px", 
                      background: excelNotification.unmatchedCount > 0 ? "rgba(245, 158, 11, 0.12)" : "rgba(34, 197, 94, 0.12)",
                      border: excelNotification.unmatchedCount > 0 ? "1px solid rgba(245, 158, 11, 0.35)" : "1px solid rgba(34, 197, 94, 0.35)",
                      display: "flex", 
                      justifyContent: "space-between", 
                      alignItems: "center", 
                      flexWrap: "wrap", 
                      gap: "10px" 
                    }}
                  >
                    <div style={{ fontSize: "0.86rem", color: "var(--text-main)" }}>
                      <strong style={{ color: "var(--success, #16a34a)" }}>✓ {excelNotification.matchedCount} item(s) matched & selected</strong>
                      {excelNotification.targetOrderDate && (
                        <span> for {excelNotification.targetOrderDate === "all" ? <strong>all order dates (FIFO)</strong> : <>order date <strong>{excelNotification.targetOrderDate}</strong></>}</span>
                      )} with updated details
                      {excelNotification.dateAdjustedCount > 0 && (
                        <span style={{ marginLeft: "6px", fontSize: "0.8rem", color: "var(--primary, #0284c7)" }}>
                          ({excelNotification.dateAdjustedCount} date(s) smart-matched & corrected)
                        </span>
                      )}.
                      {excelNotification.unmatchedCount > 0 && (
                        <span style={{ marginLeft: "8px", color: "var(--warning, #d97706)" }}>
                          ⚠️ <strong>{excelNotification.unmatchedCount} item(s) not found</strong> (downloaded to <code>NotFound_Items.xlsx</code>).
                        </span>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      {excelNotification.unmatchedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const notFoundHeaders = ["Order Date", "Item Name", "Qty", "Reason"];
                            const notFoundRows = excelNotification.unmatchedList.map(u => [u.orderDate, u.itemName, u.qty, u.reason]);
                            downloadExcelOrCsv(notFoundHeaders, notFoundRows, "NotFound_Items");
                          }}
                          className="btn btn-secondary btn-sm"
                          style={{ padding: "3px 8px", fontSize: "0.75rem", display: "flex", alignItems: "center", gap: "4px" }}
                        >
                          <Download size={12} /> Re-download Not Found File
                        </button>
                      )}
                      <button 
                        type="button"
                        onClick={() => setExcelNotification(null)} 
                        style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "0.9rem" }}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                )}

                {/* Selected Items Summary Strip / Pill Bar */}
                {selectedCount > 0 && (
                  <div 
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "14px",
                      background: "var(--primary-glow, rgba(56, 189, 248, 0.12))",
                      border: "1px solid var(--primary, #0284c7)",
                      borderRadius: "10px",
                      padding: "10px 18px",
                      marginBottom: "16px",
                      flexWrap: "wrap",
                      boxShadow: "0 2px 8px rgba(0, 0, 0, 0.06)"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
                      <span style={{ fontWeight: 800, color: "var(--primary, #0284c7)", display: "flex", alignItems: "center", gap: "6px", fontSize: "0.95rem" }}>
                        <CheckSquare size={17} /> {selectedCount} Item{selectedCount !== 1 ? "s" : ""} Selected
                      </span>
                      <span style={{ color: "var(--border-glass, #cbd5e1)", opacity: 0.6 }}>|</span>
                      <span style={{ fontSize: "0.9rem", color: "var(--text-main)" }}>
                        Total Qty: <strong style={{ fontWeight: 800, fontSize: "1.02rem" }}>{selectedOrigQty.toLocaleString()} Pcs</strong>
                      </span>
                      <span style={{ color: "var(--border-glass, #cbd5e1)", opacity: 0.6 }}>|</span>
                      <span style={{ fontSize: "0.9rem", color: "var(--primary, #0284c7)" }}>
                        Total New Qty: <strong style={{ fontWeight: 800, fontSize: "1.05rem" }}>{selectedNewQty.toLocaleString()} Pcs</strong>
                      </span>
                      {selectedOrigQty !== selectedNewQty && (
                        <button
                          type="button"
                          onClick={() => setPlannerSortDiffTop(prev => !prev)}
                          className="badge badge-warning"
                          style={{
                            fontSize: "0.75rem",
                            padding: "4px 10px",
                            cursor: "pointer",
                            border: plannerSortDiffTop ? "2px solid #0284c7" : "1px solid rgba(245,158,11,0.4)",
                            boxShadow: plannerSortDiffTop ? "0 0 10px rgba(56, 189, 248, 0.5)" : "none",
                            background: plannerSortDiffTop ? "rgba(56, 189, 248, 0.25)" : undefined,
                            color: plannerSortDiffTop ? "#0284c7" : undefined,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            fontWeight: 700,
                            transition: "all 0.15s ease"
                          }}
                          title={plannerSortDiffTop ? "Click to restore normal sorting" : "Click to show difference item(s) on top"}
                        >
                          <span>
                            {selectedNewQty < selectedOrigQty
                              ? `${(selectedOrigQty - selectedNewQty).toLocaleString()} Pcs at vendor`
                              : `+${(selectedNewQty - selectedOrigQty).toLocaleString()} Pcs`}
                          </span>
                          {plannerSortDiffTop && <span style={{ fontSize: "0.7rem", fontWeight: 800 }}>↑ (On Top)</span>}
                        </button>
                      )}
                      {selectedDiffCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setPlannerSortDiffTop(prev => !prev)}
                          className="badge badge-warning"
                          style={{
                            fontSize: "0.78rem",
                            padding: "4px 10px",
                            cursor: "pointer",
                            border: plannerSortDiffTop ? "2px solid #0284c7" : "1px solid rgba(245,158,11,0.4)",
                            boxShadow: plannerSortDiffTop ? "0 0 10px rgba(56, 189, 248, 0.5)" : "none",
                            background: plannerSortDiffTop ? "rgba(56, 189, 248, 0.25)" : undefined,
                            color: plannerSortDiffTop ? "#0284c7" : undefined,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            fontWeight: 700,
                            transition: "all 0.15s ease"
                          }}
                          title={plannerSortDiffTop ? "Click to restore normal sorting" : "Click to show difference item(s) on top"}
                        >
                          <span>⚠️ {selectedDiffCount} item{selectedDiffCount !== 1 ? "s" : ""} with differences</span>
                          {plannerSortDiffTop ? (
                            <span style={{ fontSize: "0.7rem", fontWeight: 800 }}>↑ (On Top)</span>
                          ) : (
                            <span style={{ fontSize: "0.7rem", opacity: 0.8 }}>(Click to show on top)</span>
                          )}
                        </button>
                      )}
                      <span style={{ color: "var(--border-glass, #cbd5e1)", opacity: 0.6 }}>|</span>
                      <span style={{ fontSize: "0.9rem", color: "var(--text-main)" }}>
                        Total Price: <strong style={{ fontWeight: 800, fontSize: "1.02rem" }}>{getCurrencySymbol(selectedCurrency)}{Number(selectedTotalPrice.toFixed(2)).toLocaleString()}</strong>
                      </span>
                      <span style={{ color: "var(--border-glass, #cbd5e1)", opacity: 0.6 }}>|</span>
                      <span style={{ fontSize: "0.9rem", color: "#f59e0b", display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        Total Cartons: <strong style={{ fontWeight: 800, fontSize: "1.05rem" }}>📦 {selectedTotalCartons} Ctns</strong>
                      </span>
                      {selectedMissingCartonCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setCartonModalConfig({ isOpen: true, targetMode: "missing" })}
                          className="badge"
                          style={{
                            fontSize: "0.78rem",
                            padding: "4px 10px",
                            cursor: "pointer",
                            border: "1px solid rgba(245, 158, 11, 0.4)",
                            background: "rgba(245, 158, 11, 0.12)",
                            color: "#f59e0b",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            fontWeight: 600
                          }}
                          title="Click to fill carton size per item, or you can apply Total Cartons during Cargo assignment"
                        >
                          <Package size={13} /> {selectedMissingCartonCount} item(s) without carton size (or apply Total Cartons in cargo)
                        </button>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <button
                        type="button"
                        onClick={() => setCartonModalConfig({ isOpen: true, targetMode: "selected" })}
                        className="btn btn-secondary btn-sm"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          fontWeight: 600,
                          fontSize: "0.78rem",
                          padding: "4px 10px",
                          background: "rgba(245, 158, 11, 0.15)",
                          borderColor: "#f59e0b",
                          color: "#f59e0b"
                        }}
                        title="Set items per carton for selected items"
                      >
                        <Package size={13} /> Set Carton Size ({selectedCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const selectedItems = readyRequests.filter(r => checkedRequestIds.includes(r.id));
                          if (selectedItems.length === 1) {
                            setEddModalConfig({ isOpen: true, type: "vendor", item: selectedItems[0] });
                          } else if (selectedItems.length > 1) {
                            setEddModalConfig({ isOpen: true, type: "vendor", items: selectedItems });
                          }
                        }}
                        className="btn btn-secondary btn-sm"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          fontWeight: 600,
                          fontSize: "0.78rem",
                          padding: "4px 10px",
                          background: "rgba(56, 189, 248, 0.15)",
                          borderColor: "#38bdf8",
                          color: "#38bdf8"
                        }}
                        title="Add or update Vendor EDD for selected items"
                      >
                        <Calendar size={13} /> Update Vendor EDD ({selectedCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCheckedRequestIds([])}
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: "0.75rem", padding: "3px 8px", opacity: 0.85 }}
                      >
                        Deselect All
                      </button>
                    </div>
                  </div>
                )}

                <div className="table-container" style={{ marginBottom: "20px" }}>
                  <table className="custom-table">
                    <thead>
                      <tr>
                        <th style={{ width: "40px" }}>
                          <input 
                            type="checkbox"
                            className="checkbox-input"
                            checked={
                              step3FilteredRequests.length > 0 &&
                              step3FilteredRequests.every(r => checkedRequestIds.includes(r.id))
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setCheckedRequestIds(prev => Array.from(new Set([...prev, ...step3FilteredRequests.map(r => r.id)])));
                              } else {
                                const filteredIdSet = new Set(step3FilteredRequests.map(r => r.id));
                                setCheckedRequestIds(prev => prev.filter(id => !filteredIdSet.has(id)));
                              }
                            }}
                          />
                        </th>
                        <th>Order Date</th>
                        <th>Model</th>
                        <th style={{ minWidth: "110px" }}>Purchaser</th>
                        <th>Quantity</th>
                        <th style={{ color: "#38bdf8", minWidth: "125px" }}>New Qty</th>
                        <th style={{ color: "#f59e0b", minWidth: "135px" }}>Items / Ctn</th>
                        <th>Unit Price</th>
                        <th style={{ color: "#38bdf8", minWidth: "125px" }}>New Price</th>
                        <th>Total Price</th>
                        <th>Vendor EDD</th>
                        <th>Ready Date</th>
                        <th>Cancel</th>
                        <th>Undo Pricing</th>
                        {isAdmin && <th>Delete</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const itemsToRender = [...step3FilteredRequests].sort((a, b) => {
                          if (!plannerSortDiffTop) return 0;
                          const getDiffScore = (r) => {
                            const isChecked = checkedRequestIds.includes(r.id);
                            const origQty = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                            const customNewQty = plannerNewQtyMap[r.id];
                            const hasNewQty = customNewQty !== undefined && customNewQty !== null && customNewQty !== "";
                            const effectiveQty = hasNewQty ? parseInt(customNewQty, 10) : origQty;

                            const origPrice = parseFloat(r.priceRmb || 0);
                            const customNewPrice = plannerNewPriceMap[r.id];
                            const hasNewPrice = customNewPrice !== undefined && customNewPrice !== null && customNewPrice !== "";
                            const effectivePrice = hasNewPrice ? parseFloat(customNewPrice) : origPrice;

                            const isQtyDiff = hasNewQty && effectiveQty !== origQty;
                            const isPriceDiff = hasNewPrice && Math.abs(effectivePrice - origPrice) > 0.0001;
                            const hasDiff = isQtyDiff || isPriceDiff;

                            if (isChecked && hasDiff) return 3;
                            if (hasDiff) return 2;
                            if (isChecked) return 1;
                            return 0;
                          };
                          return getDiffScore(b) - getDiffScore(a);
                        });

                        return itemsToRender.length === 0 ? (
                          <tr>
                            <td colSpan={isAdmin ? 14 : 13} style={{ textAlign: "center", padding: "30px", color: "var(--text-muted)" }}>
                              {step3FilteredRequests.length === 0 && readyRequests.length > 0 
                                ? "No items match the current filter criteria."
                                : <>No items priced for this vendor. Go to <strong>Step 1: Commercial & Timeline Specification</strong> to assign vendor and price.</>}
                            </td>
                          </tr>
                        ) : (
                          itemsToRender.map(r => {
                          const isChecked = checkedRequestIds.includes(r.id);
                          const undoHours = hoursRemaining48(r.pricedAt);
                          const origQty = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                          const customNewQty = plannerNewQtyMap[r.id];
                          const hasNewQty = customNewQty !== undefined && customNewQty !== null && customNewQty !== "";
                          const effectiveQty = hasNewQty ? parseInt(customNewQty, 10) : origQty;

                          const origPrice = parseFloat(r.priceRmb || 0);
                          const customNewPrice = plannerNewPriceMap[r.id];
                          const hasNewPrice = customNewPrice !== undefined && customNewPrice !== null && customNewPrice !== "";
                          const effectivePrice = hasNewPrice ? parseFloat(customNewPrice) : origPrice;

                          const isQtyDiff = hasNewQty && effectiveQty !== origQty;
                          const isPriceDiff = hasNewPrice && Math.abs(effectivePrice - origPrice) > 0.0001;
                          const isDiff = isChecked && (isQtyDiff || isPriceDiff);

                          const effectiveTotalPrice = effectivePrice > 0 ? effectivePrice * effectiveQty : r.totalRmb;

                          return (
                            <tr key={r.id} className={`${isChecked ? "planner-row-selected" : ""} ${isDiff ? "planner-row-diff-highlight" : ""}`}>
                              <td>
                                <input 
                                  type="checkbox"
                                  className="checkbox-input"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setCheckedRequestIds(prev => [...prev, r.id]);
                                    } else {
                                      setCheckedRequestIds(prev => prev.filter(id => id !== r.id));
                                    }
                                  }}
                                />
                              </td>
                              <td>{r.orderDate}</td>
                              <td style={{ fontWeight: 600 }}>
                                <button 
                                  type="button"
                                  onClick={() => setEditingRequest(r)}
                                  style={{
                                    background: "none",
                                    border: "none",
                                    color: "#38bdf8",
                                    cursor: "pointer",
                                    fontWeight: 700,
                                    textAlign: "left",
                                    padding: 0,
                                    textDecoration: "underline",
                                    fontSize: "inherit"
                                  }}
                                  title="Click to edit all order details for this item"
                                >
                                  {r.model}
                                </button>
                              </td>
                                <td>
                                  <span className="badge" style={{ fontSize: "0.72rem", background: isRequestForUser(r, currentUser, purchasers) ? "rgba(34, 197, 94, 0.12)" : "rgba(56, 189, 248, 0.12)", color: isRequestForUser(r, currentUser, purchasers) ? "var(--success)" : "var(--primary)", border: isRequestForUser(r, currentUser, purchasers) ? "1px solid rgba(34, 197, 94, 0.3)" : "1px solid rgba(56, 189, 248, 0.3)", fontWeight: 600 }}>
                                    {getPurchaserDisplayName(r, purchasers)}
                                  </span>
                                </td>
                              <td>
                                <div><strong>{r.vendorOrderQuantity || r.orderQuantity}</strong> Pcs</div>
                                {r.vendorOrderQuantity && r.vendorOrderQuantity !== r.orderQuantity && (
                                  <span style={{ fontSize: "0.72rem", color: "#38bdf8", display: "block" }}>
                                    (Req: {r.orderQuantity} Pcs)
                                  </span>
                                )}
                                {r.parentRequestId && (
                                  <span className="badge badge-warning" style={{ fontSize: "0.68rem" }}>
                                    Partial Balance
                                  </span>
                                )}
                              </td>

                              {/* New Qty */}
                              <td>
                                <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                    <input 
                                      type="number"
                                      min="1"
                                      className="form-control"
                                      style={{
                                        width: "85px",
                                        padding: "4px 8px",
                                        fontSize: "0.85rem",
                                        fontWeight: 700,
                                        textAlign: "center",
                                        borderColor: hasNewQty ? "#38bdf8" : undefined,
                                        background: hasNewQty ? "rgba(56, 189, 248, 0.1)" : undefined,
                                        color: hasNewQty ? "#38bdf8" : undefined
                                      }}
                                      value={plannerNewQtyMap[r.id] ?? ""}
                                      placeholder={String(origQty)}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setPlannerNewQtyMap(prev => {
                                          const next = { ...prev };
                                          if (val === "") {
                                            delete next[r.id];
                                          } else {
                                            const num = parseInt(val, 10);
                                            if (!isNaN(num)) {
                                              next[r.id] = num;
                                            }
                                          }
                                          return next;
                                        });
                                        if (val !== "" && !checkedRequestIds.includes(r.id)) {
                                          setCheckedRequestIds(prev => [...prev, r.id]);
                                        }
                                      }}
                                    />
                                    <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>Pcs</span>
                                  </div>
                                  {hasNewQty && effectiveQty !== origQty && (
                                    <span style={{ fontSize: "0.68rem", color: "#fbbf24", whiteSpace: "nowrap" }}>
                                      {effectiveQty < origQty ? `${origQty - effectiveQty} Pcs at vendor` : `+${effectiveQty - origQty} Pcs`}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Items / Carton & Total Cartons */}
                              <td>
                                {(() => {
                                  const ctnVal = plannerItemsPerCartonMap[r.id] ?? r.itemsPerCarton;
                                  const ctnNum = parseInt(ctnVal, 10);
                                  const hasValidCtn = !isNaN(ctnNum) && ctnNum > 0;
                                  const calculatedCtns = hasValidCtn ? Math.ceil(effectiveQty / ctnNum) : null;
                                  return (
                                    <div style={{ display: "flex", flexDirection: "column", gap: "3px", alignItems: "center" }}>
                                      <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                                        <input
                                          type="number"
                                          min="1"
                                          className="form-control"
                                          style={{
                                            width: "80px",
                                            padding: "4px 6px",
                                            fontSize: "0.85rem",
                                            fontWeight: 700,
                                            textAlign: "center",
                                            borderColor: hasValidCtn ? "#10b981" : undefined,
                                            background: hasValidCtn ? "rgba(16, 185, 129, 0.08)" : undefined,
                                            color: hasValidCtn ? "var(--text-main)" : undefined
                                          }}
                                          value={plannerItemsPerCartonMap[r.id] ?? r.itemsPerCarton ?? ""}
                                          placeholder="Pcs/ctn"
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setPlannerItemsPerCartonMap(prev => {
                                              const next = { ...prev };
                                              if (val === "") {
                                                delete next[r.id];
                                              } else {
                                                const num = parseInt(val, 10);
                                                if (!isNaN(num)) next[r.id] = num;
                                              }
                                              return next;
                                            });
                                            if (val !== "" && !checkedRequestIds.includes(r.id)) {
                                              setCheckedRequestIds(prev => [...prev, r.id]);
                                            }
                                          }}
                                        />
                                        <span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>/ctn</span>
                                      </div>
                                      {hasValidCtn ? (
                                        <span style={{ fontSize: "0.74rem", color: "var(--warning, #f59e0b)", fontWeight: 700, whiteSpace: "nowrap" }}>
                                          📦 {calculatedCtns} ctn{calculatedCtns !== 1 ? "s" : ""}
                                        </span>
                                      ) : (
                                        <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                                          (or set in cargo)
                                        </span>
                                      )}
                                    </div>
                                  );
                                })()}
                              </td>

                              {/* Unit Price */}
                              <td>
                                <div><strong>{getCurrencySymbol(r.currency)}{Number(origPrice.toFixed(2)).toLocaleString()}</strong></div>
                              </td>

                              {/* New Price */}
                              <td>
                                <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                    <input 
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      className="form-control"
                                      style={{
                                        width: "85px",
                                        padding: "4px 8px",
                                        fontSize: "0.85rem",
                                        fontWeight: 700,
                                        textAlign: "center",
                                        borderColor: hasNewPrice ? "#38bdf8" : undefined,
                                        background: hasNewPrice ? "rgba(56, 189, 248, 0.1)" : undefined,
                                        color: hasNewPrice ? "#38bdf8" : undefined
                                      }}
                                      value={plannerNewPriceMap[r.id] ?? ""}
                                      placeholder={origPrice > 0 ? String(origPrice) : "0.00"}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setPlannerNewPriceMap(prev => {
                                          const next = { ...prev };
                                          if (val === "") {
                                            delete next[r.id];
                                          } else {
                                            const num = parseFloat(val);
                                            if (!isNaN(num)) next[r.id] = num;
                                          }
                                          return next;
                                        });
                                        if (val !== "" && !checkedRequestIds.includes(r.id)) {
                                          setCheckedRequestIds(prev => [...prev, r.id]);
                                        }
                                      }}
                                    />
                                    <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>{getCurrencySymbol(r.currency || "RMB")}</span>
                                  </div>
                                  {hasNewPrice && Math.abs(effectivePrice - origPrice) > 0.0001 && (
                                    <span style={{ fontSize: "0.68rem", color: "#fbbf24", whiteSpace: "nowrap" }}>
                                      {effectivePrice < origPrice ? `-${(origPrice - effectivePrice).toFixed(2)} less` : `+${(effectivePrice - origPrice).toFixed(2)}`}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Total Price */}
                              <td>
                                <div style={{ fontWeight: (hasNewQty || hasNewPrice) ? 700 : 500, color: (hasNewQty || hasNewPrice) ? "#38bdf8" : "inherit" }}>
                                  {getCurrencySymbol(r.currency)}{Number(effectiveTotalPrice).toLocaleString()}
                                </div>
                                {(hasNewQty || hasNewPrice) && Math.abs(effectiveTotalPrice - (r.totalRmb || 0)) > 0.01 && (
                                  <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", display: "block" }}>
                                    (Orig: {getCurrencySymbol(r.currency)}{Number(parseFloat(r.totalRmb || 0).toFixed(2)).toLocaleString()})
                                  </span>
                                )}
                              </td>

                              <td>
                                <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                                  <span style={{ fontWeight: r.vendorEdd ? 600 : 400, color: r.vendorEdd ? "var(--text-main)" : "var(--text-muted)" }}>
                                    {r.vendorEdd || "—"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setEddModalConfig({ isOpen: true, type: "vendor", item: r })}
                                    className="btn btn-secondary btn-sm"
                                    style={{ padding: "1px 6px", height: "24px", fontSize: "0.72rem", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                    title="Add / Revise Vendor EDD with Revision History"
                                  >
                                    <Clock size={11} /> +EDD
                                    {(() => {
                                      const hist = Array.isArray(r.vendorEddHistory) ? r.vendorEddHistory : (typeof r.vendorEddHistory === "string" ? JSON.parse(r.vendorEddHistory || "[]") : []);
                                      return hist.length > 0 ? (
                                        <span style={{ fontSize: "0.68rem", color: "#f87171", fontWeight: "bold" }}>({hist.length})</span>
                                      ) : null;
                                    })()}
                                  </button>
                                </div>
                              </td>
                              <td style={{ color: r.vendorReadyDate ? "var(--success)" : "var(--text-muted)", fontSize: "0.8rem" }}>
                                {r.vendorReadyDate || "Not Ready"}
                              </td>
                              <td>
                                <button onClick={() => setCancellingRequest(r)} className="btn btn-danger btn-sm">
                                  <XCircle size={14} /> Cancel
                                </button>
                              </td>
                              <td>
                                {(isAdmin || undoHours > 0) ? (
                                  <button
                                    onClick={() => {
                                      if (window.confirm(`Reset "${r.model}" back to Step 1 (Unpriced)? This will remove assigned vendor and pricing.`)) {
                                        onUndoPricing(r.id);
                                      }
                                    }}
                                    className="btn btn-sm"
                                    style={{
                                      background: isAdmin ? "rgba(245, 158, 11, 0.2)" : "rgba(251,191,36,0.15)",
                                      color: "#fbbf24",
                                      border: "1px solid rgba(251,191,36,0.35)",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "4px",
                                      fontSize: "0.75rem",
                                      padding: "3px 8px"
                                    }}
                                    title={isAdmin ? "Admin: Reset to Step 1 (Remove vendor & pricing)" : `Undo window: ${undoHours}h remaining`}
                                  >
                                    <RotateCcw size={12} /> {isAdmin ? "↺ Reset to Step 1" : `Undo (${undoHours}h)`}
                                  </button>
                                ) : r.pricedAt ? (
                                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", opacity: 0.6 }}>Undo expired</span>
                                ) : null}
                              </td>
                              {isAdmin && (
                                <td style={{ textAlign: "center" }}>
                                  <button
                                    type="button"
                                    onClick={() => setAdminDeleteConfirm({
                                      title: `Delete Complete Order: ${r.model}`,
                                      description: `Permanently delete order #${r.id} (${r.model}, ${r.vendorOrderQuantity || r.orderQuantity} Pcs, Order Date: ${r.orderDate}). This action cannot be undone.`,
                                      requestIds: [r.id],
                                      targets: [r]
                                    })}
                                    className="btn btn-danger btn-sm"
                                    style={{ padding: "4px 8px", fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: "4px" }}
                                    title="Permanently Delete Complete Order (Admin only)"
                                  >
                                    <Trash2 size={13} /> Delete
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })
                      );
                    })()}
                    </tbody>
                    {selectedCount > 0 && (
                      <tfoot>
                        <tr style={{
                          background: "var(--primary-glow, rgba(56, 189, 248, 0.12))",
                          borderTop: "2px solid var(--primary, #0284c7)",
                          fontWeight: 800
                        }}>
                          <td style={{ textAlign: "center" }}>
                            <Check size={16} style={{ color: "var(--primary, #0284c7)" }} />
                          </td>
                          <td colSpan="2" style={{ color: "var(--primary, #0284c7)", fontWeight: 800 }}>
                            Total Selected ({selectedCount} item{selectedCount !== 1 ? "s" : ""})
                          </td>
                          <td></td>
                          <td>
                            <strong style={{ fontSize: "0.95rem" }}>{selectedOrigQty.toLocaleString()} Pcs</strong>
                          </td>
                          <td style={{ color: "var(--primary, #0284c7)" }}>
                            <strong style={{ fontSize: "1.02rem" }}>{selectedNewQty.toLocaleString()} Pcs</strong>
                            {selectedOrigQty !== selectedNewQty && (
                              <span style={{ fontSize: "0.72rem", color: "#fbbf24", display: "block", fontWeight: 600 }}>
                                {selectedNewQty < selectedOrigQty
                                  ? `${(selectedOrigQty - selectedNewQty).toLocaleString()} Pcs at vendor`
                                  : `+${(selectedNewQty - selectedOrigQty).toLocaleString()} Pcs`}
                              </span>
                            )}
                          </td>
                          <td style={{ color: "#f59e0b" }}>
                            <strong style={{ fontSize: "1.02rem" }}>📦 {selectedTotalCartons} Ctns</strong>
                          </td>
                          <td colSpan="2"></td>
                          <td>
                            <strong style={{ fontSize: "0.95rem", color: "var(--primary, #0284c7)" }}>
                              {getCurrencySymbol(selectedCurrency)}{Number(selectedTotalPrice.toFixed(2)).toLocaleString()}
                            </strong>
                          </td>
                          <td colSpan={isAdmin ? 5 : 4}></td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                  <div style={{ fontSize: "0.92rem", color: "var(--text-main)", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span>
                      <strong>{checkedRequestIds.length}</strong> item(s) selected
                    </span>
                    {selectedCount > 0 && (
                      <>
                        <span style={{ opacity: 0.4 }}>•</span>
                        <span>Total Qty: <strong>{selectedOrigQty.toLocaleString()} Pcs</strong></span>
                        <span style={{ opacity: 0.4 }}>•</span>
                        <span>Total New Qty: <strong style={{ color: "var(--primary, #0284c7)" }}>{selectedNewQty.toLocaleString()} Pcs</strong></span>
                        <span style={{ opacity: 0.4 }}>•</span>
                        <span>Total Price: <strong>{getCurrencySymbol(selectedCurrency)}{Number(selectedTotalPrice.toFixed(2)).toLocaleString()}</strong></span>
                        <span style={{ opacity: 0.4 }}>•</span>
                        <span>Total Cartons: <strong style={{ color: "#f59e0b" }}>📦 {selectedTotalCartons} Ctns</strong></span>
                      </>
                    )}
                    {checkedRequestIds.filter(id => plannerNewQtyMap[id] != null || plannerNewPriceMap[id] != null || plannerItemsPerCartonMap[id] != null).length > 0 && (
                      <span style={{ color: "#38bdf8", marginLeft: "4px" }}>
                        ({checkedRequestIds.filter(id => plannerNewQtyMap[id] != null || plannerNewPriceMap[id] != null || plannerItemsPerCartonMap[id] != null).length} with updated quantity/price/cartons)
                      </span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                    {checkedRequestIds.some(id => plannerNewQtyMap[id] != null || plannerNewPriceMap[id] != null || plannerItemsPerCartonMap[id] != null) && (
                      <button
                        type="button"
                        onClick={async () => {
                          const itemsToUpdate = checkedRequestIds
                            .filter(id => plannerNewQtyMap[id] != null || plannerNewPriceMap[id] != null || plannerItemsPerCartonMap[id] != null)
                            .map(id => {
                              const r = myRequests.find(x => x.id === id);
                              if (!r) return null;
                              const newQty = plannerNewQtyMap[id] != null ? plannerNewQtyMap[id] : parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                              const newPrice = plannerNewPriceMap[id] != null ? plannerNewPriceMap[id] : parseFloat(r.priceRmb || 0);
                              const ctnVal = plannerItemsPerCartonMap[id] != null ? plannerItemsPerCartonMap[id] : r.itemsPerCarton;
                              const ctnNum = parseInt(ctnVal, 10);
                              const hasCtn = !isNaN(ctnNum) && ctnNum > 0;
                              return {
                                ...r,
                                vendorOrderQuantity: newQty,
                                priceRmb: newPrice,
                                totalRmb: newPrice > 0 ? newPrice * newQty : r.totalRmb,
                                itemsPerCarton: hasCtn ? ctnNum : r.itemsPerCarton,
                                totalCartons: hasCtn ? Math.ceil(newQty / ctnNum) : r.totalCartons
                              };
                            })
                            .filter(Boolean);

                          if (itemsToUpdate.length === 0) return;
                          if (window.confirm(`Update order quantity, price and/or carton sizes for ${itemsToUpdate.length} item(s) in system?`)) {
                            if (batchUpdateRequests) {
                              await batchUpdateRequests(itemsToUpdate, "UPDATE_QUANTITY_PRICE", `Updated order quantities, prices and carton sizes for ${itemsToUpdate.length} item(s)`);
                            } else {
                              for (const itm of itemsToUpdate) {
                                await onUpdateRequest(itm);
                              }
                            }
                            alert(`Successfully updated details for ${itemsToUpdate.length} item(s).`);
                          }
                        }}
                        className="btn btn-secondary"
                        style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.85rem" }}
                        title="Permanently save updated quantities, prices, and carton sizes to order records"
                      >
                        <CheckCircle2 size={16} style={{ color: "#10b981" }} /> Save New Details (Qty, Price, Cartons)
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={checkedRequestIds.length === 0}
                      onClick={() => {
                        const selectedItems = readyRequests.filter(r => checkedRequestIds.includes(r.id));
                        if (selectedItems.length === 1) {
                          setEddModalConfig({ isOpen: true, type: "vendor", item: selectedItems[0] });
                        } else if (selectedItems.length > 1) {
                          setEddModalConfig({ isOpen: true, type: "vendor", items: selectedItems });
                        }
                      }}
                      className="btn btn-secondary"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                        fontSize: "0.85rem",
                        borderColor: checkedRequestIds.length > 0 ? "#38bdf8" : undefined,
                        color: checkedRequestIds.length > 0 ? "#38bdf8" : undefined,
                        background: checkedRequestIds.length > 0 ? "rgba(56, 189, 248, 0.12)" : undefined
                      }}
                      title="Add or update Vendor EDD for selected orders"
                    >
                      <Calendar size={15} /> Update Vendor EDD {checkedRequestIds.length > 0 ? `(${checkedRequestIds.length})` : ""}
                    </button>
                    <button 
                      disabled={checkedRequestIds.length === 0}
                      onClick={() => setCreatingCargo(true)}
                      className="btn btn-primary"
                    >
                      <Plus size={16} /> Combine Selected into Cargo
                    </button>
                  </div>
                </div>
              </div>
              );
            })()}
          </div>
        ))}

        {/* ==================== STEP 2: VENDOR READY TAB ==================== */}
        {activeTab === "vendorready" && (isDataLoading ? renderTabLoader("Loading Step 2 Vendor Ready Orders...", "Retrieving vendor order lots and confirmation timelines...") : (
          <div className="card-fade-in">
            <h3 style={{ fontSize: "1.4rem", marginBottom: "6px" }}>Step 2: Vendor Ready Confirmation</h3>
            <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: "20px" }}>
              Mark the date when vendor confirms the order is ready for pickup. This date is used to calculate vendor on-time performance scores.
            </p>

            {/* Controls row */}
            <div style={{ display: "flex", gap: "12px", alignItems: "flex-end", flexWrap: "wrap", marginBottom: "16px" }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Filter by Vendor</label>
                <div style={{ minWidth: "200px" }}>
                  <CustomSelect
                    value={vrFilter}
                    onChange={val => {
                      setVrFilter(val || "");
                      setVrChecked([]);
                      setVrSelectedOrderDate("");
                      setVrNewQtyMap({});
                      setVrNewReadyDateMap({});
                      setVrExcelNotification(null);
                    }}
                    options={vendorSelectOptions}
                    placeholder="Type or Select Vendor..."
                    searchable={true}
                    clearable={true}
                    size="md"
                  />
                </div>
              </div>

              {/* Filter by Order Date */}
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                  <Calendar size={13} /> Filter by Order Date
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <select
                    className="form-control"
                    style={{ minWidth: "170px", maxWidth: "240px", fontWeight: 600, borderColor: vrSelectedOrderDate ? "var(--primary)" : undefined }}
                    value={vrSelectedOrderDate}
                    onChange={e => {
                      const newDate = e.target.value;
                      setVrSelectedOrderDate(newDate);
                      if (newDate) {
                        const matchingIds = vrCandidatePool.filter(r => {
                          const rDateClean = parseFlexibleDate(r.orderDate);
                          const selDateClean = parseFlexibleDate(newDate);
                          return r.orderDate === newDate || (rDateClean && selDateClean && rDateClean === selDateClean);
                        }).map(r => r.id);
                        setVrChecked(matchingIds);
                      } else {
                        setVrChecked([]);
                      }
                    }}
                  >
                    <option value="">All Dates ({vrCandidatePool.length} items)</option>
                    {vrAvailableDates.map(d => (
                      <option key={d.date} value={d.date}>
                        {d.date} ({d.count} items, {d.qty.toLocaleString()} Pcs)
                      </option>
                    ))}
                  </select>
                  {vrSelectedOrderDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setVrSelectedOrderDate("");
                        setVrChecked([]);
                      }}
                      className="btn btn-secondary btn-sm"
                      style={{ padding: "3px 7px", fontSize: "0.75rem" }}
                      title="Clear date filter (show all dates)"
                    >
                      ✕
                    </button>
                  )}
                  {vrSelectedOrderDate && (
                    <button
                      type="button"
                      onClick={() => {
                        const matchingIds = vrCandidatePool.filter(r => {
                          const rDateClean = parseFlexibleDate(r.orderDate);
                          const selDateClean = parseFlexibleDate(vrSelectedOrderDate);
                          return r.orderDate === vrSelectedOrderDate || (rDateClean && selDateClean && rDateClean === selDateClean);
                        }).map(r => r.id);
                        setVrChecked(matchingIds);
                      }}
                      className="btn btn-primary btn-sm"
                      style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap" }}
                      title={`Select all items for ${vrSelectedOrderDate}`}
                    >
                      Select Date ({rawVrItems.length})
                    </button>
                  )}
                  {isAdmin && vrSelectedOrderDate && (
                    <button
                      type="button"
                      onClick={() => {
                        const forDate = vrCandidatePool.filter(r => {
                          const rDateClean = parseFlexibleDate(r.orderDate);
                          const selDateClean = parseFlexibleDate(vrSelectedOrderDate);
                          return r.orderDate === vrSelectedOrderDate || (rDateClean && selDateClean && rDateClean === selDateClean);
                        });
                        if (forDate.length === 0) {
                          alert(`No orders found for date ${vrSelectedOrderDate}`);
                          return;
                        }
                        setAdminDeleteConfirm({
                          title: `Delete All Orders for Date: ${vrSelectedOrderDate}`,
                          description: `Permanently delete all ${forDate.length} order(s) placed on ${vrSelectedOrderDate} for this vendor. This cannot be undone.`,
                          requestIds: forDate.map(r => r.id),
                          orderDate: vrSelectedOrderDate,
                          targets: forDate
                        });
                      }}
                      className="btn btn-danger btn-sm"
                      style={{ padding: "4px 8px", fontSize: "0.76rem", whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: "4px", background: "rgba(239, 68, 68, 0.2)", border: "1px solid rgba(239, 68, 68, 0.4)", color: "#f87171" }}
                      title={`Permanently delete all orders for date ${vrSelectedOrderDate}`}
                    >
                      <Trash2 size={12} /> Delete Date ({rawVrItems.length})
                    </button>
                  )}
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Ready Date</label>
                <input type="date" className="form-control" value={vrDate} onChange={e => setVrDate(e.target.value)} style={{ minWidth: "160px" }} />
              </div>
              <button
                disabled={vrChecked.length === 0 || !vrDate}
                onClick={() => {
                  const toUpdate = [];
                  vrChecked.forEach(id => {
                    const r = myRequests.find(x => x.id === id);
                    if (r) {
                      const itemReadyDate = (vrNewReadyDateMap && vrNewReadyDateMap[id]) || vrDate;
                      const updated = { ...r, vendorReadyDate: itemReadyDate };
                      const customNewQty = vrNewQtyMap[id];
                      let currentQty = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                      if (customNewQty !== undefined && customNewQty !== null && customNewQty !== "") {
                        const parsedQty = parseInt(customNewQty, 10);
                        if (!isNaN(parsedQty) && parsedQty > 0) {
                          updated.vendorOrderQuantity = parsedQty;
                          currentQty = parsedQty;
                        }
                      }
                      const customNewPrice = vrNewPriceMap[id];
                      let unitPrice = parseFloat(r.priceRmb || 0);
                      if (customNewPrice !== undefined && customNewPrice !== null && customNewPrice !== "") {
                        const parsedPrice = parseFloat(customNewPrice);
                        if (!isNaN(parsedPrice) && parsedPrice >= 0) {
                          updated.priceRmb = parsedPrice;
                          unitPrice = parsedPrice;
                        }
                      }
                      if (unitPrice > 0) {
                        updated.totalRmb = unitPrice * currentQty;
                      }
                      toUpdate.push(updated);
                    }
                  });
                  if (toUpdate.length > 0) {
                    if (batchUpdateRequests) {
                      batchUpdateRequests(toUpdate, "VENDOR_READY", `Marked ${toUpdate.length} item(s) as Vendor Ready for ${vrDate}`);
                    } else {
                      toUpdate.forEach(item => onUpdateRequest(item));
                    }
                  }
                  setVrChecked([]);
                  setVrNewQtyMap({});
                  setVrNewPriceMap({});
                  setVrNewReadyDateMap({});
                }}
                className="btn btn-success"
                style={{ alignSelf: "flex-end" }}
              >
                <Check size={15} /> Mark {vrChecked.length || ""} Selected as Vendor Ready
              </button>
              <button
                type="button"
                disabled={rawVrItems.length === 0}
                onClick={() => {
                  const targets = vrChecked.length > 0 
                    ? myRequests.filter(r => vrChecked.includes(r.id))
                    : rawVrItems;
                  if (targets.length === 1) {
                    setEddModalConfig({ isOpen: true, type: "vendor", item: targets[0] });
                  } else if (targets.length > 1) {
                    setEddModalConfig({ isOpen: true, type: "vendor", items: targets });
                  }
                }}
                className="btn btn-secondary"
                style={{
                  alignSelf: "flex-end",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontWeight: 600,
                  borderColor: (vrChecked.length > 0 || rawVrItems.length > 0) ? "#38bdf8" : undefined,
                  color: (vrChecked.length > 0 || rawVrItems.length > 0) ? "#38bdf8" : undefined,
                  background: (vrChecked.length > 0 || rawVrItems.length > 0) ? "rgba(56, 189, 248, 0.12)" : undefined
                }}
                title="Add or update Vendor EDD in bulk for selected or all filtered orders"
              >
                <Calendar size={15} /> Update Vendor EDD ({vrChecked.length > 0 ? vrChecked.length : rawVrItems.length})
              </button>

              <div style={{ marginLeft: "auto", display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                <button 
                  type="button"
                  onClick={() => {
                    const selectedVr = vrCandidatePool.filter(r => vrChecked.includes(r.id));
                    const itemsToExport = selectedVr.length > 0 ? selectedVr : rawVrItems;
                    handleDownloadVrSampleFile(itemsToExport, vrSelectedOrderDate, selectedVr.length > 0);
                  }}
                  className="btn btn-secondary btn-sm"
                  style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", padding: "8px 12px" }}
                  title={vrChecked.length > 0
                    ? `Download sample Excel file with ${vrChecked.length} selected order(s)`
                    : "Download sample Excel template (Item Name, Qty, Price)"}
                >
                  <Download size={14} /> Download Sample File{vrChecked.length > 0 ? ` (${vrChecked.length})` : ""}
                </button>
                <button 
                  type="button"
                  onClick={() => setShowVrExcelModal(true)}
                  className="btn btn-primary btn-sm"
                  style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", padding: "8px 14px", fontWeight: 600 }}
                >
                  <FileSpreadsheet size={15} /> Update from Excel File
                </button>
              </div>
            </div>

            {vrExcelNotification && (
              <div 
                style={{ 
                  marginBottom: "16px", 
                  padding: "12px 16px", 
                  borderRadius: "10px", 
                  background: vrExcelNotification.unmatchedCount > 0 ? "rgba(245, 158, 11, 0.12)" : "rgba(34, 197, 94, 0.12)",
                  border: vrExcelNotification.unmatchedCount > 0 ? "1px solid rgba(245, 158, 11, 0.35)" : "1px solid rgba(34, 197, 94, 0.35)",
                  display: "flex", 
                  justifyContent: "space-between", 
                  alignItems: "center", 
                  flexWrap: "wrap", 
                  gap: "10px" 
                }}
              >
                <div style={{ fontSize: "0.86rem", color: "var(--text-main)" }}>
                  <strong style={{ color: "var(--success, #16a34a)" }}>✓ {vrExcelNotification.matchedCount} item(s) matched & selected</strong>
                  {vrExcelNotification.targetOrderDate && (
                    <span> for {vrExcelNotification.targetOrderDate === "all" ? <strong>all order dates (FIFO)</strong> : <>order date <strong>{vrExcelNotification.targetOrderDate}</strong></>}</span>
                  )} with updated details
                  {vrExcelNotification.dateAdjustedCount > 0 && (
                    <span style={{ marginLeft: "6px", fontSize: "0.8rem", color: "var(--primary, #0284c7)" }}>
                      ({vrExcelNotification.dateAdjustedCount} date(s) smart-matched & corrected)
                    </span>
                  )}.
                  {vrExcelNotification.unmatchedCount > 0 && (
                    <span style={{ marginLeft: "8px", color: "var(--warning, #d97706)" }}>
                      ⚠️ <strong>{vrExcelNotification.unmatchedCount} item(s) not found</strong> (downloaded to <code>NotFound_VendorReady_Items.xlsx</code>).
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  {vrExcelNotification.unmatchedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const notFoundHeaders = ["Order Date", "Item Name", "Qty", "Reason"];
                        const notFoundRows = vrExcelNotification.unmatchedList.map(u => [u.orderDate, u.itemName, u.qty, u.reason]);
                        downloadExcelOrCsv(notFoundHeaders, notFoundRows, "NotFound_VendorReady_Items");
                      }}
                      className="btn btn-secondary btn-sm"
                      style={{ padding: "3px 8px", fontSize: "0.75rem", display: "flex", alignItems: "center", gap: "4px" }}
                    >
                      <Download size={12} /> Re-download Not Found File
                    </button>
                  )}
                  <button 
                    type="button"
                    onClick={() => setVrExcelNotification(null)} 
                    style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "0.9rem" }}
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}

            {vrToast && (
              <div className="alert-strip alert-success" style={{ marginBottom: "12px", display: "flex", alignItems: "center", gap: "8px" }}>
                <CheckCircle2 size={16} /> {vrToast}
              </div>
            )}

            {(() => {
              const allChecked = vrItems.length > 0 && vrChecked.length === vrItems.length;
              const vrSelectedItems = vrItems.filter(r => vrChecked.includes(r.id));
              const vrSelectedCount = vrSelectedItems.length;
              const vrSelectedOrigQty = vrSelectedItems.reduce((acc, r) => acc + parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10), 0);
              const vrSelectedNewQty = vrSelectedItems.reduce((acc, r) => {
                const custom = vrNewQtyMap[r.id];
                const val = (custom !== undefined && custom !== null && custom !== "") ? parseInt(custom, 10) : parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                return acc + (isNaN(val) ? 0 : val);
              }, 0);
              const vrSelectedTotalPrice = vrSelectedItems.reduce((acc, r) => {
                const origQ = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                const customQ = vrNewQtyMap[r.id];
                const effQ = (customQ !== undefined && customQ !== null && customQ !== "") ? parseInt(customQ, 10) : origQ;
                const origP = parseFloat(r.priceRmb || 0);
                const customP = vrNewPriceMap[r.id];
                const effP = (customP !== undefined && customP !== null && customP !== "") ? parseFloat(customP) : origP;
                const total = effP > 0 ? effP * effQ : parseFloat(r.totalRmb || 0);
                return acc + (isNaN(total) ? 0 : total);
              }, 0);
              const vrSelectedDiffCount = vrSelectedItems.filter(r => {
                const origQ = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                const customQ = vrNewQtyMap[r.id];
                const hasQ = customQ !== undefined && customQ !== null && customQ !== "";
                const effQ = hasQ ? parseInt(customQ, 10) : origQ;

                const origP = parseFloat(r.priceRmb || 0);
                const customP = vrNewPriceMap[r.id];
                const hasP = customP !== undefined && customP !== null && customP !== "";
                const effP = hasP ? parseFloat(customP) : origP;

                return (hasQ && effQ !== origQ) || (hasP && Math.abs(effP - origP) > 0.0001);
              }).length;
              const vrCurrency = vrSelectedItems[0]?.currency || "RMB";

              return vrItems.length === 0 ? (
                <div className="glass-panel" style={{ padding: "40px", textAlign: "center", color: "var(--text-muted)" }}>
                  <CheckCircle2 size={32} style={{ color: "var(--success)", marginBottom: "10px", display: "inline" }} /><br />
                  All priced orders have been marked as Vendor Ready.
                </div>
              ) : (
                <div className="glass-panel" style={{ padding: "16px" }}>
                  {vrSelectedCount > 0 && (
                    <div 
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "14px",
                        background: "var(--primary-glow, rgba(56, 189, 248, 0.12))",
                        border: "1px solid var(--primary, #0284c7)",
                        borderRadius: "10px",
                        padding: "10px 18px",
                        marginBottom: "16px",
                        flexWrap: "wrap",
                        boxShadow: "0 2px 8px rgba(0, 0, 0, 0.06)"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 800, color: "var(--primary, #0284c7)", display: "flex", alignItems: "center", gap: "6px", fontSize: "0.95rem" }}>
                          <CheckSquare size={17} /> {vrSelectedCount} Item{vrSelectedCount !== 1 ? "s" : ""} Selected
                        </span>
                        <span style={{ color: "var(--border-glass, #cbd5e1)", opacity: 0.6 }}>|</span>
                        <span style={{ fontSize: "0.9rem", color: "var(--text-main)" }}>
                          Total Qty: <strong style={{ fontWeight: 800, fontSize: "1.02rem" }}>{vrSelectedOrigQty.toLocaleString()} Pcs</strong>
                        </span>
                        <span style={{ color: "var(--border-glass, #cbd5e1)", opacity: 0.6 }}>|</span>
                        <span style={{ fontSize: "0.9rem", color: "var(--primary, #0284c7)" }}>
                          Total New Qty: <strong style={{ fontWeight: 800, fontSize: "1.05rem" }}>{vrSelectedNewQty.toLocaleString()} Pcs</strong>
                        </span>
                        {vrSelectedOrigQty !== vrSelectedNewQty && (
                          <button
                            type="button"
                            onClick={() => setVrSortDiffTop(prev => !prev)}
                            className="badge badge-warning"
                            style={{
                              fontSize: "0.75rem",
                              padding: "4px 10px",
                              cursor: "pointer",
                              border: vrSortDiffTop ? "2px solid #0284c7" : "1px solid rgba(245,158,11,0.4)",
                              boxShadow: vrSortDiffTop ? "0 0 10px rgba(56, 189, 248, 0.5)" : "none",
                              background: vrSortDiffTop ? "rgba(56, 189, 248, 0.25)" : undefined,
                              color: vrSortDiffTop ? "#0284c7" : undefined,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              fontWeight: 700,
                              transition: "all 0.15s ease"
                            }}
                            title={vrSortDiffTop ? "Click to restore normal sorting" : "Click to show difference item(s) on top"}
                          >
                            <span>
                              {vrSelectedNewQty < vrSelectedOrigQty
                                ? `${(vrSelectedOrigQty - vrSelectedNewQty).toLocaleString()} Pcs less`
                                : `+${(vrSelectedNewQty - vrSelectedOrigQty).toLocaleString()} Pcs`}
                            </span>
                            {vrSortDiffTop && <span style={{ fontSize: "0.7rem", fontWeight: 800 }}>↑ (On Top)</span>}
                          </button>
                        )}
                        {vrSelectedDiffCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setVrSortDiffTop(prev => !prev)}
                            className="badge badge-warning"
                            style={{
                              fontSize: "0.78rem",
                              padding: "4px 10px",
                              cursor: "pointer",
                              border: vrSortDiffTop ? "2px solid #0284c7" : "1px solid rgba(245,158,11,0.4)",
                              boxShadow: vrSortDiffTop ? "0 0 10px rgba(56, 189, 248, 0.5)" : "none",
                              background: vrSortDiffTop ? "rgba(56, 189, 248, 0.25)" : undefined,
                              color: vrSortDiffTop ? "#0284c7" : undefined,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              fontWeight: 700,
                              transition: "all 0.15s ease"
                            }}
                            title={vrSortDiffTop ? "Click to restore normal sorting" : "Click to show difference item(s) on top"}
                          >
                            <span>⚠️ {vrSelectedDiffCount} item{vrSelectedDiffCount !== 1 ? "s" : ""} with differences</span>
                            {vrSortDiffTop ? (
                              <span style={{ fontSize: "0.7rem", fontWeight: 800 }}>↑ (On Top)</span>
                            ) : (
                              <span style={{ fontSize: "0.7rem", opacity: 0.8 }}>(Click to show on top)</span>
                            )}
                          </button>
                        )}
                        <span style={{ color: "var(--border-glass, #cbd5e1)", opacity: 0.6 }}>|</span>
                        <span style={{ fontSize: "0.9rem", color: "var(--text-main)" }}>
                          Total Price: <strong style={{ fontWeight: 800, fontSize: "1.02rem" }}>{getCurrencySymbol(vrCurrency)}{Number(vrSelectedTotalPrice.toFixed(2)).toLocaleString()}</strong>
                        </span>
                      </div>
                      <div style={{ display: "inline-flex", gap: "8px", alignItems: "center" }}>
                        <button
                          type="button"
                          onClick={() => {
                            const selectedItems = myRequests.filter(r => vrChecked.includes(r.id));
                            if (selectedItems.length === 1) {
                              setEddModalConfig({ isOpen: true, type: "vendor", item: selectedItems[0] });
                            } else if (selectedItems.length > 1) {
                              setEddModalConfig({ isOpen: true, type: "vendor", items: selectedItems });
                            }
                          }}
                          className="btn btn-secondary btn-sm"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            fontWeight: 600,
                            fontSize: "0.78rem",
                            padding: "4px 10px",
                            background: "rgba(56, 189, 248, 0.15)",
                            borderColor: "#38bdf8",
                            color: "#38bdf8"
                          }}
                          title="Add or update Vendor EDD in bulk for selected orders"
                        >
                          <Calendar size={13} /> Update Vendor EDD ({vrSelectedCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setVrChecked([])}
                          className="btn btn-secondary btn-sm"
                          style={{ fontSize: "0.75rem", padding: "3px 8px", opacity: 0.85 }}
                        >
                          Deselect All
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              const selectedReqs = vrItems.filter(r => vrChecked.includes(r.id));
                              setAdminDeleteConfirm({
                                title: `Delete Selected Orders (${vrChecked.length})`,
                                description: `Permanently delete ${vrChecked.length} selected vendor ready order(s). This action cannot be undone.`,
                                requestIds: vrChecked,
                                targets: selectedReqs
                              });
                            }}
                            className="btn btn-danger btn-sm"
                            style={{ fontSize: "0.75rem", padding: "3px 10px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                            title="Permanently delete all selected orders at once"
                          >
                            <Trash2 size={12} /> Delete Selected ({vrChecked.length})
                          </button>
                        )}
                        {isAdmin && onBatchUndoPricing && (
                          <button
                            type="button"
                            onClick={() => {
                              const count = vrChecked.length;
                              if (window.confirm(`⚠️ Reset ${count} vendor ready order(s) back to Step 1 (Unpriced)?\n\nThis will remove vendor, price, EDD, and ready status.`)) {
                                onBatchUndoPricing(vrChecked);
                                setVrChecked([]);
                              }
                            }}
                            className="btn btn-sm"
                            style={{
                              fontSize: "0.75rem",
                              padding: "3px 10px",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              background: "rgba(245, 158, 11, 0.2)",
                              border: "1px solid rgba(245, 158, 11, 0.45)",
                              color: "#fbbf24"
                            }}
                            title="Admin Bulk Undo: Reset selected vendor ready orders back to Step 1"
                          >
                            <RotateCcw size={12} /> Reset to Step 1 ({vrChecked.length})
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="table-container">
                    <table className="custom-table">
                      <thead>
                        <tr>
                          <th style={{ width: "40px" }}>
                            <input type="checkbox" className="checkbox-input"
                              checked={allChecked}
                              onChange={e => setVrChecked(e.target.checked ? vrItems.map(r => r.id) : [])}
                            />
                          </th>
                          <RenderStep2SortHeader colKey="model" title="Item / Model" />
                          <RenderStep2SortHeader colKey="vendorOrderQuantity" title="Qty" getValue={r => Number(r.vendorOrderQuantity || r.orderQuantity)} />
                          <th style={{ color: "#38bdf8", minWidth: "125px" }}>New Qty</th>
                          <RenderStep2SortHeader colKey="priceRmb" title="Unit Price" getValue={r => Number(r.priceRmb || 0)} />
                          <th style={{ color: "#38bdf8", minWidth: "125px" }}>New Price</th>
                          <RenderStep2SortHeader colKey="vendorId" title="Vendor" getValue={r => vendors.find(v => v.id === r.vendorId)?.name || ""} />
                          <RenderStep2SortHeader colKey="orderDate" title="Order Date" />
                          <RenderStep2SortHeader colKey="vendorEdd" title="EDD" />
                          <RenderStep2SortHeader colKey="pricedAt" title="Priced At" getValue={r => r.pricedAt ? r.pricedAt.split("T")[0] : ""} />
                          <RenderStep2SortHeader colKey="vendorEdd" title="EDD Status" getValue={r => r.vendorEdd ? (vrDate && r.vendorEdd && vrDate > r.vendorEdd ? "Late vs EDD" : "On Time") : "No EDD set"} />
                          {isAdmin && <th style={{ width: "60px", textAlign: "center" }}>Delete</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {(() => {
                          const itemsToRender = [...vrItems].sort((a, b) => {
                            if (!vrSortDiffTop) return 0;
                            const getDiffScore = (r) => {
                              const isChecked = vrChecked.includes(r.id);
                              const origQty = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                              const customNewQty = vrNewQtyMap[r.id];
                              const hasNewQty = customNewQty !== undefined && customNewQty !== null && customNewQty !== "";
                              const effectiveQty = hasNewQty ? parseInt(customNewQty, 10) : origQty;

                              const origPrice = parseFloat(r.priceRmb || 0);
                              const customNewPrice = vrNewPriceMap[r.id];
                              const hasNewPrice = customNewPrice !== undefined && customNewPrice !== null && customNewPrice !== "";
                              const effectivePrice = hasNewPrice ? parseFloat(customNewPrice) : origPrice;

                              const isQtyDiff = hasNewQty && effectiveQty !== origQty;
                              const isPriceDiff = hasNewPrice && Math.abs(effectivePrice - origPrice) > 0.0001;
                              const hasDiff = isQtyDiff || isPriceDiff;

                              if (isChecked && hasDiff) return 3;
                              if (hasDiff) return 2;
                              if (isChecked) return 1;
                              return 0;
                            };
                            return getDiffScore(b) - getDiffScore(a);
                          });

                          return itemsToRender.map(r => {
                          const vName = resolveItemVendorName(r, vendors, requests, cargos);
                          const isLate = vrDate && r.vendorEdd && vrDate > r.vendorEdd;
                          const isChecked = vrChecked.includes(r.id);
                          const origQty = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
                          const customNewQty = vrNewQtyMap[r.id];
                          const hasNewQty = customNewQty !== undefined && customNewQty !== null && customNewQty !== "";
                          const effectiveQty = hasNewQty ? parseInt(customNewQty, 10) : origQty;

                          const origPrice = parseFloat(r.priceRmb || 0);
                          const customNewPrice = vrNewPriceMap[r.id];
                          const hasNewPrice = customNewPrice !== undefined && customNewPrice !== null && customNewPrice !== "";
                          const effectivePrice = hasNewPrice ? parseFloat(customNewPrice) : origPrice;

                          const isQtyDiff = hasNewQty && effectiveQty !== origQty;
                          const isPriceDiff = hasNewPrice && Math.abs(effectivePrice - origPrice) > 0.0001;
                          const isDiff = isChecked && (isQtyDiff || isPriceDiff);

                          return (
                            <tr key={r.id} className={`${isChecked ? "planner-row-selected" : ""} ${isDiff ? "planner-row-diff-highlight" : ""}`}>
                              <td>
                                <input type="checkbox" className="checkbox-input"
                                  checked={isChecked}
                                  onChange={e => setVrChecked(prev => e.target.checked ? [...prev, r.id] : prev.filter(id => id !== r.id))}
                                />
                              </td>
                              <td style={{ fontWeight: 600 }}>
                                <button 
                                  type="button"
                                  onClick={() => setEditingRequest(r)}
                                  style={{
                                    background: "none",
                                    border: "none",
                                    color: "#38bdf8",
                                    cursor: "pointer",
                                    fontWeight: 700,
                                    textAlign: "left",
                                    padding: 0,
                                    textDecoration: "underline",
                                    fontSize: "inherit"
                                  }}
                                  title="Click to edit all order details for this item"
                                >
                                  {r.model}
                                </button>
                              </td>
                              <td>
                                <div><strong>{r.vendorOrderQuantity || r.orderQuantity}</strong> Pcs</div>
                                {r.vendorOrderQuantity && r.vendorOrderQuantity !== r.orderQuantity ? (
                                  <span style={{ fontSize: "0.72rem", color: "#38bdf8", display: "block" }}>
                                    (Req: {r.orderQuantity} Pcs)
                                  </span>
                                ) : null}
                              </td>

                              {/* New Qty */}
                              <td>
                                <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                    <input 
                                      type="number"
                                      min="1"
                                      className="form-control"
                                      style={{
                                        width: "85px",
                                        padding: "4px 8px",
                                        fontSize: "0.85rem",
                                        fontWeight: 700,
                                        textAlign: "center",
                                        borderColor: hasNewQty ? "#38bdf8" : undefined,
                                        background: hasNewQty ? "rgba(56, 189, 248, 0.1)" : undefined,
                                        color: hasNewQty ? "#38bdf8" : undefined
                                      }}
                                      value={vrNewQtyMap[r.id] ?? ""}
                                      placeholder={String(origQty)}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setVrNewQtyMap(prev => {
                                          const next = { ...prev };
                                          if (val === "") {
                                            delete next[r.id];
                                          } else {
                                            const num = parseInt(val, 10);
                                            if (!isNaN(num)) {
                                              next[r.id] = num;
                                            }
                                          }
                                          return next;
                                        });
                                        if (val !== "" && !vrChecked.includes(r.id)) {
                                          setVrChecked(prev => [...prev, r.id]);
                                        }
                                      }}
                                    />
                                    <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>Pcs</span>
                                  </div>
                                  {hasNewQty && effectiveQty !== origQty && (
                                    <span style={{ fontSize: "0.68rem", color: "#fbbf24", whiteSpace: "nowrap" }}>
                                      {effectiveQty < origQty ? `${origQty - effectiveQty} Pcs less` : `+${effectiveQty - origQty} Pcs`}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Unit Price */}
                              <td>
                                <div><strong>{getCurrencySymbol(r.currency)}{Number(origPrice.toFixed(2)).toLocaleString()}</strong></div>
                              </td>

                              {/* New Price */}
                              <td>
                                <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                    <input 
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      className="form-control"
                                      style={{
                                        width: "85px",
                                        padding: "4px 8px",
                                        fontSize: "0.85rem",
                                        fontWeight: 700,
                                        textAlign: "center",
                                        borderColor: hasNewPrice ? "#38bdf8" : undefined,
                                        background: hasNewPrice ? "rgba(56, 189, 248, 0.1)" : undefined,
                                        color: hasNewPrice ? "#38bdf8" : undefined
                                      }}
                                      value={vrNewPriceMap[r.id] ?? ""}
                                      placeholder={origPrice > 0 ? String(origPrice) : "0.00"}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setVrNewPriceMap(prev => {
                                          const next = { ...prev };
                                          if (val === "") {
                                            delete next[r.id];
                                          } else {
                                            const num = parseFloat(val);
                                            if (!isNaN(num)) next[r.id] = num;
                                          }
                                          return next;
                                        });
                                        if (val !== "" && !vrChecked.includes(r.id)) {
                                          setVrChecked(prev => [...prev, r.id]);
                                        }
                                      }}
                                    />
                                    <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>{getCurrencySymbol(r.currency || "RMB")}</span>
                                  </div>
                                  {hasNewPrice && Math.abs(effectivePrice - origPrice) > 0.0001 && (
                                    <span style={{ fontSize: "0.68rem", color: "#fbbf24", whiteSpace: "nowrap" }}>
                                      {effectivePrice < origPrice ? `-${(origPrice - effectivePrice).toFixed(2)} less` : `+${(effectivePrice - origPrice).toFixed(2)}`}
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td>{vName}</td>
                              <td>{r.orderDate}</td>
                              <td>
                                <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                                  <span>{r.vendorEdd || "—"}</span>
                                  <button
                                    type="button"
                                    onClick={() => setEddModalConfig({ isOpen: true, type: "vendor", item: r })}
                                    className="btn btn-secondary btn-sm"
                                    style={{ padding: "1px 6px", height: "24px", fontSize: "0.72rem", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                    title="Add/Update Vendor EDD with Revision History"
                                  >
                                    <Clock size={11} /> +EDD
                                    {(() => {
                                      const hist = Array.isArray(r.vendorEddHistory) ? r.vendorEddHistory : (typeof r.vendorEddHistory === "string" ? JSON.parse(r.vendorEddHistory || "[]") : []);
                                      return hist.length > 0 ? (
                                        <span style={{ fontSize: "0.68rem", color: "#f87171", fontWeight: "bold" }}>({hist.length})</span>
                                      ) : null;
                                    })()}
                                  </button>
                                </div>
                              </td>
                              <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{r.pricedAt ? r.pricedAt.split("T")[0] : "—"}</td>
                              <td>
                                {r.vendorEdd ? (
                                  isLate
                                    ? <span style={{ color: "var(--danger)", fontWeight: 600, fontSize: "0.8rem" }}>⚠ Late vs EDD</span>
                                    : <span style={{ color: "var(--success)", fontSize: "0.8rem" }}>✓ On Time</span>
                                ) : <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>No EDD set</span>}
                              </td>
                              {isAdmin && (
                                <td style={{ textAlign: "center" }}>
                                  <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                                    {onUndoPricing && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (window.confirm(`Reset "${r.model}" back to Step 1 (Unpriced)? This will remove vendor and pricing.`)) {
                                            onUndoPricing(r.id);
                                          }
                                        }}
                                        className="btn btn-sm"
                                        style={{ padding: "3px 6px", background: "rgba(245, 158, 11, 0.2)", border: "1px solid rgba(245, 158, 11, 0.35)", color: "#fbbf24" }}
                                        title="Admin: Reset item back to Step 1 (Remove vendor & pricing)"
                                      >
                                        <RotateCcw size={12} />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setAdminDeleteConfirm({
                                        title: `Delete Complete Order: ${r.model}`,
                                        description: `Permanently delete vendor ready order #${r.id} (${r.model}, ${r.orderQuantity} Pcs, Order Date: ${r.orderDate}). This action cannot be undone.`,
                                        requestIds: [r.id],
                                        targets: [r]
                                      })}
                                      className="btn btn-danger btn-sm"
                                      style={{ padding: "3px 6px" }}
                                      title="Permanently Delete Complete Order (Admin only)"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          );
                        });
                      })()}
                      </tbody>
                      {vrSelectedCount > 0 && (
                        <tfoot>
                          <tr style={{
                            background: "var(--primary-glow, rgba(56, 189, 248, 0.12))",
                            borderTop: "2px solid var(--primary, #0284c7)",
                            fontWeight: 800
                          }}>
                            <td style={{ textAlign: "center" }}>
                              <Check size={16} style={{ color: "var(--primary, #0284c7)" }} />
                            </td>
                            <td style={{ color: "var(--primary, #0284c7)", fontWeight: 800 }}>
                              Total Selected ({vrSelectedCount} item{vrSelectedCount !== 1 ? "s" : ""})
                            </td>
                            <td>
                              <strong style={{ fontSize: "0.95rem" }}>{vrSelectedOrigQty.toLocaleString()} Pcs</strong>
                            </td>
                            <td style={{ color: "var(--primary, #0284c7)" }}>
                              <strong style={{ fontSize: "1.02rem" }}>{vrSelectedNewQty.toLocaleString()} Pcs</strong>
                              {vrSelectedOrigQty !== vrSelectedNewQty && (
                                <span style={{ fontSize: "0.72rem", color: "#fbbf24", display: "block", fontWeight: 600 }}>
                                  {vrSelectedNewQty < vrSelectedOrigQty
                                    ? `${(vrSelectedOrigQty - vrSelectedNewQty).toLocaleString()} Pcs less`
                                    : `+${(vrSelectedNewQty - vrSelectedOrigQty).toLocaleString()} Pcs`}
                                </span>
                              )}
                            </td>
                            <td colSpan="2"></td>
                            <td colSpan={isAdmin ? "6" : "5"}></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* Already-ready items awaiting cargo */}
            {(() => {
              const readyDone = myRequests.filter(r => r.priceRmb && r.vendorReadyDate && !r.cargoId && r.status !== "Cancelled" &&
                (vrFilter === "" || r.vendorId === vrFilter));
              return readyDone.length > 0 ? (
                <div style={{ marginTop: "24px" }}>
                  <h4 style={{ fontSize: "0.95rem", color: "var(--text-muted)", marginBottom: "10px" }}>✓ Already Marked Ready — Awaiting Cargo Assignment ({readyDone.length})</h4>
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    {readyDone.map(r => {
                      const vName = resolveItemVendorName(r, vendors, requests, cargos);
                      const isLate = r.vendorEdd && r.vendorReadyDate > r.vendorEdd;
                      return (
                        <div key={r.id} className="glass-panel" style={{ padding: "10px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", opacity: 0.85 }}>
                          <div style={{ fontSize: "0.87rem" }}>
                            <strong>{r.model}</strong> — {vName} — Qty: <strong>{r.vendorOrderQuantity || r.orderQuantity}</strong> Pcs
                            {r.vendorOrderQuantity && r.vendorOrderQuantity !== r.orderQuantity && (
                              <span style={{ fontSize: "0.74rem", color: "#38bdf8", marginLeft: "6px" }}>(Req: {r.orderQuantity} Pcs)</span>
                            )}
                          </div>
                          <div style={{ display: "flex", gap: "12px", alignItems: "center", fontSize: "0.82rem" }}>
                            <span style={{ color: "var(--success)" }}>Ready: {r.vendorReadyDate}</span>
                            {isLate && <span style={{ color: "var(--danger)" }}>⚠ Late ({Math.ceil((new Date(r.vendorReadyDate)-new Date(r.vendorEdd))/(1000*60*60*24))} days)</span>}
                            <button onClick={() => onUpdateRequest({ ...r, vendorReadyDate: "" })} className="btn btn-secondary btn-sm" style={{ padding: "2px 8px", fontSize: "0.72rem" }}>Undo</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null;
            })()}
          </div>
        ))}

        {/* ==================== STEP 4: CARGO PICKUP TAB ==================== */}
        {activeTab === "cargopickup" && (isDataLoading ? renderTabLoader("Loading Step 4 Cargo Pickup Orders...", "Retrieving carrier pickup status and shipments...") : (
          <div className="card-fade-in">
            <h3 style={{ fontSize: "1.4rem", marginBottom: "6px" }}>Step 4: Cargo Pickup Confirmation</h3>
            <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: "20px" }}>
              Mark the date when the logistics carrier physically picked up order items from the vendor.
            </p>

            {/* Controls row */}
            <div style={{ display: "flex", gap: "12px", alignItems: "flex-end", flexWrap: "wrap", marginBottom: "16px" }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Filter by Vendor</label>
                <div style={{ minWidth: "200px" }}>
                  <CustomSelect
                    value={cpFilter}
                    onChange={val => {
                      setCpFilter(val || "");
                      setCpChecked([]);
                    }}
                    options={vendorSelectOptions}
                    placeholder="Type or Select Vendor..."
                    searchable={true}
                    clearable={true}
                    size="md"
                  />
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Pickup Date</label>
                <input type="date" className="form-control" value={cpDate} onChange={e => setCpDate(e.target.value)} style={{ minWidth: "160px" }} />
              </div>
              <button
                disabled={cpChecked.length === 0 || !cpDate}
                onClick={() => {
                  cpChecked.forEach(id => {
                    const r = myRequests.find(x => x.id === id);
                    if (r) onUpdateRequest({ ...r, cargoPickupDate: cpDate });
                  });
                  setCpChecked([]);
                }}
                className="btn btn-success"
                style={{ alignSelf: "flex-end" }}
              >
                <Truck size={15} /> Mark {cpChecked.length || ""} Selected as Picked Up
              </button>
            </div>

            {cpToast && (
              <div className="alert-strip alert-success" style={{ marginBottom: "12px", display: "flex", alignItems: "center", gap: "8px" }}>
                <CheckCircle2 size={16} /> {cpToast}
              </div>
            )}

            {/* Table */}
            {(() => {
              const allCpChecked = cpItems.length > 0 && cpChecked.length === cpItems.length;
              return cpItems.length === 0 ? (
                <div className="glass-panel" style={{ padding: "40px", textAlign: "center", color: "var(--text-muted)" }}>
                  <CheckCircle2 size={32} style={{ color: "var(--success)", marginBottom: "10px", display: "inline" }} /><br />
                  All cargo-assigned items have been marked as picked up.
                </div>
              ) : (
                <div className="glass-panel" style={{ padding: "4px" }}>
                  <div className="table-container">
                    <table className="custom-table">
                      <thead>
                        <tr>
                          <th style={{ width: "40px" }}>
                            <input type="checkbox" className="checkbox-input"
                              checked={allCpChecked}
                              onChange={e => setCpChecked(e.target.checked ? cpItems.map(r => r.id) : [])}
                            />
                          </th>
                          <RenderStep4SortHeader colKey="model" title="Item / Model" />
                          <RenderStep4SortHeader colKey="vendorOrderQuantity" title="Qty" getValue={r => Number(r.vendorOrderQuantity || r.orderQuantity)} />
                          <RenderStep4SortHeader colKey="vendorId" title="Vendor" getValue={r => resolveItemVendorName(r, vendors, requests, cargos)} />
                          <RenderStep4SortHeader colKey="cargoId" title="Cargo" />
                          <RenderStep4SortHeader colKey="vendorReadyDate" title="Vendor Ready" />
                          <RenderStep4SortHeader colKey="cargoAssignedAt" title="Cargo Assigned" getValue={r => r.cargoAssignedAt ? r.cargoAssignedAt.split("T")[0] : ""} />
                        </tr>
                      </thead>
                      <tbody>
                        {cpItems.map(r => {
                          const vName = resolveItemVendorName(r, vendors, requests, cargos);
                          return (
                            <tr key={r.id} className={cpChecked.includes(r.id) ? "planner-row-selected" : ""}>
                              <td>
                                <input type="checkbox" className="checkbox-input"
                                  checked={cpChecked.includes(r.id)}
                                  onChange={e => setCpChecked(prev => e.target.checked ? [...prev, r.id] : prev.filter(id => id !== r.id))}
                                />
                              </td>
                              <td style={{ fontWeight: 600 }}>
                                <button 
                                  type="button"
                                  onClick={() => setEditingRequest(r)}
                                  style={{
                                    background: "none",
                                    border: "none",
                                    color: "#38bdf8",
                                    cursor: "pointer",
                                    fontWeight: 700,
                                    textAlign: "left",
                                    padding: 0,
                                    textDecoration: "underline",
                                    fontSize: "inherit"
                                  }}
                                  title="Click to edit all order details for this item"
                                >
                                  {r.model}
                                </button>
                              </td>
                              <td>
                                <div><strong>{r.vendorOrderQuantity || r.orderQuantity}</strong> Pcs</div>
                                {r.vendorOrderQuantity && r.vendorOrderQuantity !== r.orderQuantity ? (
                                  <span style={{ fontSize: "0.72rem", color: "#38bdf8", display: "block" }}>
                                    (Req: {r.orderQuantity} Pcs)
                                  </span>
                                ) : null}
                                {r.cargoPickedQty ? (
                                  <span style={{ fontSize: "0.7rem", color: "#fbbf24", display: "block" }}>
                                    Picked: {r.cargoPickedQty} Pcs
                                  </span>
                                ) : null}
                                {calculateItemCartons(r) ? (
                                  <span style={{ fontSize: "0.74rem", color: "var(--warning, #f59e0b)", display: "block", fontWeight: 700, marginTop: "2px" }}>
                                    📦 {calculateItemCartons(r)} ctns ({r.itemsPerCarton || "—"} pcs/ctn)
                                  </span>
                                ) : null}
                              </td>
                              <td>{vName}</td>
                              <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                                <div
                                  onClick={() => {
                                    const cg = allAvailableCargos.find(c => isCargoMatch(r.cargoId, c)) || (cargos || []).find(c => isCargoMatch(r.cargoId, c));
                                    if (cg) setEditingCargo(cg);
                                  }}
                                  style={{ cursor: "pointer", color: "var(--primary, #38bdf8)", fontWeight: 700, textDecoration: "underline" }}
                                  title={`Click to view and edit details for cargo #${r.cargoId}`}
                                >
                                  {r.cargoId}
                                </div>
                                {(() => {
                                  const cg = allAvailableCargos.find(c => isCargoMatch(r.cargoId, c));
                                  const cCartons = calculateCargoTotalCartons(cg, requests);
                                  return cCartons > 0 ? (
                                    <span style={{ fontSize: "0.72rem", color: "#f59e0b", fontWeight: 700, display: "block", marginTop: "2px" }}>
                                      📦 {cCartons} ctns
                                    </span>
                                  ) : null;
                                })()}
                              </td>
                              <td style={{ color: "var(--success)", fontSize: "0.8rem" }}>{r.vendorReadyDate || "—"}</td>
                              <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                                {r.cargoAssignedAt ? r.cargoAssignedAt.split("T")[0] : "—"}
                                {r.cargoAssignedByName && r.cargoAssignedBy !== r.purchaserId && (
                                  <div style={{ marginTop: "4px" }}>
                                    <span className="badge" style={{ fontSize: "0.68rem", background: "rgba(56, 189, 248, 0.15)", color: "#38bdf8", border: "1px solid rgba(56, 189, 248, 0.3)", padding: "1px 6px" }}>
                                      📦 Assigned by {r.cargoAssignedByName}
                                    </span>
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
              );
            })()}

            {/* Already picked up */}
            {(() => {
              const cpDone = myRequests.filter(r => r.cargoId && r.cargoPickupDate && r.status !== "Cancelled" &&
                (cpFilter === "" || r.vendorId === cpFilter));
              return cpDone.length > 0 ? (
                <div style={{ marginTop: "24px" }}>
                  <h4 style={{ fontSize: "0.95rem", color: "var(--text-muted)", marginBottom: "10px" }}>✓ Already Picked Up ({cpDone.length})</h4>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {cpDone.map(r => (
                      <span key={r.id} style={{ fontSize: "0.78rem", background: "rgba(16,185,129,0.1)", color: "var(--success)", border: "1px solid rgba(16,185,129,0.2)", borderRadius: "6px", padding: "4px 10px" }}>
                        {r.model} — Pickup: {r.cargoPickupDate}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null;
            })()}
          </div>
        ))}

        {/* ==================== CARGO SHIPMENTS (STEP 5) TAB ==================== */}
        {activeTab === "shipments" && (isDataLoading ? renderTabLoader("Loading Step 5 Cargo Transit Tracking...", "Retrieving active shipment cargos and warehouse receipt status...") : (
          <div className="card-fade-in">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px", flexWrap: "wrap", gap: "12px" }}>
              <div>
                <h3 style={{ fontSize: "1.4rem", margin: 0 }}>Step 5: Transit Tracking & Warehouse Receipting</h3>
                <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "4px" }}>
                  Track active cargo movements, review carrier details, and process warehouse receipts.
                </div>
              </div>

              {/* Status Segment / Filter Pills */}
              <div style={{ display: "inline-flex", background: "rgba(255, 255, 255, 0.04)", padding: "4px", borderRadius: "10px", border: "1px solid var(--border-glass)", gap: "4px" }}>
                <button
                  type="button"
                  onClick={() => setShipmentStatusFilter("in_transit")}
                  className={`btn btn-sm ${shipmentStatusFilter === "in_transit" ? "btn-primary" : "btn-secondary"}`}
                  style={{
                    borderRadius: "7px",
                    padding: "6px 14px",
                    fontWeight: shipmentStatusFilter === "in_transit" ? 700 : 500,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px"
                  }}
                >
                  <Truck size={14} /> In Transit ({step5InTransitCount})
                </button>
                <button
                  type="button"
                  onClick={() => setShipmentStatusFilter("received")}
                  className={`btn btn-sm ${shipmentStatusFilter === "received" ? "btn-primary" : "btn-secondary"}`}
                  style={{
                    borderRadius: "7px",
                    padding: "6px 14px",
                    fontWeight: shipmentStatusFilter === "received" ? 700 : 500,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px"
                  }}
                >
                  <CheckCircle2 size={14} /> Received ({step5ReceivedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setShipmentStatusFilter("all")}
                  className={`btn btn-sm ${shipmentStatusFilter === "all" ? "btn-primary" : "btn-secondary"}`}
                  style={{
                    borderRadius: "7px",
                    padding: "6px 14px",
                    fontWeight: shipmentStatusFilter === "all" ? 700 : 500,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px"
                  }}
                >
                  All Shipments ({myCargos.length})
                </button>
              </div>
            </div>

            {/* Filter Toolbar: Vendor, Cargo Name / Search, Reset */}
            <div className="glass-panel" style={{ padding: "16px 20px", marginBottom: "20px" }}>
              <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", alignItems: "flex-end" }}>
                {/* Vendor Filter */}
                <div className="form-group" style={{ minWidth: "260px", marginBottom: 0, flex: "1 1 280px" }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: "0.85rem", display: "flex", alignItems: "center", gap: "6px" }}>
                    <Building2 size={14} style={{ color: "var(--primary)" }} /> Filter by Vendor
                  </label>
                  <select
                    className="form-control"
                    value={shipmentVendorFilter}
                    onChange={e => setShipmentVendorFilter(e.target.value)}
                    style={{ fontWeight: 600, borderColor: shipmentVendorFilter !== "all" ? "var(--primary)" : undefined }}
                  >
                    <option value="all">🏢 All Vendors ({step5VendorOptions.length})</option>
                    {step5VendorOptions.map(opt => (
                      <option key={opt.id} value={opt.id}>
                        {opt.name} ({opt.count} {opt.count === 1 ? "shipment" : "shipments"})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Cargo Name / Code Search */}
                <div className="form-group" style={{ minWidth: "260px", marginBottom: 0, flex: "1 1 280px", position: "relative" }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: "0.85rem", display: "flex", alignItems: "center", gap: "6px" }}>
                    <Search size={14} style={{ color: "var(--primary)" }} /> Filter by Cargo Name / Code
                  </label>
                  <div style={{ position: "relative" }}>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Search cargo name, code, detail, or item..."
                      value={shipmentCargoSearch}
                      onChange={e => setShipmentCargoSearch(e.target.value)}
                      style={{ paddingRight: shipmentCargoSearch ? "32px" : "12px", borderColor: shipmentCargoSearch ? "var(--primary)" : undefined }}
                    />
                    {shipmentCargoSearch && (
                      <button
                        type="button"
                        onClick={() => setShipmentCargoSearch("")}
                        style={{
                          position: "absolute",
                          right: "8px",
                          top: "50%",
                          transform: "translateY(-50%)",
                          background: "none",
                          border: "none",
                          color: "var(--text-muted)",
                          cursor: "pointer",
                          padding: "2px"
                        }}
                        title="Clear search"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Reset Filters button */}
                {(shipmentVendorFilter !== "all" || shipmentCargoSearch || shipmentStatusFilter !== "in_transit") && (
                  <button
                    type="button"
                    onClick={() => {
                      setShipmentStatusFilter("in_transit");
                      setShipmentVendorFilter("all");
                      setShipmentCargoSearch("");
                    }}
                    className="btn btn-secondary btn-sm"
                    style={{ height: "38px", display: "inline-flex", alignItems: "center", gap: "6px", alignSelf: "flex-end" }}
                  >
                    <RotateCcw size={13} /> Reset Filters
                  </button>
                )}
              </div>

              {/* Summary Stats Row */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "14px", paddingTop: "12px", borderTop: "1px solid var(--border-glass)", flexWrap: "wrap", gap: "10px", fontSize: "0.83rem", color: "var(--text-muted)" }}>
                <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", alignItems: "center" }}>
                  <span>Showing: <strong style={{ color: "var(--text-main)" }}>{filteredStep5Cargos.length}</strong> Cargo Orders</span>
                  <span>|</span>
                  <span>Total Order Qty: <strong style={{ color: "var(--primary, #38bdf8)" }}>{step5FilteredMetrics.totalPieces.toLocaleString()} Pcs</strong></span>
                  <span>|</span>
                  <span>Total Cartons: <strong style={{ color: "var(--warning, #f59e0b)" }}>📦 {step5FilteredMetrics.totalCartons} Cartons</strong></span>
                  {step5FilteredMetrics.totalCost > 0 && (
                    <>
                      <span>|</span>
                      <span>Total Cargo Cost: <strong style={{ color: "var(--text-main)" }}>₹{Number(step5FilteredMetrics.totalCost).toLocaleString()}</strong></span>
                    </>
                  )}
                </div>

                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontStyle: "italic" }}>
                  Filter status: <strong style={{ color: "var(--primary)" }}>{shipmentStatusFilter === "in_transit" ? "In Transit (Default)" : shipmentStatusFilter === "received" ? "Received Orders" : "All Shipments"}</strong>
                </div>
              </div>
            </div>

            {/* List of Shipments */}
            {filteredStep5Cargos.length === 0 ? (
              <div className="glass-panel" style={{ padding: "40px", textAlign: "center", color: "var(--text-muted)" }}>
                {myCargos.length === 0 ? (
                  "No cargo shipments registered yet. Go to the Cargo Planner to combine requests."
                ) : (
                  <div>
                    <p style={{ margin: "0 0 12px 0", fontSize: "1rem" }}>
                      No {shipmentStatusFilter === "in_transit" ? "in-transit" : shipmentStatusFilter === "received" ? "received" : ""} cargo shipments match the selected filters.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setShipmentStatusFilter("in_transit");
                        setShipmentVendorFilter("all");
                        setShipmentCargoSearch("");
                      }}
                      className="btn btn-secondary btn-sm"
                      style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                    >
                      <RotateCcw size={13} /> Reset Filters
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                {filteredStep5Cargos.map(cargo => {
                  const vName = resolveCargoVendorName(cargo, vendors, requests);
                  // Isolate items: only show items belonging to this purchaser if not admin
                  const cargoItems = hasFullPurchaseAccess
                    ? requests.filter(r => isCargoMatch(r.cargoId, cargo) && r.status !== "Cancelled")
                    : requests.filter(r => isCargoMatch(r.cargoId, cargo) && isRequestForUser(r, currentUser, purchasers) && r.status !== "Cancelled");
                  
                  if (cargoItems.length === 0) return null;

                  const cargoName = cargoCompanies.find(cc => cc.id === cargo.cargoCompanyId)?.name || cargo.cargoDetail || cargo.cargoCompanyName || "—";
                  const cargoTotalQuantity = cargoItems.reduce((acc, r) => acc + (Number(r.vendorOrderQuantity || r.orderQuantity) || 0), 0);
                  const isReceived = cargo.isMaterialRec === "Yes";
                  
                  return (
                    <div 
                      key={cargo.id} 
                      id={`step5-cargo-${cargo.id}`} 
                      className="glass-panel" 
                      style={{ 
                        padding: "24px",
                        transition: "all 0.4s ease"
                      }}
                    >
                      
                      {/* Cargo Header Info */}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "1px solid var(--border-glass)", paddingBottom: "16px", marginBottom: "16px", flexWrap: "wrap", gap: "10px" }}>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                            <h4 style={{ fontSize: "1.2rem", fontWeight: 700, margin: 0 }}>
                              Cargo Code:{" "}
                              <button
                                type="button"
                                onClick={() => setEditingCargo(cargo)}
                                style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 700, color: "var(--primary, #38bdf8)", cursor: "pointer", textDecoration: "underline" }}
                                title="Click to view and edit cargo details"
                              >
                                {cargo.id}
                              </button>
                            </h4>
                            <span className={`badge ${isReceived ? "badge-received" : "badge-cargo"}`}>
                              {isReceived ? "✓ Received" : "In Transit"}
                            </span>
                            <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--primary, #38bdf8)", background: "rgba(56, 189, 248, 0.12)", padding: "2px 10px", borderRadius: "6px", border: "1px solid rgba(56, 189, 248, 0.25)" }}>
                              📦 Qty: {cargoTotalQuantity.toLocaleString()} Pcs ({cargoItems.length} items)
                            </span>
                          </div>
                          <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "6px", display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                            <span>Vendor: <strong style={{ color: "var(--text-main)" }}>{vName}</strong></span>
                            <span>|</span>
                            <span>Transport Mode: <strong>{cargo.modeOfTransport}</strong></span>
                            <span>|</span>
                            <span>Cargo Name / Company:{" "}
                              <button
                                type="button"
                                onClick={() => setEditingCargo(cargo)}
                                style={{ background: "none", border: "none", padding: 0, font: "inherit", cursor: "pointer" }}
                                title="Click to view and edit cargo details"
                              >
                                <strong style={{ color: "var(--primary, #38bdf8)", textDecoration: "underline" }}>{cargoName}</strong>
                              </button>
                            </span>
                            {cargo.createdByName && (
                              <>
                                <span>|</span>
                                <span>Assigned By: <strong style={{ color: "var(--text-main)" }}>{cargo.createdByName}</strong></span>
                              </>
                            )}
                            {cargo.receivedByName && (
                              <>
                                <span>|</span>
                                <span>Received By: <strong style={{ color: "var(--success)" }}>{cargo.receivedByName}</strong></span>
                              </>
                            )}
                            {isReceived && (cargo.receivedDate || cargo.actualReceivedDate) && (
                              <>
                                <span>|</span>
                                <span>Received Date: <strong style={{ color: "var(--success)" }}>{cargo.receivedDate || cargo.actualReceivedDate}</strong></span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Quick actions for cargo */}
                        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                          {!isReceived ? (
                            <button 
                              onClick={() => setReceivingCargo(cargo)}
                              className="btn btn-success btn-sm"
                            >
                              <Check size={14} /> Bulk Receive ({cargoItems.length} items)
                            </button>
                          ) : (
                            <span
                              style={{
                                background: "rgba(34, 197, 94, 0.15)",
                                color: "var(--success, #22c55e)",
                                border: "1px solid rgba(34, 197, 94, 0.35)",
                                padding: "5px 12px",
                                borderRadius: "6px",
                                fontWeight: 700,
                                fontSize: "0.85rem",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "6px"
                              }}
                            >
                              <CheckCircle2 size={15} /> Material Received
                            </span>
                          )}
                          <button onClick={() => setEditingCargo(cargo)} className="btn btn-secondary btn-sm">
                            <Edit3 size={14} /> Edit Shipping Details
                          </button>
                        </div>
                      </div>

                      {/* Cargo Detail grids */}
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "16px", marginBottom: "16px", fontSize: "0.85rem" }}>
                        <div>
                          <div style={{ color: "var(--text-muted)" }}>Cargo Company:</div>
                          <div 
                            onClick={() => setEditingCargo(cargo)} 
                            style={{ fontWeight: 600, color: "var(--primary, #38bdf8)", cursor: "pointer", textDecoration: "underline" }}
                            title="Click to view and edit cargo details"
                          >
                            {cargoName}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: "var(--text-muted)" }}>Total Order Qty:</div>
                          <div style={{ fontWeight: 700, color: "var(--primary, #38bdf8)" }}>
                            {cargoTotalQuantity.toLocaleString()} Pcs
                          </div>
                        </div>
                        <div>
                          <div style={{ color: "var(--text-muted)" }}>Shipping / ETA Dates:</div>
                          <div style={{ fontWeight: 500, display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                            <span>{cargo.cargoShippingDate || "—"} <ArrowRight size={12} style={{ verticalAlign: "middle" }} /> {cargo.cargoEta || "—"}</span>
                            <button
                              type="button"
                              onClick={() => setEddModalConfig({ isOpen: true, type: "cargo", item: cargo })}
                              className="btn btn-secondary btn-sm"
                              style={{ padding: "1px 6px", height: "22px", fontSize: "0.72rem", display: "inline-flex", alignItems: "center", gap: "3px" }}
                              title="Update Cargo ETA with Revision History"
                            >
                              <Clock size={11} /> +ETA
                              {(() => {
                                const hist = Array.isArray(cargo.cargoEtaHistory) ? cargo.cargoEtaHistory : (typeof cargo.cargoEtaHistory === "string" ? JSON.parse(cargo.cargoEtaHistory || "[]") : []);
                                return hist.length > 0 ? (
                                  <span style={{ fontSize: "0.68rem", color: "#f87171", fontWeight: "bold" }}>({hist.length})</span>
                                ) : null;
                              })()}
                            </button>
                          </div>
                        </div>
                        <div>
                          <div style={{ color: "var(--text-muted)" }}>{cargo.cargoPriceUom === "per Pc" ? "Billing Qty (Pcs):" : cargo.cargoPriceUom === "per KG" ? "Weight (KG):" : cargo.cargoPriceUom === "per Carton" ? "Billing Cartons:" : "Volume (CBM):"}</div>
                          <div style={{ fontWeight: 500 }}>{cargo.cbmPackingList ? `${cargo.cbmPackingList} ${getCargoUomUnit(cargo.cargoPriceUom, "CBM")}` : "—"}</div>
                        </div>
                        <div>
                          <div style={{ color: "var(--text-muted)" }}>Total Cartons:</div>
                          <div style={{ fontWeight: 700, color: "var(--warning, #f59e0b)" }}>
                            📦 {calculateCargoTotalCartons(cargo, requests)} Cartons
                          </div>
                        </div>
                        <div>
                          <div style={{ color: "var(--text-muted)" }}>Cargo Cost:</div>
                          <div style={{ fontWeight: 500 }}>
                            {getCurrencySymbol(cargo.currency)}{cargo.cargoPrice} ({cargo.cargoPriceUom || "Total"})
                            {calculateTotalCargoPrice(cargo) ? ` | Total: ${getCurrencySymbol(cargo.currency)}${Number(calculateTotalCargoPrice(cargo)).toLocaleString()}` : ""}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: "var(--text-muted)" }}>Cargo Company Contact:</div>
                          <div style={{ fontWeight: 500 }}>
                            {(() => {
                              const ccObj = cargoCompanies.find(cc => cc.id === cargo.cargoCompanyId);
                              return ccObj ? `${ccObj.name} (${ccObj.phone || "No phone"})` : "—";
                            })()}
                          </div>
                        </div>
                      </div>

                      {/* Cargo Types & Rates Breakdown */}
                      <CargoRatesBreakdown cargo={cargo} />

                      {/* Associated Files */}
                      <div style={{ display: "flex", gap: "20px", flexWrap: "wrap", fontSize: "0.85rem", background: "rgba(0,0,0,0.1)", padding: "10px 16px", borderRadius: "8px", border: "1px solid var(--border-glass)", alignItems: "center" }}>
                        <div style={{ fontWeight: 600, color: "var(--primary)" }}>Documents:</div>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                          <span>Packing List:</span>
                          {(cargo.packingListFile && cargo.packingListData) ? (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                onClick={() => handleOpenDocument(cargo, "Packing List", cargo.packingListFile, cargo.packingListData, "packingListFile", "packingListData")}
                                title={`Click to open ${cargo.packingListFile}`}
                                className="doc-link-btn"
                                style={{
                                  background: "rgba(56, 189, 248, 0.12)",
                                  border: "1px solid rgba(56, 189, 248, 0.35)",
                                  padding: "3px 10px",
                                  borderRadius: "6px",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "6px",
                                  color: "var(--primary, #38bdf8)",
                                  textDecoration: "none",
                                  fontWeight: 600,
                                  fontSize: "0.83rem"
                                }}
                              >
                                📄 {cargo.packingListFile}
                                <ExternalLink size={12} style={{ opacity: 0.85 }} />
                              </button>
                              <label
                                className="btn btn-secondary btn-sm"
                                style={{ padding: "2px 7px", fontSize: "0.72rem", cursor: "pointer", margin: 0, height: "24px", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                title="Replace or re-upload Packing List"
                              >
                                <Upload size={11} /> Replace
                                <input
                                  type="file"
                                  accept=".xlsx,.xls,.csv,.pdf,image/*"
                                  onChange={e => handlePurchaserPackingUpload(cargo, e.target.files[0])}
                                  style={{ display: "none" }}
                                />
                              </label>
                            </div>
                          ) : (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                              <span style={{ color: "var(--text-muted)" }}>Missing</span>
                              <label
                                className="btn btn-secondary btn-sm"
                                style={{ padding: "2px 7px", fontSize: "0.72rem", cursor: "pointer", margin: 0, height: "24px", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                title="Upload Packing List"
                              >
                                <Upload size={11} /> Upload
                                <input
                                  type="file"
                                  accept=".xlsx,.xls,.csv,.pdf,image/*"
                                  onChange={e => handlePurchaserPackingUpload(cargo, e.target.files[0])}
                                  style={{ display: "none" }}
                                />
                              </label>
                            </div>
                          )}
                        </div>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                          <span>Vendor Bill:</span>
                          {(cargo.invoiceFile && cargo.invoiceData) ? (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                onClick={() => handleOpenDocument(cargo, "Invoice", cargo.invoiceFile, cargo.invoiceData, "invoiceFile", "invoiceData")}
                                title={`Click to open ${cargo.invoiceFile}`}
                                className="doc-link-btn"
                                style={{
                                  background: "rgba(56, 189, 248, 0.12)",
                                  border: "1px solid rgba(56, 189, 248, 0.35)",
                                  padding: "3px 10px",
                                  borderRadius: "6px",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "6px",
                                  color: "var(--primary, #38bdf8)",
                                  textDecoration: "none",
                                  fontWeight: 600,
                                  fontSize: "0.83rem"
                                }}
                              >
                                📄 {cargo.invoiceFile}
                                <ExternalLink size={12} style={{ opacity: 0.85 }} />
                              </button>
                              <label
                                className="btn btn-secondary btn-sm"
                                style={{ padding: "2px 7px", fontSize: "0.72rem", cursor: "pointer", margin: 0, height: "24px", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                title="Replace or re-upload Vendor Bill"
                              >
                                <Upload size={11} /> Replace
                                <input
                                  type="file"
                                  accept=".pdf,.xlsx,.xls,.csv,image/*"
                                  onChange={e => handlePurchaserBillUpload(cargo, e.target.files[0])}
                                  style={{ display: "none" }}
                                />
                              </label>
                              {cargo.billStatus === "verified" || cargo.billVerifiedAt ? (
                                <span style={{ color: "var(--success)", fontSize: "0.75rem", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: "4px" }}>
                                  <CheckCircle2 size={13} /> Bill Verified by {cargo.billVerifiedBy || "Rahul Accounts"}
                                </span>
                              ) : (
                                <span style={{ color: "#f59e0b", fontSize: "0.75rem", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "4px" }}>
                                  <Clock size={12} /> Awaiting Rahul Accounts Verification (4-day SLA)
                                </span>
                              )}
                            </div>
                          ) : (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                              <span style={{ color: "var(--danger)", fontWeight: 600, fontSize: "0.78rem" }}>⚠️ Required (Cargo Left Vendor)</span>
                              <label
                                className="btn btn-warning btn-sm"
                                style={{ padding: "2px 8px", fontSize: "0.74rem", cursor: "pointer", margin: 0, display: "inline-flex", alignItems: "center", gap: "4px", fontWeight: 700 }}
                                title="Upload Vendor Bill for this cargo"
                              >
                                <Upload size={12} /> Upload Bill
                                <input
                                  type="file"
                                  accept=".pdf,.xlsx,.xls,.csv,image/*"
                                  onChange={e => handlePurchaserBillUpload(cargo, e.target.files[0])}
                                  style={{ display: "none" }}
                                />
                              </label>
                            </div>
                          )}
                        </div>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                          <span>Cargo Receipt / Slip:</span>
                          {(cargo.cargoReceiptFile && cargo.cargoReceiptData) ? (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                onClick={() => handleOpenDocument(cargo, "Cargo Receipt", cargo.cargoReceiptFile, cargo.cargoReceiptData, "cargoReceiptFile", "cargoReceiptData")}
                                title={`Click to open ${cargo.cargoReceiptFile}`}
                                className="doc-link-btn"
                                style={{
                                  background: "rgba(56, 189, 248, 0.12)",
                                  border: "1px solid rgba(56, 189, 248, 0.35)",
                                  padding: "3px 10px",
                                  borderRadius: "6px",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "6px",
                                  color: "var(--primary, #38bdf8)",
                                  textDecoration: "none",
                                  fontWeight: 600,
                                  fontSize: "0.83rem"
                                }}
                              >
                                📄 {cargo.cargoReceiptFile}
                                <ExternalLink size={12} style={{ opacity: 0.85 }} />
                              </button>
                              <label
                                className="btn btn-secondary btn-sm"
                                style={{ padding: "2px 7px", fontSize: "0.72rem", cursor: "pointer", margin: 0, height: "24px", display: "inline-flex", alignItems: "center", gap: "3px" }}
                                title="Replace or re-upload Cargo Slip"
                              >
                                <Upload size={11} /> Replace
                                <input
                                  type="file"
                                  accept=".pdf,.xlsx,.xls,.csv,image/*"
                                  onChange={e => handlePurchaserReceiptUpload(cargo, e.target.files[0])}
                                  style={{ display: "none" }}
                                />
                              </label>
                            </div>
                          ) : (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                              <span style={{ color: "var(--text-muted)" }}>Missing</span>
                              <label
                                className="btn btn-primary btn-sm"
                                style={{ padding: "2px 8px", fontSize: "0.74rem", cursor: "pointer", margin: 0, height: "24px", display: "inline-flex", alignItems: "center", gap: "4px", fontWeight: 700, background: "rgba(56, 189, 248, 0.15)", color: "#38bdf8", border: "1px solid rgba(56, 189, 248, 0.4)" }}
                                title="Upload Cargo Receipt / Slip for this shipment"
                              >
                                <Upload size={12} /> Upload Slip
                                <input
                                  type="file"
                                  accept=".pdf,.xlsx,.xls,.csv,image/*"
                                  onChange={e => handlePurchaserReceiptUpload(cargo, e.target.files[0])}
                                  style={{ display: "none" }}
                                />
                              </label>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Combined Items List with Undo Cargo buttons */}
                      <div style={{ marginTop: "16px" }}>
                        <details>
                          <summary style={{ cursor: "pointer", color: "var(--text-muted)", fontSize: "0.85rem", userSelect: "none" }}>
                            Show Bundled Items ({cargoItems.length})
                          </summary>
                          <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "10px" }}>
                            {cargoItems.map(item => {
                              const undoHrs = hoursRemaining48(item.cargoAssignedAt);
                              const canUndo = !isReceived && (isAdmin || undoHrs > 0);
                              return (
                                <div key={item.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "rgba(255, 255, 255, 0.01)", border: "1px solid var(--border-glass)", padding: "8px 14px", borderRadius: "6px", fontSize: "0.85rem", flexWrap: "wrap", gap: "8px" }}>
                                  <div>
                                    <button 
                                      type="button"
                                      onClick={() => {
                                        if (isSuperAdmin) {
                                          setEditingRequest(item);
                                        } else {
                                          setViewingRequest(item);
                                        }
                                      }}
                                      style={{
                                        background: "none",
                                        border: "none",
                                        color: "#38bdf8",
                                        cursor: "pointer",
                                        fontWeight: 700,
                                        textAlign: "left",
                                        padding: 0,
                                        textDecoration: "underline",
                                        fontSize: "inherit"
                                      }}
                                      title={isSuperAdmin ? "Click to edit order details (Super Admin Override)" : "Click to view full order details (Locked while in transit)"}
                                    >
                                      {item.model}
                                    </button> — Quantity: {item.vendorOrderQuantity || item.orderQuantity} units
                                    {calculateItemCartons(item) ? (
                                      <span style={{ marginLeft: "8px", color: "var(--warning, #f59e0b)", fontWeight: 700, fontSize: "0.82rem" }}>
                                        📦 {calculateItemCartons(item)} ctns ({item.itemsPerCarton || "—"} pcs/ctn)
                                      </span>
                                    ) : null}
                                    <span style={{ marginLeft: "10px", color: "var(--text-muted)", fontSize: "0.82rem" }}>
                                      📅 Order Date: <strong style={{ color: "var(--text-main)" }}>{item.orderDate || "—"}</strong>
                                    </span>
                                    <span className="badge" style={{ marginLeft: "8px", fontSize: "0.7rem", background: isRequestForUser(item, currentUser, purchasers) ? "rgba(34, 197, 94, 0.12)" : "rgba(56, 189, 248, 0.12)", color: isRequestForUser(item, currentUser, purchasers) ? "var(--success)" : "var(--primary)" }}>
                                      Purchaser: {getPurchaserDisplayName(item, purchasers)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setViewingRequest(item)}
                                      className="btn btn-secondary btn-sm"
                                      style={{ marginLeft: "8px", padding: "2px 8px", fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: "4px" }}
                                      title="View Order Details"
                                    >
                                      <Eye size={12} /> Order Details
                                    </button>
                                    {isSuperAdmin && (
                                      <button
                                        type="button"
                                        onClick={() => setEditingRequest(item)}
                                        className="btn btn-primary btn-sm"
                                        style={{ marginLeft: "6px", padding: "2px 8px", fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: "4px" }}
                                        title="Edit Vendor or Price (Super Admin Override)"
                                      >
                                        <Edit3 size={12} /> Edit
                                      </button>
                                    )}
                                    {item.cargoAssignedByName && item.cargoAssignedBy !== item.purchaserId && (
                                      <span className="badge" style={{ marginLeft: "6px", fontSize: "0.68rem", background: "rgba(56, 189, 248, 0.15)", color: "#38bdf8", border: "1px solid rgba(56, 189, 248, 0.3)" }}>
                                        📦 Assigned by {item.cargoAssignedByName}
                                      </span>
                                    )}
                                    {item.cargoReceivedByName && item.cargoReceivedBy !== item.purchaserId && (
                                      <span className="badge" style={{ marginLeft: "6px", fontSize: "0.68rem", background: "rgba(34, 197, 94, 0.15)", color: "var(--success)", border: "1px solid rgba(34, 197, 94, 0.3)" }}>
                                        ✅ Received by {item.cargoReceivedByName}
                                      </span>
                                    )}
                                    {item.status === "Cancelled" && (
                                      <span className="badge badge-rejected" style={{ marginLeft: "8px", fontSize: "0.7rem" }}>Cancelled</span>
                                    )}
                                  </div>
                                  <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                                    <span style={{ color: "var(--primary)" }}>
                                      Price: {getCurrencySymbol(item.currency)}{Number(item.totalRmb).toLocaleString()} | Balance: {getCurrencySymbol(item.currency)}{Number(item.balancePayment).toLocaleString()}
                                    </span>
                                    {canUndo ? (
                                      <button
                                        onClick={() => {
                                          if (window.confirm(`Undo cargo assignment for "${item.model}"? Item will return to Step 3 (Cargo Planner).`)) {
                                            onUndoCargoAssignment(item.id);
                                          }
                                        }}
                                        className="btn btn-sm"
                                        style={{ background: "rgba(251,191,36,0.15)", color: "#fbbf24", border: "1px solid rgba(251,191,36,0.3)", display: "flex", alignItems: "center", gap: "5px" }}
                                        title={`Undo window closes in ${undoHrs}h`}
                                      >
                                        <RotateCcw size={12} /> Undo Cargo ({undoHrs}h left)
                                      </button>
                                    ) : !isReceived && item.cargoAssignedAt ? (
                                      <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", opacity: 0.55 }}>Undo window expired</span>
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </details>
                      </div>

                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}

        {/* ==================== ALL LEDGER LOGS TAB ==================== */}
        {activeTab === "all" && (isDataLoading ? renderTabLoader("Loading Received Order History...", "Retrieving warehouse archive and fulfillment ledger...") : (
          <div className="card-fade-in">
            <h3 style={{ fontSize: "1.4rem", marginBottom: "16px" }}>Received Order History</h3>
            
            {receivedToast && (
              <div className="alert-strip alert-success" style={{ marginBottom: "12px", display: "flex", alignItems: "center", gap: "8px" }}>
                <CheckCircle2 size={16} /> {receivedToast}
              </div>
            )}

            <div className="glass-panel" style={{ padding: "20px" }}>
              <div className="table-container">
                <table className="custom-table">
                  <thead>
                    <tr>
                      <RenderReceivedSortHeader colKey="actualReceivedDate" title="Receive Date" />
                      <RenderReceivedSortHeader colKey="orderDate" title="Order Date" />
                      <RenderReceivedSortHeader colKey="model" title="Model / Description" />
                      <RenderReceivedSortHeader colKey="receivedQuantity" title="Qty" getValue={r => Number(r.receivedQuantity || r.cargoPickedQty || r.vendorOrderQuantity || r.orderQuantity)} />
                      <RenderReceivedSortHeader colKey="vendorId" title="Vendor" getValue={r => resolveItemVendorName(r, vendors, requests, cargos)} />
                      <RenderReceivedSortHeader colKey="totalRmb" title="Total Spend" getValue={r => Number(r.totalRmb || 0)} />
                      <RenderReceivedSortHeader colKey="cargoId" title="Cargo Code" />
                      <RenderReceivedSortHeader colKey="actualReceivedDate" title="Lead Time" />
                      <th style={{ width: "90px" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      return sortedReceivedRequests.length === 0 ? (
                        <tr>
                          <td colSpan="9" style={{ textAlign: "center", padding: "30px", color: "var(--text-muted)" }}>
                            No orders have been received yet. Go to <strong>Step 6: Transit Tracking & Receipt</strong> to bulk receive.
                          </td>
                        </tr>
                      ) : (
                        sortedReceivedRequests.map(r => {
                          const vName = resolveItemVendorName(r, vendors, requests, cargos);
                          const leadTimeDays = (() => {
                            if (!r.actualReceivedDate || !r.orderDate) return "—";
                            const start = new Date(r.orderDate);
                            const end = new Date(r.actualReceivedDate);
                            const diffTime = Math.abs(end - start);
                            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                            return `${diffDays} days`;
                          })();
                          return (
                            <tr key={r.id}>
                              <td style={{ color: "var(--success)", fontWeight: 600 }}>
                                <div>{r.actualReceivedDate || "—"}</div>
                                {r.cargoReceivedByName && r.cargoReceivedBy !== r.purchaserId && (
                                  <span style={{ fontSize: "0.68rem", display: "inline-flex", alignItems: "center", gap: "3px", color: "#38bdf8", background: "rgba(56,189,248,0.12)", padding: "1px 5px", borderRadius: "4px", marginTop: "3px", border: "1px solid rgba(56,189,248,0.25)" }} title={`Cargo received on behalf of purchaser by ${r.cargoReceivedByName}`}>
                                    ✅ Rec by {r.cargoReceivedByName}
                                  </span>
                                )}
                              </td>
                              <td>{r.orderDate}</td>
                              <td style={{ fontWeight: 600 }}>
                                <button 
                                  type="button"
                                  onClick={() => setEditingRequest(r)}
                                  style={{
                                    background: "none",
                                    border: "none",
                                    color: "#38bdf8",
                                    cursor: "pointer",
                                    fontWeight: 700,
                                    textAlign: "left",
                                    padding: 0,
                                    textDecoration: "underline",
                                    fontSize: "inherit"
                                  }}
                                  title="Click to edit all order details for this item"
                                >
                                  {r.model}
                                </button>
                                {(isSearchAdmin || isPurchaseManager) && (
                                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "2px" }}>
                                    Purchaser: <span style={{ color: "var(--text-primary)", fontWeight: 500 }}>{getPurchaserDisplayName(r, purchasers)}</span>
                                  </div>
                                )}
                              </td>
                              <td>
                                <div><strong>{r.receivedQuantity || r.cargoPickedQty || r.vendorOrderQuantity || r.orderQuantity}</strong> Pcs</div>
                                {r.vendorOrderQuantity && r.vendorOrderQuantity !== r.orderQuantity ? (
                                  <span style={{ fontSize: "0.72rem", color: "#38bdf8", display: "block" }}>
                                    (Req: {r.orderQuantity} Pcs)
                                  </span>
                                ) : null}
                              </td>
                              <td>{vName}</td>
                              <td style={{ fontWeight: 500 }}>
                                {r.priceRmb ? `${getCurrencySymbol(r.currency)}${Number(r.totalRmb).toLocaleString()}` : "—"}
                              </td>
                              <td style={{ fontSize: "0.85rem", color: "var(--text-muted)", fontWeight: 600 }}>{r.cargoId || "—"}</td>
                              <td>
                                <span className="badge badge-success" style={{ background: "rgba(16,185,129,0.1)", color: "var(--success)" }}>
                                  {leadTimeDays}
                                </span>
                              </td>
                              <td>
                                <button onClick={() => setViewingRequest(r)} className="btn btn-secondary btn-sm" style={{ padding: "6px" }}>
                                  <Eye size={14} /> View Details
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      );
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ))}

        {/* ==================== SYSTEM AUDIT LOGS & VERSION HISTORY TAB ==================== */}
        {activeTab === "auditlogs" && isAdmin && (
          <AuditLogsPanel 
            auditLogs={auditLogs} 
            users={purchasers.length > 0 ? purchasers : []} 
            requests={requests} 
            vendors={vendors} 
          />
        )}

        {/* ==================== MONEY FLOW & CAPITAL ALLOCATION STUDIO TAB ==================== */}
        {activeTab === "studiopipeline" && (
          <CapitalPipelineStudio 
            requests={requests}
            cargos={cargos}
            vendors={vendors}
            users={purchasers}
          />
        )}

        {/* ==================== PENDING DOCUMENTS TAB ==================== */}
        {activeTab === "docs" && (
          <PendingDocumentsPanel
            cargos={myCargos}
            requests={myRequests}
            vendors={vendors}
            cargoCompanies={cargoCompanies}
            onUpdateCargo={onUpdateCargo}
            onUpdateRequest={onUpdateRequest}
            onDeleteCargo={onDeleteCargo}
            onPurgeEmptyCargos={onPurgeEmptyCargos}
            currentUser={currentUser}
            isAdmin={isAdmin}
            handleOpenDocument={handleOpenDocument}
          />
        )}
        {activeTab === "cancelled" && (
          <div className="card-fade-in">
            <h3 style={{ fontSize: "1.4rem", marginBottom: "16px", display: "flex", alignItems: "center", gap: "10px" }}>
              <Ban size={22} style={{ color: "var(--danger)" }} /> Cancelled Orders ({cancelledRequests.length})
            </h3>

            {cancelledToast && (
              <div className="alert-strip alert-success" style={{ marginBottom: "12px", display: "flex", alignItems: "center", gap: "8px" }}>
                <CheckCircle2 size={16} /> {cancelledToast}
              </div>
            )}

            {cancelledRequests.length === 0 ? (
              <div className="glass-panel" style={{ padding: "40px", textAlign: "center", color: "var(--text-muted)" }}>
                <CheckCircle2 size={36} style={{ color: "var(--success)", marginBottom: "12px", display: "inline" }} /><br/>
                No cancelled orders. All purchase orders are active.
              </div>
            ) : (
              <div className="glass-panel" style={{ padding: "20px" }}>
                <div className="table-container">
                  <table className="custom-table">
                    <thead>
                      <tr>
                        <RenderCancelledSortHeader colKey="cancelledAt" title="Cancelled On" />
                        <RenderCancelledSortHeader colKey="orderDate" title="Order Date" />
                        <RenderCancelledSortHeader colKey="model" title="Model / Description" />
                        <RenderCancelledSortHeader colKey="orderQuantity" title="Qty" getValue={r => Number(r.vendorOrderQuantity || r.orderQuantity)} />
                        <RenderCancelledSortHeader colKey="vendorId" title="Vendor" getValue={r => vendors.find(v => v.id === r.vendorId)?.name || ""} />
                        <RenderCancelledSortHeader colKey="priceRmb" title="Stage at Cancellation" />
                        <RenderCancelledSortHeader colKey="cancellationReason" title="Cancellation Reason" />
                        <th style={{ width: "60px" }}>View</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedCancelledRequests.map(r => {
                        const vName = vendors.find(v => v.id === r.vendorId)?.name || "—";
                        let stage = "Step 1: Submitted";
                        if (r.priceRmb && r.cargoId) stage = "Step 3: In Cargo";
                        else if (r.priceRmb) stage = "Step 2: Priced";
                        return (
                          <tr key={r.id} style={{ opacity: 0.85 }}>
                            <td style={{ color: "var(--danger)", fontWeight: 600 }}>{r.cancelledAt || "—"}</td>
                            <td>{r.orderDate}</td>
                            <td style={{ fontWeight: 600 }}>
                              <button 
                                type="button"
                                onClick={() => setEditingRequest(r)}
                                style={{
                                  background: "none",
                                  border: "none",
                                  color: "#38bdf8",
                                  cursor: "pointer",
                                  fontWeight: 700,
                                  textAlign: "left",
                                  padding: 0,
                                  textDecoration: "underline",
                                  fontSize: "inherit"
                                }}
                                title="Click to edit all order details for this item"
                              >
                                {r.model}
                              </button>
                            </td>
                            <td>
                              <div><strong>{r.vendorOrderQuantity || r.orderQuantity}</strong> Pcs</div>
                              {r.vendorOrderQuantity && r.vendorOrderQuantity !== r.orderQuantity ? (
                                <span style={{ fontSize: "0.72rem", color: "#38bdf8", display: "block" }}>
                                  (Req: {r.orderQuantity} Pcs)
                                </span>
                              ) : null}
                            </td>
                            <td>{vName}</td>
                            <td>
                              <span className="badge badge-pending" style={{ background: "rgba(239,68,68,0.15)", color: "var(--danger)" }}>
                                {stage}
                              </span>
                            </td>
                            <td style={{ fontStyle: "italic", color: "var(--text-muted)", maxWidth: "200px" }}>
                              {r.cancellationReason || <span style={{ opacity: 0.5 }}>No reason provided</span>}
                            </td>
                            <td>
                              <button onClick={() => setViewingRequest(r)} className="btn btn-secondary btn-sm" style={{ padding: "6px" }}>
                                <Eye size={14} /> View
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== MY VENDORS TAB ==================== */}
        {activeTab === "vendors" && (
          <MyVendorsPanel 
            currentUser={currentUser}
            vendors={vendors}
            requests={requests}
            onAddVendor={onAddVendor}
            onUpdateVendor={onUpdateVendor}
            onRemoveVendor={onRemoveVendor}
            onSelectVendor={setSelectedVendorForDetail}
          />
        )}

        {/* ==================== CARGO COMPANIES TAB ==================== */}
        {activeTab === "cargocompanies" && (
          <CargoCompaniesPanel 
            cargoCompanies={cargoCompanies}
            cargos={cargos}
            requests={requests}
            onAddCargoCompany={onAddCargoCompany}
            onUpdateCargoCompany={onUpdateCargoCompany}
            onRemoveCargoCompany={onRemoveCargoCompany}
            onSelectCargoCompany={setSelectedCargoCompanyForDetail}
          />
        )}

        {/* ==================== ITEM CATALOG TAB ==================== */}
        {activeTab === "itemmaster" && (
          <ItemCatalogPanel 
            items={items}
            onAddItem={onAddItem}
            onBulkAddItems={onBulkAddItems}
            onDeleteItems={onDeleteItems}
            onUpdateItem={onUpdateItem}
            onMergeItems={onMergeItems}
            currentUser={currentUser}
            requests={requests}
            cargos={cargos}
            vendors={vendors}
            users={purchasers}
            cargoCompanies={cargoCompanies}
          />
        )}

      </div>

      {/* ==================== STEP 2: EDITING REQUEST DETAILS MODAL ==================== */}
      {editingRequest && (
        <EditRequestModal 
          request={editingRequest}
          requests={requests}
          vendors={accessibleVendors}
          cargos={allAvailableCargos}
          currentUser={currentUser}
          onAddVendor={onAddVendor}
          items={items}
          onUpdateItem={onUpdateItem}
          onAddItem={onAddItem}
          onClose={() => setEditingRequest(null)}
          onSave={(updated) => {
            onUpdateRequest(updated);
            setEditingRequest(null);
          }}
          onCancelOrder={(reqId, reason) => {
            if (onCancelOrder) onCancelOrder(reqId, reason);
            setEditingRequest(null);
          }}
        />
      )}

      {/* ==================== DETAILED READ-ONLY VIEW MODAL ==================== */}
      {viewingRequest && (
        <ViewRequestModal 
          request={viewingRequest}
          vendors={vendors}
          cargos={allAvailableCargos}
          cargoCompanies={cargoCompanies}
          purchasers={purchasers}
          items={items}
          requests={requests}
          onClose={() => setViewingRequest(null)}
          onEditOrder={(req) => {
            setViewingRequest(null);
            setEditingRequest(req);
          }}
          onCancelOrder={viewingRequest.status !== "Cancelled" && viewingRequest.isMaterialRec !== "Yes" ? (req) => { setViewingRequest(null); setCancellingRequest(req); } : null}
          isAdmin={isAdmin}
          onDeleteOrder={(req) => {
            setViewingRequest(null);
            setAdminDeleteConfirm({
              title: `Delete Complete Order: ${req.model}`,
              description: `Permanently delete order #${req.id} (${req.model}, ${req.vendorOrderQuantity || req.orderQuantity} Pcs, Order Date: ${req.orderDate}). This action cannot be undone.`,
              requestIds: [req.id],
              targets: [req]
            });
          }}
          setEddModalConfig={setEddModalConfig}
          handleOpenDocument={handleOpenDocument}
        />
      )}

      {/* ==================== CANCEL ORDER CONFIRMATION MODAL ==================== */}
      {cancellingRequest && (
        <CancelOrderModal
          request={cancellingRequest}
          vendors={vendors}
          onClose={() => setCancellingRequest(null)}
          onConfirm={(reason) => {
            onCancelOrder(cancellingRequest.id, reason);
            setCancellingRequest(null);
          }}
        />
      )}

      {/* ==================== RECEIVE CARGO DATE MODAL ==================== */}
      {receivingCargo && (
        <ReceiveCargoModal
          cargo={receivingCargo}
          requests={requests.filter(r => isCargoMatch(r.cargoId, receivingCargo))}
          purchasers={purchasers}
          onClose={() => setReceivingCargo(null)}
          onConfirm={(receiveDate, itemReceiptMap) => {
            onUpdateCargo({ ...receivingCargo, isMaterialRec: "Yes", receivedDate: receiveDate }, itemReceiptMap);
            setReceivingCargo(null);
          }}
        />
      )}

      {/* ==================== CREATE CARGO BUNDLE MODAL ==================== */}
      {creatingCargo && (
        <CreateCargoModal 
          vendorId={plannerVendorId}
          vendorName={vendors.find(v => v.id === plannerVendorId)?.name}
          selectedIds={checkedRequestIds}
          requests={requests}
          initialPickedQtyMap={plannerNewQtyMap}
          initialPickedCartonMap={plannerItemsPerCartonMap}
          cargos={cargos}
          cargoCompanies={cargoCompanies}
          onAddCargoCompany={onAddCargoCompany}
          onClose={() => setCreatingCargo(false)}
          onSave={async (cargoDetails, itemPickedQtyMap, itemPickedCartonMap, modalSelectedIds) => {
            const finalIds = (modalSelectedIds && modalSelectedIds.length > 0)
              ? modalSelectedIds
              : ((checkedRequestIds && checkedRequestIds.length > 0) ? checkedRequestIds : Object.keys(itemPickedQtyMap || {}));
            setCreatingCargo(false);
            setCheckedRequestIds([]);
            setPlannerNewQtyMap({});
            setPlannerNewPriceMap({});
            setPlannerItemsPerCartonMap({});
            try {
              if (onAddCargo) {
                await onAddCargo(cargoDetails, finalIds, itemPickedQtyMap, plannerNewPriceMap, itemPickedCartonMap || plannerItemsPerCartonMap);
              }
              setActiveTab("cargopickup"); // Go to Cargo Pickup step next
            } catch (err) {
              console.error("Error adding cargo shipment:", err);
            }
          }}
        />
      )}

      {/* ==================== SET CARTON SIZES MODAL ==================== */}
      {cartonModalConfig && cartonModalConfig.isOpen && (
        <SetCartonModal
          config={cartonModalConfig}
          onClose={() => setCartonModalConfig(null)}
          readyRequests={plannerCandidateRequests.filter(r => r.vendorId === plannerVendorId)}
          checkedRequestIds={checkedRequestIds}
          plannerItemsPerCartonMap={plannerItemsPerCartonMap}
          onApply={(updates) => {
            setPlannerItemsPerCartonMap(prev => ({ ...prev, ...updates }));
            const updatedIds = Object.keys(updates);
            if (updatedIds.length > 0) {
              setCheckedRequestIds(prev => Array.from(new Set([...prev, ...updatedIds])));
            }
          }}
        />
      )}

      {/* ==================== EXCEL SHIPPING QUANTITY UPDATE MODAL ==================== */}
      {showExcelUpdateModal && (
        <ExcelShippingUpdateModal 
          availableItems={plannerCandidateRequests.filter(r => r.vendorId === plannerVendorId)}
          vendorName={vendors.find(v => v.id === plannerVendorId)?.name || "Selected Vendor"}
          defaultOrderDate={step3SelectedOrderDate}
          selectedCount={plannerCandidateRequests.filter(r => r.vendorId === plannerVendorId && checkedRequestIds.includes(r.id)).length}
          onClose={() => setShowExcelUpdateModal(false)}
          onApplyMatches={(analysis) => {
            const { matchedReqIds, newQtyMap, newPriceMap, newDateMap, matched, unmatched, syncOrderDates, selectedUploadOrderDate } = analysis;

            if (selectedUploadOrderDate === "all") {
              setStep3SelectedOrderDate(""); // Show all dates so all matched items across all dates are displayed and visible
            } else if (selectedUploadOrderDate) {
              setStep3SelectedOrderDate(selectedUploadOrderDate);
            }
            setCheckedRequestIds(prev => Array.from(new Set([...prev, ...matchedReqIds])));
            setPlannerNewQtyMap(prev => ({ ...prev, ...newQtyMap }));
            if (newPriceMap && Object.keys(newPriceMap).length > 0) {
              setPlannerNewPriceMap(prev => ({ ...prev, ...newPriceMap }));
            }

            // If auto-correct date is enabled and we have date updates, sync them into the requests!
            if (syncOrderDates && newDateMap && Object.keys(newDateMap).length > 0) {
              const dateUpdates = [];
              matched.forEach(m => {
                if (newDateMap[m.reqId] && newDateMap[m.reqId] !== m.orderDate) {
                  const originalReq = (requests || []).find(r => r.id === m.reqId);
                  if (originalReq) {
                    dateUpdates.push({ ...originalReq, orderDate: newDateMap[m.reqId] });
                  }
                }
              });

              if (dateUpdates.length > 0) {
                if (batchUpdateRequests) {
                  batchUpdateRequests(dateUpdates);
                }
              }
            }

            // If item not found, download file showing what item not found with qty and order date
            if (unmatched && unmatched.length > 0) {
              const notFoundHeaders = ["Order Date", "Item Name", "Qty", "Reason"];
              const notFoundRows = unmatched.map(u => [u.orderDate, u.itemName, u.qty, u.reason]);
              downloadExcelOrCsv(notFoundHeaders, notFoundRows, "NotFound_Items");
            }

            const dateAdjustedCount = matched.filter(m => m.isDateCorrected).length;
            setExcelNotification({
              matchedCount: matched.length,
              targetOrderDate: selectedUploadOrderDate,
              dateAdjustedCount,
              unmatchedCount: unmatched.length,
              unmatchedList: unmatched,
              timestamp: new Date().toLocaleTimeString()
            });

            setShowExcelUpdateModal(false);
          }}
          onDownloadSample={(date) => {
            const readyRequests = plannerCandidateRequests.filter(r => r.vendorId === plannerVendorId);
            const selected = readyRequests.filter(r => checkedRequestIds.includes(r.id));
            handleDownloadShippingSampleFile(
              selected.length > 0 ? selected : readyRequests,
              date || step3SelectedOrderDate,
              selected.length > 0
            );
          }}
        />
      )}

      {/* ==================== EXCEL VENDOR READY UPDATE MODAL ==================== */}
      {showVrExcelModal && (
        <ExcelShippingUpdateModal 
          title="Update & Confirm Vendor Ready from Excel"
          availableItems={vrCandidatePool}
          vendorName={vrFilter ? (vendors.find(v => v.id === vrFilter)?.name || "Selected Vendor") : "All Pending Vendors"}
          defaultOrderDate={vrSelectedOrderDate}
          selectedCount={vrCandidatePool.filter(r => vrChecked.includes(r.id)).length}
          notFoundFileName="NotFound_VendorReady_Items"
          onClose={() => setShowVrExcelModal(false)}
          onApplyMatches={(analysis) => {
            const { matchedReqIds, newQtyMap, newPriceMap, newDateMap, newReadyDateMap, matched, unmatched, syncOrderDates, selectedUploadOrderDate } = analysis;

            if (selectedUploadOrderDate === "all") {
              setVrSelectedOrderDate(""); // Show all dates so all matched items across all dates are displayed and visible
            } else if (selectedUploadOrderDate) {
              setVrSelectedOrderDate(selectedUploadOrderDate);
            }
            setVrChecked(prev => Array.from(new Set([...prev, ...matchedReqIds])));
            setVrNewQtyMap(prev => ({ ...prev, ...newQtyMap }));
            if (newPriceMap && Object.keys(newPriceMap).length > 0) {
              setVrNewPriceMap(prev => ({ ...prev, ...newPriceMap }));
            }
            if (newReadyDateMap && Object.keys(newReadyDateMap).length > 0) {
              setVrNewReadyDateMap(prev => ({ ...prev, ...newReadyDateMap }));
            }

            // If auto-correct date is enabled and we have date updates, sync them into the requests!
            if (syncOrderDates && newDateMap && Object.keys(newDateMap).length > 0) {
              const dateUpdates = [];
              matched.forEach(m => {
                if (newDateMap[m.reqId] && newDateMap[m.reqId] !== m.orderDate) {
                  const originalReq = (requests || []).find(r => r.id === m.reqId);
                  if (originalReq) {
                    dateUpdates.push({ ...originalReq, orderDate: newDateMap[m.reqId] });
                  }
                }
              });

              if (dateUpdates.length > 0) {
                if (batchUpdateRequests) {
                  batchUpdateRequests(dateUpdates, "SYNC_EXCEL_ORDER_DATE", `Corrected order dates for ${dateUpdates.length} item(s) from Excel`);
                } else if (onUpdateRequest) {
                  dateUpdates.forEach(u => onUpdateRequest(u));
                }
              }
            }

            // If item not found, download file showing what item not found with qty and order date
            if (unmatched && unmatched.length > 0) {
              const notFoundHeaders = ["Order Date", "Item Name", "Qty", "Reason"];
              const notFoundRows = unmatched.map(u => [u.orderDate, u.itemName, u.qty, u.reason]);
              downloadExcelOrCsv(notFoundHeaders, notFoundRows, "NotFound_VendorReady_Items");
            }

            const dateAdjustedCount = matched.filter(m => m.isDateCorrected).length;
            setVrExcelNotification({
              matchedCount: matched.length,
              targetOrderDate: selectedUploadOrderDate,
              dateAdjustedCount,
              unmatchedCount: unmatched.length,
              unmatchedList: unmatched,
              timestamp: new Date().toLocaleTimeString()
            });

            setShowVrExcelModal(false);
          }}
          onDownloadSample={(date) => {
            const selectedVr = vrCandidatePool.filter(r => vrChecked.includes(r.id));
            handleDownloadVrSampleFile(
              selectedVr.length > 0 ? selectedVr : vrCandidatePool,
              date || vrSelectedOrderDate,
              selectedVr.length > 0
            );
          }}
        />
      )}

      {/* ==================== CARGO DOCUMENT MODAL ==================== */}
      {viewingCargoDoc && (
        <CargoDocumentModal 
          docInfo={viewingCargoDoc}
          onClose={() => setViewingCargoDoc(null)}
          onUpdateCargo={onUpdateCargo}
          bundledRequests={requests.filter(r => isCargoMatch(r.cargoId, viewingCargoDoc?.cargo))}
        />
      )}

      {/* ==================== EDIT CARGO MODAL ==================== */}
      {editingCargo && (
        <EditCargoModal 
          cargo={editingCargo}
          cargos={cargos}
          requests={requests}
          cargoCompanies={cargoCompanies}
          purchasers={purchasers}
          vendors={vendors}
          onAddCargoCompany={onAddCargoCompany}
          onClose={() => setEditingCargo(null)}
          onSave={(updated) => {
            onUpdateCargo(updated);
            setEditingCargo(null);
          }}
        />
      )}

      {/* ==================== VENDOR DETAIL MODAL ==================== */}
      {selectedVendorForDetail && (
        <VendorDetailModal 
          vendor={selectedVendorForDetail}
          requests={requests}
          cargos={cargos}
          purchasers={purchasers}
          currentUser={currentUser}
          onUpdateVendor={onUpdateVendor}
          onRemoveVendor={onRemoveVendor}
          onOpenTransfer={(v) => setTransferTargetVendor(v)}
          onClose={() => setSelectedVendorForDetail(null)}
        />
      )}

      {/* ==================== VENDOR TRANSFER / MERGE MODAL ==================== */}
      {transferTargetVendor && (
        <VendorTransferModal
          isOpen={true}
          vendor={transferTargetVendor.vendor || transferTargetVendor}
          initialSourcePurchaserId={transferTargetVendor.sourcePurchaserId || null}
          vendors={vendors}
          requests={requests}
          purchasers={purchasers}
          currentUser={currentUser}
          onTransfer={onTransferVendor}
          onClose={() => setTransferTargetVendor(null)}
        />
      )}

      {/* ==================== CARGO COMPANY DETAIL MODAL ==================== */}
      {selectedCargoCompanyForDetail && (
        <CargoCompanyDetailModal
          company={selectedCargoCompanyForDetail}
          cargos={cargos}
          requests={requests}
          onUpdateCargoCompany={onUpdateCargoCompany}
          onClose={() => setSelectedCargoCompanyForDetail(null)}
        />
      )}

      {/* ==================== ADD / UPDATE EDD MODAL ==================== */}
      {eddModalConfig && eddModalConfig.isOpen && (
        <AddEddModal
          isOpen={eddModalConfig.isOpen}
          onClose={() => setEddModalConfig(null)}
          onSave={onUpdateEdd}
          type={eddModalConfig.type || "vendor"}
          item={eddModalConfig.item}
          items={eddModalConfig.items}
          currentUser={currentUser}
        />
      )}

      {/* ==================== BULK PASTE AMOUNTS / PRICES MODAL ==================== */}
      {showStep1PasteModal && (
        <div className="modal-overlay">
          <div className="glass-panel modal-content" style={{ maxWidth: "600px", width: "90%" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <h3 style={{ fontSize: "1.3rem", margin: 0, color: "#38bdf8", display: "flex", alignItems: "center", gap: "8px" }}>
                <Clipboard size={20} /> Bulk Paste Amounts & Prices
              </h3>
              <button 
                onClick={() => setShowStep1PasteModal(false)}
                className="btn btn-secondary btn-sm"
                style={{ padding: "2px 8px" }}
              >
                ✕
              </button>
            </div>

            <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: "12px", lineHeight: "1.5" }}>
              Paste prices copied from Excel, Google Sheets, or type directly. Supported formats:
              <br />
              • <strong>Model & Price</strong> (e.g. <code>48DX 20</code>, <code>dx45 20</code>, <code>39LX\t15.5</code>, <code>49KX, 22</code>) — auto-matches Model names to orders!
              <br />
              • <strong>Single Price Column</strong> (e.g. <code>20\n22.5\n18</code>) — maps sequentially down rows {step1CheckedIds.length > 0 ? `(${step1CheckedIds.length} selected)` : "(all unpriced)"}.
            </p>

            <textarea 
              rows={8}
              className="form-control"
              placeholder={`Paste rows or type here...\nExample 1 (Model & Price):\n48DX 20\n49KX 22.5\nBM4W 35\n\nExample 2 (Prices only):\n20\n22.5\n35`}
              value={step1PasteText}
              onChange={e => setStep1PasteText(e.target.value)}
              style={{ fontFamily: "monospace", fontSize: "0.88rem", marginBottom: "16px" }}
            />

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button 
                onClick={() => setShowStep1PasteModal(false)} 
                className="btn btn-secondary"
              >
                Cancel
              </button>
              <button 
                onClick={() => handleApplyStep1PasteModal(sortedPendingReqs && sortedPendingReqs.length > 0 ? sortedPendingReqs : pendingReqs)} 
                className="btn btn-primary"
                disabled={!step1PasteText.trim()}
              >
                Apply Pasted Prices
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== ADMIN PERMANENT DELETE CONFIRMATION MODAL ==================== */}
      {adminDeleteConfirm && (
        <AdminDeleteConfirmModal
          confirmData={adminDeleteConfirm}
          onClose={() => setAdminDeleteConfirm(null)}
          onConfirm={handleExecuteAdminDelete}
        />
      )}

    </div>
  );
}

// --------------------- SUB COMPONENT MODALS ---------------------

// Admin Permanent Delete Confirmation Modal re-exported from component
export { AdminDeleteConfirmModal };


export const convertToRmb = (amount, currency) => {
  const num = parseFloat(amount || 0);
  const cur = currency || "RMB";
  if (cur === "USD") return num * 7.25;
  if (cur === "INR") return num * 0.087;
  return num;
};

export const getEffectivePhoto = (request, items = [], requests = []) => {
  if (!request) return "";
  if (request.photo) return request.photo;

  const modelLower = (request.model || "").trim().toLowerCase();
  if (!modelLower) return "";

  if (Array.isArray(items)) {
    const matchItem = items.find(i => (i.name || i.model || "").trim().toLowerCase() === modelLower && (i.photo || i.photoUrl));
    if (matchItem) return matchItem.photo || matchItem.photoUrl;
  }

  if (Array.isArray(requests)) {
    const matchReq = requests.find(r => (r.model || "").trim().toLowerCase() === modelLower && r.photo);
    if (matchReq) return matchReq.photo;
  }

  return "";
};

// 1. STEP 2: EDIT REQUEST DETAILS MODAL
// 1. EDIT REQUEST DETAILS MODAL (FULL ORDER EDITING ACROSS ALL STEPS)
function EditRequestModal({ request, requests, vendors, cargos = [], currentUser, onAddVendor, items = [], onUpdateItem, onAddItem, onClose, onSave, onCancelOrder }) {
  useModalEscape(onClose);
  const [model, setModel] = useState(request.model || "");
  const [orderDate, setOrderDate] = useState(request.orderDate || "");
  const [orderQuantity, setOrderQuantity] = useState(request.orderQuantity || "");
  const [vendorId, setVendorId] = useState(request.vendorId || "");
  const [vendorSearchText, setVendorSearchText] = useState(() => {
    const match = vendors.find(v => v.id === request.vendorId);
    return match ? match.name : "";
  });
  const [vendorOrderQuantity, setVendorOrderQuantity] = useState(request.vendorOrderQuantity || request.orderQuantity || "");
  const [currency, setCurrency] = useState(request.currency || "RMB");
  const [price, setPrice] = useState(request.priceRmb !== undefined && request.priceRmb !== null ? request.priceRmb : "");
  const [advance, setAdvance] = useState(request.advancePayment || "");
  const [edd, setEdd] = useState(request.vendorEdd || "");
  const [vendorReadyDate, setVendorReadyDate] = useState(request.vendorReadyDate || "");
  const [isMaterialRec, setIsMaterialRec] = useState(request.isMaterialRec || "No");
  const [actualReceivedDate, setActualReceivedDate] = useState(request.actualReceivedDate || "");
  const [cargoId, setCargoId] = useState(request.cargoId || "");
  const [photo, setPhoto] = useState(request.photo || "");
  const [notes, setNotes] = useState(request.notes || "");
  const [itemType, setItemType] = useState(request.itemType || "FG");
  const [type, setType] = useState(request.type || "Import");
  const [itemNature, setItemNature] = useState(request.itemNature || "Non Consumables");
  const [category, setCategory] = useState(cleanCategoryName(request.category) || "");
  const [itemsPerCarton, setItemsPerCarton] = useState(request.itemsPerCarton || "");
  const [showQuickVendorModal, setShowQuickVendorModal] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [inlineCancelReason, setInlineCancelReason] = useState("");
  const [editableCancelReason, setEditableCancelReason] = useState(request.cancellationReason || "");
  const isAlreadyCancelled = request.status === "Cancelled";

  // Lock order parameters if goods are currently in transit till received (Super Admin can override Vendor & Price)
  const isInTransit = Boolean(request.cargoId && request.isMaterialRec !== "Yes");
  const isSuperAdmin = currentUser?.role === "superadmin" || currentUser?.role === "owner";

  // Auto-calculated totals
  const effectiveQty = vendorOrderQuantity ? parseFloat(vendorOrderQuantity) : parseFloat(orderQuantity || request.orderQuantity || 1);
  const totalRmb = price !== "" ? parseFloat(price) * effectiveQty : (request.totalRmb || 0);
  const balanceRmb = price !== "" ? totalRmb - (advance ? parseFloat(advance) : 0) : 0;

  // Master Catalog & historical photo lookup
  const catalogPhoto = React.useMemo(() => {
    return getEffectivePhoto(request, items, requests);
  }, [request, items, requests]);

  // Active photo (custom uploaded or synced from catalog)
  const activePhoto = photo || catalogPhoto || "";

  // Auto-sync initial photo from catalog if request has no photo set
  React.useEffect(() => {
    if (catalogPhoto && !photo) {
      setPhoto(catalogPhoto);
    }
  }, [catalogPhoto, photo]);

  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const handlePhotoUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadToCloudinary(file, "makpower_photos");
      setPhoto(url);

      const modelLower = (model || request.model || "").trim().toLowerCase();
      const existingItem = (items || []).find(i => (i.name || i.model || "").trim().toLowerCase() === modelLower);
      if (existingItem && onUpdateItem) {
        onUpdateItem({ ...existingItem, photo: url });
      } else if (onAddItem) {
        onAddItem({
          id: `item-${Date.now()}`,
          name: model || request.model,
          category: cleanCategoryName(category || request.category || ""),
          itemType: itemType || "FG",
          type: type || "Import",
          itemNature: itemNature || "Non Consumables",
          photo: url
        });
      }
    } catch (err) {
      console.error("Photo upload failed:", err);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isInTransit && !isSuperAdmin) return;
    const matched = vendors.find(v => v.id === vendorId || v.name.toLowerCase() === vendorSearchText.trim().toLowerCase());
    const finalVendorId = matched ? matched.id : vendorId;
    const origQty = parseInt(orderQuantity || request.orderQuantity || 1, 10);
    const vOrderQty = vendorOrderQuantity ? parseInt(vendorOrderQuantity, 10) : origQty;
    const priceNum = price !== "" ? parseFloat(price) : (request.priceRmb || 0);
    const totalCalc = priceNum ? priceNum * vOrderQty : 0;
    const advanceNum = advance ? parseFloat(advance) : 0;

    onSave({
      ...request,
      status: isAlreadyCancelled ? "Cancelled" : (request.status || "Active"),
      cancellationReason: isAlreadyCancelled ? editableCancelReason : (request.cancellationReason || ""),
      cancelledAt: isAlreadyCancelled ? request.cancelledAt : "",
      cancelledBy: isAlreadyCancelled ? request.cancelledBy : "",
      cancelledByName: isAlreadyCancelled ? request.cancelledByName : "",
      model: model.trim() || request.model,
      orderDate: orderDate || request.orderDate,
      orderQuantity: origQty,
      vendorOrderQuantity: vOrderQty,
      cargoPickedQty: (isInTransit && isSuperAdmin) ? vOrderQty : (request.cargoPickedQty || vOrderQty),
      itemType: itemType,
      type: type,
      itemNature: itemNature,
      category: cleanCategoryName(category),
      vendorId: finalVendorId,
      currency: currency,
      priceRmb: priceNum,
      totalRmb: totalCalc,
      advancePayment: advanceNum,
      balancePayment: totalCalc - advanceNum,
      vendorEdd: edd,
      vendorEddHistory: (() => {
        if (!edd || edd === request.vendorEdd) return request.vendorEddHistory;
        const prevHist = Array.isArray(request.vendorEddHistory)
          ? request.vendorEddHistory
          : (() => { try { return JSON.parse(request.vendorEddHistory || "[]"); } catch (e) { return []; } })();
        let delayDays = 0;
        if (request.vendorEdd && edd) {
          const d1 = new Date(request.vendorEdd);
          const d2 = new Date(edd);
          if (!isNaN(d1) && !isNaN(d2)) {
            delayDays = Math.ceil((d2 - d1) / (1000 * 60 * 60 * 24));
          }
        }
        return [
          ...prevHist,
          {
            edd,
            previousEdd: request.vendorEdd || null,
            postponedDays: delayDays > 0 ? delayDays : 0,
            reason: isInTransit && isSuperAdmin ? "Super Admin Override (In Transit)" : "Updated via Order Edit modal",
            changedBy: currentUser?.name || currentUser?.id || "Staff",
            changedAt: new Date().toISOString()
          }
        ];
      })(),
      vendorReadyDate: vendorReadyDate || (cargoId ? (cargos.find(c => c.id === cargoId)?.cargoShippingDate || new Date().toISOString().split("T")[0]) : ""),
      isMaterialRec: isMaterialRec,
      actualReceivedDate: isMaterialRec === "Yes" ? (actualReceivedDate || new Date().toISOString().split("T")[0]) : "",
      cargoId: cargoId,
      itemsPerCarton: itemsPerCarton !== "" ? parseInt(itemsPerCarton, 10) : request.itemsPerCarton,
      totalCartons: (itemsPerCarton !== "" && parseInt(itemsPerCarton, 10) > 0)
        ? Math.ceil(vOrderQty / parseInt(itemsPerCarton, 10))
        : request.totalCartons,
      photo: activePhoto,
      notes: notes,
      purchaseUpdated: request.purchaseUpdated || "No",
      purchaseUpdatedAt: request.purchaseUpdatedAt || "",
      purchaseUpdatedBy: request.purchaseUpdatedBy || "",
      purchaseUpdatedById: request.purchaseUpdatedById || "",
      pricedAt: priceNum ? (request.pricedAt || new Date().toISOString()) : "",
      vendorAssignedAt: finalVendorId ? (request.vendorAssignedAt || new Date().toISOString()) : "",
      vendorAssignedBy: finalVendorId ? (request.vendorAssignedBy || currentUser?.id || "") : "",
      vendorAssignedByName: finalVendorId ? (request.vendorAssignedByName || currentUser?.name || currentUser?.role || "Purchaser") : ""
    });
  };

  return (
    <div className="modal-overlay">
      <div className="glass-panel modal-content" style={{ maxWidth: "780px", width: "95%", maxHeight: "90vh", overflowY: "auto" }}>
        
        {/* Modal Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--border-glass)", paddingBottom: "12px", marginBottom: "16px" }}>
          <div>
            <h3 style={{ fontSize: "1.4rem", fontWeight: 700, color: "var(--primary)", margin: 0, display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              Edit Order Details — {request.model}
              {isAlreadyCancelled && (
                <span className="badge badge-rejected" style={{ fontSize: "0.75rem", padding: "4px 10px", background: "#ef4444", color: "#fff" }}>
                  CANCELLED
                </span>
              )}
              {isInTransit && (
                isSuperAdmin ? (
                  <span className="badge badge-warning" style={{ fontSize: "0.72rem", background: "rgba(245, 158, 11, 0.2)", color: "#f59e0b", border: "1px solid rgba(245, 158, 11, 0.4)", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                    <ShieldAlert size={12} /> Dispatched (Super Admin Override Active)
                  </span>
                ) : (
                  <span className="badge badge-cargo" style={{ fontSize: "0.72rem" }}><Lock size={12} /> In Transit (Locked)</span>
                )
              )}
            </h3>
            <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginTop: "4px", margin: 0 }}>
              Update all order parameters for any workflow step (Requisition, Pricing, Vendor Ready, Cargo & Receipt).
            </p>
          </div>
          <button onClick={onClose} className="btn btn-secondary btn-sm">Close</button>
        </div>

        {isInTransit && (
          isSuperAdmin ? (
            <div style={{ background: "rgba(56, 189, 248, 0.12)", border: "1px solid rgba(56, 189, 248, 0.35)", borderRadius: "8px", padding: "12px 16px", marginBottom: "16px", display: "flex", alignItems: "center", gap: "10px", color: "#38bdf8", fontSize: "0.88rem", fontWeight: 600 }}>
              <ShieldCheck size={18} />
              <span>This order is currently In Transit in Cargo <strong>{request.cargoId}</strong>. As Super Admin, you are permitted to edit the <strong>Vendor</strong>, <strong>Confirmed Vendor Qty</strong> and <strong>Commercial Price</strong> after dispatch.</span>
            </div>
          ) : (
            <div style={{ background: "rgba(245, 158, 11, 0.12)", border: "1px solid rgba(245, 158, 11, 0.35)", borderRadius: "8px", padding: "12px 16px", marginBottom: "16px", display: "flex", alignItems: "center", gap: "10px", color: "#f59e0b", fontSize: "0.88rem", fontWeight: 600 }}>
              <Lock size={18} />
              <span>This order is currently In Transit in Cargo <strong>{request.cargoId}</strong>. Order parameters are locked and cannot be modified until received at the warehouse.</span>
            </div>
          )
        )}

        {/* CANCELLATION DETAILS SECTION (IF CANCELLED) */}
        {isAlreadyCancelled && (
          <div style={{
            background: "rgba(239, 68, 68, 0.12)",
            border: "1px solid rgba(239, 68, 68, 0.4)",
            borderRadius: "8px",
            padding: "14px 16px",
            marginBottom: "16px"
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#f87171", fontWeight: 700, fontSize: "1rem" }}>
                <XCircle size={20} />
                <span>Cancelled Order Information</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Do you want to re-activate this cancelled order back to Active status?")) {
                    onSave({
                      ...request,
                      status: "Active",
                      cancellationReason: "",
                      cancelledAt: "",
                      cancelledBy: "",
                      cancelledByName: ""
                    });
                  }
                }}
                className="btn btn-secondary btn-sm"
                style={{ fontSize: "0.75rem", padding: "3px 10px", background: "rgba(16, 185, 129, 0.15)", color: "#10b981", border: "1px solid rgba(16, 185, 129, 0.3)" }}
                title="Restore order to Active"
              >
                Reactivate Order
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px", fontSize: "0.86rem", background: "rgba(0,0,0,0.25)", padding: "10px 14px", borderRadius: "6px", border: "1px solid rgba(239, 68, 68, 0.2)" }}>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.75rem" }}>📅 Cancel Date:</span>
                <strong style={{ color: "#f87171", fontSize: "0.95rem" }}>{formatCancelDate(request.cancelledAt)}</strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.75rem" }}>⏰ Cancel Time:</span>
                <strong style={{ color: "var(--text-main)", fontSize: "0.95rem" }}>{formatCancelTime(request.cancelledAt)}</strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.75rem" }}>👤 Cancelled By:</span>
                <strong style={{ color: "var(--text-main)", fontSize: "0.95rem" }}>{request.cancelledByName || request.cancelledBy || "—"}</strong>
              </div>
            </div>

            <div style={{ marginTop: "10px" }}>
              <label className="form-label" style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "4px" }}>
                Cancel Reason:
              </label>
              <input
                type="text"
                className="form-control"
                value={editableCancelReason}
                onChange={e => setEditableCancelReason(e.target.value)}
                placeholder="Reason for cancellation..."
                style={{ fontSize: "0.85rem" }}
              />
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          
          {/* SECTION 1: BASIC REQUISITION DETAILS */}
          <div className="glass-panel" style={{ padding: "14px", background: "rgba(15, 23, 42, 0.4)", borderRadius: "8px", border: "1px solid var(--border-glass)" }}>
            <h4 style={{ fontSize: "0.95rem", color: "#38bdf8", marginBottom: "10px", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              1. Basic Requisition Details
            </h4>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Item Name / Model</label>
                <input 
                  type="text" 
                  className="form-control" 
                  value={model} 
                  onChange={e => setModel(e.target.value)} 
                  disabled={isInTransit}
                  required 
                />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Order Date</label>
                <input 
                  type="date" 
                  className="form-control" 
                  value={orderDate} 
                  onChange={e => setOrderDate(e.target.value)} 
                  disabled={isInTransit}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Original Requested Qty (Pcs)</label>
                <input 
                  type="number" 
                  className="form-control" 
                  value={orderQuantity} 
                  onChange={e => setOrderQuantity(e.target.value)} 
                  disabled={isInTransit}
                  min="1"
                  required 
                />
              </div>
            </div>
          </div>

          {/* SECTION 2: ITEM CLASSIFICATION */}
          <div className="glass-panel" style={{ padding: "14px", background: "rgba(15, 23, 42, 0.4)", borderRadius: "8px", border: "1px solid var(--border-glass)" }}>
            <h4 style={{ fontSize: "0.95rem", color: "#38bdf8", marginBottom: "10px", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              2. Item Classification & Category
            </h4>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "12px" }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Item Type (FG / RM)</label>
                <select className="form-control" value={itemType} onChange={e => setItemType(e.target.value)} disabled={isInTransit}>
                  <option value="FG">FG (Finished Goods)</option>
                  <option value="RM">RM (Raw Material)</option>
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Source Type</label>
                <select className="form-control" value={type} onChange={e => setType(e.target.value)} disabled={isInTransit}>
                  <option value="Import">Import</option>
                  <option value="Local">Local</option>
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Item Nature</label>
                <select className="form-control" value={itemNature} onChange={e => setItemNature(e.target.value)} disabled={isInTransit}>
                  <option value="Non Consumables">Non Consumables</option>
                  <option value="Consumables">Consumables</option>
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Category</label>
                <input type="text" className="form-control" placeholder="e.g. Battery" value={category} onChange={e => setCategory(e.target.value)} disabled={isInTransit} />
              </div>
            </div>
          </div>

          {/* SECTION 3: COMMERCIAL & VENDOR (STEP 1 & 2) */}
          <div className="glass-panel" style={{ padding: "14px", background: "rgba(15, 23, 42, 0.4)", borderRadius: "8px", border: "1px solid var(--border-glass)" }}>
            <h4 style={{ fontSize: "0.95rem", color: "#38bdf8", marginBottom: "10px", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              3. Commercial & Vendor Specifications (Step 1 & Step 2)
            </h4>
            
            {/* Vendor */}
            <div className="form-group" style={{ marginBottom: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                <label className="form-label" style={{ margin: 0 }}>Vendor / Supplier</label>
                {onAddVendor && (!isInTransit || isSuperAdmin) && (
                  <button type="button" onClick={() => setShowQuickVendorModal(true)} style={{ color: "#38bdf8", background: "none", border: "none", cursor: "pointer", fontSize: "0.8rem", fontWeight: 600 }}>
                    + Create New Vendor
                  </button>
                )}
              </div>
              <CustomSelect
                value={vendorId}
                onChange={(val, opt) => {
                  setVendorId(val);
                  setVendorSearchText(opt?.label || "");
                }}
                options={(vendors || [])
                  .filter(v => String(v.status || "Active").trim().toLowerCase() !== "inactive")
                  .map(v => ({
                    value: v.id,
                    label: v.name,
                    sublabel: v.contactPerson ? `${v.contactPerson}${v.phone ? ` • ${v.phone}` : ""}` : undefined
                  }))}
                placeholder="Type or Select Vendor..."
                searchable={true}
                clearable={true}
                disabled={isInTransit && !isSuperAdmin}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Confirmed Vendor Qty (Pcs)</label>
                <input 
                  type="number"
                  className="form-control"
                  placeholder={`Req: ${orderQuantity || request.orderQuantity}`}
                  value={vendorOrderQuantity}
                  onChange={e => setVendorOrderQuantity(e.target.value)}
                  disabled={isInTransit && !isSuperAdmin}
                  min="1"
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Currency</label>
                <select className="form-control" value={currency} onChange={e => setCurrency(e.target.value)} disabled={isInTransit && !isSuperAdmin}>
                  <option value="RMB">RMB (¥)</option>
                  <option value="USD">USD ($)</option>
                  <option value="INR">INR (₹)</option>
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Price Per Unit ({currency})</label>
                <input 
                  type="number" 
                  className="form-control" 
                  placeholder="Price..." 
                  value={price} 
                  onChange={e => setPrice(e.target.value)} 
                  disabled={isInTransit && !isSuperAdmin}
                  step="any"
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Calculated Total ({currency})</label>
                <input type="text" className="form-control" value={`${getCurrencySymbol(currency)}${totalRmb.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} disabled />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Advance Payment ({currency})</label>
                <input type="number" className="form-control" value={advance} onChange={e => setAdvance(e.target.value)} disabled={isInTransit && !isSuperAdmin} min="0" step="any" />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Vendor EDD (Delivery Date)</label>
                <input type="date" className="form-control" value={edd} onChange={e => setEdd(e.target.value)} disabled={isInTransit} />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Vendor Ready Date (Step 2)</label>
                <input type="date" className="form-control" value={vendorReadyDate} onChange={e => setVendorReadyDate(e.target.value)} disabled={isInTransit} />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Items Per Carton (Carton Size)</label>
                <input 
                  type="number" 
                  className="form-control" 
                  placeholder="Pcs/ctn" 
                  value={itemsPerCarton} 
                  onChange={e => setItemsPerCarton(e.target.value)} 
                  disabled={isInTransit} 
                  min="1" 
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Calculated Cartons</label>
                <input 
                  type="text" 
                  className="form-control" 
                  value={itemsPerCarton && parseInt(itemsPerCarton, 10) > 0 ? `📦 ${Math.ceil(effectiveQty / parseInt(itemsPerCarton, 10))} Cartons` : "—"} 
                  disabled 
                  style={{ fontWeight: 700, color: "var(--warning, #f59e0b)" }}
                />
              </div>
            </div>
          </div>

          {/* SECTION 4: CARGO LOGISTICS & RECEIPT (STEP 3, 4, 5) */}
          <div className="glass-panel" style={{ padding: "14px", background: "rgba(15, 23, 42, 0.4)", borderRadius: "8px", border: "1px solid var(--border-glass)" }}>
            <h4 style={{ fontSize: "0.95rem", color: "#38bdf8", marginBottom: "10px", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              4. Cargo Shipment & Warehouse Receipt (Step 3, 4 & 5)
            </h4>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Assigned Cargo Shipment</label>
                <select className="form-control" value={cargoId} onChange={e => setCargoId(e.target.value)} disabled={isInTransit}>
                  <option value="">No Cargo (Not yet assigned)</option>
                  {cargoId && !cargos.some(c => isCargoMatch(cargoId, c)) && (
                    <option value={cargoId}>
                      📦 {cargoId} — Assigned Cargo
                    </option>
                  )}
                  {cargos.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.id} — {c.cargoDetail || "Cargo Shipment"} ({c.modeOfTransport || "Sea"})
                    </option>
                  ))}
                </select>
                {cargoId && (
                  <div style={{ fontSize: "0.75rem", color: "#38bdf8", marginTop: "4px", fontWeight: 600 }}>
                    📦 Active Cargo: {cargoId}
                  </div>
                )}
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Material Received at Warehouse?</label>
                <select className="form-control" value={isMaterialRec} onChange={e => setIsMaterialRec(e.target.value)} disabled={isInTransit}>
                  <option value="No">No - In Transit / Pending</option>
                  <option value="Yes">Yes - Received at Warehouse</option>
                </select>
              </div>

              {isMaterialRec === "Yes" && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" style={{ fontSize: "0.78rem" }}>Actual Receipt Date</label>
                  <input type="date" className="form-control" value={actualReceivedDate} onChange={e => setActualReceivedDate(e.target.value)} disabled={isInTransit} />
                </div>
              )}
            </div>
          </div>

          {/* SECTION 5: MEDIA & NOTES */}
          <div className="glass-panel" style={{ padding: "14px", background: "rgba(15, 23, 42, 0.4)", borderRadius: "8px", border: "1px solid var(--border-glass)" }}>
            <h4 style={{ fontSize: "0.95rem", color: "#38bdf8", marginBottom: "10px", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              5. Product Image & Purchaser Notes
            </h4>
            
            <div className="form-group" style={{ marginBottom: "12px" }}>
              <label className="form-label" style={{ fontSize: "0.78rem" }}>Product Photo</label>
              {activePhoto ? (
                <div style={{ display: "flex", gap: "14px", alignItems: "center" }}>
                  <img src={activePhoto} alt={model} style={{ width: "64px", height: "64px", borderRadius: "8px", objectFit: "cover", border: "1px solid var(--primary)" }} />
                  {!isInTransit && (
                    <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
                      Change Photo
                      <input type="file" accept="image/*" onChange={handlePhotoUpload} disabled={uploadingPhoto} style={{ display: "none" }} />
                    </label>
                  )}
                </div>
              ) : (
                !isInTransit && (
                  <label className="doc-upload-btn" style={{ padding: "8px", fontSize: "0.8rem", cursor: "pointer" }}>
                    Upload Product Photo
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} disabled={uploadingPhoto} style={{ display: "none" }} />
                  </label>
                )
              )}
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ fontSize: "0.78rem" }}>Purchaser Internal Notes</label>
              <textarea className="form-control" rows="2" value={notes} onChange={e => setNotes(e.target.value)} disabled={isInTransit && !isSuperAdmin} placeholder="Internal notes, wire payment details, production tracking comments..." />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginTop: "12px", borderTop: "1px solid var(--border-glass)", paddingTop: "14px" }}>
            <div>
              {!isAlreadyCancelled && !isInTransit && (
                <button
                  type="button"
                  onClick={() => setIsCancelling(prev => !prev)}
                  className="btn btn-danger btn-sm"
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "rgba(239, 68, 68, 0.18)", border: "1px solid rgba(239, 68, 68, 0.4)", color: "#f87171" }}
                  title="Cancel this order item"
                >
                  <XCircle size={14} /> {isCancelling ? "Cancel Action" : "Cancel This Item"}
                </button>
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button type="button" onClick={onClose} className="btn btn-secondary">Close</button>
              {(!isInTransit || isSuperAdmin) ? (
                <button type="submit" className="btn btn-primary" style={{ padding: "8px 24px", fontWeight: 700 }}>
                  {isInTransit && isSuperAdmin ? "Save Changes (Super Admin Override)" : "Save All Changes"}
                </button>
              ) : (
                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#f59e0b", fontSize: "0.85rem", fontWeight: 600, padding: "8px 14px", background: "rgba(245, 158, 11, 0.1)", border: "1px solid rgba(245, 158, 11, 0.25)", borderRadius: "6px" }}>
                  <Lock size={14} /> Locked While In Freight Transit
                </span>
              )}
            </div>
          </div>

          {/* Inline Cancel Reason Prompt if user clicked Cancel This Item */}
          {isCancelling && !isAlreadyCancelled && (
            <div style={{ background: "rgba(239, 68, 68, 0.1)", border: "1px solid rgba(239, 68, 68, 0.35)", borderRadius: "8px", padding: "14px", marginTop: "4px" }}>
              <div style={{ fontWeight: 700, color: "#f87171", fontSize: "0.92rem", marginBottom: "6px", display: "flex", alignItems: "center", gap: "6px" }}>
                <XCircle size={16} /> Confirm Order Cancellation
              </div>
              <p style={{ margin: "0 0 10px 0", fontSize: "0.82rem", color: "var(--text-muted)" }}>
                This order will be marked as Cancelled, removed from active workflows, and moved to the Cancelled Orders ledger.
              </p>
              <div style={{ marginBottom: "10px" }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>Cancellation Reason (Optional):</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="e.g. Budget cut, vendor out of stock, duplicate order..."
                  value={inlineCancelReason}
                  onChange={e => setInlineCancelReason(e.target.value)}
                  autoFocus
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button type="button" onClick={() => setIsCancelling(false)} className="btn btn-secondary btn-sm">Nevermind</button>
                <button
                  type="button"
                  onClick={() => {
                    const nowIso = new Date().toISOString();
                    if (onCancelOrder) {
                      onCancelOrder(request.id, inlineCancelReason);
                    } else {
                      onSave({
                        ...request,
                        status: "Cancelled",
                        cancellationReason: inlineCancelReason || "Cancelled in Order Details",
                        cancelledAt: nowIso,
                        cancelledBy: currentUser?.id || "",
                        cancelledByName: currentUser?.name || currentUser?.role || "Purchaser"
                      });
                    }
                  }}
                  className="btn btn-danger btn-sm"
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontWeight: 700 }}
                >
                  <XCircle size={14} /> Yes, Confirm Cancellation
                </button>
              </div>
            </div>
          )}
        </form>

        <QuickCreateVendorModal
          isOpen={showQuickVendorModal}
          onClose={() => setShowQuickVendorModal(false)}
          onAddVendor={onAddVendor}
          currentUser={currentUser}
          onVendorCreated={(newVendor) => {
            if (newVendor) {
              setVendorId(newVendor.id || "");
              setVendorSearchText(newVendor.name || "");
            }
          }}
        />
      </div>
    </div>
  );
}

// 2. DETAILED READ-ONLY VIEW MODAL (ALL 27 FIELDS)
function ViewRequestModal({ request, vendors, cargos, cargoCompanies = [], purchasers, items = [], requests = [], onClose, onEditOrder, onCancelOrder, onDeleteOrder, isAdmin, setEddModalConfig = () => {}, handleOpenDocument = () => {} }) {
  useModalEscape(onClose);
  const pName = purchasers.find(p => p.id === request.purchaserId)?.name || "Unknown";
  const vName = vendors.find(v => v.id === request.vendorId)?.name || "Unknown";
  
  // Find linked Cargo details
  const cargo = (cargos || []).find(c => isCargoMatch(request.cargoId, c)) || (request.cargoId ? {
    id: request.cargoId,
    cargoDetail: request.cargoDetail || request.cargoId,
    modeOfTransport: "Sea",
    isMaterialRec: request.isMaterialRec || "No",
    receivedDate: request.actualReceivedDate,
    cargoShippingDate: request.vendorReadyDate || request.orderDate
  } : null);
  const effectivePhoto = getEffectivePhoto(request, items, requests);

  // Stepper calculations
  let currentStep = 1; // Submitted
  if (request.priceRmb) currentStep = 2; // Priced
  if (request.cargoId) currentStep = 3; // In Cargo
  if (request.isMaterialRec === "Yes") currentStep = 4; // Received

  return (
    <div className="modal-overlay">
      <div className="glass-panel modal-content" style={{ maxWidth: "680px" }}>
        
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--border-glass)", paddingBottom: "14px", marginBottom: "20px" }}>
          <div>
            <h3 style={{ fontSize: "1.4rem", fontWeight: 700, margin: 0 }}>Requisition Details: {request.model}</h3>
            <p style={{ color: "#38bdf8", fontSize: "0.9rem", fontWeight: 700, marginTop: "4px", margin: 0 }}>
              📅 Order Date: {request.orderDate || "—"}
            </p>
          </div>
          <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            {request.status === "Cancelled" && (
              <span className="badge badge-rejected" style={{ fontSize: "0.8rem", padding: "6px 12px" }}>CANCELLED</span>
            )}
            {onEditOrder && (
              <button 
                type="button" 
                onClick={() => onEditOrder(request)} 
                className="btn btn-primary btn-sm"
                style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                title="Edit Order Details"
              >
                <Edit3 size={14} /> Edit Order
              </button>
            )}
            {onCancelOrder && request.status !== "Cancelled" && (
              <button onClick={() => onCancelOrder(request)} className="btn btn-danger btn-sm">
                <XCircle size={14} /> Cancel Order
              </button>
            )}
            <button onClick={onClose} className="btn btn-secondary btn-sm">Close</button>
          </div>
        </div>

        {/* Cancellation Details Section if Cancelled */}
        {request.status === "Cancelled" && (
          <div style={{
            background: "rgba(239, 68, 68, 0.12)",
            border: "1px solid rgba(239, 68, 68, 0.35)",
            borderRadius: "8px",
            padding: "12px 16px",
            marginBottom: "18px"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#f87171", fontWeight: 700, fontSize: "0.95rem", marginBottom: "8px" }}>
              <XCircle size={18} />
              <span>Status: Cancelled Order</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px", fontSize: "0.85rem", background: "rgba(0,0,0,0.2)", padding: "8px 12px", borderRadius: "6px" }}>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.75rem" }}>📅 Cancel Date:</span>
                <strong style={{ color: "#f87171" }}>{formatCancelDate(request.cancelledAt)}</strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.75rem" }}>⏰ Cancel Time:</span>
                <strong style={{ color: "var(--text-main)" }}>{formatCancelTime(request.cancelledAt)}</strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block", fontSize: "0.75rem" }}>👤 Cancelled By:</span>
                <strong style={{ color: "var(--text-main)" }}>{request.cancelledByName || request.cancelledBy || "—"}</strong>
              </div>
            </div>
            {request.cancellationReason && (
              <div style={{ marginTop: "8px", fontSize: "0.85rem", borderTop: "1px solid rgba(239, 68, 68, 0.2)", paddingTop: "6px" }}>
                <span style={{ color: "var(--text-muted)", fontSize: "0.75rem" }}>Cancel Reason: </span>
                <span style={{ color: "var(--text-main)", fontWeight: 500 }}>{request.cancellationReason}</span>
              </div>
            )}
          </div>
        )}

        {/* Stepper progress */}
        <div className="stepper">
          <div className={`stepper-step ${currentStep >= 1 ? "completed" : ""}`}>
            <div className="stepper-dot">{currentStep > 1 ? "✓" : "1"}</div>
            <div>Step 1: Submitted</div>
          </div>
          <div className={`stepper-step ${currentStep >= 2 ? (currentStep === 2 ? "active" : "completed") : ""}`}>
            <div className="stepper-dot">{currentStep > 2 ? "✓" : "2"}</div>
            <div>Step 2: Priced</div>
          </div>
          <div className={`stepper-step ${currentStep >= 3 ? (currentStep === 3 ? "active" : "completed") : ""}`}>
            <div className="stepper-dot">{currentStep > 3 ? "✓" : "3"}</div>
            <div>Step 3: In Cargo</div>
          </div>
          <div className={`stepper-step ${currentStep >= 4 ? "completed" : ""}`}>
            <div className="stepper-dot">4</div>
            <div>Step 4: Received</div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "24px" }}>
          {/* Column A: Purchase details */}
          <div>
            <h4 style={{ color: "var(--primary)", fontSize: "1rem", borderBottom: "1px solid var(--border-glass)", paddingBottom: "6px", marginBottom: "10px" }}>
              Order & Payments
            </h4>
            <div className="details-list">
              <div className="details-term">Order Date:</div><div className="details-def" style={{ fontWeight: 700, color: "#38bdf8" }}>📅 {request.orderDate || "—"}</div>
              <div className="details-term">Entry By:</div><div className="details-def">{request.entryBy || "—"}</div>
              <div className="details-term">Purchaser:</div><div className="details-def">{pName}</div>
              <div className="details-term">Vendor:</div><div className="details-def">{vName}</div>
              <div className="details-term">Item Name:</div><div className="details-def" style={{ fontWeight: 600 }}>{request.model}</div>
              <div className="details-term">Item Type:</div><div className="details-def" style={{ fontWeight: 700, color: "var(--primary)" }}>{request.itemType || "FG"}</div>
              <div className="details-term">Item Nature:</div><div className="details-def">{request.itemNature || "—"}</div>
              <div className="details-term">Category:</div><div className="details-def">{cleanCategoryName(request.category) || "—"}</div>
              <div className="details-term">Quantity:</div><div className="details-def">{request.orderQuantity}</div>
              <div className="details-term">Type:</div><div className="details-def">{request.type || "Import"}</div>
              <div className="details-term">Required By Date:</div><div className="details-def">{request.requiredByDate || "—"}</div>
              <div className="details-term">Currency:</div><div className="details-def">{request.currency || "RMB"}</div>
              <div className="details-term">Price per unit:</div><div className="details-def">{request.priceRmb ? `${getCurrencySymbol(request.currency)}${request.priceRmb}` : "—"}</div>
              <div className="details-term">Total Price:</div><div className="details-def">{request.totalRmb ? `${getCurrencySymbol(request.currency)}${Number(request.totalRmb).toLocaleString()}` : "—"}</div>
              <div className="details-term">Advance Payment:</div><div className="details-def">{request.advancePayment ? `${getCurrencySymbol(request.currency)}${Number(request.advancePayment).toLocaleString()}` : "—"}</div>
              <div className="details-term">Balance Payment:</div><div className="details-def">{request.balancePayment ? `${getCurrencySymbol(request.currency)}${Number(request.balancePayment).toLocaleString()}` : "—"}</div>
              <div className="details-term">Items Per Carton:</div><div className="details-def">{request.itemsPerCarton ? `${request.itemsPerCarton} Pcs/Ctn` : "—"}</div>
              <div className="details-term">Total Cartons:</div><div className="details-def" style={{ fontWeight: 700, color: "var(--warning, #f59e0b)" }}>{calculateItemCartons(request) ? `📦 ${calculateItemCartons(request)} Cartons` : "—"}</div>
              <div className="details-term">Vendor EDD:</div>
              <div className="details-def" style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span>{request.vendorEdd || "—"}</span>
                {request.isMaterialRec !== "Yes" && request.status !== "Cancelled" && (
                  <button
                    type="button"
                    onClick={() => {
                      setEddModalConfig({ isOpen: true, type: "vendor", item: request });
                    }}
                    className="btn btn-secondary btn-sm"
                    style={{ padding: "1px 8px", height: "24px", fontSize: "0.72rem", display: "inline-flex", alignItems: "center", gap: "4px" }}
                    title="Add / Revise Vendor EDD"
                  >
                    <Clock size={11} /> +EDD
                  </button>
                )}
                {(() => {
                  const history = Array.isArray(request.vendorEddHistory)
                    ? request.vendorEddHistory
                    : (() => {
                        try { return JSON.parse(request.vendorEddHistory || "[]"); } catch (e) { return []; }
                      })();
                  if (!history || history.length === 0) return null;
                  const totalSlip = history.reduce((acc, h) => acc + (parseInt(h.postponedDays || 0) || 0), 0);
                  return (
                    <span style={{ marginLeft: "4px", fontSize: "0.74rem", color: totalSlip > 0 ? "var(--danger)" : "var(--primary)", fontWeight: 600 }}>
                      (⚠️ Rescheduled {history.length} time{history.length > 1 ? "s" : ""}, {totalSlip > 0 ? `+${totalSlip}d delayed` : `${totalSlip}d`})
                    </span>
                  );
                })()}
              </div>
              <div className="details-term">Received?</div><div className="details-def" style={{ fontWeight: 600, color: request.isMaterialRec === "Yes" ? "var(--success)" : "var(--danger)" }}>{request.isMaterialRec}</div>
              {request.actualReceivedDate && (
                <>
                  <div className="details-term">Received Date:</div>
                  <div className="details-def">{request.actualReceivedDate}</div>
                </>
              )}
              {request.cargoReceivedByName && (
                <>
                  <div className="details-term">Received By:</div>
                  <div className="details-def" style={{ color: "var(--success)", fontWeight: 600 }}>
                    {request.cargoReceivedByName}
                    {request.cargoReceivedBy && request.cargoReceivedBy !== request.purchaserId ? " (Manager / Proxy)" : ""}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Column B: Cargo Logistics & Documents */}
          <div>
            <h4 style={{ color: "var(--secondary)", fontSize: "1rem", borderBottom: "1px solid var(--border-glass)", paddingBottom: "6px", marginBottom: "10px" }}>
              Cargo & Logistics
            </h4>
            {cargo ? (
              <div className="details-list">
                <div className="details-term">Cargo Code:</div><div className="details-def" style={{ fontWeight: 600 }}>{cargo.cargoDetail || cargo.cargoMark || "Shipment"}</div>
                <div className="details-term">Cargo Order Date:</div><div className="details-def">{cargo.cargoOrderDate || "—"}</div>
                <div className="details-term">Cargo Detail:</div><div className="details-def">{cargo.cargoDetail || "—"}</div>
                <div className="details-term">Cargo Cost:</div><div className="details-def">{cargo.cargoPrice ? `${getCurrencySymbol(cargo.currency)}${cargo.cargoPrice} (${cargo.cargoPriceUom || "Total"})` : "—"}</div>
                <div className="details-term">{cargo.cargoPriceUom === "per Pc" ? "Total Pieces:" : cargo.cargoPriceUom === "per KG" ? "Weight (KG):" : cargo.cargoPriceUom === "per Carton" ? "Billing Cartons:" : "Volume (CBM):"}</div><div className="details-def">{cargo.cbmPackingList ? `${cargo.cbmPackingList} ${getCargoUomUnit(cargo.cargoPriceUom, "CBM")}` : "—"}</div>
                <div className="details-term">Total Cargo Cartons:</div><div className="details-def" style={{ fontWeight: 700, color: "var(--warning, #f59e0b)" }}>📦 {calculateCargoTotalCartons(cargo, requests)} Cartons</div>
                <div className="details-term">Total Cargo Price:</div><div className="details-def">{calculateTotalCargoPrice(cargo) ? `${getCurrencySymbol(cargo.currency)}${Number(calculateTotalCargoPrice(cargo)).toLocaleString()}` : "—"}</div>
                <div className="details-term">Transport Mode:</div><div className="details-def" style={{ fontWeight: 600 }}>{cargo.modeOfTransport || "—"}</div>
                <div className="details-term">Cargo Company:</div><div className="details-def">{cargoCompanies.find(cc => cc.id === cargo.cargoCompanyId)?.name || cargo.cargoDetail || "—"}</div>
                <div className="details-term">Shipping Date:</div><div className="details-def">{cargo.cargoShippingDate || "—"}</div>
                <div className="details-term">Cargo ETA:</div>
                <div className="details-def">
                  <span>{cargo.cargoEta || "—"}</span>
                  {(() => {
                    const history = Array.isArray(cargo.cargoEtaHistory)
                      ? cargo.cargoEtaHistory
                      : (() => {
                          try { return JSON.parse(cargo.cargoEtaHistory || "[]"); } catch (e) { return []; }
                        })();
                    if (!history || history.length === 0) return null;
                    const totalSlip = history.reduce((acc, h) => acc + (parseInt(h.postponedDays || 0) || 0), 0);
                    return (
                      <span style={{ marginLeft: "8px", fontSize: "0.74rem", color: totalSlip > 0 ? "var(--danger)" : "var(--primary)", fontWeight: 600 }}>
                        (⚠️ Rescheduled {history.length} time{history.length > 1 ? "s" : ""}, {totalSlip > 0 ? `+${totalSlip}d delayed` : `${totalSlip}d`})
                      </span>
                    );
                  })()}
                </div>
                {request.cargoAssignedByName && (
                  <>
                    <div className="details-term">Cargo Assigned By:</div>
                    <div className="details-def" style={{ fontWeight: 600, color: "#38bdf8" }}>
                      {request.cargoAssignedByName}
                      {request.cargoAssignedBy && request.cargoAssignedBy !== request.purchaserId ? " (Manager / Proxy)" : ""}
                    </div>
                  </>
                )}
                {request.cargoReceivedByName && (
                  <>
                    <div className="details-term">Material Received By:</div>
                    <div className="details-def" style={{ fontWeight: 600, color: "var(--success)" }}>
                      {request.cargoReceivedByName}
                      {request.cargoReceivedBy && request.cargoReceivedBy !== request.purchaserId ? " (Manager / Proxy)" : ""}
                    </div>
                  </>
                )}
                <div className="details-term">Packing List:</div>
                <div className="details-def">
                  {(cargo.packingListFile && cargo.packingListData) ? (
                    <button
                      type="button"
                      onClick={() => handleOpenDocument(cargo, "Packing List", cargo.packingListFile, cargo.packingListData, "packingListFile", "packingListData")}
                      title={`Click to open ${cargo.packingListFile}`}
                      className="doc-link-btn"
                      style={{ background: "rgba(56, 189, 248, 0.12)", border: "1px solid rgba(56, 189, 248, 0.35)", padding: "2px 8px", borderRadius: "4px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--primary, #38bdf8)", fontSize: "0.85rem", fontWeight: 500 }}
                    >
                      📄 {cargo.packingListFile} <ExternalLink size={12} />
                    </button>
                  ) : "—"}
                </div>
                <div className="details-term">Invoice:</div>
                <div className="details-def">
                  {(cargo.invoiceFile && cargo.invoiceData) ? (
                    <button
                      type="button"
                      onClick={() => handleOpenDocument(cargo, "Invoice", cargo.invoiceFile, cargo.invoiceData, "invoiceFile", "invoiceData")}
                      title={`Click to open ${cargo.invoiceFile}`}
                      className="doc-link-btn"
                      style={{ background: "rgba(56, 189, 248, 0.12)", border: "1px solid rgba(56, 189, 248, 0.35)", padding: "2px 8px", borderRadius: "4px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--primary, #38bdf8)", fontSize: "0.85rem", fontWeight: 500 }}
                    >
                      📄 {cargo.invoiceFile} <ExternalLink size={12} />
                    </button>
                  ) : "—"}
                </div>
                <div className="details-term">Cargo Receipt:</div>
                <div className="details-def">
                  {(cargo.cargoReceiptFile && cargo.cargoReceiptData) ? (
                    <button
                      type="button"
                      onClick={() => handleOpenDocument(cargo, "Cargo Receipt", cargo.cargoReceiptFile, cargo.cargoReceiptData, "cargoReceiptFile", "cargoReceiptData")}
                      title={`Click to open ${cargo.cargoReceiptFile}`}
                      className="doc-link-btn"
                      style={{ background: "rgba(56, 189, 248, 0.12)", border: "1px solid rgba(56, 189, 248, 0.35)", padding: "2px 8px", borderRadius: "4px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--primary, #38bdf8)", fontSize: "0.85rem", fontWeight: 500 }}
                    >
                      📄 {cargo.cargoReceiptFile} <ExternalLink size={12} />
                    </button>
                  ) : "—"}
                </div>
              </div>
            ) : (
              <div style={{ color: "var(--text-muted)", fontSize: "0.9rem", padding: "10px 0" }}>
                This item is not yet assigned to an active cargo shipment.
              </div>
            )}

            {/* Photo display */}
            {effectivePhoto && (
              <div style={{ marginTop: "20px" }}>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "6px" }}>Product Photo:</div>
                <a href={effectivePhoto} target="_blank" rel="noopener noreferrer" title="Click to view full photo">
                  <img src={effectivePhoto} className="photo-preview-large" alt="Product thumbnail" style={{ cursor: "pointer" }} />
                </a>
              </div>
            )}
          </div>
        </div>

        {request.notes && (
          <div style={{ marginTop: "20px", borderTop: "1px solid var(--border-glass)", paddingTop: "14px" }}>
            <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: "4px" }}>Internal logs / Notes:</div>
            <p style={{ fontSize: "0.9rem", fontStyle: "italic" }}>{request.notes}</p>
          </div>
        )}

      </div>
    </div>
  );
}

// 2b. CANCEL ORDER CONFIRMATION MODAL
function CancelOrderModal({ request, vendors, onClose, onConfirm }) {
  useModalEscape(onClose);
  const [reason, setReason] = useState("");
  const vName = vendors.find(v => v.id === request.vendorId)?.name || "—";

  return (
    <div className="modal-overlay">
      <div className="glass-panel modal-content" style={{ maxWidth: "480px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "20px" }}>
          <div style={{ background: "rgba(239,68,68,0.15)", borderRadius: "50%", padding: "10px", display: "flex" }}>
            <XCircle size={24} style={{ color: "var(--danger)" }} />
          </div>
          <div>
            <h3 style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--danger)" }}>Cancel Purchase Order</h3>
            <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>This action cannot be undone.</p>
          </div>
        </div>

        <div className="glass-panel" style={{ padding: "16px", marginBottom: "20px", background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.2)" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "0.9rem" }}>
            <div><span style={{ color: "var(--text-muted)" }}>Item:</span> <strong>{request.model}</strong></div>
            <div><span style={{ color: "var(--text-muted)" }}>Qty:</span> {request.orderQuantity}</div>
            <div><span style={{ color: "var(--text-muted)" }}>Vendor:</span> {vName}</div>
            <div><span style={{ color: "var(--text-muted)" }}>Order Date:</span> {request.orderDate}</div>
          </div>
        </div>

        <div className="form-group" style={{ marginBottom: "20px" }}>
          <label className="form-label">Cancellation Reason <span style={{ color: "var(--text-muted)" }}>(optional)</span></label>
          <textarea
            className="form-control"
            rows="3"
            placeholder="e.g. Procurement halted due to budget freeze, duplicate order, vendor non-compliance..."
            value={reason}
            onChange={e => setReason(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
          <button onClick={onClose} className="btn btn-secondary">Keep Order Active</button>
          <button 
            onClick={() => onConfirm(reason)}
            className="btn btn-danger"
          >
            <XCircle size={16} /> Confirm Cancellation
          </button>
        </div>
      </div>
    </div>
  );
}

// 2c. RECEIVE CARGO DATE MODAL
function ReceiveCargoModal({ cargo, requests, purchasers = [], onClose, onConfirm }) {
  useModalEscape(onClose);
  const [receiveDate, setReceiveDate] = useState(new Date().toISOString().split("T")[0]);
  const activeItems = requests.filter(r => r.status !== "Cancelled");

  const [itemReceiptMap, setItemReceiptMap] = useState(() => {
    const map = {};
    activeItems.forEach(r => {
      const expected = parseInt(r.cargoPickedQty || r.vendorOrderQuantity || r.orderQuantity || 0, 10);
      map[r.id] = {
        receivedQty: expected,
        shortageAction: "reorder" // 'reorder' (back to vendor) or 'cancel'
      };
    });
    return map;
  });

  const handleSetAllFull = () => {
    setItemReceiptMap(prev => {
      const updated = { ...prev };
      activeItems.forEach(r => {
        const expected = parseInt(r.cargoPickedQty || r.vendorOrderQuantity || r.orderQuantity || 0, 10);
        updated[r.id] = { ...(updated[r.id] || {}), receivedQty: expected, shortageAction: "reorder" };
      });
      return updated;
    });
  };

  const handleConfirm = () => {
    if (!receiveDate) return;
    const sanitizedMap = {};
    activeItems.forEach(r => {
      const expected = parseInt(r.cargoPickedQty || r.vendorOrderQuantity || r.orderQuantity || 0, 10);
      const info = itemReceiptMap[r.id] || {};
      const parsed = (info.receivedQty === "" || info.receivedQty == null)
        ? expected
        : (isNaN(parseInt(info.receivedQty, 10)) ? 0 : Math.max(0, parseInt(info.receivedQty, 10)));
      sanitizedMap[r.id] = {
        receivedQty: parsed,
        shortageAction: info.shortageAction || "reorder"
      };
    });
    onConfirm(receiveDate, sanitizedMap);
  };

  return (
    <div className="modal-overlay">
      <div className="glass-panel modal-content" style={{ maxWidth: "620px", width: "95%" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "16px" }}>
          <div style={{ background: "rgba(16,185,129,0.15)", borderRadius: "50%", padding: "10px", display: "flex" }}>
            <Check size={24} style={{ color: "var(--success)" }} />
          </div>
          <div style={{ flex: 1 }}>
            <h3 style={{ fontSize: "1.25rem", fontWeight: 700, margin: 0 }}>Confirm Cargo Receipt & Delivery Quantities</h3>
            <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", margin: "4px 0 0 0" }}>
              Cargo: <strong>{cargo.id}</strong> — {activeItems.length} item(s) &bull; <strong style={{ color: "#f59e0b" }}>📦 {calculateCargoTotalCartons(cargo, requests)} Cartons</strong>
            </p>
          </div>
        </div>

        <div className="glass-panel" style={{ padding: "14px", marginBottom: "18px", background: "rgba(16,185,129,0.05)", border: "1px solid rgba(16,185,129,0.2)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", flexWrap: "wrap", gap: "8px" }}>
            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.03em" }}>
              Item-Wise Delivery Quantities
            </div>
            <button
              type="button"
              onClick={handleSetAllFull}
              style={{
                background: "rgba(16, 185, 129, 0.15)",
                border: "1px solid rgba(16, 185, 129, 0.35)",
                color: "var(--success, #10b981)",
                borderRadius: "4px",
                padding: "2px 8px",
                fontSize: "0.75rem",
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              ✓ Set All Full Qty
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px", maxHeight: "280px", overflowY: "auto", paddingRight: "4px" }}>
            {activeItems.map(r => {
              const expected = parseInt(r.cargoPickedQty || r.vendorOrderQuantity || r.orderQuantity || 0, 10);
              const info = itemReceiptMap[r.id] || { receivedQty: expected, shortageAction: "reorder" };
              const currentRec = info.receivedQty;
              const recNum = currentRec === "" ? 0 : (parseInt(currentRec, 10) || 0);
              const shortage = Math.max(0, expected - recNum);
              const surplus = Math.max(0, recNum - expected);

              return (
                <div key={r.id} style={{ background: "var(--bg-input, #ffffff)", padding: "12px 14px", borderRadius: "8px", border: "1px solid var(--border-glass, #e2e8f0)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <strong style={{ color: "var(--text-main)", fontSize: "0.92rem" }}>{r.model}</strong>
                        {(r.purchaserId || r.purchaserName) && (
                          <span style={{ fontSize: "0.72rem", background: "rgba(56,189,248,0.12)", color: "#38bdf8", padding: "1px 6px", borderRadius: "4px", border: "1px solid rgba(56,189,248,0.25)" }}>
                            👤 {getPurchaserDisplayName(r, purchasers)}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginTop: "2px" }}>
                        Expected Cargo Qty: <strong style={{ color: "var(--text-main)" }}>{expected} Pcs</strong>
                        {calculateItemCartons(r) ? (
                          <span style={{ marginLeft: "6px", color: "#f59e0b", fontWeight: 700 }}>
                            &bull; 📦 {calculateItemCartons(r)} ctns ({r.itemsPerCarton || "—"} pcs/ctn)
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px" }}>
                      <span style={{ fontSize: "0.72rem", color: "var(--success, #10b981)", fontWeight: 700 }}>Actual Received Qty:</span>
                      <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <input 
                          type="number"
                          min="0"
                          style={{ width: "95px", padding: "4px 8px", fontSize: "0.85rem", fontWeight: 700, textAlign: "right" }}
                          className="form-control"
                          value={currentRec !== undefined ? currentRec : expected}
                          onChange={e => {
                            const val = e.target.value === "" ? "" : Math.max(0, parseInt(e.target.value, 10) || 0);
                            setItemReceiptMap(prev => ({
                              ...prev,
                              [r.id]: { ...(prev[r.id] || {}), receivedQty: val }
                            }));
                          }}
                          placeholder={String(expected)}
                        />
                        <button
                          type="button"
                          title="Set to full expected quantity"
                          onClick={() => setItemReceiptMap(prev => ({ ...prev, [r.id]: { ...(prev[r.id] || {}), receivedQty: expected } }))}
                          style={{
                            padding: "3px 6px",
                            fontSize: "0.7rem",
                            borderRadius: "4px",
                            border: "1px solid var(--border-glass, #cbd5e1)",
                            background: "var(--bg-card, #f8fafc)",
                            color: "var(--text-main)",
                            cursor: "pointer",
                            fontWeight: 600
                          }}
                        >
                          Full
                        </button>
                        <button
                          type="button"
                          title="Set to 0 (Not received)"
                          onClick={() => setItemReceiptMap(prev => ({ ...prev, [r.id]: { ...(prev[r.id] || {}), receivedQty: 0 } }))}
                          style={{
                            padding: "3px 6px",
                            fontSize: "0.7rem",
                            borderRadius: "4px",
                            border: "1px solid rgba(239, 68, 68, 0.3)",
                            background: "rgba(239, 68, 68, 0.08)",
                            color: "#ef4444",
                            cursor: "pointer",
                            fontWeight: 600
                          }}
                        >
                          0
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Shortage or Surplus indicators */}
                  {shortage > 0 && (
                    <div style={{ marginTop: "10px", paddingTop: "8px", borderTop: "1px dashed rgba(239,68,68,0.3)", display: "flex", flexDirection: "column", gap: "6px" }}>
                      <div style={{ fontSize: "0.78rem", color: "#f87171", fontWeight: 700 }}>
                        ⚠️ Shortage Detected: <strong>{shortage} Pcs missing</strong> ({recNum} of {expected} received)
                      </div>
                      <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
                        <label style={{ fontSize: "0.75rem", cursor: "pointer", display: "flex", alignItems: "center", gap: "4px", color: "var(--text-main)", fontWeight: 600 }}>
                          <input 
                            type="radio" 
                            name={`shortage_${r.id}`} 
                            checked={info.shortageAction === "reorder"}
                            onChange={() => setItemReceiptMap(prev => ({ ...prev, [r.id]: { ...prev[r.id], shortageAction: "reorder" } }))}
                          />
                          🔄 Re-order {shortage} Pcs to Vendor
                        </label>
                        <label style={{ fontSize: "0.75rem", cursor: "pointer", display: "flex", alignItems: "center", gap: "4px", color: "var(--text-muted)" }}>
                          <input 
                            type="radio" 
                            name={`shortage_${r.id}`} 
                            checked={info.shortageAction === "cancel"}
                            onChange={() => setItemReceiptMap(prev => ({ ...prev, [r.id]: { ...prev[r.id], shortageAction: "cancel" } }))}
                          />
                          🛑 Cancel {shortage} Pcs Shortage
                        </label>
                      </div>
                    </div>
                  )}

                  {surplus > 0 && (
                    <div style={{ marginTop: "8px", paddingTop: "6px", borderTop: "1px dashed rgba(16,185,129,0.3)", fontSize: "0.78rem", color: "#10b981", fontWeight: 600 }}>
                      ✨ Surplus/Excess Detected: <strong>+{surplus} Pcs extra</strong> ({recNum} received vs {expected} expected)
                    </div>
                  )}

                  {recNum === expected && (
                    <div style={{ marginTop: "6px", fontSize: "0.74rem", color: "#10b981", fontWeight: 500, display: "flex", alignItems: "center", gap: "4px" }}>
                      ✓ Full quantity received ({expected} Pcs)
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="form-group" style={{ marginBottom: "20px" }}>
          <label className="form-label" style={{ fontWeight: 600 }}>Date Received at Warehouse</label>
          <input
            type="date"
            className="form-control"
            value={receiveDate}
            onChange={e => setReceiveDate(e.target.value)}
            required
          />
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
          <button onClick={onClose} className="btn btn-secondary">Cancel</button>
          <button
            onClick={handleConfirm}
            disabled={!receiveDate}
            className="btn btn-success"
            style={{ fontWeight: 700 }}
          >
            <Check size={16} /> Confirm Receipt
          </button>
        </div>
      </div>
    </div>
  );
}

// ==================== EXCEL SHIPPING UPDATE & PARSER UTILITIES ====================
export const cleanModelStr = (s) => String(s || "").toLowerCase().replace(/[\s\-_/.]/g, "");

export const parseExcelShippingRowsAndMatch = (rawRows, availableItems = [], targetOrderDate = "") => {
  if (!rawRows || rawRows.length === 0) {
    throw new Error("Uploaded content is empty or contains no rows.");
  }

  // Find column indices
  let headerRowIdx = -1;
  let dateColIdx = -1;
  let itemColIdx = -1;
  let qtyColIdx = -1;
  let readyDateColIdx = -1;
  let priceColIdx = -1;

  for (let i = 0; i < Math.min(rawRows.length, 5); i++) {
    const row = rawRows[i];
    if (!Array.isArray(row)) continue;
    let foundItem = -1;
    let foundQty = -1;
    let foundPrice = -1;
    let foundDate = -1;
    let foundReadyDate = -1;

    row.forEach((cell, idx) => {
      const cStr = String(cell || "").toLowerCase().trim();
      if (foundReadyDate === -1 && (cStr.includes("ready") || cStr.includes("vendor ready"))) foundReadyDate = idx;
      if (foundDate === -1 && (cStr.includes("order date") || cStr.includes("date") || cStr === "d") && idx !== foundReadyDate) foundDate = idx;
      if (foundItem === -1 && (cStr.includes("model") || cStr.includes("item") || cStr.includes("name") || cStr === "e")) foundItem = idx;
      if (foundQty === -1 && (cStr.includes("qty") || cStr.includes("quantity") || cStr.includes("count") || cStr === "f")) foundQty = idx;
      if (foundPrice === -1 && (cStr.includes("price") || cStr.includes("rate") || cStr.includes("rmb") || cStr.includes("amount") || cStr.includes("cost") || cStr === "price rmb")) foundPrice = idx;
    });

    // Valid header if:
    // 1. Both item and qty are found (standard 2 or 3-column format: Item Name, Qty, Price)
    // 2. Or date and item are found (legacy 4-column format: Date, Item, Qty, Price)
    if ((foundItem !== -1 && foundQty !== -1) || (foundDate !== -1 && foundItem !== -1)) {
      headerRowIdx = i;
      itemColIdx = foundItem;
      qtyColIdx = foundQty;
      priceColIdx = foundPrice;
      dateColIdx = foundDate;
      readyDateColIdx = foundReadyDate;
      break;
    }
  }

  const dataRows = headerRowIdx !== -1 ? rawRows.slice(headerRowIdx + 1) : rawRows;

  // Auto-detect columns from first data row if headers were missing or incomplete
  if (itemColIdx === -1 || qtyColIdx === -1) {
    const sampleRow = dataRows.find(r => Array.isArray(r) && r.filter(c => c !== "" && c != null).length >= 2);
    if (sampleRow) {
      // Check if sampleRow[0] is a date:
      const col0Str = String(sampleRow[0] || "").trim();
      const isCol0Date = !!(parseFlexibleDate(sampleRow[0]) && col0Str.match(/\d{1,4}[-\/\.]\d{1,2}[-\/\.]\d{1,4}/));

      if (isCol0Date) {
        // Legacy format: [Date, Item, Qty, Price]
        dateColIdx = 0;
        itemColIdx = 1;
        qtyColIdx = 2;
        if (sampleRow.length > 3) priceColIdx = 3;
      } else {
        // New standard format: [Item, Qty, Price]
        dateColIdx = -1;
        itemColIdx = 0;
        qtyColIdx = 1;
        if (sampleRow.length > 2) priceColIdx = 2;
      }
    }
  }

  // Fallbacks if still not assigned
  if (itemColIdx === -1) itemColIdx = (dateColIdx === 0 ? 1 : 0);
  if (qtyColIdx === -1) qtyColIdx = (itemColIdx === 0 ? 1 : 2);
  if (priceColIdx === -1) {
    const candidatePriceIdx = itemColIdx === 0 ? 2 : 3;
    const hasPrice = dataRows.some(r => Array.isArray(r) && r[candidatePriceIdx] !== undefined && r[candidatePriceIdx] !== null && r[candidatePriceIdx] !== "" && !isNaN(parseFloat(String(r[candidatePriceIdx]).replace(/[^0-9.]/g, ""))));
    if (hasPrice) priceColIdx = candidatePriceIdx;
  }

  const matched = [];
  const unmatched = [];
  const matchedReqIds = new Set();
  const newQtyMap = {};
  const newPriceMap = {};
  const newDateMap = {};
  const newReadyDateMap = {};

  // Track allocation per available item for smart waterfall distribution ("fill first qty to full then fill 2nd qty")
  const itemAllocations = new Map();
  availableItems.forEach(r => {
    const origQty = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
    itemAllocations.set(r.id, {
      req: r,
      origQty: origQty > 0 ? origQty : 0,
      allocatedQty: 0,
      remainingNeeded: origQty > 0 ? origQty : 0,
      matched: false
    });
  });

  const isMultiDate = !targetOrderDate || targetOrderDate === "all";

  dataRows.forEach((row) => {
    if (!Array.isArray(row) || row.every(c => c === "" || c == null)) return;

    const rawDate = dateColIdx !== -1 ? row[dateColIdx] : null;
    const rawItem = row[itemColIdx];
    const rawQty = row[qtyColIdx];
    const rawReadyDate = readyDateColIdx !== -1 ? row[readyDateColIdx] : null;
    const rawPrice = priceColIdx !== -1 ? row[priceColIdx] : null;

    let priceNum = null;
    if (rawPrice !== null && rawPrice !== undefined && String(rawPrice).trim() !== "") {
      const parsedP = parseFloat(String(rawPrice).replace(/[^0-9.]/g, ""));
      if (!isNaN(parsedP) && parsedP >= 0) {
        priceNum = parsedP;
      }
    }

    const cleanDate = rawDate ? parseFlexibleDate(rawDate) : (isMultiDate ? "" : (targetOrderDate || ""));
    const cleanReadyDate = rawReadyDate ? parseFlexibleDate(rawReadyDate) : null;
    const itemStr = String(rawItem || "").trim();
    const qtyNum = parseInt(String(rawQty || "").replace(/[^0-9]/g, ""), 10);

    if (!itemStr && !cleanDate && isNaN(qtyNum)) return; // skip blank row

    if (!itemStr) {
      unmatched.push({
        orderDate: cleanDate || (isMultiDate ? "All Dates" : targetOrderDate) || "—",
        itemName: "—",
        qty: !isNaN(qtyNum) ? qtyNum : String(rawQty || "—"),
        price: priceNum !== null ? priceNum : String(rawPrice || "—"),
        reason: "Item Name missing in file"
      });
      return;
    }

    if (isNaN(qtyNum) || qtyNum <= 0) {
      unmatched.push({
        orderDate: cleanDate || (isMultiDate ? "All Dates" : targetOrderDate) || "—",
        itemName: itemStr,
        qty: String(rawQty || "—"),
        price: priceNum !== null ? priceNum : String(rawPrice || "—"),
        reason: "Quantity missing or invalid in file"
      });
      return;
    }

    const cleanInputModel = cleanModelStr(itemStr);

    // Find all candidate items for this model among available items
    let candidates = availableItems.filter(r => {
      const rModelClean = cleanModelStr(r.model);
      return rModelClean === cleanInputModel || (r.model && r.model.toLowerCase().trim() === itemStr.toLowerCase());
    });

    // Check date filters & order candidates
    if (!isMultiDate) {
      if (dateColIdx !== -1 && rawDate && cleanDate && cleanDate !== targetOrderDate) {
        unmatched.push({
          orderDate: cleanDate,
          itemName: itemStr,
          qty: qtyNum,
          price: priceNum !== null ? priceNum : String(rawPrice || "—"),
          reason: `File date (${cleanDate}) differs from selected target date (${targetOrderDate})`
        });
        return;
      }
      // availableItems is already filtered to targetOrderDate in single-date mode
      // Keep consistent order for deterministic allocation
      candidates.sort((a, b) => {
        const idA = String(a.id || "");
        const idB = String(b.id || "");
        return idA.localeCompare(idB);
      });
    } else {
      // Multi-Date Waterfall Mode (FIFO: earliest order date first)
      candidates.sort((a, b) => {
        const dateA = parseFlexibleDate(a.orderDate) || a.orderDate || "";
        const dateB = parseFlexibleDate(b.orderDate) || b.orderDate || "";

        // If the file row explicitly provided a date, prioritize orders from that date first
        if (cleanDate) {
          const matchA = (dateA === cleanDate);
          const matchB = (dateB === cleanDate);
          if (matchA && !matchB) return -1;
          if (!matchA && matchB) return 1;
        }

        if (dateA !== dateB) return dateA.localeCompare(dateB);
        const idA = String(a.id || "");
        const idB = String(b.id || "");
        return idA.localeCompare(idB);
      });
    }

    if (candidates.length === 0) {
      unmatched.push({
        orderDate: cleanDate || (isMultiDate ? "All Dates" : targetOrderDate) || "—",
        itemName: itemStr,
        qty: qtyNum,
        price: priceNum !== null ? priceNum : String(rawPrice || "—"),
        reason: isMultiDate 
          ? `Item "${itemStr}" not found across available orders for this vendor`
          : `Item "${itemStr}" not found in orders for date ${targetOrderDate}`
      });
      return;
    }

    // Smart Waterfall Allocation:
    // If multiple orders exist for this model, fill the first item's quantity to full first,
    // then fill the 2nd item with the remaining quantity!
    const needyCandidates = candidates.filter(r => {
      const alloc = itemAllocations.get(r.id);
      return alloc && alloc.remainingNeeded > 0;
    });

    let remainingToDistribute = qtyNum;

    if (needyCandidates.length > 0) {
      for (const r of needyCandidates) {
        if (remainingToDistribute <= 0) break;
        const alloc = itemAllocations.get(r.id);
        const take = Math.min(remainingToDistribute, alloc.remainingNeeded);
        alloc.allocatedQty += take;
        alloc.remainingNeeded -= take;
        remainingToDistribute -= take;
        alloc.matched = true;
        matchedReqIds.add(r.id);
        newQtyMap[r.id] = alloc.allocatedQty;
        if (priceNum !== null) newPriceMap[r.id] = priceNum;
        if (cleanReadyDate) newReadyDateMap[r.id] = cleanReadyDate;
        if (cleanDate && cleanDate !== "all" && alloc.req.orderDate && cleanDate !== alloc.req.orderDate) {
          newDateMap[r.id] = cleanDate;
        }
      }

      // If all candidates for this model are now full, but there is still extra quantity in this row,
      // allocate the surplus to the last candidate
      if (remainingToDistribute > 0) {
        const lastCandidate = candidates[candidates.length - 1];
        const alloc = itemAllocations.get(lastCandidate.id);
        alloc.allocatedQty += remainingToDistribute;
        remainingToDistribute = 0;
        alloc.matched = true;
        matchedReqIds.add(lastCandidate.id);
        newQtyMap[lastCandidate.id] = alloc.allocatedQty;
        if (priceNum !== null) newPriceMap[lastCandidate.id] = priceNum;
        if (cleanReadyDate) newReadyDateMap[lastCandidate.id] = cleanReadyDate;
      }
    } else {
      // All candidate orders for this model were already 100% full before this row!
      // Put the extra quantity on the last candidate
      const lastCandidate = candidates[candidates.length - 1];
      const alloc = itemAllocations.get(lastCandidate.id);
      alloc.allocatedQty += qtyNum;
      alloc.matched = true;
      matchedReqIds.add(lastCandidate.id);
      newQtyMap[lastCandidate.id] = alloc.allocatedQty;
      if (priceNum !== null) newPriceMap[lastCandidate.id] = priceNum;
      if (cleanReadyDate) newReadyDateMap[lastCandidate.id] = cleanReadyDate;
    }
  });

  // Build matched list preserving the display order of availableItems
  availableItems.forEach(r => {
    const alloc = itemAllocations.get(r.id);
    if (alloc && alloc.matched) {
      const isDateCorrected = !!(newDateMap[r.id] && newDateMap[r.id] !== r.orderDate);
      matched.push({
        reqId: r.id,
        model: r.model,
        orderDate: r.orderDate,
        excelDate: newDateMap[r.id] || (isMultiDate ? r.orderDate : targetOrderDate) || r.orderDate,
        isDateCorrected,
        originalQty: alloc.origQty,
        newQty: alloc.allocatedQty,
        originalPrice: r.priceRmb,
        newPrice: newPriceMap[r.id] !== undefined ? newPriceMap[r.id] : r.priceRmb
      });
    }
  });

  return { matched, unmatched, newQtyMap, newPriceMap, newDateMap, newReadyDateMap, matchedReqIds: Array.from(matchedReqIds), targetOrderDate };
};

// ==================== EXCEL SHIPPING / VENDOR READY QUANTITY UPDATE MODAL ====================
function ExcelShippingUpdateModal({
  availableItems = [],
  vendorName = "",
  title = "Update Quantities from Excel File",
  notFoundFileName = "NotFound_Items",
  defaultOrderDate = "",
  selectedCount = 0,
  onClose,
  onApplyMatches,
  onDownloadSample
}) {
  useModalEscape(onClose);
  const [inputMode, setInputMode] = useState("file"); // "file" | "paste"
  const [pastedText, setPastedText] = useState("");
  const [fileName, setFileName] = useState("");
  const [analysis, setAnalysis] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [syncOrderDates, setSyncOrderDates] = useState(true);
  const [lastRawRows, setLastRawRows] = useState(null);
  const [lastSourceName, setLastSourceName] = useState("");
  const fileInputRef = React.useRef(null);

  // Group available items by Order Date for dropdown selection
  const modalAvailableDates = useMemo(() => {
    const dMap = {};
    (availableItems || []).forEach(r => {
      const d = r.orderDate || "Unknown";
      if (!dMap[d]) dMap[d] = { date: d, count: 0, pcs: 0 };
      dMap[d].count += 1;
      dMap[d].pcs += parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
    });
    return Object.values(dMap).sort((a, b) => (b.date > a.date ? 1 : -1));
  }, [availableItems]);

  const totalAvailablePcs = useMemo(() => {
    return (availableItems || []).reduce((sum, r) => sum + parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10), 0);
  }, [availableItems]);

  const [selectedUploadOrderDate, setSelectedUploadOrderDate] = useState(() => {
    if (defaultOrderDate) return defaultOrderDate;
    return modalAvailableDates.length > 1 ? "all" : (modalAvailableDates[0]?.date || "all");
  });

  useEffect(() => {
    if (defaultOrderDate) {
      setSelectedUploadOrderDate(defaultOrderDate);
    } else if (!selectedUploadOrderDate) {
      setSelectedUploadOrderDate(modalAvailableDates.length > 1 ? "all" : (modalAvailableDates[0]?.date || "all"));
    }
  }, [defaultOrderDate, modalAvailableDates]);

  const runAnalysis = (rows, sourceName = "", targetDate = selectedUploadOrderDate) => {
    setErrorMsg("");
    try {
      if (!targetDate) {
        throw new Error("Please select a Target Order Date first.");
      }
      if (!rows || rows.length === 0) {
        throw new Error("No data found in uploaded content.");
      }

      // If targetDate is "all", use all availableItems across all dates!
      // If targetDate is a specific date, filter strictly to that targetDate
      const isAllDates = targetDate === "all";
      const targetItems = isAllDates
        ? availableItems
        : availableItems.filter(r => {
            const rDateClean = parseFlexibleDate(r.orderDate);
            const selDateClean = parseFlexibleDate(targetDate);
            return r.orderDate === targetDate || (rDateClean && selDateClean && rDateClean === selDateClean);
          });

      if (!targetItems || targetItems.length === 0) {
        throw new Error(isAllDates 
          ? "No pending items available for this vendor." 
          : `No items available for date ${targetDate}.`);
      }

      const result = parseExcelShippingRowsAndMatch(rows, targetItems, targetDate);
      setAnalysis(result);
      if (sourceName) setFileName(sourceName);
    } catch (err) {
      setErrorMsg(err.message || "Failed to parse file.");
      setAnalysis(null);
    }
  };

  const processRows = (rows, sourceName = "") => {
    setLastRawRows(rows);
    setLastSourceName(sourceName);
    runAnalysis(rows, sourceName, selectedUploadOrderDate);
  };

  const handleDateChange = (newDate) => {
    setSelectedUploadOrderDate(newDate);
    if (lastRawRows) {
      runAnalysis(lastRawRows, lastSourceName, newDate);
    }
  };

  const processFile = (file) => {
    if (!file) return;
    if (!selectedUploadOrderDate) {
      setErrorMsg("Please select a Target Order Date first before uploading an Excel file.");
      return;
    }
    setIsProcessing(true);
    setErrorMsg("");
    setFileName(file.name);

    const isCsv = file.name.toLowerCase().endsWith(".csv");

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = evt.target.result;
        let rawRows = [];

        if (!isCsv && typeof window !== "undefined" && window.XLSX) {
          const workbook = typeof data === "string"
            ? window.XLSX.read(data, { type: "binary", cellDates: true })
            : window.XLSX.read(new Uint8Array(data), { type: "array", cellDates: true });
          const firstSheet = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheet];
          rawRows = window.XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "", raw: false, dateNF: "yyyy-mm-dd" });
        } else {
          const text = typeof data === "string" ? data : new TextDecoder().decode(new Uint8Array(data));
          const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          rawRows = lines.map(line => {
            if (line.includes("\t")) return line.split("\t");
            const regex = /(?:,|\n|^)("(?:(?:"")*[^"]*)*"|[^",\n]*|(?:\n|$))/g;
            const matches = [];
            let match;
            while ((match = regex.exec(line)) !== null) {
              if (match.index === regex.lastIndex) regex.lastIndex++;
              let val = match[1] || "";
              val = val.replace(/^"|"$/g, "").replace(/""/g, '"').trim();
              matches.push(val);
            }
            return matches.length > 0 ? matches : line.split(",").map(c => c.replace(/^"|"$/g, "").trim());
          });
        }

        processRows(rawRows, file.name);
      } catch (err) {
        console.error("File parse error:", err);
        setErrorMsg("Failed to read file: " + err.message);
      } finally {
        setIsProcessing(false);
      }
    };

    if (isCsv) {
      reader.readAsText(file);
    } else if (reader.readAsBinaryString) {
      reader.readAsBinaryString(file);
    } else {
      reader.readAsArrayBuffer(file);
    }
  };

  const handleAnalyzePaste = () => {
    if (!selectedUploadOrderDate) {
      setErrorMsg("Please select a Target Order Date first before analyzing pasted rows.");
      return;
    }
    if (!pastedText.trim()) {
      setErrorMsg("Please paste rows containing Item Name and Qty.");
      return;
    }
    const lines = pastedText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const rawRows = lines.map(l => {
      if (l.includes("\t")) return l.split("\t").map(c => c.trim());
      return l.split(",").map(c => c.replace(/^"|"$/g, "").trim());
    });
    processRows(rawRows, "Pasted Text");
  };

  const handleConfirmApply = () => {
    if (!analysis) return;
    onApplyMatches({
      ...analysis,
      selectedUploadOrderDate,
      syncOrderDates
    });
  };

  return (
    <div className="modal-overlay">
      <div className="glass-panel modal-content" style={{ maxWidth: "720px", width: "94%", maxHeight: "90vh", overflowY: "auto" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px", borderBottom: "1px solid var(--border-glass, rgba(0,0,0,0.1))", paddingBottom: "12px" }}>
          <div>
            <h3 style={{ fontSize: "1.25rem", margin: 0, color: "var(--primary, #0284c7)", display: "flex", alignItems: "center", gap: "8px" }}>
              <FileSpreadsheet size={22} /> {title}
            </h3>
            <p style={{ margin: "4px 0 0 0", fontSize: "0.8rem", color: "var(--text-muted)" }}>
              Vendor: <strong>{vendorName}</strong> • {availableItems.length} items available across {modalAvailableDates.length} order date(s)
            </p>
          </div>
          <button 
            type="button" 
            onClick={onClose} 
            className="btn btn-secondary btn-sm" 
            style={{ padding: "4px 10px", fontSize: "0.85rem" }}
          >
            ✕
          </button>
        </div>

        {/* 1. SELECT TARGET ORDER DATE CARD */}
        <div style={{
          background: selectedUploadOrderDate ? "rgba(2, 132, 199, 0.05)" : "rgba(239, 68, 68, 0.05)",
          border: selectedUploadOrderDate ? "1.5px solid var(--primary, #0284c7)" : "1.5px solid var(--danger, #dc2626)",
          borderRadius: "10px",
          padding: "14px 16px",
          marginBottom: "16px"
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
            <label style={{ fontSize: "0.9rem", fontWeight: 700, color: selectedUploadOrderDate ? "var(--primary, #0284c7)" : "var(--danger, #dc2626)", display: "flex", alignItems: "center", gap: "6px", margin: 0 }}>
              <Calendar size={16} /> 1. Select Target Order Date
            </label>
            <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
              {selectedUploadOrderDate === "all" 
                ? "Allocates FIFO across ALL dates (fills earliest order first, overflows to next)" 
                : "Data will be uploaded and applied to this date ONLY"}
            </span>
          </div>

          <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 260px", minWidth: "220px" }}>
              <select
                className="form-control"
                value={selectedUploadOrderDate}
                onChange={(e) => handleDateChange(e.target.value)}
                style={{
                  fontWeight: 600,
                  fontSize: "0.88rem",
                  borderColor: !selectedUploadOrderDate ? "var(--danger, #dc2626)" : "var(--primary, #0284c7)"
                }}
              >
                {modalAvailableDates.length > 0 && (
                  <option value="all" style={{ fontWeight: 700, color: "var(--primary, #0284c7)" }}>
                    📦 All Order Dates (FIFO Multi-Date Allocation) — {availableItems.length} items ({totalAvailablePcs.toLocaleString()} Pcs)
                  </option>
                )}
                {modalAvailableDates.length > 1 && (
                  <option value="" disabled>── Or select a single order date ──</option>
                )}
                {modalAvailableDates.map(d => (
                  <option key={d.date} value={d.date}>
                    📅 {d.date} — {d.count} item{d.count !== 1 ? "s" : ""} ({d.pcs.toLocaleString()} Pcs)
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>or custom:</span>
              <input
                type="date"
                className="form-control"
                value={selectedUploadOrderDate === "all" ? "" : selectedUploadOrderDate}
                onChange={(e) => handleDateChange(e.target.value)}
                style={{ fontSize: "0.85rem", padding: "6px 10px", width: "150px" }}
              />
            </div>

            <button
              type="button"
              onClick={() => onDownloadSample && onDownloadSample(selectedUploadOrderDate)}
              className="btn btn-secondary btn-sm"
              style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.8rem", whiteSpace: "nowrap", marginLeft: "auto" }}
              title={selectedCount > 0
                ? `Download sample template with ${selectedCount} selected order(s)`
                : (selectedUploadOrderDate && selectedUploadOrderDate !== "all" 
                  ? `Download template pre-filled with items from ${selectedUploadOrderDate}` 
                  : "Download sample template with all available items")}
            >
              <Download size={14} /> Download Sample {selectedCount > 0
                ? `(${selectedCount} Selected)`
                : (selectedUploadOrderDate === "all" ? "(All Dates)" : (selectedUploadOrderDate ? `(${selectedUploadOrderDate})` : "File"))}
            </button>
          </div>

          {selectedUploadOrderDate === "all" ? (
            <div style={{ marginTop: "10px", padding: "8px 12px", borderRadius: "6px", background: "rgba(2, 132, 199, 0.08)", border: "1px solid rgba(2, 132, 199, 0.2)", fontSize: "0.8rem", color: "var(--primary, #0284c7)" }}>
              🌊 <strong>Multi-Date Waterfall (FIFO) Active:</strong> All <strong>{availableItems.length} items</strong> ({totalAvailablePcs.toLocaleString()} Pcs) across <strong>{modalAvailableDates.length} date(s)</strong> are eligible. If an item exists in multiple dates, quantity fills the earliest order date to 100% first, then flows to subsequent dates!
            </div>
          ) : selectedUploadOrderDate ? (
            <div style={{ marginTop: "8px", fontSize: "0.78rem", color: "var(--text-muted)" }}>
              Target Orders: <strong>{availableItems.filter(r => r.orderDate === selectedUploadOrderDate).length} items</strong> available for date <strong>{selectedUploadOrderDate}</strong>. Only this single date will be updated.
            </div>
          ) : (
            <div style={{ marginTop: "8px", fontSize: "0.78rem", color: "var(--danger, #dc2626)", fontWeight: 600 }}>
              ⚠️ Please choose an Order Date or "All Order Dates" before uploading or pasting rows.
            </div>
          )}
        </div>

        {/* Instructions */}
        <div style={{ background: "var(--bg-card-hover, rgba(241, 245, 249, 0.7))", border: "1px solid var(--border-glass, #cbd5e1)", borderRadius: "10px", padding: "12px 14px", marginBottom: "16px" }}>
          <div style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--text-main)", marginBottom: "4px" }}>
            File Format: <code style={{ padding: "2px 6px", borderRadius: "4px", background: "var(--bg-card, #ffffff)", border: "1px solid var(--border-glass, #cbd5e1)", color: "var(--primary, #0284c7)" }}>Item Name</code>, <code style={{ padding: "2px 6px", borderRadius: "4px", background: "var(--bg-card, #ffffff)", border: "1px solid var(--border-glass, #cbd5e1)", color: "var(--primary, #0284c7)" }}>Qty</code>, <code style={{ padding: "2px 6px", borderRadius: "4px", background: "var(--bg-card, #ffffff)", border: "1px solid var(--border-glass, #cbd5e1)", color: "var(--primary, #0284c7)" }}>Price (Optional)</code>
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
            {selectedUploadOrderDate === "all" ? (
              <span>Matches items across <strong>all order dates</strong> for this vendor with FIFO waterfall distribution. Any items not found across any date will be exported to <code style={{ padding: "1px 5px", borderRadius: "4px", background: "var(--bg-card, #ffffff)", border: "1px solid var(--border-glass, #cbd5e1)" }}>{notFoundFileName}.xlsx</code>.</span>
            ) : (
              <span>Matches items in selected date <strong>{selectedUploadOrderDate || "(choose above)"}</strong>. Matched items are auto-selected with New Qty and New Price filled. Any items not found for this date will be exported to <code style={{ padding: "1px 5px", borderRadius: "4px", background: "var(--bg-card, #ffffff)", border: "1px solid var(--border-glass, #cbd5e1)" }}>{notFoundFileName}.xlsx</code>.</span>
            )}
          </div>
        </div>

        {/* Input Mode Selector */}
        <div style={{ display: "flex", gap: "10px", marginBottom: "16px" }}>
          <button
            type="button"
            className={`btn btn-sm ${inputMode === "file" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setInputMode("file")}
            style={{ display: "flex", alignItems: "center", gap: "6px", flex: 1, justifyContent: "center" }}
          >
            <UploadCloud size={15} /> Upload Excel / CSV File
          </button>
          <button
            type="button"
            className={`btn btn-sm ${inputMode === "paste" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setInputMode("paste")}
            style={{ display: "flex", alignItems: "center", gap: "6px", flex: 1, justifyContent: "center" }}
          >
            <Clipboard size={15} /> Direct Paste from Sheets
          </button>
        </div>

        {/* File Upload Mode */}
        {inputMode === "file" && (
          <div style={{ marginBottom: "16px" }}>
            <div 
              onClick={() => {
                if (!selectedUploadOrderDate) {
                  setErrorMsg("Please select a Target Order Date first.");
                  return;
                }
                fileInputRef.current?.click();
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDragging(false);
                const file = e.dataTransfer?.files?.[0];
                if (file) processFile(file);
              }}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: "26px 20px",
                border: isDragging ? "2px dashed var(--primary, #0284c7)" : "2px dashed var(--border-glass, #94a3b8)",
                borderRadius: "12px",
                background: isDragging ? "rgba(56, 189, 248, 0.12)" : "var(--bg-card-hover, rgba(241, 245, 249, 0.6))",
                cursor: "pointer",
                transition: "all 0.2s ease"
              }}
            >
              <UploadCloud size={38} style={{ color: "var(--primary, #0284c7)", marginBottom: "8px" }} />
              <div style={{ fontSize: "0.95rem", fontWeight: 600, color: "var(--text-main)", textAlign: "center" }}>
                {fileName ? `Selected: ${fileName}` : "Click to Browse or Drag & Drop Excel File"}
              </div>
              <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "4px", textAlign: "center" }}>
                Supports .xlsx, .xls, and .csv files
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ marginTop: "12px", display: "flex", alignItems: "center", gap: "6px" }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!selectedUploadOrderDate) {
                    setErrorMsg("Please select a Target Order Date first.");
                    return;
                  }
                  fileInputRef.current?.click();
                }}
              >
                <Upload size={14} /> Choose Excel / CSV File
              </button>
              <input 
                ref={fileInputRef}
                type="file" 
                accept=".xlsx, .xls, .csv" 
                style={{ display: "none" }} 
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) processFile(file);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
        )}

        {/* Paste Mode */}
        {inputMode === "paste" && (
          <div style={{ marginBottom: "16px" }}>
            <textarea
              className="form-control"
              rows={5}
              placeholder={`Paste rows from Excel or Google Sheets (Item Name, Qty, Price)...\nExample:\nBLP837\t30\t15.5\nBN51\t352\t12.0\nM11\t50`}
              value={pastedText}
              onChange={e => setPastedText(e.target.value)}
              style={{ fontSize: "0.82rem", fontFamily: "monospace" }}
            />
            <button
              type="button"
              onClick={handleAnalyzePaste}
              className="btn btn-secondary btn-sm"
              style={{ marginTop: "8px", width: "100%" }}
            >
              Parse Pasted Rows
            </button>
          </div>
        )}

        {/* Error message */}
        {errorMsg && (
          <div style={{ padding: "10px 14px", borderRadius: "8px", background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.35)", color: "var(--danger, #dc2626)", fontSize: "0.82rem", marginBottom: "16px" }}>
            {errorMsg}
          </div>
        )}

        {/* Analysis Preview */}
        {analysis && (
          <div style={{ marginTop: "12px", marginBottom: "20px" }}>
            <div style={{ display: "flex", gap: "12px", marginBottom: "12px", flexWrap: "wrap" }}>
              <div style={{ flex: 1, padding: "12px 14px", borderRadius: "8px", background: "rgba(34, 197, 94, 0.1)", border: "1px solid rgba(34, 197, 94, 0.3)" }}>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>
                  Matched Items ({selectedUploadOrderDate === "all" ? "All Dates (FIFO)" : selectedUploadOrderDate})
                </div>
                <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "var(--success, #16a34a)" }}>{analysis.matched.length}</div>
                <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                  {selectedUploadOrderDate === "all" 
                    ? "Will be selected & updated across multiple order dates" 
                    : `Will be selected & updated in table for ${selectedUploadOrderDate}`}
                </div>
              </div>
              <div style={{ flex: 1, padding: "12px 14px", borderRadius: "8px", background: analysis.unmatched.length > 0 ? "rgba(245, 158, 11, 0.1)" : "var(--bg-card-hover, rgba(0,0,0,0.03))", border: analysis.unmatched.length > 0 ? "1px solid rgba(245, 158, 11, 0.3)" : "1px solid var(--border-glass, #cbd5e1)" }}>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>Not Found Items</div>
                <div style={{ fontSize: "1.35rem", fontWeight: 800, color: analysis.unmatched.length > 0 ? "var(--warning, #d97706)" : "var(--text-muted)" }}>{analysis.unmatched.length}</div>
                <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                  {analysis.unmatched.length > 0 ? `Will auto-download as ${notFoundFileName}.xlsx` : "All items matched perfectly"}
                </div>
              </div>
            </div>

            {/* Matched Preview List */}
            {analysis.matched.length > 0 && (
              <div style={{ marginBottom: "14px" }}>
                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text-main)", marginBottom: "6px" }}>
                  Matched Items Preview ({analysis.matched.length}):
                </div>
                <div style={{ maxHeight: "150px", overflowY: "auto", border: "1px solid var(--border-glass, #cbd5e1)", borderRadius: "8px", background: "var(--bg-card, #ffffff)" }}>
                  <table className="custom-table" style={{ fontSize: "0.78rem", width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ background: "var(--bg-card-hover, #f1f5f9)", borderBottom: "1px solid var(--border-glass, #cbd5e1)" }}>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Order Date</th>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Model</th>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Current Qty</th>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>New Qty</th>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Current Price</th>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>New Price</th>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Match Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analysis.matched.slice(0, 15).map((m, idx) => (
                        <tr key={idx} style={{ borderBottom: "1px solid var(--border-glass, #f1f5f9)" }}>
                          <td style={{ padding: "6px 10px", color: "var(--text-main)" }}>
                            <div style={{ fontWeight: 500 }}>{m.orderDate}</div>
                            {m.isDateCorrected && (
                              <div style={{ fontSize: "0.7rem", color: "var(--primary, #0284c7)" }}>
                                Excel: {m.excelDate}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: "6px 10px", fontWeight: 600, color: "var(--primary, #0284c7)" }}>{m.model}</td>
                          <td style={{ padding: "6px 10px", color: "var(--text-muted)" }}>{m.originalQty} Pcs</td>
                          <td style={{ padding: "6px 10px", fontWeight: 700, color: "var(--success, #16a34a)" }}>{m.newQty} Pcs</td>
                          <td style={{ padding: "6px 10px", color: "var(--text-muted)" }}>{m.originalPrice != null ? `¥${m.originalPrice}` : "—"}</td>
                          <td style={{ padding: "6px 10px", fontWeight: 700, color: m.newPrice != null ? "var(--primary, #0284c7)" : "var(--text-muted)" }}>
                            {m.newPrice != null ? `¥${m.newPrice}` : "—"}
                          </td>
                          <td style={{ padding: "6px 10px" }}>
                            {m.isDateCorrected ? (
                              <span style={{ fontSize: "0.7rem", padding: "2px 7px", borderRadius: "4px", background: "rgba(56, 189, 248, 0.12)", color: "var(--primary, #0284c7)", fontWeight: 600, border: "1px solid rgba(56, 189, 248, 0.25)" }}>
                                Smart Matched
                              </span>
                            ) : selectedUploadOrderDate === "all" ? (
                              <span style={{ fontSize: "0.7rem", padding: "2px 7px", borderRadius: "4px", background: m.newQty >= m.originalQty ? "rgba(34, 197, 94, 0.1)" : "rgba(245, 158, 11, 0.1)", color: m.newQty >= m.originalQty ? "var(--success, #16a34a)" : "var(--warning, #d97706)", fontWeight: 600, border: `1px solid ${m.newQty >= m.originalQty ? "rgba(34, 197, 94, 0.25)" : "rgba(245, 158, 11, 0.25)"}` }}>
                                {m.newQty >= m.originalQty ? "FIFO Full" : "FIFO Partial"}
                              </span>
                            ) : (
                              <span style={{ fontSize: "0.7rem", padding: "2px 7px", borderRadius: "4px", background: "rgba(34, 197, 94, 0.1)", color: "var(--success, #16a34a)", fontWeight: 600, border: "1px solid rgba(34, 197, 94, 0.25)" }}>
                                Exact Date
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {analysis.matched.length > 15 && (
                    <div style={{ textAlign: "center", padding: "6px", fontSize: "0.72rem", color: "var(--text-muted)", background: "var(--bg-card-hover, #f8fafc)" }}>
                      ... and {analysis.matched.length - 15} more matched items
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Unmatched Preview List */}
            {analysis.unmatched.length > 0 && (
              <div>
                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--warning, #d97706)", marginBottom: "6px" }}>
                  Not Found Items ({analysis.unmatched.length}) — will be exported to Excel:
                </div>
                <div style={{ maxHeight: "150px", overflowY: "auto", border: "1px solid rgba(245, 158, 11, 0.3)", borderRadius: "8px", background: "var(--bg-card, #ffffff)" }}>
                  <table className="custom-table" style={{ fontSize: "0.78rem", width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ background: "rgba(245, 158, 11, 0.08)", borderBottom: "1px solid rgba(245, 158, 11, 0.25)" }}>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Date</th>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Item Name</th>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Qty</th>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Price</th>
                        <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Reason Not Found</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analysis.unmatched.slice(0, 15).map((u, idx) => {
                        const isDateMismatch = u.reason.startsWith("Order Date not matched");
                        return (
                          <tr key={idx} style={{ borderBottom: "1px solid var(--border-glass, #f1f5f9)" }}>
                            <td style={{ padding: "6px 10px", color: "var(--text-main)" }}>{u.orderDate}</td>
                            <td style={{ padding: "6px 10px", fontWeight: 600, color: "var(--danger, #dc2626)" }}>{u.itemName}</td>
                            <td style={{ padding: "6px 10px", color: "var(--text-main)" }}>{u.qty}</td>
                            <td style={{ padding: "6px 10px", color: "var(--text-main)" }}>{u.price || "—"}</td>
                            <td style={{ padding: "6px 10px" }}>
                              <span style={{ 
                                display: "inline-block", 
                                padding: "2px 8px", 
                                borderRadius: "6px", 
                                fontSize: "0.74rem",
                                background: isDateMismatch ? "rgba(245, 158, 11, 0.12)" : "rgba(239, 68, 68, 0.1)",
                                color: isDateMismatch ? "var(--warning, #d97706)" : "var(--danger, #dc2626)",
                                fontWeight: 500,
                                border: `1px solid ${isDateMismatch ? "rgba(245, 158, 11, 0.28)" : "rgba(239, 68, 68, 0.22)"}`
                              }}>
                                {u.reason}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {analysis.unmatched.length > 15 && (
                    <div style={{ textAlign: "center", padding: "6px", fontSize: "0.72rem", color: "var(--text-muted)", background: "var(--bg-card-hover, #f8fafc)" }}>
                      ... and {analysis.unmatched.length - 15} more not-found items
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Date Auto-Correct Option */}
        {analysis && analysis.matched.some(m => m.isDateCorrected) && (
          <div style={{ marginBottom: "14px", padding: "10px 14px", borderRadius: "8px", background: "rgba(56, 189, 248, 0.08)", border: "1px solid rgba(56, 189, 248, 0.25)", display: "flex", alignItems: "center", gap: "10px" }}>
            <input 
              type="checkbox" 
              id="syncOrderDatesCheck"
              checked={syncOrderDates} 
              onChange={e => setSyncOrderDates(e.target.checked)} 
              style={{ width: "16px", height: "16px", cursor: "pointer", accentColor: "var(--primary, #0284c7)" }}
            />
            <label htmlFor="syncOrderDatesCheck" style={{ fontSize: "0.82rem", color: "var(--text-main)", cursor: "pointer", margin: 0 }}>
              <strong>Auto-correct Order Date in app:</strong> Update order dates in app to match the Excel dates ({analysis.matched.filter(m => m.isDateCorrected).length} date(s) corrected)
            </label>
          </div>
        )}

        {/* Footer Actions */}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", borderTop: "1px solid var(--border-glass, rgba(0,0,0,0.1))", paddingTop: "14px" }}>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button
            type="button"
            disabled={!analysis || analysis.matched.length === 0}
            onClick={handleConfirmApply}
            className="btn btn-primary"
            style={{ display: "flex", alignItems: "center", gap: "6px" }}
          >
            <CheckCircle2 size={16} /> Apply Updates {analysis?.unmatched.length > 0 ? `& Download ${analysis.unmatched.length} Not Found` : ""}
          </button>
        </div>
      </div>
    </div>
  );
}

// ==================== SET CARTON SIZES MODAL ====================
function SetCartonModal({ config, onClose, onApply, readyRequests = [], checkedRequestIds = [], plannerItemsPerCartonMap = {} }) {
  useModalEscape(onClose);
  if (!config || !config.isOpen) return null;

  const { targetMode = "selected", singleItem } = config;

  // Determine target items
  const targetItems = React.useMemo(() => {
    if (singleItem) return [singleItem];
    if (targetMode === "selected") {
      const selected = readyRequests.filter(r => checkedRequestIds.includes(r.id));
      return selected.length > 0 ? selected : readyRequests;
    }
    if (targetMode === "missing") {
      const selected = readyRequests.filter(r => checkedRequestIds.includes(r.id));
      const pool = selected.length > 0 ? selected : readyRequests;
      return pool.filter(r => {
        const ctn = plannerItemsPerCartonMap[r.id] ?? r.itemsPerCarton;
        return !ctn || parseInt(ctn, 10) <= 0;
      });
    }
    return readyRequests;
  }, [readyRequests, checkedRequestIds, plannerItemsPerCartonMap, targetMode, singleItem]);

  const [bulkInput, setBulkInput] = useState("");
  const [itemOverrides, setItemOverrides] = useState(() => {
    const map = {};
    targetItems.forEach(r => {
      map[r.id] = plannerItemsPerCartonMap[r.id] ?? r.itemsPerCarton ?? "";
    });
    return map;
  });
  const [errorMsg, setErrorMsg] = useState("");

  const handleApplyBulkToAll = (num) => {
    if (num > 0) {
      setBulkInput(String(num));
      const next = {};
      targetItems.forEach(r => {
        next[r.id] = num;
      });
      setItemOverrides(next);
      setErrorMsg("");
    }
  };

  const handleApply = (e) => {
    e.preventDefault();
    const bulkNum = parseInt(bulkInput, 10);
    const updates = {};
    let missingCount = 0;

    targetItems.forEach(item => {
      const overrideVal = itemOverrides[item.id];
      const oNum = parseInt(overrideVal, 10);
      if (!isNaN(oNum) && oNum > 0) {
        updates[item.id] = oNum;
      } else if (!isNaN(bulkNum) && bulkNum > 0) {
        updates[item.id] = bulkNum;
      } else {
        missingCount += 1;
      }
    });

    if (missingCount > 0) {
      setErrorMsg(`Carton size is compulsory! Please enter valid items per carton (> 0) for all ${targetItems.length} items.`);
      return;
    }

    onApply(updates);
    onClose();
  };

  // Calculate projected total cartons
  const projectedTotalCartons = targetItems.reduce((acc, r) => {
    const qty = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0, 10);
    const ctnVal = itemOverrides[r.id] || bulkInput;
    const ctnNum = parseInt(ctnVal, 10);
    if (!isNaN(ctnNum) && ctnNum > 0) {
      return acc + Math.ceil(qty / ctnNum);
    }
    return acc;
  }, 0);

  return (
    <div className="modal-overlay">
      <div className="glass-panel modal-content" style={{ maxWidth: "680px", maxHeight: "90vh", display: "flex", flexDirection: "column" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--border-glass)", paddingBottom: "14px", marginBottom: "16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div style={{ width: "38px", height: "38px", borderRadius: "8px", background: "rgba(245, 158, 11, 0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "#f59e0b" }}>
              <Package size={22} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "var(--text-main)" }}>
                Set Items Per Carton (Carton Size)
              </h3>
              <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "var(--text-muted)" }}>
                {targetItems.length} item(s) &bull; <strong style={{ color: "var(--warning, #f59e0b)" }}>Compulsory before cargo assignment</strong>
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="btn-icon" style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}>
            <X size={20} />
          </button>
        </div>

        {errorMsg && (
          <div style={{ background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.4)", borderRadius: "8px", padding: "10px 14px", marginBottom: "14px", display: "flex", alignItems: "center", gap: "8px", color: "#f87171", fontSize: "0.85rem", fontWeight: 600 }}>
            <AlertTriangle size={16} /> {errorMsg}
          </div>
        )}

        <form onSubmit={handleApply} style={{ display: "flex", flexDirection: "column", gap: "16px", overflow: "hidden", flex: 1 }}>
          {/* Bulk set bar */}
          <div style={{ background: "rgba(245, 158, 11, 0.08)", border: "1px solid rgba(245, 158, 11, 0.25)", borderRadius: "10px", padding: "14px" }}>
            <label style={{ fontSize: "0.85rem", fontWeight: 700, color: "#f59e0b", display: "block", marginBottom: "6px" }}>
              ⚡ Bulk Apply Items Per Carton to All {targetItems.length} Items:
            </label>
            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <input
                type="number"
                min="1"
                className="form-control"
                style={{ width: "130px", fontWeight: 700, fontSize: "0.95rem" }}
                placeholder="e.g. 50 pcs"
                value={bulkInput}
                onChange={e => {
                  const val = e.target.value;
                  setBulkInput(val);
                  const num = parseInt(val, 10);
                  if (num > 0) {
                    const next = {};
                    targetItems.forEach(r => { next[r.id] = num; });
                    setItemOverrides(next);
                  }
                  setErrorMsg("");
                }}
              />
              <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>Pcs / Carton</span>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {[10, 20, 25, 50, 100].map(cnt => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => handleApplyBulkToAll(cnt)}
                    className="btn btn-secondary btn-sm"
                    style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                  >
                    {cnt} pcs
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Items breakdown list */}
          <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px", maxHeight: "40vh", paddingRight: "4px" }}>
            {targetItems.map(item => {
              const qty = parseInt(item.vendorOrderQuantity || item.orderQuantity || 0, 10);
              const ctnVal = itemOverrides[item.id] !== undefined ? itemOverrides[item.id] : (item.itemsPerCarton || "");
              const ctnNum = parseInt(ctnVal, 10);
              const hasValidCtn = !isNaN(ctnNum) && ctnNum > 0;
              const calcCtns = hasValidCtn ? Math.ceil(qty / ctnNum) : null;

              return (
                <div key={item.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", background: "var(--bg-card, rgba(255,255,255,0.03))", border: "1px solid var(--border-glass)", borderRadius: "8px", gap: "12px", flexWrap: "wrap" }}>
                  <div style={{ flex: "1 1 180px" }}>
                    <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{item.model}</div>
                    <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                      Qty: <strong>{qty} Pcs</strong> &bull; Date: {item.orderDate || "—"}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                      <input
                        type="number"
                        min="1"
                        className="form-control"
                        style={{
                          width: "85px",
                          padding: "4px 8px",
                          fontWeight: 700,
                          textAlign: "center",
                          borderColor: hasValidCtn ? "#10b981" : "#ef4444"
                        }}
                        placeholder="Pcs/ctn"
                        value={itemOverrides[item.id] ?? ""}
                        onChange={e => {
                          const val = e.target.value;
                          setItemOverrides(prev => ({ ...prev, [item.id]: val }));
                          setErrorMsg("");
                        }}
                      />
                      <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>/ctn</span>
                    </div>
                    <div style={{ minWidth: "85px", textAlign: "right" }}>
                      {hasValidCtn ? (
                        <span style={{ fontSize: "0.82rem", color: "var(--warning, #f59e0b)", fontWeight: 700 }}>
                          📦 {calcCtns} ctn{calcCtns !== 1 ? "s" : ""}
                        </span>
                      ) : (
                        <span style={{ fontSize: "0.75rem", color: "#ef4444", fontWeight: 700 }}>
                          * Required
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer summary & actions */}
          <div style={{ borderTop: "1px solid var(--border-glass)", paddingTop: "14px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
            <div style={{ fontSize: "0.9rem", color: "var(--text-main)" }}>
              Total Projected Cartons: <strong style={{ color: "#f59e0b", fontSize: "1.05rem" }}>📦 {projectedTotalCartons} Ctns</strong>
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-sm" style={{ fontWeight: 700, padding: "6px 16px" }}>
                <Check size={14} /> Apply Carton Sizes ({targetItems.length})
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

// 3. CREATE CARGO BUNDLE MODAL
function CreateCargoModal({ vendorId, vendorName, selectedIds, requests, cargos = [], cargoCompanies = [], onAddCargoCompany, onClose, onSave, initialPickedQtyMap = {}, initialPickedCartonMap = {} }) {
  useModalEscape(onClose);
  const [currency, setCurrency] = useState("RMB");
  const [cargoRates, setCargoRates] = useState([
    {
      id: `rate-${Date.now()}-1`,
      typeName: "Cargo Type 1",
      cartons: "",
      uom: "per CBM",
      price: "",
      rateBasis: "",
      totalCost: 0
    }
  ]);
  const [mode, setMode] = useState("Sea");
  const [cargoCompanyId, setCargoCompanyId] = useState("");
  const [shipDate, setShipDate] = useState("");
  const [eta, setEta] = useState("");
  const [packingListFile, setPackingListFile] = useState(null);   // { name, data }
  const [invoiceFile, setInvoiceFile] = useState(null);           // { name, data }
  const [cargoReceiptFile, setCargoReceiptFile] = useState(null); // { name, data }
  const [showQuickCargoCompanyModal, setShowQuickCargoCompanyModal] = useState(false);
  const [cartonError, setCartonError] = useState("");

  const [uploadingPacking, setUploadingPacking] = useState(false);
  const [uploadingInvoice, setUploadingInvoice] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const isAnyDocUploading = uploadingPacking || uploadingInvoice || uploadingReceipt;
  const [formError, setFormError] = useState("");

  const [itemPickedQtyMap, setItemPickedQtyMap] = useState(() => {
    const map = {};
    (requests || []).filter(r => selectedIds.includes(r.id)).forEach(r => {
      map[r.id] = initialPickedQtyMap[r.id] ?? (r.vendorOrderQuantity || r.orderQuantity || 1);
    });
    return map;
  });

  const [itemPickedCartonMap, setItemPickedCartonMap] = useState(() => {
    const map = {};
    (requests || []).filter(r => selectedIds.includes(r.id)).forEach(r => {
      map[r.id] = initialPickedCartonMap[r.id] ?? r.itemsPerCarton ?? "";
    });
    return map;
  });

  const readFile = async (file) => {
    const url = await uploadToCloudinary(file, "makpower_docs");
    return { name: file.name, data: url };
  };

  const handlePackingChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploadingPacking(true);
    try {
      const result = await readFile(file);
      setPackingListFile(result);
    } catch (err) {
      console.error("Packing list upload error:", err);
    } finally {
      setUploadingPacking(false);
    }
  };

  const handleInvoiceChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploadingInvoice(true);
    try {
      const result = await readFile(file);
      setInvoiceFile(result);
    } catch (err) {
      console.error("Invoice upload error:", err);
    } finally {
      setUploadingInvoice(false);
    }
  };

  const handleReceiptChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploadingReceipt(true);
    try {
      const result = await readFile(file);
      setCargoReceiptFile(result);
    } catch (err) {
      console.error("Receipt upload error:", err);
    } finally {
      setUploadingReceipt(false);
    }
  };

  // Sum of total price of items combined (converting to RMB base)
  const combinedRequests = requests.filter(r => selectedIds.includes(r.id));
  const totalItemSpendInRmb = combinedRequests.reduce((sum, r) => sum + convertToRmb(r.totalRmb, r.currency), 0);
  const totalPickedQty = Object.values(itemPickedQtyMap).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);

  // Helper to calculate cost for a single rate line
  const calcRateCost = calculateCargoRateLineCost;

  const ratesTotalCartons = cargoRates.reduce((sum, r) => sum + (parseInt(r.cartons, 10) || 0), 0);
  const totalCargoPrice = cargoRates.reduce((sum, r) => sum + calcRateCost(r), 0);

  const handleAddRate = () => {
    const nextNum = cargoRates.length + 1;
    setCargoRates(prev => [
      ...prev,
      {
        id: `rate-${Date.now()}-${nextNum}`,
        typeName: `Cargo Type ${nextNum}`,
        cartons: "",
        uom: "per CBM",
        price: "",
        rateBasis: "",
        totalCost: 0
      }
    ]);
  };

  const handleRemoveRate = (id) => {
    if (cargoRates.length <= 1) return;
    setCargoRates(prev => prev.filter(r => r.id !== id));
  };

  const handleUpdateRate = (id, field, value) => {
    setCargoRates(prev => prev.map(r => {
      if (r.id !== id) return r;
      const updated = { ...r, [field]: value };
      if (field === "uom" && value === "per Pc" && !updated.rateBasis && totalPickedQty > 0) {
        updated.rateBasis = totalPickedQty;
      } else if (field === "uom" && value === "per Carton" && updated.cartons) {
        updated.rateBasis = updated.cartons;
      } else if (field === "cartons" && updated.uom === "per Carton") {
        updated.rateBasis = value;
      }
      updated.totalCost = calcRateCost(updated);
      return updated;
    }));
  };

  // Total Cargo cartons calculation from item-level carton settings
  const calculatedCargoCartons = combinedRequests.reduce((sum, r) => {
    const pickedQ = parseFloat(itemPickedQtyMap[r.id]) || (r.vendorOrderQuantity || r.orderQuantity || 1);
    const ctnVal = itemPickedCartonMap[r.id] ?? r.itemsPerCarton;
    const ctnNum = parseInt(ctnVal, 10);
    if (!isNaN(ctnNum) && ctnNum > 0) {
      return sum + Math.ceil(pickedQ / ctnNum);
    }
    return sum;
  }, 0);

  const [totalCartonsInput, setTotalCartonsInput] = useState(() => {
    return calculatedCargoCartons > 0 ? String(calculatedCargoCartons) : "";
  });

  useEffect(() => {
    if (ratesTotalCartons > 0) {
      setTotalCartonsInput(String(ratesTotalCartons));
    } else if (calculatedCargoCartons > 0 && !totalCartonsInput) {
      setTotalCartonsInput(String(calculatedCargoCartons));
    }
  }, [ratesTotalCartons, calculatedCargoCartons]);

  const effectiveTotalCartons = totalCartonsInput !== "" 
    ? (parseInt(totalCartonsInput, 10) || 0) 
    : (ratesTotalCartons > 0 ? ratesTotalCartons : calculatedCargoCartons);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!shipDate || !String(shipDate).trim()) {
      setCartonError("Shipping Date is compulsory. Please select the Shipping Date before submitting.");
      return;
    }
    if (!eta || !String(eta).trim()) {
      setCartonError("Expected Cargo ETA is compulsory. Please select the Expected Cargo ETA before submitting.");
      return;
    }
    const finalCartons = totalCartonsInput !== "" ? parseInt(totalCartonsInput, 10) : (ratesTotalCartons > 0 ? ratesTotalCartons : calculatedCargoCartons);
    if (!finalCartons || isNaN(finalCartons) || finalCartons <= 0) {
      setCartonError("Please enter the Total Cartons for this cargo shipment.");
      return;
    }

    const selectedCompany = cargoCompanies.find(cc => cc.id === cargoCompanyId);
    const companyName = selectedCompany?.name || "Cargo Shipment";

    const finalRates = cargoRates.map((r, idx) => ({
      ...r,
      typeName: r.typeName?.trim() || `Cargo Type ${idx + 1}`,
      cartons: parseInt(r.cartons, 10) || 0,
      price: parseFloat(r.price || 0),
      rateBasis: r.uom === "per Carton" ? parseFloat(r.rateBasis || r.cartons || 0) : parseFloat(r.rateBasis || 0),
      totalCost: calcRateCost(r)
    }));

    const uomSummary = Array.from(new Set(finalRates.map(r => r.uom).filter(Boolean))).join(", ") || "per CBM";
    const primaryRate = finalRates[0] || {};
    const totalCbm = finalRates.filter(r => r.uom === "per CBM").reduce((s, r) => s + (parseFloat(r.rateBasis) || 0), 0);

    onSave({
      vendorId,
      vendorName: vendorName || "",
      cargoOrderDate: new Date().toISOString().split("T")[0],
      cargoDetail: companyName, // Cargo company is enough!
      cargoRates: finalRates,
      currency,
      cargoPrice: primaryRate.price || 0,
      cargoPriceUom: uomSummary,
      cbmPackingList: totalCbm || primaryRate.rateBasis || 0,
      totalCargoPrice: totalCargoPrice,
      totalCartons: finalCartons,
      modeOfTransport: mode,
      cargoCompanyId: cargoCompanyId,
      cargoShippingDate: shipDate,
      cargoEta: eta,
      packingListFile: packingListFile?.name || "",
      packingListData: packingListFile?.data || "",
      invoiceFile: invoiceFile?.name || "",
      invoiceData: invoiceFile?.data || "",
      cargoReceiptFile: cargoReceiptFile?.name || "",
      cargoReceiptData: cargoReceiptFile?.data || "",
      isMaterialRec: "No"
    }, itemPickedQtyMap, itemPickedCartonMap, selectedIds);
  };

  return (
    <div className="modal-overlay">
      <div className="glass-panel modal-content" style={{ maxWidth: "680px" }}>
        <h3 style={{ fontSize: "1.4rem", marginBottom: "6px", color: "var(--primary)" }}>Create Combined Cargo Shipment</h3>
        <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: "16px" }}>
          Vendor: <strong>{vendorName}</strong> | Combining <strong>{selectedIds.length}</strong> items | Total Cartons: <strong style={{ color: "#f59e0b" }}>📦 {effectiveTotalCartons > 0 ? `${effectiveTotalCartons} Cartons` : "To be specified"}</strong> | Value: ¥{totalItemSpendInRmb.toLocaleString(undefined, { maximumFractionDigits: 0 })} Est. RMB
        </p>

        {cartonError && (
          <div style={{ background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.4)", borderRadius: "8px", padding: "10px 14px", marginBottom: "14px", display: "flex", alignItems: "center", gap: "8px", color: "#f87171", fontSize: "0.85rem", fontWeight: 600 }}>
            <AlertTriangle size={16} /> {cartonError}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          
          {/* Shipping logistics: Cargo Company & Transport Mode at Top */}
          <div className="form-row">
            <div className="form-group">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                <label className="form-label" style={{ margin: 0, fontWeight: 700 }}>Cargo Company / Shipper *</label>
                {onAddCargoCompany && (
                  <button 
                    type="button" 
                    onClick={() => setShowQuickCargoCompanyModal(true)} 
                    style={{ 
                      color: "#38bdf8", 
                      cursor: "pointer", 
                      fontSize: "0.8rem", 
                      background: "none", 
                      border: "none", 
                      display: "inline-flex", 
                      alignItems: "center", 
                      gap: "4px",
                      fontWeight: 600
                    }}
                  >
                    <Plus size={13} /> Create New Transport Company
                  </button>
                )}
              </div>
              <select 
                className="form-control" 
                value={cargoCompanyId} 
                onChange={e => setCargoCompanyId(e.target.value)}
                required
              >
                <option value="">Select Cargo Company...</option>
                {cargoCompanies.filter(cc => cc.status !== "Inactive").map(cc => {
                  const metrics = calculateCargoCompanyMetrics(cc, cargos, requests);
                  const scoreText = metrics.scorePending
                    ? `Rating: Pending [${metrics.completedCount}/5]`
                    : `Rating: ${metrics.score}/100`;
                  return (
                    <option key={cc.id} value={cc.id}>
                      {cc.name} ({scoreText})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 700 }}>Transport Mode</label>
              <select className="form-control" value={mode} onChange={e => setMode(e.target.value)}>
                <option value="Sea">Sea Cargo</option>
                <option value="Air">Air Freight</option>
                <option value="Road">Road / Land Transport</option>
                <option value="Train">Train Cargo</option>
              </select>
            </div>
          </div>

          {/* Item Breakdown, Pickup Quantity & Cartons */}
          <div style={{ background: "var(--bg-card, #f8fafc)", padding: "16px", borderRadius: "10px", border: "1px solid var(--border-glass, rgba(226, 232, 240, 0.8))" }}>
            <div style={{ fontSize: "0.88rem", fontWeight: 700, color: "var(--primary)", marginBottom: "10px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
              <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>📦 Item Quantity &amp; Cartons Picked for Cargo</span>
              <span style={{ fontSize: "0.82rem", color: "#f59e0b", fontWeight: 700 }}>Total Cartons: 📦 {effectiveTotalCartons > 0 ? `${effectiveTotalCartons} Ctns` : "Set Below"}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "220px", overflowY: "auto" }}>
              {combinedRequests.map(r => {
                const vendorQty = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0);
                const currentPicked = itemPickedQtyMap[r.id] ?? vendorQty;
                const remaining = Math.max(0, vendorQty - currentPicked);
                const ctnVal = itemPickedCartonMap[r.id] ?? r.itemsPerCarton ?? "";
                const ctnNum = parseInt(ctnVal, 10);
                const hasValidCtn = !isNaN(ctnNum) && ctnNum > 0;
                const itemCartons = hasValidCtn ? Math.ceil(currentPicked / ctnNum) : null;

                return (
                  <div key={r.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", fontSize: "0.85rem", background: "var(--bg-input, #ffffff)", padding: "10px 14px", borderRadius: "8px", border: "1px solid var(--border-glass, #e2e8f0)", flexWrap: "wrap" }}>
                    <div style={{ flex: "1 1 180px" }}>
                      <strong style={{ color: "var(--text-main)", fontSize: "0.92rem" }}>{r.model}</strong>
                      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginTop: "2px" }}>Vendor Confirmed Qty: <strong>{vendorQty} Pcs</strong></div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                      {/* Picked Qty */}
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
                        <span style={{ fontSize: "0.72rem", color: "var(--primary)", fontWeight: 700, marginBottom: "2px" }}>Qty Picked:</span>
                        <input 
                          type="number" 
                          min="1" 
                          style={{ width: "85px", padding: "4px 8px", fontSize: "0.86rem", fontWeight: 700, textAlign: "center" }}
                          className="form-control"
                          value={currentPicked}
                          onChange={e => {
                            const val = parseInt(e.target.value || 0);
                            setItemPickedQtyMap(prev => ({ ...prev, [r.id]: val }));
                          }}
                        />
                      </div>

                      {/* Items / Carton */}
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
                        <span style={{ fontSize: "0.72rem", color: "#f59e0b", fontWeight: 700, marginBottom: "2px" }}>Items / Ctn:</span>
                        <input 
                          type="number" 
                          min="1" 
                          style={{
                            width: "80px", 
                            padding: "4px 8px", 
                            fontSize: "0.86rem", 
                            fontWeight: 700, 
                            textAlign: "center",
                            borderColor: hasValidCtn ? "#10b981" : undefined,
                            background: hasValidCtn ? "rgba(16, 185, 129, 0.08)" : undefined
                          }}
                          className="form-control"
                          value={ctnVal}
                          placeholder="Pcs/ctn"
                          onChange={e => {
                            const val = e.target.value;
                            setItemPickedCartonMap(prev => {
                              const next = { ...prev };
                              if (val === "") {
                                delete next[r.id];
                              } else {
                                const num = parseInt(val, 10);
                                if (!isNaN(num)) next[r.id] = num;
                              }
                              return next;
                            });
                            if (cartonError) setCartonError("");
                          }}
                        />
                      </div>

                      {/* Cartons Badge */}
                      <div style={{ minWidth: "80px", textAlign: "right" }}>
                        {hasValidCtn ? (
                          <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "#f59e0b", background: "rgba(245,158,11,0.12)", border: "1px solid rgba(245,158,11,0.3)", padding: "3px 8px", borderRadius: "6px", whiteSpace: "nowrap" }}>
                            📦 {itemCartons} ctns
                          </span>
                        ) : (
                          <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", padding: "3px 8px", whiteSpace: "nowrap" }}>
                            (in total)
                          </span>
                        )}
                      </div>

                      {remaining > 0 ? (
                        <span style={{ fontSize: "0.74rem", fontWeight: 700, background: "rgba(245,158,11,0.15)", color: "#b45309", border: "1px solid rgba(245,158,11,0.3)", padding: "3px 8px", borderRadius: "6px", whiteSpace: "nowrap" }}>
                          {remaining} Pcs stays
                        </span>
                      ) : currentPicked > vendorQty ? (
                        <span style={{ fontSize: "0.74rem", fontWeight: 700, background: "rgba(16,185,129,0.15)", color: "#059669", border: "1px solid rgba(16,185,129,0.3)", padding: "3px 8px", borderRadius: "6px", whiteSpace: "nowrap" }}>
                          +{currentPicked - vendorQty} extra
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Shipping logistics: Dates */}
          <div className="form-row">
            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>
                Shipping Date <span style={{ color: "#ef4444" }}>*</span>
              </label>
              <input 
                type="date" 
                className="form-control" 
                value={shipDate}
                required
                onChange={e => {
                  const val = e.target.value;
                  setShipDate(val);
                  if (val) {
                    setEta(calculateDefaultCargoEta(val, 45));
                  }
                }}
              />
            </div>
            
            <div className="form-group">
              <label className="form-label" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 600 }}>
                <span>Expected Cargo ETA <span style={{ color: "#ef4444" }}>*</span></span>
                {shipDate && eta && eta === calculateDefaultCargoEta(shipDate, 45) && (
                  <span style={{ fontSize: "0.72rem", color: "var(--primary)", fontWeight: 500 }}>
                    Auto (+45 days)
                  </span>
                )}
              </label>
              <input 
                type="date" 
                className="form-control" 
                value={eta}
                required
                onChange={e => setEta(e.target.value)}
              />
            </div>
          </div>

          {/* Multi-Type Cargo Rates & Package Types (Dynamic with + Sign) */}
          <div style={{ background: "var(--bg-card, #f8fafc)", padding: "16px", borderRadius: "10px", border: "1px solid var(--border-glass, rgba(226, 232, 240, 0.8))" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <div style={{ fontSize: "0.92rem", fontWeight: 700, color: "var(--primary)", display: "flex", alignItems: "center", gap: "6px" }}>
                  <span>📦 Cargo Rates &amp; Package Types</span>
                  {cargoRates.length > 1 && (
                    <span style={{ fontSize: "0.72rem", background: "rgba(168, 85, 247, 0.15)", color: "#c084fc", border: "1px solid rgba(168, 85, 247, 0.3)", padding: "2px 8px", borderRadius: "10px", fontWeight: 700 }}>
                      {cargoRates.length} Types
                    </span>
                  )}
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "2px" }}>
                  Add multiple cargo rate types in this shipment (e.g. 10 cartons per CBM + 10 cartons per pc).
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 600 }}>Currency:</span>
                  <select 
                    className="form-control" 
                    style={{ width: "95px", height: "30px", fontSize: "0.8rem", fontWeight: 700, padding: "2px 8px" }} 
                    value={currency} 
                    onChange={e => setCurrency(e.target.value)}
                  >
                    <option value="RMB">RMB (¥)</option>
                    <option value="USD">USD ($)</option>
                    <option value="INR">INR (₹)</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleAddRate}
                  className="btn btn-sm btn-secondary"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    color: "#38bdf8",
                    borderColor: "rgba(56, 189, 248, 0.4)",
                    fontWeight: 700,
                    fontSize: "0.8rem",
                    padding: "4px 10px",
                    height: "30px"
                  }}
                  title="Add another cargo rate / package type"
                >
                  <Plus size={14} /> Add Cargo Type
                </button>
              </div>
            </div>

            {/* List of Cargo Rate Lines */}
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {cargoRates.map((rate, idx) => {
                const lineCost = calcRateCost(rate);
                return (
                  <div 
                    key={rate.id || idx}
                    style={{
                      background: "var(--bg-main, rgba(255, 255, 255, 0.05))",
                      border: "1px solid var(--border-glass, rgba(148, 163, 184, 0.2))",
                      borderRadius: "8px",
                      padding: "10px 12px"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span style={{ fontSize: "0.75rem", fontWeight: 800, color: "var(--text-muted)", textTransform: "uppercase" }}>
                          Type #{idx + 1}
                        </span>
                        <input
                          type="text"
                          value={rate.typeName}
                          onChange={e => handleUpdateRate(rate.id, "typeName", e.target.value)}
                          placeholder={`Cargo Type ${idx + 1}`}
                          style={{
                            background: "transparent",
                            border: "none",
                            borderBottom: "1px dashed var(--border-glass, #cbd5e1)",
                            fontSize: "0.82rem",
                            fontWeight: 600,
                            color: "var(--text-main)",
                            padding: "1px 4px",
                            width: "160px"
                          }}
                        />
                      </div>
                      {cargoRates.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveRate(rate.id)}
                          style={{
                            background: "none",
                            border: "none",
                            color: "#ef4444",
                            cursor: "pointer",
                            padding: "2px 6px",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "3px",
                            fontSize: "0.75rem"
                          }}
                          title="Remove this cargo type"
                        >
                          <Trash2 size={13} /> Remove
                        </button>
                      )}
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr 1.1fr 1.2fr 1.2fr", gap: "8px", alignItems: "flex-end" }}>
                      {/* Cartons */}
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, display: "block", marginBottom: "3px" }}>
                          Cartons *
                        </label>
                        <input
                          type="number"
                          min="0"
                          className="form-control"
                          style={{ fontSize: "0.82rem", padding: "5px 8px", fontWeight: 700, color: "var(--warning, #f59e0b)" }}
                          placeholder="Ctns"
                          value={rate.cartons}
                          onChange={e => handleUpdateRate(rate.id, "cartons", e.target.value)}
                        />
                      </div>

                      {/* Price Unit (UOM) */}
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, display: "block", marginBottom: "3px" }}>
                          Price Unit (UOM)
                        </label>
                        <select
                          className="form-control"
                          style={{ fontSize: "0.82rem", padding: "5px 8px" }}
                          value={rate.uom}
                          onChange={e => handleUpdateRate(rate.id, "uom", e.target.value)}
                        >
                          {CARGO_UOM_OPTIONS.map(uomOpt => (
                            <option key={uomOpt} value={uomOpt}>{uomOpt}</option>
                          ))}
                        </select>
                      </div>

                      {/* Shipping Rate */}
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, display: "block", marginBottom: "3px" }}>
                          Rate ({getCurrencySymbol(currency)})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="form-control"
                          style={{ fontSize: "0.82rem", padding: "5px 8px" }}
                          placeholder="Rate"
                          value={rate.price}
                          onChange={e => handleUpdateRate(rate.id, "price", e.target.value)}
                        />
                      </div>

                      {/* Measurement / Basis */}
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, display: "block", marginBottom: "3px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {rate.uom === "per CBM" ? "CBM (m³)" : rate.uom === "per Pc" ? "Pcs" : rate.uom === "per KG" ? "Weight (KG)" : rate.uom === "per Carton" ? "Cartons" : "Basis (1)"}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="form-control"
                          style={{ fontSize: "0.82rem", padding: "5px 8px" }}
                          placeholder={rate.uom === "per CBM" ? "Vol m³" : rate.uom === "per Pc" ? "Pcs" : rate.uom === "per KG" ? "KG" : rate.uom === "per Carton" ? "Ctns" : "Flat"}
                          disabled={rate.uom === "Flat Rate"}
                          value={rate.uom === "Flat Rate" ? "" : rate.rateBasis}
                          onChange={e => handleUpdateRate(rate.id, "rateBasis", e.target.value)}
                        />
                      </div>

                      {/* Calculated Cost */}
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, display: "block", marginBottom: "3px" }}>
                          Cost
                        </label>
                        <div 
                          style={{
                            height: "33px",
                            display: "flex",
                            alignItems: "center",
                            padding: "0 8px",
                            borderRadius: "6px",
                            background: "rgba(16, 185, 129, 0.1)",
                            border: "1px solid rgba(16, 185, 129, 0.3)",
                            color: "#10b981",
                            fontWeight: 700,
                            fontSize: "0.84rem"
                          }}
                        >
                          {getCurrencySymbol(currency)}{lineCost.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom summary and add button */}
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: "12px",
              paddingTop: "10px",
              borderTop: "1px solid var(--border-glass, #cbd5e1)",
              flexWrap: "wrap",
              gap: "10px"
            }}>
              <button
                type="button"
                onClick={handleAddRate}
                style={{
                  background: "none",
                  border: "none",
                  color: "#38bdf8",
                  cursor: "pointer",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: 0
                }}
              >
                <Plus size={14} /> + Add Another Cargo Type
              </button>
              
              <div style={{ display: "flex", alignItems: "center", gap: "16px", fontSize: "0.85rem" }}>
                <div>
                  Cartons: <strong style={{ color: "var(--warning, #f59e0b)", fontSize: "0.95rem" }}>📦 {ratesTotalCartons > 0 ? ratesTotalCartons : (effectiveTotalCartons || "—")} Ctns</strong>
                </div>
                <div>
                  Calculated Total: <strong style={{ color: "#10b981", fontSize: "1.05rem" }}>{getCurrencySymbol(currency)}{totalCargoPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Total Cartons Confirmation */}
          <div className="form-row">
            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Total Cartons (Consignment) *</label>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <input 
                  type="number" 
                  min="1"
                  className="form-control" 
                  placeholder={ratesTotalCartons > 0 ? String(ratesTotalCartons) : (calculatedCargoCartons > 0 ? String(calculatedCargoCartons) : "e.g. 50 Cartons")}
                  value={totalCartonsInput}
                  onChange={e => {
                    setTotalCartonsInput(e.target.value);
                    if (cartonError) setCartonError("");
                  }}
                  required
                />
                <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--warning, #f59e0b)", whiteSpace: "nowrap" }}>
                  📦 Cartons
                </span>
              </div>
              <small style={{ color: "var(--text-muted)", fontSize: "0.74rem", marginTop: "2px", display: "block" }}>
                {ratesTotalCartons > 0 
                  ? `Pre-filled from cargo rate package types (${ratesTotalCartons} Ctns). You can adjust if needed.` 
                  : (calculatedCargoCartons > 0 ? `Pre-filled from item carton sizes (${calculatedCargoCartons} Ctns).` : "Enter the total number of cartons for this cargo shipment.")}
              </small>
            </div>
          </div>

          {/* Document Uploads - Optional */}
          <div style={{ padding: "12px 14px", border: "1px dashed var(--border-glass)", borderRadius: "8px" }}>
            <h5 style={{ fontSize: "0.85rem", marginBottom: "12px", color: "var(--secondary)", display: "flex", alignItems: "center", gap: "6px" }}>
              <Upload size={14} /> Cargo Documents <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(Optional — can be uploaded later)</span>
            </h5>
            <div className="form-row" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>
                  Packing List {uploadingPacking ? <span style={{ color: "#38bdf8", fontSize: "0.72rem" }}>⏳ Uploading...</span> : (packingListFile && <span style={{ color: "var(--success)", fontSize: "0.72rem" }}>✓ {packingListFile.name}</span>)}
                </label>
                <label className="doc-upload-btn" style={{ height: "38px", padding: "6px 12px", fontSize: "0.8rem", cursor: uploadingPacking ? "wait" : "pointer", opacity: uploadingPacking ? 0.7 : 1 }}>
                  <Upload size={13} /> {uploadingPacking ? "⏳ Uploading..." : (packingListFile ? "Replace File" : "Upload Packing List")}
                  <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" disabled={uploadingPacking} onChange={handlePackingChange} style={{ display: "none" }} />
                </label>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>
                  Invoice {uploadingInvoice ? <span style={{ color: "#38bdf8", fontSize: "0.72rem" }}>⏳ Uploading...</span> : (invoiceFile && <span style={{ color: "var(--success)", fontSize: "0.72rem" }}>✓ {invoiceFile.name}</span>)}
                </label>
                <label className="doc-upload-btn" style={{ height: "38px", padding: "6px 12px", fontSize: "0.8rem", cursor: uploadingInvoice ? "wait" : "pointer", opacity: uploadingInvoice ? 0.7 : 1 }}>
                  <Upload size={13} /> {uploadingInvoice ? "⏳ Uploading..." : (invoiceFile ? "Replace File" : "Upload Invoice")}
                  <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" disabled={uploadingInvoice} onChange={handleInvoiceChange} style={{ display: "none" }} />
                </label>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>
                  Cargo Receipt {uploadingReceipt ? <span style={{ color: "#38bdf8", fontSize: "0.72rem" }}>⏳ Uploading...</span> : (cargoReceiptFile && <span style={{ color: "var(--success)", fontSize: "0.72rem" }}>✓ {cargoReceiptFile.name}</span>)}
                </label>
                <label className="doc-upload-btn" style={{ height: "38px", padding: "6px 12px", fontSize: "0.8rem", cursor: uploadingReceipt ? "wait" : "pointer", opacity: uploadingReceipt ? 0.7 : 1 }}>
                  <Upload size={13} /> {uploadingReceipt ? "⏳ Uploading..." : (cargoReceiptFile ? "Replace File" : "Upload Cargo Receipt")}
                  <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" disabled={uploadingReceipt} onChange={handleReceiptChange} style={{ display: "none" }} />
                </label>
              </div>
            </div>
          </div>

          {/* Buttons */}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "10px" }}>
            <button type="button" onClick={onClose} className="btn btn-secondary" disabled={isAnyDocUploading}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={isAnyDocUploading}>
              {isAnyDocUploading ? "⏳ Uploading Documents (Please wait)..." : "Create Cargo"}
            </button>
          </div>

        </form>

        <QuickCreateCargoCompanyModal
          isOpen={showQuickCargoCompanyModal}
          onClose={() => setShowQuickCargoCompanyModal(false)}
          onAddCargoCompany={onAddCargoCompany}
          onCompanyCreated={(newCompany) => {
            if (newCompany?.id) setCargoCompanyId(newCompany.id);
          }}
        />
      </div>
    </div>
  );
}

// 4. EDIT CARGO MODAL
export function EditCargoModal({ cargo, cargos = [], requests = [], cargoCompanies = [], purchasers = [], vendors = [], onAddCargoCompany, onClose, onSave }) {
  useModalEscape(onClose);
  const [currency, setCurrency] = useState(cargo.currency || "RMB");
  const [cargoRates, setCargoRates] = useState(() => {
    return getCargoRates(cargo);
  });
  const [mode, setMode] = useState(cargo.modeOfTransport || "Sea");
  const [cargoCompanyId, setCargoCompanyId] = useState(cargo.cargoCompanyId || "");
  const [cargoVendorId, setCargoVendorId] = useState(() => {
    if (cargo.vendorId) return cargo.vendorId;
    const itemVendor = (requests || []).find(r => isCargoMatch(r.cargoId, cargo) && r.status !== "Cancelled" && (r.vendorId || r.vendorName));
    return itemVendor?.vendorId || "";
  });
  const [shipDate, setShipDate] = useState(cargo.cargoShippingDate || "");
  const [eta, setEta] = useState(cargo.cargoEta || "");
  const [editTotalCartons, setEditTotalCartons] = useState(cargo.totalCartons != null ? String(cargo.totalCartons) : "");
  const [showQuickCargoCompanyModal, setShowQuickCargoCompanyModal] = useState(false);
  const [showItemsList, setShowItemsList] = useState(true);
  // File state: keep existing filename/data OR allow new upload
  const [packingListFile, setPackingListFile] = useState(
    cargo.packingListFile ? { name: cargo.packingListFile, data: cargo.packingListData || "" } : null
  );
  const [invoiceFile, setInvoiceFile] = useState(
    cargo.invoiceFile ? { name: cargo.invoiceFile, data: cargo.invoiceData || "" } : null
  );
  const [cargoReceiptFile, setCargoReceiptFile] = useState(
    cargo.cargoReceiptFile ? { name: cargo.cargoReceiptFile, data: cargo.cargoReceiptData || "" } : null
  );
  const [isRec, setIsRec] = useState(cargo.isMaterialRec || "No");
  const [uploadingPacking, setUploadingPacking] = useState(false);
  const [uploadingInvoice, setUploadingInvoice] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const isAnyDocUploading = uploadingPacking || uploadingInvoice || uploadingReceipt;
  const [formError, setFormError] = useState("");

  const readFile = async (file) => {
    const url = await uploadToCloudinary(file, "makpower_docs");
    return { name: file.name, data: url };
  };

  const handlePackingChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploadingPacking(true);
    try {
      const result = await readFile(file);
      setPackingListFile(result);
    } catch (err) {
      console.error("Packing list upload error:", err);
    } finally {
      setUploadingPacking(false);
    }
  };

  const handleInvoiceChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploadingInvoice(true);
    try {
      const result = await readFile(file);
      setInvoiceFile(result);
    } catch (err) {
      console.error("Invoice upload error:", err);
    } finally {
      setUploadingInvoice(false);
    }
  };

  const handleReceiptChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploadingReceipt(true);
    try {
      const result = await readFile(file);
      setCargoReceiptFile(result);
    } catch (err) {
      console.error("Receipt upload error:", err);
    } finally {
      setUploadingReceipt(false);
    }
  };

  const cargoItems = (requests || []).filter(r => isCargoMatch(r.cargoId, cargo) && r.status !== "Cancelled");
  const totalItemPieces = cargoItems.reduce((sum, r) => sum + (parseFloat(r.vendorOrderQuantity || r.orderQuantity || 0)), 0);
  const totalCartons = calculateCargoTotalCartons(cargo, requests);

  const calcRateCost = calculateCargoRateLineCost;

  const ratesTotalCartons = cargoRates.reduce((sum, r) => sum + (parseInt(r.cartons, 10) || 0), 0);
  const totalCargoPrice = cargoRates.reduce((sum, r) => sum + calcRateCost(r), 0);

  const handleAddRate = () => {
    const nextNum = cargoRates.length + 1;
    setCargoRates(prev => [
      ...prev,
      {
        id: `rate-${Date.now()}-${nextNum}`,
        typeName: `Cargo Type ${nextNum}`,
        cartons: "",
        uom: "per CBM",
        price: "",
        rateBasis: "",
        totalCost: 0
      }
    ]);
  };

  const handleRemoveRate = (id) => {
    if (cargoRates.length <= 1) return;
    setCargoRates(prev => prev.filter(r => r.id !== id));
  };

  const handleUpdateRate = (id, field, value) => {
    setCargoRates(prev => prev.map(r => {
      if (r.id !== id) return r;
      const updated = { ...r, [field]: value };
      if (field === "uom" && value === "per Pc" && !updated.rateBasis && totalItemPieces > 0) {
        updated.rateBasis = totalItemPieces;
      } else if (field === "uom" && value === "per Carton" && updated.cartons) {
        updated.rateBasis = updated.cartons;
      } else if (field === "cartons" && updated.uom === "per Carton") {
        updated.rateBasis = value;
      }
      updated.totalCost = calcRateCost(updated);
      return updated;
    }));
  };

  useEffect(() => {
    if (ratesTotalCartons > 0 && !editTotalCartons) {
      setEditTotalCartons(String(ratesTotalCartons));
    }
  }, [ratesTotalCartons]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!shipDate || !String(shipDate).trim()) {
      setFormError("Shipping Date is compulsory. Please select the Shipping Date before saving.");
      return;
    }
    if (!eta || !String(eta).trim()) {
      setFormError("Expected Cargo ETA is compulsory. Please select the Expected Cargo ETA before saving.");
      return;
    }
    const selectedCompany = cargoCompanies.find(cc => cc.id === cargoCompanyId);
    const companyName = selectedCompany?.name || cargo.cargoDetail || "Cargo Shipment";
    const selectedVendor = (vendors || []).find(v => v.id === cargoVendorId || v.name?.toLowerCase() === String(cargoVendorId).toLowerCase());
    const finalVendorName = selectedVendor?.name || cargo.vendorName || (cargoVendorId && !cargoVendorId.startsWith("v-") ? cargoVendorId : "");

    const finalRates = cargoRates.map((r, idx) => ({
      ...r,
      typeName: r.typeName?.trim() || `Cargo Type ${idx + 1}`,
      cartons: parseInt(r.cartons, 10) || 0,
      price: parseFloat(r.price || 0),
      rateBasis: r.uom === "per Carton" ? parseFloat(r.rateBasis || r.cartons || 0) : parseFloat(r.rateBasis || 0),
      totalCost: calcRateCost(r)
    }));

    const uomSummary = Array.from(new Set(finalRates.map(r => r.uom).filter(Boolean))).join(", ") || "per CBM";
    const primaryRate = finalRates[0] || {};
    const totalCbm = finalRates.filter(r => r.uom === "per CBM").reduce((s, r) => s + (parseFloat(r.rateBasis) || 0), 0);
    const finalCartons = editTotalCartons !== "" ? (parseInt(editTotalCartons, 10) || null) : (ratesTotalCartons > 0 ? ratesTotalCartons : (totalCartons || cargo.totalCartons));

    onSave({
      ...cargo,
      vendorId: cargoVendorId || cargo.vendorId || "",
      vendorName: finalVendorName,
      cargoDetail: companyName, // Cargo company is enough!
      cargoRates: finalRates,
      currency,
      cargoPrice: primaryRate.price || 0,
      cargoPriceUom: uomSummary,
      cbmPackingList: totalCbm || primaryRate.rateBasis || 0,
      totalCargoPrice: totalCargoPrice,
      totalCartons: finalCartons,
      modeOfTransport: mode,
      cargoCompanyId: cargoCompanyId,
      cargoShippingDate: shipDate,
      cargoEta: eta,
      packingListFile: packingListFile?.name || cargo.packingListFile || "",
      packingListData: packingListFile?.data || cargo.packingListData || "",
      invoiceFile: invoiceFile?.name || cargo.invoiceFile || "",
      invoiceData: invoiceFile?.data || cargo.invoiceData || "",
      cargoReceiptFile: cargoReceiptFile?.name || cargo.cargoReceiptFile || "",
      cargoReceiptData: cargoReceiptFile?.data || cargo.cargoReceiptData || "",
      isMaterialRec: isRec
    });
  };

  return (
    <div className="modal-overlay">
      <div className="glass-panel modal-content" style={{ maxWidth: "680px", maxHeight: "90vh", overflowY: "auto", position: "relative" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px" }}>
          <div>
            <h3 style={{ fontSize: "1.35rem", margin: 0, color: "var(--primary)", display: "flex", alignItems: "center", gap: "8px" }}>
              <span>📦 Cargo Details & Shipping Editor</span>
            </h3>
            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: "3px" }}>
              Edit shipment parameters, carrier assignment, ETAs, cartons, pricing, and documents.
            </div>
          </div>
          <button 
            type="button" 
            onClick={onClose} 
            className="btn-icon" 
            style={{ background: "rgba(255,255,255,0.06)", border: "1px solid var(--border-glass)", borderRadius: "50%", width: "32px", height: "32px", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "var(--text-muted)" }}
            title="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ background: "rgba(56, 189, 248, 0.08)", border: "1px solid rgba(56, 189, 248, 0.2)", borderRadius: "8px", padding: "10px 14px", marginBottom: "14px", display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "center", fontSize: "0.84rem" }}>
          <div>Tracking / Code: <strong style={{ color: "#38bdf8", fontFamily: "monospace" }}>{cargo.id}</strong></div>
          <div>|</div>
          <div>Bundled Items: <strong style={{ color: "var(--text-main)" }}>{cargoItems.length} lines</strong></div>
          <div>|</div>
          <div>Total Pieces: <strong style={{ color: "var(--text-main)" }}>{totalItemPieces.toLocaleString()} Pcs</strong></div>
          <div>|</div>
          <div>Total Cartons: <strong style={{ color: "var(--warning, #f59e0b)" }}>📦 {totalCartons} Cartons</strong></div>
        </div>

        {/* Collapsible Bundled Items List */}
        {cargoItems.length > 0 && (
          <div style={{ marginBottom: "14px", border: "1px solid var(--border-glass)", borderRadius: "8px", padding: "10px 12px", background: "rgba(0, 0, 0, 0.14)" }}>
            <div 
              onClick={() => setShowItemsList(prev => !prev)}
              style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text-main)", display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", userSelect: "none" }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <span>📦 Bundled Items in this Cargo ({cargoItems.length})</span>
                <span style={{ fontSize: "0.75rem", color: "var(--primary)" }}>{showItemsList ? "▲ Hide" : "▼ Show"}</span>
              </span>
              <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>Total: {totalItemPieces.toLocaleString()} Pcs</span>
            </div>
            {showItemsList && (
              <div style={{ maxHeight: "140px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px", marginTop: "8px" }}>
                {cargoItems.map((itm, idx) => {
                  const pName = itm.purchaserName || getPurchaserDisplayName(itm, purchasers);
                  const qty = Number(itm.vendorOrderQuantity || itm.orderQuantity) || 0;
                  return (
                    <div key={itm.id || idx} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.78rem", padding: "5px 10px", background: "rgba(255,255,255,0.03)", borderRadius: "4px" }}>
                      <div>
                        <strong style={{ color: "var(--text-main)" }}>{itm.model || "Item"}</strong>
                        <span style={{ color: "var(--text-muted)", marginLeft: "6px" }}>(#{itm.id})</span>
                        {pName && <span style={{ color: "var(--primary)", marginLeft: "8px" }}>👤 {pName}</span>}
                      </div>
                      <div style={{ fontWeight: 600, color: "var(--text-main)" }}>
                        {qty.toLocaleString()} Pcs
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {formError && (
          <div style={{ background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.4)", borderRadius: "8px", padding: "10px 14px", marginBottom: "14px", display: "flex", alignItems: "center", gap: "8px", color: "#f87171", fontSize: "0.85rem", fontWeight: 600 }}>
            <AlertTriangle size={16} /> {formError}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          
          {/* Vendor Assignment */}
          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 700, display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
              <span>🏢 Vendor</span>
              {!cargoVendorId && <span style={{ color: "var(--warning, #f59e0b)", fontSize: "0.78rem" }}>⚠️ Vendor not assigned</span>}
            </label>
            <select
              className="form-control"
              value={cargoVendorId}
              onChange={(e) => setCargoVendorId(e.target.value)}
              style={{ fontWeight: 600, borderColor: !cargoVendorId ? "var(--warning, #f59e0b)" : undefined }}
            >
              <option value="">-- Select Vendor ({vendors.length} available) --</option>
              {vendors.map(v => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
              {cargo.vendorName && !vendors.some(v => v.name?.toLowerCase() === cargo.vendorName?.toLowerCase()) && (
                <option value={cargo.vendorId || cargo.vendorName}>
                  {cargo.vendorName} (Original Vendor)
                </option>
              )}
            </select>
          </div>

          {/* Shipping logistics: Cargo Company, Transport Mode, Dates */}
          <div className="form-row">
            <div className="form-group">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                <label className="form-label" style={{ margin: 0, fontWeight: 700 }}>Cargo Company *</label>
                {onAddCargoCompany && (
                  <button 
                    type="button" 
                    onClick={() => setShowQuickCargoCompanyModal(true)} 
                    style={{ 
                      color: "#38bdf8", 
                      cursor: "pointer", 
                      fontSize: "0.8rem", 
                      background: "none", 
                      border: "none", 
                      display: "inline-flex", 
                      alignItems: "center", 
                      gap: "4px",
                      fontWeight: 600
                    }}
                  >
                    <Plus size={13} /> Create New Transport Company
                  </button>
                )}
              </div>
              <select 
                className="form-control" 
                value={cargoCompanyId} 
                onChange={e => setCargoCompanyId(e.target.value)}
              >
                <option value="">Select Cargo Company...</option>
                {cargoCompanies.filter(cc => cc.status !== "Inactive").map(cc => {
                  const metrics = calculateCargoCompanyMetrics(cc, cargos, requests);
                  const scoreText = metrics.scorePending
                    ? `Rating: Pending [${metrics.completedCount}/5]`
                    : `Rating: ${metrics.score}/100`;
                  return (
                    <option key={cc.id} value={cc.id}>
                      {cc.name} ({scoreText})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 700 }}>Transport Mode</label>
              <select className="form-control" value={mode} onChange={e => setMode(e.target.value)}>
                <option value="Sea">Sea Cargo</option>
                <option value="Air">Air Freight</option>
                <option value="Land">Land Delivery</option>
                <option value="Express">Express / Courier</option>
              </select>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>
                Shipping Date <span style={{ color: "#ef4444" }}>*</span>
              </label>
              <input 
                type="date" 
                className="form-control" 
                value={shipDate}
                required
                onChange={e => {
                  const val = e.target.value;
                  setShipDate(val);
                  if (val) {
                    setEta(calculateDefaultCargoEta(val, 45));
                  }
                }}
              />
            </div>
            
            <div className="form-group">
              <label className="form-label" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 600 }}>
                <span>Expected Cargo ETA <span style={{ color: "#ef4444" }}>*</span></span>
                {shipDate && eta && eta === calculateDefaultCargoEta(shipDate, 45) && (
                  <span style={{ fontSize: "0.72rem", color: "var(--primary)", fontWeight: 500 }}>
                    Auto (+45 days)
                  </span>
                )}
              </label>
              <input 
                type="date" 
                className="form-control" 
                value={eta}
                required
                onChange={e => setEta(e.target.value)}
              />
            </div>
          </div>

          {/* Multi-Type Cargo Rates & Package Types (Dynamic with + Sign) */}
          <div style={{ background: "var(--bg-card, #f8fafc)", padding: "16px", borderRadius: "10px", border: "1px solid var(--border-glass, rgba(226, 232, 240, 0.8))" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <div style={{ fontSize: "0.92rem", fontWeight: 700, color: "var(--primary)", display: "flex", alignItems: "center", gap: "6px" }}>
                  <span>📦 Cargo Rates &amp; Package Types</span>
                  {cargoRates.length > 1 && (
                    <span style={{ fontSize: "0.72rem", background: "rgba(168, 85, 247, 0.15)", color: "#c084fc", border: "1px solid rgba(168, 85, 247, 0.3)", padding: "2px 8px", borderRadius: "10px", fontWeight: 700 }}>
                      {cargoRates.length} Types
                    </span>
                  )}
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "2px" }}>
                  Multiple cargo rate types in this shipment (e.g. 10 cartons per CBM + 10 cartons per pc).
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 600 }}>Currency:</span>
                  <select 
                    className="form-control" 
                    style={{ width: "95px", height: "30px", fontSize: "0.8rem", fontWeight: 700, padding: "2px 8px" }} 
                    value={currency} 
                    onChange={e => setCurrency(e.target.value)}
                  >
                    <option value="RMB">RMB (¥)</option>
                    <option value="USD">USD ($)</option>
                    <option value="INR">INR (₹)</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleAddRate}
                  className="btn btn-sm btn-secondary"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    color: "#38bdf8",
                    borderColor: "rgba(56, 189, 248, 0.4)",
                    fontWeight: 700,
                    fontSize: "0.8rem",
                    padding: "4px 10px",
                    height: "30px"
                  }}
                  title="Add another cargo rate / package type"
                >
                  <Plus size={14} /> Add Cargo Type
                </button>
              </div>
            </div>

            {/* List of Cargo Rate Lines */}
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {cargoRates.map((rate, idx) => {
                const lineCost = calcRateCost(rate);
                return (
                  <div 
                    key={rate.id || idx}
                    style={{
                      background: "var(--bg-main, rgba(255, 255, 255, 0.05))",
                      border: "1px solid var(--border-glass, rgba(148, 163, 184, 0.2))",
                      borderRadius: "8px",
                      padding: "10px 12px"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span style={{ fontSize: "0.75rem", fontWeight: 800, color: "var(--text-muted)", textTransform: "uppercase" }}>
                          Type #{idx + 1}
                        </span>
                        <input
                          type="text"
                          value={rate.typeName}
                          onChange={e => handleUpdateRate(rate.id, "typeName", e.target.value)}
                          placeholder={`Cargo Type ${idx + 1}`}
                          style={{
                            background: "transparent",
                            border: "none",
                            borderBottom: "1px dashed var(--border-glass, #cbd5e1)",
                            fontSize: "0.82rem",
                            fontWeight: 600,
                            color: "var(--text-main)",
                            padding: "1px 4px",
                            width: "160px"
                          }}
                        />
                      </div>
                      {cargoRates.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveRate(rate.id)}
                          style={{
                            background: "none",
                            border: "none",
                            color: "#ef4444",
                            cursor: "pointer",
                            padding: "2px 6px",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "3px",
                            fontSize: "0.75rem"
                          }}
                          title="Remove this cargo type"
                        >
                          <Trash2 size={13} /> Remove
                        </button>
                      )}
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr 1.1fr 1.2fr 1.2fr", gap: "8px", alignItems: "flex-end" }}>
                      {/* Cartons */}
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, display: "block", marginBottom: "3px" }}>
                          Cartons *
                        </label>
                        <input
                          type="number"
                          min="0"
                          className="form-control"
                          style={{ fontSize: "0.82rem", padding: "5px 8px", fontWeight: 700, color: "var(--warning, #f59e0b)" }}
                          placeholder="Ctns"
                          value={rate.cartons}
                          onChange={e => handleUpdateRate(rate.id, "cartons", e.target.value)}
                        />
                      </div>

                      {/* Price Unit (UOM) */}
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, display: "block", marginBottom: "3px" }}>
                          Price Unit (UOM)
                        </label>
                        <select
                          className="form-control"
                          style={{ fontSize: "0.82rem", padding: "5px 8px" }}
                          value={rate.uom}
                          onChange={e => handleUpdateRate(rate.id, "uom", e.target.value)}
                        >
                          {CARGO_UOM_OPTIONS.map(uomOpt => (
                            <option key={uomOpt} value={uomOpt}>{uomOpt}</option>
                          ))}
                        </select>
                      </div>

                      {/* Shipping Rate */}
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, display: "block", marginBottom: "3px" }}>
                          Rate ({getCurrencySymbol(currency)})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="form-control"
                          style={{ fontSize: "0.82rem", padding: "5px 8px" }}
                          placeholder="Rate"
                          value={rate.price}
                          onChange={e => handleUpdateRate(rate.id, "price", e.target.value)}
                        />
                      </div>

                      {/* Measurement / Basis */}
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, display: "block", marginBottom: "3px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {rate.uom === "per CBM" ? "CBM (m³)" : rate.uom === "per Pc" ? "Pcs" : rate.uom === "per KG" ? "Weight (KG)" : rate.uom === "per Carton" ? "Cartons" : "Basis (1)"}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="form-control"
                          style={{ fontSize: "0.82rem", padding: "5px 8px" }}
                          placeholder={rate.uom === "per CBM" ? "Vol m³" : rate.uom === "per Pc" ? "Pcs" : rate.uom === "per KG" ? "KG" : rate.uom === "per Carton" ? "Ctns" : "Flat"}
                          disabled={rate.uom === "Flat Rate"}
                          value={rate.uom === "Flat Rate" ? "" : rate.rateBasis}
                          onChange={e => handleUpdateRate(rate.id, "rateBasis", e.target.value)}
                        />
                      </div>

                      {/* Calculated Cost */}
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, display: "block", marginBottom: "3px" }}>
                          Cost
                        </label>
                        <div 
                          style={{
                            height: "33px",
                            display: "flex",
                            alignItems: "center",
                            padding: "0 8px",
                            borderRadius: "6px",
                            background: "rgba(16, 185, 129, 0.1)",
                            border: "1px solid rgba(16, 185, 129, 0.3)",
                            color: "#10b981",
                            fontWeight: 700,
                            fontSize: "0.84rem"
                          }}
                        >
                          {getCurrencySymbol(currency)}{lineCost.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom summary and add button */}
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: "12px",
              paddingTop: "10px",
              borderTop: "1px solid var(--border-glass, #cbd5e1)",
              flexWrap: "wrap",
              gap: "10px"
            }}>
              <button
                type="button"
                onClick={handleAddRate}
                style={{
                  background: "none",
                  border: "none",
                  color: "#38bdf8",
                  cursor: "pointer",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: 0
                }}
              >
                <Plus size={14} /> + Add Another Cargo Type
              </button>
              
              <div style={{ display: "flex", alignItems: "center", gap: "16px", fontSize: "0.85rem" }}>
                <div>
                  Cartons: <strong style={{ color: "var(--warning, #f59e0b)", fontSize: "0.95rem" }}>📦 {ratesTotalCartons > 0 ? ratesTotalCartons : (editTotalCartons || totalCartons || "—")} Ctns</strong>
                </div>
                <div>
                  Calculated Total: <strong style={{ color: "#10b981", fontSize: "1.05rem" }}>{getCurrencySymbol(currency)}{totalCargoPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Total Cartons Confirmation */}
          <div className="form-row">
            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Total Cartons</label>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <input 
                  type="number" 
                  min="1"
                  className="form-control" 
                  placeholder={ratesTotalCartons > 0 ? String(ratesTotalCartons) : (totalCartons ? String(totalCartons) : "e.g. 50 Cartons")}
                  value={editTotalCartons}
                  onChange={e => setEditTotalCartons(e.target.value)}
                />
                <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--warning, #f59e0b)", whiteSpace: "nowrap" }}>
                  📦 Cartons
                </span>
              </div>
              {ratesTotalCartons > 0 && (
                <small style={{ color: "var(--text-muted)", fontSize: "0.74rem", marginTop: "2px", display: "block" }}>
                  Pre-filled from cargo rate package types ({ratesTotalCartons} Ctns). You can adjust if needed.
                </small>
              )}
            </div>
          </div>

          {/* Document Uploads */}
          <div style={{ padding: "12px 14px", border: "1px dashed var(--border-glass)", borderRadius: "8px" }}>
            <h5 style={{ fontSize: "0.85rem", marginBottom: "12px", color: "var(--secondary)", display: "flex", alignItems: "center", gap: "6px" }}>
              <Upload size={14} /> Cargo Documents <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(Optional)</span>
            </h5>
            <div className="form-row" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>
                  Packing List {uploadingPacking ? <span style={{ color: "#38bdf8", fontSize: "0.72rem" }}>⏳ Uploading...</span> : (packingListFile && <span style={{ color: "var(--success)", fontSize: "0.72rem" }}>✓ {packingListFile.name}</span>)}
                  {!packingListFile && !uploadingPacking && <span style={{ color: "#f59e0b", fontSize: "0.72rem" }}> ⚠ Missing</span>}
                </label>
                <label className="doc-upload-btn" style={{ height: "38px", padding: "6px 12px", fontSize: "0.8rem", cursor: uploadingPacking ? "wait" : "pointer", opacity: uploadingPacking ? 0.7 : 1 }}>
                  <Upload size={13} /> {uploadingPacking ? "⏳ Uploading..." : (packingListFile ? "Replace File" : "Upload Packing List")}
                  <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" disabled={uploadingPacking} onChange={handlePackingChange} style={{ display: "none" }} />
                </label>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>
                  Invoice {uploadingInvoice ? <span style={{ color: "#38bdf8", fontSize: "0.72rem" }}>⏳ Uploading...</span> : (invoiceFile && <span style={{ color: "var(--success)", fontSize: "0.72rem" }}>✓ {invoiceFile.name}</span>)}
                  {!invoiceFile && !uploadingInvoice && <span style={{ color: "#f59e0b", fontSize: "0.72rem" }}> ⚠ Missing</span>}
                </label>
                <label className="doc-upload-btn" style={{ height: "38px", padding: "6px 12px", fontSize: "0.8rem", cursor: uploadingInvoice ? "wait" : "pointer", opacity: uploadingInvoice ? 0.7 : 1 }}>
                  <Upload size={13} /> {uploadingInvoice ? "⏳ Uploading..." : (invoiceFile ? "Replace File" : "Upload Invoice")}
                  <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" disabled={uploadingInvoice} onChange={handleInvoiceChange} style={{ display: "none" }} />
                </label>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: "0.78rem" }}>
                  Cargo Receipt {uploadingReceipt ? <span style={{ color: "#38bdf8", fontSize: "0.72rem" }}>⏳ Uploading...</span> : (cargoReceiptFile && <span style={{ color: "var(--success)", fontSize: "0.72rem" }}>✓ {cargoReceiptFile.name}</span>)}
                  {!cargoReceiptFile && !uploadingReceipt && <span style={{ color: "#f59e0b", fontSize: "0.72rem" }}> ⚠ Missing</span>}
                </label>
                <label className="doc-upload-btn" style={{ height: "38px", padding: "6px 12px", fontSize: "0.8rem", cursor: uploadingReceipt ? "wait" : "pointer", opacity: uploadingReceipt ? 0.7 : 1 }}>
                  <Upload size={13} /> {uploadingReceipt ? "⏳ Uploading..." : (cargoReceiptFile ? "Replace File" : "Upload Cargo Receipt")}
                  <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" disabled={uploadingReceipt} onChange={handleReceiptChange} style={{ display: "none" }} />
                </label>
              </div>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Is Cargo Received? (Propagates to all bundled items)</label>
            <select className="form-control" value={isRec} onChange={e => setIsRec(e.target.value)}>
              <option value="No">No - In Transit</option>
              <option value="Yes">Yes - Received at Warehouse</option>
            </select>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "10px" }}>
            <button type="button" onClick={onClose} className="btn btn-secondary" disabled={isAnyDocUploading}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={isAnyDocUploading}>
              {isAnyDocUploading ? "⏳ Uploading Documents (Please wait)..." : "Save Changes"}
            </button>
          </div>

        </form>

        <QuickCreateCargoCompanyModal
          isOpen={showQuickCargoCompanyModal}
          onClose={() => setShowQuickCargoCompanyModal(false)}
          onAddCargoCompany={onAddCargoCompany}
          onCompanyCreated={(newCompany) => {
            if (newCompany?.id) setCargoCompanyId(newCompany.id);
          }}
        />
      </div>
    </div>
  );
}

// ==================== PENDING DOCUMENTS PANEL ====================
function PendingDocumentsPanel({ 
  cargos = [], 
  requests = [], 
  vendors = [], 
  cargoCompanies = [], 
  onUpdateCargo, 
  onUpdateRequest,
  onDeleteCargo,
  onPurgeEmptyCargos,
  currentUser,
  isAdmin,
  handleOpenDocument = () => {}
}) {
  const [uploadingCargo, setUploadingCargo] = useState(null); // cargo being edited for docs
  const [itemPackingFiles, setItemPackingFiles] = useState({}); // { requestId: { name, data } }

  // Top Sort & Search Toolbar States
  const [docSearch, setDocSearch] = useState("");
  const [docSortBy, setDocSortBy] = useState("vendor"); // "vendor" | "cargo" | "item" | "category"
  const [docSortDir, setDocSortDir] = useState("asc"); // "asc" | "desc"
  const [docVendorFilter, setDocVendorFilter] = useState("");
  const [docCategoryFilter, setDocCategoryFilter] = useState("");
  const [purgingEmpty, setPurgingEmpty] = useState(false);

  const readFile = async (file) => {
    const url = await uploadToCloudinary(file, "makpower_docs");
    return { name: file.name, data: url };
  };

  // Only active cargos that have at least 1 non-cancelled item — removes ghost/empty cargos like dfas
  const activeCargosWithItems = useMemo(() => {
    return (cargos || []).filter(c => {
      const cItems = (requests || []).filter(r => r.cargoId === c.id && r.status !== "Cancelled");
      return cItems.length > 0;
    });
  }, [cargos, requests]);

  // Extract distinct vendors for dropdown filter
  const availableVendors = useMemo(() => {
    const vIds = new Set(activeCargosWithItems.map(c => c.vendorId).filter(Boolean));
    return (vendors || []).filter(v => vIds.has(v.id)).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  }, [activeCargosWithItems, vendors]);

  // Extract distinct categories for dropdown filter
  const availableCategories = useMemo(() => {
    const cats = new Set();
    activeCargosWithItems.forEach(c => {
      const cItems = (requests || []).filter(r => r.cargoId === c.id && r.status !== "Cancelled");
      cItems.forEach(item => {
        const cName = cleanCategoryName(item.category);
        if (cName) cats.add(cName);
      });
    });
    return Array.from(cats).sort();
  }, [activeCargosWithItems, requests]);

  // Process sorting and filtering for any list of cargos
  const processCargos = (cargoList) => {
    let list = [...cargoList];

    // Filter by Vendor
    if (docVendorFilter) {
      list = list.filter(c => c.vendorId === docVendorFilter);
    }

    // Filter by Category
    if (docCategoryFilter) {
      list = list.filter(c => {
        const cItems = (requests || []).filter(r => r.cargoId === c.id && r.status !== "Cancelled");
        return cItems.some(i => cleanCategoryName(i.category) === docCategoryFilter);
      });
    }

    // Filter by search query (Vendor, Cargo, Item Name, Category)
    if (docSearch.trim()) {
      const q = docSearch.trim().toLowerCase();
      list = list.filter(c => {
        const vName = (vendors.find(v => v.id === c.vendorId)?.name || "").toLowerCase();
        const cargoCode = (c.id || "").toLowerCase();
        const cItems = (requests || []).filter(r => r.cargoId === c.id && r.status !== "Cancelled");
        const itemNames = cItems.map(i => (i.model || "").toLowerCase()).join(" ");
        const categories = cItems.map(i => (cleanCategoryName(i.category) || "").toLowerCase()).join(" ");

        return vName.includes(q) || cargoCode.includes(q) || itemNames.includes(q) || categories.includes(q);
      });
    }

    // Sort by selected option: Vendor, Cargo, Item Name, Category
    list.sort((a, b) => {
      let valA = "";
      let valB = "";

      if (docSortBy === "vendor") {
        valA = (vendors.find(v => v.id === a.vendorId)?.name || "").toLowerCase();
        valB = (vendors.find(v => v.id === b.vendorId)?.name || "").toLowerCase();
      } else if (docSortBy === "cargo") {
        valA = (a.cargoOrderDate || a.id || "").toLowerCase();
        valB = (b.cargoOrderDate || b.id || "").toLowerCase();
      } else if (docSortBy === "item") {
        const aItems = (requests || []).filter(r => r.cargoId === a.id && r.status !== "Cancelled");
        const bItems = (requests || []).filter(r => r.cargoId === b.id && r.status !== "Cancelled");
        valA = (aItems[0]?.model || "").toLowerCase();
        valB = (bItems[0]?.model || "").toLowerCase();
      } else if (docSortBy === "category") {
        const aItems = (requests || []).filter(r => r.cargoId === a.id && r.status !== "Cancelled");
        const bItems = (requests || []).filter(r => r.cargoId === b.id && r.status !== "Cancelled");
        valA = (cleanCategoryName(aItems[0]?.category) || "").toLowerCase();
        valB = (cleanCategoryName(bItems[0]?.category) || "").toLowerCase();
      }

      if (valA < valB) return docSortDir === "asc" ? -1 : 1;
      if (valA > valB) return docSortDir === "asc" ? 1 : -1;
      return 0;
    });

    return list;
  };

  // Cargos with missing documents vs completed documents
  const rawPendingCargos = activeCargosWithItems.filter(c => !(c.packingListFile && c.packingListData) || !(c.invoiceFile && c.invoiceData) || !(c.cargoReceiptFile && c.cargoReceiptData));
  const rawCompleteCargos = activeCargosWithItems.filter(c => (c.packingListFile && c.packingListData) && (c.invoiceFile && c.invoiceData) && (c.cargoReceiptFile && c.cargoReceiptData));

  const pendingCargos = processCargos(rawPendingCargos);
  const completeCargos = processCargos(rawCompleteCargos);

  const handleCargoDocUpload = async (cargoId, field, dataField, file) => {
    if (!file) return;
    const result = await readFile(file);
    const cargo = cargos.find(c => c.id === cargoId);
    if (!cargo) return;
    const extraUpdates = {};
    if (field === "invoiceFile") {
      extraUpdates.billUploadedAt = new Date().toISOString();
      extraUpdates.billUploadedBy = currentUser?.name || currentUser?.id || "Purchaser";
      extraUpdates.billStatus = "pending_verification";
      extraUpdates.billVerifiedAt = "";
      extraUpdates.billVerifiedBy = "";
    }
    onUpdateCargo({ ...cargo, [field]: result.name, [dataField]: result.data, ...extraUpdates });
  };

  const handleItemPackingUpload = async (requestId, file) => {
    if (!file) return;
    const result = await readFile(file);
    setItemPackingFiles(prev => ({ ...prev, [requestId]: result }));
  };

  const saveItemPacking = (request) => {
    const fileData = itemPackingFiles[request.id];
    if (!fileData) return;
    onUpdateRequest({ ...request, itemPackingListFile: fileData.name, itemPackingListData: fileData.data });
    setItemPackingFiles(prev => { const n = { ...prev }; delete n[request.id]; return n; });
  };

  const handlePurgeEmpty = async () => {
    if (onPurgeEmptyCargos) {
      setPurgingEmpty(true);
      await onPurgeEmptyCargos();
      setPurgingEmpty(false);
    }
  };

  const hasActiveFilters = docSearch || docVendorFilter || docCategoryFilter || docSortBy !== "vendor" || docSortDir !== "asc";

  const resetDocFilters = () => {
    setDocSearch("");
    setDocSortBy("vendor");
    setDocSortDir("asc");
    setDocVendorFilter("");
    setDocCategoryFilter("");
  };

  return (
    <div className="card-fade-in">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px", marginBottom: "16px" }}>
        <div>
          <h3 style={{ fontSize: "1.4rem", marginBottom: "6px", display: "flex", alignItems: "center", gap: "10px" }}>
            <FileText size={22} style={{ color: "#f59e0b" }} /> Pending Document Uploads
          </h3>
          <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", margin: 0 }}>
            Upload packing lists, invoices, and cargo receipts for active shipments. Empty or invalid cargos are automatically purged.
          </p>
        </div>

        {onPurgeEmptyCargos && (
          <button
            type="button"
            onClick={handlePurgeEmpty}
            disabled={purgingEmpty}
            className="btn btn-secondary btn-sm"
            style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.8rem", color: "var(--text-muted)" }}
            title="Purge ghost cargos that have 0 items"
          >
            <Trash2 size={13} /> {purgingEmpty ? "Purging Empty..." : "Purge Empty Cargos"}
          </button>
        )}
      </div>

      {/* TOP SORT & FILTER TOOLBAR (Vendor / Cargo / Item Name / Category) */}
      <div className="glass-panel" style={{ padding: "16px 20px", marginBottom: "20px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          
          {/* Search box */}
          <div style={{ position: "relative", flex: "1 1 260px" }}>
            <Search size={15} style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
            <input
              type="text"
              className="form-control"
              placeholder="Search Vendor, Cargo Code, Item Name, Category..."
              value={docSearch}
              onChange={e => setDocSearch(e.target.value)}
              style={{ paddingLeft: "36px" }}
            />
            {docSearch && (
              <button 
                onClick={() => setDocSearch("")}
                style={{ position: "absolute", right: "10px", top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Sort By selector */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <label style={{ fontSize: "0.82rem", fontWeight: 700, color: "#38bdf8", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: "5px", margin: 0 }}>
              <ArrowUpDown size={14} /> Sort By:
            </label>
            <select
              className="form-control"
              value={docSortBy}
              onChange={e => setDocSortBy(e.target.value)}
              style={{ fontWeight: 600, minWidth: "160px" }}
            >
              <option value="vendor">🏢 Vendor Name</option>
              <option value="cargo">📦 Cargo Code</option>
              <option value="item">🏷️ Item Name</option>
              <option value="category">🗂️ Category</option>
            </select>
            
            <button
              type="button"
              onClick={() => setDocSortDir(prev => prev === "asc" ? "desc" : "asc")}
              className="btn btn-secondary btn-sm"
              style={{ padding: "6px 12px", fontWeight: 700 }}
              title={`Sort Direction: ${docSortDir === "asc" ? "Ascending (A-Z)" : "Descending (Z-A)"}`}
            >
              {docSortDir === "asc" ? "🔼 Asc" : "🔽 Desc"}
            </button>
          </div>

          {/* Filter by Vendor */}
          {availableVendors.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <select
                className="form-control"
                value={docVendorFilter}
                onChange={e => setDocVendorFilter(e.target.value)}
                style={{ minWidth: "150px", fontSize: "0.82rem" }}
              >
                <option value="">All Vendors ({availableVendors.length})</option>
                {availableVendors.map(v => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* Filter by Category */}
          {availableCategories.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <select
                className="form-control"
                value={docCategoryFilter}
                onChange={e => setDocCategoryFilter(e.target.value)}
                style={{ minWidth: "150px", fontSize: "0.82rem" }}
              >
                <option value="">All Categories ({availableCategories.length})</option>
                {availableCategories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
          )}

          {/* Reset Filters */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetDocFilters}
              className="btn btn-secondary btn-sm"
              style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
            >
              <X size={14} /> Clear
            </button>
          )}

        </div>
      </div>

      {pendingCargos.length === 0 ? (
        <div className="glass-panel" style={{ padding: "40px", textAlign: "center", color: "var(--text-muted)" }}>
          <CheckCircle2 size={36} style={{ color: "var(--success)", marginBottom: "12px", display: "inline" }} /><br />
          {hasActiveFilters ? "No pending cargo shipments match the current filters." : "All active cargo shipments have their documents uploaded. No pending uploads."}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          {pendingCargos.map(cargo => {
            const vName = vendors.find(v => v.id === cargo.vendorId)?.name || "—";
            const cargoItems = requests.filter(r => r.cargoId === cargo.id && r.status !== "Cancelled");
            return (
              <div key={cargo.id} className="glass-panel" style={{ padding: "20px" }}>
                {/* Cargo header */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "16px", flexWrap: "wrap", gap: "8px" }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "1rem" }}>Cargo: {cargo.id}</div>
                    <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: "2px" }}>
                      Vendor: <strong>{vName}</strong> | Mode: {cargo.modeOfTransport} | {cargoItems.length} item(s)
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                    {!(cargo.packingListFile && cargo.packingListData) && <span style={{ background: "rgba(245,158,11,0.15)", color: "#f59e0b", border: "1px solid rgba(245,158,11,0.3)", borderRadius: "6px", padding: "3px 10px", fontSize: "0.75rem", fontWeight: 600 }}>⚠ Packing List Missing</span>}
                    {!(cargo.invoiceFile && cargo.invoiceData) && <span style={{ background: "rgba(239,68,68,0.12)", color: "var(--danger)", border: "1px solid rgba(239,68,68,0.25)", borderRadius: "6px", padding: "3px 10px", fontSize: "0.75rem", fontWeight: 600 }}>⚠ Invoice Missing</span>}
                    {!(cargo.cargoReceiptFile && cargo.cargoReceiptData) && <span style={{ background: "rgba(56,189,248,0.12)", color: "#38bdf8", border: "1px solid rgba(56,189,248,0.25)", borderRadius: "6px", padding: "3px 10px", fontSize: "0.75rem", fontWeight: 600 }}>⚠ Cargo Receipt Missing</span>}
                    {onDeleteCargo && cargoItems.length === 0 && (
                      <button 
                        type="button" 
                        onClick={() => onDeleteCargo(cargo.id)} 
                        className="btn btn-danger btn-sm" 
                        style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                        title="Delete empty cargo"
                      >
                        <Trash2 size={12} /> Delete
                      </button>
                    )}
                  </div>
                </div>

                {/* Cargo-level uploads: Packing List, Invoice, Cargo Receipt */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px", marginBottom: "16px" }}>
                  {/* Packing List — cargo level */}
                  <div style={{ background: "rgba(0,0,0,0.15)", borderRadius: "8px", padding: "12px" }}>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "6px", fontWeight: 600 }}>CARGO PACKING LIST</div>
                    {(cargo.packingListFile && cargo.packingListData) ? (
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.85rem", flexWrap: "wrap" }}>
                        <span style={{ color: "var(--success)" }}>✓</span>
                        <button
                          type="button"
                          onClick={() => handleOpenDocument(cargo, "Packing List", cargo.packingListFile, cargo.packingListData, "packingListFile", "packingListData")}
                          title={`Click to open ${cargo.packingListFile}`}
                          className="doc-link-btn"
                          style={{ background: "rgba(56, 189, 248, 0.1)", border: "1px solid rgba(56, 189, 248, 0.3)", padding: "2px 8px", borderRadius: "4px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px", color: "var(--primary, #38bdf8)", fontSize: "0.82rem", fontWeight: 500 }}
                        >
                          📄 {cargo.packingListFile} <ExternalLink size={11} />
                        </button>
                        <label style={{ cursor: "pointer", color: "var(--primary)", fontSize: "0.75rem" }}>
                          Replace
                          <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" style={{ display: "none" }}
                            onChange={e => handleCargoDocUpload(cargo.id, "packingListFile", "packingListData", e.target.files[0])} />
                        </label>
                      </div>
                    ) : (
                      <label className="doc-upload-btn" style={{ height: "36px", padding: "6px 12px", fontSize: "0.8rem" }}>
                        <Upload size={13} /> Upload Cargo Packing List
                        <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" style={{ display: "none" }}
                          onChange={e => handleCargoDocUpload(cargo.id, "packingListFile", "packingListData", e.target.files[0])} />
                      </label>
                    )}
                  </div>

                  {/* Invoice / Vendor Bill — one per cargo */}
                  <div style={{ background: "rgba(0,0,0,0.15)", borderRadius: "8px", padding: "12px" }}>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "6px", fontWeight: 600 }}>VENDOR BILL / INVOICE</div>
                    {(cargo.invoiceFile && cargo.invoiceData) ? (
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.85rem", flexWrap: "wrap" }}>
                          <span style={{ color: "var(--success)" }}>✓</span>
                          <button
                            type="button"
                            onClick={() => handleOpenDocument(cargo, "Invoice", cargo.invoiceFile, cargo.invoiceData, "invoiceFile", "invoiceData")}
                            title={`Click to open ${cargo.invoiceFile}`}
                            className="doc-link-btn"
                            style={{ background: "rgba(56, 189, 248, 0.1)", border: "1px solid rgba(56, 189, 248, 0.3)", padding: "2px 8px", borderRadius: "4px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px", color: "var(--primary, #38bdf8)", fontSize: "0.82rem", fontWeight: 500 }}
                          >
                            📄 {cargo.invoiceFile} <ExternalLink size={11} />
                          </button>
                          <label style={{ cursor: "pointer", color: "var(--primary)", fontSize: "0.75rem" }}>
                            Replace
                            <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" style={{ display: "none" }}
                              onChange={e => handleCargoDocUpload(cargo.id, "invoiceFile", "invoiceData", e.target.files[0])} />
                          </label>
                        </div>
                        {cargo.billStatus === "verified" || cargo.billVerifiedAt ? (
                          <div style={{ color: "var(--success)", fontSize: "0.73rem", marginTop: "6px", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "3px" }}>
                            <CheckCircle2 size={12} /> Verified by Accounts ({cargo.billVerifiedBy || "Rahul"}) on {new Date(cargo.billVerifiedAt).toLocaleDateString()}
                          </div>
                        ) : (
                          <div style={{ color: "#f59e0b", fontSize: "0.73rem", marginTop: "6px", fontWeight: 500, display: "inline-flex", alignItems: "center", gap: "3px" }}>
                            <Clock size={12} /> Uploaded • Awaiting Rahul Accounts verification (4-day SLA)
                          </div>
                        )}
                      </div>
                    ) : (
                      <div>
                        <label className="doc-upload-btn" style={{ height: "36px", padding: "6px 12px", fontSize: "0.8rem" }}>
                          <Upload size={13} /> Upload Vendor Bill
                          <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" style={{ display: "none" }}
                            onChange={e => handleCargoDocUpload(cargo.id, "invoiceFile", "invoiceData", e.target.files[0])} />
                        </label>
                        <div style={{ color: "var(--danger)", fontSize: "0.72rem", marginTop: "4px" }}>
                          * Must upload bill after cargo leaves vendor
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Cargo Receipt — one per cargo */}
                  <div style={{ background: "rgba(0,0,0,0.15)", borderRadius: "8px", padding: "12px" }}>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "6px", fontWeight: 600 }}>CARGO RECEIPT</div>
                    {(cargo.cargoReceiptFile && cargo.cargoReceiptData) ? (
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.85rem", flexWrap: "wrap" }}>
                        <span style={{ color: "var(--success)" }}>✓</span>
                        <button
                          type="button"
                          onClick={() => handleOpenDocument(cargo, "Cargo Receipt", cargo.cargoReceiptFile, cargo.cargoReceiptData, "cargoReceiptFile", "cargoReceiptData")}
                          title={`Click to open ${cargo.cargoReceiptFile}`}
                          className="doc-link-btn"
                          style={{ background: "rgba(56, 189, 248, 0.1)", border: "1px solid rgba(56, 189, 248, 0.3)", padding: "2px 8px", borderRadius: "4px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px", color: "var(--primary, #38bdf8)", fontSize: "0.82rem", fontWeight: 500 }}
                        >
                          📄 {cargo.cargoReceiptFile} <ExternalLink size={11} />
                        </button>
                        <label style={{ cursor: "pointer", color: "var(--primary)", fontSize: "0.75rem" }}>
                          Replace
                          <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" style={{ display: "none" }}
                            onChange={e => handleCargoDocUpload(cargo.id, "cargoReceiptFile", "cargoReceiptData", e.target.files[0])} />
                        </label>
                      </div>
                    ) : (
                      <label className="doc-upload-btn" style={{ height: "36px", padding: "6px 12px", fontSize: "0.8rem" }}>
                        <Upload size={13} /> Upload Cargo Receipt
                        <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" style={{ display: "none" }}
                          onChange={e => handleCargoDocUpload(cargo.id, "cargoReceiptFile", "cargoReceiptData", e.target.files[0])} />
                      </label>
                    )}
                  </div>
                </div>

                {/* Per-item packing lists */}
                {cargoItems.length > 0 && (
                  <div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600, marginBottom: "8px", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                      Per-Order Packing Lists ({cargoItems.length} items)
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      {cargoItems.map(item => {
                        const staged = itemPackingFiles[item.id];
                        return (
                          <div key={item.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-glass)", borderRadius: "6px", padding: "8px 14px", flexWrap: "wrap", gap: "8px" }}>
                            <div style={{ fontSize: "0.85rem" }}>
                              <strong>{item.model}</strong> — Qty: {item.vendorOrderQuantity || item.orderQuantity} units
                              <span style={{ marginLeft: "10px", color: "var(--text-muted)", fontSize: "0.82rem" }}>
                                📅 Order Date: <strong style={{ color: "var(--text-main)" }}>{item.orderDate || "—"}</strong>
                              </span>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                              {item.itemPackingListFile ? (
                                <span style={{ fontSize: "0.78rem", color: "var(--success)" }}>✓ {item.itemPackingListFile}</span>
                              ) : (
                                <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>No packing list</span>
                              )}
                              {staged ? (
                                <>
                                  <span style={{ fontSize: "0.75rem", color: "#f59e0b" }}>📎 {staged.name}</span>
                                  <button onClick={() => saveItemPacking(item)} className="btn btn-success btn-sm" style={{ padding: "4px 10px", fontSize: "0.75rem" }}>
                                    <Check size={12} /> Save
                                  </button>
                                  <button onClick={() => setItemPackingFiles(prev => { const n = { ...prev }; delete n[item.id]; return n; })} className="btn btn-secondary btn-sm" style={{ padding: "4px 8px", fontSize: "0.75rem" }}>✕</button>
                                </>
                              ) : (
                                <label className="doc-upload-btn" style={{ height: "30px", padding: "4px 10px", fontSize: "0.75rem", margin: 0 }}>
                                  <Upload size={11} /> {item.itemPackingListFile ? "Replace" : "Upload"}
                                  <input type="file" accept=".pdf,.xlsx,.xls,.csv,image/*" style={{ display: "none" }}
                                    onChange={e => handleItemPackingUpload(item.id, e.target.files[0])} />
                                </label>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Complete cargos section */}
      {completeCargos.length > 0 && (
        <div style={{ marginTop: "28px" }}>
          <h4 style={{ fontSize: "1rem", marginBottom: "12px", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: "8px" }}>
            <CheckCircle2 size={16} style={{ color: "var(--success)" }} /> Documents Complete ({completeCargos.length} cargos)
          </h4>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {completeCargos.map(cargo => {
              const vName = vendors.find(v => v.id === cargo.vendorId)?.name || "—";
              const cargoItems = requests.filter(r => r.cargoId === cargo.id && r.status !== "Cancelled");
              return (
                <div key={cargo.id} className="glass-panel" style={{ padding: "14px 18px", opacity: 0.75 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                    <div style={{ fontSize: "0.9rem" }}>
                      <strong>{cargo.id}</strong> — {vName} — {cargoItems.length} item(s)
                    </div>
                    <div style={{ display: "flex", gap: "12px", fontSize: "0.8rem", flexWrap: "wrap" }}>
                      <span style={{ color: "var(--success)" }}>✓ Packing List: {cargo.packingListFile}</span>
                      <span style={{ color: "var(--success)" }}>✓ Invoice: {cargo.invoiceFile}</span>
                      <span style={{ color: "var(--success)" }}>✓ Cargo Receipt: {cargo.cargoReceiptFile}</span>
                    </div>
                  </div>
                  {/* Per-item packing list status */}
                  {cargoItems.some(i => i.itemPackingListFile) && (
                    <div style={{ marginTop: "8px", display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      {cargoItems.map(item => item.itemPackingListFile ? (
                        <span key={item.id} style={{ fontSize: "0.72rem", background: "rgba(16,185,129,0.1)", color: "var(--success)", border: "1px solid rgba(16,185,129,0.2)", borderRadius: "4px", padding: "2px 8px" }}>
                          {item.model}: {item.itemPackingListFile}
                        </span>
                      ) : null)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// 5. MY VENDORS PANEL FOR PURCHASERS
function MyVendorsPanel({ currentUser, vendors, requests = [], onAddVendor, onUpdateVendor, onRemoveVendor, onSelectVendor }) {
  const [newVendorName, setNewVendorName] = useState("");
  const [location, setLocation] = useState("");
  const [phone, setPhone] = useState("");
  const [history, setHistory] = useState("");
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  // In Makpower, all purchasers have full access to company vendor records
  const isAllVendorsAccess = true;

  const myVendors = vendors || [];
  const displayedVendors = myVendors.filter(v => showInactive || v.status !== "Inactive");

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!newVendorName.trim()) return;
    const res = onAddVendor(
      newVendorName.trim(), 
      [currentUser.id], 
      location.trim(), 
      phone.trim(), 
      history.trim()
    );
    if (res && !res.success) {
      setError(res.message);
      setTimeout(() => setError(""), 4000);
      return;
    }
    setSuccess(`Vendor "${newVendorName}" registered successfully!`);
    setNewVendorName("");
    setLocation("");
    setPhone("");
    setHistory("");
    setError("");
    setTimeout(() => setSuccess(""), 3000);
  };

  return (
    <div className="card-fade-in" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "30px", alignItems: "start" }}>
      {/* Vendor List */}
      <div className="glass-panel" style={{ padding: "24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
          <h3 style={{ fontSize: "1.2rem", color: "var(--primary)", margin: 0 }}>Registered Vendor Directory</h3>
          <label style={{ fontSize: "0.8rem", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: "6px", cursor: "pointer" }}>
            <input 
              type="checkbox" 
              checked={showInactive} 
              onChange={e => setShowInactive(e.target.checked)} 
              style={{ cursor: "pointer" }}
            />
            Show Inactive
          </label>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "500px", overflowY: "auto", paddingRight: "8px" }}>
          {displayedVendors.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.9rem", textAlign: "center", padding: "20px 0" }}>
              {showInactive ? "No vendors registered." : "No active vendors. Check 'Show Inactive' or register one on the right!"}
            </div>
          ) : (
            displayedVendors.map(vendor => {
              const vMetrics = calculateVendorMetrics(vendor, requests);
              return (
                <div 
                  key={vendor.id} 
                  className="glass-panel" 
                  onClick={() => onSelectVendor(vendor)}
                  style={{ 
                    padding: "16px 20px", 
                    background: "rgba(255, 255, 255, 0.02)", 
                    cursor: "pointer", 
                    display: "flex", 
                    justifyContent: "space-between", 
                    alignItems: "center",
                    borderRadius: "8px",
                    border: "1px solid var(--border-glass)",
                    transition: "all 0.2s ease",
                    opacity: vendor.status === "Inactive" ? 0.55 : 1
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 600, fontSize: "0.95rem" }}>
                      {vendor.name} {vendor.status === "Inactive" && <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontStyle: "italic" }}>(Inactive)</span>}
                    </span>
                    {vMetrics.totalRevisionCount > 0 && (
                      <span style={{
                        fontSize: "0.7rem",
                        padding: "2px 8px",
                        borderRadius: "12px",
                        background: vMetrics.badImpactColor === "var(--danger)" ? "rgba(239, 68, 68, 0.15)" : "rgba(245, 158, 11, 0.15)",
                        color: vMetrics.badImpactColor,
                        border: `1px solid ${vMetrics.badImpactColor}`,
                        fontWeight: 700
                      }}>
                        {vMetrics.badImpactLevel} ({vMetrics.totalRevisionCount} revs / +{vMetrics.totalPostponedDays}d slip)
                      </span>
                    )}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>View Details</span>
                    <ChevronRight size={16} style={{ color: "var(--primary)" }} />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Register Vendor */}
      <div className="glass-panel" style={{ padding: "24px" }}>
        <h3 style={{ fontSize: "1.2rem", marginBottom: "16px", color: "var(--primary)" }}>Register New Vendor</h3>
        {success && <div className="alert-strip alert-success" style={{ marginBottom: "14px" }}>{success}</div>}
        {error && <div className="alert-strip alert-danger" style={{ marginBottom: "14px" }}>{error}</div>}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div className="form-group">
            <label className="form-label">Vendor Name</label>
            <input 
              type="text" 
              className="form-control" 
              placeholder="e.g. Shenzhen Supply Hub"
              value={newVendorName}
              onChange={e => setNewVendorName(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Location / Address</label>
            <input 
              type="text" 
              className="form-control" 
              placeholder="e.g. Shenzhen, China"
              value={location}
              onChange={e => setLocation(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Phone Number</label>
            <input 
              type="text" 
              className="form-control" 
              placeholder="e.g. +86 755 8888 9999"
              value={phone}
              onChange={e => setPhone(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">History / Notes</label>
            <textarea 
              className="form-control" 
              placeholder="e.g. Original PLC chips supplier, reliable..."
              value={history}
              onChange={e => setHistory(e.target.value)}
              rows="3"
              style={{ resize: "vertical" }}
            />
          </div>

          <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "2px", display: "block", lineHeight: "1.4" }}>
            Note: Once registered, you cannot edit the vendor name. Only the Super User can edit registered vendor names.
          </span>

          <button type="submit" className="btn btn-primary" style={{ width: "100%", marginTop: "10px" }}>
            <Plus size={16} /> Register Vendor
          </button>
        </form>
      </div>
    </div>
  );
}

// 6. CARGO COMPANIES PANEL FOR PURCHASERS & ADMINS
export function CargoCompaniesPanel({ cargoCompanies, cargos = [], requests = [], onAddCargoCompany, onUpdateCargoCompany, onRemoveCargoCompany, onSelectCargoCompany }) {
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [phone, setPhone] = useState("");
  const [history, setHistory] = useState("");
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  const displayedCargoCompanies = cargoCompanies.filter(cc => showInactive || cc.status !== "Inactive");

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const res = onAddCargoCompany(name.trim(), location.trim(), phone.trim(), history.trim());
    if (res && !res.success) {
      setError(res.message);
      setTimeout(() => setError(""), 4000);
      return;
    }
    setSuccess(`Cargo Company "${name}" registered successfully!`);
    setName("");
    setLocation("");
    setPhone("");
    setHistory("");
    setError("");
    setTimeout(() => setSuccess(""), 3000);
  };

  return (
    <div className="card-fade-in" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "30px", alignItems: "start" }}>
      {/* Cargo Companies List */}
      <div className="glass-panel" style={{ padding: "24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
          <h3 style={{ fontSize: "1.2rem", color: "var(--primary)", margin: 0 }}>Registered Logistics Carriers</h3>
          <label style={{ fontSize: "0.8rem", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: "6px", cursor: "pointer" }}>
            <input 
              type="checkbox" 
              checked={showInactive} 
              onChange={e => setShowInactive(e.target.checked)} 
              style={{ cursor: "pointer" }}
            />
            Show Inactive
          </label>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "500px", overflowY: "auto", paddingRight: "8px" }}>
          {displayedCargoCompanies.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.9rem", textAlign: "center", padding: "20px 0" }}>
              {showInactive ? "No cargo carriers registered." : "No active logistics carriers. Check 'Show Inactive' or register one on the right!"}
            </div>
          ) : (
            displayedCargoCompanies.map(cc => {
              const ccMetrics = calculateCargoCompanyMetrics(cc, cargos, requests);
              return (
                <div 
                  key={cc.id} 
                  className="glass-panel" 
                  onClick={() => onSelectCargoCompany(cc)}
                  style={{ 
                    padding: "16px 20px", 
                    background: "rgba(255, 255, 255, 0.02)", 
                    cursor: "pointer", 
                    display: "flex", 
                    justifyContent: "space-between", 
                    alignItems: "center",
                    borderRadius: "8px",
                    border: "1px solid var(--border-glass)",
                    transition: "all 0.2s ease",
                    opacity: cc.status === "Inactive" ? 0.55 : 1
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 600, fontSize: "0.95rem" }}>
                      {cc.name} {cc.status === "Inactive" && <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontStyle: "italic" }}>(Inactive)</span>}
                    </span>
                    {ccMetrics.totalRevisionCount > 0 && (
                      <span style={{
                        fontSize: "0.7rem",
                        padding: "2px 8px",
                        borderRadius: "12px",
                        background: ccMetrics.badImpactColor === "var(--danger)" ? "rgba(239, 68, 68, 0.15)" : "rgba(245, 158, 11, 0.15)",
                        color: ccMetrics.badImpactColor,
                        border: `1px solid ${ccMetrics.badImpactColor}`,
                        fontWeight: 700
                      }}>
                        {ccMetrics.badImpactLevel} ({ccMetrics.totalRevisionCount} revs / +{ccMetrics.totalPostponedDays}d slip)
                      </span>
                    )}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>View Details</span>
                    <ChevronRight size={16} style={{ color: "var(--primary)" }} />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Register Cargo Company */}
      <div className="glass-panel" style={{ padding: "24px" }}>
        <h3 style={{ fontSize: "1.2rem", marginBottom: "16px", color: "var(--primary)" }}>Register Logistics Carrier</h3>
        {success && <div className="alert-strip alert-success" style={{ marginBottom: "14px" }}>{success}</div>}
        {error && <div className="alert-strip alert-danger" style={{ marginBottom: "14px" }}>{error}</div>}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div className="form-group">
            <label className="form-label">Company Name</label>
            <input 
              type="text" 
              className="form-control" 
              placeholder="e.g. Maersk Logistics"
              value={name}
              onChange={e => setName(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Location / Address</label>
            <input 
              type="text" 
              className="form-control" 
              placeholder="e.g. Shenzhen Port, China"
              value={location}
              onChange={e => setLocation(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Phone Number</label>
            <input 
              type="text" 
              className="form-control" 
              placeholder="e.g. +86 755 8888 1234"
              value={phone}
              onChange={e => setPhone(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">History / Notes</label>
            <textarea 
              className="form-control" 
              placeholder="e.g. Preferred carrier for ocean freight..."
              value={history}
              onChange={e => setHistory(e.target.value)}
              rows="3"
              style={{ resize: "vertical" }}
            />
          </div>

          <button type="submit" className="btn btn-primary" style={{ width: "100%", marginTop: "10px" }}>
            <Plus size={16} /> Register Cargo Company
          </button>
        </form>
      </div>
    </div>
  );
}

// 7. VENDOR DETAIL MODAL WITH HISTORY & PROFILE EDITS
export function VendorDetailModal({ 
  vendor, 
  requests = [], 
  cargos = [], 
  purchasers = [], 
  currentUser = {}, 
  onUpdateVendor, 
  onRemoveVendor, 
  onOpenTransfer,
  onClose 
}) {
  useModalEscape(onClose, !!vendor);
  if (!vendor) return null;

  const [name, setName] = useState(vendor.name || "");
  const [location, setLocation] = useState(vendor.location || "");
  const [phone, setPhone] = useState(vendor.phone || "");
  const [history, setHistory] = useState(vendor.history || "");
  const [status, setStatus] = useState(vendor.status || "Active");
  const [purchaserIds, setPurchaserIds] = useState(vendor.purchaserIds || []);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const isAdmin = currentUser?.role === "superadmin";
  const vendorRequests = (requests || []).filter(r => r && r.vendorId === vendor.id && (isAdmin || isRequestForUser(r, currentUser, purchasers)));

  // Calculate Metrics
  const metrics = calculateVendorMetrics(vendor, requests || []);
  const { 
    score, 
    scorePending, 
    completedCount, 
    otdRate, 
    avgDelay, 
    totalOrders, 
    delayedOrders, 
    totalRevisionCount,
    totalPostponedDays,
    badImpactScore,
    badImpactLevel,
    badImpactColor,
    badImpactDesc,
    eddRevisions = [],
    categoryData, 
    statusData, 
    delays 
  } = metrics;

  // Score styling
  let scoreColor = "var(--success)";
  let scoreGlow = "rgba(16, 185, 129, 0.2)";
  if (scorePending) {
    scoreColor = "var(--text-muted)";
    scoreGlow = "rgba(255, 255, 255, 0.05)";
  } else if (score < 70) {
    scoreColor = "var(--danger)";
    scoreGlow = "rgba(239, 68, 68, 0.2)";
  } else if (score < 85) {
    scoreColor = "var(--warning)";
    scoreGlow = "rgba(245, 158, 11, 0.2)";
  }

  // SVG parameters
  const radius = 35;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (otdRate / 100) * circumference;

  const handleSave = (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!name.trim()) {
      setError("Vendor name cannot be empty.");
      return;
    }

    const updatedVendor = {
      ...vendor,
      name: name.trim(),
      location: location.trim(),
      phone: phone.trim(),
      history: history.trim(),
      status: status,
      purchaserIds: purchaserIds
    };

    const res = onUpdateVendor(updatedVendor);
    if (res && !res.success) {
      setError(res.message);
      return;
    }

    setSuccess("Vendor details updated successfully!");
    setTimeout(() => {
      onClose();
    }, 1200);
  };

  return (
    <div className="modal-overlay">
      <div className="glass-panel modal-content" style={{ maxWidth: "780px", width: "95%", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--border-glass)", paddingBottom: "12px", marginBottom: "16px" }}>
          <h3 style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--primary)" }}>Vendor Profile & Performance Tracker</h3>
          <button onClick={onClose} className="btn btn-secondary btn-sm">Close</button>
        </div>

        {error && <div className="alert-strip alert-danger" style={{ marginBottom: "14px" }}>{error}</div>}
        {success && <div className="alert-strip alert-success" style={{ marginBottom: "14px" }}>{success}</div>}

        {/* KPI Scorecard Grid */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "12px", marginBottom: "20px" }}>
          <div className="glass-panel" style={{ padding: "14px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", border: `1.5px solid ${scoreColor}`, boxShadow: `0 0 12px ${scoreGlow}` }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>Performance Rating</span>
            <span style={{ fontSize: "1.7rem", fontWeight: "extrabold", color: scoreColor, margin: "6px 0" }}>{scorePending ? "Pending" : `${score}/100`}</span>
            <span style={{ fontSize: "0.68rem", opacity: 0.8 }}>{scorePending ? `Progress: ${completedCount}/5 deliveries` : "Overall Vendor Rating"}</span>
          </div>

          <div className="glass-panel" style={{ padding: "14px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>On-Time Rate</span>
            <span style={{ fontSize: "1.8rem", fontWeight: "extrabold", color: scorePending ? "var(--text-muted)" : (otdRate >= 85 ? "var(--success)" : otdRate >= 70 ? "var(--warning)" : "var(--danger)"), margin: "6px 0" }}>{scorePending ? "N/A" : `${otdRate}%`}</span>
            <span style={{ fontSize: "0.68rem", opacity: 0.8 }}>Target KPI: &ge; 85%</span>
          </div>

          <div className="glass-panel" style={{ padding: "14px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>Avg Fulfillment Delay</span>
            <span style={{ fontSize: "1.8rem", fontWeight: "extrabold", color: scorePending ? "var(--text-muted)" : (avgDelay === 0 ? "var(--success)" : avgDelay <= 3 ? "var(--warning)" : "var(--danger)"), margin: "6px 0" }}>{scorePending ? "N/A" : `${avgDelay}d`}</span>
            <span style={{ fontSize: "0.68rem", opacity: 0.8 }}>Overdue days per order</span>
          </div>

          <div className="glass-panel" style={{ padding: "14px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", border: `1.5px solid ${badImpactColor}`, boxShadow: `0 0 12px ${badImpactColor === "var(--danger)" ? "rgba(239,68,68,0.2)" : "rgba(245,158,11,0.2)"}` }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>Bad Impact &amp; Slippage</span>
            <span style={{ fontSize: "1.2rem", fontWeight: "extrabold", color: badImpactColor, margin: "6px 0" }}>{badImpactLevel}</span>
            <span style={{ fontSize: "0.68rem", opacity: 0.85 }}>{totalRevisionCount} changes (+{totalPostponedDays}d slip)</span>
          </div>

          <div className="glass-panel" style={{ padding: "14px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>Fulfillment Orders</span>
            <span style={{ fontSize: "1.8rem", fontWeight: "extrabold", color: "var(--secondary)", margin: "6px 0" }}>{totalOrders}</span>
            <span style={{ fontSize: "0.68rem", opacity: 0.8 }}>With EDD populated</span>
          </div>
        </div>

        {/* SVG Charts Panel */}
        {totalOrders > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "20px", marginBottom: "20px" }}>
            {/* Donut chart for OTD Rate */}
            {scorePending ? (
              <div className="glass-panel" style={{ padding: "16px", display: "flex", gap: "20px", alignItems: "center", border: "1px dashed var(--border-glass)" }}>
                <div style={{ flexShrink: 0, width: "90px", height: "90px", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "50%", background: "rgba(255,255,255,0.02)", border: "2px dashed var(--border-glass)" }}>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: "bold" }}>Pending</span>
                </div>
                <div style={{ flex: 1 }}>
                  <h4 style={{ fontSize: "0.85rem", fontWeight: "bold", marginBottom: "6px", textTransform: "uppercase", color: "var(--text-muted)" }}>On-Time Fulfillment Rate</h4>
                  <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", lineHeight: 1.35 }}>
                    Performance rating and timeline analysis will activate once the vendor completes at least 5 successful deliveries (Currently: {completedCount}/5).
                  </p>
                </div>
              </div>
            ) : (
              <div className="glass-panel" style={{ padding: "16px", display: "flex", gap: "20px", alignItems: "center" }}>
                <div style={{ flexShrink: 0 }}>
                  <svg width="90" height="90" viewBox="0 0 100 100">
                    <circle cx="50" cy="50" r={radius} fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="9"/>
                    <circle cx="50" cy="50" r={radius} fill="none" stroke={otdRate >= 85 ? "var(--success)" : otdRate >= 70 ? "var(--warning)" : "var(--danger)"} strokeWidth="9" strokeDasharray={circumference} strokeDashoffset={strokeDashoffset} strokeLinecap="round" transform="rotate(-90 50 50)"/>
                    <text x="50" y="56" textAnchor="middle" fill="#fff" fontSize="18" fontWeight="bold">{otdRate}%</text>
                  </svg>
                </div>
                <div style={{ flex: 1 }}>
                  <h4 style={{ fontSize: "0.85rem", fontWeight: "bold", marginBottom: "6px", textTransform: "uppercase", color: "var(--primary)" }}>On-Time Fulfillment Rate</h4>
                  <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", lineHeight: 1.35 }}>
                    Measures the vendor's fulfillment timeliness against committed estimated delivery timelines.
                  </p>
                </div>
              </div>
            )}

            {/* Categorywise & Status bar chart combo */}
            <div className="glass-panel" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
              <h4 style={{ fontSize: "0.85rem", fontWeight: "bold", textTransform: "uppercase", color: "var(--secondary)" }}>Fulfillment Category Distribution</h4>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "0.8rem", width: "100%" }}>
                {categoryData.slice(0, 3).map(item => {
                  const maxVal = Math.max(...categoryData.map(c => c.value), 1);
                  const percent = (item.value / maxVal) * 100;
                  return (
                    <div key={item.name} style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <div style={{ width: "110px", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap", color: "var(--text-muted)", fontSize: "0.75rem" }}>{item.name}</div>
                      <div style={{ flex: 1, background: "rgba(255,255,255,0.05)", height: "8px", borderRadius: "4px" }}>
                        <div style={{ background: "var(--secondary)", height: "100%", width: `${percent}%`, borderRadius: "4px" }}></div>
                      </div>
                      <div style={{ width: "16px", fontWeight: "bold", fontSize: "0.75rem", textAlign: "right" }}>{item.value}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Profile Editing Form */}
        <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "14px", marginBottom: "24px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
            <div className="form-group">
              <label className="form-label">Vendor Name {!isAdmin && " (Read Only)"}</label>
              <input 
                type="text" 
                className="form-control" 
                value={name} 
                onChange={e => setName(e.target.value)} 
                disabled={!isAdmin} 
                style={{ opacity: isAdmin ? 1 : 0.7 }}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Phone Number</label>
              <input 
                type="text" 
                className="form-control" 
                value={phone} 
                onChange={e => setPhone(e.target.value)} 
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "16px" }}>
            <div className="form-group">
              <label className="form-label">Location / Address</label>
              <input 
                type="text" 
                className="form-control" 
                value={location} 
                onChange={e => setLocation(e.target.value)} 
              />
            </div>
            <div className="form-group">
              <label className="form-label">Status</label>
              <select 
                className="form-control" 
                value={status} 
                onChange={e => setStatus(e.target.value)}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">History Logs / Profile Notes</label>
            <textarea 
              className="form-control" 
              value={history} 
              onChange={e => setHistory(e.target.value)} 
              rows="2"
            />
          </div>

          {/* Assigned Purchasers (Only visible to Admin) */}
          {isAdmin && (
            <div className="form-group">
              <label className="form-label" style={{ fontSize: "0.85rem", color: "var(--text-muted)", display: "block", marginBottom: "4px" }}>
                Assigned Purchasers (Shared Vendor Hub):
              </label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", padding: "10px", background: "rgba(0,0,0,0.15)", borderRadius: "8px", border: "1px solid var(--border-glass)" }}>
                {purchasers.map(p => {
                  const isAssigned = purchaserIds.includes(p.id);
                  return (
                    <label key={p.id} className="checkbox-label" style={{ fontSize: "0.8rem" }}>
                      <input 
                        type="checkbox"
                        className="checkbox-input"
                        checked={isAssigned}
                        onChange={e => {
                          if (e.target.checked) {
                            setPurchaserIds(prev => [...prev, p.id]);
                          } else {
                            setPurchaserIds(prev => prev.filter(id => id !== p.id));
                          }
                        }}
                      />
                      {p.name}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", marginTop: "14px", flexWrap: "wrap" }}>
            <div>
              {Boolean(onOpenTransfer && (isAdmin || currentUser?.role === "superadmin")) && (
                <button 
                  type="button" 
                  onClick={() => {
                    onOpenTransfer(vendor);
                    onClose();
                  }} 
                  className="btn btn-secondary"
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "var(--primary)" }}
                  title="Transfer or merge this vendor across purchasers"
                >
                  <ArrowRightLeft size={14} /> Transfer / Merge Vendor
                </button>
              )}
            </div>
            <div style={{ display: "flex", gap: "10px" }}>
              <button type="button" onClick={onClose} className="btn btn-secondary">Cancel</button>
              <button type="submit" className="btn btn-primary">Save Changes</button>
            </div>
          </div>
        </form>

        {/* Fulfillment Exception Log */}
        <div style={{ borderTop: "1px solid var(--border-glass)", paddingTop: "16px", marginBottom: "20px" }}>
          <h4 style={{ fontSize: "1.1rem", marginBottom: "12px", color: "var(--danger)" }}>Fulfillment Exception Log ({delays.length})</h4>
          {delays.length === 0 ? (
            <div style={{ color: "var(--success)", fontSize: "0.85rem", padding: "12px", background: "rgba(16, 185, 129, 0.05)", borderRadius: "6px", border: "1px solid rgba(16, 185, 129, 0.1)" }}>
              ✓ Excellent performance! No unreceived overdue orders or late deliveries recorded for this vendor.
            </div>
          ) : (
            <div className="table-container" style={{ maxHeight: "200px", overflowY: "auto" }}>
              <table className="custom-table" style={{ fontSize: "0.8rem" }}>
                <thead>
                  <tr>
                    <th>Item Description</th>
                    <th>Expected Delivery (EDD)</th>
                    <th>Date Received/Status</th>
                    <th>Delay Duration</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {delays.map((d, idx) => (
                    <tr key={idx}>
                      <td style={{ fontWeight: 600 }}>{d.model}</td>
                      <td>{d.edd}</td>
                      <td>{d.received}</td>
                      <td style={{ color: "var(--danger)", fontWeight: "bold" }}>+{d.days} days</td>
                      <td>
                        <span className={`badge ${d.status === "Overdue" ? "badge-rejected" : "badge-pending"}`} style={{ fontSize: "0.7rem", padding: "2px 6px" }}>
                          {d.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* EDD Postponement & Revision History (Bad Impact Log) */}
        <div style={{ borderTop: "1px solid var(--border-glass)", paddingTop: "16px", marginBottom: "20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
            <h4 style={{ fontSize: "1.1rem", margin: 0, color: badImpactColor, display: "flex", alignItems: "center", gap: "8px" }}>
              <Clock size={18} /> EDD Postponement &amp; Bad Impact Log ({eddRevisions.length})
            </h4>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "0.75rem", padding: "2px 8px", borderRadius: "12px", background: badImpactColor === "var(--danger)" ? "rgba(239,68,68,0.15)" : "rgba(245,158,11,0.15)", color: badImpactColor, border: `1px solid ${badImpactColor}`, fontWeight: 700 }}>
                {badImpactLevel}
              </span>
              <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                Total Slipped: <strong>+{totalPostponedDays} days</strong>
              </span>
            </div>
          </div>
          {badImpactDesc && (
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "12px", fontStyle: "italic" }}>
              {badImpactDesc}
            </p>
          )}
          {eddRevisions.length === 0 ? (
            <div style={{ color: "var(--success)", fontSize: "0.85rem", padding: "12px", background: "rgba(16, 185, 129, 0.05)", borderRadius: "6px", border: "1px solid rgba(16, 185, 129, 0.1)" }}>
              ✓ No EDD reschedules recorded. Vendor delivered or committed on original timelines without postponement.
            </div>
          ) : (
            <div className="table-container" style={{ maxHeight: "220px", overflowY: "auto" }}>
              <table className="custom-table" style={{ fontSize: "0.8rem" }}>
                <thead>
                  <tr>
                    <th>Item / PO</th>
                    <th>Rev #</th>
                    <th>Previous EDD</th>
                    <th>Rescheduled EDD</th>
                    <th>Slippage</th>
                    <th>Reason / Explanation</th>
                    <th>Logged By &amp; Date</th>
                  </tr>
                </thead>
                <tbody>
                  {eddRevisions.map((rev, idx) => (
                    <tr key={idx}>
                      <td style={{ fontWeight: 600 }}>{rev.model}</td>
                      <td><span className="badge badge-pending" style={{ fontSize: "0.7rem", padding: "1px 6px" }}>#{rev.revisionNo}</span></td>
                      <td style={{ color: "var(--text-muted)" }}>{rev.previousEdd}</td>
                      <td style={{ fontWeight: 600 }}>{rev.newEdd}</td>
                      <td>
                        {rev.slipDays > 0 ? (
                          <span style={{ color: "var(--danger)", fontWeight: 700 }}>+{rev.slipDays}d (Delayed)</span>
                        ) : rev.slipDays < 0 ? (
                          <span style={{ color: "var(--success)", fontWeight: 700 }}>{rev.slipDays}d (Earlier)</span>
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>0d</span>
                        )}
                      </td>
                      <td style={{ maxWidth: "200px" }}>{rev.reason}</td>
                      <td style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                        {rev.changedBy} • {rev.changedAt}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Purchase Orders History */}
        <div style={{ borderTop: "1px solid var(--border-glass)", paddingTop: "16px" }}>
          <h4 style={{ fontSize: "1.1rem", marginBottom: "12px", color: "var(--secondary)" }}>Transaction History ({vendorRequests.length} Orders)</h4>
          {vendorRequests.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", textAlign: "center", padding: "16px 0" }}>
              No purchase orders found for this vendor.
            </div>
          ) : (
            <div className="table-container" style={{ maxHeight: "250px", overflowY: "auto" }}>
              <table className="custom-table" style={{ fontSize: "0.8rem" }}>
                <thead>
                  <tr>
                    <th>Order Date</th>
                    <th>Model</th>
                    <th>Qty</th>
                    <th>Total Price</th>
                    <th>Cargo Logistics</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {vendorRequests.map(r => {
                    let statusLabel = "Awaiting Details";
                    let statusClass = "badge-pending";
                    if (r.isMaterialRec === "Yes") {
                      statusLabel = "Received";
                      statusClass = "badge-received";
                    } else if (r.cargoId) {
                      statusLabel = "In Transit";
                      statusClass = "badge-cargo";
                    } else if (r.priceRmb) {
                      statusLabel = "Priced";
                      statusClass = "badge-approved";
                    }

                    const cMatch = cargos.find(c => c.id === r.cargoId);

                    return (
                      <tr key={r.id}>
                        <td>{r.orderDate}</td>
                        <td style={{ fontWeight: 600 }}>{r.model}</td>
                        <td>{r.orderQuantity}</td>
                        <td>{r.priceRmb ? `${getCurrencySymbol(r.currency)}${Number(r.totalRmb).toLocaleString()}` : "—"}</td>
                        <td>{cMatch ? (cMatch.cargoDetail || "Cargo Shipment") : (r.cargoId ? "Cargo Shipment" : "—")}</td>
                        <td>
                          <span className={`badge ${statusClass}`} style={{ fontSize: "0.7rem", padding: "2px 6px" }}>
                            {statusLabel}
                          </span>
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
    </div>
  );
}

// 8. CARGO COMPANY DETAIL MODAL WITH HISTORY & PROFILE EDITS
export function CargoCompanyDetailModal({
  company,
  cargos = [],
  requests = [],
  currentUser = {},
  onUpdateCargoCompany,
  onRemoveCargoCompany,
  onClose
}) {
  useModalEscape(onClose);
  const [name, setName] = useState(company.name);
  const [location, setLocation] = useState(company.location || "");
  const [phone, setPhone] = useState(company.phone || "");
  const [history, setHistory] = useState(company.history || "");
  const [status, setStatus] = useState(company.status || "Active");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const companyCargos = cargos.filter(c => c.cargoCompanyId === company.id);

  // Calculate metrics
  const metrics = calculateCargoCompanyMetrics(company, cargos, requests);
  const { 
    score, 
    scorePending, 
    completedCount, 
    otaRate, 
    avgDelay, 
    totalCargos, 
    delayedCargos, 
    totalRevisionCount,
    totalPostponedDays,
    badImpactScore,
    badImpactLevel,
    badImpactColor,
    badImpactDesc,
    etaRevisions = [],
    modeData, 
    delays 
  } = metrics;

  // Score styling
  let scoreColor = "var(--success)";
  let scoreGlow = "rgba(16, 185, 129, 0.2)";
  if (scorePending) {
    scoreColor = "var(--text-muted)";
    scoreGlow = "rgba(255, 255, 255, 0.05)";
  } else if (score < 70) {
    scoreColor = "var(--danger)";
    scoreGlow = "rgba(239, 68, 68, 0.2)";
  } else if (score < 85) {
    scoreColor = "var(--warning)";
    scoreGlow = "rgba(245, 158, 11, 0.2)";
  }

  // SVG parameters
  const radius = 35;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (otaRate / 100) * circumference;

  const handleSave = (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!name.trim()) {
      setError("Company name cannot be empty.");
      return;
    }

    const updatedCompany = {
      ...company,
      name: name.trim(),
      location: location.trim(),
      phone: phone.trim(),
      history: history.trim(),
      status: status
    };

    const res = onUpdateCargoCompany(updatedCompany);
    if (res && !res.success) {
      setError(res.message);
      return;
    }

    setSuccess("Cargo company details updated successfully!");
    setTimeout(() => {
      onClose();
    }, 1200);
  };

  return (
    <div className="modal-overlay">
      <div className="glass-panel modal-content" style={{ maxWidth: "780px", width: "95%", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--border-glass)", paddingBottom: "12px", marginBottom: "16px" }}>
          <h3 style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--primary)" }}>Cargo Company Profile & Performance</h3>
          <button onClick={onClose} className="btn btn-secondary btn-sm">Close</button>
        </div>

        {error && <div className="alert-strip alert-danger" style={{ marginBottom: "14px" }}>{error}</div>}
        {success && <div className="alert-strip alert-success" style={{ marginBottom: "14px" }}>{success}</div>}

        {/* KPI Scorecard Grid */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "12px", marginBottom: "20px" }}>
          <div className="glass-panel" style={{ padding: "14px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", border: `1.5px solid ${scoreColor}`, boxShadow: `0 0 12px ${scoreGlow}` }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>Logistics Rating</span>
            <span style={{ fontSize: "1.7rem", fontWeight: "extrabold", color: scoreColor, margin: "6px 0" }}>{scorePending ? "Pending" : `${score}/100`}</span>
            <span style={{ fontSize: "0.68rem", opacity: 0.8 }}>{scorePending ? `Progress: ${completedCount}/5 shipments` : "Logistics Performance Rating"}</span>
          </div>

          <div className="glass-panel" style={{ padding: "14px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>OTA Arrival Rate</span>
            <span style={{ fontSize: "1.8rem", fontWeight: "extrabold", color: scorePending ? "var(--text-muted)" : (otaRate >= 85 ? "var(--success)" : otaRate >= 70 ? "var(--warning)" : "var(--danger)"), margin: "6px 0" }}>{scorePending ? "N/A" : `${otaRate}%`}</span>
            <span style={{ fontSize: "0.68rem", opacity: 0.8 }}>Target KPI: &ge; 85%</span>
          </div>

          <div className="glass-panel" style={{ padding: "14px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>Avg Transit Delay</span>
            <span style={{ fontSize: "1.8rem", fontWeight: "extrabold", color: scorePending ? "var(--text-muted)" : (avgDelay === 0 ? "var(--success)" : avgDelay <= 3 ? "var(--warning)" : "var(--danger)"), margin: "6px 0" }}>{scorePending ? "N/A" : `${avgDelay}d`}</span>
            <span style={{ fontSize: "0.68rem", opacity: 0.8 }}>Days per shipment</span>
          </div>

          <div className="glass-panel" style={{ padding: "14px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", border: `1.5px solid ${badImpactColor}`, boxShadow: `0 0 12px ${badImpactColor === "var(--danger)" ? "rgba(239,68,68,0.2)" : "rgba(245,158,11,0.2)"}` }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>Bad Impact &amp; Slippage</span>
            <span style={{ fontSize: "1.2rem", fontWeight: "extrabold", color: badImpactColor, margin: "6px 0" }}>{badImpactLevel}</span>
            <span style={{ fontSize: "0.68rem", opacity: 0.85 }}>{totalRevisionCount} changes (+{totalPostponedDays}d slip)</span>
          </div>

          <div className="glass-panel" style={{ padding: "14px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>Logistics Shipments</span>
            <span style={{ fontSize: "1.8rem", fontWeight: "extrabold", color: "var(--secondary)", margin: "6px 0" }}>{totalCargos}</span>
            <span style={{ fontSize: "0.68rem", opacity: 0.8 }}>Total registered cargos</span>
          </div>
        </div>

        {/* SVG Charts Panel */}
        {totalCargos > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "20px", marginBottom: "20px" }}>
            {/* Donut chart for OTA Rate */}
            {scorePending ? (
              <div className="glass-panel" style={{ padding: "16px", display: "flex", gap: "20px", alignItems: "center", border: "1px dashed var(--border-glass)" }}>
                <div style={{ flexShrink: 0, width: "90px", height: "90px", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "50%", background: "rgba(255,255,255,0.02)", border: "2px dashed var(--border-glass)" }}>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: "bold" }}>Pending</span>
                </div>
                <div style={{ flex: 1 }}>
                  <h4 style={{ fontSize: "0.85rem", fontWeight: "bold", marginBottom: "6px", textTransform: "uppercase", color: "var(--text-muted)" }}>On-Time Arrival Rate</h4>
                  <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", lineHeight: 1.35 }}>
                    Performance rating and timeline analysis will activate once the carrier completes at least 5 successful cargo shipments (Currently: {completedCount}/5).
                  </p>
                </div>
              </div>
            ) : (
              <div className="glass-panel" style={{ padding: "16px", display: "flex", gap: "20px", alignItems: "center" }}>
                <div style={{ flexShrink: 0 }}>
                  <svg width="90" height="90" viewBox="0 0 100 100">
                    <circle cx="50" cy="50" r={radius} fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="9"/>
                    <circle cx="50" cy="50" r={radius} fill="none" stroke={otaRate >= 85 ? "var(--success)" : otaRate >= 70 ? "var(--warning)" : "var(--danger)"} strokeWidth="9" strokeDasharray={circumference} strokeDashoffset={strokeDashoffset} strokeLinecap="round" transform="rotate(-90 50 50)"/>
                    <text x="50" y="56" textAnchor="middle" fill="#fff" fontSize="18" fontWeight="bold">{otaRate}%</text>
                  </svg>
                </div>
                <div style={{ flex: 1 }}>
                  <h4 style={{ fontSize: "0.85rem", fontWeight: "bold", marginBottom: "6px", textTransform: "uppercase", color: "var(--primary)" }}>On-Time Arrival Rate</h4>
                  <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", lineHeight: 1.35 }}>
                    Measures how reliably the shipper meets estimated arrival times (ETA) at the destination warehouse.
                  </p>
                </div>
              </div>
            )}

            {/* Transport mode distribution */}
            <div className="glass-panel" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
              <h4 style={{ fontSize: "0.85rem", fontWeight: "bold", textTransform: "uppercase", color: "var(--secondary)" }}>Logistics Mode Distribution</h4>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "0.8rem", width: "100%" }}>
                {modeData.map(item => {
                  const maxVal = Math.max(...modeData.map(m => m.value), 1);
                  const percent = (item.value / maxVal) * 100;
                  return (
                    <div key={item.name} style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <div style={{ width: "90px", color: "var(--text-muted)", fontSize: "0.75rem" }}>{item.name}</div>
                      <div style={{ flex: 1, background: "rgba(255,255,255,0.05)", height: "8px", borderRadius: "4px" }}>
                        <div style={{ background: "var(--secondary)", height: "100%", width: `${percent}%`, borderRadius: "4px" }}></div>
                      </div>
                      <div style={{ width: "16px", fontWeight: "bold", fontSize: "0.75rem", textAlign: "right" }}>{item.value}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Profile Editing Form */}
        <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "14px", marginBottom: "24px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
            <div className="form-group">
              <label className="form-label">Company Name</label>
              <input 
                type="text" 
                className="form-control" 
                value={name} 
                onChange={e => setName(e.target.value)} 
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Phone Number</label>
              <input 
                type="text" 
                className="form-control" 
                value={phone} 
                onChange={e => setPhone(e.target.value)} 
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "16px" }}>
            <div className="form-group">
              <label className="form-label">Location / Address</label>
              <input 
                type="text" 
                className="form-control" 
                value={location} 
                onChange={e => setLocation(e.target.value)} 
              />
            </div>
            <div className="form-group">
              <label className="form-label">Status</label>
              <select 
                className="form-control" 
                value={status} 
                onChange={e => setStatus(e.target.value)}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">History Logs / Profile Notes</label>
            <textarea 
              className="form-control" 
              value={history} 
              onChange={e => setHistory(e.target.value)} 
              rows="2"
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "10px" }}>
            <button type="button" onClick={onClose} className="btn btn-secondary">Cancel</button>
            <button type="submit" className="btn btn-primary">Save Changes</button>
          </div>
        </form>

        {/* Logistics Exception Log */}
        <div style={{ borderTop: "1px solid var(--border-glass)", paddingTop: "16px", marginBottom: "20px" }}>
          <h4 style={{ fontSize: "1.1rem", marginBottom: "12px", color: "var(--danger)" }}>Logistics Exception Log ({delays.length})</h4>
          {delays.length === 0 ? (
            <div style={{ color: "var(--success)", fontSize: "0.85rem", padding: "12px", background: "rgba(16, 185, 129, 0.05)", borderRadius: "6px", border: "1px solid rgba(16, 185, 129, 0.1)" }}>
              ✓ Excellent performance! No unreceived overdue shipments or late arrivals recorded for this cargo company.
            </div>
          ) : (
            <div className="table-container" style={{ maxHeight: "200px", overflowY: "auto" }}>
              <table className="custom-table" style={{ fontSize: "0.8rem" }}>
                <thead>
                  <tr>
                    <th>Cargo Code</th>
                    <th>Committed ETA</th>
                    <th>Date Received/Status</th>
                    <th>Delay Duration</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {delays.map((d, idx) => (
                    <tr key={idx}>
                      <td style={{ fontWeight: 600 }}>{d.id}</td>
                      <td>{d.eta}</td>
                      <td>{d.received}</td>
                      <td style={{ color: "var(--danger)", fontWeight: "bold" }}>+{d.days} days</td>
                      <td>
                        <span className={`badge ${d.status === "Overdue" ? "badge-rejected" : "badge-pending"}`} style={{ fontSize: "0.7rem", padding: "2px 6px" }}>
                          {d.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Cargo ETA Postponement & Revision History (Bad Impact Log) */}
        <div style={{ borderTop: "1px solid var(--border-glass)", paddingTop: "16px", marginBottom: "20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
            <h4 style={{ fontSize: "1.1rem", margin: 0, color: badImpactColor, display: "flex", alignItems: "center", gap: "8px" }}>
              <Clock size={18} /> Cargo ETA Postponement &amp; Bad Impact Log ({etaRevisions.length})
            </h4>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "0.75rem", padding: "2px 8px", borderRadius: "12px", background: badImpactColor === "var(--danger)" ? "rgba(239,68,68,0.15)" : "rgba(245,158,11,0.15)", color: badImpactColor, border: `1px solid ${badImpactColor}`, fontWeight: 700 }}>
                {badImpactLevel}
              </span>
              <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                Total Slipped: <strong>+{totalPostponedDays} days</strong>
              </span>
            </div>
          </div>
          {badImpactDesc && (
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "12px", fontStyle: "italic" }}>
              {badImpactDesc}
            </p>
          )}
          {etaRevisions.length === 0 ? (
            <div style={{ color: "var(--success)", fontSize: "0.85rem", padding: "12px", background: "rgba(16, 185, 129, 0.05)", borderRadius: "6px", border: "1px solid rgba(16, 185, 129, 0.1)" }}>
              ✓ No transit ETA reschedules recorded. Shipper met or tracked commits without postponement.
            </div>
          ) : (
            <div className="table-container" style={{ maxHeight: "220px", overflowY: "auto" }}>
              <table className="custom-table" style={{ fontSize: "0.8rem" }}>
                <thead>
                  <tr>
                    <th>Cargo Code</th>
                    <th>Rev #</th>
                    <th>Previous ETA</th>
                    <th>Rescheduled ETA</th>
                    <th>Slippage</th>
                    <th>Reason / Explanation</th>
                    <th>Logged By &amp; Date</th>
                  </tr>
                </thead>
                <tbody>
                  {etaRevisions.map((rev, idx) => (
                    <tr key={idx}>
                      <td style={{ fontWeight: 600 }}>{rev.cargoDetail || rev.cargoId}</td>
                      <td><span className="badge badge-pending" style={{ fontSize: "0.7rem", padding: "1px 6px" }}>#{rev.revisionNo}</span></td>
                      <td style={{ color: "var(--text-muted)" }}>{rev.previousEta}</td>
                      <td style={{ fontWeight: 600 }}>{rev.newEta}</td>
                      <td>
                        {rev.slipDays > 0 ? (
                          <span style={{ color: "var(--danger)", fontWeight: 700 }}>+{rev.slipDays}d (Delayed)</span>
                        ) : rev.slipDays < 0 ? (
                          <span style={{ color: "var(--success)", fontWeight: 700 }}>{rev.slipDays}d (Earlier)</span>
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>0d</span>
                        )}
                      </td>
                      <td style={{ maxWidth: "200px" }}>{rev.reason}</td>
                      <td style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                        {rev.changedBy} • {rev.changedAt}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Cargo Shipments History */}
        <div style={{ borderTop: "1px solid var(--border-glass)", paddingTop: "16px" }}>
          <h4 style={{ fontSize: "1.1rem", marginBottom: "12px", color: "var(--secondary)" }}>Shipment History ({companyCargos.length} Shipments)</h4>
          {companyCargos.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", textAlign: "center", padding: "16px 0" }}>
              No shipments found for this cargo company.
            </div>
          ) : (
            <div className="table-container" style={{ maxHeight: "250px", overflowY: "auto" }}>
              <table className="custom-table" style={{ fontSize: "0.8rem" }}>
                <thead>
                  <tr>
                    <th>Cargo Code</th>
                    <th>Shipping Date</th>
                    <th>ETA</th>
                    <th>Volume / Pieces</th>
                    <th>Transport Mode</th>
                    <th>Cargo Cost</th>
                    <th>Bundled Items</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {companyCargos.map(c => {
                    const cargoItems = (requests || []).filter(r => r && r.cargoId === c.id);
                    return (
                      <tr key={c.id}>
                        <td style={{ fontWeight: 600 }}>{c.id}</td>
                        <td>{c.cargoShippingDate || "—"}</td>
                        <td>{c.cargoEta || "—"}</td>
                        <td>{c.cbmPackingList ? `${c.cbmPackingList} ${getCargoUomUnit(c.cargoPriceUom, "CBM")}` : "—"}</td>
                        <td>{c.modeOfTransport || "—"}</td>
                        <td>{getCurrencySymbol(c.currency)}{Number(calculateTotalCargoPrice(c) || 0).toLocaleString()}</td>
                        <td>{cargoItems.length} items</td>
                        <td>
                          <span className={`badge ${c.isMaterialRec === "Yes" ? "badge-received" : "badge-cargo"}`} style={{ fontSize: "0.7rem", padding: "2px 6px" }}>
                            {c.isMaterialRec === "Yes" ? "Received" : "In Transit"}
                          </span>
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
    </div>
  );
}
