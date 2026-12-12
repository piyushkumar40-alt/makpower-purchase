import { useState, useEffect, useCallback, useRef } from "react";
import {
  LogIn, LogOut, Key, User, Shield, RefreshCw, PackageCheck,
  Sun, Moon, ArrowLeft, CheckCircle2, X, Radio
} from "lucide-react";
import ReturnDepartmentView from "./ReturnDepartmentView";
import RejectionDepartmentView from "./RejectionDepartmentView";

const TOKEN_STORAGE_KEY = "ret_sys_token";
const USER_STORAGE_KEY = "ret_sys_user";

export default function ReturnSystemApp() {
  const [theme, setTheme] = useState(() => localStorage.getItem("makpower_theme") || "dark");
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY) || "");
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const raw = localStorage.getItem(USER_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [masters, setMasters] = useState({ parties: [], items: [] });
  const [batches, setBatches] = useState([]);
  const [loadingData, setLoadingData] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);

  const [showPwdModal, setShowPwdModal] = useState(false);
  const [pwdForm, setPwdForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [pwdStatus, setPwdStatus] = useState(null);

  const sseRef = useRef(null);

  useEffect(() => {
    document.title = "Return & Rejection Department System";
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.setAttribute("data-bs-theme", theme);
    document.body.setAttribute("data-theme", theme);
    document.body.setAttribute("data-bs-theme", theme);
    localStorage.setItem("makpower_theme", theme);
  }, [theme]);

  const handleLogout = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    setToken("");
    setCurrentUser(null);
    setBatches([]);
    setMasters({ parties: [], items: [] });
    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }
    setSseConnected(false);
  }, []);

  const authFetch = useCallback(async (url, options = {}) => {
    const res = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
        Authorization: `Bearer ${token}`
      }
    });
    if (res.status === 401) {
      handleLogout();
      throw new Error("Session expired. Please log in again.");
    }
    return res;
  }, [token, handleLogout]);

  const loadSystemData = useCallback(async (silent = false) => {
    if (!token) return;
    if (!silent) setLoadingData(true);
    try {
      const [meRes, mastersRes, batchesRes] = await Promise.all([
        authFetch("/api/returns/auth/me"),
        authFetch("/api/returns/masters"),
        authFetch("/api/returns/batches")
      ]);
      const meData = await meRes.json();
      const mastersData = await mastersRes.json();
      const batchesData = await batchesRes.json();
      if (meData?.success && meData.user) {
        setCurrentUser(meData.user);
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(meData.user));
      }
      if (mastersData?.success) {
        setMasters({ parties: mastersData.parties || [], items: mastersData.items || [] });
      }
      if (batchesData?.success) {
        setBatches(batchesData.batches || []);
      }
    } catch (err) {
      console.error("Return System load error:", err.message);
    } finally {
      if (!silent) setLoadingData(false);
    }
  }, [token, authFetch]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const initTimer = setTimeout(() => {
      if (!cancelled) loadSystemData(false);
    }, 0);

    const es = new EventSource(`/api/returns/events?token=${encodeURIComponent(token)}`);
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
      clearTimeout(initTimer);
      es.close();
      sseRef.current = null;
      setSseConnected(false);
    };
  }, [token, loadSystemData]);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoginError("");
    setIsLoggingIn(true);
    try {
      const res = await fetch("/api/returns/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setLoginError(data.error || "Invalid Login ID or Password.");
        return;
      }
      localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(data.user));
      setToken(data.token);
      setCurrentUser(data.user);
      setPassword("");
    } catch {
      setLoginError("Unable to reach server. Please retry.");
    } finally {
      setIsLoggingIn(false);
    }
  };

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

  const handleTakeInBatch = async (id, storeRemarks) => {
    try {
      const res = await authFetch(`/api/returns/batches/${encodeURIComponent(id)}/take-in`, {
        method: "POST",
        body: JSON.stringify({ storeRemarks })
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

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwdStatus(null);
    if (pwdForm.newPassword.length < 6) {
      setPwdStatus({ type: "error", text: "New password must be at least 6 characters." });
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      setPwdStatus({ type: "error", text: "New passwords do not match." });
      return;
    }
    try {
      const res = await authFetch("/api/returns/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: pwdForm.currentPassword,
          newPassword: pwdForm.newPassword
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setPwdStatus({ type: "error", text: data.error || "Failed to update password." });
        return;
      }
      setPwdStatus({ type: "success", text: "Password updated successfully!" });
      setPwdForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err) {
      setPwdStatus({ type: "error", text: err.message || "Failed to update password." });
    }
  };

  if (!token || !currentUser) {
    return (
      <div className="app-container" style={{ justifyContent: "center", alignItems: "center", padding: "24px" }}>
        <div className="glass-panel card-fade-in" style={{ width: "100%", maxWidth: "450px", padding: "36px 30px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
            <a href="/" className="btn btn-sm btn-secondary" style={{ textDecoration: "none" }}>
              <ArrowLeft size={14} /> Main Portal
            </a>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => setTheme(t => (t === "dark" ? "light" : "dark"))}
              title="Toggle Theme"
            >
              {theme === "dark" ? <Sun size={15} style={{ color: "#f59e0b" }} /> : <Moon size={15} style={{ color: "#818cf8" }} />}
            </button>
          </div>

          <div style={{ textAlign: "center", marginBottom: "24px" }}>
            <div style={{ display: "inline-flex", padding: "12px", borderRadius: "14px", background: "rgba(56, 189, 248, 0.12)", marginBottom: "10px" }}>
              <PackageCheck size={30} style={{ color: "var(--primary)" }} />
            </div>
            <h2 style={{ fontSize: "1.65rem", margin: 0, color: "var(--primary)" }}>
              Return &amp; Rejection Portal
            </h2>
            <p style={{ fontSize: "0.86rem", color: "var(--text-muted)", marginTop: "6px", marginBottom: 0 }}>
              Isolated Return Department &amp; Rejection Store System
            </p>
          </div>

          {loginError && (
            <div className="alert-strip alert-danger" style={{ marginBottom: "16px" }}>
              <Shield size={16} />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div>
              <label className="form-label">Department Login ID</label>
              <div style={{ position: "relative" }}>
                <User size={16} style={{ position: "absolute", left: "14px", top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
                <input
                  type="text"
                  className="form-control"
                  placeholder="return_dept or rejection_dept"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  required
                  style={{ paddingLeft: "42px" }}
                />
              </div>
            </div>

            <div>
              <label className="form-label">Password</label>
              <div style={{ position: "relative" }}>
                <Key size={16} style={{ position: "absolute", left: "14px", top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
                <input
                  type="password"
                  className="form-control"
                  placeholder="••••••••"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  style={{ paddingLeft: "42px" }}
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={isLoggingIn}
              style={{ width: "100%", padding: "12px", justifyContent: "center", fontWeight: 700 }}
            >
              <LogIn size={17} /> {isLoggingIn ? "Signing In..." : "Sign In to Return System"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const isReturnDept = currentUser.department === "return_dept";

  return (
    <div className="app-container">
      <style>{`
        @media (max-width: 960px) {
          .return-item-builder-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>

      {/* Isolated Top Header */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 100,
          background: theme === "dark" ? "rgba(7, 10, 19, 0.85)" : "rgba(255, 255, 255, 0.88)",
          backdropFilter: "blur(16px)",
          borderBottom: "1px solid var(--border-glass)",
          padding: "12px 24px"
        }}
      >
        <div style={{ maxWidth: "1400px", margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <PackageCheck size={24} style={{ color: "var(--primary)" }} />
            <div>
              <div style={{ fontWeight: 800, fontSize: "1.05rem", lineHeight: 1.1 }}>
                Return &amp; Rejection System
              </div>
              <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                Standalone Module • Separate Database Tables
              </div>
            </div>
            <span
              className="badge"
              style={{
                background: isReturnDept ? "rgba(56, 189, 248, 0.16)" : "rgba(245, 158, 11, 0.16)",
                color: isReturnDept ? "#38bdf8" : "#fbbf24",
                border: isReturnDept ? "1px solid rgba(56, 189, 248, 0.35)" : "1px solid rgba(245, 158, 11, 0.35)",
                padding: "6px 10px",
                fontSize: "0.78rem"
              }}
            >
              {isReturnDept ? "Return Department" : "Rejection Store / Department"}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span
              className="badge"
              style={{
                background: sseConnected ? "rgba(16, 185, 129, 0.14)" : "rgba(148, 163, 184, 0.14)",
                color: sseConnected ? "#10b981" : "var(--text-muted)",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "5px 9px"
              }}
              title="Real-time sync between Return Dept & Rejection Store"
            >
              <Radio size={12} /> {sseConnected ? "Live Sync" : "Syncing"}
            </span>

            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => loadSystemData(false)}
              disabled={loadingData}
              title="Refresh Data"
            >
              <RefreshCw size={14} className={loadingData ? "spin-animation" : ""} /> Refresh
            </button>

            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => setTheme(t => (t === "dark" ? "light" : "dark"))}
              title="Toggle Dark / Light Mode"
            >
              {theme === "dark" ? <Sun size={14} style={{ color: "#f59e0b" }} /> : <Moon size={14} style={{ color: "#818cf8" }} />}
            </button>

            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => {
                setPwdStatus(null);
                setShowPwdModal(true);
              }}
            >
              <Key size={14} /> Password
            </button>

            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={handleLogout}
              style={{ color: "#f87171" }}
            >
              <LogOut size={14} /> Logout ({currentUser.username})
            </button>
          </div>
        </div>
      </header>

      <main style={{ flex: 1, maxWidth: "1400px", width: "100%", margin: "0 auto", padding: "22px 24px" }}>
        {isReturnDept ? (
          <ReturnDepartmentView
            currentUser={currentUser}
            masters={masters}
            batches={batches}
            loading={loadingData}
            onRefresh={() => loadSystemData(false)}
            onSaveBatch={handleSaveBatch}
            onFinalSubmitBatch={handleFinalSubmitBatch}
            onDeleteBatch={handleDeleteBatch}
          />
        ) : (
          <RejectionDepartmentView
            batches={batches}
            loading={loadingData}
            onRefresh={() => loadSystemData(false)}
            onTakeInBatch={handleTakeInBatch}
          />
        )}
      </main>

      {/* Change Password Modal */}
      {showPwdModal && (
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
          onClick={() => setShowPwdModal(false)}
        >
          <div className="glass-panel" style={{ maxWidth: "420px", width: "100%", padding: "24px" }} onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <h4 style={{ margin: 0 }}>Change Password ({currentUser.username})</h4>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setShowPwdModal(false)}>
                <X size={16} />
              </button>
            </div>
            {pwdStatus && (
              <div
                className={`alert-strip ${pwdStatus.type === "error" ? "alert-danger" : ""}`}
                style={
                  pwdStatus.type === "success"
                    ? { background: "rgba(16, 185, 129, 0.12)", border: "1px solid rgba(16, 185, 129, 0.35)", color: "#10b981", marginBottom: "14px" }
                    : { marginBottom: "14px" }
                }
              >
                {pwdStatus.type === "success" ? <CheckCircle2 size={16} /> : <Shield size={16} />}
                <span>{pwdStatus.text}</span>
              </div>
            )}
            <form onSubmit={handleChangePassword} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <label className="form-label">Current Password</label>
                <input
                  type="password"
                  className="form-control"
                  value={pwdForm.currentPassword}
                  onChange={e => setPwdForm(p => ({ ...p, currentPassword: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="form-label">New Password</label>
                <input
                  type="password"
                  className="form-control"
                  value={pwdForm.newPassword}
                  onChange={e => setPwdForm(p => ({ ...p, newPassword: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="form-label">Confirm New Password</label>
                <input
                  type="password"
                  className="form-control"
                  value={pwdForm.confirmPassword}
                  onChange={e => setPwdForm(p => ({ ...p, confirmPassword: e.target.value }))}
                  required
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowPwdModal(false)}>Close</button>
                <button type="submit" className="btn btn-primary">Update Password</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
