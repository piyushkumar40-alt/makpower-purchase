import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { LogIn, ShoppingCart, ShieldAlert, LogOut, Settings, BarChart2, Package, Sun, Moon, Home, Menu, X, Building2, RefreshCw, Search, Bell, Briefcase, Layers, Key, ArrowLeft, CheckCircle2, User, Phone } from "lucide-react";
import LoginPage from "./components/LoginPage";
import RequesterForm from "./components/RequesterForm";
import PurchaserDashboard from "./components/PurchaserDashboard";
import SuperAdminDashboard from "./components/SuperAdminDashboard";
import NitinDashboard from "./components/NitinDashboard";
import RahulDashboard from "./components/RahulDashboard";
import CoordinatorDashboard from "./components/CoordinatorDashboard";
import ItemMasterView from "./components/ItemMasterView";
import ItemCatalogPanel from "./components/ItemCatalogPanel";
import OwnerDashboard from "./components/OwnerDashboard";
import ItemDetailModal from "./components/ItemDetailModal";
import HomePage from "./components/HomePage";
import CrmDashboard from "./components/CrmDashboard";
import ImsDashboard from "./components/ImsDashboard";
import ReturnRejectionWorkspace from "./components/returns/ReturnRejectionWorkspace";
import ChangePasswordModal, { isWeakPassword } from "./components/ChangePasswordModal";
import UserProfileModal, { PhonePromptModal } from "./components/UserProfileModal";
import GlobalDataLoadingOverlay from "./components/GlobalDataLoadingOverlay";
import { initialUsers, initialVendors, initialRequests, initialCargoShipments, initialCargoCompanies, initialCrmParties, initialCrmSalesOrders, initialCrmDispatches, initialImsTransactions, initialSchemes } from "./mockData";
import { 
  recordUserLogin, 
  recordSectionVisit, 
  getPredictivePreloadSections, 
  TRACKABLE_MODULES 
} from "./utils/userIntentionTracker";
import { isDateInBetween } from "./components/DateRangeFilter";
import { cleanCategoryName, isRequestForUser, getOfficialPurchasersList, reconcileRequestsWithCargos, isCargoMatch, resolveItemVendor, sanitizePurchasePunchFields } from "./utils/formatters";
import { useLoading } from "./context/LoadingContext";
import { useSaveStatus } from "./context/SaveStatusContext";
import { closeTopModal, executeTopBackHandler } from "./utils/useModalEscape";
import { getInitialSyncCache, getAsyncDashboardCache, saveDashboardCache } from "./utils/dashboardCache";

// Helper to ensure party name acts as primary key and duplicates above the last party are deleted
export function deduplicatePartiesKeepLast(parties) {
  if (!Array.isArray(parties)) return [];
  const seen = new Set();
  const keptReversed = [];
  for (let i = parties.length - 1; i >= 0; i--) {
    const p = parties[i];
    if (!p || !p.name) continue;
    const cleanName = (p.name || "").trim();
    if (!cleanName) continue;
    const norm = cleanName.toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      keptReversed.push({
        ...p,
        id: cleanName,
        name: cleanName
      });
    }
  }
  return keptReversed.reverse();
}

export default function App() {
  const { startLoading, updateProgress, finishLoading } = useLoading();
  const { isSaving, saveStatus, lastSavedTime, setShowSavingAlert, resetSaveStatus, saveError } = useSaveStatus();

  // Mobile drawer state
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Theme State ("dark" | "light")
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem("makpower_theme") || "dark";
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.setAttribute("data-bs-theme", theme);
    document.body.setAttribute("data-theme", theme);
    document.body.setAttribute("data-bs-theme", theme);
    localStorage.setItem("makpower_theme", theme);
  }, [theme]);

  // Disable browser default Ctrl+D bookmarking globally app-wide
  useEffect(() => {
    const disableCtrlD = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", disableCtrlD, true);
    return () => window.removeEventListener("keydown", disableCtrlD, true);
  }, []);

  const toggleTheme = () => {
    setTheme(prev => (prev === "dark" ? "light" : "dark"));
  };

  const sanitizeUserName = (name) => {
    if (!name) return "";
    let clean = String(name).trim();
    clean = clean.replace(/^(mr\.|mrs\.|miss|ms\.)\s+((mr\.|mrs\.|miss|ms\.)\s+)/i, "$2");
    return clean;
  };

  const normalizeUserData = (u) => {
    if (!u) return u;
    let parentCrmId = u.parentCrmId || "";
    if ((u.role === "asm" || u.role === "tsm" || u.role === "rsm") && !parentCrmId) {
      const n = (u.name || "").toLowerCase();
      const em = (u.email || "").toLowerCase();
      if (n.includes("ashutosh") || em.includes("ashutosh")) {
        parentCrmId = "u-ankita";
      }
    }

    let role = u.role;
    let designation = u.designation;
    const emailLower = String(u.email || "").toLowerCase();
    const nameLower = String(u.name || "").toLowerCase();
    const isRahulKumar = u.id === "u-rahul-kumar" || emailLower === "rahulkumar@makpowerindia.com" || emailLower.includes("rahulkumar") || (nameLower.includes("rahul") && nameLower.includes("kumar"));
    const isRahulMann = !isRahulKumar && (u.id === "u-rahul" || emailLower === "rahul@makpowerindia.com" || emailLower === "rahul@demo.com" || (nameLower.includes("rahul") && nameLower.includes("mann")) || (nameLower === "rahul" && u.id === "u-rahul"));

    if (isRahulKumar) {
      role = "purchaser";
      if (!designation || designation === "Mark Purchases") {
        designation = "Purchaser";
      }
    } else if (isRahulMann) {
      role = "rahul";
      if (!designation || designation === "Purchaser" || designation === "Accounts and Updates" || designation === "Updates") {
        designation = "Mark Purchases";
      }
    }

    const isNitin = u.id === "u-nitin" || emailLower === "nitin@demo.com" || emailLower === "nitin@makpowerindia.com" || nameLower.includes("nitin");
    if (isNitin && (role === "purchaser" || !role)) {
      role = "nitin";
      if (!designation || designation === "Purchaser") {
        designation = "Packing";
      }
    }

    return {
      ...u,
      role,
      designation,
      name: sanitizeUserName(u.name),
      parentCrmId
    };
  };

  // Helper to get local date string YYYY-MM-DD for End-Of-Day (EOD) expiration
  const getTodayEodString = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  // Persistent Browser Cache: Hydrate state synchronously on frame-0 for instant open
  const isReturnSystemAccount = (u) => Boolean(u && (u.role === "return_dept" || u.role === "rejection_dept" || u.isReturnSystemUser));

  const savedUserOnStartup = (() => {
    try {
      const s = localStorage.getItem("makpower_current_user");
      return s ? JSON.parse(s) : null;
    } catch (e) { return null; }
  })();
  const isSavedReturnUser = isReturnSystemAccount(savedUserOnStartup);
  const initialCacheSnapshot = isSavedReturnUser ? null : getInitialSyncCache(savedUserOnStartup || "rahul");
  const hasPreloadedCache = isSavedReturnUser ? true : Boolean(initialCacheSnapshot?.requests && initialCacheSnapshot.requests.length > 0);

  const [users, setUsers] = useState(() => {
    if (initialCacheSnapshot?.users && initialCacheSnapshot.users.length > 0) {
      return initialCacheSnapshot.users.map(normalizeUserData);
    }
    return initialUsers.map(normalizeUserData);
  });
  const normalizeVendorsList = (rawList) => {
    let list = (rawList || []).map(v => {
      if (v && v.id === "vend-livi" && v.name !== "Livi") {
        return { ...v, name: "Livi" };
      }
      return v;
    });
    if (!list.some(v => v && v.name && v.name.toLowerCase().trim() === "livi")) {
      list = [...list, { id: "vend-livi", name: "Livi", location: "China", purchaserIds: ["u-rahul"] }];
    }
    return list;
  };
  const normalizeLiviRequests = (rawList) => {
    return (rawList || []).map(r => {
      const sanitized = sanitizePurchasePunchFields(r);
      if (String(sanitized.cargoId || "").includes("1792575495632") || sanitized.vendorId === "vend-livi") {
        return { ...sanitized, vendorId: (sanitized.vendorId && sanitized.vendorId !== "v-lily") ? sanitized.vendorId : "vend-livi", vendorName: "Livi" };
      }
      return sanitized;
    });
  };
  const normalizeLiviCargos = (rawList) => {
    return (rawList || []).map(c => {
      if (String(c.id || "").includes("1792575495632") || String(c.cargoDetail || "").includes("1792575495632") || c.vendorId === "vend-livi") {
        return { ...c, vendorId: (c.vendorId && c.vendorId !== "v-lily") ? c.vendorId : "vend-livi", vendorName: "Livi" };
      }
      return c;
    });
  };

  const [vendors, setVendors] = useState(() => normalizeVendorsList(initialCacheSnapshot?.vendors));
  const [requests, setRequests] = useState(() => normalizeLiviRequests(initialCacheSnapshot?.requests));
  const [cargos, setCargos] = useState(() => normalizeLiviCargos(initialCacheSnapshot?.cargos));
  const [cargoCompanies, setCargoCompanies] = useState(() => initialCacheSnapshot?.cargoCompanies || []);
  const [items, setItems] = useState(() => initialCacheSnapshot?.items || []);
  const [designations, setDesignations] = useState(() => initialCacheSnapshot?.designations || []);
  const [crmParties, setCrmParties] = useState([]);
  const [crmSalesOrders, setCrmSalesOrders] = useState([]);
  const [crmDispatches, setCrmDispatches] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [imsTransactions, setImsTransactions] = useState([]);
  const [imsSummary, setImsSummary] = useState(null);
  const [imsPeriodSummary, setImsPeriodSummary] = useState(null);
  const [imsItemStocks, setImsItemStocks] = useState([]);
  const [imsRange, setImsRange] = useState("3days");
  const [itemPrices, setItemPrices] = useState([]);
  const [crmPartyRemarks, setCrmPartyRemarks] = useState([]);
  const [partyCategoryMonthlySales, setPartyCategoryMonthlySales] = useState([]);
  const [partyCategoryMonths, setPartyCategoryMonths] = useState([]);
  const [schemes, setSchemes] = useState(initialSchemes);
  const [settings, setSettings] = useState({ isHidden: false, redirectUrl: "https://www.google.com" });

  const officialPurchasers = React.useMemo(() => getOfficialPurchasersList(users), [users]);
  const effectiveRequests = React.useMemo(() => reconcileRequestsWithCargos(requests, cargos), [requests, cargos]);

  const [loading, setLoading] = useState(!hasPreloadedCache);
  const [initialLoadComplete, setInitialLoadComplete] = useState(hasPreloadedCache);
  const [isMasterDataSilentlyLoading, setIsMasterDataSilentlyLoading] = useState(false);
  const isFetchingDataRef = useRef(false);
  const hasPendingMutationRef = useRef(false);
  const loadDataRef = useRef(null);
  const currentDataVersionRef = useRef(initialCacheSnapshot?.version || null);
  const lastLoadedScopeRef = useRef(null);
  const [showUpdateBanner, setShowUpdateBanner] = useState(false);

  const handleRefreshFullData = React.useCallback((isInterval = false) => {
    if (loadDataRef.current) {
      return loadDataRef.current(isInterval);
    }
  }, []);

  const handleHardCacheRefresh = async () => {
    try {
      localStorage.removeItem("makpower_app_state_cache");
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch (e) {
      console.warn("Cache clearing warning:", e);
    }
    const cleanUrl = window.location.origin + window.location.pathname + "?nocache=" + Date.now();
    window.location.href = cleanUrl;
  };

  const [currentUser, setCurrentUser] = useState(() => {
    const saved = localStorage.getItem("makpower_current_user");
    if (!saved) return null;
    try {
      const parsed = JSON.parse(saved);
      if (parsed && (parsed.role === "return_dept" || parsed.isReturnSystemUser)) {
        if (parsed.name === "Return Department") parsed.name = "Arvind";
        if (parsed.email === "return_dept" || parsed.email === "rejection_dept") {
          parsed.email = parsed.role === "return_dept" ? "return@makpowerindia.com" : "rejection@makpowerindia.com";
        }
      }
      return parsed;
    } catch {
      return null;
    }
  });

  // Sync isolated Return System user profile (name, email, phone) from DB on mount
  useEffect(() => {
    if (!currentUser || !isReturnSystemAccount(currentUser)) return;
    const token = currentUser.returnToken || localStorage.getItem("ret_sys_token");
    if (!token) return;
    let cancelled = false;
    fetch("/api/returns/auth/me", {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled || !data?.success || !data.user) return;
        setCurrentUser(prev => {
          if (!prev || prev.id !== data.user.id) return prev;
          const synced = {
            ...prev,
            name: data.user.name || prev.name,
            email: data.user.email || (prev.email !== "return_dept" && prev.email !== "rejection_dept" ? prev.email : ""),
            phone: data.user.phone ?? prev.phone ?? "",
            designation: data.user.designation || prev.designation
          };
          localStorage.setItem("makpower_current_user", JSON.stringify(synced));
          localStorage.setItem("ret_sys_user", JSON.stringify(data.user));
          return synced;
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [currentUser?.id]);

  // Password Update Modal & Weak Password Prompt States
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [isWeakPasswordPrompt, setIsWeakPasswordPrompt] = useState(false);

  // User Profile & Phone Number Prompt States
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showPhonePromptModal, setShowPhonePromptModal] = useState(false);

  // Check on dashboard open if logged-in user does not have a phone number (ask first, not compulsory, can skip)
  useEffect(() => {
    if (currentUser && currentUser.id && !isReturnSystemAccount(currentUser)) {
      const hasPhone = Boolean(currentUser.phone && String(currentUser.phone).trim());
      if (!hasPhone) {
        const skipped = sessionStorage.getItem(`makpower_phone_skipped_${currentUser.id}`);
        if (!skipped) {
          setShowPhonePromptModal(true);
        }
      } else {
        setShowPhonePromptModal(false);
      }
    }
  }, [currentUser?.id, currentUser?.phone]);

  const handleSaveUserPhone = async (phoneVal) => {
    if (!currentUser) return;
    await updateUserInfo(currentUser.id, { phone: phoneVal });
    sessionStorage.removeItem(`makpower_phone_skipped_${currentUser.id}`);
    setShowPhonePromptModal(false);
  };

  const handleSkipUserPhone = () => {
    if (currentUser?.id) {
      sessionStorage.setItem(`makpower_phone_skipped_${currentUser.id}`, "true");
    }
    setShowPhonePromptModal(false);
  };

  // Check on mount if logged-in user has a weak password
  useEffect(() => {
    if (currentUser && currentUser.id && !isReturnSystemAccount(currentUser)) {
      if (isWeakPassword(currentUser.password)) {
        const skipped = sessionStorage.getItem(`skipped_weak_pwd_${currentUser.id}`);
        if (!skipped) {
          setIsWeakPasswordPrompt(true);
          setShowPasswordModal(true);
        }
      } else {
        setIsWeakPasswordPrompt(false);
      }
    }
  }, [currentUser?.id, currentUser?.password]);

  const handleUserPasswordUpdated = (newPassword) => {
    if (!currentUser) return;
    const updated = { ...currentUser, password: newPassword };
    setCurrentUser(updated);
    localStorage.setItem("makpower_current_user", JSON.stringify(updated));
    setUsers(prev => prev.map(u => u.id === currentUser.id ? { ...u, password: newPassword } : u));

    // Update local cache so cachedState reflects the new password immediately
    try {
      const saved = localStorage.getItem("makpower_app_state_cache");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.users)) {
          parsed.users = parsed.users.map(u => u.id === currentUser.id ? { ...u, password: newPassword } : u);
          localStorage.setItem("makpower_app_state_cache", JSON.stringify(parsed));
        }
      }
    } catch (e) {}

    // Password is now changed! Remove any weak password prompt state
    sessionStorage.removeItem(`skipped_weak_pwd_${currentUser.id}`);
    setIsWeakPasswordPrompt(false);
    setShowPasswordModal(false);

    logSystemActivity("USER_UPDATE_PASSWORD", `User "${currentUser.name}" updated their account password`, "Security", currentUser.id);
  };

  // On-Demand Data Pulling & Loading State
  const [loadingModules, setLoadingModules] = useState({});
  const activePullPromisesRef = React.useRef({});
  const loadedModulesRef = React.useRef(new Set());

  const pullModuleData = React.useCallback(async (moduleKey, force = false, options = {}) => {
    if (!moduleKey || isReturnSystemAccount(currentUser)) return;
    const isSilent = Boolean(options?.silent || (typeof force === "object" && force?.silent));
    const pullKey = typeof force === "object" && force !== null ? `${moduleKey}_${force.startDate || ""}_${force.endDate || ""}` : moduleKey;
    if (!force && loadedModulesRef.current.has(moduleKey) && !activePullPromisesRef.current[pullKey]) {
      return; // Already loaded and cached in memory
    }
    if (activePullPromisesRef.current[pullKey]) {
      return activePullPromisesRef.current[pullKey]; // Deduplicate concurrent in-flight pulls
    }

    setLoadingModules(prev => ({ ...prev, [moduleKey]: true }));

    const pullPromise = (async () => {
      try {
        if (moduleKey === TRACKABLE_MODULES.USERS || moduleKey === "users") {
          const res = await fetch("/api/users");
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            const loaded = data.map(normalizeUserData);
            initialUsers.forEach(initU => {
              if (!loaded.some(u => u.id === initU.id || (u.email && u.email.toLowerCase() === initU.email.toLowerCase()))) {
                loaded.push(normalizeUserData(initU));
              }
            });
            setUsers(loaded);
          } else {
            setUsers(initialUsers.map(normalizeUserData));
          }
        } else if (moduleKey === TRACKABLE_MODULES.VENDORS) {
          const res = await fetch("/api/vendors");
          const data = await res.json();
          if (Array.isArray(data)) setVendors(data);
        } else if (moduleKey === TRACKABLE_MODULES.CARGO_COMPANIES) {
          const res = await fetch("/api/cargo-companies");
          const data = await res.json();
          if (Array.isArray(data)) setCargoCompanies(data);
        } else if (moduleKey === TRACKABLE_MODULES.CARGOS) {
          const res = await fetch("/api/cargos");
          const data = await res.json();
          if (Array.isArray(data)) setCargos(data);
        } else if (moduleKey === TRACKABLE_MODULES.REQUESTS) {
          const res = await fetch("/api/requests");
          const data = await res.json();
          if (Array.isArray(data)) setRequests(data.map(sanitizePurchasePunchFields));
        } else if (moduleKey === TRACKABLE_MODULES.ITEMS) {
          const res = await fetch("/api/items");
          const data = await res.json();
          if (Array.isArray(data)) setItems(data);
        } else if (moduleKey === TRACKABLE_MODULES.CRM_PARTIES || moduleKey === "crmParties") {
          const q = currentUser ? `?userId=${encodeURIComponent(currentUser.id)}&userRole=${encodeURIComponent(currentUser.role)}&userName=${encodeURIComponent(currentUser.name || '')}` : "";
          
          // 1. Fetch parties FAST and update UI immediately without blocking
          const partiesPromise = (async () => {
            try {
              const resParties = await fetch(`/api/crm/parties${q}`);
              const data = await resParties.json();
              const list = Array.isArray(data) ? data : (data.parties || []);
              setCrmParties(deduplicatePartiesKeepLast(list));
              return list;
            } catch (err) {
              console.error("Fast parties fetch error:", err);
              return [];
            }
          })();

          // 2. Fetch category sales matrix in background without delaying party rendering
          fetch(`/api/crm/party-category-sales`)
            .then(r => r.json())
            .then(catSalesData => {
              if (Array.isArray(catSalesData?.sales)) {
                setPartyCategoryMonthlySales(catSalesData.sales);
              }
              if (Array.isArray(catSalesData?.months)) {
                setPartyCategoryMonths(catSalesData.months);
              }
            })
            .catch(e => console.warn("Background category sales fetch notice:", e));

          await partiesPromise;
        } else if (moduleKey === TRACKABLE_MODULES.CRM_SALES_ORDERS) {
          const params = new URLSearchParams();
          if (currentUser) {
            params.append("userId", currentUser.id);
            params.append("userRole", currentUser.role);
            params.append("userName", currentUser.name || "");
          }
          if (typeof force === "object" && force !== null) {
            if (force.startDate) params.append("startDate", force.startDate);
            if (force.endDate) params.append("endDate", force.endDate);
          }
          const res = await fetch(`/api/crm/sales-orders?${params.toString()}`);
          const data = await res.json();
          if (Array.isArray(data)) {
            setCrmSalesOrders(prev => {
              const map = new Map((prev || []).map(o => [o.id, o]));
              data.forEach(o => { if (o && o.id) map.set(o.id, o); });
              return Array.from(map.values());
            });
          }
        } else if (moduleKey === TRACKABLE_MODULES.CRM_DISPATCHES) {
          const params = new URLSearchParams();
          if (currentUser) {
            params.append("userId", currentUser.id);
            params.append("userRole", currentUser.role);
            params.append("userName", currentUser.name || "");
          }
          if (typeof force === "object" && force !== null) {
            if (force.startDate) params.append("startDate", force.startDate);
            if (force.endDate) params.append("endDate", force.endDate);
          }
          const res = await fetch(`/api/crm/dispatches?${params.toString()}`);
          const data = await res.json();
          if (Array.isArray(data)) {
            setCrmDispatches(prev => {
              const map = new Map((prev || []).map(d => [d.id, d]));
              data.forEach(d => { if (d && d.id) map.set(d.id, d); });
              return Array.from(map.values());
            });
          }
        } else if (moduleKey === TRACKABLE_MODULES.IMS_TRANSACTIONS || moduleKey === "imsTransactions") {
          let query = "";
          if (typeof force === "object" && force !== null) {
            const params = new URLSearchParams();
            if (force.startDate) params.append("startDate", force.startDate);
            if (force.endDate) params.append("endDate", force.endDate);
            if (force.range) params.append("range", force.range);
            query = `?${params.toString()}`;
          } else if (force === "all") {
            query = "?range=all";
          } else {
            const d = new Date();
            d.setDate(d.getDate() - 3);
            const start3Days = d.toISOString().split("T")[0];
            const todayStr = (new Date()).toISOString().split("T")[0];
            query = `?startDate=${start3Days}&endDate=${todayStr}`;
          }
          if (!isSilent) updateProgress(40, "Querying PostgreSQL stock movements...");
          const res = await fetch(`/api/ims/transactions${query}`);
          if (!isSilent) updateProgress(70, "Processing stock records and warehouse balances...");
          const data = await res.json();
          const list = Array.isArray(data) ? data : (data.transactions || []);
          setImsTransactions(prev => {
            const map = new Map();
            (prev || []).forEach(tx => { if (tx && tx.id) map.set(tx.id, tx); });
            list.forEach(tx => { if (tx && tx.id) map.set(tx.id, tx); });
            return Array.from(map.values());
          });
          if (data?.imsSummary) {
            setImsSummary(data.imsSummary);
          }
          if (data?.periodSummary) {
            setImsPeriodSummary(data.periodSummary);
          }
          if (data?.itemStocks) {
            setImsItemStocks(data.itemStocks);
          }
          setImsRange(data?.range || (force === "all" ? "all" : (typeof force === "object" && force?.range) ? force.range : "custom"));
          if (!isSilent) updateProgress(95, "Syncing ledger view...");
        } else if (moduleKey === TRACKABLE_MODULES.AUDIT_LOGS) {
          const res = await fetch("/api/audit-logs");
          const data = await res.json();
          if (Array.isArray(data)) setAuditLogs(data);
        } else if (moduleKey === TRACKABLE_MODULES.DESIGNATIONS) {
          const res = await fetch("/api/designations");
          const data = await res.json();
          if (Array.isArray(data)) setDesignations(data);
        } else if (moduleKey === "schemes" || moduleKey === "sales_schemes") {
          const res = await fetch("/api/schemes");
          const data = await res.json();
          if (Array.isArray(data)) setSchemes(data);
        }
        loadedModulesRef.current.add(moduleKey);
      } catch (err) {
        console.error(`Error pulling module data [${moduleKey}]:`, err);
      } finally {
        setLoadingModules(prev => ({ ...prev, [moduleKey]: false }));
        delete activePullPromisesRef.current[pullKey];
        delete activePullPromisesRef.current[moduleKey];
      }
    })();

    activePullPromisesRef.current[pullKey] = pullPromise;
    activePullPromisesRef.current[moduleKey] = pullPromise;
    return pullPromise;
  }, [startLoading, updateProgress, finishLoading]);

  // Adaptive Predictive Preload Trigger on Login / Session Start
  useEffect(() => {
    if (currentUser && currentUser.id) {
      recordUserLogin(currentUser.id);
      const predictivePreloads = getPredictivePreloadSections(currentUser.id);
      if (predictivePreloads.length > 0) {
        const delayTimer = setTimeout(() => {
          predictivePreloads.forEach(modKey => {
            pullModuleData(modKey, false, { silent: true });
          });
        }, 4000);
        return () => clearTimeout(delayTimer);
      }
    }
  }, [currentUser, pullModuleData]);

  // System Audit Activity Logger (Google Sheets-style version history)
  const logSystemActivity = async (action, details, entityType = "", entityId = "", oldData = null, newData = null) => {
    const entry = {
      id: `log_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      userId: currentUser?.id || "system",
      userName: currentUser?.name || currentUser?.email || "System User",
      role: currentUser?.role || "user",
      action,
      details,
      entityType,
      entityId,
      oldData: oldData ? (typeof oldData === "string" ? oldData : JSON.stringify(oldData)) : "",
      newData: newData ? (typeof newData === "string" ? newData : JSON.stringify(newData)) : "",
      timestamp: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "medium" }),
      isoTime: new Date().toISOString()
    };
    try {
      fetch("/api/audit-logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry)
      }).catch(() => {});
      setAuditLogs(prev => [entry, ...prev]);
    } catch (err) {
      console.error("Failed to record audit log:", err);
    }
  };

  // activeView: "login" | "home" | "requester" | "dashboard" | "admin" | "nitin" | "rahul" | "coordinator" | "itemcatalog" | "itemdetail"
  const [activeView, setActiveView] = useState(() => {
    const savedUser = localStorage.getItem("makpower_current_user");
    const sessionView = sessionStorage.getItem("makpower_active_view");
    const localView = localStorage.getItem("makpower_active_view");
    const savedView = sessionView || localView;
    if (savedUser) {
      if (savedView && savedView !== "itemdetail" && savedView !== "login") return savedView;
      try {
        const u = JSON.parse(savedUser);
        const r = (u.role || "").toLowerCase();
        const d = (u.designation || "").toLowerCase();
        if (r === "return_dept" || r === "rejection_dept" || u.isReturnSystemUser) {
          if (savedView === "returns-new" || savedView === "returns-drafts" || savedView === "returns-names" || savedView === "returns") return savedView;
          return "returns";
        }
        if (r === "superadmin") return "admin";
        if (r === "crm" || r === "asm" || r === "tsm" || r === "rsm") return "crm";
        if (r === "owner") return "owner";
        if (r === "rahul" || u.id === "u-rahul" || d.includes("mark purchase") || d.includes("accounts")) return "rahul";
        if (r === "nitin" || u.id === "u-nitin" || d.includes("packing")) return "nitin";
        if (r === "coordinator" || u.id === "u-coordinator") return "coordinator";
        if (r === "purchaser" || r === "purchase_manager") return "dashboard";
      } catch (e) {}
      return "home";
    }
    return "login";
  });

  useEffect(() => {
    if (currentUser && activeView === "login") {
      const r = (currentUser.role || "").toLowerCase();
      const d = (currentUser.designation || "").toLowerCase();
      if (r === "return_dept" || r === "rejection_dept" || currentUser.isReturnSystemUser) setActiveView("returns");
      else if (r === "superadmin") setActiveView("admin");
      else if (r === "crm" || r === "asm" || r === "tsm" || r === "rsm") setActiveView("crm");
      else if (r === "owner") setActiveView("owner");
      else if (r === "rahul" || currentUser.id === "u-rahul" || d.includes("mark purchase") || d.includes("accounts")) setActiveView("rahul");
      else if (r === "nitin" || currentUser.id === "u-nitin" || d.includes("packing")) setActiveView("nitin");
      else if (r === "coordinator" || currentUser.id === "u-coordinator") setActiveView("coordinator");
      else if (r === "purchaser" || r === "purchase_manager") setActiveView("dashboard");
      else setActiveView("home");
    }
  }, [currentUser, activeView]);

  const [selectedItemForDetail, setSelectedItemForDetail] = useState(null);
  const [previousViewBeforeItemDetail, setPreviousViewBeforeItemDetail] = useState("dashboard");
  const [returnEditBatchId, setReturnEditBatchId] = useState(null);

  const handleOpenItemDetail = (item) => {
    if (!item) return;
    setPreviousViewBeforeItemDetail(activeView);
    setSelectedItemForDetail(item);
    setActiveView("itemdetail");
  };

  const handleBackFromItemDetail = () => {
    setActiveView(previousViewBeforeItemDetail || "dashboard");
    setSelectedItemForDetail(null);
  };

  useEffect(() => {
    if (currentUser) {
      if (activeView !== "itemdetail") {
        try { sessionStorage.setItem("makpower_active_view", activeView); } catch(e) {}
        localStorage.setItem("makpower_active_view", activeView);
      }
    } else {
      try { sessionStorage.removeItem("makpower_active_view"); } catch(e) {}
      localStorage.removeItem("makpower_active_view");
    }
  }, [activeView, currentUser]);

  const handleGoHome = () => {
    if (!currentUser) {
      setActiveView("login");
      return;
    }
    if (isReturnSystemAccount(currentUser)) {
      setActiveView("returns");
      return;
    }
    setActiveView("home");
  };

  // ==================== BROWSER BACK BUTTON & HISTORY CONTROLLER ====================
  const [backExitToast, setBackExitToast] = useState(false);
  const activeViewRef = useRef(activeView);
  activeViewRef.current = activeView;

  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  const mobileMenuOpenRef = useRef(mobileMenuOpen);
  mobileMenuOpenRef.current = mobileMenuOpen;

  const showPasswordModalRef = useRef(showPasswordModal);
  showPasswordModalRef.current = showPasswordModal;

  const isPopStateRef = useRef(false);
  const viewHistoryRef = useRef([activeView]);
  const lastBackPressTimeRef = useRef(0);

  // Sync activeView changes into viewHistory and push browser history state
  useEffect(() => {
    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }
    const stack = viewHistoryRef.current;
    if (stack[stack.length - 1] !== activeView) {
      stack.push(activeView);
      try {
        window.history.pushState({ app: "makpower", view: activeView, ts: Date.now() }, "");
      } catch (e) {}
    }
  }, [activeView]);

  // Initial mount: setup barrier entry in browser history and listen to popstate
  useEffect(() => {
    try {
      window.history.replaceState({ app: "makpower", view: activeView, isRoot: true, ts: Date.now() }, "");
      window.history.pushState({ app: "makpower", view: activeView, ts: Date.now() }, "");
    } catch (e) {}

    const handlePopState = () => {
      // 1. If mobile menu drawer is open, close it
      if (mobileMenuOpenRef.current) {
        setMobileMenuOpen(false);
        try { window.history.pushState({ app: "makpower", view: activeViewRef.current }, ""); } catch (err) {}
        return;
      }

      // 2. If change password modal is open, close it
      if (showPasswordModalRef.current) {
        setShowPasswordModal(false);
        setIsWeakPasswordPrompt(false);
        try { window.history.pushState({ app: "makpower", view: activeViewRef.current }, ""); } catch (err) {}
        return;
      }

      // 3. If any modal dialog in the application is open, close it
      if (closeTopModal()) {
        try { window.history.pushState({ app: "makpower", view: activeViewRef.current }, ""); } catch (err) {}
        return;
      }

      // 4. If any custom component back handler (e.g. dashboard tab) wants to handle it
      if (executeTopBackHandler()) {
        try { window.history.pushState({ app: "makpower", view: activeViewRef.current }, ""); } catch (err) {}
        return;
      }

      // 5. If currently viewing itemdetail, return to previous view
      if (activeViewRef.current === "itemdetail") {
        handleBackFromItemDetail();
        return;
      }

      // 6. Navigate back through the in-app view history stack
      const stack = viewHistoryRef.current;
      if (stack.length > 1) {
        stack.pop(); // remove current view
        const prevView = stack[stack.length - 1];
        if (prevView && prevView !== activeViewRef.current) {
          isPopStateRef.current = true;
          setActiveView(prevView);
          return;
        }
      }

      // 7. If currently on a non-root view (e.g. dashboard, itemcatalog, crm), return to Home
      const rootDefault = currentUserRef.current ? "home" : "login";
      if (activeViewRef.current !== rootDefault) {
        isPopStateRef.current = true;
        setActiveView(rootDefault);
        viewHistoryRef.current = [rootDefault];
        return;
      }

      // 8. At root view (Home / Login): Double-back to exit guard
      const now = Date.now();
      if (now - lastBackPressTimeRef.current < 2000) {
        // User deliberately tapped Back twice within 2 seconds: Allow exit!
        window.removeEventListener("popstate", handlePopState);
        window.history.back();
      } else {
        // First press: prevent exit and show toast
        lastBackPressTimeRef.current = now;
        try {
          window.history.pushState({ app: "makpower", view: rootDefault, isRoot: true }, "");
        } catch (err) {}
        setBackExitToast(true);
        setTimeout(() => setBackExitToast(false), 2000);
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  const lastRefreshTsRef = React.useRef(null);

  const [showNotificationDropdown, setShowNotificationDropdown] = useState(false);
  const [directTargetCargoId, setDirectTargetCargoId] = useState(null);

  const getReadStorageKey = useCallback((uid) => {
    return uid ? `makpower_read_notifs_${uid}` : "makpower_read_notifs_guest";
  }, []);

  const [readNotificationIds, setReadNotificationIds] = useState(() => {
    try {
      const uid = currentUser?.id;
      const key = uid ? `makpower_read_notifs_${uid}` : "makpower_read_notifs_guest";
      return JSON.parse(localStorage.getItem(key) || "[]");
    } catch (e) {
      return [];
    }
  });

  // Keep read IDs synced when current user switches / logs in
  useEffect(() => {
    if (!currentUser?.id) return;
    try {
      const key = getReadStorageKey(currentUser.id);
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      setReadNotificationIds(Array.isArray(saved) ? saved : []);
    } catch (e) {
      setReadNotificationIds([]);
    }
  }, [currentUser?.id, getReadStorageKey]);

  // Return System Notifications state (synced with backend & ReturnRejectionWorkspace)
  const [returnNotifications, setReturnNotifications] = useState([]);

  useEffect(() => {
    const onRetNotifEvent = (e) => {
      if (Array.isArray(e?.detail?.notifications)) {
        setReturnNotifications(e.detail.notifications);
      }
    };
    window.addEventListener("makpower_returns_notifications_updated", onRetNotifEvent);
    return () => window.removeEventListener("makpower_returns_notifications_updated", onRetNotifEvent);
  }, []);

  useEffect(() => {
    if (!currentUser || (currentUser.role !== "return_dept" && currentUser.role !== "superadmin")) {
      setReturnNotifications([]);
      return;
    }
    const headers = {};
    if (currentUser.role === "superadmin") {
      headers["X-Admin-Id"] = currentUser.id || currentUser.email || "u-admin";
    } else {
      const tok = currentUser.returnToken || localStorage.getItem("ret_sys_token") || "";
      if (!tok) return;
      headers.Authorization = `Bearer ${tok}`;
    }
    let cancelled = false;
    fetch("/api/returns/notifications", { headers })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!cancelled && data?.success && Array.isArray(data.notifications)) {
          setReturnNotifications(data.notifications);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [currentUser?.id, currentUser?.role]);

  // Safe cumulative mark-as-read: performs set union so previous read IDs are never wiped out
  const markNotificationsAsRead = useCallback((idsToMark) => {
    const list = Array.isArray(idsToMark) ? idsToMark : [idsToMark];
    if (list.length === 0) return;
    setReadNotificationIds(prev => {
      const next = Array.from(new Set([...prev, ...list]));
      try {
        const key = getReadStorageKey(currentUser?.id);
        localStorage.setItem(key, JSON.stringify(next));
      } catch (e) {}
      return next;
    });
    const retIds = list.filter(id => String(id).startsWith("ret-notif-"));
    if (retIds.length > 0 && currentUser) {
      setReturnNotifications(prev => prev.map(n => (retIds.includes(n.id) ? { ...n, isRead: true } : n)));
      const headers = { "Content-Type": "application/json" };
      if (currentUser.role === "superadmin") {
        headers["X-Admin-Id"] = currentUser.id || currentUser.email || "u-admin";
      } else {
        const tok = currentUser.returnToken || localStorage.getItem("ret_sys_token") || "";
        if (tok) headers.Authorization = `Bearer ${tok}`;
      }
      fetch("/api/returns/notifications/read", {
        method: "POST",
        headers,
        body: JSON.stringify({ ids: retIds })
      }).catch(() => {});
    }
  }, [currentUser, getReadStorageKey]);

  // Audio Chime notification on new work / live updates
  const playNotificationSound = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      const ctx = new AudioContext();
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5 note
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12); // A5 note
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.38);
      osc.start();
      osc.stop(ctx.currentTime + 0.38);
    } catch (e) {}
  }, []);

  // Calculate real-time notifications for the active user (remarks, allocations, accounts work, etc.)
  const userNotifications = useMemo(() => {
    if (!currentUser) return [];
    const list = [];
    const readSet = new Set(readNotificationIds);

    const cleanRole = String(currentUser?.role || "").toLowerCase();
    const cleanId = String(currentUser?.id || "").toLowerCase();
    const cleanName = String(currentUser?.name || "").toLowerCase();
    const cleanDesig = String(currentUser?.designation || "").toLowerCase();
    const isRahul = cleanRole === "rahul" || 
      cleanId === "u-rahul" || 
      cleanName.includes("rahul") || 
      cleanDesig.includes("account") || 
      cleanDesig.includes("acct") || 
      cleanRole.includes("account") || 
      cleanRole.includes("acct") || 
      cleanDesig.includes("mark purchase") || 
      activeView === "rahul";
    const isNitin = cleanRole === "nitin" || 
      cleanId === "u-nitin" || 
      cleanName.includes("nitin") || 
      cleanDesig.includes("packing") || 
      cleanRole.includes("packing") || 
      activeView === "nitin";
    const isAccountsOrAdmin = isRahul || cleanRole === "superadmin" || cleanRole === "owner" || cleanRole === "admin";

    const isOrderCancelled = (r) => {
      if (!r) return false;
      const st = String(r.status || "").trim().toLowerCase();
      return st === "cancelled" || Boolean(r.cancelledAt) || (Boolean(r.cancellationReason) && st !== "active");
    };

    // 1. Accounts & Operations Workboard Grouped Notifications for Rahul, Nitin & Admin
    if (isAccountsOrAdmin || isNitin) {
      // 1a. Cancelled Orders / Requisitions Notification (Highest Priority Alert)
      // Group by cancellation date + cancelledByName
      const cancelledRequests = (requests || []).filter(r => isOrderCancelled(r));
      const cancelGroups = {};
      cancelledRequests.forEach(r => {
        let cancelDateKey = "unknown";
        if (r.cancelledAt) {
          try {
            cancelDateKey = new Date(r.cancelledAt).toISOString().split("T")[0];
          } catch(e) {
            cancelDateKey = String(r.cancelledAt).slice(0, 10);
          }
        } else if (r.orderDate) {
          cancelDateKey = r.orderDate;
        }
        const byUser = r.cancelledByName || "User";
        const groupKey = `${cancelDateKey}_${byUser}`;
        if (!cancelGroups[groupKey]) {
          cancelGroups[groupKey] = {
            date: cancelDateKey,
            cancelledByName: byUser,
            items: [],
            latestTime: 0,
            latestDisplayTime: "Recent"
          };
        }
        cancelGroups[groupKey].items.push(r);
        const itemTs = r.cancelledAt ? new Date(r.cancelledAt).getTime() : (r.timestamp ? new Date(r.timestamp).getTime() : 0);
        if (itemTs >= cancelGroups[groupKey].latestTime) {
          cancelGroups[groupKey].latestTime = itemTs;
          if (r.cancelledAt) {
            try {
              const cDate = new Date(r.cancelledAt);
              cancelGroups[groupKey].latestDisplayTime = cDate.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) + " " + cDate.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
            } catch(e) {
              cancelGroups[groupKey].latestDisplayTime = cancelDateKey;
            }
          } else {
            cancelGroups[groupKey].latestDisplayTime = cancelDateKey;
          }
        }
      });

      Object.values(cancelGroups).forEach(grp => {
        const totalOrders = grp.items.length;
        const totalPcs = grp.items.reduce((s, it) => s + (Number(it.orderQuantity) || 1), 0);
        const models = Array.from(new Set(grp.items.map(it => it.model).filter(Boolean)));
        const modelsSummary = models.slice(0, 3).join(", ") + (models.length > 3 ? ` +${models.length - 3} more` : "");
        const reasons = Array.from(new Set(grp.items.map(it => it.cancellationReason).filter(Boolean)));
        const reasonText = reasons.length > 0 ? ` • Reason: "${reasons[0]}"` : "";
        const notifId = `notif_grp_cancel_${grp.date}_${grp.cancelledByName.replace(/\s+/g, '_')}`;

        list.push({
          id: notifId,
          title: totalOrders === 1 
            ? `🚫 Order Cancelled: ${models[0] || "Item"} (${totalPcs} Pcs)` 
            : `🚫 Orders Cancelled: ${totalOrders} Orders (${totalPcs} Pcs)`,
          description: `${totalOrders} order${totalOrders > 1 ? "s" : ""} (${modelsSummary}) cancelled by ${grp.cancelledByName}${reasonText}. ${isNitin ? "Review packing status." : "Review ledger & accounts."}`,
          time: grp.latestDisplayTime,
          timestamp: grp.latestTime || Date.now(),
          read: readSet.has(notifId),
          type: "order_cancelled",
          targetView: isNitin ? "nitin" : "rahul",
          targetStage: "cancelled",
          targetQuickStatus: "cancelled",
          targetStep: "step1",
          data: grp.items
        });
      });
    }

    if (isAccountsOrAdmin) {

      // 1b. Unmarked Priced Purchases awaiting Ledger Entry (Grouped by Vendor + Order Date)
      const pendingLedgerRequests = (requests || []).filter(r => r && !isOrderCancelled(r) && r.priceRmb && r.purchaseUpdated !== "Yes");
      const ledgerGroups = {};
      pendingLedgerRequests.forEach(r => {
        const vId = r.vendorId || "unassigned";
        const oDate = r.orderDate || "unknown";
        const groupKey = `${vId}_${oDate}`;
        if (!ledgerGroups[groupKey]) {
          const vName = (vendors || []).find(v => v.id === r.vendorId)?.name || "Assigned Vendor";
          ledgerGroups[groupKey] = {
            vendorId: vId,
            vendorName: vName,
            orderDate: oDate,
            items: [],
            latestTime: 0
          };
        }
        ledgerGroups[groupKey].items.push(r);
        const itemTs = r.pricedAt ? new Date(r.pricedAt).getTime() : (r.timestamp ? new Date(r.timestamp).getTime() : (r.orderDate ? new Date(r.orderDate).getTime() : 0));
        if (itemTs >= ledgerGroups[groupKey].latestTime) {
          ledgerGroups[groupKey].latestTime = itemTs;
        }
      });

      Object.values(ledgerGroups).forEach(grp => {
        const totalOrders = grp.items.length;
        const totalPcs = grp.items.reduce((s, it) => s + (Number(it.vendorOrderQuantity || it.orderQuantity) || 1), 0);
        const totalRmb = grp.items.reduce((s, it) => {
          const qty = Number(it.vendorOrderQuantity || it.orderQuantity) || 1;
          const pr = Number(it.priceRmb) || 0;
          return s + (qty * pr);
        }, 0);
        const models = Array.from(new Set(grp.items.map(it => it.model).filter(Boolean)));
        const modelsSummary = models.slice(0, 3).join(", ") + (models.length > 3 ? ` +${models.length - 3} more` : "");
        const notifId = `notif_grp_ledger_${grp.vendorId}_${grp.orderDate}`;

        let displayTime = grp.orderDate;
        if (grp.latestTime > 0) {
          try {
            const d = new Date(grp.latestTime);
            displayTime = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) + " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
          } catch(e) {}
        }

        list.push({
          id: notifId,
          title: `💰 Ledger Entry: ${grp.vendorName} (${grp.orderDate})`,
          description: `${totalOrders} orders (${totalPcs} Pcs, ¥${totalRmb.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} RMB: ${modelsSummary}) ready to mark in accounting ledger.`,
          time: displayTime,
          timestamp: grp.latestTime || (grp.orderDate ? new Date(grp.orderDate).getTime() : 0),
          read: readSet.has(notifId),
          type: "ledger_pending",
          targetView: "rahul",
          targetStage: "pending_ledger",
          data: grp.items
        });
      });

      // 1c. Recently Marked Purchases in Ledger (Last 7 days history so it never vanishes)
      const recentlyMarkedRequests = (requests || []).filter(r => {
        if (!r || isOrderCancelled(r) || r.purchaseUpdated !== "Yes") return false;
        const markTs = r.purchaseUpdatedAt ? new Date(r.purchaseUpdatedAt).getTime() : 0;
        return markTs > 0 && (Date.now() - markTs) < 7 * 86400000;
      });
      const markedGroups = {};
      recentlyMarkedRequests.forEach(r => {
        const vId = r.vendorId || "unassigned";
        const mDate = r.purchaseUpdatedAt ? String(r.purchaseUpdatedAt).slice(0, 10) : (r.orderDate || "recent");
        const groupKey = `${vId}_${mDate}`;
        if (!markedGroups[groupKey]) {
          const vName = (vendors || []).find(v => v.id === r.vendorId)?.name || "Assigned Vendor";
          markedGroups[groupKey] = {
            vendorId: vId,
            vendorName: vName,
            markDate: mDate,
            purchaseUpdatedBy: r.purchaseUpdatedBy || "Accounts",
            items: [],
            latestTime: 0
          };
        }
        markedGroups[groupKey].items.push(r);
        const itemTs = r.purchaseUpdatedAt ? new Date(r.purchaseUpdatedAt).getTime() : 0;
        if (itemTs >= markedGroups[groupKey].latestTime) {
          markedGroups[groupKey].latestTime = itemTs;
        }
      });

      Object.values(markedGroups).forEach(grp => {
        const totalOrders = grp.items.length;
        const totalPcs = grp.items.reduce((s, it) => s + (Number(it.vendorOrderQuantity || it.orderQuantity) || 1), 0);
        const models = Array.from(new Set(grp.items.map(it => it.model).filter(Boolean)));
        const modelsSummary = models.slice(0, 3).join(", ") + (models.length > 3 ? ` +${models.length - 3} more` : "");
        const notifId = `notif_grp_ledger_done_${grp.vendorId}_${grp.markDate}`;

        let displayTime = grp.markDate;
        if (grp.latestTime > 0) {
          try {
            const d = new Date(grp.latestTime);
            displayTime = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) + " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
          } catch(e) {}
        }

        list.push({
          id: notifId,
          title: `✅ Ledger Marked: ${grp.vendorName}`,
          description: `${totalOrders} order${totalOrders > 1 ? "s" : ""} (${totalPcs} Pcs: ${modelsSummary}) verified and marked in ledger by ${grp.purchaseUpdatedBy}.`,
          time: displayTime,
          timestamp: grp.latestTime || Date.now(),
          read: true,
          type: "ledger_updated",
          targetView: "rahul",
          targetStage: "submitted_ledger",
          data: grp.items
        });
      });

      // 1d. New Requisitions Punched (Step 1 Starting) - Grouped by Order Date + EntryBy
      const newRequisitions = (requests || []).filter(r => r && !isOrderCancelled(r) && !r.priceRmb);
      const newReqGroups = {};
      newRequisitions.forEach(r => {
        const oDate = r.orderDate || "unknown";
        const eBy = r.entryBy || "Requester";
        const groupKey = `${oDate}_${eBy}`;
        if (!newReqGroups[groupKey]) {
          newReqGroups[groupKey] = {
            orderDate: oDate,
            entryBy: eBy,
            items: [],
            latestTime: 0
          };
        }
        newReqGroups[groupKey].items.push(r);
        const itemTs = r.timestamp ? new Date(r.timestamp).getTime() : (r.orderDate ? new Date(r.orderDate).getTime() : 0);
        if (itemTs >= newReqGroups[groupKey].latestTime) {
          newReqGroups[groupKey].latestTime = itemTs;
        }
      });

      Object.values(newReqGroups).forEach(grp => {
        const totalOrders = grp.items.length;
        const totalPcs = grp.items.reduce((s, it) => s + (Number(it.orderQuantity) || 1), 0);
        const models = Array.from(new Set(grp.items.map(it => it.model).filter(Boolean)));
        const modelsSummary = models.slice(0, 3).join(", ") + (models.length > 3 ? ` +${models.length - 3} more` : "");
        const notifId = `notif_grp_new_${grp.orderDate}_${grp.entryBy.replace(/\s+/g, '_')}`;

        list.push({
          id: notifId,
          title: `📋 New Orders Punched: ${totalPcs} Pcs (${grp.orderDate})`,
          description: `${totalOrders} orders (${totalPcs} Pcs: ${modelsSummary}) punched by ${grp.entryBy} on ${grp.orderDate}. Awaiting vendor assignment & pricing.`,
          time: grp.orderDate,
          timestamp: grp.latestTime || (grp.orderDate ? new Date(grp.orderDate).getTime() : 0),
          read: readSet.has(notifId),
          type: "new_requisition",
          targetView: "rahul",
          targetStage: "unpriced",
          data: grp.items
        });
      });

      // 1e. Warehouse Received Material (Delivered) - Grouped by CargoId / actualReceivedDate
      const deliveredRequests = (requests || []).filter(r => r && !isOrderCancelled(r) && r.isMaterialRec === "Yes" && r.purchaseUpdated !== "Yes");
      const deliveredGroups = {};
      deliveredRequests.forEach(r => {
        const cId = r.cargoId || "uncargo";
        const rDate = r.actualReceivedDate || "Recent";
        const groupKey = `${cId}_${rDate}`;
        if (!deliveredGroups[groupKey]) {
          const matchedCargo = (cargos || []).find(c => c.id === r.cargoId || c.cargoDetail === r.cargoId);
          deliveredGroups[groupKey] = {
            cargoId: r.cargoId,
            cargoName: matchedCargo?.cargoDetail || (r.cargoId ? `Cargo #${r.cargoId}` : "Shipment"),
            actualReceivedDate: rDate,
            items: [],
            latestTime: 0
          };
        }
        deliveredGroups[groupKey].items.push(r);
        const itemTs = r.actualReceivedDate ? new Date(r.actualReceivedDate).getTime() : (r.timestamp ? new Date(r.timestamp).getTime() : 0);
        if (itemTs >= deliveredGroups[groupKey].latestTime) {
          deliveredGroups[groupKey].latestTime = itemTs;
        }
      });

      Object.values(deliveredGroups).forEach(grp => {
        const totalOrders = grp.items.length;
        const totalPcs = grp.items.reduce((s, it) => s + (Number(it.receivedQuantity || it.orderQuantity) || 1), 0);
        const models = Array.from(new Set(grp.items.map(it => it.model).filter(Boolean)));
        const modelsSummary = models.slice(0, 3).join(", ") + (models.length > 3 ? ` +${models.length - 3} more` : "");
        const notifId = `notif_grp_deliv_${grp.cargoId || "no_c"}_${grp.actualReceivedDate}`;

        list.push({
          id: notifId,
          title: `📦 Warehouse Received: ${grp.cargoName} (${totalPcs} Pcs)`,
          description: `${totalOrders} orders (${totalPcs} Pcs: ${modelsSummary}) arrived in warehouse. Ready for landed cost & ledger closure.`,
          time: grp.actualReceivedDate,
          timestamp: grp.latestTime || 0,
          read: readSet.has(notifId),
          type: "warehouse_delivered",
          targetView: "rahul",
          targetCargoId: grp.cargoId,
          data: grp.items
        });
      });

      // 1e. Vendor Bills Pending Verification in Cargos (1 per Cargo)
      (cargos || [])
        .filter(c => c && (c.invoiceFile || c.packingListFile) && (!c.vendorBillVerified || c.vendorBillVerified === "No"))
        .forEach(c => {
          const notifId = `notif_cargo_bill_${c.id}`;
          list.push({
            id: notifId,
            title: `🧾 Bill Verification: Cargo #${c.id}`,
            description: `${c.cargoDetail || "Cargo shipment"} (${c.vendorName || "Vendor"}) has documents attached awaiting Accounts verification.`,
            time: c.cargoOrderDate || "Recent",
            timestamp: c.cargoOrderDate ? new Date(c.cargoOrderDate).getTime() : (c.timestamp ? new Date(c.timestamp).getTime() : 0),
            read: readSet.has(notifId),
            type: "bill_verification",
            targetView: "rahul",
            targetCargoId: c.id,
            data: c
          });
        });
    }

    if (["crm", "asm", "tsm", "rsm", "superadmin", "owner"].includes(currentUser.role)) {
      (crmPartyRemarks || []).forEach(r => {
        const isOwnParty = (crmParties || []).some(p => 
          (p.id === r.partyId || (p.name && r.partyName && p.name.trim().toLowerCase() === r.partyName.trim().toLowerCase())) &&
          (currentUser.role === "superadmin" || currentUser.role === "owner" || p.assignedCrmId === currentUser.id || p.assignedAsmId === currentUser.id || p.assignedTsmId === currentUser.id || p.assignedRsmId === currentUser.id)
        );
        const isNotAuthor = r.authorId !== currentUser.id && r.authorName !== currentUser.name;

        if (isOwnParty && isNotAuthor) {
          list.push({
            id: `rem-${r.id}`,
            title: `Remark on ${r.partyName}`,
            description: `${r.authorName} (${r.authorRole?.toUpperCase()}): "${r.remark}" [${r.category}]`,
            time: r.createdAt ? new Date(r.createdAt).toLocaleDateString("en-IN") : "Recent",
            timestamp: r.createdAt ? new Date(r.createdAt).getTime() : 0,
            read: readSet.has(`rem-${r.id}`),
            type: "remark",
            targetView: "crm",
            data: r
          });
        }
      });
    }

    // Cross-purchaser cargo assignment & warehouse receipt notifications
    if (currentUser?.id) {
      (requests || []).forEach(r => {
        if (isRequestForUser(r, currentUser, users) && r.cargoAssignedBy && r.cargoAssignedBy !== currentUser.id) {
          const notifId = `notif_cargo_assigned_${r.id}_${r.cargoId || "assigned"}`;
          if (!list.some(n => n.id === notifId)) {
            list.push({
              id: notifId,
              title: `Cargo Assigned by ${r.cargoAssignedByName || "Purchase Manager"}`,
              description: `${r.cargoAssignedByName || "Purchase Manager"} assigned your order "${r.model}" (#${r.id}) to Cargo #${r.cargoId || "Shipment"}`,
              time: r.cargoAssignedAt ? new Date(r.cargoAssignedAt).toLocaleDateString("en-IN") : "Recent",
              timestamp: r.cargoAssignedAt ? new Date(r.cargoAssignedAt).getTime() : 0,
              read: readSet.has(notifId),
              type: "cargo_assigned",
              targetView: "dashboard",
              data: r
            });
          }
        }
        if (isRequestForUser(r, currentUser, users) && r.isMaterialRec === "Yes" && r.cargoReceivedBy && r.cargoReceivedBy !== currentUser.id) {
          const notifId = `notif_cargo_received_${r.id}_${r.cargoId || "received"}`;
          if (!list.some(n => n.id === notifId)) {
            list.push({
              id: notifId,
              title: `Cargo Received by ${r.cargoReceivedByName || "Purchase Manager"}`,
              description: `${r.cargoReceivedByName || "Purchase Manager"} confirmed warehouse receipt for your order "${r.model}" (${r.receivedQuantity || r.vendorOrderQuantity || r.orderQuantity} Pcs)`,
              time: r.actualReceivedDate || "Recent",
              timestamp: r.actualReceivedDate ? new Date(r.actualReceivedDate).getTime() : 0,
              read: readSet.has(notifId),
              type: "cargo_received",
              targetView: "dashboard",
              data: r
            });
          }
        }
      });
    }

    // 2-nitin. Nitin Packing Workboard Grouped Notifications
    if (isNitin) {
      const pendingPackingRequests = (requests || []).filter(r => r && !isOrderCancelled(r) && r.packingOrderedByNitin !== "Yes");
      const packingGroups = {};
      pendingPackingRequests.forEach(r => {
        const vId = r.vendorId || "unassigned";
        const oDate = r.orderDate || "unknown";
        const groupKey = `${vId}_${oDate}`;
        if (!packingGroups[groupKey]) {
          const vName = (vendors || []).find(v => v.id === r.vendorId)?.name || "Assigned Vendor";
          packingGroups[groupKey] = {
            vendorId: vId,
            vendorName: vName,
            orderDate: oDate,
            items: [],
            latestTime: 0
          };
        }
        packingGroups[groupKey].items.push(r);
        const itemTs = r.timestamp ? new Date(r.timestamp).getTime() : (r.orderDate ? new Date(r.orderDate).getTime() : 0);
        if (itemTs >= packingGroups[groupKey].latestTime) {
          packingGroups[groupKey].latestTime = itemTs;
        }
      });

      Object.values(packingGroups).forEach(grp => {
        const totalOrders = grp.items.length;
        const totalPcs = grp.items.reduce((s, it) => s + (Number(it.vendorOrderQuantity || it.orderQuantity) || 1), 0);
        const models = Array.from(new Set(grp.items.map(it => it.model).filter(Boolean)));
        const modelsSummary = models.slice(0, 3).join(", ") + (models.length > 3 ? ` +${models.length - 3} more` : "");
        const notifId = `notif_grp_packing_${grp.vendorId}_${grp.orderDate}`;

        let displayTime = grp.orderDate;
        if (grp.latestTime > 0) {
          try {
            const d = new Date(grp.latestTime);
            displayTime = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) + " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
          } catch(e) {}
        }

        list.push({
          id: notifId,
          title: `📦 Packing Order Needed: ${grp.vendorName} (${grp.orderDate})`,
          description: `${totalOrders} orders (${totalPcs} Pcs: ${modelsSummary}) awaiting outer packing confirmation.`,
          time: displayTime,
          timestamp: grp.latestTime || (grp.orderDate ? new Date(grp.orderDate).getTime() : 0),
          read: readSet.has(notifId),
          type: "packing_pending",
          targetView: "nitin",
          targetStage: "pending",
          targetQuickStatus: "pending",
          targetStep: "step1",
          data: grp.items
        });
      });
    }

    // 3. Dedicated Vendor Assignment Notifications (For Accounts, Admins, Nitin, and Purchasers)
    // Ensures entering a vendor creates an enduring notification that DOES NOT vanish when purchase is marked or state changes!
    const vendorAssignedRequests = (requests || []).filter(r => {
      if (!r || isOrderCancelled(r) || !r.vendorId) return false;
      const isRelevant = isAccountsOrAdmin || 
        isNitin ||
        cleanRole === "purchaser" || 
        cleanDesig.includes("purchas") ||
        isRequestForUser(r, currentUser, users) || 
        r.entryBy === currentUser?.name || 
        r.createdById === currentUser?.id || 
        r.purchaserId === currentUser?.id;
      return isRelevant;
    });

    const vendorGroups = {};
    vendorAssignedRequests.forEach(r => {
      const vId = r.vendorId;
      let dateKey = "recent";
      if (r.vendorAssignedAt) {
        try { dateKey = new Date(r.vendorAssignedAt).toISOString().split("T")[0]; } catch(e) { dateKey = String(r.vendorAssignedAt).slice(0, 10); }
      } else if (r.pricedAt) {
        try { dateKey = new Date(r.pricedAt).toISOString().split("T")[0]; } catch(e) { dateKey = String(r.pricedAt).slice(0, 10); }
      } else if (r.orderDate) {
        dateKey = r.orderDate;
      }

      const byUser = r.vendorAssignedByName || r.purchaserName || "Purchaser";
      const groupKey = `${vId}_${dateKey}_${byUser}`;
      if (!vendorGroups[groupKey]) {
        const vName = (vendors || []).find(v => v.id === r.vendorId)?.name || "Assigned Vendor";
        vendorGroups[groupKey] = {
          vendorId: vId,
          vendorName: vName,
          dateKey,
          assignedByName: byUser,
          items: [],
          latestTime: 0
        };
      }
      vendorGroups[groupKey].items.push(r);
      const itemTs = r.vendorAssignedAt 
        ? new Date(r.vendorAssignedAt).getTime() 
        : (r.pricedAt ? new Date(r.pricedAt).getTime() : (r.timestamp ? new Date(r.timestamp).getTime() : (r.orderDate ? new Date(r.orderDate).getTime() : 0)));
      if (itemTs >= vendorGroups[groupKey].latestTime) {
        vendorGroups[groupKey].latestTime = itemTs;
      }
    });

    Object.values(vendorGroups).forEach(grp => {
      const now = Date.now();
      const ageDays = grp.latestTime ? (now - grp.latestTime) / 86400000 : 0;
      // Retain active or recent (last 14 days) vendor assignments
      if (ageDays > 14 && grp.items.every(it => it.isMaterialRec === "Yes" && it.purchaseUpdated === "Yes")) return;

      const totalOrders = grp.items.length;
      const totalPcs = grp.items.reduce((s, it) => s + (Number(it.vendorOrderQuantity || it.orderQuantity) || 1), 0);
      const totalRmb = grp.items.reduce((s, it) => {
        const qty = Number(it.vendorOrderQuantity || it.orderQuantity) || 1;
        const pr = Number(it.priceRmb) || 0;
        return s + (qty * pr);
      }, 0);
      const models = Array.from(new Set(grp.items.map(it => it.model).filter(Boolean)));
      const modelsSummary = models.slice(0, 3).join(", ") + (models.length > 3 ? ` +${models.length - 3} more` : "");
      
      const notifId = `notif_grp_vendor_${grp.vendorId}_${grp.dateKey}_${grp.assignedByName.replace(/\s+/g, '_')}`;

      let displayTime = grp.dateKey;
      if (grp.latestTime > 0) {
        try {
          const d = new Date(grp.latestTime);
          displayTime = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) + " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
        } catch(e) {}
      }

      list.push({
        id: notifId,
        title: `🏢 Vendor Assigned: ${grp.vendorName} (${totalPcs} Pcs)`,
        description: `${totalOrders} order${totalOrders > 1 ? "s" : ""} (${modelsSummary}) assigned to ${grp.vendorName}${totalRmb > 0 ? ` [¥${totalRmb.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} RMB]` : ""}${grp.assignedByName ? ` by ${grp.assignedByName}` : ""}.`,
        time: displayTime,
        timestamp: grp.latestTime || Date.now(),
        read: readSet.has(notifId),
        type: "vendor_assigned",
        targetView: isAccountsOrAdmin ? "rahul" : (isNitin ? "nitin" : "dashboard"),
        targetStage: isNitin ? "pending" : "pending_ledger",
        targetVendorId: grp.vendorId,
        data: grp.items
      });
    });

    // Return & Rejection Store Notifications for Return Department & Admin
    if (cleanRole === "return_dept" || cleanRole === "superadmin") {
      (returnNotifications || []).forEach(rn => {
        if (!rn || !rn.id) return;
        const ts = rn.createdAt ? new Date(rn.createdAt).getTime() : Date.now();
        const displayTime = `${rn.createdDate || ""} ${rn.createdTime || ""}`.trim();
        list.push({
          id: rn.id,
          title: rn.title || "Rejection Store Update",
          description: rn.description || "",
          time: displayTime || "Just now",
          timestamp: Number.isFinite(ts) ? ts : Date.now(),
          read: Boolean(rn.isRead) || readSet.has(rn.id),
          type: rn.type === "taken_in" ? "ledger_updated" : "vendor_assigned",
          targetView: "returns"
        });
      });
    }

    return list.sort((a, b) => {
      // 1. Unread notifications appear first
      if (a.read !== b.read) return a.read ? 1 : -1;
      // 2. Chronological Recency: Most recent first by numeric timestamp (Today's events ALWAYS appear at top!)
      const timeA = Number(a.timestamp) || 0;
      const timeB = Number(b.timestamp) || 0;
      if (timeA !== timeB) return timeB - timeA;
      // 3. Priority tie-breaker when timestamps are identical
      const priorityMap = {
        order_cancelled: 1,
        vendor_assigned: 2,
        ledger_pending: 3,
        bill_verification: 4,
        warehouse_delivered: 5,
        new_requisition: 6,
        remark: 7,
        cargo_assigned: 8,
        cargo_received: 9,
        ledger_updated: 10
      };
      const pA = priorityMap[a.type] || 20;
      const pB = priorityMap[b.type] || 20;
      return pA - pB;
    });
  }, [currentUser, crmPartyRemarks, crmParties, requests, cargos, vendors, readNotificationIds, activeView, returnNotifications]);

  const unreadNotificationsCount = userNotifications.filter(n => !n.read).length;

  // Fetch full state on mount & set up multi-laptop background sync
  useEffect(() => {
    let isMounted = true;

    // Safety timeout: if data is still empty after 12s, allow user to proceed safely
    const safetyTimer = setTimeout(async () => {
      if (currentUser && !isReturnSystemAccount(currentUser) && isMounted) {
        console.warn("[Network Safety] /api/state taking longer. Triggering rescue snapshot pull...");
        try {
          await handleDirectPull();
        } catch (e) {
          console.warn("Direct pull in safety timer err:", e);
        }
      }
    }, 12000);

    async function loadData(isInterval = false) {
      if (isReturnSystemAccount(currentUser)) {
        setLoading(false);
        setInitialLoadComplete(true);
        finishLoading();
        return;
      }
      if (isFetchingDataRef.current) return;
      isFetchingDataRef.current = true;

      let effectiveUsers = null;
      let effectiveVendors = [];
      let effectiveRequests = [];
      let effectiveCargos = [];
      let effectiveCargoCompanies = [];
      let effectiveItems = [];

      try {
        const cacheBuster = Date.now();

        // If user is not logged in, fetch only active users list for login validation
        if (!currentUser) {
          try {
            const uRes = await fetch(`/api/users?_t=${cacheBuster}`);
            if (uRes.ok) {
              const uData = await uRes.json();
              if (Array.isArray(uData) && uData.length > 0) {
                setUsers(uData.map(normalizeUserData));
              }
            }
          } catch (e) {}
          setLoading(false);
          setInitialLoadComplete(true);
          return;
        }

        // Delta Check: In interval polling, query lightweight /api/state/meta (< 50 bytes)
        let serverMeta = null;
        if (isInterval && initialLoadComplete) {
          if (document.visibilityState !== "visible") {
            return; // Completely pause polling when tab is not active in browser (only AFTER initial load is done)
          }
          if (currentDataVersionRef.current === null) {
            return; // Wait until initial load has completed before doing interval delta polling
          }
          try {
            const metaRes = await fetch(`/api/state/meta?_t=${cacheBuster}`);
            if (metaRes.ok) {
              serverMeta = await metaRes.json();
              if (serverMeta && serverMeta.version && String(serverMeta.version) === String(currentDataVersionRef.current)) {
                return; // Server version unchanged; skip full fetch
              }
            }
          } catch (me) {
            console.warn("Could not query /api/state/meta:", me);
          }
        }

        const isPurchaseView = ["dashboard", "rahul", "nitin", "coordinator", "admin", "owner"].includes(activeView);
        const currentScope = isPurchaseView ? "purchases" : "full";
        const scopeParam = isPurchaseView ? "&scope=purchases" : "";
        const roleClean = String(currentUser.role || (currentUser.id === "u-rahul" ? "rahul" : "staff")).trim().toLowerCase();

        // ⚡ Conditional 304 Revalidation: Pass &v= and ETag if same scope was previously loaded
        const canUseConditionalVersion = currentDataVersionRef.current && (lastLoadedScopeRef.current === currentScope);
        const versionParam = canUseConditionalVersion ? `&v=${encodeURIComponent(currentDataVersionRef.current)}` : "";
        const q = `?userId=${encodeURIComponent(currentUser.id)}&userRole=${encodeURIComponent(roleClean)}&userName=${encodeURIComponent(currentUser.name || '')}${scopeParam}${versionParam}&_t=${cacheBuster}`;

        const reqHeaders = canUseConditionalVersion ? { "If-None-Match": `"${currentDataVersionRef.current}"` } : {};
        const res = await fetch(`/api/state${q}`, { headers: reqHeaders });
        if (res.status === 304) {
          // Version is unchanged on server! Zero extra bandwidth.
          return;
        }

        let data = {};
        if (res.ok) {
          try {
            data = await res.json();
            if (data.unmodified) {
              if (data.version) currentDataVersionRef.current = data.version;
              return;
            }
          } catch (pe) {
            console.warn("Error parsing /api/state response:", pe);
          }
        } else {
          console.warn(`GET /api/state responded with status ${res.status}. Falling back to direct endpoints.`);
        }
        if (!isMounted) return;

        effectiveUsers = (Array.isArray(data.users) && data.users.length > 0) ? data.users.map(normalizeUserData) : null;
        if (effectiveUsers) {
          initialUsers.forEach(initU => {
            if (!effectiveUsers.some(u => u.id === initU.id || (u.email && u.email.toLowerCase() === initU.email.toLowerCase()))) {
              effectiveUsers.push(normalizeUserData(initU));
            }
          });
        }
        effectiveVendors = Array.isArray(data.vendors) ? data.vendors : [];
        effectiveRequests = Array.isArray(data.requests) ? data.requests.map(sanitizePurchasePunchFields) : [];
        effectiveCargos = Array.isArray(data.cargos) ? data.cargos : [];
        effectiveCargoCompanies = Array.isArray(data.cargoCompanies) ? data.cargoCompanies : [];
        effectiveItems = Array.isArray(data.items) ? data.items : [];

        // Direct Fallback Pull for Purchasing System (only if /api/state failed to respond):
        const desigClean = String(currentUser?.designation || "").trim().toLowerCase();
        const isPurchaseUser = !currentUser || [
          "superadmin", "owner", "admin", "purchase_manager", "purchaser", 
          "requester", "coordinator", "nitin", "rahul", "warehouse", "packing", "accounts"
        ].includes(roleClean) || roleClean.includes("rahul") || roleClean.includes("mark") || roleClean.includes("purchas") || roleClean.includes("account") || roleClean.includes("acct") || desigClean.includes("acct") || desigClean.includes("mark purchase") || currentUser?.id === "u-rahul" || activeView === "rahul";
        if (!res.ok && isPurchaseUser) {
          try {
            const fetches = [
              effectiveRequests.length === 0 ? fetch(`/api/requests?_t=${cacheBuster}`).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null),
              effectiveVendors.length === 0 ? fetch(`/api/vendors?_t=${cacheBuster}`).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null),
              effectiveCargos.length === 0 ? fetch(`/api/cargos?_t=${cacheBuster}`).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null),
              effectiveCargoCompanies.length === 0 ? fetch(`/api/cargo-companies?_t=${cacheBuster}`).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null)
            ];
            const [reqRes, venRes, carRes, ccRes] = await Promise.all(fetches);
            if (Array.isArray(reqRes) && reqRes.length > 0) {
              effectiveRequests = reqRes.map(sanitizePurchasePunchFields);
            }
            if (Array.isArray(venRes) && venRes.length > 0) {
              effectiveVendors = venRes;
            }
            if (Array.isArray(carRes) && carRes.length > 0) {
              effectiveCargos = carRes;
            }
            if (Array.isArray(ccRes) && ccRes.length > 0) {
              effectiveCargoCompanies = ccRes;
            }
          } catch (pullErr) {
            console.warn("Direct purchase pull warning:", pullErr);
          }
        }

        if (effectiveUsers && effectiveUsers.length > 0) setUsers(effectiveUsers);
        setVendors(prev => normalizeVendorsList(effectiveVendors.length > 0 ? effectiveVendors : (prev.length > 0 ? prev : [])));
        setRequests(prev => normalizeLiviRequests(effectiveRequests.length > 0 ? effectiveRequests : (prev.length > 0 ? prev : [])));
        setCargos(prev => normalizeLiviCargos(effectiveCargos.length > 0 ? effectiveCargos : (prev.length > 0 ? prev : [])));
        setCargoCompanies(prev => {
          if (effectiveCargoCompanies.length > 0) return effectiveCargoCompanies;
          if (prev.length > 0 && effectiveCargoCompanies.length === 0) return prev;
          return effectiveCargoCompanies;
        });
        if (effectiveItems.length > 0) setItems(effectiveItems);
        if (Array.isArray(data.designations) && data.designations.length > 0) setDesignations(data.designations);
        if (Array.isArray(data.crmParties) && data.crmParties.length > 0) setCrmParties(deduplicatePartiesKeepLast(data.crmParties));
        if (Array.isArray(data.crmSalesOrders) && data.crmSalesOrders.length > 0) setCrmSalesOrders(data.crmSalesOrders);
        if (Array.isArray(data.crmDispatches) && data.crmDispatches.length > 0) setCrmDispatches(data.crmDispatches);
        if (data.imsSummary) {
          setImsSummary(data.imsSummary);
        }
        if (Array.isArray(data.imsTransactions) && data.imsTransactions.length > 0) {
          if (!loadedModulesRef.current.has(TRACKABLE_MODULES.IMS_TRANSACTIONS) && !loadedModulesRef.current.has("imsTransactions")) {
            setImsTransactions(data.imsTransactions);
          }
        }
        if (Array.isArray(data.itemPrices) && data.itemPrices.length > 0) {
          setItemPrices(data.itemPrices);
        }
        if (Array.isArray(data.crmPartyRemarks) && data.crmPartyRemarks.length > 0) {
          setCrmPartyRemarks(data.crmPartyRemarks);
        }
        if (Array.isArray(data.partyCategoryMonthlySales) && data.partyCategoryMonthlySales.length > 0) {
          setPartyCategoryMonthlySales(data.partyCategoryMonthlySales);
        }
        if (Array.isArray(data.partyCategoryMonths) && data.partyCategoryMonths.length > 0) {
          setPartyCategoryMonths(data.partyCategoryMonths);
        }
        if (Array.isArray(data.schemes) && data.schemes.length > 0) {
          setSchemes(data.schemes);
        }
        
        if (data.settings) {
          setSettings(data.settings);
          if (data.settings.forceRefreshTimestamp) {
            const incomingTs = Number(data.settings.forceRefreshTimestamp);
            if (lastRefreshTsRef.current === null) {
              lastRefreshTsRef.current = incomingTs;
            } else if (incomingTs > lastRefreshTsRef.current) {
              lastRefreshTsRef.current = incomingTs;
              setShowUpdateBanner(true);
            }
          }
        }

        const serverVersion = (data && data.version) || (serverMeta && serverMeta.version) || null;
        if (serverVersion) {
          currentDataVersionRef.current = serverVersion;
        }
        lastLoadedScopeRef.current = currentScope;

        // Save to high-performance persistent browser cache
        if (effectiveRequests.length > 0 || effectiveCargos.length > 0) {
          saveDashboardCache(currentUser || "rahul", {
            requests: effectiveRequests,
            vendors: effectiveVendors,
            cargos: effectiveCargos,
            cargoCompanies: effectiveCargoCompanies,
            items: effectiveItems,
            users: effectiveUsers || users,
            designations: data.designations || designations,
            version: serverVersion || cacheBuster
          });
        }

        if (!isInterval && (roleClean === "admin" || roleClean === "superadmin")) {
          fetch(`/api/audit-logs?_t=${cacheBuster}`)
            .then(r => r.json())
            .then(logs => { if (isMounted && Array.isArray(logs)) setAuditLogs(logs); })
            .catch(() => {});
        }
      } catch (err) {
        console.error("Failed to load state from database API:", err);
      } finally {
        isFetchingDataRef.current = false;
        clearTimeout(safetyTimer);
        if (!isInterval || !initialLoadComplete) {
          setLoading(false);
          setInitialLoadComplete(true);
          finishLoading();
        }
        if (hasPendingMutationRef.current) {
          hasPendingMutationRef.current = false;
          loadData(false);
        }
      }
    }
    
    loadDataRef.current = loadData;
    loadData();

    // Real-Time Live Sync via Server-Sent Events (SSE)
    let eventSource = null;
    let sseReconnectTimer = null;

    const setupLiveStream = () => {
      if (typeof window === "undefined" || !window.EventSource || !currentUser || isReturnSystemAccount(currentUser)) return;
      try {
        eventSource = new EventSource("/api/events");
        eventSource.onmessage = (e) => {
          if (!isMounted || !e.data) return;
          try {
            const event = JSON.parse(e.data);
            if (event.type === "MUTATION") {
              // If we already have this mutation version, skip redundant full-state re-download
              if (event.version && currentDataVersionRef.current && String(event.version) === String(currentDataVersionRef.current)) {
                return;
              }
              // Instant real-time live sync: a mutation happened on another laptop / tab!
              if (isFetchingDataRef.current) {
                hasPendingMutationRef.current = true;
              } else {
                loadData(false);
              }
              playNotificationSound();
            }
          } catch (pe) {}
        };
        eventSource.onerror = () => {
          if (eventSource) {
            eventSource.close();
            eventSource = null;
          }
          if (isMounted) {
            clearTimeout(sseReconnectTimer);
            sseReconnectTimer = setTimeout(setupLiveStream, 5000);
          }
        };
      } catch (err) {
        console.warn("[Live Stream] EventSource setup notice:", err);
      }
    };

    setupLiveStream();

    // Passive fallback heartbeat (runs every 180s when SSE is idle, only if tab is visible)
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible" && currentUser) {
        loadData(true);
      }
    }, 180000);

    // Instant sync when switching back to tab/window (debounced to 10s)
    let lastFocusSyncTime = 0;
    const handleFocusSync = () => {
      const now = Date.now();
      if (now - lastFocusSyncTime < 10000) return; // Debounce 10s to prevent rapid duplicate calls
      lastFocusSyncTime = now;
      if (document.visibilityState === "visible" && currentUser) {
        loadData(true);
      }
    };
    document.addEventListener("visibilitychange", handleFocusSync);
    window.addEventListener("focus", handleFocusSync);

    return () => {
      isMounted = false;
      loadDataRef.current = null;
      clearTimeout(safetyTimer);
      clearTimeout(sseReconnectTimer);
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleFocusSync);
      window.removeEventListener("focus", handleFocusSync);
    };
  }, [currentUser]);

  // Immediate fresh sync whenever user switches dashboards/views (bypasses delta-skip so fresh view data always renders)
  useEffect(() => {
    if (currentUser && loadDataRef.current) {
      loadDataRef.current(false);
    }
  }, [activeView, currentUser]);

  // Add Designation Handler
  const addDesignation = async (designationObj) => {
    const res = await postData("/api/designations", designationObj);
    if (res && res.success) {
      setDesignations(prev => [...prev.filter(d => d.title !== designationObj.title), res.designation]);
    }
    return res;
  };

  // Panic Mode Redirection Check
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get("bypass") === "true") {
      localStorage.setItem("admin_bypass", "true");
    }

    if (!loading && settings && settings.isHidden) {
      if (localStorage.getItem("admin_bypass") === "true") {
        return;
      }
      window.location.href = settings.redirectUrl || "https://www.google.com";
    }
  }, [loading, settings]);

  // Sync active session only to localStorage
  useEffect(() => {
    if (currentUser) {
      localStorage.setItem("makpower_current_user", JSON.stringify(currentUser));
    } else {
      localStorage.removeItem("makpower_current_user");
    }
  }, [currentUser]);

  // Helper to extract clean error message avoiding raw HTML dumps from Cloudflare/reverse proxies
  const formatApiErrorMessage = (status, text = "", defaultMsg = "") => {
    if (status === 429) {
      return "The server is temporarily rate-limiting requests (429 Rate Limit). Please wait 5-10 seconds and try again.";
    }
    if (status === 502 || status === 503 || status === 504) {
      return `Server is temporarily unavailable or waking up (${status}). Please wait a few moments and try again.`;
    }
    const cleanText = (text || "").trim();
    if (cleanText.includes("<!DOCTYPE") || cleanText.includes("<html") || cleanText.includes("Just a moment") || cleanText.includes("Cloudflare")) {
      return `Server security verification or temporary gateway error (${status}). Please wait a few seconds and try again.`;
    }
    return cleanText ? cleanText.slice(0, 200) : (defaultMsg || `Server error (${status})`);
  };

  // DB post helper with automatic exponential backoff retry on 429 / 502 / 503 / 504
  const postData = async (url, data, retryCount = 0) => {
    const isHeavy = url.includes("batch") || url.includes("bulk") || url.includes("purge") || url.includes("backup") || url.includes("upload") || (Array.isArray(data) && data.length > 5);
    if (isHeavy && window.__startLoadingProgress && retryCount === 0) {
      window.__startLoadingProgress("Saving Bulk Changes...", "Saving data to database...", 1);
    }
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });

      // If Rate-Limited (429) or Gateway Error (502/503/504), retry automatically with exponential backoff + jitter up to 3 times
      if ((res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) && retryCount < 3) {
        const delay = (retryCount + 1) * 2000 + Math.floor(Math.random() * 800);
        console.warn(`[postData] Transient ${res.status} from ${url}. Retrying in ${delay}ms (attempt ${retryCount + 1}/3)...`);
        await new Promise(r => setTimeout(r, delay));
        return postData(url, data, retryCount + 1);
      }

      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : {};
      } catch (pe) {
        console.error(`Non-JSON response from ${url}:`, text);
        json = { 
          success: res.ok, 
          error: formatApiErrorMessage(res.status, text, res.statusText) 
        };
      }
      if (!res.ok) {
        if (!json || typeof json !== "object") json = {};
        json.success = false;
        if (!json.error) {
          json.error = formatApiErrorMessage(res.status, text, res.statusText);
        }
      }
      if (isHeavy && window.__finishLoadingProgress && retryCount === 0) {
        window.__finishLoadingProgress();
      }
      return json;
    } catch (err) {
      if ((err.name === "TypeError" || err.message?.includes("Failed to fetch") || err.message?.includes("NetworkError")) && retryCount < 3) {
        const delay = (retryCount + 1) * 2000 + Math.floor(Math.random() * 800);
        console.warn(`[postData] Network fetch failure for ${url}. Retrying in ${delay}ms...`);
        await new Promise(r => setTimeout(r, delay));
        return postData(url, data, retryCount + 1);
      }
      if (isHeavy && window.__finishLoadingProgress) {
        window.__finishLoadingProgress();
      }
      console.error(`Error posting to ${url}:`, err);
      return { success: false, error: err.message };
    }
  };

  // DB delete helper with automatic retry on 429 / 502 / 503 / 504
  const deleteData = async (url, retryCount = 0) => {
    if (window.__startLoadingProgress && retryCount === 0) {
      window.__startLoadingProgress("Deleting Record...", "Updating records on server database...", 1);
    }
    try {
      const res = await fetch(url, { method: "DELETE" });
      if ((res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) && retryCount < 3) {
        const delay = (retryCount + 1) * 2000 + Math.floor(Math.random() * 800);
        await new Promise(r => setTimeout(r, delay));
        return deleteData(url, retryCount + 1);
      }
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : {};
      } catch (pe) {
        json = { success: res.ok, error: formatApiErrorMessage(res.status, text, res.statusText) };
      }
      if (!res.ok) {
        if (!json || typeof json !== "object") json = {};
        json.success = false;
        if (!json.error) json.error = formatApiErrorMessage(res.status, text, res.statusText);
      }
      if (window.__finishLoadingProgress) {
        window.__finishLoadingProgress();
      }
      return json;
    } catch (err) {
      if (window.__finishLoadingProgress) {
        window.__finishLoadingProgress();
      }
      console.error(`Error deleting ${url}:`, err);
      return { success: false, error: err.message };
    }
  };

  // Persistent background sync queue for operations that must never be lost or rolled back
  const pendingSyncTasksRef = useRef([]);
  const isSyncLoopRunningRef = useRef(false);

  useEffect(() => {
    window.__hasPendingSync = () => pendingSyncTasksRef.current.length > 0;
    return () => {
      delete window.__hasPendingSync;
    };
  }, []);

  const triggerSyncLoop = useCallback(async () => {
    if (isSyncLoopRunningRef.current) return;
    isSyncLoopRunningRef.current = true;

    while (pendingSyncTasksRef.current.length > 0) {
      const task = pendingSyncTasksRef.current[0];
      const attempt = (task.attempt || 0) + 1;
      task.attempt = attempt;

      try {
        const result = await task.saveFn();
        if (result && result.success !== false) {
          // Success! Remove from queue
          pendingSyncTasksRef.current.shift();
          if (task.onSuccess) task.onSuccess(result);
          if (window.__notifySaveSuccess) {
            window.__notifySaveSuccess();
          } else if (window.__endSave && task.saveId) {
            window.__endSave(task.saveId, true);
          }
          if (window.__showSuccessToast) {
            window.__showSuccessToast(task.successMessage || "✅ Saved! All changes confirmed in database.", "Saved Successfully");
          }
          continue;
        }
        throw new Error(result?.error || "Server rejected save operation");
      } catch (err) {
        console.warn(`[SyncQueue] Save task "${task.taskName}" failed (attempt ${attempt}):`, err.message);
        
        // Show error and continuous retry notification to the user
        const retryMsg = `Data not saved yet: ${err.message}. Retrying automatically (attempt ${attempt})...`;
        if (window.__notifySaveError) {
          window.__notifySaveError(retryMsg);
        } else if (window.__endSave && task.saveId) {
          window.__endSave(task.saveId, false, retryMsg);
        }

        if (window.__showErrorToast && (attempt === 1 || attempt % 5 === 0)) {
          window.__showErrorToast(`⚠️ Save issue: ${err.message}. Trying again and again until saved... Please keep this page open. (Attempt ${attempt})`, "Sync Retrying");
        }

        // Wait before next retry: 2s, 3s, 5s, 8s, 12s, max 15s
        const delay = Math.min(15000, 2000 * Math.pow(1.4, Math.min(attempt - 1, 6)));
        await new Promise(r => setTimeout(r, delay));
      }
    }

    isSyncLoopRunningRef.current = false;
  }, []);

  const queueResilientSave = useCallback((taskConfig) => {
    // taskConfig: { taskName, saveFn, onSuccess, successMessage }
    const saveId = window.__beginSave ? window.__beginSave(taskConfig.taskName) : null;
    const task = {
      ...taskConfig,
      saveId,
      attempt: 0,
      createdAt: Date.now()
    };
    pendingSyncTasksRef.current.push(task);
    triggerSyncLoop();
  }, [triggerSyncLoop]);

  const handleUpdateSystemSettings = async (newSettings) => {
    setSettings(newSettings);
    const res = await postData("/api/settings", newSettings);
    return res;
  };

  // High-speed direct snapshot pull (bypasses full aggregation for fast recovery)
  const handleDirectPull = React.useCallback(async () => {
    if (isReturnSystemAccount(currentUser)) return;
    setIsMasterDataSilentlyLoading(true);
    try {
      const cacheBuster = Date.now();
      const [rRes, cRes, vRes, ccRes, uRes, iRes] = await Promise.all([
        fetch(`/api/requests?_t=${cacheBuster}`).then(r => r.ok ? r.json() : []).catch(() => []),
        fetch(`/api/cargos?_t=${cacheBuster}`).then(r => r.ok ? r.json() : []).catch(() => []),
        fetch(`/api/vendors?_t=${cacheBuster}`).then(r => r.ok ? r.json() : []).catch(() => []),
        fetch(`/api/cargo-companies?_t=${cacheBuster}`).then(r => r.ok ? r.json() : []).catch(() => []),
        fetch(`/api/users?_t=${cacheBuster}`).then(r => r.ok ? r.json() : []).catch(() => []),
        fetch(`/api/items?_t=${cacheBuster}`).then(r => r.ok ? r.json() : []).catch(() => [])
      ]);
      if (Array.isArray(rRes) && rRes.length > 0) setRequests(rRes.map(sanitizePurchasePunchFields));
      if (Array.isArray(cRes) && cRes.length > 0) setCargos(cRes);
      if (Array.isArray(vRes) && vRes.length > 0) setVendors(vRes);
      if (Array.isArray(ccRes) && ccRes.length > 0) setCargoCompanies(ccRes);
      if (Array.isArray(uRes) && uRes.length > 0) setUsers(uRes.map(normalizeUserData));
      if (Array.isArray(iRes) && iRes.length > 0) setItems(iRes);

      if (rRes.length > 0 || cRes.length > 0) {
        saveDashboardCache(currentUser || "rahul", {
          requests: rRes,
          cargos: cRes,
          vendors: vRes,
          cargoCompanies: ccRes,
          items: iRes,
          users: uRes,
          version: cacheBuster
        });
      }
      setInitialLoadComplete(true);
      setLoading(false);
    } catch (e) {
      console.error("Direct pull error:", e);
    } finally {
      setIsMasterDataSilentlyLoading(false);
    }
  }, [currentUser]);

  const [isRefreshingData, setIsRefreshingData] = useState(false);
  const [refreshSuccessMsg, setRefreshSuccessMsg] = useState("");

  const handleRefreshAllData = React.useCallback(async () => {
    if (isSaving || window.__isSaving?.()) {
      if (window.__showWarningToast) {
        window.__showWarningToast("A database save is currently active in the background. Refreshing immediately once completed.", "Sync In Progress");
      }
      return;
    }
    if (isRefreshingData) return;
    setIsRefreshingData(true);
    setRefreshSuccessMsg("");
    try {
      const cacheBuster = Date.now();
      const roleClean = String(currentUser?.role || (currentUser?.id === "u-rahul" ? "rahul" : "staff")).trim().toLowerCase();
      const isPurchaseView = ["dashboard", "rahul", "nitin", "coordinator", "admin"].includes(activeView);
      const scopeParam = isPurchaseView ? "&scope=purchases" : "";
      const q = currentUser 
        ? `?userId=${encodeURIComponent(currentUser.id)}&userRole=${encodeURIComponent(roleClean)}&userName=${encodeURIComponent(currentUser.name || '')}${scopeParam}&force=true&refresh=true&_t=${cacheBuster}`
        : `?${scopeParam ? scopeParam.slice(1) + '&' : ''}force=true&refresh=true&_t=${cacheBuster}`;

      const res = await fetch(`/api/state${q}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.users) && data.users.length > 0) {
          setUsers(data.users.map(normalizeUserData));
        }
        if (Array.isArray(data.vendors)) {
          setVendors(data.vendors);
        }
        if (Array.isArray(data.requests)) {
          setRequests(data.requests.map(sanitizePurchasePunchFields));
        }
        if (Array.isArray(data.cargos)) {
          setCargos(data.cargos);
        }
        if (Array.isArray(data.cargoCompanies)) {
          setCargoCompanies(data.cargoCompanies);
        }
        if (Array.isArray(data.items)) {
          setItems(data.items);
        }
        if (Array.isArray(data.designations)) {
          setDesignations(data.designations);
        }
        if (Array.isArray(data.itemPrices)) {
          setItemPrices(data.itemPrices);
        }
        if (Array.isArray(data.crmParties) && data.crmParties.length > 0) {
          setCrmParties(deduplicatePartiesKeepLast(data.crmParties));
        }
        if (Array.isArray(data.crmSalesOrders) && data.crmSalesOrders.length > 0) {
          setCrmSalesOrders(data.crmSalesOrders);
        }
        if (Array.isArray(data.crmDispatches) && data.crmDispatches.length > 0) {
          setCrmDispatches(data.crmDispatches);
        }
        if (Array.isArray(data.imsTransactions) && data.imsTransactions.length > 0) {
          setImsTransactions(data.imsTransactions);
        }
        if (data.imsSummary) {
          setImsSummary(data.imsSummary);
        }

        const serverVersion = data.version || cacheBuster;
        currentDataVersionRef.current = serverVersion;

        saveDashboardCache(currentUser || "guest", {
          requests: data.requests || [],
          cargos: data.cargos || [],
          vendors: data.vendors || [],
          cargoCompanies: data.cargoCompanies || [],
          items: data.items || [],
          users: data.users || [],
          crmParties: data.crmParties || [],
          crmSalesOrders: data.crmSalesOrders || [],
          crmDispatches: data.crmDispatches || [],
          version: serverVersion
        });

        setRefreshSuccessMsg("Updated!");
        setTimeout(() => setRefreshSuccessMsg(""), 2500);
      } else {
        await handleDirectPull();
        setRefreshSuccessMsg("Updated!");
        setTimeout(() => setRefreshSuccessMsg(""), 2500);
      }
    } catch (err) {
      console.error("Manual refresh data error:", err);
      try {
        await handleDirectPull();
        setRefreshSuccessMsg("Updated!");
        setTimeout(() => setRefreshSuccessMsg(""), 2500);
      } catch (e) {
        setRefreshSuccessMsg("Failed");
        setTimeout(() => setRefreshSuccessMsg(""), 2500);
      }
    } finally {
      setIsRefreshingData(false);
    }
  }, [currentUser, handleDirectPull]);

  useEffect(() => {
    window.__forceRefreshApp = handleRefreshAllData;
    return () => {
      delete window.__forceRefreshApp;
    };
  }, [handleRefreshAllData]);



  // Check if session was explicitly revoked remotely by Admin
  useEffect(() => {
    if (!currentUser) return;
    async function checkSessionStatus() {
      try {
        const res = await fetch("/api/auth/sessions");
        const data = await res.json();
        if (data.success && Array.isArray(data.revokedUserIds)) {
          if (data.revokedUserIds.includes(currentUser.id)) {
            setCurrentUser(null);
            setActiveView("login");
            localStorage.removeItem("makpower_session_id");
          }
        }
      } catch (err) {
        // Silently ignore network checks
      }
    }

    const checkTimer = setInterval(checkSessionStatus, 60000);
    return () => clearInterval(checkTimer);
  }, [currentUser]);

  // Auth Handlers
  const handleLogin = async (email, password) => {
    const cleanEmail = (email || "").trim().toLowerCase();
    const cleanPass = (password || "").trim();

    let currentUsersList = users;
    let user = currentUsersList.find(u => {
      if ((u.email || "").toLowerCase() !== cleanEmail) return false;
      if (u.status && u.status !== "active") return false;
      if (u.password === cleanPass) return true;
      const isDefaultUnchanged = !u.password || u.password === "112233" || u.password === "Demo#Admin2026!" || u.password === "MakPower#Admin2026!";
      if (isDefaultUnchanged && (u.id === "u-admin" || u.role === "superadmin" || cleanEmail === "admin@demo.com" || cleanEmail === "admin@makpowerindia.com" || cleanEmail === "admin@company.com") && (cleanPass === "112233" || cleanPass === "Demo#Admin2026!" || cleanPass === "MakPower#Admin2026!")) {
        return true;
      }
      return false;
    });

    // If not found with current in-memory users, pull freshest users directly from server in case password was recently updated
    if (!user) {
      try {
        const res = await fetch("/api/users");
        if (res.ok) {
          const freshUsers = await res.json();
          if (Array.isArray(freshUsers) && freshUsers.length > 0) {
            const normalized = freshUsers.map(normalizeUserData);
            setUsers(normalized);
            currentUsersList = normalized;
            user = currentUsersList.find(u => {
              if ((u.email || "").toLowerCase() !== cleanEmail) return false;
              if (u.status && u.status !== "active") return false;
              if (u.password === cleanPass) return true;
              const isDefaultUnchanged = !u.password || u.password === "112233" || u.password === "Demo#Admin2026!" || u.password === "MakPower#Admin2026!";
              if (isDefaultUnchanged && (u.id === "u-admin" || u.role === "superadmin" || cleanEmail === "admin@demo.com" || cleanEmail === "admin@makpowerindia.com" || cleanEmail === "admin@company.com") && (cleanPass === "112233" || cleanPass === "Demo#Admin2026!" || cleanPass === "MakPower#Admin2026!")) {
                return true;
              }
              return false;
            });
          }
        }
      } catch (err) {
        console.warn("Could not fetch fresh users during login fallback:", err);
      }
    }
    if (user) {
      setCurrentUser(user);

      // Check persistent browser cache for this user immediately for 0ms dashboard opening!
      const userCache = getInitialSyncCache(user);
      if (userCache && Array.isArray(userCache.requests) && userCache.requests.length > 0) {
        setRequests(userCache.requests);
        if (Array.isArray(userCache.vendors) && userCache.vendors.length > 0) setVendors(userCache.vendors);
        if (Array.isArray(userCache.cargos) && userCache.cargos.length > 0) setCargos(userCache.cargos);
        if (Array.isArray(userCache.cargoCompanies) && userCache.cargoCompanies.length > 0) setCargoCompanies(userCache.cargoCompanies);
        if (Array.isArray(userCache.items) && userCache.items.length > 0) setItems(userCache.items);
        setInitialLoadComplete(true);
        setLoading(false);
      } else {
        // Fresh browser / empty cache -> Set loading state so full-page loading screen shows while data pulls!
        setLoading(true);
        setInitialLoadComplete(false);
      }
      
      try {
        const res = await postData("/api/auth/login", { user });
        if (res.sessionId) {
          localStorage.setItem("makpower_session_id", res.sessionId);
        }
      } catch (err) {
        console.error("Login session record error:", err);
      }

      const roleLower = (user.role || "").toLowerCase();
      const desigLower = (user.designation || "").toLowerCase();

      if (roleLower === "superadmin" || desigLower === "system admin" || cleanEmail === "admin@demo.com" || cleanEmail === "admin@makpowerindia.com" || cleanEmail === "admin@company.com") {
        setActiveView("admin");
      } else if (roleLower === "owner" || desigLower === "owner" || cleanEmail === "owner@demo.com" || cleanEmail === "owner@makpowerindia.com") {
        setActiveView("owner");
      } else if (roleLower === "crm" || roleLower === "asm" || roleLower === "tsm" || roleLower === "rsm" || desigLower.includes("crm") || desigLower.includes("sales manager")) {
        setActiveView("crm");
        pullModuleData(TRACKABLE_MODULES.CRM_PARTIES, true);
      } else if (user.id === "u-nitin" || cleanEmail === "nitin@demo.com" || cleanEmail === "nitin@makpowerindia.com" || roleLower === "nitin") {
        setActiveView("nitin");
      } else if (user.id === "u-rahul" || cleanEmail === "rahul@demo.com" || cleanEmail === "rahul@makpowerindia.com" || roleLower === "rahul" || desigLower.includes("mark purchase") || desigLower.includes("purchase mark")) {
        setActiveView("rahul");
      } else if (user.id === "u-coordinator" || cleanEmail === "pc@demo.com" || cleanEmail === "pc@makpowerindia.com" || roleLower === "coordinator") {
        setActiveView("coordinator");
      } else {
        setActiveView("dashboard");
      }
      logSystemActivity("USER_LOGIN", `User "${user.name}" (${user.role}) logged in successfully`, "User Session", user.id);

      // On every login, ask again for a new password if current password is weak until changed
      sessionStorage.removeItem(`skipped_weak_pwd_${user.id}`);
      if (isWeakPassword(cleanPass || user.password)) {
        setIsWeakPasswordPrompt(true);
        setShowPasswordModal(true);
      }

      return { success: true };
    }

    // Fallback check against isolated Return & Rejection System accounts (same portal, zero heavy data pull)
    try {
      const retRes = await fetch("/api/returns/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: cleanEmail, password: cleanPass })
      });
      if (retRes.ok) {
        const retData = await retRes.json();
        if (retData?.success && retData.token && retData.user) {
          const returnUserObj = {
            ...retData.user,
            role: retData.user.department,
            email: retData.user.email || "",
            designation: retData.user.designation || (retData.user.department === "return_dept" ? "Return Department" : "Rejection Department"),
            phone: retData.user.phone || "",
            returnToken: retData.token,
            isReturnSystemUser: true
          };
          localStorage.setItem("ret_sys_token", retData.token);
          localStorage.setItem("ret_sys_user", JSON.stringify(retData.user));
          setCurrentUser(returnUserObj);
          setLoading(false);
          setInitialLoadComplete(true);
          setActiveView("returns");
          return { success: true };
        }
      }
    } catch (err) {
      console.warn("Return system auth fallback notice:", err);
    }

    return { success: false, message: "Invalid email, password, or inactive account." };
  };

  const handleLogout = async () => {
    finishLoading();
    setLoading(false);
    const sessionId = localStorage.getItem("makpower_session_id");
    if (currentUser) {
      sessionStorage.removeItem(`skipped_weak_pwd_${currentUser.id}`);
      logSystemActivity("USER_LOGOUT", `User "${currentUser.name}" signed out`, "User Session", currentUser.id);
      try {
        await postData("/api/auth/logout", { userId: currentUser.id, sessionId });
      } catch (err) {
        console.error("Logout notify error:", err);
      }
    }
    localStorage.removeItem("makpower_session_id");
    localStorage.removeItem("makpower_active_view");
    localStorage.removeItem("makpower_purchaser_tab");
    localStorage.removeItem("makpower_admin_subtab");
    localStorage.removeItem("makpower_nitin_tab");
    localStorage.removeItem("makpower_rahul_tab");
    localStorage.removeItem("makpower_coord_tab");
    localStorage.removeItem("ret_sys_token");
    localStorage.removeItem("ret_sys_user");
    setCurrentUser(null);
    setActiveView("login");
  };

  const enterAsGuest = () => {
    setCurrentUser(null);
    setActiveView("requester");
  };

  const addRequest = (newReq) => {
    addRequests([newReq]);
  };

  const addRequests = async (newReqs) => {
    const nowIso = new Date().toISOString();
    const reqsWithIds = newReqs.map((req, idx) => {
      const lowerModel = (req.model || "").trim().toLowerCase();
      const existingPhoto = (settings && settings[`photo_${lowerModel}`]) ||
        (requests.find(r => (r.model || "").trim().toLowerCase() === lowerModel && r.photo)?.photo) ||
        "";

      return {
        ...req,
        id: `req-${Date.now()}-${idx}`,
        orderDate: req.orderDate || nowIso.split("T")[0],
        timestamp: req.timestamp || nowIso,
        isMaterialRec: "No",
        cargoId: "",
        priceRmb: "",
        totalRmb: "",
        advancePayment: "",
        balancePayment: "",
        status: "Active",
        photo: req.photo || existingPhoto,
        vendorEdd: "",
        packingOrderedByNitin: "No",
        purchaseUpdated: "No",
        purchaseUpdatedAt: "",
        purchaseUpdatedBy: "",
        purchaseUpdatedById: "",
        purchaserName: req.purchaserName || (users.find(u => u.id === req.purchaserId)?.name || ""),
        assignedPurchaser: req.assignedPurchaser || req.purchaserName || (users.find(u => u.id === req.purchaserId)?.name || ""),
        notes: req.notes || "",
        itemNature: req.itemNature || "Non Consumables",
        category: req.category || "",
        requiredByDate: req.requiredByDate || "",
        entryBy: req.entryBy || "Guest"
      };
    });

    // ⚡ 0ms INSTANT OPTIMISTIC DISPLAY:
    // Update local React state immediately so user sees their new order in Step 1/Commercial & Timeline
    // with zero waiting time in the same browser and window!
    setRequests(prev => [...reqsWithIds, ...prev]);

    // Update persistent browser cache immediately so view switches or refreshes have the new order:
    saveDashboardCache(currentUser || "rahul", {
      requests: [...reqsWithIds, ...requests],
      vendors,
      cargos,
      cargoCompanies,
      items,
      users
    });

    try {
      const saveRes = await postData("/api/requests/batch", reqsWithIds);
      if (!saveRes || saveRes.success === false) {
        const errText = saveRes?.error || "Failed to save order to database.";
        console.error("[addRequests] Error saving orders to database:", errText);
        throw new Error(errText);
      }
      currentDataVersionRef.current = Date.now();
      const creatorName = reqsWithIds[0]?.entryBy || currentUser?.name || "Requester";
      const modelsSummary = reqsWithIds.map(r => `${r.model || "Item"} (${r.orderQuantity || 1} Pcs)`).join(", ");
      logSystemActivity(
        "CREATE_REQUEST", 
        `"${creatorName}" submitted ${reqsWithIds.length} new requisition(s): ${modelsSummary}`, 
        "Requisition", 
        reqsWithIds[0]?.id, 
        null, 
        reqsWithIds
      );
    } catch (err) {
      // Rollback optimistic update if server failed:
      setRequests(prev => prev.filter(r => !reqsWithIds.some(nr => nr.id === r.id)));
      throw err;
    }
  };

  const updateRequest = async (updatedReq) => {
    const oldReq = requests.find(r => r.id === updatedReq.id);
    const newReq = sanitizePurchasePunchFields({
      ...updatedReq,
      vendorAssignedAt: (updatedReq.vendorId && !updatedReq.vendorAssignedAt) ? new Date().toISOString() : (updatedReq.vendorAssignedAt || oldReq?.vendorAssignedAt || ""),
      vendorAssignedBy: updatedReq.vendorAssignedBy || (updatedReq.vendorId ? (currentUser?.id || "") : (oldReq?.vendorAssignedBy || "")),
      vendorAssignedByName: updatedReq.vendorAssignedByName || (updatedReq.vendorId ? (currentUser?.name || currentUser?.role || "Purchaser") : (oldReq?.vendorAssignedByName || "")),
      timestamp: updatedReq.timestamp || oldReq?.timestamp || updatedReq.orderDate || new Date().toISOString(),
      actualReceivedDate: updatedReq.isMaterialRec === "Yes" ? (updatedReq.actualReceivedDate || "2026-06-11") : ""
    });
    // ⚡ Optimistic local state update:
    setRequests(prev => prev.map(r => r.id === newReq.id ? newReq : r));
    currentDataVersionRef.current = Date.now();
    saveDashboardCache(currentUser || "rahul", {
      requests: requests.map(r => r.id === newReq.id ? newReq : r),
      vendors,
      cargos,
      cargoCompanies,
      items,
      users
    });

    // ⚡ RESILIENT SAVE: Never roll back order stage; persistent auto-retry until saved
    queueResilientSave({
      taskName: `Update Order ${newReq.model} (#${newReq.id})`,
      successMessage: `✅ Order "${newReq.model}" (#${newReq.id}) saved to database!`,
      saveFn: async () => {
        const res = await postData("/api/requests", newReq);
        if (res && res.success !== false) return { success: true };
        throw new Error(res?.error || "Failed to save order to database");
      }
    });

    const vName = vendors.find(v => v.id === newReq.vendorId)?.name || "N/A";
    let actionLabel = "UPDATE_REQUEST";
    let detailText = `Updated requisition details for ${newReq.model} (#${newReq.id})`;
    if (oldReq?.cargoId && oldReq?.isMaterialRec !== "Yes" && (oldReq?.vendorId !== newReq.vendorId || oldReq?.priceRmb !== newReq.priceRmb)) {
      actionLabel = "SUPER_ADMIN_OVERRIDE";
      detailText = `Super Admin updated dispatched order ${newReq.model} (#${newReq.id}) in Cargo ${newReq.cargoId}: Vendor set to "${vName}", Price set to ¥${newReq.priceRmb}`;
    } else if (!oldReq?.priceRmb && newReq.priceRmb) {
      actionLabel = "PRICE_REQUEST";
      detailText = `Priced ${newReq.model} (#${newReq.id}): ¥${newReq.priceRmb} RMB | EDD: ${newReq.vendorEdd} | Vendor: ${vName}`;
    } else if (!oldReq?.vendorReadyDate && newReq.vendorReadyDate) {
      actionLabel = "VENDOR_READY";
      detailText = `Marked vendor ready for ${newReq.model} (#${newReq.id}) on ${newReq.vendorReadyDate}`;
    } else if (oldReq?.isMaterialRec !== "Yes" && newReq.isMaterialRec === "Yes") {
      actionLabel = "MATERIAL_RECEIVED";
      detailText = `Marked material received for ${newReq.model} (#${newReq.id})`;
    }
    logSystemActivity(actionLabel, detailText, "Requisition", newReq.id, oldReq, newReq);
  };

  const batchUpdateRequests = async (updatedReqs, customAction = "BATCH_UPDATE_REQUESTS", customDetails = "") => {
    const mapped = updatedReqs.map(req => sanitizePurchasePunchFields({
      ...req,
      vendorAssignedAt: (req.vendorId && !req.vendorAssignedAt) ? new Date().toISOString() : (req.vendorAssignedAt || ""),
      vendorAssignedBy: req.vendorAssignedBy || (req.vendorId ? (currentUser?.id || "") : ""),
      vendorAssignedByName: req.vendorAssignedByName || (req.vendorId ? (currentUser?.name || currentUser?.role || "Purchaser") : ""),
      actualReceivedDate: req.isMaterialRec === "Yes" ? (req.actualReceivedDate || "2026-06-11") : ""
    }));
    // ⚡ Optimistic local state update:
    setRequests(prev => prev.map(r => {
      const match = mapped.find(x => x.id === r.id);
      return match ? match : r;
    }));
    currentDataVersionRef.current = Date.now();
    saveDashboardCache(currentUser || "rahul", {
      requests: requests.map(r => {
        const match = mapped.find(x => x.id === r.id);
        return match ? match : r;
      }),
      vendors,
      cargos,
      cargoCompanies,
      items,
      users
    });

    const modelsList = mapped.map(r => r.model).filter(Boolean).join(", ");
    const detailText = customDetails || `Bulk updated ${mapped.length} requisition(s)${modelsList ? `: ${modelsList}` : ""}`;
    logSystemActivity(customAction, detailText, "Requisition", mapped[0]?.id, null, mapped);

    // ⚡ RESILIENT SAVE: Never roll back order stage; persistent auto-retry until saved
    queueResilientSave({
      taskName: `Batch Update ${mapped.length} Orders`,
      successMessage: `✅ Bulk updated ${mapped.length} orders saved to database!`,
      saveFn: async () => {
        const res = await postData("/api/requests/batch", mapped);
        if (res && res.success !== false) return { success: true };
        throw new Error(res?.error || "Failed to batch update orders in database");
      }
    });
  };

  const cancelRequest = async (requestId, reason = "") => {
    const target = requests.find(r => r.id === requestId);
    if (!target) return;
    const nowIso = new Date().toISOString();
    const updated = {
      ...target,
      status: "Cancelled",
      cancellationReason: reason || "Cancelled by user",
      cancelledAt: nowIso,
      cancelledBy: currentUser?.id || "",
      cancelledByName: currentUser?.name || currentUser?.role || "Purchaser"
    };
    await postData("/api/requests", updated);
    setRequests(prev => prev.map(r => r.id === requestId ? updated : r));
    playNotificationSound();
    logSystemActivity("CANCEL_ORDER", `Cancelled purchase order ${target.model} (#${target.id}) ${reason ? `- Reason: ${reason}` : ""}`, "Requisition", target.id, target, updated);
  };

    const reactivateRequests = async (requestIds) => {
    const ids = Array.isArray(requestIds) ? requestIds : [requestIds];
    if (ids.length === 0) return { success: false, count: 0 };
    const targets = requests.filter(r => ids.includes(r.id));
    const updatedList = targets.map(r => ({
      ...r,
      status: "Active",
      cancellationReason: "",
      cancelledAt: "",
      cancelledBy: "",
      cancelledByName: ""
    }));

    try {
      await postData("/api/requests/batch", updatedList);
    } catch (err) {
      console.error("Failed to batch reactivate requests on server:", err);
    }

    setRequests(prev => prev.map(r => {
      const match = updatedList.find(u => u.id === r.id);
      return match ? match : r;
    }));
    playNotificationSound();

    const targetModels = targets.map(r => r.model).filter(Boolean).slice(0, 5).join(", ");
    const moreSuffix = targets.length > 5 ? ` and ${targets.length - 5} more` : "";
    logSystemActivity(
      "REACTIVATE_ORDERS",
      `Reactivated ${ids.length} purchase order(s) back to Active [${targetModels}${moreSuffix}]`,
      "Requisition",
      ids[0],
      null,
      updatedList
    );
    return { success: true, count: ids.length };
  };

const cancelRequests = async (requestIds, reason = "") => {
    const ids = Array.isArray(requestIds) ? requestIds : [requestIds];
    if (ids.length === 0) return { success: false, count: 0 };
    const nowIso = new Date().toISOString();
    const targets = requests.filter(r => ids.includes(r.id));
    const updatedList = targets.map(r => ({
      ...r,
      status: "Cancelled",
      cancellationReason: reason || "Cancelled by user",
      cancelledAt: nowIso,
      cancelledBy: currentUser?.id || "",
      cancelledByName: currentUser?.name || currentUser?.role || "Purchaser"
    }));

    try {
      await postData("/api/requests/batch", updatedList);
    } catch (err) {
      console.error("Failed to batch cancel requests on server:", err);
    }

    setRequests(prev => prev.map(r => {
      const match = updatedList.find(u => u.id === r.id);
      return match ? match : r;
    }));
    playNotificationSound();

    const targetModels = targets.map(r => r.model).filter(Boolean).slice(0, 5).join(", ");
    const moreSuffix = targets.length > 5 ? ` and ${targets.length - 5} more` : "";
    logSystemActivity(
      "CANCEL_ORDERS",
      `Cancelled ${ids.length} purchase order(s) [${targetModels}${moreSuffix}]${reason ? ` - Reason: ${reason}` : ""}`,
      "Requisition",
      ids[0],
      null,
      updatedList
    );
    return { success: true, count: ids.length };
  };

  const deleteRequests = async (requestIds, reason = "") => {
    const ids = Array.isArray(requestIds) ? requestIds : [requestIds];
    if (ids.length === 0) return { success: false, count: 0 };

    const targets = requests.filter(r => ids.includes(r.id));
    const targetDates = Array.from(new Set(targets.map(r => r.orderDate).filter(Boolean)));
    const targetModels = targets.map(r => r.model).filter(Boolean).slice(0, 5).join(", ");
    const moreSuffix = targets.length > 5 ? ` and ${targets.length - 5} more` : "";

    const res = await postData("/api/requests/delete-batch", { ids });
    setRequests(prev => prev.filter(r => !ids.includes(r.id)));
    logSystemActivity(
      "DELETE_ORDERS",
      `Permanently deleted ${ids.length} purchase order(s) [${targetModels}${moreSuffix}]${targetDates.length > 0 ? ` (Order Date: ${targetDates.join(", ")})` : ""}${reason ? ` - Reason: ${reason}` : ""}`,
      "Requisition",
      ids[0],
      targets
    );
    return res;
  };

  const deleteRequestsByDate = async (orderDate, reason = "") => {
    if (!orderDate) return { success: false, count: 0 };
    const matching = requests.filter(r => r.orderDate === orderDate);
    if (matching.length === 0) return { success: false, count: 0 };
    const ids = matching.map(r => r.id);
    return await deleteRequests(ids, reason || `Deleted all ${matching.length} order(s) for date ${orderDate}`);
  };

  const undoCargoAssignment = async (requestId) => {
    const target = requests.find(r => r.id === requestId);
    if (!target) return;
    const updated = { ...target, cargoId: "", cargoAssignedAt: "" };
    await postData("/api/requests", updated);
    setRequests(prev => prev.map(r => r.id === requestId ? updated : r));
    logSystemActivity("UNDO_CARGO", `Undid cargo assignment for ${target.model} (#${target.id})`, "Requisition", target.id, target, updated);
  };

  const undoPricing = async (requestId) => {
    const target = requests.find(r => r.id === requestId);
    if (!target) return;
    const updated = {
      ...target,
      vendorId: "",
      priceRmb: "",
      totalRmb: "",
      advancePayment: "",
      balancePayment: "",
      vendorEdd: "",
      currency: "",
      pricedAt: "",
      photo: "",
      vendorReadyDate: "",
      cargoId: "",
      cargoAssignedAt: "",
      cargoPickedQty: null,
      vendorEddHistory: "[]",
      purchaseUpdated: "No",
      purchaseUpdatedAt: "",
      purchaseUpdatedBy: "",
      purchaseUpdatedById: ""
    };
    await postData("/api/requests", updated);
    setRequests(prev => prev.map(r => r.id === requestId ? updated : r));
    logSystemActivity("UNDO_PRICING", `Reset order ${target.model} (#${target.id}) back to Step 1 (Removed vendor & pricing)`, "Requisition", target.id, target, updated);
  };

  const batchUndoPricing = async (requestIds) => {
    const ids = Array.isArray(requestIds) ? requestIds : [requestIds];
    if (ids.length === 0) return;
    const targets = requests.filter(r => ids.includes(r.id));
    if (targets.length === 0) return;
    const mapped = targets.map(target => ({
      ...target,
      vendorId: "",
      priceRmb: "",
      totalRmb: "",
      advancePayment: "",
      balancePayment: "",
      vendorEdd: "",
      currency: "",
      pricedAt: "",
      photo: "",
      vendorReadyDate: "",
      cargoId: "",
      cargoAssignedAt: "",
      cargoPickedQty: null,
      vendorEddHistory: "[]",
      purchaseUpdated: "No",
      purchaseUpdatedAt: "",
      purchaseUpdatedBy: "",
      purchaseUpdatedById: ""
    }));
    await postData("/api/requests/batch", mapped);
    setRequests(prev => prev.map(r => {
      const match = mapped.find(x => x.id === r.id);
      return match ? match : r;
    }));
    const modelsList = mapped.map(r => r.model).filter(Boolean).slice(0, 5).join(", ");
    logSystemActivity("BATCH_UNDO_PRICING", `Reset ${mapped.length} order(s) back to Step 1 (Removed vendor & pricing)${modelsList ? `: ${modelsList}` : ""}`, "Requisition", mapped[0]?.id, null, mapped);
  };

  const batchUndoCargo = async (requestIds) => {
    const ids = Array.isArray(requestIds) ? requestIds : [requestIds];
    if (ids.length === 0) return;
    const targets = requests.filter(r => ids.includes(r.id));
    if (targets.length === 0) return;
    const mapped = targets.map(target => ({
      ...target,
      cargoId: "",
      cargoAssignedAt: "",
      cargoPickedQty: null
    }));
    await postData("/api/requests/batch", mapped);
    setRequests(prev => prev.map(r => {
      const match = mapped.find(x => x.id === r.id);
      return match ? match : r;
    }));
    logSystemActivity("BATCH_UNDO_CARGO", `Removed cargo assignment for ${mapped.length} order(s)`, "Requisition", mapped[0]?.id, null, mapped);
  };

  const batchUndoVendorReady = async (requestIds) => {
    const ids = Array.isArray(requestIds) ? requestIds : [requestIds];
    if (ids.length === 0) return;
    const targets = requests.filter(r => ids.includes(r.id));
    if (targets.length === 0) return;
    const mapped = targets.map(target => ({
      ...target,
      vendorReadyDate: ""
    }));
    await postData("/api/requests/batch", mapped);
    setRequests(prev => prev.map(r => {
      const match = mapped.find(x => x.id === r.id);
      return match ? match : r;
    }));
    logSystemActivity("BATCH_UNDO_VENDOR_READY", `Reset vendor ready status for ${mapped.length} order(s)`, "Requisition", mapped[0]?.id, null, mapped);
  };

  const addCargo = async (cargoDetails, selectedRequestIds, itemPickedQtyMap = {}, itemPickedPriceMap = {}, itemPickedCartonMap = {}) => {
    // 1. Multiple layers of fallback for selectedRequestIds to guarantee zero lost items:
    let targetIds = Array.isArray(selectedRequestIds) && selectedRequestIds.length > 0 
      ? selectedRequestIds 
      : Object.keys(itemPickedQtyMap || {});
    
    if (!targetIds || targetIds.length === 0) {
      console.warn("[addCargo] No request IDs provided.");
      return { success: false, error: "No items selected." };
    }

    const newCargoId = `cargo-${Date.now()}`;

    // 2. Calculate total cartons across picked items
    let computedCargoCartons = 0;
    requests.filter(r => targetIds.includes(r.id)).forEach(r => {
      const totalVendorQty = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0);
      const pickedQty = itemPickedQtyMap[r.id] != null ? parseInt(itemPickedQtyMap[r.id]) : totalVendorQty;
      const ipc = itemPickedCartonMap[r.id] ?? r.itemsPerCarton;
      const ipcNum = parseInt(ipc, 10);
      if (ipcNum > 0) {
        computedCargoCartons += Math.ceil(pickedQty / ipcNum);
      }
    });

    const newCargo = {
      id: newCargoId,
      ...cargoDetails,
      cargoRates: cargoDetails.cargoRates || [],
      totalCartons: cargoDetails.totalCartons != null && cargoDetails.totalCartons !== ""
        ? parseInt(cargoDetails.totalCartons, 10)
        : ((Array.isArray(cargoDetails.cargoRates) && cargoDetails.cargoRates.reduce((s, r) => s + (parseInt(r.cartons, 10) || 0), 0) > 0)
            ? cargoDetails.cargoRates.reduce((s, r) => s + (parseInt(r.cartons, 10) || 0), 0)
            : (computedCargoCartons > 0 ? computedCargoCartons : null)),
      createdBy: currentUser?.id || "",
      createdByName: currentUser?.name || "",
      isMaterialRec: cargoDetails.isMaterialRec || "No",
      receivedDate: cargoDetails.isMaterialRec === "Yes" ? (cargoDetails.receivedDate || new Date().toISOString().split("T")[0]) : ""
    };

    const updatedItems = [];
    const newRemainingItems = [];

    requests.filter(r => targetIds.includes(r.id)).forEach(r => {
      const totalVendorQty = parseInt(r.vendorOrderQuantity || r.orderQuantity || 0);
      const pickedQty = itemPickedQtyMap[r.id] != null ? parseInt(itemPickedQtyMap[r.id]) : totalVendorQty;
      const remainingQty = totalVendorQty > pickedQty ? totalVendorQty - pickedQty : 0;
      const customPrice = itemPickedPriceMap[r.id] != null ? parseFloat(itemPickedPriceMap[r.id]) : null;
      const effectivePrice = (customPrice !== null && !isNaN(customPrice) && customPrice >= 0) ? customPrice : (r.priceRmb ? parseFloat(r.priceRmb) : 0);
      const autoReadyDate = r.vendorReadyDate || cargoDetails.cargoShippingDate || cargoDetails.cargoOrderDate || new Date().toISOString().split("T")[0];

      const ipc = itemPickedCartonMap[r.id] ?? r.itemsPerCarton;
      const ipcNum = parseInt(ipc, 10);
      const itemCartons = (ipcNum > 0) ? Math.ceil(pickedQty / ipcNum) : null;
      const remainingCartons = (ipcNum > 0 && remainingQty > 0) ? Math.ceil(remainingQty / ipcNum) : null;

      const updatedReq = sanitizePurchasePunchFields({
        ...r,
        cargoId: newCargoId,
        vendorReadyDate: autoReadyDate,
        cargoPickedQty: pickedQty,
        vendorOrderQuantity: pickedQty,
        priceRmb: effectivePrice > 0 ? effectivePrice : r.priceRmb,
        cargoAssignedAt: new Date().toISOString(),
        cargoAssignedBy: currentUser?.id || "",
        cargoAssignedByName: currentUser?.name || "",
        isMaterialRec: newCargo.isMaterialRec,
        actualReceivedDate: newCargo.isMaterialRec === "Yes" ? (cargoDetails.receivedDate || new Date().toISOString().split("T")[0]) : "",
        totalRmb: effectivePrice > 0 ? effectivePrice * pickedQty : (r.priceRmb ? parseFloat(r.priceRmb) * pickedQty : r.totalRmb),
        itemsPerCarton: ipcNum > 0 ? ipcNum : (r.itemsPerCarton || null),
        totalCartons: itemCartons
      });
      updatedItems.push(updatedReq);

      if (remainingQty > 0) {
        const remReq = {
          ...r,
          id: `req-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          orderQuantity: remainingQty,
          vendorOrderQuantity: remainingQty,
          priceRmb: effectivePrice > 0 ? effectivePrice : r.priceRmb,
          totalRmb: effectivePrice > 0 ? effectivePrice * remainingQty : (r.priceRmb ? parseFloat(r.priceRmb) * remainingQty : r.totalRmb),
          cargoId: "",
          cargoPickedQty: 0,
          cargoAssignedAt: "",
          cargoAssignedBy: "",
          cargoAssignedByName: "",
          isMaterialRec: "No",
          actualReceivedDate: "",
          parentRequestId: r.id,
          status: "Active",
          notes: `${r.notes ? r.notes + " | " : ""}Partial cargo pickup: ${pickedQty} Pcs loaded to Cargo #${newCargoId}, ${remainingQty} Pcs balance left at vendor`,
          itemsPerCarton: ipcNum > 0 ? ipcNum : (r.itemsPerCarton || null),
          totalCartons: remainingCartons,
          // CRITICAL SAFETY GUARD: Split order must NEVER inherit punch/packing confirmation!
          purchaseUpdated: "No",
          purchaseUpdatedAt: "",
          purchaseUpdatedBy: "",
          purchaseUpdatedById: "",
          packingOrderedByNitin: "No",
          packingOrderedAt: "",
          packingOrderedBy: "",
          packingOrderedById: ""
        };
        newRemainingItems.push(remReq);
      }
    });

    const allBatch = [...updatedItems, ...newRemainingItems];

    // ⚡ INSTANT OPTIMISTIC STATE UPDATE: Immediately attach cargoId to requests in memory
    setCargos(prev => [newCargo, ...prev]);
    setRequests(prev => {
      const remainingMap = new Map(updatedItems.map(x => [x.id, x]));
      const updatedList = prev.map(r => remainingMap.has(r.id) ? remainingMap.get(r.id) : r);
      return [...newRemainingItems, ...updatedList];
    });

    saveDashboardCache(currentUser || "rahul", {
      requests: [...newRemainingItems, ...requests.map(r => updatedItems.find(x => x.id === r.id) || r)],
      cargos: [newCargo, ...cargos],
      vendors,
      cargoCompanies,
      items,
      users
    });

    const otherPurchaserNames = Array.from(new Set(
      updatedItems.filter(r => !isRequestForUser(r, currentUser, users)).map(r => r.purchaserName || users.find(u => u.id === r.purchaserId)?.name || "Other Purchaser")
    ));
    const behalfText = otherPurchaserNames.length > 0 ? ` on behalf of ${otherPurchaserNames.join(", ")}` : "";

    logSystemActivity("CREATE_CARGO", `Created Cargo Shipment #${newCargoId} (${newCargo.cargoDetail || "Cargo"}) bundling ${targetIds.length} items${behalfText}`, "Cargo", newCargoId, null, newCargo);

    // ⚡ RESILIENT ATOMIC SERVER SAVE: Try again and again till saved; NEVER move order back to old stage!
    queueResilientSave({
      taskName: `Create Cargo Shipment #${newCargoId}`,
      successMessage: `✅ Cargo Shipment #${newCargoId} and ${targetIds.length} orders safely saved to database!`,
      saveFn: async () => {
        const res = await postData("/api/cargos", { ...newCargo, bundledRequests: allBatch });
        if (res && res.success !== false) {
          return { success: true };
        }
        throw new Error(res?.error || "Failed to save cargo to server");
      }
    });

    return { success: true, cargoId: newCargoId };
  };

  const updateCargo = async (updatedCargo, itemReceiptMap = {}) => {
    const oldCargo = cargos.find(c => c.id === updatedCargo.id);
    const isNowReceived = updatedCargo.isMaterialRec === "Yes";
    const cargoWithDate = {
      ...oldCargo,
      ...updatedCargo,
      vendorId: updatedCargo.vendorId !== undefined ? updatedCargo.vendorId : (oldCargo?.vendorId || ""),
      vendorName: updatedCargo.vendorName !== undefined ? updatedCargo.vendorName : (oldCargo?.vendorName || ""),
      receivedDate: isNowReceived ? (updatedCargo.receivedDate || new Date().toISOString().split("T")[0]) : (updatedCargo.receivedDate || ""),
      receivedBy: isNowReceived ? (updatedCargo.receivedBy || currentUser?.id || "") : (updatedCargo.receivedBy || ""),
      receivedByName: isNowReceived ? (updatedCargo.receivedByName || currentUser?.name || "") : (updatedCargo.receivedByName || "")
    };

    const updatedItems = [];
    const newShortageItems = [];

    requests.filter(r => isCargoMatch(r.cargoId, cargoWithDate)).forEach(r => {
      const expectedQty = parseInt(r.cargoPickedQty || r.vendorOrderQuantity || r.orderQuantity || 0, 10);
      const recInfo = itemReceiptMap[r.id];
      const receivedQty = (recInfo && recInfo.receivedQty != null && recInfo.receivedQty !== "") ? parseInt(recInfo.receivedQty, 10) : (isNowReceived ? expectedQty : (r.receivedQuantity || expectedQty));
      const shortageAction = recInfo?.shortageAction || "cancel";
      const shortageQty = expectedQty > receivedQty ? expectedQty - receivedQty : 0;

      const updatedReq = sanitizePurchasePunchFields({
        ...r,
        cargoEta: cargoWithDate.cargoEta || r.cargoEta || "",
        cargoShippingDate: cargoWithDate.cargoShippingDate || r.cargoShippingDate || "",
        isMaterialRec: cargoWithDate.isMaterialRec,
        actualReceivedDate: isNowReceived ? (r.actualReceivedDate || cargoWithDate.receivedDate || new Date().toISOString().split("T")[0]) : (cargoWithDate.isMaterialRec === "No" ? "" : r.actualReceivedDate),
        cargoReceivedBy: isNowReceived ? (r.cargoReceivedBy || currentUser?.id || "") : (r.cargoReceivedBy || ""),
        cargoReceivedByName: isNowReceived ? (r.cargoReceivedByName || currentUser?.name || "") : (r.cargoReceivedByName || ""),
        receivedQuantity: receivedQty,
        shortageQty: shortageQty,
        vendorId: updatedCargo.vendorId || r.vendorId || "",
        vendorName: updatedCargo.vendorName || r.vendorName || ""
      });
      updatedItems.push(updatedReq);

      if (isNowReceived && shortageQty > 0 && shortageAction === "reorder") {
        const shortageReq = {
          ...r,
          id: `req-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          orderQuantity: shortageQty,
          vendorOrderQuantity: shortageQty,
          cargoId: "",
          cargoPickedQty: 0,
          cargoAssignedAt: "",
          cargoAssignedBy: "",
          cargoAssignedByName: "",
          cargoReceivedBy: "",
          cargoReceivedByName: "",
          isMaterialRec: "No",
          actualReceivedDate: "",
          parentRequestId: r.id,
          status: "Active",
          notes: `${r.notes ? r.notes + " | " : ""}Shortage re-order: ${shortageQty} Pcs short from Cargo #${updatedCargo.id}`,
          // CRITICAL SAFETY GUARD: Shortage re-order must NEVER inherit punch/packing confirmation!
          purchaseUpdated: "No",
          purchaseUpdatedAt: "",
          purchaseUpdatedBy: "",
          purchaseUpdatedById: "",
          packingOrderedByNitin: "No",
          packingOrderedAt: "",
          packingOrderedBy: "",
          packingOrderedById: ""
        };
        newShortageItems.push(shortageReq);
      }
    });

    const allBatch = [...updatedItems, ...newShortageItems];

    // Optimistic local state update
    setCargos(prev => prev.map(c => c.id === cargoWithDate.id ? cargoWithDate : c));
    if (allBatch.length > 0) {
      setRequests(prev => {
        const updatedMap = new Map(updatedItems.map(x => [x.id, x]));
        const updatedList = prev.map(r => updatedMap.has(r.id) ? updatedMap.get(r.id) : r);
        return [...newShortageItems, ...updatedList];
      });
      saveDashboardCache(currentUser || "rahul", {
        requests: [...newShortageItems, ...requests.map(r => updatedItems.find(x => x.id === r.id) || r)],
        cargos: cargos.map(c => c.id === cargoWithDate.id ? cargoWithDate : c),
        vendors,
        cargoCompanies,
        items,
        users
      });
    }

    // ⚡ RESILIENT ATOMIC SERVER SAVE: Try again and again till saved; NEVER move order back to old stage!
    queueResilientSave({
      taskName: `Update Cargo #${cargoWithDate.id}`,
      successMessage: `✅ Cargo #${cargoWithDate.id} changes saved to database!`,
      saveFn: async () => {
        const res = await postData("/api/cargos", { ...cargoWithDate, bundledRequests: allBatch });
        if (res && res.success !== false) {
          return { success: true };
        }
        throw new Error(res?.error || "Failed to update cargo on server");
      }
    });

    const otherPurchaserNames = Array.from(new Set(
      updatedItems.filter(r => !isRequestForUser(r, currentUser, users)).map(r => r.purchaserName || users.find(u => u.id === r.purchaserId)?.name || "Other Purchaser")
    ));
    const behalfText = (isNowReceived && otherPurchaserNames.length > 0) ? ` on behalf of ${otherPurchaserNames.join(", ")}` : "";

    logSystemActivity("UPDATE_CARGO", `Updated Cargo Shipment #${updatedCargo.id} (${updatedCargo.cargoDetail || "Cargo"})${behalfText}`, "Cargo", updatedCargo.id, oldCargo, cargoWithDate);
  };

  const deleteCargo = async (cargoId) => {
    try {
      await fetch(`/api/cargos/${cargoId}`, { method: "DELETE" });
      setCargos(prev => prev.filter(c => c.id !== cargoId));
      setRequests(prev => prev.map(r => r.cargoId === cargoId ? { ...r, cargoId: null } : r));
      logSystemActivity("DELETE_CARGO", `Deleted Cargo Shipment #${cargoId}`, "Cargo", cargoId);
    } catch (err) {
      console.error("deleteCargo error:", err);
    }
  };

  const purgeEmptyCargos = async () => {
    try {
      await fetch("/api/cargos/purge-empty", { method: "POST" });
      const activeCargoIds = new Set((requests || []).map(r => r.cargoId).filter(Boolean));
      setCargos(prev => prev.filter(c => activeCargoIds.has(c.id)));
    } catch (err) {
      console.error("purgeEmptyCargos error:", err);
    }
  };

  const handleUpdateEdd = async ({ itemId, itemIds, newDate, reason, changedBy, type = "vendor" }) => {
    const isVendor = type === "vendor";
    const ids = Array.isArray(itemIds) && itemIds.length > 0 ? itemIds : (itemId ? [itemId] : []);
    if (ids.length === 0) return { success: false };

    const staffName = changedBy || currentUser?.name || "Staff";

    if (isVendor && ids.length > 1) {
      try {
        const bulkRes = await postData("/api/requests/bulk-edd", {
          ids,
          newEdd: newDate,
          reason,
          changedBy: staffName
        });
        if (bulkRes && bulkRes.success && Array.isArray(bulkRes.updated)) {
          const updatedMap = new Map(bulkRes.updated.map(u => [u.id, u]));
          setRequests(prev => prev.map(r => {
            const match = updatedMap.get(r.id);
            if (match) {
              return {
                ...r,
                vendorEdd: match.vendorEdd,
                vendorEddHistory: match.vendorEddHistory
              };
            }
            return r;
          }));
          logSystemActivity(
            "REVISE_VENDOR_EDD",
            `Bulk revised Vendor EDD for ${bulkRes.updated.length} order(s) to ${newDate} (Reason: ${reason})`,
            "Requisition",
            ids[0]
          );
          return { success: true };
        }
      } catch (err) {
        console.warn("Bulk EDD endpoint failed, falling back to per-item update:", err);
      }
    }

    const results = await Promise.all(
      ids.map(async (id) => {
        const url = isVendor ? `/api/requests/${id}/edd` : `/api/cargos/${id}/edd`;
        const body = isVendor
          ? { newEdd: newDate, reason, changedBy: staffName }
          : { newEta: newDate, reason, changedBy: staffName };
        const res = await postData(url, body);
        return { id, res };
      })
    );

    const successful = results.filter(r => r.res && r.res.success);
    if (successful.length === 0) {
      throw new Error(results[0]?.res?.error || "Failed to update date.");
    }

    if (isVendor) {
      setRequests(prev => prev.map(r => {
        const match = successful.find(x => x.id === r.id);
        if (match && match.res) {
          return {
            ...r,
            vendorEdd: match.res.vendorEdd,
            vendorEddHistory: match.res.vendorEddHistory
          };
        }
        return r;
      }));
      logSystemActivity(
        "REVISE_VENDOR_EDD",
        `Revised Vendor EDD for ${successful.length} order(s) to ${newDate} (Reason: ${reason})`,
        "Requisition",
        successful[0]?.id
      );
    } else {
      setCargos(prev => prev.map(c => {
        const match = successful.find(x => x.id === c.id);
        if (match && match.res) {
          return {
            ...c,
            cargoEta: match.res.cargoEta,
            cargoEtaHistory: match.res.cargoEtaHistory
          };
        }
        return c;
      }));
      logSystemActivity(
        "REVISE_CARGO_ETA",
        `Revised Cargo ETA for ${successful.length} shipment(s) to ${newDate} (Reason: ${reason})`,
        "Cargo",
        successful[0]?.id
      );
    }
    return { success: true };
  };

  const addPurchaser = async (name, email, password, designation = "Purchaser", explicitRole = null, phone = "", territory = "", parentCrmId = "") => {
    const cleanName = sanitizeUserName(name);
    const exists = users.some(u => u.email.toLowerCase() === email.toLowerCase());
    if (exists) return { success: false, message: "User with this email already exists." };

    let role = explicitRole || "purchaser";
    if (!explicitRole) {
      const dLower = (designation || "").toLowerCase();
      if (dLower.includes("crm")) role = "crm";
      else if (dLower.includes("asm") || dLower.includes("area sales")) role = "asm";
      else if (dLower.includes("tsm") || dLower.includes("territory sales")) role = "tsm";
      else if (dLower.includes("rsm") || dLower.includes("regional sales")) role = "rsm";
      else if (dLower.includes("owner")) role = "owner";
      else if (dLower.includes("admin") || dLower.includes("superadmin")) role = "superadmin";
      else if (dLower.includes("purchase manager") || dLower === "purchase_manager") role = "purchase_manager";
      else if (dLower.includes("logistics") || dLower.includes("coordinator")) role = "coordinator";
      else if (dLower === "nitin" || dLower.includes("packing manager") || dLower.includes("packing")) role = "nitin";
      else if (dLower === "rahul" || dLower.includes("mark purchase") || dLower.includes("purchase mark") || dLower.includes("accounts update") || dLower.includes("purchase updater")) role = "rahul";
    }

    const newUser = normalizeUserData({
      id: `u-${Date.now()}`,
      name: cleanName,
      email,
      password,
      role,
      designation: designation || (role === "rahul" ? "Accts" : role === "nitin" ? "Packing" : "Purchaser"),
      phone: phone || "",
      territory: territory || "",
      parentCrmId: parentCrmId || "",
      status: "active"
    });
    const dbRes = await postData("/api/users", newUser);
    if (dbRes && (dbRes.success || dbRes.id || dbRes.user)) {
      setUsers(prev => [...prev, newUser]);
      return { success: true, user: newUser, message: `✅ Staff account "${newUser.name}" saved to database successfully!` };
    }
    return { success: false, message: dbRes?.error || "Failed to save user account to database." };
  };

  const removePurchaser = async (purchaserId, transferDestId) => {
    await postData("/api/users/update", { id: purchaserId, updates: { status: "inactive" } });
    setUsers(prev => prev.map(u => u.id === purchaserId ? { ...u, status: "inactive" } : u));

    const updatedVendors = vendors.filter(v => v.purchaserIds.includes(purchaserId)).map(v => {
      const filtered = v.purchaserIds.filter(id => id !== purchaserId);
      if (!filtered.includes(transferDestId)) {
        filtered.push(transferDestId);
      }
      return { ...v, purchaserIds: filtered };
    });

    for (const v of updatedVendors) {
      await postData("/api/vendors", v);
    }
    setVendors(prev => prev.map(v => {
      const match = updatedVendors.find(x => x.id === v.id);
      return match ? match : v;
    }));

    const updatedRequests = requests.filter(r => r.purchaserId === purchaserId).map(r => ({
      ...r,
      purchaserId: transferDestId
    }));

    if (updatedRequests.length > 0) {
      await postData("/api/requests/batch", updatedRequests);
      setRequests(prev => prev.map(r => {
        const match = updatedRequests.find(x => x.id === r.id);
        return match ? match : r;
      }));
    }

    return { success: true };
  };

  const updateUserInfo = async (userId, updatedFields) => {
    const finalFields = { ...updatedFields };
    if (finalFields.name) {
      finalFields.name = sanitizeUserName(finalFields.name);
    }

    if (currentUser && isReturnSystemAccount(currentUser) && currentUser.id === userId) {
      const token = currentUser.returnToken || localStorage.getItem("ret_sys_token") || "";
      const res = await fetch("/api/returns/auth/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: finalFields.name,
          phone: finalFields.phone
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Failed to update profile.");
      }
      const updatedUser = {
        ...currentUser,
        name: data.user?.name || finalFields.name || currentUser.name,
        phone: data.user?.phone ?? finalFields.phone ?? currentUser.phone ?? "",
        email: data.user?.email || currentUser.email
      };
      setCurrentUser(updatedUser);
      localStorage.setItem("makpower_current_user", JSON.stringify(updatedUser));
      if (data.user) {
        localStorage.setItem("ret_sys_user", JSON.stringify(data.user));
      }
      return { success: true };
    }

    await postData("/api/users/update", { id: userId, updates: finalFields });
    
    // Update active users state
    setUsers(prev => prev.map(u => (u.id === userId || (userId === "u-admin" && u.role === "superadmin")) ? normalizeUserData({ ...u, ...finalFields }) : u));
    
    // Update currentUser if modifying the active logged-in user
    if (currentUser && (currentUser.id === userId || (currentUser.role === "superadmin" && userId === "u-admin"))) {
      const updatedUser = { ...currentUser, ...finalFields };
      setCurrentUser(updatedUser);
      localStorage.setItem("makpower_current_user", JSON.stringify(updatedUser));
    }

    // Update app state cache in localStorage
    try {
      const saved = localStorage.getItem("makpower_app_state_cache");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.users)) {
          parsed.users = parsed.users.map(u => (u.id === userId || (userId === "u-admin" && u.role === "superadmin")) ? { ...u, ...finalFields } : u);
          localStorage.setItem("makpower_app_state_cache", JSON.stringify(parsed));
        }
      }
    } catch (e) {}

    return { success: true };
  };

  const handleDeleteUser = async (userId) => {
    try {
      await fetch(`/api/users/${userId}`, { method: "DELETE" });
    } catch (e) {
      console.error("DELETE user API error:", e);
    }
    setUsers(prev => prev.filter(u => u.id !== userId));
    logSystemActivity("DELETE_USER", `Deleted user account #${userId}`, "User Account", userId);
    return { success: true };
  };

  // ==================== CRM PORTAL HANDLERS ====================
  const handleAddParty = async (party) => {
    const cleanParty = { ...party, id: (party.name || "").trim(), name: (party.name || "").trim() };
    const res = await postData("/api/crm/parties", cleanParty);
    if (res && res.success && res.party) {
      setCrmParties(prev => {
        const savedParty = { ...res.party, id: res.party.name.trim(), name: res.party.name.trim() };
        const normName = savedParty.name.toLowerCase();
        const idx = prev.findIndex(p => (p.name || "").trim().toLowerCase() === normName || p.id === savedParty.id);
        let next;
        if (idx !== -1) {
          next = [...prev];
          next[idx] = savedParty;
        } else {
          next = [...prev, savedParty];
        }
        const deduped = deduplicatePartiesKeepLast(next);
        
        return deduped;
      });
      logSystemActivity("CRM_PARTY_SAVED", `Saved party "${res.party.name}" (${res.party.city})`, "CRM Party", res.party.name);
    }
    return res;
  };

  const handleUpdateParty = async (party) => {
    return handleAddParty(party);
  };

  const handleDeleteParty = async (id) => {
    const targetClean = (id || "").trim().toLowerCase();
    setCrmParties(prev => {
      const next = prev.filter(p => (p.id || "").trim().toLowerCase() !== targetClean && (p.name || "").trim().toLowerCase() !== targetClean);
      
      return next;
    });
    try {
      await fetch(`/api/crm/parties/${encodeURIComponent(id)}`, { method: "DELETE" });
      logSystemActivity("CRM_PARTY_DELETED", `Deleted CRM party: ${id}`, "CRM Party", id);
    } catch (err) {
      console.error("Delete party error:", err);
    }
  };

  const handleBulkDeleteParties = async (ids, purgeAll = false) => {
    const idSet = new Set((ids || []).map(x => (x || "").trim().toLowerCase()));
    setCrmParties(prev => {
      let next = purgeAll ? [] : prev.filter(p => !idSet.has((p.id || "").trim().toLowerCase()) && !idSet.has((p.name || "").trim().toLowerCase()));
      
      return next;
    });
    try {
      const res = await postData("/api/crm/parties/delete", { ids, purgeAll });
      if (res && res.success) {
        logSystemActivity("CRM_PARTIES_BULK_DELETE", `Bulk deleted ${res.count || ids.length} party accounts`, "CRM Party", "bulk_delete");
      }
      return res;
    } catch (err) {
      console.error("Failed to bulk delete parties:", err);
      return { success: false, error: err.message };
    }
  };

  const handleBatchUploadParties = async (partiesList) => {
    try {
      const cleanList = deduplicatePartiesKeepLast(partiesList);
      const res = await postData("/api/crm/parties/batch", { parties: cleanList });
      if (res && res.success) {
        const stateRes = await fetch("/api/state");
        const sData = await stateRes.json();
        if (Array.isArray(sData.crmParties)) {
          setCrmParties(deduplicatePartiesKeepLast(sData.crmParties));
        }
        logSystemActivity("CRM_PARTIES_BULK_UPLOAD", `Bulk imported ${res.count || cleanList.length} CRM parties from Admin portal`, "CRM Party", "bulk");
      }
      return res;
    } catch (err) {
      console.error("Bulk upload parties error:", err);
      return { success: false, error: err.message };
    }
  };

  const handleRefreshMonthlySales = async () => {
    try {
      const res = await postData("/api/crm/party-category-sales/sync", {});
      if (res && res.success) {
        if (Array.isArray(res.sales)) {
          setPartyCategoryMonthlySales(res.sales);
          
        }
        return res;
      }
    } catch (err) {
      console.error("Failed to sync monthly sales:", err);
      return { success: false, error: err.message };
    }
  };

  const handleAddSalesOrder = async (order) => {
    const res = await postData("/api/crm/sales-orders", order);
    if (res && res.success) {
      setCrmSalesOrders(prev => {
        const idx = prev.findIndex(o => o.id === res.order.id);
        if (idx !== -1) {
          const copy = [...prev];
          copy[idx] = res.order;
          return copy;
        }
        return [res.order, ...prev];
      });
      logSystemActivity("CRM_ORDER_SAVED", `Saved sales order ${res.order.orderNo} for ${res.order.partyName}`, "Sales Order", res.order.id);
    }
    return res;
  };

  const handleUpdateSalesOrder = async (order) => {
    return handleAddSalesOrder(order);
  };

  const handleDeleteSalesOrder = async (id) => {
    try {
      await fetch(`/api/crm/sales-orders/${id}`, { method: "DELETE" });
      setCrmSalesOrders(prev => prev.filter(o => o.id !== id));
      logSystemActivity("CRM_ORDER_DELETED", `Deleted sales order ID: ${id}`, "Sales Order", id);
    } catch (err) {
      console.error("Delete order error:", err);
    }
  };

  const handleAddDispatch = async (dispatch) => {
    const res = await postData("/api/crm/dispatches", dispatch);
    if (res && res.success) {
      setCrmDispatches(prev => {
        const idx = prev.findIndex(d => d.id === res.dispatch.id);
        if (idx !== -1) {
          const copy = [...prev];
          copy[idx] = res.dispatch;
          return copy;
        }
        return [res.dispatch, ...prev];
      });
      logSystemActivity("CRM_DISPATCH_RECORDED", `Recorded dispatch of ${res.dispatch.dispatchedQty} pcs to ${res.dispatch.partyName}`, "Dispatch", res.dispatch.id);
    }
    return res;
  };

  const handleDeleteDispatch = async (id) => {
    try {
      await fetch(`/api/crm/dispatches/${id}`, { method: "DELETE" });
      setCrmDispatches(prev => prev.filter(d => d.id !== id));
      logSystemActivity("CRM_DISPATCH_DELETED", `Deleted dispatch ID: ${id}`, "Dispatch", id);
    } catch (err) {
      console.error("Delete dispatch error:", err);
    }
  };

  const handleBatchAssignParties = async (partyIds, assignedAsmId, assignedTsmId, assignedAsmName, assignedTsmName, assignedRsmId, assignedRsmName) => {
    try {
      const res = await postData("/api/crm/parties/batch-assign", { 
        partyIds, 
        assignedAsmId, 
        assignedTsmId,
        assignedRsmId,
        assignedAsmName,
        assignedTsmName,
        assignedRsmName
      });
      if (res && res.success) {
        setCrmParties(prev => prev.map(p => {
          if (partyIds.includes(p.id)) {
            return {
              ...p,
              assignedAsmId: assignedAsmId !== undefined ? assignedAsmId : p.assignedAsmId,
              assignedAsmName: assignedAsmName !== undefined ? assignedAsmName : p.assignedAsmName,
              assignedTsmId: assignedTsmId !== undefined ? assignedTsmId : p.assignedTsmId,
              assignedTsmName: assignedTsmName !== undefined ? assignedTsmName : p.assignedTsmName,
              assignedRsmId: assignedRsmId !== undefined ? assignedRsmId : p.assignedRsmId,
              assignedRsmName: assignedRsmName !== undefined ? assignedRsmName : p.assignedRsmName
            };
          } else if (assignedAsmId && (p.assignedAsmId === assignedAsmId || (p.assignedAsmName && assignedAsmName && p.assignedAsmName.toLowerCase() === assignedAsmName.toLowerCase()))) {
            return { ...p, assignedAsmId: "", assignedAsmName: "" };
          } else if (assignedTsmId && (p.assignedTsmId === assignedTsmId || (p.assignedTsmName && assignedTsmName && p.assignedTsmName.toLowerCase() === assignedTsmName.toLowerCase()))) {
            return { ...p, assignedTsmId: "", assignedTsmName: "" };
          } else if (assignedRsmId && (p.assignedRsmId === assignedRsmId || (p.assignedRsmName && assignedRsmName && p.assignedRsmName.toLowerCase() === assignedRsmName.toLowerCase()))) {
            return { ...p, assignedRsmId: "", assignedRsmName: "" };
          }
          return p;
        }));
        logSystemActivity("CRM_PARTIES_BATCH_ASSIGN", `Assigned ${partyIds.length} parties to team member`, "CRM Party", "batch_assign");
      }
      return res;
    } catch (err) {
      console.error("Batch assign parties error:", err);
      return { success: false, error: err.message };
    }
  };

  const handleSavePartyRemark = async (remarkData) => {
    try {
      const res = await postData("/api/crm/party-remarks", remarkData);
      if (res && res.success && res.remark) {
        setCrmPartyRemarks(prev => {
          const idx = prev.findIndex(r => r.id === res.remark.id);
          let next;
          if (idx !== -1) {
            next = [...prev];
            next[idx] = res.remark;
          } else {
            next = [res.remark, ...prev];
          }
          
          return next;
        });
        logSystemActivity("CRM_PARTY_REMARK_SAVED", `Remark added by ${res.remark.authorName} on "${res.remark.partyName}" [${res.remark.category} / ${res.remark.month}]`, "Party Remark", res.remark.id);
      }
      return res;
    } catch (err) {
      console.error("Failed to save party remark:", err);
      return { success: false, error: err.message };
    }
  };

  const handleDeletePartyRemark = async (id) => {
    setCrmPartyRemarks(prev => {
      const next = prev.filter(r => r.id !== id);
      
      return next;
    });
    try {
      await fetch(`/api/crm/party-remarks/${id}`, { method: "DELETE" });
      logSystemActivity("CRM_PARTY_REMARK_DELETED", `Deleted party remark ID: ${id}`, "Party Remark", id);
    } catch (err) {
      console.error("Delete remark error:", err);
    }
  };

  // ==================== PRICE MANAGEMENT HANDLERS ====================
  const handleAddPrice = async (priceData) => {
    try {
      const res = await postData("/api/prices", priceData);
      if (res && res.success && res.price) {
        setItemPrices(prev => {
          const idx = prev.findIndex(p => p.id === res.price.id);
          if (idx !== -1) {
            const next = [...prev];
            next[idx] = res.price;
            return next;
          }
          return [res.price, ...prev];
        });
        logSystemActivity("PRICE_SAVED", `Saved price ₹${res.price.pp} for ${res.price.itemName || res.price.itemId}`, "Price Master", res.price.id);
      }
      return res;
    } catch (err) {
      console.error("Failed to save price:", err);
      return { success: false, error: err.message };
    }
  };

  const handleUpdatePrice = async (id, priceData) => {
    return handleAddPrice({ ...priceData, id });
  };

  const handleDeletePrice = async (id) => {
    setItemPrices(prev => {
      const next = prev.filter(p => p.id !== id);
      
      return next;
    });
    try {
      const res = await fetch(`/api/prices/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        logSystemActivity("PRICE_DELETED", `Deleted price entry #${id}`, "Price Master", id);
      }
      return data;
    } catch (err) {
      console.error("Failed to delete price:", err);
      return { success: false, error: err.message };
    }
  };

  const handleBatchUploadPrices = async (pricesList) => {
    try {
      const res = await postData("/api/prices/batch", { prices: pricesList });
      if (res && res.success) {
        const stateRes = await fetch("/api/state");
        const sData = await stateRes.json();
        if (Array.isArray(sData.itemPrices)) {
          setItemPrices(sData.itemPrices);
        }
        logSystemActivity("PRICES_BULK_UPLOAD", `Bulk uploaded ${res.count || pricesList.length} price master records`, "Price Master", "bulk");
      }
      return res;
    } catch (err) {
      console.error("Failed to bulk upload prices:", err);
      return { success: false, error: err.message };
    }
  };

  const handleBulkDeletePrices = async (ids, purgeAll = false) => {
    setItemPrices(prev => {
      let next = purgeAll ? [] : prev.filter(p => !ids.includes(p.id));
      
      return next;
    });
    try {
      const res = await postData("/api/prices/delete", { ids, purgeAll });
      if (res && res.success) {
        logSystemActivity("PRICES_BULK_DELETE", `Bulk deleted ${res.count || ids.length} price master records`, "Price Master", "bulk_delete");
      }
      return res;
    } catch (err) {
      console.error("Failed to bulk delete prices:", err);
      return { success: false, error: err.message };
    }
  };

  // ==================== SALES SCHEME MANAGEMENT HANDLERS ====================
  const handleAddScheme = async (schemeData) => {
    try {
      const res = await postData("/api/schemes", schemeData);
      if (res && res.success && res.scheme) {
        setSchemes(prev => {
          const idx = prev.findIndex(s => s.id === res.scheme.id);
          let next;
          if (idx !== -1) {
            next = [...prev];
            next[idx] = res.scheme;
          } else {
            next = [...prev, res.scheme];
          }
          
          return next;
        });
        logSystemActivity("CRM_SCHEME_CREATED", `Created sales scheme "${res.scheme.name}"`, "Sales Scheme", res.scheme.id);
      }
      return res;
    } catch (err) {
      console.error("Failed to create scheme:", err);
      return { success: false, error: err.message };
    }
  };

  const handleUpdateScheme = async (schemeData) => {
    try {
      const res = await fetch(`/api/schemes/${encodeURIComponent(schemeData.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(schemeData)
      });
      const data = await res.json();
      if (data && data.success && data.scheme) {
        setSchemes(prev => {
          const next = prev.map(s => s.id === data.scheme.id ? data.scheme : s);
          
          return next;
        });
        logSystemActivity("CRM_SCHEME_UPDATED", `Updated sales scheme "${data.scheme.name}"`, "Sales Scheme", data.scheme.id);
      }
      return data;
    } catch (err) {
      console.error("Failed to update scheme:", err);
      return { success: false, error: err.message };
    }
  };

  const handleDeleteScheme = async (schemeId) => {
    setSchemes(prev => {
      const next = prev.filter(s => s.id !== schemeId);
      
      return next;
    });
    try {
      const res = await fetch(`/api/schemes/${encodeURIComponent(schemeId)}`, { method: "DELETE" });
      const data = await res.json();
      if (data && data.success) {
        logSystemActivity("CRM_SCHEME_DELETED", `Deleted sales scheme ID: ${schemeId}`, "Sales Scheme", schemeId);
      }
      return data;
    } catch (err) {
      console.error("Failed to delete scheme:", err);
      return { success: false, error: err.message };
    }
  };

  const handleBulkAddSchemeItems = async (schemeId, itemsList, replaceAll = false) => {
    // Optimistic state update
    setSchemes(prev => {
      const next = prev.map(s => {
        if (s.id !== schemeId) return s;
        let existingItems = replaceAll ? [] : [...(s.items || [])];
        itemsList.forEach(newItem => {
          if (!newItem || !newItem.itemName) return;
          const clean = String(newItem.itemName).trim();
          const eIdx = existingItems.findIndex(i => (i.itemName || "").trim().toLowerCase() === clean.toLowerCase());
          if (eIdx >= 0) {
            existingItems[eIdx] = { ...existingItems[eIdx], ...newItem, itemName: clean };
          } else {
            existingItems.push({ ...newItem, itemName: clean });
          }
        });
        return { ...s, items: existingItems };
      });
      
      return next;
    });

    try {
      const res = await postData(`/api/schemes/${encodeURIComponent(schemeId)}/items`, { items: itemsList, replaceAll });
      if (res && res.success && res.scheme) {
        setSchemes(prev => {
          const next = prev.map(s => s.id === res.scheme.id ? res.scheme : s);
          
          return next;
        });
        logSystemActivity("CRM_SCHEME_ITEMS_BULK", `Added ${itemsList.length} items to scheme "${res.scheme.name}"`, "Sales Scheme", schemeId);
      }
      return res;
    } catch (err) {
      console.error("Failed to bulk add items to scheme:", err);
      return { success: false, error: err.message };
    }
  };

  const handleDeleteSchemeItem = async (schemeId, itemName) => {
    const cleanTarget = String(itemName || "").trim().toLowerCase();
    // Optimistic local state update
    setSchemes(prev => {
      const next = prev.map(s => {
        if (s.id !== schemeId) return s;
        return {
          ...s,
          items: (s.items || []).filter(i => (i.itemName || "").trim().toLowerCase() !== cleanTarget)
        };
      });
      
      return next;
    });

    try {
      const res = await fetch(`/api/schemes/${encodeURIComponent(schemeId)}/items/${encodeURIComponent(itemName)}`, { method: "DELETE" });
      const data = await res.json();
      if (data && data.success && data.scheme) {
        setSchemes(prev => {
          const next = prev.map(s => s.id === data.scheme.id ? data.scheme : s);
          
          return next;
        });
        logSystemActivity("CRM_SCHEME_ITEM_REMOVED", `Removed item "${itemName}" from scheme #${schemeId}`, "Sales Scheme", schemeId);
      }
      return data;
    } catch (err) {
      console.error("Failed to delete scheme item:", err);
      return { success: false, error: err.message };
    }
  };

  const handleBulkDeleteSchemeItems = async (schemeId, itemNames = []) => {
    const targetSet = new Set((itemNames || []).map(n => String(n || "").trim().toLowerCase()));
    // Optimistic local state update
    setSchemes(prev => {
      const next = prev.map(s => {
        if (s.id !== schemeId) return s;
        return {
          ...s,
          items: (s.items || []).filter(i => !targetSet.has((i.itemName || "").trim().toLowerCase()))
        };
      });
      
      return next;
    });

    try {
      const res = await postData(`/api/schemes/${encodeURIComponent(schemeId)}/items/delete-batch`, { itemNames });
      if (res && res.success && res.scheme) {
        setSchemes(prev => {
          const next = prev.map(s => s.id === res.scheme.id ? res.scheme : s);
          
          return next;
        });
        logSystemActivity("CRM_SCHEME_ITEMS_BULK_DELETE", `Batch removed ${itemNames.length} items from scheme #${schemeId}`, "Sales Scheme", schemeId);
      }
      return res;
    } catch (err) {
      console.error("Failed to bulk delete scheme items:", err);
      return { success: false, error: err.message };
    }
  };

  // ==================== IMS INVENTORY MANAGEMENT HANDLERS ====================
  const handleAddImsTransaction = async (txData) => {
    try {
      const res = await postData("/api/ims/transactions", txData);
      if (res && res.success) {
        setImsTransactions(prev => {
          const idx = prev.findIndex(t => t.id === res.transaction.id);
          if (idx !== -1) {
            const next = [...prev];
            next[idx] = res.transaction;
            return next;
          }
          return [res.transaction, ...prev];
        });
        logSystemActivity("IMS_STOCK_MOVEMENT", `Logged stock movement for ${txData.itemName} (${txData.stockQty > 0 ? "+" : ""}${txData.stockQty} Pcs)`, "IMS", txData.id);
        refreshImsSummary();
      }
      return res;
    } catch (err) {
      console.error("Failed to add IMS transaction:", err);
      return { success: false, error: err.message };
    }
  };

  const handleBatchUploadIms = async (transactions) => {
    try {
      const res = await postData("/api/ims/transactions/batch", { transactions });
      if (res && res.success) {
        if (Array.isArray(transactions) && transactions.length > 0) {
          setImsTransactions(prev => {
            const uploadedMap = new Map(transactions.map(t => [t.id, t]));
            const filteredPrev = prev.filter(t => !uploadedMap.has(t.id));
            return [...transactions, ...filteredPrev];
          });
        }
        logSystemActivity("IMS_BATCH_UPLOAD", `Bulk imported ${res.count || transactions.length} historical stock records (${res.missingIdCount || 0} unlinked IDs)`, "IMS", "batch");
        refreshImsSummary();
      }
      return res;
    } catch (err) {
      console.error("Failed to batch upload IMS transactions:", err);
      return { success: false, error: err.message };
    }
  };

  const handleDeleteImsTransaction = async (txId) => {
    // 1. Instant Optimistic UI Update (0ms lag)
    setImsTransactions(prev => {
      const next = prev.filter(t => t.id !== txId);
      
      return next;
    });
    try {
      const res = await fetch(`/api/ims/transactions/${txId}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        logSystemActivity("IMS_DELETE_TRANSACTION", `Deleted stock movement #${txId}`, "IMS", txId);
        refreshImsSummary();
      }
      return data;
    } catch (err) {
      console.error("Failed to delete IMS transaction:", err);
      return { success: false, error: err.message };
    }
  };

  const handleDeleteImsRange = async (startDate, endDate, ids = null, location = null) => {
    // 1. Instant Optimistic UI Update (0ms lag)
    setImsTransactions(prev => {
      let next = [...prev];
      if (Array.isArray(ids) && ids.length > 0) {
        const idSet = new Set(ids);
        next = next.filter(t => !idSet.has(t.id));
      }
      if (location && location !== "all" && (!startDate || !endDate)) {
        const locClean = location.trim().toLowerCase();
        next = next.filter(t => (t.location || "Delhi").trim().toLowerCase() !== locClean);
      }
      if (startDate && endDate) {
        next = next.filter(t => {
          const inRange = isDateInBetween(t.date, startDate, endDate);
          const inLoc = location && location !== "all" ? (t.location || "Delhi").trim().toLowerCase() === location.trim().toLowerCase() : true;
          return !(inRange && inLoc);
        });
      }
      
      return next;
    });

    try {
      const res = await postData("/api/ims/transactions/delete-range", { startDate, endDate, ids, location });
      if (res && res.success) {
        logSystemActivity("IMS_BULK_DELETE", `Bulk deleted ${res.count} IMS transactions`, "IMS", "bulk_delete");
        refreshImsSummary();
        handleRefreshMonthlySales();
      }
      return res;
    } catch (err) {
      console.error("Failed to delete IMS range:", err);
      return { success: false, error: err.message };
    }
  };

  const handleResolveMissingId = async (oldItemName, targetItemId, targetItemName) => {
    try {
      const res = await postData("/api/ims/resolve-missing-id", { oldItemName, targetItemId, targetItemName });
      if (res && res.success) {
        setImsTransactions(prev => prev.map(t => {
          if ((t.itemName || "").toLowerCase() === oldItemName.toLowerCase() || (t.isMissingId && t.itemId === targetItemId)) {
            return {
              ...t,
              itemId: targetItemId,
              itemName: targetItemName || oldItemName,
              isMissingId: false
            };
          }
          return t;
        }));
        logSystemActivity("IMS_RESOLVE_MISSING_ID", `Resolved "${oldItemName}" to Master Item #${targetItemId} (${res.resolvedCount} rows updated)`, "IMS", targetItemId);
        refreshImsSummary();
      }
      return res;
    } catch (err) {
      console.error("Failed to resolve missing ID:", err);
      return { success: false, error: err.message };
    }
  };

  const refreshImsSummary = async () => {
    try {
      const res = await fetch("/api/ims/summary");
      const data = await res.json();
      if (data && data.success && data.summary) {
        setImsSummary(data.summary);
      }
    } catch (e) {
      console.warn("Failed to refresh IMS summary:", e);
    }
  };

  const handleFetchFullImsHistory = async () => {
    return pullModuleData("imsTransactions", "all");
  };

  const addVendor = async (name, purchaserIds, location = "", phone = "", history = "") => {
    const trimmedName = name.trim();
    const existing = vendors.find(v => v.name.trim().toLowerCase() === trimmedName.toLowerCase());
    if (existing) {
      return { success: true, vendor: existing, message: `✅ Vendor "${existing.name}" is active and ready in database.` };
    }

    const allPurchaserIds = users.filter(u => u.role === "purchaser" || u.role === "purchase_manager").map(u => u.id);
    const validPurchaserIds = Array.isArray(purchaserIds) && purchaserIds.length > 0 
      ? purchaserIds 
      : ((currentUser?.role === "purchaser" || currentUser?.role === "purchase_manager") && currentUser?.id ? [currentUser.id] : allPurchaserIds);

    const newVendor = {
      id: `v-${Date.now()}`,
      name: trimmedName,
      location: location.trim(),
      phone: phone.trim(),
      history: history.trim(),
      status: "Active",
      purchaserIds: validPurchaserIds
    };
    const dbRes = await postData("/api/vendors", newVendor);
    if (dbRes && (dbRes.success || dbRes.id)) {
      setVendors(prev => [...prev, newVendor]);
      logSystemActivity("CREATE_VENDOR", `Registered vendor "${newVendor.name}" (${newVendor.location || "China"})`, "Vendor", newVendor.id, null, newVendor);
      return { success: true, vendor: newVendor, message: `✅ Vendor "${newVendor.name}" saved to database successfully!` };
    }
    return { success: false, message: dbRes?.error || "Failed to save vendor to server database." };
  };

  const updateVendor = async (updatedVendor) => {
    const oldVendor = vendors.find(v => v.id === updatedVendor.id);
    const exists = vendors.some(v => v.id !== updatedVendor.id && v.name.trim().toLowerCase() === updatedVendor.name.trim().toLowerCase());
    if (exists) {
      return { success: false, message: `Vendor "${updatedVendor.name}" already exists.` };
    }
    await postData("/api/vendors", updatedVendor);
    setVendors(prev => prev.map(v => v.id === updatedVendor.id ? updatedVendor : v));
    logSystemActivity("UPDATE_VENDOR", `Updated vendor "${updatedVendor.name}"`, "Vendor", updatedVendor.id, oldVendor, updatedVendor);
    return { success: true, message: `✅ Vendor "${updatedVendor.name}" updated in database successfully!` };
  };

  const updateCargoCompany = async (updatedCompany) => {
    const oldCompany = cargoCompanies.find(cc => cc.id === updatedCompany.id);
    const exists = cargoCompanies.some(cc => cc.id !== updatedCompany.id && cc.name.trim().toLowerCase() === updatedCompany.name.trim().toLowerCase());
    if (exists) {
      return { success: false, message: `Cargo company "${updatedCompany.name}" already exists.` };
    }
    await postData("/api/cargo-companies", updatedCompany);
    setCargoCompanies(prev => prev.map(cc => cc.id === updatedCompany.id ? updatedCompany : cc));
    logSystemActivity("UPDATE_CARGO_COMPANY", `Updated transport company "${updatedCompany.name}"`, "Cargo Carrier", updatedCompany.id, oldCompany, updatedCompany);
    return { success: true, message: `✅ Transport company "${updatedCompany.name}" updated in database successfully!` };
  };

  const removeVendor = async (vendorId) => {
    const target = vendors.find(v => v.id === vendorId);
    await deleteData(`/api/vendors/${vendorId}`);
    setVendors(prev => prev.filter(v => v.id !== vendorId));

    const updatedReqs = requests.filter(r => r.vendorId === vendorId).map(r => ({ ...r, vendorId: "" }));
    if (updatedReqs.length > 0) {
      await postData("/api/requests/batch", updatedReqs);
      setRequests(prev => prev.map(r => {
        const match = updatedReqs.find(x => x.id === r.id);
        return match ? match : r;
      }));
    }

    const targetName = target?.name || "";
    const updatedCargos = cargos.filter(c => c.vendorId === vendorId).map(c => ({
      ...c,
      vendorId: "",
      vendorName: c.vendorName || targetName || ""
    }));
    for (const c of updatedCargos) {
      await postData("/api/cargos", c);
    }
    setCargos(prev => prev.map(c => {
      const match = updatedCargos.find(x => x.id === c.id);
      return match ? match : c;
    }));

    logSystemActivity("DELETE_VENDOR", `Removed vendor "${target?.name || vendorId}"`, "Vendor", vendorId);
    return { success: true };
  };

  const handleTransferVendor = async (payload) => {
    try {
      const res = await postData("/api/vendors/transfer", payload);
      if (res && res.success) {
        const { sourceVendorId, sourcePurchaserId, targetPurchaserId, action, targetVendorId } = payload;
        
        // Optimistically update local requests
        setRequests(prev => prev.map(r => {
          const matchVendor = r.vendorId === sourceVendorId;
          const matchPurchaser = !sourcePurchaserId || sourcePurchaserId === "all" || r.purchaserId === sourcePurchaserId;
          if (matchVendor && matchPurchaser) {
            return {
              ...r,
              purchaserId: targetPurchaserId,
              vendorId: (action === "merge" && targetVendorId) ? targetVendorId : r.vendorId
            };
          }
          return r;
        }));

        // Optimistically update local cargos on merge
        if (action === "merge" && targetVendorId) {
          const targetVendor = vendors.find(v => v.id === targetVendorId);
          setCargos(prev => prev.map(c => {
            if (c.vendorId === sourceVendorId) {
              return {
                ...c,
                vendorId: targetVendorId,
                vendorName: c.vendorName || targetVendor?.name || ""
              };
            }
            return c;
          }));
        }

        // Update local vendors
        if (Array.isArray(res.vendors) && res.vendors.length > 0) {
          setVendors(res.vendors);
        } else {
          try {
            const vRes = await fetch(`/api/vendors?_t=${Date.now()}`).then(r => r.ok ? r.json() : null);
            if (Array.isArray(vRes)) setVendors(vRes);
          } catch (e) {}
        }

        // Refetch fresh requests to guarantee full database sync
        try {
          const rRes = await fetch(`/api/requests?_t=${Date.now()}`).then(r => r.ok ? r.json() : null);
          if (Array.isArray(rRes)) {
            setRequests(rRes.map(sanitizePurchasePunchFields));
          }
        } catch (e) {}

        // Refetch fresh cargos to guarantee full database sync
        try {
          const cRes = await fetch(`/api/cargos?_t=${Date.now()}`).then(r => r.ok ? r.json() : null);
          if (Array.isArray(cRes)) {
            setCargos(cRes);
          }
        } catch (e) {}

        logSystemActivity(
          "TRANSFER_VENDOR",
          res.message || `Transferred vendor across purchasers`,
          "Vendor",
          sourceVendorId
        );
        return res;
      }
      return res || { success: false, error: "Failed to transfer vendor" };
    } catch (err) {
      console.error("handleTransferVendor error:", err);
      return { success: false, error: err.message };
    }
  };

  const handleTransferAllPurchaserData = async (payload) => {
    try {
      const fullPayload = {
        ...payload,
        executedBy: {
          id: currentUser?.id || "u-admin",
          name: currentUser?.name || "Super Admin",
          role: currentUser?.role || "superadmin"
        }
      };
      const res = await postData("/api/purchasers/transfer-all", fullPayload);
      if (res && res.success) {
        if (payload.deactivateSource && payload.sourcePurchaserId) {
          setUsers(prev => prev.map(u =>
            u.id === payload.sourcePurchaserId ? { ...u, status: "inactive" } : u
          ));
        }

        // Update local vendors immediately
        if (Array.isArray(res.vendors)) {
          setVendors(res.vendors);
        }

        // Force full database sync across requests, vendors, cargos, items, and users
        const ts = Date.now();
        try {
          const [rRes, vRes, cRes, iRes, uRes] = await Promise.all([
            fetch(`/api/requests?_t=${ts}`).then(r => r.ok ? r.json() : null).catch(() => null),
            !Array.isArray(res.vendors) ? fetch(`/api/vendors?_t=${ts}`).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null),
            fetch(`/api/cargos?_t=${ts}`).then(r => r.ok ? r.json() : null).catch(() => null),
            fetch(`/api/items?_t=${ts}`).then(r => r.ok ? r.json() : null).catch(() => null),
            fetch(`/api/users?_t=${ts}`).then(r => r.ok ? r.json() : null).catch(() => null)
          ]);
          if (Array.isArray(rRes)) setRequests(rRes.map(sanitizePurchasePunchFields));
          if (Array.isArray(vRes)) setVendors(vRes);
          if (Array.isArray(cRes)) setCargos(cRes);
          if (Array.isArray(iRes)) setItems(iRes);
          if (Array.isArray(uRes)) setUsers(uRes);
        } catch (syncErr) {
          console.warn("Post-transfer sync warning:", syncErr);
        }

        logSystemActivity(
          "TRANSFER_ALL_PURCHASER_DATA",
          res.message || `Transferred all purchaser data from ${res.sourcePurchaserName} to ${res.targetPurchaserName}`,
          "User",
          payload.sourcePurchaserId
        );
        return res;
      }
      return res || { success: false, error: "Failed to transfer purchaser data." };
    } catch (err) {
      console.error("handleTransferAllPurchaserData error:", err);
      return { success: false, error: err.message };
    }
  };

  const addCargoCompany = async (name, location = "", phone = "", history = "") => {
    const trimmedName = name.trim();
    const existing = cargoCompanies.find(cc => cc.name.trim().toLowerCase() === trimmedName.toLowerCase());
    if (existing) {
      return { success: true, company: existing, message: `✅ Transport company "${existing.name}" is active and ready in database.` };
    }
    const newCompany = {
      id: `cc-${Date.now()}`,
      name: trimmedName,
      location: location.trim(),
      phone: phone.trim(),
      history: history.trim(),
      status: "Active"
    };
    const dbRes = await postData("/api/cargo-companies", newCompany);
    if (dbRes && (dbRes.success || dbRes.id)) {
      setCargoCompanies(prev => [...prev, newCompany]);
      logSystemActivity("CREATE_CARGO_COMPANY", `Registered transport company "${newCompany.name}"`, "Cargo Carrier", newCompany.id, null, newCompany);
      return { success: true, company: newCompany, message: `✅ Transport company "${newCompany.name}" saved to database successfully!` };
    }
    return { success: false, message: dbRes?.error || "Failed to save transport company to server database." };
  };

  const removeCargoCompany = async (companyId) => {
    const target = cargoCompanies.find(cc => cc.id === companyId);
    await deleteData(`/api/cargo-companies/${companyId}`);
    setCargoCompanies(prev => prev.filter(cc => cc.id !== companyId));

    const updatedCargos = cargos.filter(c => c.cargoCompanyId === companyId).map(c => ({ ...c, cargoCompanyId: "" }));
    for (const c of updatedCargos) {
      await postData("/api/cargos", c);
    }
    setCargos(prev => prev.map(c => {
      const match = updatedCargos.find(x => x.id === c.id);
      return match ? match : c;
    }));

    logSystemActivity("DELETE_CARGO_COMPANY", `Removed transport company "${target?.name || companyId}"`, "Cargo Carrier", companyId);
    return { success: true };
  };

  const addItem = async (newItem) => {
    const oldItem = items.find(i => i.id === newItem.id);
    const res = await postData("/api/items", newItem);
    if (res && res.success) {
      setItems(prev => {
        const idx = prev.findIndex(i => i.id === newItem.id);
        if (idx !== -1) {
          const updated = [...prev];
          updated[idx] = newItem;
          return updated;
        }
        return [...prev, newItem];
      });

      // Update local storage cache
      try {
        const saved = localStorage.getItem("makpower_app_state_cache");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && Array.isArray(parsed.items)) {
            const idx = parsed.items.findIndex(i => i.id === newItem.id);
            if (idx !== -1) {
              parsed.items[idx] = newItem;
            } else {
              parsed.items.push(newItem);
            }
            localStorage.setItem("makpower_app_state_cache", JSON.stringify(parsed));
          }
        }
      } catch (e) {}

      logSystemActivity(oldItem ? "UPDATE_ITEM" : "CREATE_ITEM", `${oldItem ? "Updated" : "Added"} item "${newItem.name}" (${newItem.category}) in Master Catalog`, "Master Item", newItem.id, oldItem, newItem);
      return { ...res, item: newItem, message: `✅ Item "${newItem.name}" saved to database catalog successfully!` };
    }
    return res;
  };

  const bulkAddItems = async (itemList) => {
    const res = await postData("/api/items/bulk", { items: itemList });
    if (res && res.success) {
      setItems(prev => {
        const map = new Map(prev.map(i => [i.id, i]));
        itemList.forEach(i => map.set(i.id, i));
        return Array.from(map.values());
      });
    }
    return res;
  };

  const deleteItems = async (itemIds) => {
    const res = await postData("/api/items/delete", { ids: itemIds });
    if (res && res.success) {
      setItems(prev => prev.filter(i => !itemIds.includes(i.id)));
    }
    return res;
  };

  const updateItem = async (itemObj) => {
    const existing = items.find(i => i.id === itemObj.id);
    const res = await postData("/api/items/update", itemObj);
    if (res && res.success) {
      setItems(prev => prev.map(i => i.id === itemObj.id ? { ...i, ...itemObj } : i));
      if (existing && existing.name !== itemObj.name) {
        const oldName = existing.name;
        const newName = itemObj.name;
        setRequests(prev => prev.map(r => (r.model === oldName || r.model === itemObj.id) ? { ...r, model: newName } : r));
        setCrmSalesOrders(prev => prev.map(o => (o.itemModel === oldName || o.itemModel === itemObj.id) ? { ...o, itemModel: newName } : o));
        setCrmDispatches(prev => prev.map(d => (d.itemModel === oldName || d.itemModel === itemObj.id) ? { ...d, itemModel: newName } : d));
        setImsTransactions(prev => prev.map(t => (t.itemName === oldName || t.itemId === itemObj.id) ? { ...t, itemName: newName } : t));
        setItemPrices(prev => prev.map(p => (p.itemName === oldName || p.itemId === itemObj.id) ? { ...p, itemName: newName } : p));
      }
    }
    return res;
  };

  const updateItemPhoto = async (itemId, newPhotoUrl, authorName) => {
    const updatedBy = authorName || currentUser?.name || "Purchaser";
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setDate(sixMonthsAgo.getDate() - 180);

    const existingItem = items.find(i => i.id === itemId);
    if (!existingItem) return { success: false, error: "Item not found" };

    const oldPhoto = existingItem.photo;
    let photoHistory = Array.isArray(existingItem.photoHistory) ? [...existingItem.photoHistory] : [];
    if (oldPhoto && oldPhoto !== newPhotoUrl) {
      photoHistory.unshift({
        id: `ph-${Date.now()}`,
        photoUrl: oldPhoto,
        updatedBy: updatedBy,
        updatedAt: new Date().toISOString()
      });
    }

    const prunedHistory = photoHistory.filter(h => new Date(h.updatedAt || h.timestamp || Date.now()) >= sixMonthsAgo);

    const res = await postData("/api/items/update-photo", { itemId, photoUrl: newPhotoUrl, updatedBy });
    setItems(prev => prev.map(i => i.id === itemId ? { ...i, photo: newPhotoUrl, photoHistory: prunedHistory } : i));
    return res || { success: true };
  };

  const mergeItems = async (sourceIds, targetId, targetName, sourceNames, isNewTarget) => {
    const sIdsList = Array.isArray(sourceIds) ? sourceIds : [sourceIds].filter(Boolean);
    const sNamesList = Array.isArray(sourceNames) ? sourceNames : [sourceNames].filter(Boolean);

    const res = await postData("/api/items/merge", {
      sourceIds: sIdsList,
      sourceNames: sNamesList,
      sourceId: sIdsList[0] || "",
      sourceName: sNamesList[0] || "",
      targetId,
      targetName,
      isNewTarget
    });
    if (res && res.success) {
      const mergedNames = res.sourceItemNames || sNamesList;
      const mergedIds = res.sourceItemIds || sIdsList;
      const actualTargetName = res.targetItemName || targetName;
      const targetItem = res.targetItem;

      // Update items state
      setItems(prev => {
        let updated = prev.filter(i => {
          if (mergedIds.includes(i.id)) return false;
          if (mergedNames.some(sn => sn && sn.toLowerCase() === i.name.toLowerCase()) && i.id !== targetItem?.id) return false;
          return true;
        });
        if (targetItem) {
          const exists = updated.some(i => i.id === targetItem.id);
          if (exists) {
            updated = updated.map(i => i.id === targetItem.id ? { ...i, ...targetItem } : i);
          } else {
            updated = [targetItem, ...updated];
          }
        }
        return updated;
      });

      // Update requests (purchase orders) state
      if (actualTargetName && (mergedNames.length > 0 || mergedIds.length > 0)) {
        setRequests(prev => prev.map(r => {
          if (mergedNames.includes(r.model) || mergedIds.includes(r.model)) {
            return { ...r, model: actualTargetName };
          }
          return r;
        }));

        // Update CRM sales orders
        setCrmSalesOrders(prev => prev.map(o => {
          if (mergedNames.includes(o.itemModel) || mergedIds.includes(o.itemModel)) {
            return { ...o, itemModel: actualTargetName };
          }
          return o;
        }));

        // Update CRM dispatches
        setCrmDispatches(prev => prev.map(d => {
          if (mergedNames.includes(d.itemModel) || mergedIds.includes(d.itemModel)) {
            return { ...d, itemModel: actualTargetName };
          }
          return d;
        }));

        // Update IMS transactions
        setImsTransactions(prev => prev.map(t => {
          if (mergedNames.includes(t.itemName) || mergedIds.includes(t.itemId) || mergedIds.includes(t.itemName)) {
            return { ...t, itemName: actualTargetName, ...(targetItem ? { itemId: targetItem.id } : {}) };
          }
          return t;
        }));

        // Update item prices
        setItemPrices(prev => prev.map(p => {
          if (mergedNames.includes(p.itemName) || mergedIds.includes(p.itemId) || mergedIds.includes(p.itemName)) {
            return { ...p, itemName: actualTargetName, ...(targetItem ? { itemId: targetItem.id } : {}) };
          }
          return p;
        }));
      }
    }
    return res;
  };

  const purgeAllData = async (purgeItems = true) => {
    const res = await postData("/api/data/purge", { purgeItems });
    if (res && res.success) {
      setRequests([]);
      setCargos([]);
      setVendors([]);
      setCargoCompanies([]);
      if (purgeItems) setItems([]);
    }
    return res;
  };

  const exportBackupData = () => {
    return JSON.stringify({ users, vendors, requests, cargos, cargoCompanies });
  };

  const importBackupData = async (dataObj) => {
    await postData("/api/backup/import", dataObj);
    if (dataObj.users) setUsers(dataObj.users);
    if (dataObj.vendors) setVendors(dataObj.vendors);
    if (dataObj.requests) setRequests(dataObj.requests);
    if (dataObj.cargos) setCargos(dataObj.cargos);
    if (dataObj.cargoCompanies) setCargoCompanies(dataObj.cargoCompanies);
  };

  return (
    <div className="app-container">
      {/* RED ALERT UPDATE BANNER (STAYS STICKY AT VERY TOP OF APP) */}
      {showUpdateBanner && (
        <div 
          style={{
            position: "sticky",
            top: 0,
            zIndex: 999999,
            background: "linear-gradient(90deg, #b91c1c, #ef4444, #dc2626)",
            color: "#ffffff",
            padding: "10px 18px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "14px",
            boxShadow: "0 4px 20px rgba(220, 38, 38, 0.5)",
            fontSize: "0.92rem",
            fontWeight: 700,
            textAlign: "center",
            flexWrap: "wrap"
          }}
        >
          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <RefreshCw size={18} className="spin" />
            <span>⚡ New webapp updates available!</span>
          </div>
          <button
            onClick={handleHardCacheRefresh}
            style={{
              background: "#ffffff",
              color: "#dc2626",
              border: "none",
              padding: "7px 18px",
              borderRadius: "6px",
              fontWeight: 800,
              fontSize: "0.85rem",
              cursor: "pointer",
              boxShadow: "0 2px 10px rgba(0,0,0,0.25)",
              transition: "all 0.2s ease"
            }}
          >
            Click here to refresh for latest updates (Ctrl+Shift+R)
          </button>
        </div>
      )}

      <header className="app-header">
        <div className="header-inner">
          <div className="logo-area" onClick={handleGoHome} style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ 
              fontWeight: 900, 
              fontSize: "1.8rem", 
              fontFamily: "var(--font-heading)", 
              background: "linear-gradient(135deg, #38bdf8 0%, #818cf8 100%)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              filter: "drop-shadow(0 0 10px rgba(56, 189, 248, 0.5))",
              lineHeight: 1
            }}>
              D
            </span>
            <div style={{ display: "flex", flexDirection: "column", lineHeight: 1 }}>
              <span style={{ fontWeight: 900, fontSize: "1.1rem", letterSpacing: "0.04em", color: "#fff" }}>DEMO</span>
              <span style={{ fontWeight: 800, fontSize: "0.72rem", letterSpacing: "0.18em", color: "#38bdf8" }}>PORTAL</span>
            </div>
          </div>

          {/* Desktop Navigation Links */}
          <div className="nav-links" style={{ display: "flex", alignItems: "center", gap: "22px" }}>
            {currentUser && isReturnSystemAccount(currentUser) && (
              <>
                <button
                  onClick={() => {
                    setReturnEditBatchId(null);
                    setActiveView("returns");
                  }}
                  className={`nav-tab-item ${activeView === "returns" ? "active" : ""}`}
                  style={{ color: "#f59e0b", fontWeight: 700 }}
                >
                  {currentUser.role === "rejection_dept" ? "Rejection Store" : "Return Department"}
                </button>
                {currentUser.role !== "rejection_dept" && (
                  <>
                    <button
                      onClick={() => {
                        setReturnEditBatchId(null);
                        setActiveView("returns-new");
                      }}
                      className={`nav-tab-item ${activeView === "returns-new" ? "active" : ""}`}
                      style={{ color: "#38bdf8", fontWeight: 700 }}
                    >
                      Create New
                    </button>
                    <button
                      onClick={() => {
                        setReturnEditBatchId(null);
                        setActiveView("returns-drafts");
                      }}
                      className={`nav-tab-item ${activeView === "returns-drafts" ? "active" : ""}`}
                      style={{ color: "#fbbf24", fontWeight: 700 }}
                    >
                      Drafts
                    </button>
                    <button
                      onClick={() => {
                        setReturnEditBatchId(null);
                        setActiveView("returns-names");
                      }}
                      className={`nav-tab-item ${activeView === "returns-names" ? "active" : ""}`}
                      style={{ color: "#a78bfa", fontWeight: 700 }}
                    >
                      Names &amp; Aliases
                    </button>
                  </>
                )}
              </>
            )}

            {currentUser && !isReturnSystemAccount(currentUser) && (
              <>
                {!["crm", "asm", "tsm", "rsm"].includes(currentUser.role) && (
                  <button 
                    onClick={handleGoHome} 
                    className={`nav-tab-item ${activeView === "home" ? "active" : ""}`}
                  >
                    Home
                  </button>
                )}

                {currentUser.role === "superadmin" && (
                  <button 
                    onClick={() => setActiveView("admin")} 
                    className={`nav-tab-item ${activeView === "admin" ? "active" : ""}`}
                  >
                    Admin
                  </button>
                )}

                {(currentUser.role === "owner" || currentUser.designation?.toLowerCase() === "owner" || currentUser.role === "superadmin") && (
                  <button 
                    onClick={() => setActiveView("owner")} 
                    className={`nav-tab-item ${activeView === "owner" ? "active" : ""}`}
                  >
                    Executive Owner
                  </button>
                )}

                {(currentUser.role === "crm" || currentUser.role === "asm" || currentUser.role === "tsm" || currentUser.role === "rsm" || currentUser.role === "superadmin" || currentUser.role === "owner") && (
                  <button 
                    onClick={() => setActiveView("crm")} 
                    className={`nav-tab-item ${activeView === "crm" ? "active" : ""}`}
                  >
                    Dashboard
                  </button>
                )}

                {currentUser?.role === "superadmin" && (
                  <button 
                    onClick={() => setActiveView("ims")} 
                    className={`nav-tab-item ${activeView === "ims" ? "active" : ""}`}
                    style={{ color: "#38bdf8", fontWeight: 700 }}
                  >
                    IMS Stock Ledger
                  </button>
                )}

                {currentUser?.role === "superadmin" && (
                  <button 
                    onClick={() => setActiveView("dashboard")} 
                    className={`nav-tab-item ${activeView === "dashboard" ? "active" : ""}`}
                    style={{ color: "#10b981", fontWeight: 700 }}
                  >
                    Purchases Workboard
                  </button>
                )}

                {currentUser?.role === "superadmin" && (
                  <button 
                    onClick={() => setActiveView("returns")} 
                    className={`nav-tab-item ${activeView === "returns" ? "active" : ""}`}
                    style={{ color: "#f59e0b", fontWeight: 700 }}
                  >
                    Return &amp; Rejection
                  </button>
                )}
                
                {currentUser.role !== "superadmin" && !["crm", "asm", "tsm", "rsm"].includes(currentUser.role) && (
                  <button 
                    onClick={() => {
                      if (currentUser.role === "nitin") setActiveView("nitin");
                      else if (currentUser.role === "rahul") setActiveView("rahul");
                      else if (currentUser.role === "coordinator") setActiveView("coordinator");
                      else setActiveView("dashboard");
                    }} 
                    className={`nav-tab-item ${["dashboard", "nitin", "rahul", "coordinator"].includes(activeView) ? "active" : ""}`}
                  >
                    Workboard
                  </button>
                )}
              </>
            )}

            {(!currentUser || (!["crm", "asm", "tsm", "rsm"].includes(currentUser.role) && !isReturnSystemAccount(currentUser))) && (
              <button 
                onClick={() => setActiveView("requester")} 
                className={`nav-tab-item ${activeView === "requester" ? "active" : ""}`}
              >
                Requester Portal
              </button>
            )}

            {currentUser && currentUser.role !== "superadmin" && !["crm", "asm", "tsm", "rsm"].includes(currentUser.role) && !isReturnSystemAccount(currentUser) && (
              <button 
                onClick={() => setActiveView("itemcatalog")} 
                className={`nav-tab-item ${activeView === "itemcatalog" ? "active" : ""}`}
              >
                Item Catalog
              </button>
            )}
          </div>

          {/* Right Side Controls (Theme Toggle, Bell, Profile, Logout, Mobile Menu Toggle) */}
          <div className="header-controls-right" style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "10px" }}>
            
            {/* Universal Header Save Status Indicator ("very beautiful") */}
            <div
              className={`save-status-pill ${isSaving ? "saving" : saveStatus === "error" ? "error" : lastSavedTime ? "saved" : "idle"}`}
              title={
                isSaving
                  ? "Changes are currently saving to database... Click to view details."
                  : saveStatus === "error"
                  ? `Save Note: ${saveError || "Temporary sync delay"}. Click to inspect or dismiss.`
                  : lastSavedTime
                  ? `All changes saved to database at ${lastSavedTime}. Click to view details.`
                  : "Database ready & synchronized"
              }
              onClick={() => {
                setShowSavingAlert(true);
              }}
              style={{
                cursor: "pointer"
              }}
            >
              {isSaving ? (
                <>
                  <RefreshCw size={12} style={{ animation: "spin 0.8s linear infinite" }} />
                  <span className="save-status-long-text">Saving... please wait</span>
                  <span className="save-status-short-text">Saving...</span>
                </>
              ) : saveStatus === "error" ? (
                <>
                  <ShieldAlert size={12} />
                  <span className="save-status-long-text">Save Issue</span>
                  <span className="save-status-short-text">Error</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={12} />
                  <span className="save-status-long-text">
                    {lastSavedTime ? `Saved • ${lastSavedTime}` : "All saved"}
                  </span>
                  <span className="save-status-short-text">
                    {lastSavedTime ? lastSavedTime : "Saved"}
                  </span>
                </>
              )}
            </div>

            {/* Global Universal Refresh Data Button */}
            {!isReturnSystemAccount(currentUser) && (
            <button
              type="button"
              onClick={handleRefreshAllData}
              disabled={isRefreshingData}
              className="btn btn-sm btn-refresh-data"
              title="Refresh entire data from server without reloading page"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "4px 11px",
                borderRadius: "8px",
                fontSize: "0.78rem",
                fontWeight: 700,
                background: refreshSuccessMsg
                  ? "rgba(16, 185, 129, 0.15)"
                  : theme === "dark" ? "rgba(14, 165, 233, 0.12)" : "rgba(2, 132, 199, 0.08)",
                border: refreshSuccessMsg
                  ? "1px solid #10b981"
                  : "1px solid rgba(14, 165, 233, 0.35)",
                color: refreshSuccessMsg
                  ? "#10b981"
                  : theme === "dark" ? "#38bdf8" : "#0284c7",
                cursor: isRefreshingData ? "wait" : "pointer",
                transition: "all 0.2s ease",
                whiteSpace: "nowrap"
              }}
            >
              <RefreshCw 
                size={13} 
                style={{
                  transition: "transform 0.4s ease",
                  animation: isRefreshingData ? "spin 0.8s linear infinite" : "none"
                }} 
              />
              <span>{isRefreshingData ? "Refreshing..." : (refreshSuccessMsg || "Refresh Data")}</span>
            </button>
            )}
            
            {/* Mode Switcher Toggle Pill */}
            <div 
              onClick={toggleTheme} 
              title={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
              style={{ display: "flex", alignItems: "center", gap: "6px", cursor: "pointer", background: theme === "light" ? "rgba(0, 0, 0, 0.06)" : "rgba(255, 255, 255, 0.08)", padding: "3px 6px", borderRadius: "99px" }}
            >
              <div style={{ width: "32px", height: "18px", borderRadius: "99px", background: theme === "dark" ? "#0284c7" : "#cbd5e1", position: "relative", transition: "all 0.2s ease" }}>
                <div style={{ width: "14px", height: "14px", borderRadius: "50%", background: "#fff", position: "absolute", top: "2px", left: theme === "dark" ? "16px" : "2px", transition: "all 0.2s ease", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  {theme === "dark" ? <Moon size={9} style={{ color: "#0284c7" }} /> : <Sun size={9} style={{ color: "#f59e0b" }} />}
                </div>
              </div>
            </div>

            {/* Notification Bell with Badge */}
            <div style={{ position: "relative" }}>
              <div 
                onClick={() => setShowNotificationDropdown(prev => !prev)}
                style={{ position: "relative", cursor: "pointer", color: "var(--text-main)", display: "flex", alignItems: "center", padding: "4px" }}
                title="Notifications"
              >
                <Bell size={18} />
                {unreadNotificationsCount > 0 && (
                  <span style={{ 
                    position: "absolute", 
                    top: "-3px", 
                    right: "-6px", 
                    minWidth: "16px", 
                    height: "16px", 
                    borderRadius: "8px", 
                    background: "#ef4444", 
                    color: "#fff", 
                    fontSize: "0.62rem", 
                    fontWeight: 800, 
                    display: "flex", 
                    alignItems: "center", 
                    justifyContent: "center", 
                    padding: "0 4px", 
                    boxShadow: "0 0 6px rgba(239, 68, 68, 0.6)" 
                  }}>
                    {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                  </span>
                )}
              </div>

              {showNotificationDropdown && (
                <div 
                  className="glass-panel card-fade-in"
                  style={{
                    position: "absolute",
                    top: "32px",
                    right: "-10px",
                    width: "340px",
                    maxHeight: "min(520px, 80vh)",
                    overflowY: "auto",
                    scrollbarWidth: "thin",
                    zIndex: 1200,
                    padding: "14px",
                    background: "var(--bg-card, #1e293b)",
                    border: "1px solid var(--border-glass)",
                    borderRadius: "14px",
                    boxShadow: "0 10px 30px rgba(0,0,0,0.5)"
                  }}
                  onClick={e => e.stopPropagation()}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", borderBottom: "1px solid var(--border-glass)", paddingBottom: "8px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <span style={{ fontWeight: 800, fontSize: "0.85rem", color: "var(--text-main)" }}>Notifications</span>
                      {unreadNotificationsCount > 0 && (
                        <span className="badge badge-primary" style={{ fontSize: "0.7rem", padding: "1px 6px" }}>{unreadNotificationsCount} new</span>
                      )}
                    </div>
                    {unreadNotificationsCount > 0 && (
                      <button
                        onClick={() => {
                          const allIds = userNotifications.map(n => n.id);
                          markNotificationsAsRead(allIds);
                        }}
                        style={{ background: "none", border: "none", color: "#38bdf8", fontSize: "0.74rem", cursor: "pointer", fontWeight: 600 }}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  {userNotifications.length === 0 ? (
                    <div style={{ padding: "24px 10px", textAlign: "center", color: "var(--text-muted)", fontSize: "0.82rem" }}>
                      <Bell size={24} style={{ marginBottom: "6px", opacity: 0.4 }} />
                      <div>No new notifications</div>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      {userNotifications.map(n => (
                        <div 
                          key={n.id}
                          onClick={() => {
                            if (!n.read) {
                              markNotificationsAsRead(n.id);
                            }
                            if (n.targetCargoId) {
                              setDirectTargetCargoId(n.targetCargoId);
                            }
                            if ((n.targetView === "rahul" || n.targetView === "nitin") && n.targetStage) {
                              const prefix = n.targetView === "nitin" ? "makpower_nitin_" : "makpower_rahul_";
                              const eventName = n.targetView === "nitin" ? "makpower_nitin_navigate" : "makpower_rahul_navigate";
                              try { localStorage.setItem(`${prefix}stage_filter`, n.targetStage); } catch(e) {}
                              window.dispatchEvent(new CustomEvent(eventName, { 
                                detail: { stage: n.targetStage, quickStatus: n.targetQuickStatus || "all", step: n.targetStep || "step1" } 
                              }));
                            }
                            setActiveView(n.targetView || "dashboard");
                            setShowNotificationDropdown(false);
                          }}
                          style={{
                            padding: "8px 10px",
                            borderRadius: "8px",
                            background: n.read 
                              ? "transparent" 
                              : n.type === "order_cancelled" 
                                ? "rgba(239, 68, 68, 0.08)" 
                                : (n.type === "vendor_assigned" || n.type === "ledger_updated")
                                  ? "rgba(16, 185, 129, 0.08)" 
                                  : "rgba(56, 189, 248, 0.08)",
                            border: n.read 
                              ? "1px solid rgba(255,255,255,0.06)" 
                              : n.type === "order_cancelled" 
                                ? "1px solid rgba(239, 68, 68, 0.3)" 
                                : (n.type === "vendor_assigned" || n.type === "ledger_updated")
                                  ? "1px solid rgba(16, 185, 129, 0.3)" 
                                  : "1px solid rgba(56, 189, 248, 0.25)",
                            cursor: "pointer",
                            display: "flex",
                            flexDirection: "column",
                            gap: "3px"
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              {!n.read && (
                                <span style={{ 
                                  width: "6px", 
                                  height: "6px", 
                                  borderRadius: "50%", 
                                  background: n.type === "order_cancelled" ? "#ef4444" : (n.type === "vendor_assigned" || n.type === "ledger_updated" ? "#10b981" : "#38bdf8"), 
                                  flexShrink: 0 
                                }} />
                              )}
                              <span style={{ 
                                fontSize: "0.78rem", 
                                fontWeight: 700, 
                                color: n.type === "order_cancelled" 
                                  ? "#f87171" 
                                  : (n.type === "vendor_assigned" || n.type === "ledger_updated")
                                    ? "#34d399" 
                                    : "var(--primary)" 
                              }}>
                                {n.title}
                              </span>
                            </div>
                            <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", whiteSpace: "nowrap", marginLeft: "6px" }}>{n.time}</span>
                          </div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-main)", lineHeight: 1.3 }}>{n.description}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* User Avatar Badge */}
            {currentUser ? (
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                <div 
                  onClick={() => setShowProfileModal(true)}
                  title={`${currentUser.name} - Click to view profile`}
                  style={{ width: "28px", height: "28px", minWidth: "28px", borderRadius: "50%", background: "linear-gradient(135deg, #6366f1, #8b5cf6)", color: "#fff", fontWeight: 800, fontSize: "0.75rem", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 8px rgba(99, 102, 241, 0.4)", cursor: "pointer" }}
                >
                  {currentUser.name ? currentUser.name.slice(0, 2).toUpperCase() : "AP"}
                </div>
                <div 
                  className="desktop-user-badge-text" 
                  onClick={() => setShowProfileModal(true)}
                  title="Click to view & edit profile"
                  style={{ display: "flex", flexDirection: "column", lineHeight: 1.1, cursor: "pointer" }}
                >
                  <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-main)", whiteSpace: "nowrap" }}>
                    {currentUser.role === "superadmin" ? "Admin" : currentUser.name}
                  </span>
                  <span style={{ fontSize: "0.64rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                    ({currentUser.role === "rahul" ? "Accts" : currentUser.role === "nitin" ? "PACKING" : currentUser.role === "return_dept" ? "Return Department" : currentUser.role === "rejection_dept" ? "Rejection Store" : (currentUser.role?.toUpperCase() || "STAFF")})
                  </span>
                </div>
                <button 
                  onClick={() => setShowProfileModal(true)} 
                  className="btn btn-sm btn-secondary desktop-user-profile-btn" 
                  style={{ 
                    borderRadius: "8px", 
                    padding: "3px 8px", 
                    fontSize: "0.72rem", 
                    fontWeight: 600,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    border: "1px solid var(--border-glass, rgba(255, 255, 255, 0.18))",
                    flexShrink: 0
                  }}
                  title="View & Edit your profile / phone number"
                >
                  <User size={11} style={{ color: "var(--primary, #38bdf8)" }} />
                  <span>Profile</span>
                </button>
                <button 
                  onClick={() => {
                    setIsWeakPasswordPrompt(false);
                    setShowPasswordModal(true);
                  }} 
                  className="btn btn-sm btn-secondary desktop-user-password-btn" 
                  style={{ 
                    borderRadius: "8px", 
                    padding: "3px 7px", 
                    fontSize: "0.72rem", 
                    fontWeight: 600,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    border: "1px solid var(--border-glass, rgba(255, 255, 255, 0.18))",
                    flexShrink: 0
                  }}
                  title="Change your account password"
                >
                  <Key size={11} style={{ color: "var(--primary, #38bdf8)" }} />
                  <span>Password</span>
                </button>
                <button 
                  onClick={handleLogout} 
                  className="btn btn-sm btn-danger desktop-user-logout-btn" 
                  style={{ 
                    borderRadius: "8px", 
                    padding: "3px 8px", 
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    flexShrink: 0,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "3px"
                  }}
                >
                  <LogOut size={11} />
                  <span>Logout</span>
                </button>
              </div>
            ) : (
              activeView !== "login" && (
                <button onClick={() => setActiveView("login")} className="btn btn-sm btn-primary">
                  Staff Login
                </button>
              )
            )}

            {/* Mobile hamburger menu toggle */}
            <button 
              className="mobile-menu-toggle btn btn-sm btn-secondary" 
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>

      {/* ==================== ANIMATED MOBILE NAVIGATION DRAWER ==================== */}
      {mobileMenuOpen && (
        <div className="mobile-drawer-backdrop" onClick={() => setMobileMenuOpen(false)}>
          <div className="mobile-drawer-panel" onClick={e => e.stopPropagation()}>
            
            {/* Drawer Header */}
            <div className="mobile-drawer-header">
              <div className="logo-area" style={{ fontSize: "1.15rem" }} onClick={() => { handleGoHome(); setMobileMenuOpen(false); }}>
                <Package size={22} strokeWidth={2.5} />
                <span>DEMO</span>
              </div>
              <button 
                className="mobile-drawer-close" 
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
              >
                <X size={20} />
              </button>
            </div>

            {/* User Profile Info Card */}
            {currentUser && (
              <div 
                className="mobile-user-card" 
                onClick={() => { setShowProfileModal(true); setMobileMenuOpen(false); }}
                style={{ cursor: "pointer" }}
                title="Click to view & edit your profile"
              >
                <span 
                  className="user-role-dot" 
                  style={{ background: currentUser.role === "superadmin" ? "#f59e0b" : currentUser.role === "nitin" ? "#ec4899" : currentUser.role === "rahul" ? "#10b981" : currentUser.role === "crm" ? "#6366f1" : currentUser.role === "rsm" ? "#8b5cf6" : "#38bdf8" }}
                ></span>
                <div className="mobile-user-details">
                  <span className="mobile-user-name">{currentUser.name}</span>
                  <span className="mobile-user-role">
                    {currentUser.role === "superadmin" ? "Super Admin" : currentUser.role === "crm" ? "CRM Executive" : currentUser.role === "asm" ? "Area Sales Manager" : currentUser.role === "tsm" ? "Territory Sales Manager" : currentUser.role === "rsm" ? "Regional Sales Manager" : currentUser.role === "nitin" ? "Packing" : currentUser.role === "rahul" ? "Accts" : (currentUser.designation || "Purchaser")}
                  </span>
                </div>
              </div>
            )}

            {/* Mobile Nav Links List */}
            {/* Mobile Save Status Indicator */}
            <div style={{ padding: "0 16px 8px 16px" }}>
              <div
                className={`save-status-pill ${isSaving ? "saving" : saveStatus === "error" ? "error" : lastSavedTime ? "saved" : "idle"}`}
                onClick={() => {
                  setShowSavingAlert(true);
                  setMobileMenuOpen(false);
                }}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "7px 12px",
                  borderRadius: "8px",
                  cursor: "pointer"
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  {isSaving ? (
                    <RefreshCw size={13} style={{ animation: "spin 0.8s linear infinite" }} />
                  ) : saveStatus === "error" ? (
                    <ShieldAlert size={13} style={{ color: "#ef4444" }} />
                  ) : (
                    <CheckCircle2 size={13} />
                  )}
                  <span>
                    {isSaving 
                      ? "Saving to database..." 
                      : saveStatus === "error"
                      ? "Save Issue (Click to View)"
                      : "All Changes Saved"}
                  </span>
                </span>
                <span style={{ fontSize: "0.72rem", opacity: 0.85 }}>
                  {lastSavedTime || "Database Ready"}
                </span>
              </div>
            </div>

            {/* Mobile Refresh Data Action */}
            {!isReturnSystemAccount(currentUser) && (
            <div style={{ padding: "0 16px 10px 16px" }}>
              <button
                type="button"
                onClick={() => {
                  handleRefreshAllData();
                  setMobileMenuOpen(false);
                }}
                disabled={isRefreshingData}
                className="btn btn-sm btn-refresh-data"
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  fontWeight: 700,
                  fontSize: "0.82rem",
                  background: refreshSuccessMsg ? "rgba(16, 185, 129, 0.15)" : "rgba(14, 165, 233, 0.12)",
                  border: refreshSuccessMsg ? "1px solid #10b981" : "1px solid rgba(14, 165, 233, 0.35)",
                  color: refreshSuccessMsg ? "#10b981" : "#38bdf8"
                }}
              >
                <RefreshCw size={14} style={{ animation: isRefreshingData ? "spin 0.8s linear infinite" : "none" }} />
                <span>{isRefreshingData ? "Refreshing Data..." : (refreshSuccessMsg || "Refresh Whole Data")}</span>
              </button>
            </div>
            )}

            <div className="mobile-nav-list">
              {currentUser && isReturnSystemAccount(currentUser) && (
                <>
                  <button
                    onClick={() => { setReturnEditBatchId(null); setActiveView("returns"); setMobileMenuOpen(false); }}
                    className={`mobile-nav-item ${activeView === "returns" ? "active" : ""}`}
                  >
                    <RefreshCw size={18} /> <span>{currentUser.role === "rejection_dept" ? "Rejection Store" : "Return Department"}</span>
                  </button>
                  {currentUser.role !== "rejection_dept" && (
                    <>
                      <button
                        onClick={() => { setReturnEditBatchId(null); setActiveView("returns-new"); setMobileMenuOpen(false); }}
                        className={`mobile-nav-item ${activeView === "returns-new" ? "active" : ""}`}
                      >
                        <Package size={18} /> <span>Create New</span>
                      </button>
                      <button
                        onClick={() => { setReturnEditBatchId(null); setActiveView("returns-drafts"); setMobileMenuOpen(false); }}
                        className={`mobile-nav-item ${activeView === "returns-drafts" ? "active" : ""}`}
                      >
                        <FileText size={18} /> <span>Drafts</span>
                      </button>
                      <button
                        onClick={() => { setReturnEditBatchId(null); setActiveView("returns-names"); setMobileMenuOpen(false); }}
                        className={`mobile-nav-item ${activeView === "returns-names" ? "active" : ""}`}
                      >
                        <Layers size={18} /> <span>Names &amp; Aliases</span>
                      </button>
                    </>
                  )}
                </>
              )}

              {currentUser && !isReturnSystemAccount(currentUser) && (
                <>
                  {!["crm", "asm", "tsm", "rsm"].includes(currentUser.role) && (
                    <button 
                      onClick={() => { handleGoHome(); setMobileMenuOpen(false); }} 
                      className={`mobile-nav-item ${activeView === "home" ? "active" : ""}`}
                    >
                      <Home size={18} /> <span>Home</span>
                    </button>
                  )}

                  {currentUser.role === "superadmin" && (
                    <button 
                      onClick={() => { setActiveView("admin"); setMobileMenuOpen(false); }} 
                      className={`mobile-nav-item ${activeView === "admin" ? "active" : ""}`}
                    >
                      <Settings size={18} /> <span>Admin Console</span>
                    </button>
                  )}

                  {(currentUser.role === "crm" || currentUser.role === "asm" || currentUser.role === "tsm" || currentUser.role === "rsm" || currentUser.role === "superadmin" || currentUser.role === "owner") && (
                    <button 
                      onClick={() => { setActiveView("crm"); setMobileMenuOpen(false); }} 
                      className={`mobile-nav-item ${activeView === "crm" ? "active" : ""}`}
                    >
                      <Briefcase size={18} /> <span>Dashboard</span>
                    </button>
                  )}

                  {currentUser?.role === "superadmin" && (
                    <button 
                      onClick={() => { setActiveView("ims"); setMobileMenuOpen(false); }} 
                      className={`mobile-nav-item ${activeView === "ims" ? "active" : ""}`}
                    >
                      <Layers size={18} /> <span>IMS Stock Ledger</span>
                    </button>
                  )}

                  {currentUser?.role === "superadmin" && (
                    <button 
                      onClick={() => { setActiveView("dashboard"); setMobileMenuOpen(false); }} 
                      className={`mobile-nav-item ${activeView === "dashboard" ? "active" : ""}`}
                    >
                      <BarChart2 size={18} /> <span>Purchases Workboard</span>
                    </button>
                  )}

                  {currentUser?.role === "superadmin" && (
                    <button 
                      onClick={() => { setActiveView("returns"); setMobileMenuOpen(false); }} 
                      className={`mobile-nav-item ${activeView === "returns" ? "active" : ""}`}
                    >
                      <RefreshCw size={18} /> <span>Return &amp; Rejection</span>
                    </button>
                  )}
                  
                  {currentUser.role !== "superadmin" && !["crm", "asm", "tsm", "rsm"].includes(currentUser.role) && (
                    <button 
                      onClick={() => {
                        setMobileMenuOpen(false);
                        if (currentUser.role === "nitin") setActiveView("nitin");
                        else if (currentUser.role === "rahul") setActiveView("rahul");
                        else if (currentUser.role === "coordinator") setActiveView("coordinator");
                        else setActiveView("dashboard");
                      }} 
                      className={`mobile-nav-item ${["dashboard", "nitin", "rahul", "coordinator"].includes(activeView) ? "active" : ""}`}
                    >
                      <BarChart2 size={18} /> <span>Operations Workboard</span>
                    </button>
                  )}
                </>
              )}

              {(!currentUser || (!["crm", "asm", "tsm", "rsm"].includes(currentUser.role) && !isReturnSystemAccount(currentUser))) && (
                <button 
                  onClick={() => { setActiveView("requester"); setMobileMenuOpen(false); }} 
                  className={`mobile-nav-item ${activeView === "requester" ? "active" : ""}`}
                >
                  <ShoppingCart size={18} /> <span>Requester Portal</span>
                </button>
              )}

              {currentUser && currentUser.role !== "superadmin" && !["crm", "asm", "tsm", "rsm"].includes(currentUser.role) && !isReturnSystemAccount(currentUser) && (
                <button 
                  onClick={() => { setActiveView("itemcatalog"); setMobileMenuOpen(false); }} 
                  className={`mobile-nav-item ${activeView === "itemcatalog" ? "active" : ""}`}
                >
                  <Package size={18} /> <span>Item Catalog & Stock</span>
                </button>
              )}

              {/* Theme Toggle Button */}
              <button 
                onClick={() => { toggleTheme(); }} 
                className="mobile-nav-item theme-switch-item"
              >
                {theme === "dark" ? <Sun size={18} style={{ color: "#f59e0b" }} /> : <Moon size={18} style={{ color: "#818cf8" }} />}
                <span>{theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}</span>
              </button>

              {currentUser ? (
                <>
                  <button 
                    onClick={() => { 
                      setShowProfileModal(true); 
                      setMobileMenuOpen(false); 
                    }} 
                    className="mobile-nav-item"
                  >
                    <User size={18} style={{ color: "var(--primary, #38bdf8)" }} /> <span>My Profile & Phone</span>
                  </button>
                  <button 
                    onClick={() => { 
                      setIsWeakPasswordPrompt(false);
                      setShowPasswordModal(true); 
                      setMobileMenuOpen(false); 
                    }} 
                    className="mobile-nav-item"
                  >
                    <Key size={18} style={{ color: "var(--primary, #38bdf8)" }} /> <span>Change Password</span>
                  </button>
                  <button 
                    onClick={() => { handleLogout(); setMobileMenuOpen(false); }} 
                    className="mobile-nav-item logout-item"
                  >
                    <LogOut size={18} /> <span>Logout</span>
                  </button>
                </>
              ) : (
                activeView !== "login" && (
                  <button 
                    onClick={() => { setActiveView("login"); setMobileMenuOpen(false); }} 
                    className="mobile-nav-item login-item"
                  >
                    <LogIn size={18} /> <span>Staff Login</span>
                  </button>
                )
              )}
            </div>

          </div>
        </div>
      )}

      {/* Loading Screen Overlay with Real-time Progress Bar & Duration */}
      {loading && currentUser && activeView !== "login" ? (
        <GlobalDataLoadingOverlay 
          currentUser={currentUser}
          onDirectPull={handleDirectPull}
          activeView={activeView}
        />
      ) : (
        /* Main App Screens */
        <main className="main-content-area" style={{ flex: 1, display: "flex", flexDirection: "column" }}>
          {activeView === "login" && !currentUser && (
            <LoginPage onLogin={handleLogin} onEnterAsGuest={enterAsGuest} users={users} />
          )}

          {activeView === "home" && currentUser && (
            <HomePage 
              currentUser={currentUser}
              users={users}
              requests={effectiveRequests}
              vendors={vendors}
              cargos={cargos}
              cargoCompanies={cargoCompanies}
              onNavigateView={(view, opts) => {
                if (opts?.targetCargoId) setDirectTargetCargoId(opts.targetCargoId);
                const isRahulUser = currentUser?.role === "rahul" || 
                  currentUser?.id === "u-rahul" || 
                  String(currentUser?.designation || "").toLowerCase().includes("account") ||
                  String(currentUser?.role || "").toLowerCase().includes("account");
                if (view === "dashboard" || view === "rahul") {
                  setActiveView(isRahulUser ? "rahul" : "dashboard");
                } else {
                  setActiveView(view);
                }
              }}
              onUpdateCargo={updateCargo}
              onLogout={handleLogout}
              loading={loading}
              initialLoadComplete={initialLoadComplete}
            />
          )}

        {activeView === "requester" && (
          <div style={{ flex: 1, width: "100%", padding: "16px 24px" }}>
            <RequesterForm 
              onAddRequests={addRequests} 
              purchasers={officialPurchasers} 
              vendors={vendors} 
              requests={requests}
              cargos={cargos}
              cargoCompanies={cargoCompanies}
              currentUser={currentUser}
              items={items}
              onAddItem={addItem}
              onAddPurchaser={addPurchaser}
              onPullModuleData={pullModuleData}
            />
          </div>
        )}

        {activeView === "nitin" && currentUser && (
          <NitinDashboard 
            currentUser={currentUser}
            requests={effectiveRequests}
            vendors={vendors}
            cargos={cargos}
            cargoCompanies={cargoCompanies}
            users={users}
            items={items}
            purchasers={officialPurchasers}
            onBatchUpdateRequests={batchUpdateRequests}
            onUpdateCargo={updateCargo}
            onDeleteCargo={deleteCargo}
            onPurgeEmptyCargos={purgeEmptyCargos}
            onCancelRequests={cancelRequests}
            onReactivateRequests={reactivateRequests}
            onLogout={handleLogout}
            onOpenProfile={() => setShowProfileModal(true)}
            onRefreshData={() => handleRefreshFullData(false)}
            onDirectPull={handleDirectPull}
            loading={loading}
            initialLoadComplete={initialLoadComplete}
            isMasterDataSilentlyLoading={isMasterDataSilentlyLoading}
            initialTargetCargoId={directTargetCargoId}
          />
        )}

        {activeView === "rahul" && currentUser && (
          <RahulDashboard 
            currentUser={currentUser}
            requests={effectiveRequests}
            vendors={vendors}
            cargos={cargos}
            cargoCompanies={cargoCompanies}
            users={users}
            items={items}
            purchasers={officialPurchasers}
            onBatchUpdateRequests={batchUpdateRequests}
            onUpdateCargo={updateCargo}
            onDeleteCargo={deleteCargo}
            onPurgeEmptyCargos={purgeEmptyCargos}
            onCancelRequests={cancelRequests}
            onReactivateRequests={reactivateRequests}
            onLogout={handleLogout}
            onOpenProfile={() => setShowProfileModal(true)}
            onRefreshData={() => handleRefreshFullData(false)}
            onDirectPull={handleDirectPull}
            loading={loading}
            initialLoadComplete={initialLoadComplete}
            isMasterDataSilentlyLoading={isMasterDataSilentlyLoading}
            initialTargetCargoId={directTargetCargoId}
          />
        )}

        {activeView === "coordinator" && currentUser && (
          <CoordinatorDashboard 
            currentUser={currentUser}
            requests={effectiveRequests}
            vendors={vendors}
            cargos={cargos}
            users={users}
            onLogout={handleLogout}
          />
        )}

        {activeView === "owner" && currentUser && (
          <div style={{ flex: 1, padding: "24px", maxWidth: "1400px", margin: "0 auto", width: "100%" }}>
            <OwnerDashboard 
              currentUser={currentUser}
              requests={effectiveRequests}
              cargos={cargos}
              vendors={vendors}
              users={users}
              items={items}
              itemPrices={itemPrices}
              imsTransactions={imsTransactions}
              imsSummary={imsSummary}
              imsPeriodSummary={imsPeriodSummary}
              imsItemStocks={imsItemStocks}
              crmSalesOrders={crmSalesOrders}
              crmDispatches={crmDispatches}
              crmParties={crmParties}
              partyCategoryMonthlySales={partyCategoryMonthlySales}
              partyCategoryMonths={partyCategoryMonths}
              cargoCompanies={cargoCompanies}
              settings={settings}
              onUpdateSettings={handleUpdateSystemSettings}
              onLogout={handleLogout}
              onPullModuleData={pullModuleData}
              loadingModules={loadingModules}
              recordSectionVisit={recordSectionVisit}
              currentUserId={currentUser?.id}
            />
          </div>
        )}

        {activeView === "admin" && currentUser && (
          <SuperAdminDashboard 
            users={users}
            vendors={vendors}
            requests={effectiveRequests}
            cargos={cargos}
            cargoCompanies={cargoCompanies}
            onAddPurchaser={addPurchaser}
            onRemovePurchaser={removePurchaser}
            onAddVendor={addVendor}
            onUpdateVendor={updateVendor}
            onRemoveVendor={removeVendor}
            onTransferVendor={handleTransferVendor}
            onTransferAllPurchaserData={handleTransferAllPurchaserData}
            onAddCargoCompany={addCargoCompany}
            onUpdateCargoCompany={updateCargoCompany}
            onRemoveCargoCompany={removeCargoCompany}
            onExportBackup={exportBackupData}
            onImportBackup={importBackupData}
            onUpdateUserInfo={updateUserInfo}
            onDeleteUser={handleDeleteUser}
            settings={settings}
            onUpdateSettings={handleUpdateSystemSettings}
            onBatchUpdateRequests={batchUpdateRequests}
            onCancelOrder={cancelRequest}
            onCancelRequests={cancelRequests}
            onReactivateRequests={reactivateRequests}
            onDeleteRequests={deleteRequests}
            onDeleteRequestsByDate={deleteRequestsByDate}
            items={items}
            onAddItem={addItem}
            onBulkAddItems={bulkAddItems}
            onDeleteItems={deleteItems}
            onUpdateItem={updateItem}
            onMergeItems={mergeItems}
            onPurgeAllData={purgeAllData}
            designations={designations}
            onAddDesignation={addDesignation}
            imsTransactions={imsTransactions}
            onResolveMissingId={handleResolveMissingId}
            onNavigateView={setActiveView}
            crmParties={crmParties}
            onAddParty={handleAddParty}
            onUpdateParty={handleUpdateParty}
            onDeleteParty={handleDeleteParty}
            onBulkDeleteParties={handleBulkDeleteParties}
            onBatchUploadParties={handleBatchUploadParties}
            onBatchAssignParties={handleBatchAssignParties}
            itemPrices={itemPrices}
            onAddPrice={handleAddPrice}
            onUpdatePrice={handleUpdatePrice}
            onDeletePrice={handleDeletePrice}
            onBatchUploadPrices={handleBatchUploadPrices}
            onBulkDeletePrices={handleBulkDeletePrices}
            crmDispatches={crmDispatches}
            schemes={schemes}
            onAddScheme={handleAddScheme}
            onUpdateScheme={handleUpdateScheme}
            onDeleteScheme={handleDeleteScheme}
            onBulkAddSchemeItems={handleBulkAddSchemeItems}
            onDeleteSchemeItem={handleDeleteSchemeItem}
            onBulkDeleteSchemeItems={handleBulkDeleteSchemeItems}
            onPullModuleData={pullModuleData}
            loadingModules={loadingModules}
            recordSectionVisit={recordSectionVisit}
            currentUserId={currentUser?.id}
            currentUser={currentUser}
          />
        )}

        {activeView === "ims" && currentUser?.role === "superadmin" && (
          <ImsDashboard 
            currentUser={currentUser}
            items={items}
            imsTransactions={imsTransactions}
            imsSummary={imsSummary}
            imsPeriodSummary={imsPeriodSummary}
            imsItemStocks={imsItemStocks}
            imsRange={imsRange}
            onFetchFullHistory={handleFetchFullImsHistory}
            onRefreshImsSummary={refreshImsSummary}
            crmParties={crmParties}
            vendors={vendors}
            loading={loading}
            initialLoadComplete={initialLoadComplete}
            onAddTransaction={handleAddImsTransaction}
            onBatchUploadTransactions={handleBatchUploadIms}
            onDeleteTransaction={handleDeleteImsTransaction}
            onDeleteRange={handleDeleteImsRange}
            onResolveMissingId={handleResolveMissingId}
            onAddItem={addItem}
            onNavigateView={setActiveView}
            onPullModuleData={pullModuleData}
            loadingModules={loadingModules}
            recordSectionVisit={recordSectionVisit}
            currentUserId={currentUser?.id}
          />
        )}

        {activeView === "crm" && currentUser && currentUser.role !== "purchaser" && (
          <CrmDashboard 
            currentUser={currentUser}
            users={users}
            crmParties={crmParties}
            crmSalesOrders={crmSalesOrders}
            crmDispatches={crmDispatches}
            crmPartyRemarks={crmPartyRemarks}
            partyCategoryMonthlySales={partyCategoryMonthlySales}
            partyCategoryMonths={partyCategoryMonths}
            imsTransactions={imsTransactions}
            items={items}
            itemPrices={itemPrices}
            schemes={schemes}
            loading={loading}
            initialLoadComplete={initialLoadComplete}
            onAddParty={handleAddParty}
            onUpdateParty={handleUpdateParty}
            onDeleteParty={handleDeleteParty}
            onBulkDeleteParties={handleBulkDeleteParties}
            onBatchUploadParties={handleBatchUploadParties}
            onBatchAssignParties={handleBatchAssignParties}
            onSavePartyRemark={handleSavePartyRemark}
            onDeletePartyRemark={handleDeletePartyRemark}
            onAddSalesOrder={handleAddSalesOrder}
            onUpdateSalesOrder={handleUpdateSalesOrder}
            onDeleteSalesOrder={handleDeleteSalesOrder}
            onAddDispatch={handleAddDispatch}
            onDeleteDispatch={handleDeleteDispatch}
            onAddScheme={handleAddScheme}
            onUpdateScheme={handleUpdateScheme}
            onDeleteScheme={handleDeleteScheme}
            onBulkAddSchemeItems={handleBulkAddSchemeItems}
            onDeleteSchemeItem={handleDeleteSchemeItem}
            onBulkDeleteSchemeItems={handleBulkDeleteSchemeItems}
            onAddUser={addPurchaser}
            onUpdateUser={updateUserInfo}
            onDeleteUser={handleDeleteUser}
            onLogout={handleLogout}
            onPullModuleData={pullModuleData}
            onRefreshMonthlySales={handleRefreshMonthlySales}
            loadingModules={loadingModules}
            recordSectionVisit={recordSectionVisit}
            currentUserId={currentUser?.id}
          />
        )}

        {(activeView === "returns" || activeView === "returns-new" || activeView === "returns-drafts" || activeView === "returns-names") && currentUser && (currentUser.role === "superadmin" || isReturnSystemAccount(currentUser)) && (
          <div style={{ flex: 1, padding: "24px", maxWidth: "1400px", margin: "0 auto", width: "100%" }}>
            <ReturnRejectionWorkspace
              currentUser={currentUser}
              pageMode={activeView === "returns-new" ? "create" : activeView === "returns-names" ? "names" : "home"}
              initialStatusTab={activeView === "returns-drafts" ? "draft" : "all"}
              editBatchId={returnEditBatchId}
              onNavigatePage={(mode, draftId = null) => {
                setReturnEditBatchId(draftId);
                if (mode === "create") setActiveView("returns-new");
                else if (mode === "drafts") setActiveView("returns-drafts");
                else if (mode === "names") setActiveView("returns-names");
                else setActiveView("returns");
              }}
            />
          </div>
        )}

        {(activeView === "dashboard" || (currentUser && !isReturnSystemAccount(currentUser) && !["login", "home", "requester", "nitin", "rahul", "coordinator", "owner", "admin", "crm", "itemcatalog", "itemdetail", "ims", "returns", "returns-new", "returns-drafts", "returns-names"].includes(activeView))) && (
          <PurchaserDashboard 
            onRefreshData={handleRefreshAllData}
            isRefreshingData={isRefreshingData}
            currentUser={currentUser}
            requests={effectiveRequests}
            vendors={vendors}
            cargos={cargos}
            cargoCompanies={cargoCompanies}
            purchasers={officialPurchasers}
            initialTargetCargoId={directTargetCargoId}
            onUpdateRequest={updateRequest}
            batchUpdateRequests={batchUpdateRequests}
            onCancelOrder={cancelRequest}
            onCancelRequests={cancelRequests}
            onDeleteRequests={deleteRequests}
            onDeleteRequestsByDate={deleteRequestsByDate}
            onUndoCargoAssignment={undoCargoAssignment}
            onUndoPricing={undoPricing}
            onBatchUndoPricing={batchUndoPricing}
            onBatchUndoCargo={batchUndoCargo}
            onBatchUndoVendorReady={batchUndoVendorReady}
            onAddCargo={addCargo}
            onUpdateCargo={updateCargo}
            onDeleteCargo={deleteCargo}
            onPurgeEmptyCargos={purgeEmptyCargos}
            onAddVendor={addVendor}
            onUpdateVendor={updateVendor}
            onRemoveVendor={removeVendor}
            onTransferVendor={handleTransferVendor}
            onAddCargoCompany={addCargoCompany}
            onUpdateCargoCompany={updateCargoCompany}
            onRemoveCargoCompany={removeCargoCompany}
            items={items}
            onAddItem={addItem}
            onBulkAddItems={bulkAddItems}
            onDeleteItems={deleteItems}
            onUpdateItem={updateItem}
            onMergeItems={mergeItems}
            onUpdateEdd={handleUpdateEdd}
            onNavigateView={setActiveView}
            loading={loading}
            initialLoadComplete={initialLoadComplete}
            isMasterDataSilentlyLoading={isMasterDataSilentlyLoading}
            loadingModules={loadingModules}
          />
        )}

        {activeView === "itemcatalog" && currentUser && (
          <div style={{ flex: 1, padding: "24px", maxWidth: "1400px", margin: "0 auto", width: "100%" }}>
            <ItemCatalogPanel 
              items={items}
              onAddItem={addItem}
              onBulkAddItems={bulkAddItems}
              onDeleteItems={deleteItems}
              onUpdateItem={updateItem}
              onMergeItems={mergeItems}
              currentUser={currentUser}
              requests={effectiveRequests}
              cargos={cargos}
              vendors={vendors}
              users={users}
              cargoCompanies={cargoCompanies}
              onViewItemDetail={handleOpenItemDetail}
              onUpdateItemPhoto={updateItemPhoto}
              imsTransactions={imsTransactions}
              crmDispatches={crmDispatches}
              loading={loading}
            />
          </div>
        )}

        {activeView === "itemdetail" && selectedItemForDetail && (
          <div style={{ flex: 1, padding: "24px", maxWidth: "1400px", margin: "0 auto", width: "100%" }}>
            <ItemDetailModal 
              item={items.find(i => i.id === selectedItemForDetail.id) || selectedItemForDetail}
              onClose={handleBackFromItemDetail}
              onBack={handleBackFromItemDetail}
              isFullPage={true}
              requests={effectiveRequests}
              cargos={cargos}
              vendors={vendors}
              users={users}
              cargoCompanies={cargoCompanies}
              currentUser={currentUser}
              onUpdateItemPhoto={updateItemPhoto}
            />
          </div>
        )}
      </main>
      )}

{/* Back Exit Toast Notification */}
      {backExitToast && (
        <div 
          style={{
            position: "fixed",
            bottom: "28px",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 99999,
            background: "rgba(15, 23, 42, 0.95)",
            color: "#f8fafc",
            padding: "10px 22px",
            borderRadius: "30px",
            border: "1px solid rgba(56, 189, 248, 0.4)",
            boxShadow: "0 8px 30px rgba(0, 0, 0, 0.45), 0 0 15px rgba(56, 189, 248, 0.2)",
            fontSize: "0.88rem",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: "8px",
            pointerEvents: "none",
            animation: "fadeInUp 0.2s ease-out"
          }}
        >
          <ArrowLeft size={16} style={{ color: "#38bdf8" }} />
          <span>Press back again to exit application</span>
        </div>
      )}

            {/* Self-Service & Weak Password Security Alert Modal */}
      {showPasswordModal && currentUser && (
        <ChangePasswordModal
          isOpen={showPasswordModal}
          onClose={() => setShowPasswordModal(false)}
          currentUser={currentUser}
          isWeakAlertMode={isWeakPasswordPrompt}
          onPasswordUpdated={handleUserPasswordUpdated}
        />
      )}

      {/* User Profile & Contact Info Modal */}
      {showProfileModal && currentUser && (
        <UserProfileModal
          isOpen={showProfileModal}
          onClose={() => setShowProfileModal(false)}
          currentUser={currentUser}
          onUpdateUserInfo={updateUserInfo}
          onChangePasswordClick={() => {
            setIsWeakPasswordPrompt(false);
            setShowPasswordModal(true);
          }}
        />
      )}

      {/* First-Time Dashboard Open Phone Number Prompt (Optional / Can Skip) */}
      {showPhonePromptModal && currentUser && (
        <PhonePromptModal
          isOpen={showPhonePromptModal}
          onClose={() => setShowPhonePromptModal(false)}
          currentUser={currentUser}
          onSavePhone={handleSaveUserPhone}
          onSkip={handleSkipUserPhone}
        />
      )}
    </div>
  );
}
