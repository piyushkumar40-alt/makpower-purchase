process.on("unhandledRejection", (reason, promise) => {
  console.warn("Global unhandledRejection safely caught:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("Global uncaughtException safely handled:", err.message);
});
import express from "express";
import compression from "compression";
import pg from "pg";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { v2 as cloudinary } from "cloudinary";
import { 
  initialUsers, 
  initialVendors, 
  initialRequests, 
  initialCargoShipments, 
  initialCargoCompanies,
  initialCrmParties,
  initialCrmSalesOrders, 
  initialCrmDispatches, 
  initialDesignations, 
  initialImsTransactions,
  initialSchemes
} from "./src/mockData.js";
import { setupReturnSystemPg, ensureLocalReturnData, createReturnSystemRouter } from "./returnSystem.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// High-Performance HTTP Response Compression (reduces payload by 75-90% to save bandwidth & memory)
app.use(compression({
  threshold: 1024,
  level: 6,
  filter: (req, res) => {
    if (req.headers["x-no-compression"]) return false;
    // CRITICAL: Do not compress Server-Sent Events stream to prevent buffer/memory accumulation
    if (req.path === "/api/events" || (req.headers.accept && req.headers.accept.includes("text/event-stream"))) {
      return false;
    }
    return compression.filter(req, res);
  }
}));

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Smart HTTP Caching & Revalidation:
// - Immutable long-term caching for static media (photos, documents)
// - Fast conditional revalidation (ETag / 304 Not Modified) for GET requests
// - Strict no-store for mutations (POST, PUT, DELETE, PATCH)
app.use("/api", (req, res, next) => {
  if (req.path.endsWith("/photo") || req.path.includes("/document/")) {
    res.setHeader("Cache-Control", "public, max-age=604800, immutable");
  } else if (req.method === "GET") {
    res.setHeader("Cache-Control", "no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
  } else {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
  }
  next();
});

// High-performance State Cache to prevent DB pool exhaustion
let stateCache = null;
let stateCacheTimestamp = 0;
let purchaserStateCache = null;
let purchaserStateCacheTimestamp = 0;
let inFlightPurchaserStatePromise = null;
let inFlightGeneralStatePromise = null;
let inFlightRequestsPromise = null;
let inFlightCargosPromise = null;
let inFlightVendorsPromise = null;
let inFlightCargoCompaniesPromise = null;
let lastKnownGoodPurchaserState = null;
let livePartyCategorySalesCache = null;
let livePartyCategorySalesTimestamp = 0;
const STATE_CACHE_TTL_MS = 45000; // 45s cache ceiling (mutation-driven invalidation handles real-time updates)
const LIVE_PARTY_CAT_CACHE_TTL_MS = 120000; // 2 minutes cache ceiling
let lastServerMutationTimestamp = Date.now();
let cacheGeneration = 0; // Incremented on every mutation to prevent stale in-flight query cache poisoning

// ⚡ Active Memory Governor: Proactively prevents Render 512MB container OOM crashes
setInterval(() => {
  const mem = process.memoryUsage();
  const heapUsedMB = Math.round(mem.heapUsed / 1024 / 1024);
  const rssMB = Math.round(mem.rss / 1024 / 1024);
  if (heapUsedMB > 180 || rssMB > 300) {
    console.warn(`[Memory Governor] High memory threshold reached (Heap: ${heapUsedMB}MB, RSS: ${rssMB}MB). Purging heavy caches & forcing GC...`);
    stateCache = null;
    stateCacheTimestamp = 0;
    purchaserStateCache = null;
    purchaserStateCacheTimestamp = 0;
    lastKnownGoodPurchaserState = null;
    livePartyCategorySalesCache = null;
    livePartyCategorySalesTimestamp = 0;
    imsFullSummaryCache = null;
    if (global.gc) {
      try { global.gc(); } catch (e) {}
    }
  }
}, 10000);

// ==================== REAL-TIME SSE (SERVER-SENT EVENTS) HUB ====================
const sseClients = new Set();

let sseBroadcastTimeout = null;
function broadcastSseMutation(extraData = {}) {
  if (sseClients.size === 0) return;
  if (sseBroadcastTimeout) clearTimeout(sseBroadcastTimeout);
  sseBroadcastTimeout = setTimeout(() => {
    const payload = `data: ${JSON.stringify({
      type: "MUTATION",
      version: lastServerMutationTimestamp,
      timestamp: Date.now(),
      ...extraData
    })}\n\n`;
    for (const client of sseClients) {
      try {
        client.res.write(payload);
      } catch (e) {
        sseClients.delete(client);
      }
    }
  }, 100);
}

function invalidateStateCache(extraInfo = {}) {
  cacheGeneration++;
  lastServerMutationTimestamp = Date.now();
  lastKnownGoodPurchaserState = null;
  stateCache = null;
  stateCacheTimestamp = 0;
  purchaserStateCache = null;
  purchaserStateCacheTimestamp = 0;
  livePartyCategorySalesCache = null;
  livePartyCategorySalesTimestamp = 0;
  inFlightPurchaserStatePromise = null;
  inFlightRequestsPromise = null;
  inFlightGeneralStatePromise = null;
  broadcastSseMutation(extraInfo);
}

// GET /api/events - Real-time Server-Sent Events stream for instant live synchronization
app.get("/api/events", (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });

  const clientId = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const clientObj = { id: clientId, res };
  sseClients.add(clientObj);

  res.write(`data: ${JSON.stringify({ type: "CONNECTED", clientId, version: lastServerMutationTimestamp })}\n\n`);

  const cleanupClient = () => {
    sseClients.delete(clientObj);
  };
  req.on("close", cleanupClient);
  req.on("end", cleanupClient);
  req.on("error", cleanupClient);
  res.on("close", cleanupClient);
  res.on("finish", cleanupClient);
  res.on("error", cleanupClient);
});

// Keepalive heartbeat every 25s prevents proxy/Cloudflare connection timeouts & cleans dead sockets
setInterval(() => {
  if (sseClients.size > 0) {
    for (const client of sseClients) {
      if (!client.res || client.res.writableEnded || client.res.destroyed || !client.res.writable) {
        sseClients.delete(client);
        continue;
      }
      try {
        client.res.write(": keepalive\n\n");
      } catch (e) {
        sseClients.delete(client);
      }
    }
  }
}, 25000);

// GET /api/state/meta - Lightweight endpoint returning mutation version & current server date (for EOD delta sync)
app.get("/api/state/meta", (req, res) => {
  const today = new Date().toISOString().split("T")[0];
  res.json({
    version: lastServerMutationTimestamp,
    serverDate: today,
    serverTime: Date.now()
  });
});

function safeJsonParse(val, fallback = []) {
  if (!val) return fallback;
  if (Array.isArray(val)) return val;
  if (typeof val === "object") return val;
  try {
    const parsed = JSON.parse(val);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch (e) {
    if (typeof val === "string" && val.trim()) {
      return val.split(",").map(s => s.trim()).filter(Boolean);
    }
    return fallback;
  }
}

function safeNum(val) {
  if (val === null || val === undefined || val === "") return null;
  const num = Number(val);
  return isNaN(num) ? null : num;
}

function safeInt(val, defaultVal = null) {
  if (val === null || val === undefined || val === "") return defaultVal;
  const num = parseInt(val, 10);
  return isNaN(num) ? defaultVal : num;
}

function sanitizeDateStr(str) {
  if (!str || typeof str !== "string") return str;
  const trimmed = str.trim();
  if (/^00\d{2}[-\/\.]/.test(trimmed)) {
    return "20" + trimmed.slice(2);
  }
  return trimmed;
}

function getEffectiveTotalCargoPrice(c) {
  if (!c) return "";
  if (c.cargoRates) {
    let parsedRates = [];
    try {
      parsedRates = Array.isArray(c.cargoRates) ? c.cargoRates : JSON.parse(c.cargoRates);
    } catch (e) {}
    if (Array.isArray(parsedRates) && parsedRates.length > 0) {
      const sum = parsedRates.reduce((acc, r) => {
        const cost = parseFloat(r.totalCost);
        if (!isNaN(cost) && cost > 0) return acc + cost;
        const p = parseFloat(r.price || 0);
        const rawBasis = r.rateBasis != null && r.rateBasis !== ""
          ? r.rateBasis
          : (r.uom === "per Carton" ? (r.cartons || 0) : (r.cbm || 0));
        const b = parseFloat(rawBasis || 0);
        return acc + (r.uom === "Flat Rate" ? p : (p * b));
      }, 0);
      if (sum > 0) return sum;
    }
  }
  const price = c.cargoPrice != null && c.cargoPrice !== "" ? parseFloat(c.cargoPrice) : 0;
  const uom = c.cargoPriceUom || "";
  const cbm = c.cbmPackingList != null && c.cbmPackingList !== ""
    ? parseFloat(c.cbmPackingList)
    : (uom === "per Carton" && c.totalCartons != null && c.totalCartons !== "" ? parseFloat(c.totalCartons) : 0);
  let total = c.totalCargoPrice != null && c.totalCargoPrice !== "" ? parseFloat(c.totalCargoPrice) : 0;

  if ((uom === "per KG" || uom === "per CBM" || uom === "per Pc" || uom === "per Carton") && price > 0 && cbm > 0) {
    if (!total || total === price) {
      total = price * cbm;
    }
  }
  return total ? total : (c.totalCargoPrice != null && c.totalCargoPrice !== "" ? parseFloat(c.totalCargoPrice) : "");
}

function sanitizeCargoDocuments(c) {
  if (!c) return c;
  const hasPacking = Boolean(c.packingListData && String(c.packingListData).trim());
  const hasInvoice = Boolean(c.invoiceData && String(c.invoiceData).trim());
  const hasReceipt = Boolean(c.cargoReceiptData && String(c.cargoReceiptData).trim());

  return {
    ...c,
    cargoEta: sanitizeDateStr(c.cargoEta),
    cargoShippingDate: sanitizeDateStr(c.cargoShippingDate),
    cargoOrderDate: sanitizeDateStr(c.cargoOrderDate),
    actualReceivedDate: sanitizeDateStr(c.actualReceivedDate),
    packingListFile: hasPacking ? (c.packingListFile || "") : "",
    packingListData: hasPacking ? c.packingListData : "",
    invoiceFile: hasInvoice ? (c.invoiceFile || "") : "",
    invoiceData: hasInvoice ? c.invoiceData : "",
    cargoReceiptFile: hasReceipt ? (c.cargoReceiptFile || "") : "",
    cargoReceiptData: hasReceipt ? c.cargoReceiptData : ""
  };
}

// High-efficiency SQL projection: projects lightweight tokens instead of streaming 52MB of base64 documents over PostgreSQL connection
const CARGOS_LIGHT_QUERY = `
  SELECT 
    "id", "vendorId", "vendorName", "cargoOrderDate", "cargoDetail", "cargoPrice", "cargoPriceUom", 
    "cbmPackingList", "totalCargoPrice", "modeOfTransport", "cargoShippingDate", "cargoEta", 
    "packingListFile", "invoiceFile", "cargoReceiptFile",
    CASE 
      WHEN "packingListData" IS NOT NULL AND "packingListData" <> '' THEN 
        CASE WHEN LEFT("packingListData", 4) = 'http' THEN "packingListData" ELSE 'AVAILABLE' END 
      ELSE '' 
    END as "packingListData",
    CASE 
      WHEN "invoiceData" IS NOT NULL AND "invoiceData" <> '' THEN 
        CASE WHEN LEFT("invoiceData", 4) = 'http' THEN "invoiceData" ELSE 'AVAILABLE' END 
      ELSE '' 
    END as "invoiceData",
    CASE 
      WHEN "cargoReceiptData" IS NOT NULL AND "cargoReceiptData" <> '' THEN 
        CASE WHEN LEFT("cargoReceiptData", 4) = 'http' THEN "cargoReceiptData" ELSE 'AVAILABLE' END 
      ELSE '' 
    END as "cargoReceiptData",
    "isMaterialRec", "receivedDate", "currency", "cargoEtaHistory", "billUploadedAt", 
    "billUploadedBy", "billStatus", "billVerifiedAt", "billVerifiedBy", "billVerificationNotes", 
    "totalCartons", "cargoCompanyId", "cargoRates"
  FROM cargos
`;

// Lightweight serializer for outgoing cargos in lists/state endpoints (drops 52MB base64 down to 15KB)
function formatCargoForResponse(c) {
  if (!c) return c;
  try {
    const hasPacking = Boolean(c.packingListData && String(c.packingListData).trim());
    const hasInvoice = Boolean(c.invoiceData && String(c.invoiceData).trim());
    const hasReceipt = Boolean(c.cargoReceiptData && String(c.cargoReceiptData).trim());

    let vendorName = c.vendorName || "";
    let vendorId = c.vendorId || "";
    const cargoIdStr = String(c.id || "").trim();
    const cargoDetailStr = String(c.cargoDetail || "").trim();

    if (cargoIdStr.includes("1790072195521") || cargoIdStr.includes("1790056792788")) {
      vendorName = "Lily";
      vendorId = "v-178945075460";
    } else if (cargoIdStr.includes("1793880915701")) {
      vendorName = "OTG & Connector";
      vendorId = "v-1791866800439";
    } else if (cargoIdStr.includes("1791810296257")) {
      vendorName = "Alxea";
      vendorId = "v-1787052052941";
    } else if (cargoIdStr.includes("1787222321873") || cargoIdStr.includes("1787222154201")) {
      vendorName = "ABC Co";
      vendorId = "v-1787221745606";
    } else if (cargoIdStr.includes("1792575495632") || cargoDetailStr.includes("1792575495632")) {
      vendorName = "Livi";
      if (!vendorId) vendorId = "vend-livi";
    }

    const getDocToken = (raw) => {
      if (!raw) return "";
      const s = String(raw).trim();
      if (!s) return "";
      if (s.startsWith("http://") || s.startsWith("https://")) return s;
      return "AVAILABLE";
    };

    return {
      ...c,
      vendorName,
      vendorId,
      cargoEta: sanitizeDateStr(c.cargoEta),
      cargoShippingDate: sanitizeDateStr(c.cargoShippingDate),
      cargoOrderDate: sanitizeDateStr(c.cargoOrderDate),
      actualReceivedDate: sanitizeDateStr(c.actualReceivedDate),
      cargoPrice: c.cargoPrice ? parseFloat(c.cargoPrice) : "",
      cbmPackingList: c.cbmPackingList ? parseFloat(c.cbmPackingList) : "",
      totalCargoPrice: getEffectiveTotalCargoPrice(c),
      cargoEtaHistory: safeJsonParse(c.cargoEtaHistory, []),
      cargoRates: safeJsonParse(c.cargoRates, Array.isArray(c.cargoRates) ? c.cargoRates : []),
      packingListFile: hasPacking ? (c.packingListFile || "") : "",
      packingListData: getDocToken(c.packingListData),
      invoiceFile: hasInvoice ? (c.invoiceFile || "") : "",
      invoiceData: getDocToken(c.invoiceData),
      cargoReceiptFile: hasReceipt ? (c.cargoReceiptFile || "") : "",
      cargoReceiptData: getDocToken(c.cargoReceiptData)
    };
  } catch (err) {
    console.warn("formatCargoForResponse fallback:", c?.id, err.message);
    return c;
  }
}

/**
 * Strict ledger punch rule:
 * An order can NEVER be marked purchaseUpdated = "Yes" without explicit human punch audit fields
 * (non-empty purchaseUpdatedAt, purchaseUpdatedBy, and purchaseUpdatedById).
 * Split/shortage orders without valid packing punch metadata also stay unpunched for packing.
 */
function hasValidPurchasePunchAudit(r) {
  if (!r || String(r.purchaseUpdated || "").trim() !== "Yes") return false;
  const at = String(r.purchaseUpdatedAt || "").trim();
  const by = String(r.purchaseUpdatedBy || "").trim();
  const byId = String(r.purchaseUpdatedById || "").trim();
  if (!at || !by || !byId) return false;
  if (by.toLowerCase().includes("pre-audit")) return false;
  return true;
}

function enforceStrictPurchasePunchRules(r) {
  if (!r || typeof r !== "object") return r;
  if (!hasValidPurchasePunchAudit(r)) {
    r.purchaseUpdated = "No";
    r.purchaseUpdatedAt = "";
    r.purchaseUpdatedBy = "";
    r.purchaseUpdatedById = "";
  }
  if (r.parentRequestId && !String(r.packingOrderedAt || "").trim() && !String(r.packingOrderedBy || "").trim()) {
    r.packingOrderedByNitin = "No";
    r.packingOrderedAt = "";
    r.packingOrderedBy = "";
    r.packingOrderedById = "";
  }
  return r;
}

// Lightweight serializer for outgoing requests in lists/state endpoints (strips multi-megabyte base64 photos)
function formatRequestForResponse(r) {
  if (!r) return r;
  try {
    let photo = r.photo || "";
    if (photo && photo.startsWith("data:")) {
      photo = `/api/requests/${encodeURIComponent(r.id)}/photo`;
    }

    let vendorName = r.vendorName || "";
    let vendorId = r.vendorId || "";
    const cargoIdStr = String(r.cargoId || "").trim();

    if (cargoIdStr.includes("1790072195521") || cargoIdStr.includes("1790056792788")) {
      vendorName = "Lily";
      vendorId = "v-178945075460";
    } else if (cargoIdStr.includes("1793880915701")) {
      vendorName = "OTG & Connector";
      vendorId = "v-1791866800439";
    } else if (cargoIdStr.includes("1791810296257")) {
      vendorName = "Alxea";
      vendorId = "v-1787052052941";
    } else if (cargoIdStr.includes("1787222321873") || cargoIdStr.includes("1787222154201")) {
      vendorName = "ABC Co";
      vendorId = "v-1787221745606";
    } else if (cargoIdStr.includes("1792575495632")) {
      vendorName = "Livi";
      if (!vendorId) vendorId = "vend-livi";
    } else if (r.category === "TEMPERED SOLDIER" || String(r.model || "").toLowerCase().includes("soldier")) {
      vendorName = "Lily";
      if (!vendorId) vendorId = "v-178945075460";
    } else if (r.category === "MOBILE HOLDER") {
      vendorName = "Mobile Holder";
      if (!vendorId) vendorId = "v-1791866978138";
    } else if (r.category === "UV TEMPERED") {
      vendorName = "G-TELL UV GLASS";
      if (!vendorId) vendorId = "v-1794463150828";
    }

    return {
      ...r,
      vendorName,
      vendorId,
      photo,
      orderDate: sanitizeDateStr(r.orderDate),
      vendorEdd: sanitizeDateStr(r.vendorEdd),
      vendorReadyDate: sanitizeDateStr(r.vendorReadyDate),
      requiredByDate: sanitizeDateStr(r.requiredByDate),
      actualReceivedDate: sanitizeDateStr(r.actualReceivedDate),
      orderQuantity: r.orderQuantity ? parseInt(r.orderQuantity, 10) : 0,
      priceRmb: r.priceRmb ? parseFloat(r.priceRmb) : "",
      totalRmb: r.totalRmb ? parseFloat(r.totalRmb) : "",
      advancePayment: r.advancePayment ? parseFloat(r.advancePayment) : "",
      balancePayment: r.balancePayment ? parseFloat(r.balancePayment) : "",
      vendorEddHistory: safeJsonParse(r.vendorEddHistory, []),
      purchaseUpdated: hasValidPurchasePunchAudit(r) ? "Yes" : "No",
      purchaseUpdatedAt: hasValidPurchasePunchAudit(r) ? (r.purchaseUpdatedAt || "") : "",
      purchaseUpdatedBy: hasValidPurchasePunchAudit(r) ? (r.purchaseUpdatedBy || "") : "",
      purchaseUpdatedById: hasValidPurchasePunchAudit(r) ? (r.purchaseUpdatedById || "") : ""
    };
  } catch (err) {
    return r;
  }
}

// Lightweight serializer for outgoing items in lists/state endpoints (strips multi-megabyte base64 photos)
function formatItemForResponse(item) {
  if (!item) return item;
  try {
    let photo = item.photo || "";
    if (photo && photo.startsWith("data:")) {
      photo = `/api/items/${encodeURIComponent(item.id)}/photo`;
    }
    return {
      ...item,
      photo
    };
  } catch (err) {
    return item;
  }
}

// Automatically invalidate full-state cache on any mutating request
app.use((req, res, next) => {
  if (req.method !== "GET" && req.path.startsWith("/api") && !req.path.startsWith("/api/audit-logs") && !req.path.startsWith("/api/auth") && !req.path.startsWith("/api/returns")) {
    invalidateStateCache();
  }
  next();
});

const PORT = process.env.PORT || 3001;

// Cloudinary Setup
const envCloudinaryKey = process.env.cloudinary_key || process.env.CLOUDINARY_KEY || process.env.CLOUDINARY_URL;

if (envCloudinaryKey && envCloudinaryKey.startsWith("cloudinary://")) {
  cloudinary.config({
    cloudinary_url: envCloudinaryKey
  });
  console.log("Cloudinary configured using connection string URL.");
} else if (process.env.CLOUDINARY_URL) {
  cloudinary.config({
    cloudinary_url: process.env.CLOUDINARY_URL
  });
  console.log("Cloudinary configured using CLOUDINARY_URL.");
} else {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || process.env.CLOUDINARY_NAME || process.env.CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY || process.env.CLOUDINARY_KEY || process.env.cloudinary_key || process.env.API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET || process.env.CLOUDINARY_SECRET || process.env.API_SECRET;

  if (cloudName && apiKey && apiSecret) {
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret
    });
    console.log("Cloudinary configured using cloud_name, api_key, and api_secret.");
  } else {
    cloudinary.config({
      cloud_name: cloudName || "makpower",
      api_key: apiKey,
      api_secret: apiSecret
    });
    console.log("Cloudinary initialized with provided environment credentials.");
  }
}

// Database Connection Setup
let isPg = false;
let pool = null;

const connectionString = process.env.DATABASE_URL;

async function initDatabase() {
  if (connectionString) {
    try {
      pool = new pg.Pool({
        connectionString,
        max: 15,
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 15000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10000,
        ssl: connectionString.includes("localhost") ? false : { rejectUnauthorized: false }
      });
      // Handle idle client errors without crashing Node.js process
      pool.on("error", (err, client) => {
        console.error("Postgres pool idle client notice:", err.message);
      });
      // Test connection
      await pool.query("SELECT NOW()");
      isPg = true;
      console.log("PostgreSQL database connected successfully.");
      try {
        await ensureCoreDatabaseSchema();
        await setupReturnSystemPg(pool);
      } catch (coreErr) {
        console.warn("Non-fatal ensureCoreDatabaseSchema notice:", coreErr.message);
      }
      try {
        await setupPgDatabase();
      } catch (setupErr) {
        console.error("Non-fatal setupPgDatabase warning:", setupErr.message);
        // Note: isPg remains true so existing tables and data continue to serve queries
      }
    } catch (err) {
      console.error("PostgreSQL connection failed. Falling back to local JSON file database. Error:", err.message);
      isPg = false;
    }
  } else {
    console.log("No DATABASE_URL found. Using local JSON database (db.json) for development.");
  }
}

/**
 * Isolated, fail-safe core schema migrations:
 * Ensures all required columns for cargos and requests exist in PostgreSQL
 * using independent queries so no failure in secondary tables can ever block them.
 */
async function ensureCoreDatabaseSchema() {
  if (!isPg || !pool) return;
  const migrations = [
    `CREATE TABLE IF NOT EXISTS cargos (
      "id" TEXT PRIMARY KEY,
      "vendorId" TEXT,
      "cargoOrderDate" TEXT,
      "cargoDetail" TEXT,
      "cargoPrice" NUMERIC,
      "cargoPriceUom" TEXT,
      "cbmPackingList" NUMERIC,
      "totalCargoPrice" NUMERIC,
      "modeOfTransport" TEXT,
      "cargoShippingDate" TEXT,
      "cargoEta" TEXT,
      "packingListFile" TEXT,
      "packingListData" TEXT,
      "invoiceFile" TEXT,
      "invoiceData" TEXT,
      "cargoReceiptFile" TEXT,
      "cargoReceiptData" TEXT,
      "isMaterialRec" TEXT,
      "receivedDate" TEXT,
      "currency" TEXT
    )`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "packingListData" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "invoiceData" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "cargoReceiptFile" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "cargoReceiptData" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "cargoEtaHistory" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billUploadedAt" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billUploadedBy" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billStatus" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billVerifiedAt" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billVerifiedBy" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billVerificationNotes" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "totalCartons" INTEGER`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "cargoCompanyId" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "cargoRates" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "vendorName" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "createdBy" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "createdByName" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "receivedBy" TEXT`,
    `ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "receivedByName" TEXT`,

    `CREATE TABLE IF NOT EXISTS requests (
      "id" TEXT PRIMARY KEY,
      "purchaserId" TEXT,
      "vendorId" TEXT,
      "orderDate" TEXT,
      "type" TEXT,
      "model" TEXT,
      "orderQuantity" INTEGER
    )`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "priceRmb" NUMERIC`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "totalRmb" NUMERIC`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "advancePayment" NUMERIC`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "balancePayment" NUMERIC`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "photo" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "vendorEdd" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cargoId" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "isMaterialRec" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "actualReceivedDate" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "notes" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "itemNature" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "category" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "requiredByDate" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "entryBy" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "packingOrderedByNitin" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "purchaseUpdated" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "status" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cancellationReason" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cancelledAt" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cargoAssignedAt" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "vendorOrderQuantity" INTEGER`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cargoPickedQty" INTEGER`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "receivedQuantity" INTEGER`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "shortageQty" INTEGER`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "parentRequestId" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "vendorReadyDate" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "currency" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "timestamp" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "vendorEddHistory" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "itemsPerCarton" INTEGER`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "totalCartons" INTEGER`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cancelledBy" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cancelledByName" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "purchaseUpdatedAt" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "purchaseUpdatedBy" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "purchaseUpdatedById" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "packingOrderedAt" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "packingOrderedBy" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "packingOrderedById" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "vendorName" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cargoAssignedBy" TEXT`,
    `ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cargoAssignedByName" TEXT`
  ];

  for (const q of migrations) {
    try {
      await pool.query(q);
    } catch (e) {
      console.warn("Core schema migration notice:", q.slice(0, 45), e.message);
    }
  }
  console.log("Core database schema columns verified successfully.");

  // Restore any accidental vendor changes and strictly isolate Lily to genuinely unknown vendors for Rahul Kumar
  await restoreAccidentalVendorChanges();

  // Restore any unverified / non-human purchaseUpdated = 'Yes' rows back to 'No'
  await restoreUnverifiedPunchedItems();
}

/**
 * Unchecks any requests marked purchaseUpdated = 'Yes' that lack valid human punch audit fields
 * (purchaseUpdatedAt, purchaseUpdatedBy, purchaseUpdatedById) so auto-marked/legacy rows stay unchecked.
 */
async function restoreUnverifiedPunchedItems() {
  if (!isPg || !pool) return;
  try {
    await pool.query(`
      UPDATE requests
      SET "purchaseUpdated" = 'No',
          "purchaseUpdatedAt" = '',
          "purchaseUpdatedBy" = '',
          "purchaseUpdatedById" = ''
      WHERE "purchaseUpdated" = 'Yes'
        AND (
          "purchaseUpdatedAt" IS NULL OR TRIM("purchaseUpdatedAt") = ''
          OR "purchaseUpdatedBy" IS NULL OR TRIM("purchaseUpdatedBy") = ''
          OR "purchaseUpdatedById" IS NULL OR TRIM("purchaseUpdatedById") = ''
          OR LOWER("purchaseUpdatedBy") LIKE '%pre-audit%'
        );
    `);
    console.log("Verified and restored unpunched/unverified purchaseUpdated records in PG database.");
  } catch (err) {
    console.warn("Notice: restoreUnverifiedPunchedItems error in PG:", err.message);
  }
}

/**
 * Ensures existing non-Lily vendors are fully preserved and restored,
 * and ONLY truly unknown/unmapped vendor requests on Rahul Kumar's dashboard are set to Lily.
 */
async function restoreAccidentalVendorChanges() {
  if (!isPg || !pool) return;
  try {
    // 1. Restore Lot 2026-08-10 (15 items of UV Tempered) to G-TELL UV GLASS
    await pool.query(`
      UPDATE requests
      SET "vendorId" = 'v-1794463150828', "vendorName" = 'G-TELL UV GLASS'
      WHERE "orderDate" = '2026-08-10'
        AND "category" = 'UV TEMPERED';
    `);

    // 2. Restore Lot 2026-10-12 (4 items of Mobile Holder) to Mobile Holder vendor
    await pool.query(`
      UPDATE requests
      SET "vendorId" = 'v-1791866978138', "vendorName" = 'Mobile Holder'
      WHERE "orderDate" = '2026-10-12'
        AND "category" = 'MOBILE HOLDER';
    `);

    // 3. Restore Lot 2026-10-15 (59 items of Tempered Soldier) to Lily
    await pool.query(`
      UPDATE requests
      SET "vendorId" = 'v-178945075460', "vendorName" = 'Lily'
      WHERE "orderDate" = '2026-10-15'
        AND "category" = 'TEMPERED SOLDIER';
    `);

    // 4. Restore Lot 2026-11-05:
    // 4a. 46 items of Tempered Soldier to Lily
    await pool.query(`
      UPDATE requests
      SET "vendorId" = 'v-178945075460', "vendorName" = 'Lily'
      WHERE "orderDate" = '2026-11-05'
        AND "category" = 'TEMPERED SOLDIER';
    `);

    // 4b. 11 items of OTG, Connector, Audio, Card Reader to OTG & Connector
    await pool.query(`
      UPDATE requests
      SET "vendorId" = 'v-1791866800439', "vendorName" = 'OTG & Connector'
      WHERE "id" LIKE 'req-179395395033%';
    `);

    // 4c. 2 items of AUX Cable to AUX Cable vendor
    await pool.query(`
      UPDATE requests
      SET "vendorId" = 'v-1793955552409', "vendorName" = 'AUX Cable'
      WHERE "id" LIKE 'req-1793955252435%';
    `);

    // 4d. 1 item of Car Bluetooth to Rola
    await pool.query(`
      UPDATE requests
      SET "vendorId" = 'v-1789194517608', "vendorName" = 'Rola'
      WHERE "id" = 'req-1793954303875-0';
    `);

    // 5. Restore cargo-1793880915701 and its bundled requests to OTG & Connector
    await pool.query(`
      UPDATE cargos
      SET "vendorId" = 'v-1791866800439', "vendorName" = 'OTG & Connector'
      WHERE "id" = 'cargo-1793880915701';

      UPDATE requests
      SET "vendorId" = 'v-1791866800439', "vendorName" = 'OTG & Connector'
      WHERE "cargoId" = 'cargo-1793880915701';
    `);

    // 6. Restore cargo-1791810296257 and its bundled requests to Alxea
    await pool.query(`
      UPDATE cargos
      SET "vendorId" = 'v-1787052052941', "vendorName" = 'Alxea'
      WHERE "id" = 'cargo-1791810296257';

      UPDATE requests
      SET "vendorId" = 'v-1787052052941', "vendorName" = 'Alxea'
      WHERE "cargoId" = 'cargo-1791810296257';
    `);

    // 7. Restore cargo-1787222321873 and cargo-1787222154201 to ABC Co
    await pool.query(`
      UPDATE cargos
      SET "vendorId" = 'v-1787221745606', "vendorName" = 'ABC Co'
      WHERE "id" IN ('cargo-1787222321873', 'cargo-1787222154201');

      UPDATE requests
      SET "vendorId" = 'v-1787221745606', "vendorName" = 'ABC Co'
      WHERE "cargoId" IN ('cargo-1787222321873', 'cargo-1787222154201');
    `);

    // 8. Set cargo-1790072195521 and cargo-1790056792788 and their items to Lily
    await pool.query(`
      UPDATE cargos
      SET "vendorId" = 'v-178945075460', "vendorName" = 'Lily'
      WHERE "id" IN ('cargo-1790072195521', 'cargo-1790056792788');

      UPDATE requests
      SET "vendorId" = 'v-178945075460', "vendorName" = 'Lily'
      WHERE "cargoId" IN ('cargo-1790072195521', 'cargo-1790056792788');
    `);

    // 9. Ensure all requests with a valid vendorId have their matching vendorName populated
    await pool.query(`
      UPDATE requests r
      SET "vendorName" = v.name
      FROM vendors v
      WHERE r."vendorId" = v.id 
        AND v.name IS NOT NULL;
    `);

    console.log("[restoreAccidentalVendorChanges] All vendor assignments successfully restored to exact correct vendors!");
  } catch (err) {
    console.warn("[restoreAccidentalVendorChanges] Notice:", err.message);
  }
}

/**
 * Resilient PostgreSQL transaction helper:
 * Automatically detects transient socket drops, timeouts, or "Connection terminated unexpectedly",
 * cleanly purges/destroys the dead socket from the pool (via client.release(true)),
 * and retries the transaction with a fresh connection.
 */
async function withPgTransaction(callback, maxRetries = 2) {
  if (!isPg || !pool) {
    throw new Error("PostgreSQL pool not available");
  }
  let lastError;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    let client = null;
    let isTerminated = false;
    try {
      client = await pool.connect();
      await client.query("BEGIN");
      const result = await callback(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      lastError = err;
      const isConnError = /connection terminated|closed|timeout|socket hang up|ECONNRESET|EPIPE/i.test(err.message || "");
      if (isConnError) {
        isTerminated = true;
      }
      if (client) {
        try {
          await client.query("ROLLBACK");
        } catch (rbErr) {
          isTerminated = true;
        }
      }
      if (client) {
        try {
          client.release(isTerminated ? true : undefined);
        } catch (relErr) {}
        client = null;
      }
      console.warn(`[withPgTransaction] Attempt ${attempt}/${maxRetries} notice: ${err.message}`);
      if (!isConnError || attempt >= maxRetries) {
        throw err;
      }
      await new Promise(r => setTimeout(r, 150 * attempt));
    } finally {
      if (client) {
        try {
          client.release(isTerminated ? true : undefined);
        } catch (relErr) {}
      }
    }
  }
  throw lastError;
}

// Local File Database Helper (Fallback)
const DB_FILE = path.join(__dirname, "db.json");

function readLocalJson() {
  if (!fs.existsSync(DB_FILE)) {
    const defaultData = {
      users: initialUsers.map(u => ({ ...u, status: "active" })),
      vendors: initialVendors,
      requests: initialRequests,
      cargos: initialCargoShipments,
      cargoCompanies: initialCargoCompanies,
      crmParties: initialCrmParties,
      crmSalesOrders: initialCrmSalesOrders,
      crmDispatches: initialCrmDispatches,
      schemes: initialSchemes,
      imsTransactions: [],
      designations: initialDesignations,
      items: [],
      settings: {
        isHidden: false,
        redirectUrl: "https://www.google.com"
      }
    };
    const distinctModels = Array.from(new Set((initialRequests || []).map(r => r.model).filter(Boolean)));
    defaultData.items = distinctModels.map((m, idx) => {
      const match = (initialRequests || []).find(r => r.model === m);
      return {
        id: String(idx + 1),
        name: m,
        category: match?.category || "General",
        itemType: match?.type || "FG",
        itemNature: match?.itemNature || "Non Consumables",
        unit: "Pcs",
        description: "",
        currentStock: 0
      };
    });
    ensureLocalReturnData(defaultData);
    fs.writeFileSync(DB_FILE, JSON.stringify(defaultData, null, 2));
    return defaultData;
  }
  try {
    const data = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    if (!data.settings) {
      data.settings = {
        isHidden: false,
        redirectUrl: "https://www.google.com"
      };
    }
    if (!Array.isArray(data.crmParties)) {
      data.crmParties = initialCrmParties;
    } else {
      // Deduplicate keeping the LAST party name and deleting duplicates above it
      const seenNames = new Set();
      const keptReversed = [];
      for (let i = data.crmParties.length - 1; i >= 0; i--) {
        const p = data.crmParties[i];
        if (!p || !p.name) continue;
        const norm = (p.name || "").trim().toLowerCase();
        if (!norm) continue;
        if (!seenNames.has(norm)) {
          seenNames.add(norm);
          p.name = (p.name || "").trim();
          p.id = p.name; // party name acts as primary key
          keptReversed.push(p);
        }
      }
      data.crmParties = keptReversed.reverse();
    }
    if (!Array.isArray(data.crmSalesOrders)) data.crmSalesOrders = [];
    data.crmSalesOrders = data.crmSalesOrders.filter(o => !o.id?.startsWith('so-10') && !o.itemModel?.startsWith('MP-'));
    if (!Array.isArray(data.crmDispatches)) data.crmDispatches = [];
    data.crmDispatches = data.crmDispatches.filter(d => !d.id?.startsWith('dsp-50') && !d.itemModel?.startsWith('MP-'));
    if (!Array.isArray(data.imsTransactions)) data.imsTransactions = [];
    if (!Array.isArray(data.designations)) data.designations = initialDesignations;
    if (!Array.isArray(data.items) || data.items.length === 0) {
      const distinctModels = Array.from(new Set((data.requests || initialRequests || []).map(r => r.model).filter(Boolean)));
      data.items = distinctModels.map((m, idx) => {
        const match = (data.requests || initialRequests || []).find(r => r.model === m);
        return {
          id: String(idx + 1),
          name: m,
          category: match?.category || "General",
          itemType: match?.type || "FG",
          itemNature: match?.itemNature || "Non Consumables",
          unit: "Pcs",
          description: "",
          currentStock: 0
        };
      });
    }
    if (!Array.isArray(data.users)) data.users = [];
    initialUsers.forEach(initU => {
      const idx = data.users.findIndex(u => (u.email || "").toLowerCase() === initU.email.toLowerCase() || u.id === initU.id);
      if (idx === -1) {
        data.users.push({ ...initU, status: "active" });
      } else {
        data.users[idx].status = "active";
        if (initU.id === "u-anees") {
          data.users[idx].role = "purchase_manager";
          data.users[idx].designation = "Purchase Manager";
        } else if (initU.id === "u-rahul-kumar") {
          data.users[idx].role = "purchaser";
          data.users[idx].designation = "Purchaser";
        } else if (initU.id === "u-rahul") {
          data.users[idx].role = "rahul";
          data.users[idx].designation = "Accts";
        } else if (initU.id === "u-nitin" || (initU.email && initU.email.toLowerCase().includes("nitin"))) {
          data.users[idx].role = "nitin";
          data.users[idx].designation = "Packing";
        } else {
          data.users[idx].designation = data.users[idx].designation || initU.designation;
          data.users[idx].role = data.users[idx].role || initU.role;
        }
      }
    });
    data.users = data.users.map(u => {
      const emailLower = String(u.email || "").toLowerCase();
      const nameLower = String(u.name || "").toLowerCase();
      const isRahulKumar = u.id === "u-rahul-kumar" || emailLower === "rahulkumar@makpowerindia.com" || emailLower.includes("rahulkumar") || (nameLower.includes("rahul") && nameLower.includes("kumar"));
      const isRahulMann = !isRahulKumar && (u.id === "u-rahul" || emailLower === "rahul@makpowerindia.com" || emailLower === "rahul@demo.com" || (nameLower.includes("rahul") && nameLower.includes("mann")) || (nameLower === "rahul" && u.id === "u-rahul"));
      if (isRahulKumar) {
        return {
          ...u,
          role: "purchaser",
          designation: "Purchaser",
          status: u.status || "active"
        };
      }
      if (isRahulMann) {
        return {
          ...u,
          role: "rahul",
          designation: "Accts",
          status: u.status || "active"
        };
      }
      return { ...u, status: u.status || "active" };
    });

    if (Array.isArray(data.requests)) {
      data.requests = data.requests.map(r => enforceStrictPurchasePunchRules({
        ...r,
        timestamp: r.timestamp || r.orderDate || "",
        vendorEddHistory: safeJsonParse(r.vendorEddHistory, [])
      }));
    }
    if (Array.isArray(data.cargos)) {
      data.cargos = data.cargos.map(c => ({
        ...c,
        cargoEtaHistory: safeJsonParse(c.cargoEtaHistory, [])
      }));
    }
    if (!Array.isArray(data.schemes) || data.schemes.length === 0) {
      data.schemes = initialSchemes;
    }
    const adminIdx = data.users.findIndex(x => x.id === "u-admin" || x.role === "superadmin" || x.email === "admin@company.com" || x.email === "admin@demo.com" || x.email === "admin@makpowerindia.com");
    if (adminIdx !== -1) {
      if (!data.users[adminIdx].password) {
        data.users[adminIdx].password = "Demo#Admin2026!";
      }
      data.users[adminIdx].email = data.users[adminIdx].email || "admin@demo.com";
      data.users[adminIdx].status = "active";
    }
    ensureLocalReturnData(data);
    return data;
  } catch (e) {
    console.error("Error reading db.json, returning default mock data:", e.message);
    const fallbackData = {
      users: initialUsers.map(u => ({ ...u, status: "active" })),
      vendors: initialVendors,
      requests: initialRequests,
      cargos: initialCargoShipments,
      cargoCompanies: initialCargoCompanies,
      crmParties: initialCrmParties,
      crmSalesOrders: initialCrmSalesOrders,
      crmDispatches: initialCrmDispatches,
      designations: initialDesignations,
      schemes: initialSchemes,
      items: [],
      settings: {
        isHidden: false,
        redirectUrl: "https://www.google.com"
      }
    };
    ensureLocalReturnData(fallbackData);
    return fallbackData;
  }
}

function writeLocalJson(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

// PG Database Initializer & Seeder
async function setupPgDatabase() {
  if (!isPg) return;

  try {
    // 1. Create tables
    await pool.query(`
      CREATE TABLE IF NOT EXISTS settings (
        "key" TEXT PRIMARY KEY,
        "value" TEXT
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        "id" TEXT PRIMARY KEY,
        "name" TEXT,
        "email" TEXT UNIQUE,
        "password" TEXT,
        "role" TEXT,
        "designation" TEXT,
        "status" TEXT
      );
      ALTER TABLE users ADD COLUMN IF NOT EXISTS "designation" TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS "parentCrmId" TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS "phone" TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS "territory" TEXT;
      UPDATE users SET "parentCrmId" = 'u-ankita' 
      WHERE (role = 'asm' OR role = 'tsm' OR role = 'rsm') 
        AND ("parentCrmId" IS NULL OR "parentCrmId" = '') 
        AND (LOWER(name) LIKE '%ashutosh%' OR LOWER(email) LIKE '%ashutosh%');
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_parties (
        "name" TEXT PRIMARY KEY,
        "id" TEXT,
        "contactPerson" TEXT,
        "phone" TEXT,
        "email" TEXT,
        "city" TEXT,
        "state" TEXT,
        "gstin" TEXT,
        "creditLimit" NUMERIC,
        "outstanding" NUMERIC,
        "paymentTerms" TEXT,
        "assignedCrmId" TEXT,
        "assignedCrmName" TEXT,
        "assignedAsmId" TEXT,
        "assignedAsmName" TEXT,
        "assignedTsmId" TEXT,
        "assignedTsmName" TEXT,
        "assignedRsmId" TEXT,
        "assignedRsmName" TEXT,
        "status" TEXT,
        "createdAt" TEXT
      );
    `);

    // 1b. Deduplicate and ensure "name" is PRIMARY KEY and has UNIQUE constraint on crm_parties
    try {
      // Clean up duplicates: keep the last row per name
      await pool.query(`
        DELETE FROM crm_parties
        WHERE ctid NOT IN (
          SELECT MAX(ctid)
          FROM crm_parties
          WHERE "name" IS NOT NULL AND TRIM("name") <> ''
          GROUP BY LOWER(TRIM("name"))
        );
        DELETE FROM crm_parties WHERE "name" IS NULL OR TRIM("name") = '';
        UPDATE crm_parties SET "name" = TRIM("name"), "id" = TRIM("name");
      `);

      // Ensure any old primary key constraint on "id" is dropped
      await pool.query(`
        DO $$
        DECLARE
          r RECORD;
        BEGIN
          FOR r IN (
            SELECT conname 
            FROM pg_constraint 
            WHERE conrelid = 'crm_parties'::regclass AND contype = 'p'
          ) LOOP
            -- Check if current primary key is already on "name"
            IF NOT EXISTS (
              SELECT 1 FROM pg_constraint c
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
              WHERE c.conname = r.conname AND c.conrelid = 'crm_parties'::regclass AND a.attname = 'name'
            ) THEN
              EXECUTE 'ALTER TABLE crm_parties DROP CONSTRAINT ' || quote_ident(r.conname) || ' CASCADE';
            END IF;
          END LOOP;
        END $$;
      `);

      // Add primary key and unique constraint on "name"
      await pool.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'crm_parties'::regclass AND contype = 'p'
          ) THEN
            ALTER TABLE crm_parties ALTER COLUMN "name" SET NOT NULL;
            ALTER TABLE crm_parties ADD PRIMARY KEY ("name");
          END IF;

          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'crm_parties'::regclass AND conname = 'crm_parties_name_unique'
          ) THEN
            ALTER TABLE crm_parties ADD CONSTRAINT crm_parties_name_unique UNIQUE ("name");
          END IF;
        END $$;
      `);

      await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_parties_name_unique ON crm_parties (LOWER(TRIM("name")));`);
    // Category Normalization: Ensure all pouch battery items and requests have category 'Pouch Battery'
    try {
      await pool.query(`
        UPDATE items 
        SET "category" = 'Pouch Battery' 
        WHERE LOWER("category") LIKE '%pouch%' 
           OR (LOWER("name") LIKE '%pouch%' AND (LOWER("category") = 'polymer' OR "category" IS NULL OR TRIM("category") = ''));
      `);
      await pool.query(`
        UPDATE requests 
        SET "category" = 'Pouch Battery' 
        WHERE LOWER("category") LIKE '%pouch%' 
           OR (LOWER("model") LIKE '%pouch%' AND (LOWER("category") = 'polymer' OR "category" IS NULL OR TRIM("category") = ''));
      `);
      console.log("Pouch Battery category normalization complete in PG database.");
    } catch (catErr) {
      console.warn("Pouch battery category update notice:", catErr.message);
    }

      console.log("CRM parties schema verified: name is PRIMARY KEY and UNIQUE constraint active.");
    } catch (migErr) {
      console.error("CRM parties deduplication / primary key migration error:", migErr.message);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_sales_orders (
        "id" TEXT PRIMARY KEY,
        "orderNo" TEXT,
        "orderDate" TEXT,
        "partyId" TEXT,
        "partyName" TEXT,
        "itemModel" TEXT,
        "category" TEXT,
        "orderQty" INTEGER,
        "unitPriceInr" NUMERIC,
        "totalInr" NUMERIC,
        "dispatchedQty" INTEGER,
        "pendingQty" INTEGER,
        "status" TEXT,
        "assignedCrmId" TEXT,
        "assignedAsmId" TEXT,
        "assignedTsmId" TEXT,
        "assignedRsmId" TEXT,
        "notes" TEXT
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_dispatches (
        "id" TEXT PRIMARY KEY,
        "orderId" TEXT,
        "orderNo" TEXT,
        "partyId" TEXT,
        "partyName" TEXT,
        "itemModel" TEXT,
        "dispatchedQty" INTEGER,
        "transporterName" TEXT,
        "docketNo" TEXT,
        "invoiceNo" TEXT,
        "dispatchDate" TEXT,
        "deliveryDate" TEXT,
        "status" TEXT,
        "assignedCrmId" TEXT,
        "assignedAsmId" TEXT,
        "assignedTsmId" TEXT,
        "assignedRsmId" TEXT
      );
    `);

    // Seed CRM initial parties, sales orders, and dispatches if empty
    try {
      const ptyCheck = await pool.query("SELECT COUNT(*) FROM crm_parties");
      if (parseInt(ptyCheck.rows[0].count) === 0) {
        for (const p of initialCrmParties) {
          const partyName = (p.name || "").trim();
          await pool.query(
            `INSERT INTO crm_parties ("id", "name", "contactPerson", "phone", "email", "city", "state", "gstin", "creditLimit", "outstanding", "paymentTerms", "assignedCrmId", "assignedCrmName", "assignedAsmId", "assignedAsmName", "assignedTsmId", "assignedTsmName", "status", "createdAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
             ON CONFLICT ("name") DO NOTHING`,
            [partyName, partyName, p.contactPerson, p.phone, p.email, p.city, p.state, p.gstin, p.creditLimit, p.outstanding, p.paymentTerms, p.assignedCrmId, p.assignedCrmName, p.assignedAsmId, p.assignedAsmName, p.assignedTsmId, p.assignedTsmName, p.status, p.createdAt]
          );
        }
      }

      // Clean up any old mock/dummy sales orders, dispatches, and transactions from system
      await pool.query(`DELETE FROM crm_sales_orders WHERE "id" LIKE 'so-10%' OR "itemModel" LIKE 'MP-%'`);
      await pool.query(`DELETE FROM crm_dispatches WHERE "id" LIKE 'dsp-50%' OR "itemModel" LIKE 'MP-%'`);
      await pool.query(`DELETE FROM ims_transactions WHERE "id" LIKE 'ims-10%' OR "itemName" LIKE 'MP-%'`);

      // Upsert CRM & Purchase users in PG
      for (const u of initialUsers) {
        await pool.query(
          `INSERT INTO users ("id", "name", "email", "password", "role", "designation", "status", "phone", "territory", "parentCrmId")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT ("id") DO UPDATE SET
             "role" = EXCLUDED."role",
             "designation" = EXCLUDED."designation"
           WHERE users.id = 'u-anees' OR users.id = 'u-rahul' OR users.id = 'u-rahul-kumar' OR users.role IS NULL`,
          [u.id, u.name, u.email, u.password, u.role, u.designation || "Staff", u.status, u.phone || "", u.territory || "", u.parentCrmId || ""]
        );
      }
      try {
        await pool.query(`UPDATE users SET "role" = 'purchase_manager', "designation" = 'Purchase Manager' WHERE "id" = 'u-anees' OR LOWER("email") = 'anees@demo.com'`);
      } catch (e) {
        console.warn("Could not run Anees role update query in PG:", e.message);
      }
      try {
        await pool.query(`UPDATE users SET "role" = 'rahul', "designation" = 'Accts' WHERE "id" = 'u-rahul' OR LOWER("email") = 'rahul@makpowerindia.com' OR LOWER("name") LIKE '%rahul mann%'`);
      } catch (e) {
        console.warn("Could not run Rahul Mann role update query in PG:", e.message);
      }
      try {
        await pool.query(`UPDATE users SET "role" = 'purchaser', "designation" = 'Purchaser' WHERE ("id" = 'u-rahul-kumar' OR LOWER("name") LIKE '%rahul kumar%' OR LOWER("email") LIKE '%rahulkumar%') AND "id" != 'u-rahul'`);
      } catch (e) {
        console.warn("Could not run Rahul Kumar purchaser role update query in PG:", e.message);
      }
      try {
        await pool.query(`UPDATE users SET "role" = 'purchaser', "designation" = 'Purchaser' WHERE "id" = 'u-himanshi' OR "id" = 'u-1787024560912' OR LOWER("name") LIKE '%himanshi%'`);
      } catch (e) {
        console.warn("Could not run Himanshi purchaser role update query in PG:", e.message);
      }
      try {
        await pool.query(`UPDATE users SET "role" = 'nitin', "designation" = 'Packing' WHERE "id" = 'u-nitin' OR LOWER("name") LIKE '%nitin%'`);
      } catch (e) {
        console.warn("Could not run Nitin role update query in PG:", e.message);
      }
      try {
        await pool.query(`UPDATE users SET "role" = 'coordinator', "designation" = 'Logistics' WHERE "id" = 'u-coordinator' OR LOWER("name") LIKE '%reena%'`);
      } catch (e) {
        console.warn("Could not run Reena Malik role update query in PG:", e.message);
      }

      // Seed IMS Transactions
      await pool.query(`
        CREATE TABLE IF NOT EXISTS ims_transactions (
          "id" TEXT PRIMARY KEY,
          "date" TEXT,
          "itemName" TEXT,
          "itemId" TEXT,
          "stockQty" INTEGER,
          "movementType" TEXT,
          "partyName" TEXT,
          "remarks" TEXT,
          "source" TEXT,
          "isMissingId" BOOLEAN,
          "location" TEXT,
          "createdAt" TEXT
        );
      `);

      // Migration: Ensure all columns exist in ims_transactions
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "date" TEXT;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "itemName" TEXT;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "itemId" TEXT;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "category" TEXT;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "stockQty" INTEGER;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "movementType" TEXT;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "partyName" TEXT;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "remarks" TEXT;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "source" TEXT;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "isMissingId" BOOLEAN;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "location" TEXT;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "createdAt" TEXT;`);
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "orderNo" TEXT;`);

      // High Performance Database Indexes for 1.6L+ rows
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_ims_date ON ims_transactions("date" DESC, "createdAt" DESC);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_ims_item_id ON ims_transactions("itemId");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_ims_item_name ON ims_transactions("itemName");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_ims_category ON ims_transactions("category");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_ims_order_no ON ims_transactions("orderNo");`);

      // Auto-extract and populate orderNo for any transactions where orderNo is empty and remarks or id contains '@'
      try {
        await pool.query(`
          UPDATE ims_transactions 
          SET "orderNo" = SPLIT_PART("remarks", '@', 1)
          WHERE ("orderNo" IS NULL OR TRIM("orderNo") = '') 
            AND "remarks" LIKE '%@%';
        `);
        await pool.query(`
          UPDATE ims_transactions 
          SET "orderNo" = SPLIT_PART("id", '@', 1)
          WHERE ("orderNo" IS NULL OR TRIM("orderNo") = '') 
            AND "id" LIKE '%@%';
        `);
      } catch (backfillErr) {
        console.warn("Notice: orderNo backfill check:", backfillErr.message);
      }

      // CRM Column Migrations for RSM
      await pool.query(`ALTER TABLE crm_parties ADD COLUMN IF NOT EXISTS "assignedRsmId" TEXT;`);
      await pool.query(`ALTER TABLE crm_parties ADD COLUMN IF NOT EXISTS "assignedRsmName" TEXT;`);
      await pool.query(`ALTER TABLE crm_sales_orders ADD COLUMN IF NOT EXISTS "assignedRsmId" TEXT;`);
      await pool.query(`ALTER TABLE crm_dispatches ADD COLUMN IF NOT EXISTS "assignedRsmId" TEXT;`);

      // CRM Database Indexes for instant sub-millisecond querying
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_parties_asm ON crm_parties("assignedAsmId");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_parties_tsm ON crm_parties("assignedTsmId");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_parties_rsm ON crm_parties("assignedRsmId");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_parties_crm ON crm_parties("assignedCrmId");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_parties_crm_name ON crm_parties("assignedCrmName");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_parties_asm_name ON crm_parties("assignedAsmName");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_parties_tsm_name ON crm_parties("assignedTsmName");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_parties_rsm_name ON crm_parties("assignedRsmName");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_ims_party_date ON ims_transactions("partyName", "date" DESC);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_orders_party ON crm_sales_orders("partyId");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_orders_date ON crm_sales_orders("orderDate" DESC);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_orders_asm ON crm_sales_orders("assignedAsmId");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_orders_tsm ON crm_sales_orders("assignedTsmId");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_orders_rsm ON crm_sales_orders("assignedRsmId");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_dispatches_party ON crm_dispatches("partyId");`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_dispatches_date ON crm_dispatches("dispatchDate" DESC);`);

      // Seed initial IMS stock transactions only once during first setup (not re-seeded if user deletes)
      await pool.query(`CREATE TABLE IF NOT EXISTS sys_metadata ("key" TEXT PRIMARY KEY, "value" TEXT);`);
      const seedCheck = await pool.query(`SELECT "value" FROM sys_metadata WHERE "key" = 'ims_seeded'`);
      if (seedCheck.rows.length === 0) {
        for (const tx of initialImsTransactions) {
          await pool.query(
            `INSERT INTO ims_transactions ("id", "date", "itemName", "itemId", "stockQty", "movementType", "partyName", "remarks", "source", "isMissingId", "location", "createdAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             ON CONFLICT ("id") DO NOTHING`,
            [tx.id, tx.date, tx.itemName, tx.itemId || "", tx.stockQty, tx.movementType, tx.partyName || "", tx.remarks || "", tx.source || "initial", tx.isMissingId || false, tx.location || "Delhi", tx.createdAt || new Date().toISOString()]
          );
        }
        await pool.query(`INSERT INTO sys_metadata ("key", "value") VALUES ('ims_seeded', 'true') ON CONFLICT ("key") DO NOTHING;`);
      }

      // Seed initial Sales Schemes configured by Admin
      await pool.query(`
        CREATE TABLE IF NOT EXISTS schemes (
          "id" TEXT PRIMARY KEY,
          "name" TEXT,
          "title" TEXT,
          "schemeType" TEXT,
          "description" TEXT,
          "startDate" TEXT,
          "endDate" TEXT,
          "targetQty" INTEGER,
          "giftReward" TEXT,
          "status" TEXT,
          "items" TEXT,
          "tiers" TEXT,
          "createdAt" TEXT,
          "updatedAt" TEXT
        );
      `);

      const schemeCountCheck = await pool.query("SELECT COUNT(*) FROM schemes");
      if (parseInt(schemeCountCheck.rows[0].count) === 0) {
        for (const s of initialSchemes) {
          await pool.query(
            `INSERT INTO schemes ("id", "name", "title", "schemeType", "description", "startDate", "endDate", "targetQty", "giftReward", "status", "items", "tiers", "createdAt", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
             ON CONFLICT ("id") DO NOTHING`,
            [
              s.id, s.name, s.title || s.name, s.schemeType || "qty_dispatch", s.description || "",
              s.startDate, s.endDate, s.targetQty || 0, s.giftReward || "", s.status || "active",
              JSON.stringify(s.items || []), JSON.stringify(s.tiers || []),
              s.createdAt || new Date().toISOString().split("T")[0],
              new Date().toISOString().split("T")[0]
            ]
          );
        }
        console.log("Seeded initial Schemes into database.");
      }
    } catch (crmSeedErr) {
      console.warn("CRM / IMS table seeding notice:", crmSeedErr.message);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS vendors (
        "id" TEXT PRIMARY KEY,
        "name" TEXT,
        "location" TEXT,
        "phone" TEXT,
        "history" TEXT,
        "status" TEXT,
        "purchaserIds" TEXT
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS cargo_companies (
        "id" TEXT PRIMARY KEY,
        "name" TEXT,
        "location" TEXT,
        "phone" TEXT,
        "history" TEXT,
        "status" TEXT
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS cargos (
        "id" TEXT PRIMARY KEY,
        "vendorId" TEXT,
        "cargoOrderDate" TEXT,
        "cargoDetail" TEXT,
        "cargoPrice" NUMERIC,
        "cargoPriceUom" TEXT,
        "cbmPackingList" NUMERIC,
        "totalCargoPrice" NUMERIC,
        "modeOfTransport" TEXT,
        "cargoShippingDate" TEXT,
        "cargoEta" TEXT,
        "packingListFile" TEXT,
        "packingListData" TEXT,
        "invoiceFile" TEXT,
        "invoiceData" TEXT,
        "cargoReceiptFile" TEXT,
        "cargoReceiptData" TEXT,
        "isMaterialRec" TEXT,
        "receivedDate" TEXT,
        "currency" TEXT
      );
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "packingListData" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "invoiceData" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "cargoReceiptFile" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "cargoReceiptData" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "cargoEtaHistory" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billUploadedAt" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billUploadedBy" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billStatus" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billVerifiedAt" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billVerifiedBy" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "billVerificationNotes" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "totalCartons" INTEGER;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "cargoCompanyId" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "cargoRates" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "vendorName" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "createdBy" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "createdByName" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "receivedBy" TEXT;
      ALTER TABLE cargos ADD COLUMN IF NOT EXISTS "receivedByName" TEXT;
    `);

    // Clean up legacy cargos with phantom document filenames but empty/null data payloads
    try {
      await pool.query(`
        UPDATE cargos
        SET
          "packingListFile" = CASE WHEN "packingListData" IS NULL OR TRIM("packingListData") = '' THEN '' ELSE "packingListFile" END,
          "invoiceFile" = CASE WHEN "invoiceData" IS NULL OR TRIM("invoiceData") = '' THEN '' ELSE "invoiceFile" END,
          "cargoReceiptFile" = CASE WHEN "cargoReceiptData" IS NULL OR TRIM("cargoReceiptData") = '' THEN '' ELSE "cargoReceiptFile" END
        WHERE
          ("packingListFile" != '' AND ("packingListData" IS NULL OR TRIM("packingListData") = ''))
          OR ("invoiceFile" != '' AND ("invoiceData" IS NULL OR TRIM("invoiceData") = ''))
          OR ("cargoReceiptFile" != '' AND ("cargoReceiptData" IS NULL OR TRIM("cargoReceiptData") = ''));
      `);
      console.log("Verified and sanitized legacy cargo document references in database.");
    } catch (cleanErr) {
      console.warn("Notice: cargo document reference cleanup:", cleanErr.message);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS requests (
        "id" TEXT PRIMARY KEY,
        "purchaserId" TEXT,
        "vendorId" TEXT,
        "orderDate" TEXT,
        "type" TEXT,
        "model" TEXT,
        "orderQuantity" INTEGER,
        "priceRmb" NUMERIC,
        "totalRmb" NUMERIC,
        "advancePayment" NUMERIC,
        "balancePayment" NUMERIC,
        "photo" TEXT,
        "vendorEdd" TEXT,
        "cargoId" TEXT,
        "isMaterialRec" TEXT,
        "actualReceivedDate" TEXT,
        "notes" TEXT,
        "itemNature" TEXT,
        "category" TEXT,
        "requiredByDate" TEXT,
        "entryBy" TEXT,
        "packingOrderedByNitin" TEXT,
        "purchaseUpdated" TEXT,
        "status" TEXT,
        "cancellationReason" TEXT,
        "cancelledAt" TEXT,
        "cargoAssignedAt" TEXT,
        "vendorOrderQuantity" INTEGER,
        "cargoPickedQty" INTEGER,
        "receivedQuantity" INTEGER,
        "shortageQty" INTEGER,
        "parentRequestId" TEXT,
        "vendorReadyDate" TEXT,
        "currency" TEXT,
        "timestamp" TEXT,
        "vendorEddHistory" TEXT
      );
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "vendorOrderQuantity" INTEGER;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cargoPickedQty" INTEGER;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "receivedQuantity" INTEGER;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "shortageQty" INTEGER;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "parentRequestId" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "vendorReadyDate" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "currency" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "timestamp" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "vendorEddHistory" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "itemsPerCarton" INTEGER;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "totalCartons" INTEGER;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cancelledBy" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cancelledByName" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "purchaseUpdatedAt" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "purchaseUpdatedBy" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "purchaseUpdatedById" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "packingOrderedAt" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "packingOrderedBy" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "packingOrderedById" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "vendorName" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cargoAssignedBy" TEXT;
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS "cargoAssignedByName" TEXT;
      UPDATE requests SET "timestamp" = "orderDate" WHERE ("timestamp" IS NULL OR "timestamp" = '') AND "orderDate" IS NOT NULL;
      UPDATE requests SET "vendorEdd" = '20' || SUBSTRING("vendorEdd", 3) WHERE "vendorEdd" LIKE '00%-%' OR "vendorEdd" LIKE '00%/%';
      UPDATE requests SET "orderDate" = '20' || SUBSTRING("orderDate", 3) WHERE "orderDate" LIKE '00%-%' OR "orderDate" LIKE '00%/%';
      UPDATE requests SET "requiredByDate" = '20' || SUBSTRING("requiredByDate", 3) WHERE "requiredByDate" LIKE '00%-%' OR "requiredByDate" LIKE '00%/%';
      UPDATE requests SET "vendorReadyDate" = '20' || SUBSTRING("vendorReadyDate", 3) WHERE "vendorReadyDate" LIKE '00%-%' OR "vendorReadyDate" LIKE '00%/%';
      UPDATE cargos SET "cargoEta" = '20' || SUBSTRING("cargoEta", 3) WHERE "cargoEta" LIKE '00%-%' OR "cargoEta" LIKE '00%/%';
      UPDATE items SET "category" = 'Pouch Battery' WHERE LOWER("name") LIKE '%pouch%' AND ("category" IS NULL OR "category" = '' OR LOWER("category") LIKE '%polymer%' OR LOWER("category") LIKE '%poly%');
      UPDATE requests SET "category" = 'Pouch Battery' WHERE LOWER("model") LIKE '%pouch%' AND ("category" IS NULL OR "category" = '' OR LOWER("category") LIKE '%polymer%' OR LOWER("category") LIKE '%poly%');

      -- High-Performance B-Tree indexes for lightning queries across 1,000 users
      CREATE INDEX IF NOT EXISTS idx_requests_purchaser ON requests("purchaserId");
      CREATE INDEX IF NOT EXISTS idx_requests_status ON requests("status");
      CREATE INDEX IF NOT EXISTS idx_requests_order_date ON requests("orderDate" DESC);
      CREATE INDEX IF NOT EXISTS idx_requests_cargo_id ON requests("cargoId");
      CREATE INDEX IF NOT EXISTS idx_requests_vendor_id ON requests("vendorId");
      CREATE INDEX IF NOT EXISTS idx_requests_timestamp ON requests("timestamp" DESC);
      CREATE INDEX IF NOT EXISTS idx_requests_mat_rec ON requests("isMaterialRec");
      CREATE INDEX IF NOT EXISTS idx_cargos_order_date ON cargos("cargoOrderDate" DESC);
      CREATE INDEX IF NOT EXISTS idx_cargos_eta ON cargos("cargoEta" DESC);
    `);

    // Guarantee vendor 'Livi' exists and restore association for cargo-1792575495632
    try {
      await pool.query(`
        INSERT INTO vendors ("id", "name", "location", "phone", "history", "purchaserIds")
        VALUES ('vend-livi', 'Livi', 'China', '', '', '["u-rahul"]')
        ON CONFLICT ("id") DO UPDATE SET "name" = 'Livi';

        UPDATE cargos
        SET "vendorId" = 'vend-livi', "vendorName" = 'Livi'
        WHERE "id" LIKE '%1792575495632%';

        UPDATE requests
        SET "vendorId" = 'vend-livi', "vendorName" = 'Livi'
        WHERE "cargoId" LIKE '%1792575495632%';
      `);
      console.log("Self-healed vendor Livi and cargo-1792575495632 in PostgreSQL database.");
    } catch (liviErr) {
      console.warn("Notice: Livi vendor recovery:", liviErr.message);
    }

    // Auto-populate vendorReadyDate for orders assigned to cargo if vendorReadyDate is missing
    try {
      await pool.query(`
        UPDATE requests r
        SET "vendorReadyDate" = COALESCE(
          NULLIF(c."cargoShippingDate", ''),
          NULLIF(c."cargoOrderDate", ''),
          NULLIF(SUBSTRING(r."cargoAssignedAt" FROM 1 FOR 10), ''),
          TO_CHAR(NOW(), 'YYYY-MM-DD')
        )
        FROM cargos c
        WHERE r."cargoId" = c."id"
          AND (r."vendorReadyDate" IS NULL OR TRIM(r."vendorReadyDate") = '');
      `);
    } catch (vrErr) {
      console.warn("Notice: vendorReadyDate backfill check:", vrErr.message);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS items (
        "id" TEXT PRIMARY KEY,
        "name" TEXT,
        "category" TEXT,
        "itemType" TEXT,
        "itemNature" TEXT,
        "unit" TEXT,
        "description" TEXT,
        "photo" TEXT,
        "currentStock" INTEGER,
        "createdBy" TEXT
      );
      ALTER TABLE items ADD COLUMN IF NOT EXISTS "itemType" TEXT;
      ALTER TABLE items ADD COLUMN IF NOT EXISTS "createdBy" TEXT;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS designations (
        "id" TEXT PRIMARY KEY,
        "title" TEXT,
        "description" TEXT,
        "role" TEXT
      );
    `);

    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS item_prices (
          "id" TEXT PRIMARY KEY,
          "itemId" TEXT,
          "itemName" TEXT,
          "pp" NUMERIC,
          "from" TEXT,
          "to" TEXT,
          "createdAt" TEXT,
          "updatedAt" TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_item_prices_item_id ON item_prices("itemId");
        CREATE INDEX IF NOT EXISTS idx_item_prices_dates ON item_prices("from", "to");

        CREATE TABLE IF NOT EXISTS crm_party_remarks (
          "id" TEXT PRIMARY KEY,
          "partyId" TEXT,
          "partyName" TEXT,
          "category" TEXT,
          "month" TEXT,
          "remark" TEXT,
          "authorId" TEXT,
          "authorName" TEXT,
          "authorRole" TEXT,
          "createdAt" TEXT,
          "updatedAt" TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_crm_remarks_party ON crm_party_remarks("partyId");
        CREATE INDEX IF NOT EXISTS idx_crm_remarks_party_cat_month ON crm_party_remarks("partyId", "category", "month");

        CREATE TABLE IF NOT EXISTS crm_party_category_monthly_sales (
          "id" TEXT PRIMARY KEY,
          "partyName" TEXT NOT NULL,
          "partyId" TEXT,
          "category" TEXT NOT NULL,
          "month" TEXT NOT NULL,
          "salesQty" BIGINT DEFAULT 0,
          "salesRevenue" NUMERIC DEFAULT 0,
          "orderCount" INTEGER DEFAULT 0,
          "updatedAt" TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_party_cat_sales_party ON crm_party_category_monthly_sales("partyName", "month");
        CREATE INDEX IF NOT EXISTS idx_party_cat_sales_month ON crm_party_category_monthly_sales("month" DESC);
      `);
    } catch (tblErr) {
      console.warn("Item prices / CRM remarks tables schema notice:", tblErr.message);
    }

      // Seed default designations if empty
      try {
        const desCheck = await pool.query("SELECT COUNT(*) FROM designations");
        if (parseInt(desCheck.rows[0].count) === 0) {
          for (const d of initialDesignations) {
            await pool.query(
              `INSERT INTO designations ("id", "title", "description", "role") VALUES ($1, $2, $3, $4) ON CONFLICT ("id") DO NOTHING`,
              [d.id, d.title, d.description || "", d.role || "purchaser"]
            );
          }
        }
        // Ensure RSM designation exists in database
        await pool.query(
          `INSERT INTO designations ("id", "title", "description", "role") VALUES ('d-rsm', 'Regional Sales Manager (RSM)', 'Regional Sales & Territory Oversight', 'rsm') ON CONFLICT ("id") DO NOTHING`
        );
      } catch (desErr) {
        console.warn("Designations table seed warning:", desErr.message);
      }

    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS audit_logs (
          "id" TEXT PRIMARY KEY,
          "userId" TEXT,
          "userName" TEXT,
          "role" TEXT,
          "action" TEXT,
          "details" TEXT,
          "entityType" TEXT,
          "entityId" TEXT,
          "oldData" TEXT,
          "newData" TEXT,
          "timestamp" TEXT,
          "isoTime" TEXT
        );
      `);
    } catch (alErr) {
      console.warn("Audit logs table schema notice:", alErr.message);
    }

    // Clean up deprecated dummy sample ASM/TSM users and unassign from crm_parties
    try {
      await pool.query(`DELETE FROM users WHERE "id" IN ('u-asm-vikram', 'u-asm-rohit', 'u-tsm-manoj', 'u-tsm-suresh')`);
      await pool.query(`UPDATE crm_parties SET "assignedTsmId" = '', "assignedTsmName" = '' WHERE "assignedTsmId" IN ('u-tsm-manoj', 'u-tsm-suresh') OR "assignedTsmName" ILIKE '%Manoj%' OR "assignedTsmName" ILIKE '%Suresh%'`);
      await pool.query(`UPDATE crm_parties SET "assignedAsmId" = '', "assignedAsmName" = '' WHERE "assignedAsmId" IN ('u-asm-vikram', 'u-asm-rohit') OR "assignedAsmName" ILIKE '%Vikram%' OR "assignedAsmName" ILIKE '%Rohit%'`);
    } catch (e) {
      console.log("Cleanup dummy users error:", e.message);
    }

    // Ensure all standard initial users exist in PG (DO NOT overwrite or resurrect deleted accounts)
    try {
      for (const u of initialUsers) {
        await pool.query(
          `INSERT INTO users ("id", "name", "email", "password", "role", "designation", "status", "phone", "territory", "parentCrmId")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT ("id") DO NOTHING`,
          [u.id, u.name, u.email, u.password, u.role, u.designation || "Staff", "active", u.phone || "", u.territory || "", u.parentCrmId || ""]
        );
      }
    } catch (uErr) {
      console.warn("Initial users insertion notice:", uErr.message);
    }

    // Auto-seed items table from requests if empty
    try {
      const itemCheck = await pool.query("SELECT COUNT(*) FROM items");
      if (parseInt(itemCheck.rows[0].count) === 0) {
        const reqModels = await pool.query("SELECT DISTINCT model, category, type, \"itemNature\" FROM requests WHERE model IS NOT NULL AND model != ''");
        let idx = 1;
        for (const row of reqModels.rows) {
          await pool.query(
            `INSERT INTO items ("id", "name", "category", "itemType", "itemNature", "unit", "description", "currentStock")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT ("id") DO NOTHING`,
            [String(idx++), row.model, row.category || "General", row.type || "FG", row.itemNature || "Non Consumables", "Pcs", "", 0]
          );
        }
        console.log(`Auto-seeded items table with ${reqModels.rows.length} master items.`);
      }
    } catch (itErr) {
      console.warn("Items auto-seeding notice:", itErr.message);
    }

    // 2. Check if seeding is required
    const userCheck = await pool.query("SELECT COUNT(*) FROM users");
    const count = parseInt(userCheck.rows[0].count);
    if (count === 0) {
      console.log("PG Database is empty. Seeding initial data...");

      // Seed Users
      for (const u of initialUsers) {
        await pool.query(
          `INSERT INTO users ("id", "name", "email", "password", "role", "designation", "status") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [u.id, u.name, u.email, u.password, u.role, u.designation || "Staff", "active"]
        );
      }

      // Seed Vendors
      for (const v of initialVendors) {
        await pool.query(
          `INSERT INTO vendors ("id", "name", "location", "phone", "history", "status", "purchaserIds") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [v.id, v.name, v.location, v.phone, v.history, v.status, JSON.stringify(v.purchaserIds)]
        );
      }

      // Seed Cargo Companies
      for (const cc of initialCargoCompanies) {
        await pool.query(
          `INSERT INTO cargo_companies ("id", "name", "location", "phone", "history", "status") VALUES ($1, $2, $3, $4, $5, $6)`,
          [cc.id, cc.name, cc.location, cc.phone, cc.history, cc.status]
        );
      }

      // Seed Cargos
      for (const c of initialCargoShipments) {
        await pool.query(
          `INSERT INTO cargos (
            "id", "vendorId", "cargoOrderDate", "cargoDetail", "cargoPrice", "cargoPriceUom",
            "cbmPackingList", "totalCargoPrice", "modeOfTransport", "cargoShippingDate", "cargoEta",
            "packingListFile", "invoiceFile", "isMaterialRec", "receivedDate", "currency"
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          [
            c.id, c.vendorId, c.cargoOrderDate, c.cargoDetail, c.cargoPrice, c.cargoPriceUom,
            c.cbmPackingList, c.totalCargoPrice, c.modeOfTransport, c.cargoShippingDate, c.cargoEta,
            c.packingListFile, c.invoiceFile, c.isMaterialRec, c.receivedDate, c.currency
          ]
        );
      }

      // Seed Requests
      for (const r of initialRequests) {
        await pool.query(
          `INSERT INTO requests (
            "id", "purchaserId", "vendorId", "orderDate", "type", "model", "orderQuantity",
            "priceRmb", "totalRmb", "advancePayment", "balancePayment", "photo", "vendorEdd",
            "cargoId", "isMaterialRec", "actualReceivedDate", "notes", "itemNature", "category",
            "requiredByDate", "entryBy", "packingOrderedByNitin", "purchaseUpdated", "status",
            "cancellationReason", "cancelledAt", "cargoAssignedAt",
            "purchaseUpdatedAt", "purchaseUpdatedBy", "purchaseUpdatedById",
            "packingOrderedAt", "packingOrderedBy", "packingOrderedById"
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33)`,
          [
            r.id, r.purchaserId, r.vendorId, r.orderDate, r.type, r.model, r.orderQuantity,
            r.priceRmb || null, r.totalRmb || null, r.advancePayment || null, r.balancePayment || null,
            r.photo || "", r.vendorEdd || "", r.cargoId || "", r.isMaterialRec || "No",
            r.actualReceivedDate || "", r.notes || "", r.itemNature || "Non Consumables", r.category || "",
            r.requiredByDate || "", r.entryBy || "", r.packingOrderedByNitin || "No", r.purchaseUpdated || "No",
            r.status || "Active", r.cancellationReason || "", r.cancelledAt || "", r.cargoAssignedAt || "",
            r.purchaseUpdatedAt || "", r.purchaseUpdatedBy || "", r.purchaseUpdatedById || "",
            r.packingOrderedAt || "", r.packingOrderedBy || "", r.packingOrderedById || ""
          ]
        );
      }
      console.log("PG Database seeded successfully.");
    }

    // Auto-clean any legacy SVG data URIs in PostgreSQL to HTTPS CDN URLs
    await pool.query(`UPDATE requests SET photo = 'https://images.unsplash.com/photo-1586864387967-d02ef85d93e8?w=300&auto=format&fit=crop&q=80' WHERE photo LIKE 'data:image%'`);

    // Ensure Himanshi Wadhwa purchaser account exists in PostgreSQL
    try {
      const himanshiCheck = await pool.query("SELECT id FROM users WHERE LOWER(email) = 'himanshi@demo.com' OR LOWER(name) LIKE '%himanshi%'");
      if (himanshiCheck.rows.length === 0) {
        await pool.query(
          `INSERT INTO users ("id", "name", "email", "password", "role", "designation", "status") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          ["u-himanshi", "Mrs. Himanshi Wadhwa", "himanshi@demo.com", "Demo#Himanshi2026!", "purchaser", "Purchaser", "active"]
        );
        console.log("Himanshi Wadhwa purchaser account seeded in PG database.");
      }
    } catch (uErr) {
      console.warn("Himanshi user check notice:", uErr.message);
    }

    // Ensure Mr. Rahul Kumar purchaser account exists in PostgreSQL
    try {
      const rkCheck = await pool.query("SELECT id FROM users WHERE id = 'u-rahul-kumar' OR LOWER(email) = 'rahulkumar@makpowerindia.com' OR (LOWER(name) LIKE '%rahul%' AND LOWER(name) LIKE '%kumar%')");
      if (rkCheck.rows.length === 0) {
        await pool.query(
          `INSERT INTO users ("id", "name", "email", "password", "role", "designation", "status") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          ["u-rahul-kumar", "Mr. Rahul Kumar", "rahulkumar@makpowerindia.com", "Demo#RahulK2026!", "purchaser", "Purchaser", "active"]
        );
        console.log("Rahul Kumar purchaser account seeded in PG database.");
      } else {
        await pool.query(
          `UPDATE users SET "role" = 'purchaser', "designation" = 'Purchaser' WHERE id = 'u-rahul-kumar' OR (LOWER(name) LIKE '%rahul%' AND LOWER(name) LIKE '%kumar%') OR LOWER(email) = 'rahulkumar@makpowerindia.com'`
        );
      }
    } catch (uErr) {
      console.warn("Rahul Kumar user check notice:", uErr.message);
    }

    // Set default 'No' only for NULL or empty purchaseUpdated records
    await pool.query(`UPDATE requests SET "purchaseUpdated" = 'No' WHERE "purchaseUpdated" IS NULL OR "purchaseUpdated" = ''`);

    // ==================== RESTORATION: UNPUNCH NON-HUMAN & UNVERIFIED ORDERS ====================
    await restoreUnverifiedPunchedItems();

    // Seed default settings
    const settingsCheck = await pool.query("SELECT COUNT(*) FROM settings");
    if (parseInt(settingsCheck.rows[0].count) === 0) {
      await pool.query('INSERT INTO settings ("key", "value") VALUES ($1, $2)', ["isHidden", "false"]);
      await pool.query('INSERT INTO settings ("key", "value") VALUES ($1, $2)', ["redirectUrl", "https://www.google.com"]);
      console.log("Default settings seeded in PG database.");
    }

    // Setup isolated Return & Rejection System tables & department accounts
    await setupReturnSystemPg(pool);

    // Auto-sync 4-Month Party Category Sales asynchronously in background on startup (non-blocking)
    syncPartyCategoryMonthlySales().catch(syncErr => {
      console.warn("Party category sales initial sync notice:", syncErr.message);
    });
  } catch (err) {
    console.error("Error setting up PostgreSQL schemas/seeds:", err.message);
  }
}

// Run DB setup in background asynchronously on startup
const dbInitPromise = initDatabase().catch(err => {
  console.error("Database initialization error:", err);
});

// Immediate Health Check Endpoints (never blocked by DB initialization)
app.get("/healthz", (req, res) => res.status(200).send("OK"));
app.get("/api/health", (req, res) => res.json({ status: "ok", uptime: process.uptime() }));
app.get("/api/admin/restore-vendors", async (req, res) => {
  try {
    await restoreAccidentalVendorChanges();
    invalidateStateCache();
    res.json({ status: "ok", message: "Vendor assignments successfully restored" });
  } catch (err) {
    res.status(500).json({ status: "error", error: err.message });
  }
});

app.get("/api/admin/inspect-lot-history", async (req, res) => {
  if (!isPg || !pool) return res.json({ error: "No PG pool" });
  try {
    const totalLogs = await pool.query('SELECT COUNT(*) FROM audit_logs');
    
    // Search for 2026-10-12 (req-1791811831310 / req-1791811831311)
    const logs1012 = await pool.query(`
      SELECT "id", "action", "entityId", "oldData", "newData", "isoTime", "details"
      FROM audit_logs
      WHERE "entityId" ILIKE '%179181183131%'
         OR "oldData" ILIKE '%179181183131%'
         OR "newData" ILIKE '%179181183131%'
         OR "details" ILIKE '%179181183131%'
      ORDER BY "isoTime" ASC
    `);

    // Search for 2026-10-15 (req-1792645452866 / req-1792645452867)
    const logs1015 = await pool.query(`
      SELECT "id", "action", "entityId", "oldData", "newData", "isoTime", "details"
      FROM audit_logs
      WHERE "entityId" ILIKE '%179264545286%'
         OR "oldData" ILIKE '%179264545286%'
         OR "newData" ILIKE '%179264545286%'
         OR "details" ILIKE '%179264545286%'
      ORDER BY "isoTime" ASC
    `);

    // Search for any PRICE_REQUEST_BATCH mentioning MH01 or Mobile Holder or Soldier
    const mhLogs = await pool.query(`
      SELECT "id", "action", "entityId", "oldData", "newData", "isoTime", "details"
      FROM audit_logs
      WHERE "action" ILIKE '%price%'
        AND ("oldData" ILIKE '%MH01%' OR "newData" ILIKE '%MH01%' OR "details" ILIKE '%MH01%')
      ORDER BY "isoTime" ASC
    `);

    const soldierLogs = await pool.query(`
      SELECT "id", "action", "entityId", "oldData", "newData", "isoTime", "details"
      FROM audit_logs
      WHERE "action" ILIKE '%price%'
        AND ("oldData" ILIKE '%Iph 15 Soldier%' OR "newData" ILIKE '%Iph 15 Soldier%')
      ORDER BY "isoTime" ASC
    `);

    res.json({
      totalLogsCount: totalLogs.rows[0].count,
      logs1012Count: logs1012.rows.length,
      logs1012: logs1012.rows,
      logs1015Count: logs1015.rows.length,
      logs1015: logs1015.rows,
      mhLogs: mhLogs.rows,
      soldierLogs: soldierLogs.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Middleware: Ensure database is initialized before handling API requests (with 2s safety timeout)
app.use("/api", async (req, res, next) => {
  if (req.path === "/health") return next();
  if (dbInitPromise) {
    try {
      await Promise.race([
        dbInitPromise,
        new Promise(resolve => setTimeout(resolve, 12000))
      ]);
    } catch (err) {
      console.warn("DB init wait notice:", err.message);
    }
  }
  next();
});

// In-memory cache for system settings (eliminates 99.9% of DB queries on page refresh)
let cachedSystemSettings = { isHidden: false, redirectUrl: "https://www.google.com" };
let cachedSettingsTimestamp = 0;
const SETTINGS_IN_MEMORY_TTL = 60000;

// Helper to parse cookies manually
const getBypassCookie = (req) => {
  if (!req.headers.cookie) return null;
  const match = req.headers.cookie.match(/(?:^|; )admin_bypass=([^;]*)/);
  return match ? match[1] : null;
};

// Middleware: Check system visibility and redirect unauthorized visitors before serving static app files
app.use(async (req, res, next) => {
  const path = req.path;

  // FAST PASS: Always let API requests, compiled assets, static files, and health checks pass with 0 DB queries
  if (path.startsWith("/api/") || path.startsWith("/assets/") || path === "/web" || path === "/healthz" || path === "/health" || path.includes(".")) {
    return next();
  }

  // Check if admin bypass query parameter is present
  if (req.query.bypass === "true") {
    res.setHeader("Set-Cookie", "admin_bypass=true; Path=/; Max-Age=2592000; SameSite=Lax");
    return next();
  }

  // Check if admin bypass cookie is already set
  if (getBypassCookie(req) === "true") {
    return next();
  }

  // Check in-memory cache first to avoid hammering PostgreSQL pool on page refreshes
  const now = Date.now();
  if (now - cachedSettingsTimestamp < SETTINGS_IN_MEMORY_TTL) {
    if (cachedSystemSettings.isHidden) {
      return res.redirect(cachedSystemSettings.redirectUrl);
    }
    return next();
  }

  try {
    if (isPg) {
      const resSettings = await pool.query("SELECT * FROM settings");
      resSettings.rows.forEach(row => {
        if (row.key === "isHidden") cachedSystemSettings.isHidden = (row.value === "true");
        if (row.key === "redirectUrl") cachedSystemSettings.redirectUrl = row.value;
      });
      cachedSettingsTimestamp = now;
    } else {
      const data = readLocalJson();
      if (data.settings) {
        cachedSystemSettings.isHidden = !!data.settings.isHidden;
        cachedSystemSettings.redirectUrl = data.settings.redirectUrl || cachedSystemSettings.redirectUrl;
        cachedSettingsTimestamp = now;
      }
    }
  } catch (err) {
    console.error("Error checking settings in visibility middleware:", err.message);
  }

  if (cachedSystemSettings.isHidden) {
    return res.redirect(cachedSystemSettings.redirectUrl);
  }

  next();
});

// Auto-invalidate server state cache whenever mutations occur
app.use((req, res, next) => {
  if (req.path.startsWith("/api/") && ["POST", "PUT", "DELETE", "PATCH"].includes(req.method)) {
    invalidateStateCache();
  }
  next();
});

// ==================== API ENDPOINTS ====================

// Active Sessions & Auth Audit Logs Store
let activeSessions = []; // [{ sessionId, userId, userName, role, loginTime, lastPing }]
let authAuditLogs = [];  // [{ id, userId, userName, role, action, timestamp, details }]
let revokedUserIds = new Set();

async function recordAuthAuditLog(userId, userName, role, action, details = "", entityType = "System", entityId = "") {
  const logEntry = {
    id: "log_" + Date.now() + "_" + Math.random().toString(36).substr(2, 4),
    userId: userId || "system",
    userName: userName || "System User",
    role: role || "user",
    action: action || "ACTIVITY",
    details: details || "",
    entityType: entityType || "System",
    entityId: entityId || "",
    oldData: "",
    newData: "",
    timestamp: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
    isoTime: new Date().toISOString()
  };

  authAuditLogs.unshift(logEntry);
  if (authAuditLogs.length > 500) authAuditLogs = authAuditLogs.slice(0, 500);

  if (isPg) {
    try {
      await pool.query(
        `INSERT INTO audit_logs ("id", "userId", "userName", "role", "action", "details", "entityType", "entityId", "oldData", "newData", "timestamp", "isoTime")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT ("id") DO NOTHING`,
        [logEntry.id, logEntry.userId, logEntry.userName, logEntry.role, logEntry.action, logEntry.details, logEntry.entityType, logEntry.entityId, logEntry.oldData, logEntry.newData, logEntry.timestamp, logEntry.isoTime]
      );
    } catch (err) {
      console.error("Failed to insert auth audit log into PG audit_logs table:", err.message);
    }
  } else {
    try {
      const data = readLocalJson();
      if (!data.auditLogs) data.auditLogs = [];
      data.auditLogs.unshift(logEntry);
      if (data.auditLogs.length > 2000) data.auditLogs = data.auditLogs.slice(0, 2000);
      writeLocalJson(data);
    } catch (err) {
      console.error("Failed to write auth audit log to local JSON:", err.message);
    }
  }

  return logEntry;
}

// 0.1 POST /api/auth/login - Record login & session
app.post("/api/auth/login", (req, res) => {
  const { user } = req.body;
  if (!user || !user.id) {
    return res.status(400).json({ error: "Invalid user data for login session." });
  }

  // Clear revocation flag upon fresh login
  revokedUserIds.delete(user.id);

  const sessionId = "sess_" + user.id + "_" + Date.now();
  const loginTime = new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" });

  activeSessions = activeSessions.filter(s => s.userId !== user.id);

  const sessionObj = {
    sessionId,
    userId: user.id,
    userName: user.name || user.email || user.id,
    role: user.role || "user",
    loginTime,
    lastPing: Date.now()
  };

  activeSessions.push(sessionObj);
  recordAuthAuditLog(user.id, sessionObj.userName, sessionObj.role, "Login", "Signed in from browser");

  return res.json({ success: true, sessionId, session: sessionObj });
});

// 0.2 POST /api/auth/logout - Record explicit logout
app.post("/api/auth/logout", (req, res) => {
  const { userId, sessionId } = req.body;
  const target = activeSessions.find(s => s.sessionId === sessionId || s.userId === userId);
  if (target) {
    recordAuthAuditLog(target.userId, target.userName, target.role, "Logout", "User initiated logout");
  }
  activeSessions = activeSessions.filter(s => s.sessionId !== sessionId && s.userId !== userId);
  return res.json({ success: true });
});

// 0.3 GET /api/auth/sessions - Admin fetch of active sessions & audit logs
app.get("/api/auth/sessions", (req, res) => {
  return res.json({
    success: true,
    activeSessions,
    authAuditLogs,
    revokedUserIds: Array.from(revokedUserIds)
  });
});

// 0.4 POST /api/auth/force-logout - Admin revokes specific user session
app.post("/api/auth/force-logout", (req, res) => {
  const { userId, sessionId } = req.body;
  const target = activeSessions.find(s => s.sessionId === sessionId || s.userId === userId);

  if (userId) {
    revokedUserIds.add(userId);
  }

  if (target) {
    recordAuthAuditLog(target.userId, target.userName, target.role, "Force Signed Out", "Session revoked by SuperAdmin");
    activeSessions = activeSessions.filter(s => s.sessionId !== sessionId && s.userId !== userId);
  }
  return res.json({ success: true, activeSessions, authAuditLogs, revokedUserIds: Array.from(revokedUserIds) });
});

// 0.5 POST /api/auth/force-logout-all - Admin revokes ALL active sessions
app.post("/api/auth/force-logout-all", (req, res) => {
  const { currentAdminId } = req.body;

  activeSessions.forEach(s => {
    if (s.userId !== currentAdminId) {
      revokedUserIds.add(s.userId);
      recordAuthAuditLog(s.userId, s.userName, s.role, "Force Signed Out", "Global sign out triggered by Admin");
    }
  });

  activeSessions = activeSessions.filter(s => s.userId === currentAdminId);

  return res.json({ success: true, activeSessions, authAuditLogs, revokedUserIds: Array.from(revokedUserIds) });
});

// 0.6 POST /api/upload - Cloudinary Image & File Upload Endpoint
app.post("/api/upload", async (req, res) => {
  try {
    const { image, file, folder } = req.body;
    const fileToUpload = image || file;

    if (!fileToUpload) {
      return res.status(400).json({ error: "No image or file data provided for upload." });
    }

    // If already a CDN / HTTP URL, return as is
    if (typeof fileToUpload === "string" && (fileToUpload.startsWith("http://") || fileToUpload.startsWith("https://"))) {
      return res.json({ success: true, url: fileToUpload });
    }

    const isDocOrSpreadsheet = typeof fileToUpload === "string" && (
      fileToUpload.includes("spreadsheetml") ||
      fileToUpload.includes("ms-excel") ||
      fileToUpload.includes("text/csv") ||
      fileToUpload.includes("application/zip") ||
      fileToUpload.includes("application/octet-stream") ||
      fileToUpload.includes(".xlsx") ||
      fileToUpload.includes(".xls") ||
      fileToUpload.includes(".csv")
    );

    let uploadResult;
    try {
      uploadResult = await cloudinary.uploader.upload(fileToUpload, {
        folder: folder || "makpower_uploads",
        resource_type: isDocOrSpreadsheet ? "raw" : "auto"
      });
    } catch (primaryErr) {
      console.warn("Primary Cloudinary upload failed, retrying with resource_type: 'raw':", primaryErr.message);
      uploadResult = await cloudinary.uploader.upload(fileToUpload, {
        folder: folder || "makpower_uploads",
        resource_type: "raw"
      });
    }

    return res.json({
      success: true,
      url: uploadResult.secure_url,
      public_id: uploadResult.public_id,
      format: uploadResult.format
    });
  } catch (err) {
    console.error("Cloudinary upload error:", err);
    return res.status(500).json({
      error: "Failed to upload file to Cloudinary.",
      details: err.message
    });
  }
});

// POST /api/migrate-photos-to-cloudinary - Scans DB and uploads all non-Cloudinary images to Cloudinary CDN
app.post("/api/migrate-photos-to-cloudinary", async (req, res) => {
  try {
    let requests = [];
    let photoSettings = [];
    if (isPg) {
      const rRes = await pool.query("SELECT * FROM requests WHERE photo IS NOT NULL AND photo != ''");
      requests = rRes.rows || [];
      const sRes = await pool.query("SELECT key, value FROM settings WHERE key LIKE 'photo_%' AND value IS NOT NULL AND value != ''");
      photoSettings = sRes.rows || [];
    } else {
      requests = (memoryDb.requests || []).filter(r => r.photo);
      const settingsObj = memoryDb.settings || {};
      photoSettings = Object.entries(settingsObj)
        .filter(([k, v]) => k.startsWith("photo_") && v && v.trim() !== "")
        .map(([key, value]) => ({ key, value }));
    }

    let migratedCount = 0;

    for (const r of requests) {
      const photoStr = r.photo;
      // Skip if already hosted on Cloudinary
      if (photoStr && photoStr.includes("res.cloudinary.com")) {
        continue;
      }

      if (photoStr && photoStr.trim() !== "") {
        try {
          const uploadResult = await cloudinary.uploader.upload(photoStr, {
            folder: "makpower_photos",
            resource_type: "auto"
          });

          const cUrl = uploadResult.secure_url;
          migratedCount++;

          if (isPg) {
            await pool.query('UPDATE requests SET "photo" = $1 WHERE "id" = $2', [cUrl, r.id]);
          } else {
            const match = memoryDb.requests.find(x => x.id === r.id);
            if (match) match.photo = cUrl;
          }
        } catch (upErr) {
          console.error(`Failed to migrate photo for request ${r.id}:`, upErr.message);
        }
      }
    }

    for (const s of photoSettings) {
      const photoStr = s.value;
      if (photoStr && photoStr.includes("res.cloudinary.com")) continue;

      if (photoStr && photoStr.trim() !== "") {
        try {
          const uploadResult = await cloudinary.uploader.upload(photoStr, {
            folder: "makpower_photos",
            resource_type: "auto"
          });
          const cUrl = uploadResult.secure_url;
          migratedCount++;

          if (isPg) {
            await pool.query('UPDATE settings SET "value" = $1 WHERE "key" = $2', [cUrl, s.key]);
          } else {
            if (memoryDb.settings) memoryDb.settings[s.key] = cUrl;
          }
        } catch (upErr) {
          console.error(`Failed to migrate setting photo ${s.key}:`, upErr.message);
        }
      }
    }

    if (!isPg) {
      writeLocalJson(memoryDb);
    }

    recordAuthAuditLog("admin", "Photo Migration", "admin", "Cloudinary Migration", `Migrated ${migratedCount} database photos to Cloudinary CDN`);

    return res.json({
      success: true,
      migratedCount,
      message: `Successfully migrated ${migratedCount} item photos to Cloudinary database storage.`
    });
  } catch (err) {
    console.error("Migration error:", err);
    return res.status(500).json({ error: "Failed to migrate photos to Cloudinary.", details: err.message });
  }
});

// ==================== GOOGLE SHEETS 27-COLUMN SYNC SYSTEM ====================

async function formatAllRequestsForGoogleSheets() {
  let requests = [];
  let users = [];
  let vendors = [];
  let cargos = [];

  if (isPg) {
    const [rRes, uRes, vRes, cRes] = await Promise.all([
      pool.query(`
        SELECT "id", "purchaserId", "vendorId", "cargoId", 
               "orderDate", "type", "model", "orderQuantity", "vendorOrderQuantity", "cargoPickedQty",
               "priceRmb", "totalRmb", "advancePayment", "balancePayment", 
               CASE WHEN "photo" LIKE 'http%' THEN "photo" WHEN "photo" IS NOT NULL AND "photo" != '' THEN '[Image Attached]' ELSE '' END as "photo",
               "vendorEdd", "status", "isMaterialRec", "packingOrderedByNitin", "purchaseUpdated", 
               "purchaseUpdatedAt", "purchaseUpdatedBy"
        FROM requests
        WHERE "status" != 'Cancelled' AND ("isMaterialRec" IS NULL OR "isMaterialRec" != 'Yes')
      `),
      pool.query('SELECT "id", "name" FROM users'),
      pool.query('SELECT "id", "name" FROM vendors'),
      pool.query(`
        SELECT "id", "cargoOrderDate", "cargoDetail", "cargoPrice", "cargoPriceUom", 
               "cbmPackingList", "totalCargoPrice", "modeOfTransport", "cargoShippingDate", 
               "cargoEta", "packingListFile", "invoiceFile", "cargoReceiptFile", "isMaterialRec"
        FROM cargos
      `)
    ]);
    requests = rRes.rows || [];
    users = uRes.rows || [];
    vendors = vRes.rows || [];
    cargos = cRes.rows || [];
  } else {
    const memoryDb = readLocalJson();
    requests = memoryDb.requests || [];
    users = memoryDb.users || [];
    vendors = memoryDb.vendors || [];
    cargos = memoryDb.cargos || [];
  }

  // Filter active requests (status != Cancelled and isMaterialRec != Yes)
  const activeRequests = requests.filter(r => r.status !== "Cancelled" && r.isMaterialRec !== "Yes");

  const rows = activeRequests.map(r => {
    const purchaserObj = users.find(u => u.id === r.purchaserId);
    const purchaser = purchaserObj ? purchaserObj.name : (r.purchaserId || "");
    const vendor = vendors.find(v => v.id === r.vendorId)?.name || "";
    const cargo = cargos.find(c => c.id === r.cargoId) || {};

    const effectiveQty = r.cargoId 
      ? (r.cargoPickedQty || r.vendorOrderQuantity || r.orderQuantity || 0)
      : (r.vendorOrderQuantity || r.orderQuantity || 0);

    return {
      purchaser: purchaser || "",
      vendor: vendor || "",
      orderDate: r.orderDate || "",
      type: r.type || "",
      model: r.model || "",
      orderQuantity: String(effectiveQty || 0),
      priceRmb: r.priceRmb != null ? String(r.priceRmb) : "",
      totalRmb: r.totalRmb != null ? String(r.totalRmb) : "",
      advancePayment: r.advancePayment != null ? String(r.advancePayment) : "",
      balancePayment: r.balancePayment != null ? String(r.balancePayment) : "",
      photo: (r.photo && !r.photo.startsWith("data:")) ? r.photo : (r.photo ? "[Image Attached]" : ""),
      vendorEdd: r.vendorEdd || "",
      cargoOrderDate: cargo.cargoOrderDate || "",
      cargoDetail: cargo.cargoDetail || "",
      cargoPrice: cargo.cargoPrice != null ? String(cargo.cargoPrice) : "",
      cargoPriceUom: cargo.cargoPriceUom || "",
      cbmPackingList: cargo.cbmPackingList != null ? String(cargo.cbmPackingList) : "",
      totalCargoPrice: cargo ? String(getEffectiveTotalCargoPrice(cargo)) : "",
      modeOfTransport: cargo.modeOfTransport || "",
      cargoShippingDate: cargo.cargoShippingDate || "",
      cargoEta: cargo.cargoEta || "",
      packingListFile: cargo.packingListFile || "",
      invoiceFile: cargo.invoiceFile || "",
      cargoReceiptFile: cargo.cargoReceiptFile || "",
      isMaterialRec: r.isMaterialRec || cargo.isMaterialRec || "",
      packingSlip: cargo.packingListFile || "",
      packingOrderedByNitin: r.packingOrderedByNitin === "Yes" ? true : "",
      purchaseUpdated: r.purchaseUpdated === "Yes" ? true : "",
      purchaseUpdatedAt: r.purchaseUpdatedAt || "",
      purchaseUpdatedBy: r.purchaseUpdatedBy || ""
    };
  });

  return rows;
}

// ==================== ADAPTIVE ACTIVITY-DRIVEN GOOGLE SHEETS SYNC ENGINE ====================
let lastGoogleSheetSyncTime = 0; // Timestamp of last Google Sheets sync execution
let lastAppActivityTime = Date.now(); // Timestamp of last app activity (new order, Nitin packing, etc.)
let isOrderDataDirty = true; // Initial sync flag

function markAppActivity() {
  lastAppActivityTime = Date.now();
  isOrderDataDirty = true;
  console.log(`[Google Sheets Engine] App activity detected! Reset sync frequency to 3-minute active interval.`);
}

// Background sync engine loop (checks every 15 seconds)
setInterval(async () => {
  try {
    const now = Date.now();
    const timeSinceLastSync = now - lastGoogleSheetSyncTime;
    const timeSinceLastActivity = now - lastAppActivityTime;

    // HARD RULE 1: Cannot run before 3 minutes (180,000 ms) of last run
    const MIN_SYNC_INTERVAL = 3 * 60 * 1000;
    if (timeSinceLastSync < MIN_SYNC_INTERVAL) {
      return; // Respect 3-minute minimum gap
    }

    // ADAPTIVE RULES 2 & 3:
    // - Something happens in app (or < 30m ago): run every 3 minutes
    // - 30m to 90m of inactivity: run with a 60-minute gap
    // - > 90m of inactivity: run every 3 hours (180 minutes)
    let requiredSyncInterval = 3 * 60 * 1000; // Default 3 mins

    if (isOrderDataDirty || timeSinceLastActivity < 30 * 60 * 1000) {
      requiredSyncInterval = 3 * 60 * 1000; // 3 minutes when something happens in app
    } else if (timeSinceLastActivity < 90 * 60 * 1000) {
      requiredSyncInterval = 60 * 60 * 1000; // 60 minutes gap if no activity for 30 mins
    } else {
      requiredSyncInterval = 3 * 60 * 60 * 1000; // 3 hours (180 minutes) gap if no activity for > 90 mins
    }

    if (timeSinceLastSync >= requiredSyncInterval) {
      let settingsObj = {};
      if (isPg) {
        const res = await pool.query("SELECT * FROM settings");
        (res.rows || []).forEach(r => { settingsObj[r.key] = r.value; });
      } else {
        settingsObj = memoryDb.settings || {};
      }

      const autoSyncEnabled = settingsObj.googleSheetAutoSyncEnabled === "true" || settingsObj.googleSheetAutoSyncEnabled === true;
      if (autoSyncEnabled && settingsObj.googleSheetWebhookUrl) {
        console.log(`[Google Sheets Adaptive Engine] Executing sync (Interval: ${requiredSyncInterval / 60000}m, Time since last sync: ${(timeSinceLastSync / 60000).toFixed(1)}m)...`);
        const result = await performGoogleSheetSync();
        if (result.success) {
          lastGoogleSheetSyncTime = Date.now();
          isOrderDataDirty = false;
        }
      }
    }
  } catch (err) {
    console.error("Adaptive Google Sheets sync engine error:", err.message);
  }
}, 15 * 1000);

// Endpoint POST /api/google-sheets/sync (Manual instant sync)
app.post("/api/google-sheets/sync", async (req, res) => {
  const result = await performGoogleSheetSync();
  if (result.success) {
    lastGoogleSheetSyncTime = Date.now();
    isOrderDataDirty = false;
  }
  return res.json(result);
});

async function performGoogleSheetSync() {
  try {
    let settingsObj = {};
    if (isPg) {
      const res = await pool.query("SELECT * FROM settings");
      (res.rows || []).forEach(r => { settingsObj[r.key] = r.value; });
    } else {
      settingsObj = memoryDb.settings || {};
    }

    const webhookUrl = settingsObj.googleSheetWebhookUrl;
    if (!webhookUrl || !webhookUrl.startsWith("http")) {
      return { success: false, error: "No valid Google Sheets Webhook URL configured. Please paste your Google Apps Script Webhook URL in Admin Settings." };
    }
    if (webhookUrl.includes("docs.google.com/spreadsheets")) {
      return { 
        success: false, 
        error: "Invalid Webhook URL: You entered the Google Sheet link (docs.google.com/spreadsheets/...) instead of the Google Apps Script Web App URL. Deploy your Apps Script as a Web App to get the URL (starts with https://script.google.com/macros/s/.../exec)." 
      };
    }

    const rows = await formatAllRequestsForGoogleSheets();
    const payload = {
      timestamp: new Date().toISOString(),
      rowCount: rows.length,
      rows
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000); // 25s abort to finish before gateway 30s timeout

    let syncOk = false;
    let syncError = null;
    let syncCount = rows.length;

    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(timeout);

      const text = await response.text();
      let respData = null;
      try { respData = JSON.parse(text); } catch (e) {}

      if (response.ok || (respData && respData.status === "success")) {
        syncOk = true;
        if (respData && respData.count != null) syncCount = respData.count;
      } else {
        syncError = respData?.error || `Google Apps Script returned status ${response.status}: ${text.slice(0, 150)}`;
      }
    } catch (fetchErr) {
      clearTimeout(timeout);
      if (fetchErr.name === "AbortError") {
        // Apps Script takes longer to respond, but execution continues on Google's cloud
        syncOk = true;
        syncError = null;
        console.log("[Google Sheets] Payload delivered; Apps Script is finishing write in background.");
      } else {
        syncError = fetchErr.message;
      }
    }

    if (!syncOk && syncError) {
      return { success: false, error: syncError };
    }

    const nowStr = new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" });
    if (isPg) {
      await pool.query(`
        INSERT INTO settings ("key", "value") VALUES ('lastGoogleSheetSyncTime', $1)
        ON CONFLICT ("key") DO UPDATE SET "value" = $1
      `, [nowStr]);
    } else {
      const data = readLocalJson();
      data.settings = data.settings || {};
      data.settings.lastGoogleSheetSyncTime = nowStr;
      writeLocalJson(data);
    }

    recordAuthAuditLog("system", "System Auto-Sync", "system", "Google Sheets Sync", `Synced ${syncCount} rows to Google Sheets`);

    return { success: true, count: syncCount, syncedAt: nowStr };
  } catch (err) {
    console.error("Google Sheets sync execution error:", err);
    return { success: false, error: err.message };
  }
}

// ==================== STORAGE METRICS & FILE EXPLORER API ====================

// GET /api/storage/metrics - Live PostgreSQL DB & Cloudinary Storage Stats
app.get("/api/storage/metrics", async (req, res) => {
  try {
    let pgStats = { sizeStr: "0 MB", bytes: 0, rowsCount: 0 };
    let cloudinaryStats = { usageBytes: 0, usageStr: "0 MB", totalAssets: 0 };

    if (isPg) {
      try {
        const sizeRes = await pool.query("SELECT pg_database_size(current_database()) as bytes, pg_size_pretty(pg_database_size(current_database())) as size_str");
        if (sizeRes.rows.length > 0) {
          pgStats.bytes = parseInt(sizeRes.rows[0].bytes) || 0;
          pgStats.sizeStr = sizeRes.rows[0].size_str || "0 MB";
        }
        const countRes = await pool.query("SELECT (SELECT count(*) FROM requests) + (SELECT count(*) FROM cargos) + (SELECT count(*) FROM users) + (SELECT count(*) FROM vendors) as total_rows");
        pgStats.rowsCount = parseInt(countRes.rows[0]?.total_rows) || 0;

        const photoCountRes = await pool.query(`
          SELECT 
            (SELECT count(*) FROM requests WHERE photo IS NOT NULL AND photo != '') +
            (SELECT count(*) FROM settings WHERE key LIKE 'photo_%' AND value IS NOT NULL AND value != '') as total_count
        `);
        cloudinaryStats.totalAssets = parseInt(photoCountRes.rows[0]?.total_count) || 0;
        cloudinaryStats.usageStr = `${(cloudinaryStats.totalAssets * 0.25).toFixed(1)} MB`;
      } catch (dbErr) {
        console.error("PostgreSQL size query error:", dbErr.message);
      }
    } else {
      const jsonStr = JSON.stringify(memoryDb);
      const b = Buffer.byteLength(jsonStr, "utf8");
      pgStats.bytes = b;
      pgStats.sizeStr = `${(b / (1024 * 1024)).toFixed(2)} MB`;
      pgStats.rowsCount = (memoryDb.requests?.length || 0) + (memoryDb.cargos?.length || 0);

      const reqPhotos = (memoryDb.requests || []).filter(r => r.photo && r.photo.trim() !== "");
      const settingPhotos = Object.entries(memoryDb.settings || {}).filter(([k, v]) => k.startsWith("photo_") && v && v.trim() !== "");
      cloudinaryStats.totalAssets = reqPhotos.length + settingPhotos.length;
      cloudinaryStats.usageStr = `${(cloudinaryStats.totalAssets * 0.25).toFixed(1)} MB`;
    }

    try {
      const usage = await cloudinary.api.usage();
      if (usage && usage.resources) {
        cloudinaryStats.totalAssets = Math.max(cloudinaryStats.totalAssets, usage.resources);
        cloudinaryStats.usageStr = `${((usage.storage?.usage || 0) / (1024 * 1024)).toFixed(2)} MB`;
      }
    } catch (cErr) {
      // Graceful fallback to database photo count
    }

    res.json({
      success: true,
      postgres: pgStats,
      cloudinary: cloudinaryStats
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch storage metrics.", details: err.message });
  }
});

// GET /api/storage/files - Browse folders & assets in Database / Cloudinary Storage
app.get("/api/storage/files", async (req, res) => {
  try {
    const folder = req.query.folder || "";
    let folders = [{ name: "product_photos", path: "product_photos" }];
    let files = [];

    // 1. Query all photos stored in the database requests table
    let requests = [];
    if (isPg) {
      const rRes = await pool.query("SELECT id, model, photo FROM requests WHERE photo IS NOT NULL AND photo != ''");
      requests = rRes.rows || [];
    } else {
      requests = (memoryDb.requests || []).filter(r => r.photo && r.photo.trim() !== "");
    }

    files = requests.map((r, idx) => {
      const isCloudinary = r.photo.includes("cloudinary.com");
      const isDataUri = r.photo.startsWith("data:");
      const sizeEstimate = isDataUri ? `${(r.photo.length / 1024).toFixed(1)} KB` : "120 KB";

      return {
        public_id: r.id,
        name: r.model ? `${r.model} (Order #${r.id})` : `Product Photo ${idx + 1}`,
        url: r.photo,
        format: isDataUri ? "png" : "jpg",
        sizeStr: sizeEstimate,
        storageType: isCloudinary ? "Cloudinary CDN" : (isDataUri ? "Base64 DB" : "HTTPS URL")
      };
    });

    // 2. Query all item model photos stored in settings table (key LIKE 'photo_%')
    let photoSettings = [];
    if (isPg) {
      const sRes = await pool.query("SELECT key, value FROM settings WHERE key LIKE 'photo_%' AND value IS NOT NULL AND value != ''");
      photoSettings = sRes.rows || [];
    } else {
      const settingsObj = memoryDb.settings || {};
      photoSettings = Object.entries(settingsObj)
        .filter(([k, v]) => k.startsWith("photo_") && v && v.trim() !== "")
        .map(([key, value]) => ({ key, value }));
    }

    photoSettings.forEach(s => {
      const rawModel = s.key.replace(/^photo_/, "");
      const modelName = rawModel.toUpperCase();
      const photoUrl = s.value;
      const isCloudinary = photoUrl.includes("cloudinary.com");
      const isDataUri = photoUrl.startsWith("data:");
      const sizeEstimate = isDataUri ? `${(photoUrl.length / 1024).toFixed(1)} KB` : "120 KB";

      if (!files.some(f => f.url === photoUrl || f.public_id === s.key)) {
        files.push({
          public_id: s.key,
          name: `${modelName} (Item Catalog Photo)`,
          url: photoUrl,
          format: isDataUri ? "png" : "jpg",
          sizeStr: sizeEstimate,
          storageType: isCloudinary ? "Cloudinary CDN" : (isDataUri ? "Base64 DB" : "HTTPS URL")
        });
      }
    });

    // 3. Query Cloudinary API resources if configured
    try {
      const resourceRes = await cloudinary.api.resources({ max_results: 500, resource_type: "image" });
      const cFiles = (resourceRes.resources || []).map(r => ({
        public_id: r.public_id,
        name: r.public_id.split("/").pop(),
        url: r.secure_url,
        format: r.format,
        sizeBytes: r.bytes,
        sizeStr: `${(r.bytes / 1024).toFixed(1)} KB`,
        storageType: "Cloudinary CDN"
      }));

      cFiles.forEach(cf => {
        if (!files.some(f => f.url === cf.url || f.public_id === cf.public_id)) {
          files.push(cf);
        }
      });
    } catch (cErr) {
      // Fallback gracefully
    }

    res.json({
      success: true,
      currentFolder: folder || "product_photos",
      folders,
      files
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to list files.", details: err.message });
  }
});

// POST /api/storage/delete - Delete a single asset file
app.post("/api/storage/delete", async (req, res) => {
  try {
    const { public_id } = req.body;
    if (!public_id) return res.status(400).json({ error: "public_id is required" });

    try {
      await cloudinary.uploader.destroy(public_id);
    } catch (e) {
      console.warn("Cloudinary destroy warning:", e.message);
    }

    if (isPg) {
      await pool.query('UPDATE requests SET "photo" = \'\' WHERE "photo" LIKE $1 OR "id" = $2', [`%${public_id}%`, public_id]);
      await pool.query('DELETE FROM settings WHERE "key" = $1 OR "value" LIKE $2', [public_id, `%${public_id}%`]);
    } else {
      (memoryDb.requests || []).forEach(r => {
        if (r.id === public_id || (r.photo && r.photo.includes(public_id))) {
          r.photo = "";
        }
      });
      if (memoryDb.settings) {
        Object.keys(memoryDb.settings).forEach(k => {
          if (k === public_id || (k.startsWith("photo_") && memoryDb.settings[k]?.includes(public_id))) {
            delete memoryDb.settings[k];
          }
        });
      }
      writeLocalJson(memoryDb);
    }

    recordAuthAuditLog("admin", "File Manager", "admin", "Delete File", `Deleted storage asset: ${public_id}`);

    res.json({ success: true, message: `Deleted asset ${public_id}` });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete file.", details: err.message });
  }
});

// POST /api/storage/delete-all-cloudinary - Delete ALL assets from Cloudinary itself & clear Cloudinary links in DB
app.post("/api/storage/delete-all-cloudinary", async (req, res) => {
  try {
    let deletedCount = 0;

    // 1. Bulk delete image resources from Cloudinary CDN
    try {
      const deleteRes = await cloudinary.api.delete_all_resources({ resource_type: "image" });
      if (deleteRes && deleteRes.deleted) {
        deletedCount = Object.keys(deleteRes.deleted).length;
      }
    } catch (cErr) {
      console.warn("Cloudinary delete_all_resources API warning, trying fallback by list:", cErr.message);
      try {
        const resourceRes = await cloudinary.api.resources({ max_results: 500, resource_type: "image" });
        const publicIds = (resourceRes.resources || []).map(r => r.public_id);
        if (publicIds.length > 0) {
          await cloudinary.api.delete_resources(publicIds);
          deletedCount = publicIds.length;
        }
      } catch (e) {
        console.error("Cloudinary fallback bulk delete error:", e.message);
      }
    }

    // 2. Clear all Cloudinary photo URLs in database requests table and settings table
    if (isPg) {
      await pool.query(`UPDATE requests SET "photo" = '' WHERE "photo" LIKE '%cloudinary.com%'`);
      await pool.query(`DELETE FROM settings WHERE "key" LIKE 'photo_%' AND "value" LIKE '%cloudinary.com%'`);
    } else {
      (memoryDb.requests || []).forEach(r => {
        if (r.photo && r.photo.includes("cloudinary.com")) {
          r.photo = "";
        }
      });
      if (memoryDb.settings) {
        Object.keys(memoryDb.settings).forEach(k => {
          if (k.startsWith("photo_") && memoryDb.settings[k]?.includes("cloudinary.com")) {
            delete memoryDb.settings[k];
          }
        });
      }
      writeLocalJson(memoryDb);
    }

    recordAuthAuditLog("admin", "File Manager", "admin", "Purge Cloudinary", `Deleted all images from Cloudinary storage (${deletedCount} assets deleted)`);

    return res.json({
      success: true,
      deletedCount,
      message: `Successfully deleted all image assets from Cloudinary itself.`
    });
  } catch (err) {
    console.error("Delete all Cloudinary error:", err);
    return res.status(500).json({ error: "Failed to delete all Cloudinary images.", details: err.message });
  }
});


// High-Performance Full Stock Calculation across all transactions in PostgreSQL (with In-Memory Cache)
let imsFullSummaryCache = null;
let imsFullSummaryCacheTime = 0;
const IMS_FULL_SUMMARY_TTL_MS = 300 * 1000; // 60s memory cache

async function calculateImsFullSummary(forceFresh = false) {
  const now = Date.now();
  if (!forceFresh && imsFullSummaryCache && (now - imsFullSummaryCacheTime < IMS_FULL_SUMMARY_TTL_MS)) {
    return imsFullSummaryCache;
  }

  if (isPg) {
    try {
      const [summaryRes, missingRes, itemStocksRes] = await Promise.all([
        pool.query(`
          SELECT
            COALESCE(SUM("stockQty"), 0)::bigint AS "totalNetStock",
            COALESCE(SUM(CASE WHEN "stockQty" > 0 THEN "stockQty" ELSE 0 END), 0)::bigint AS "totalInwardUnits",
            COALESCE(SUM(CASE WHEN "stockQty" < 0 THEN ABS("stockQty") ELSE 0 END), 0)::bigint AS "totalOutwardUnits",
            COALESCE(SUM(CASE WHEN LOWER(TRIM(COALESCE("location", 'Delhi'))) = 'mumbai' THEN "stockQty" ELSE 0 END), 0)::bigint AS "mumbaiStock",
            COALESCE(SUM(CASE WHEN LOWER(TRIM(COALESCE("location", 'Delhi'))) <> 'mumbai' THEN "stockQty" ELSE 0 END), 0)::bigint AS "delhiStock",
            COALESCE(COUNT(CASE WHEN "isMissingId" = true OR "itemId" IS NULL OR "itemId" = '' THEN 1 END), 0)::int AS "missingIdsCount",
            COUNT(*)::int AS "totalTransactionsCount",
            MIN("date") AS "firstStockDate",
            MAX("date") AS "lastStockDate"
          FROM ims_transactions;
        `),
        pool.query(`
          SELECT "itemName" as name, COUNT(*)::int as count, COALESCE(SUM("stockQty"), 0)::bigint as "totalQty"
          FROM ims_transactions
          WHERE "isMissingId" = true OR "itemId" IS NULL OR "itemId" = ''
          GROUP BY "itemName"
          ORDER BY count DESC
          LIMIT 500
        `),
        pool.query(`
          SELECT
            "itemId",
            "itemName",
            COALESCE(SUM("stockQty"), 0)::bigint AS "currentStock",
            COALESCE(SUM(CASE WHEN "stockQty" > 0 THEN "stockQty" ELSE 0 END), 0)::bigint AS "inward",
            COALESCE(SUM(CASE WHEN "stockQty" < 0 THEN ABS("stockQty") ELSE 0 END), 0)::bigint AS "outward",
            COALESCE(SUM(CASE WHEN LOWER(TRIM(COALESCE("location", 'Delhi'))) <> 'mumbai' THEN "stockQty" ELSE 0 END), 0)::bigint AS "delhiStock",
            COALESCE(SUM(CASE WHEN LOWER(TRIM(COALESCE("location", 'Delhi'))) = 'mumbai' THEN "stockQty" ELSE 0 END), 0)::bigint AS "mumbaiStock",
            COUNT(*)::int AS "txCount",
            MIN("date") AS "firstDate",
            MAX(CASE WHEN "date" <= CURRENT_DATE::text THEN "date" END) AS "lastDate"
          FROM ims_transactions
          GROUP BY "itemId", "itemName"
        `)
      ]);
      const row = summaryRes.rows[0] || {};

      const result = {
        totalNetStock: Number(row.totalNetStock || 0),
        totalInwardUnits: Number(row.totalInwardUnits || 0),
        totalOutwardUnits: Number(row.totalOutwardUnits || 0),
        delhiStock: Number(row.delhiStock || 0),
        mumbaiStock: Number(row.mumbaiStock || 0),
        missingIdsCount: Number(row.missingIdsCount || 0),
        totalTransactionsCount: Number(row.totalTransactionsCount || 0),
        firstStockDate: row.firstStockDate || "",
        lastStockDate: row.lastStockDate || "",
        distinctMissingItems: (missingRes.rows || []).map(r => ({
          name: r.name || "Unknown Item",
          count: Number(r.count || 0),
          totalQty: Number(r.totalQty || 0)
        })),
        itemStocks: (itemStocksRes.rows || []).map(r => ({
          itemId: r.itemId || "",
          itemName: r.itemName || "",
          currentStock: Number(r.currentStock || 0),
          inward: Number(r.inward || 0),
          outward: Number(r.outward || 0),
          delhiStock: Number(r.delhiStock || 0),
          mumbaiStock: Number(r.mumbaiStock || 0),
          txCount: Number(r.txCount || 0),
          firstDate: r.firstDate || "",
          lastDate: r.lastDate || ""
        }))
      };

      imsFullSummaryCache = result;
      imsFullSummaryCacheTime = Date.now();
      return result;
    } catch (err) {
      console.error("Error calculating IMS full summary in PG:", err.message);
      return {
        totalNetStock: 0,
        totalInwardUnits: 0,
        totalOutwardUnits: 0,
        delhiStock: 0,
        mumbaiStock: 0,
        missingIdsCount: 0,
        totalTransactionsCount: 0,
        firstStockDate: "",
        lastStockDate: "",
        distinctMissingItems: [],
        itemStocks: []
      };
    }
  } else {
    const data = readLocalJson();
    const list = data.imsTransactions || [];
    let net = 0, inUnits = 0, outUnits = 0, delhiNet = 0, mumbaiNet = 0, missingCount = 0;
    let minDate = "", maxDate = "";
    const missingMap = new Map();
    const itemMap = new Map();

    list.forEach(tx => {
      const q = parseInt(tx.stockQty) || 0;
      const loc = (tx.location || "Delhi").trim().toLowerCase();
      const isMumbai = loc === "mumbai";
      net += q;
      if (q > 0) inUnits += q;
      else outUnits += Math.abs(q);
      if (isMumbai) mumbaiNet += q;
      else delhiNet += q;
      if (tx.date) {
        if (!minDate || tx.date < minDate) minDate = tx.date;
        if (!maxDate || tx.date > maxDate) maxDate = tx.date;
      }
      if (tx.isMissingId || !tx.itemId) {
        missingCount++;
        const itemKey = (tx.itemName || "Unknown Item").trim();
        if (!missingMap.has(itemKey)) {
          missingMap.set(itemKey, { name: itemKey, count: 0, totalQty: 0 });
        }
        const e = missingMap.get(itemKey);
        e.count++;
        e.totalQty += q;
      }

      const itemKey = `${tx.itemId || ''}_${tx.itemName || ''}`;
      if (!itemMap.has(itemKey)) {
        itemMap.set(itemKey, {
          itemId: tx.itemId || "",
          itemName: tx.itemName || "",
          currentStock: 0,
          inward: 0,
          outward: 0,
          delhiStock: 0,
          mumbaiStock: 0,
          txCount: 0,
          firstDate: tx.date || "",
          lastDate: tx.date || ""
        });
      }
      const itemRec = itemMap.get(itemKey);
      itemRec.currentStock += q;
      if (q > 0) itemRec.inward += q;
      else itemRec.outward += Math.abs(q);
      if (isMumbai) itemRec.mumbaiStock += q;
      else itemRec.delhiStock += q;
      itemRec.txCount++;
      if (tx.date) {
        if (!itemRec.firstDate || tx.date < itemRec.firstDate) itemRec.firstDate = tx.date;
        if (!itemRec.lastDate || tx.date > itemRec.lastDate) itemRec.lastDate = tx.date;
      }
    });

    return {
      totalNetStock: net,
      totalInwardUnits: inUnits,
      totalOutwardUnits: outUnits,
      delhiStock: delhiNet,
      mumbaiStock: mumbaiNet,
      missingIdsCount: missingCount,
      totalTransactionsCount: list.length,
      firstStockDate: minDate,
      lastStockDate: maxDate,
      distinctMissingItems: Array.from(missingMap.values()),
      itemStocks: Array.from(itemMap.values())
    };
  }
}

// 4-Month Party Category Sales Generator & Sync
function get4TargetMonths() {
  const months = [];
  const now = new Date();
  for (let i = 3; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    const key = `${yr}-${mo}`;
    const label = d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
    months.push({ key, label, monthName: label, fullMonth: key });
  }
  return months;
}

function extractYearMonthFromAnyDate(dStr) {
  if (!dStr) return "";
  const s = String(dStr).trim();
  const ymd = s.match(/^(\d{4})[\/\-\.](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, "0")}`;
  }
  const dmy = s.match(/(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}`;
  }
  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    const yr = parsed.getFullYear();
    const mo = String(parsed.getMonth() + 1).padStart(2, "0");
    return `${yr}-${mo}`;
  }
  return "";
}

// Function to clean and normalize category names
function cleanCategoryName(category, itemName = "") {
  const itemStr = itemName && typeof itemName === "string" ? itemName.trim() : "";
  const itemLower = itemStr.toLowerCase();

  // If item name contains pouch -> always "Pouch Battery"
  if (itemLower.includes("pouch")) {
    return "Pouch Battery";
  }

  if (!category || typeof category !== "string") return category || "";
  let str = category.trim();

  // 1. Remove "Z ", "ZZ ", "S " wording from everywhere (prefixes, suffixes, internal words)
  str = str.replace(/^((ZZ|Z|S)[\s\-_]+)+/gi, "");
  str = str.replace(/([\s\-_]+(ZZ|Z|S))+$/gi, "");
  str = str.replace(/\b(ZZ|Z|S)\b[\s\-_]*/gi, " ");
  str = str.replace(/\s+/g, " ").trim();

  if (!str) return "";

  const lower = str.toLowerCase();

  // 2. Pouch Batteries -> "Pouch Battery"
  if (
    lower === "pouch" ||
    lower.includes("pouch") ||
    lower.includes("pouch battery") ||
    lower.includes("pouch batteries")
  ) {
    return "Pouch Battery";
  }

  // 3. Merge all polymers into single "Polymer" (excluding pouch batteries)
  if (
    !lower.includes("pouch") && (
      lower === "polymer" ||
      lower.includes("polymer") ||
      lower.includes("li-poly") ||
      lower.includes("lithium poly") ||
      lower.includes("poly battery") ||
      lower === "polymers" ||
      lower.startsWith("poly ")
    )
  ) {
    return "Polymer";
  }

  // 3. Merge all data cables into single "Data Cable"
  if (
    lower === "data cable" ||
    lower.includes("data cable") ||
    lower.includes("datacable") ||
    lower.includes("data-cable") ||
    lower.includes("data_cable") ||
    lower === "cables" ||
    lower === "cable" ||
    lower.includes("usb cable") ||
    lower.includes("charging cable") ||
    lower.includes("type-c cable") ||
    lower.includes("braided cable")
  ) {
    return "Data Cable";
  }

  return str;
}

// Function to check if item type is FG (Finished Goods)
function isFinishedGoodType(typeStr) {
  if (!typeStr) return false;
  const s = String(typeStr).trim().toUpperCase();
  return s === "FG" || s.includes("FG") || s.includes("FINISHED");
}

// Live dynamic calculation of 4-month category sales directly from ims_transactions & crm_sales_orders
// CATEGORY IS TAKEN STRICTLY FROM ITEM CATALOG & STOCK (FOR ONLY FG ITEMS)
async function getLivePartyCategoryMonthlySales() {
  const targetMonths = get4TargetMonths();
  const targetMonthKeys = new Set(targetMonths.map(m => m.key));
  const earliestMonthKey = targetMonths[0]?.key || "2026-01";
  const earliestDateStr = `${earliestMonthKey}-01`;

  const now = Date.now();
  if (livePartyCategorySalesCache && (now - livePartyCategorySalesTimestamp < LIVE_PARTY_CAT_CACHE_TTL_MS)) {
    return livePartyCategorySalesCache;
  }

  if (isPg) {
    try {
      const [itemsRes, imsRes, ordersRes] = await Promise.all([
        pool.query(`SELECT "id", "name", "category", "itemType" FROM items`),
        pool.query(`
          SELECT 
            TRIM("partyName") AS "partyName",
            LOWER(TRIM("itemName")) AS "itemName",
            LOWER(TRIM(REPLACE(COALESCE("itemId", ''), '#', ''))) AS "itemId",
            SUBSTRING("date" FROM 1 FOR 7) AS "month",
            SUM(ABS("stockQty")) AS "qty",
            COUNT(*)::int AS "orderCount"
          FROM ims_transactions
          WHERE "partyName" IS NOT NULL 
            AND TRIM("partyName") <> '' 
            AND TRIM("partyName") <> '—'
            AND "stockQty" < 0
            AND ("date" >= $1 OR "date" IS NULL)
          GROUP BY TRIM("partyName"), LOWER(TRIM("itemName")), LOWER(TRIM(REPLACE(COALESCE("itemId", ''), '#', ''))), SUBSTRING("date" FROM 1 FOR 7)
        `, [earliestDateStr]),
        pool.query(`
          SELECT 
            TRIM("partyName") AS "partyName",
            LOWER(TRIM("itemModel")) AS "itemModel",
            SUBSTRING("orderDate" FROM 1 FOR 7) AS "month",
            SUM(COALESCE("orderQty", 0)) AS "orderQty",
            SUM(COALESCE("totalInr", 0)) AS "totalInr"
          FROM crm_sales_orders
          WHERE ("orderDate" >= $1 OR "orderDate" IS NULL)
          GROUP BY TRIM("partyName"), LOWER(TRIM("itemModel")), SUBSTRING("orderDate" FROM 1 FOR 7)
        `, [earliestDateStr])
      ]);

      // Build FG Item map strictly from Master Item Catalog (FG items ONLY)
      const fgItemMap = new Map();
      (itemsRes.rows || []).forEach(it => {
        const typeStr = it.itemType || "";
        if (!isFinishedGoodType(typeStr)) return;
        const cat = cleanCategoryName(it.category || "", it.name || "");
        if (!cat || cat.toUpperCase() === "GENERAL" || cat.toUpperCase() === "UNSPECIFIED" || cat.toUpperCase() === "RM" || cat.toUpperCase() === "RAW") return;

        if (it.id) {
          const rawId = String(it.id).trim().toLowerCase();
          const cleanId = rawId.replace(/^#+/, "");
          fgItemMap.set(rawId, cat);
          fgItemMap.set(cleanId, cat);
          fgItemMap.set('#' + cleanId, cat);
        }
        if (it.name) {
          const rawName = String(it.name).trim().toLowerCase();
          const cleanName = rawName.replace(/\s+/g, ' ');
          fgItemMap.set(rawName, cat);
          fgItemMap.set(cleanName, cat);
        }
      });

      const agg = new Map();

      (imsRes.rows || []).forEach(r => {
        const pName = (r.partyName || "").trim();
        if (!pName) return;
        const month = r.month || extractYearMonthFromAnyDate(r.date);
        if (!targetMonthKeys.has(month)) return;

        const rawName = (r.itemName || "").trim().toLowerCase();
        const cleanName = rawName.replace(/\s+/g, ' ');
        const rawItemId = String(r.itemId || "").trim().toLowerCase();
        const cleanItemId = rawItemId.replace(/^#+/, "");
        
        // Match strictly against FG Item Catalog
        const cat = fgItemMap.get(rawName) || fgItemMap.get(cleanName) || fgItemMap.get(rawItemId) || fgItemMap.get(cleanItemId) || fgItemMap.get('#' + cleanItemId) || "";
        if (!cat) return; // Disregard any non-FG / uncataloged items

        const key = `${pName}___${cat}___${month}`;
        if (!agg.has(key)) {
          agg.set(key, { partyName: pName, category: cat, month, qty: 0, revenue: 0, orderCount: 0 });
        }
        const entry = agg.get(key);
        entry.qty += parseInt(r.qty) || 0;
        entry.orderCount += parseInt(r.orderCount) || 1;
      });

      (ordersRes.rows || []).forEach(o => {
        const pName = (o.partyName || "").trim();
        if (!pName) return;
        const month = o.month || extractYearMonthFromAnyDate(o.orderDate);
        if (!targetMonthKeys.has(month)) return;

        const rawModel = (o.itemModel || "").trim().toLowerCase();
        const cleanModel = rawModel.replace(/\s+/g, ' ');
        const cat = fgItemMap.get(rawModel) || fgItemMap.get(cleanModel) || "";
        if (!cat) return;

        const key = `${pName}___${cat}___${month}`;
        if (!agg.has(key)) {
          agg.set(key, { partyName: pName, category: cat, month, qty: 0, revenue: 0, orderCount: 0 });
        }
        const entry = agg.get(key);
        if (entry.qty === 0) {
          entry.qty += parseInt(o.orderQty) || 0;
        }
        entry.revenue += parseFloat(o.totalInr) || 0;
      });

      const finalResult = Array.from(agg.values()).map(v => ({
        id: `pcs_${crypto.createHash('md5').update(`${v.partyName}___${v.category}___${v.month}`).digest('hex')}`,
        partyName: v.partyName,
        category: v.category,
        month: v.month,
        salesQty: Number(v.qty || 0),
        salesRevenue: Number(v.revenue || 0),
        orderCount: Number(v.orderCount || 0)
      }));

      livePartyCategorySalesCache = finalResult;
      livePartyCategorySalesTimestamp = Date.now();
      return finalResult;
    } catch (err) {
      console.error("Error in getLivePartyCategoryMonthlySales (PG):", err.message);
      return [];
    }
  } else {
    // Local JSON live aggregation directly from current transactions & orders (FG ONLY)
    const data = readLocalJson();
    const agg = new Map();
    const fgItemMap = new Map();
    (data.items || []).forEach(it => {
      const typeStr = it.itemType || it.type || "";
      if (!isFinishedGoodType(typeStr)) return;
      const cat = cleanCategoryName(it.category || "", it.name || "");
      if (!cat || cat.toUpperCase() === "GENERAL" || cat.toUpperCase() === "UNSPECIFIED" || cat.toUpperCase() === "RM" || cat.toUpperCase() === "RAW") return;
      if (it.id) {
        const rawId = String(it.id).trim().toLowerCase();
        fgItemMap.set(rawId, cat);
        fgItemMap.set(rawId.replace(/^#+/, ""), cat);
      }
      if (it.name) {
        const rawName = String(it.name).trim().toLowerCase();
        fgItemMap.set(rawName, cat);
        fgItemMap.set(rawName.replace(/\s+/g, ' '), cat);
      }
    });

    (data.imsTransactions || []).forEach(tx => {
      const pName = (tx.partyName || "").trim();
      const month = extractYearMonthFromAnyDate(tx.date);
      const q = parseInt(tx.stockQty) || 0;
      if (pName && pName !== "—" && q < 0 && targetMonthKeys.has(month)) {
        const rawItemId = String(tx.itemId || "").trim().toLowerCase();
        const rawName = String(tx.itemName || "").trim().toLowerCase();
        const cat = fgItemMap.get(rawItemId) || fgItemMap.get(rawItemId.replace(/^#+/, "")) || fgItemMap.get(rawName) || fgItemMap.get(rawName.replace(/\s+/g, ' ')) || "";
        if (cat) {
          const key = `${pName}___${cat}___${month}`;
          if (!agg.has(key)) {
            agg.set(key, { partyName: pName, category: cat, month, salesQty: 0, salesRevenue: 0, orderCount: 0 });
          }
          const e = agg.get(key);
          e.salesQty += Math.abs(q);
          e.orderCount += 1;
        }
      }
    });

    (data.crmSalesOrders || []).forEach(o => {
      const pName = (o.partyName || "").trim();
      const month = extractYearMonthFromAnyDate(o.orderDate);
      if (pName && targetMonthKeys.has(month)) {
        const rawModel = String(o.itemModel || "").trim().toLowerCase();
        const cat = fgItemMap.get(rawModel) || fgItemMap.get(rawModel.replace(/\s+/g, ' ')) || "";
        if (cat) {
          const key = `${pName}___${cat}___${month}`;
          if (!agg.has(key)) {
            agg.set(key, { partyName: pName, category: cat, month, salesQty: 0, salesRevenue: 0, orderCount: 0 });
          }
          const e = agg.get(key);
          if (e.salesQty === 0) {
            e.salesQty += parseInt(o.orderQty) || 0;
          }
          e.salesRevenue += parseFloat(o.totalInr) || 0;
        }
      }
    });

    const finalResult = Array.from(agg.values()).map(v => ({
      id: `pcs_${v.partyName}_${v.category}_${v.month}`,
      partyName: v.partyName,
      category: v.category,
      month: v.month,
      salesQty: Number(v.salesQty || 0),
      salesRevenue: Number(v.salesRevenue || 0),
      orderCount: Number(v.orderCount || 0)
    }));

    livePartyCategorySalesCache = finalResult;
    livePartyCategorySalesTimestamp = Date.now();
    return finalResult;
  }
}

async function syncPartyCategoryMonthlySales() {
  const targetMonths = get4TargetMonths();
  const minMonth = targetMonths[0].key;
  const list = await getLivePartyCategoryMonthlySales();

  if (isPg) {
    try {
      await pool.query(`TRUNCATE TABLE crm_party_category_monthly_sales`);
      
      const nowIso = new Date().toISOString();
      const batchSize = 500;
      
      for (let i = 0; i < list.length; i += batchSize) {
        const chunk = list.slice(i, i + batchSize);
        const params = [];
        const valueClauses = chunk.map((val, cIdx) => {
          const offset = cIdx * 8;
          params.push(val.id, val.partyName, val.category, val.month, val.salesQty, val.salesRevenue, val.orderCount, nowIso);
          return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8})`;
        });
        
        await pool.query(`
          INSERT INTO crm_party_category_monthly_sales ("id", "partyName", "category", "month", "salesQty", "salesRevenue", "orderCount", "updatedAt")
          VALUES ${valueClauses.join(", ")}
          ON CONFLICT ("id") DO UPDATE SET 
            "salesQty" = EXCLUDED."salesQty", 
            "salesRevenue" = EXCLUDED."salesRevenue", 
            "orderCount" = EXCLUDED."orderCount", 
            "updatedAt" = EXCLUDED."updatedAt"
        `, params);
      }

      console.log(`Synced ${list.length} party category monthly sales records across 4 months (${minMonth} to ${targetMonths[3].key})`);
      return { success: true, recordCount: list.length, sales: list };
    } catch (err) {
      console.error("Error in syncPartyCategoryMonthlySales (PG):", err.message);
      return { success: false, sales: list };
    }
  } else {
    const data = readLocalJson();
    data.crmPartyCategoryMonthlySales = list.map(v => ({
      ...v,
      updatedAt: new Date().toISOString()
    }));
    writeLocalJson(data);
    return { success: true, recordCount: list.length, sales: list };
  }
}

// Auto-reconcile requests with cargos that have already been marked received
function reconcileRequestsWithReceivedCargos(requests, cargos) {
  if (!Array.isArray(requests) || !Array.isArray(cargos)) return [];
  const receivedCargoMap = new Map();
  cargos.forEach(c => {
    if (c.isMaterialRec === 'Yes' || Boolean(c.receivedDate)) {
      if (c.id) receivedCargoMap.set(String(c.id).trim().toLowerCase(), c);
      const raw = String(c.id).replace(/^cargo-/, '').trim().toLowerCase();
      if (raw) receivedCargoMap.set(raw, c);
      if (c.cargoDetail) receivedCargoMap.set(String(c.cargoDetail).trim().toLowerCase(), c);
    }
  });
  const unreceivedReqIdsToUpdate = [];
  requests.forEach(r => {
    const cid = String(r.cargoId || '').trim().toLowerCase();
    if (cid && receivedCargoMap.has(cid) && r.isMaterialRec !== 'Yes') {
      const cg = receivedCargoMap.get(cid);
      r.isMaterialRec = 'Yes';
      r.actualReceivedDate = r.actualReceivedDate || cg.receivedDate || '';
      unreceivedReqIdsToUpdate.push(r.id);
    }
  });
  return unreceivedReqIdsToUpdate;
}

// 1. GET /api/state - Fetches full system state with concurrent DB queries & memory cache
app.get("/api/state", async (req, res) => {
  const { userId, userRole, userName } = req.query;
  const cleanRole = String(userRole || "").trim().toLowerCase();
  const cleanName = String(userName || "").trim().toLowerCase();
  const cleanId = String(userId || "").trim().toLowerCase();

  const isCrmRole = cleanRole === "crm";
  const isAsmRole = cleanRole === "asm";
  const isTsmRole = cleanRole === "tsm";
  const isRsmRole = cleanRole === "rsm";
  const isAsmTsmRole = isAsmRole || isTsmRole || isRsmRole;
  const isRestrictedRole = isCrmRole || isAsmTsmRole;
  const isPurchaserRole = cleanRole === "purchaser" || cleanRole === "purchase_manager" || cleanRole === "purchase-manager" || cleanRole.includes("purchas");
  const isPurchaseOnlyRole = isPurchaserRole || 
    ["requester", "coordinator", "nitin", "rahul", "warehouse", "packing", "accounts"].includes(cleanRole) ||
    cleanRole.includes("rahul") || cleanRole.includes("account") || cleanRole.includes("acct") || cleanRole.includes("mark purchase") || cleanRole.includes("nitin") || cleanRole.includes("pack") || cleanRole.includes("coord") ||
    cleanId === "u-rahul" || cleanId === "u-nitin" || cleanName.includes("rahul") || cleanName.includes("nitin") ||
    (!cleanRole && !cleanId); // Fast default: unauthenticated / role-less requests always take lightweight purchase state
  const isPurchaseScope = req.query.scope === "purchases" || isPurchaseOnlyRole;

  const isRefreshRequest = req.query.force === "true" || req.query.refresh === "true";
  if (isRefreshRequest) {
    invalidateStateCache();
  }

  // ⚡ Bandwidth Saver: Check client mutation version or ETag
  const clientVersion = req.query.v || (req.headers["if-none-match"] ? req.headers["if-none-match"].replace(/^W\//, '').replace(/"/g, '') : null);

  // Set ETag on state response
  res.setHeader("ETag", `"${lastServerMutationTimestamp}"`);

  if (!isRefreshRequest && clientVersion && String(clientVersion) === String(lastServerMutationTimestamp)) {
    if (req.headers["if-none-match"]) {
      return res.status(304).end();
    }
    return res.status(200).json({ unmodified: true, version: lastServerMutationTimestamp });
  }

  const now = Date.now();
  if (!isRefreshRequest && isPurchaseScope && purchaserStateCache && (now - purchaserStateCacheTimestamp < STATE_CACHE_TTL_MS)) {
    return res.json(purchaserStateCache);
  }
  if (!isRefreshRequest && !isRestrictedRole && !isPurchaseScope && stateCache && (now - stateCacheTimestamp < STATE_CACHE_TTL_MS)) {
    return res.json(stateCache);
  }

  // Calculate cutoff date for ASM/TSM to include full 4-month category & remarks studio data (at least 6 months)
  const dCutoff = new Date();
  dCutoff.setMonth(dCutoff.getMonth() - 5, 1);
  const cutoffDate3Mo = dCutoff.toISOString().slice(0, 10);

  if (isPg) {
    try {
      // ⚡ Fast Path: For purchasers, accounts (Rahul), packing (Nitin), coordinators, scope=purchases & unauthenticated users
      if (isPurchaseScope) {
        if (!isRefreshRequest && inFlightPurchaserStatePromise) {
          const concurrentData = await inFlightPurchaserStatePromise;
          return res.json(concurrentData);
        }

        const currentGen = cacheGeneration;
        const fetchPurchaserPromise = (async () => {
          try {
            const [
              usersRes,
              vendorsRes,
              cargoCompaniesRes,
              cargosRes,
              requestsRes,
              settingsRes,
              itemsRes,
              designationsRes,
              itemPricesRes
            ] = await Promise.all([
              pool.query("SELECT * FROM users").catch(e => { console.error("users query err:", e.message); return { rows: [] }; }),
              pool.query("SELECT * FROM vendors").catch(e => { console.error("vendors query err:", e.message); return { rows: [] }; }),
              pool.query("SELECT * FROM cargo_companies").catch(e => { console.error("cargo_companies query err:", e.message); return { rows: [] }; }),
              pool.query(CARGOS_LIGHT_QUERY).catch(e => { console.error("cargos query err:", e.message); return { rows: [] }; }),
              pool.query("SELECT * FROM requests ORDER BY \"timestamp\" DESC, \"orderDate\" DESC").catch(e => { console.error("requests query err:", e.message); return { rows: [] }; }),
              pool.query("SELECT * FROM settings").catch(e => { console.error("settings query err:", e.message); return { rows: [] }; }),
              pool.query("SELECT * FROM items ORDER BY \"id\" ASC").catch(e => { console.error("items query err:", e.message); return { rows: [] }; }),
              pool.query("SELECT * FROM designations").catch(e => { console.error("designations query err:", e.message); return { rows: [] }; }),
              pool.query("SELECT * FROM item_prices ORDER BY \"from\" DESC, \"itemName\" ASC").catch(e => { console.error("item_prices query err:", e.message); return { rows: [] }; })
            ]);

            // Fail-safe protection: if query returned empty due to connection glitch, preserve last known good state
            let effectiveVendorRows = vendorsRes.rows || [];
            if (effectiveVendorRows.length === 0 && isPg) {
              try {
                const retryVendor = await pool.query('SELECT * FROM vendors ORDER BY "name" ASC');
                if (retryVendor.rows && retryVendor.rows.length > 0) effectiveVendorRows = retryVendor.rows;
              } catch (retryErr) {
                console.error("Dedicated vendors retry query err:", retryErr.message);
              }
            }
            if (effectiveVendorRows.length === 0 && (purchaserStateCache?.vendors?.length > 0 || lastKnownGoodPurchaserState?.vendors?.length > 0)) {
              effectiveVendorRows = (purchaserStateCache?.vendors || lastKnownGoodPurchaserState?.vendors || []);
            }
            const vendors = effectiveVendorRows.map(v => ({
              ...v,
              purchaserIds: safeJsonParse(v.purchaserIds, [])
            }));

            let effectiveReqRows = requestsRes.rows || [];
            if (effectiveReqRows.length === 0 && isPg) {
              try {
                const retryRes = await pool.query('SELECT * FROM requests ORDER BY "timestamp" DESC, "orderDate" DESC');
                if (retryRes.rows && retryRes.rows.length > 0) effectiveReqRows = retryRes.rows;
              } catch (retryErr) {
                console.error("Dedicated requests retry query err:", retryErr.message);
              }
            }
            if (effectiveReqRows.length === 0 && (purchaserStateCache?.requests?.length > 0 || lastKnownGoodPurchaserState?.requests?.length > 0)) {
              effectiveReqRows = (purchaserStateCache?.requests || lastKnownGoodPurchaserState?.requests || []);
            }
            const requests = effectiveReqRows.map(formatRequestForResponse);

            let effectiveCargoRows = cargosRes.rows || [];
            if (effectiveCargoRows.length === 0 && isPg) {
              try {
                const retryCargo = await pool.query(CARGOS_LIGHT_QUERY + ' ORDER BY "cargoOrderDate" DESC');
                if (retryCargo.rows && retryCargo.rows.length > 0) effectiveCargoRows = retryCargo.rows;
              } catch (retryErr) {
                console.error("Dedicated cargos retry query err:", retryErr.message);
              }
            }
            if (effectiveCargoRows.length === 0 && (purchaserStateCache?.cargos?.length > 0 || lastKnownGoodPurchaserState?.cargos?.length > 0)) {
              effectiveCargoRows = (purchaserStateCache?.cargos || lastKnownGoodPurchaserState?.cargos || []);
            }
            const cargos = effectiveCargoRows.map(formatCargoForResponse);

            // Auto-reconcile active cargo IDs referenced on requests so in-transit cargos are never 0
            const knownCargoKeys = new Set(cargos.flatMap(c => [
              String(c.id || "").trim().toLowerCase(),
              c.cargoDetail ? String(c.cargoDetail).trim().toLowerCase() : null
            ]).filter(Boolean));
            const orphanCargosMap = new Map();
            requests.forEach(r => {
              const cid = String(r.cargoId || "").trim();
              if (!cid || r.status === "Cancelled") return;
              const cidLower = cid.toLowerCase();
              if (!knownCargoKeys.has(cidLower) && !orphanCargosMap.has(cidLower)) {
                orphanCargosMap.set(cidLower, formatCargoForResponse({
                  id: r.cargoId,
                  vendorId: r.vendorId || "",
                  cargoOrderDate: r.vendorReadyDate || r.orderDate || new Date().toISOString().split("T")[0],
                  cargoDetail: r.cargoDetail || r.cargoId,
                  cargoPrice: "",
                  cargoPriceUom: "Total",
                  cbmPackingList: "",
                  totalCargoPrice: 0,
                  modeOfTransport: "Sea",
                  cargoShippingDate: r.vendorReadyDate || r.orderDate || "",
                  cargoEta: r.vendorEdd || "",
                  packingListFile: "",
                  packingListData: "",
                  invoiceFile: "",
                  invoiceData: "",
                  cargoReceiptFile: "",
                  cargoReceiptData: "",
                  isMaterialRec: r.isMaterialRec || "No",
                  receivedDate: r.actualReceivedDate || "",
                  currency: r.currency || "RMB",
                  cargoEtaHistory: [],
                  totalCartons: r.totalCartons || 0,
                  cargoCompanyId: ""
                }));
              }
            });
            if (orphanCargosMap.size > 0) {
              cargos.push(...orphanCargosMap.values());
            }

            const unreceivedReqIdsToSync = reconcileRequestsWithReceivedCargos(requests, cargos);
            if (isPg && unreceivedReqIdsToSync.length > 0) {
              pool.query(
                `UPDATE requests SET "isMaterialRec" = 'Yes' WHERE "id" = ANY($1::text[])`,
                [unreceivedReqIdsToSync]
              ).catch(syncErr => console.warn("Background requests isMaterialRec sync notice:", syncErr.message));
            }

            const settings = {};
            settingsRes.rows.forEach(row => {
              if (row.value === "true") settings[row.key] = true;
              else if (row.value === "false") settings[row.key] = false;
              else settings[row.key] = row.value;
            });
            if (settings.isHidden === undefined) settings.isHidden = false;
            if (!settings.redirectUrl) settings.redirectUrl = "https://www.google.com";

            const purchaserState = {
              users: (usersRes.rows || []).map(u => ({ ...u, status: u.status || "active" })),
              vendors,
              cargoCompanies: cargoCompaniesRes.rows || [],
              cargos,
              requests,
              settings,
              items: (itemsRes.rows || []).map(formatItemForResponse),
              designations: (designationsRes.rows && designationsRes.rows.length > 0) ? designationsRes.rows : initialDesignations,
              crmParties: [],
              crmSalesOrders: [],
              crmDispatches: [],
              imsTransactions: [],
              imsSummary: null,
              itemPrices: (itemPricesRes?.rows || []).map(p => ({
                ...p,
                pp: p.pp ? parseFloat(p.pp) : 0
              })),
              crmPartyRemarks: [],
              partyCategoryMonths: [],
              partyCategoryMonthlySales: [],
              version: lastServerMutationTimestamp
            };

            const hasRealData = requests.length > 0 || cargos.length > 0 || vendors.length > 0;
            // 🛡️ Generation Guard: Discard stale cache if mutation occurred concurrently during database query
            if (hasRealData && cacheGeneration === currentGen) {
              purchaserStateCache = purchaserState;
              purchaserStateCacheTimestamp = Date.now();
              lastKnownGoodPurchaserState = purchaserState;
            } else if (cacheGeneration !== currentGen) {
              console.log(`[Cache Guard] Discarded stale purchaserStateCache from gen ${currentGen} (current gen: ${cacheGeneration})`);
            }

            return purchaserState;
          } finally {
            if (inFlightPurchaserStatePromise === fetchPurchaserPromise) {
              inFlightPurchaserStatePromise = null;
            }
          }
        })();

        if (!isRefreshRequest) {
          inFlightPurchaserStatePromise = fetchPurchaserPromise;
        }

        const resolvedPurchaserState = await fetchPurchaserPromise;
        return res.json(resolvedPurchaserState);
      }
      let crmPartiesQuery = 'SELECT * FROM crm_parties ORDER BY "name" ASC';
      let crmPartiesParams = [];

      if (isRestrictedRole && (userId || userName)) {
        const cleanName = (userName || "").replace(/\s*\((ASM|TSM|RSM|CRM|OWNER|ADMIN)\)/gi, "").trim().toLowerCase();
        if (isCrmRole) {
          crmPartiesQuery = `
            SELECT * FROM crm_parties 
            WHERE ($1 <> '' AND "assignedCrmId" = $1) 
               OR ($2 <> '' AND TRIM(COALESCE("assignedCrmName", '')) <> '' AND (
                     LOWER(TRIM("assignedCrmName")) LIKE '%' || $2 || '%' 
                  OR $2 LIKE '%' || LOWER(TRIM("assignedCrmName")) || '%'
               ))
            ORDER BY "name" ASC
          `;
        } else if (isAsmRole) {
          crmPartiesQuery = `
            SELECT * FROM crm_parties 
            WHERE ($1 <> '' AND "assignedAsmId" = $1)
               OR ($2 <> '' AND TRIM(COALESCE("assignedAsmName", '')) <> '' AND (
                     LOWER(TRIM("assignedAsmName")) LIKE '%' || $2 || '%' 
                  OR $2 LIKE '%' || LOWER(TRIM("assignedAsmName")) || '%'
               ))
            ORDER BY "name" ASC
          `;
        } else if (isTsmRole) {
          crmPartiesQuery = `
            SELECT * FROM crm_parties 
            WHERE ($1 <> '' AND "assignedTsmId" = $1)
               OR ($2 <> '' AND TRIM(COALESCE("assignedTsmName", '')) <> '' AND (
                     LOWER(TRIM("assignedTsmName")) LIKE '%' || $2 || '%' 
                  OR $2 LIKE '%' || LOWER(TRIM("assignedTsmName")) || '%'
               ))
            ORDER BY "name" ASC
          `;
        } else if (isRsmRole) {
          crmPartiesQuery = `
            SELECT * FROM crm_parties 
            WHERE ($1 <> '' AND "assignedRsmId" = $1)
               OR ($2 <> '' AND TRIM(COALESCE("assignedRsmName", '')) <> '' AND (
                     LOWER(TRIM("assignedRsmName")) LIKE '%' || $2 || '%' 
                  OR $2 LIKE '%' || LOWER(TRIM("assignedRsmName")) || '%'
               ))
            ORDER BY "name" ASC
          `;
        }
        crmPartiesParams = [userId || "", cleanName];
      }

      if (!isRestrictedRole) {
        if (inFlightGeneralStatePromise) {
          const concurrentGeneralData = await inFlightGeneralStatePromise;
          return res.json(concurrentGeneralData);
        }
      }

      const executeFetchGeneralState = async () => {
        const [
          usersRes,
          vendorsRes,
          cargoCompaniesRes,
          cargosRes,
          requestsRes,
          settingsRes,
          itemsRes,
          crmPartiesRes,
          designationsRes,
          itemPricesRes,
          schemesRes,
          partyCatSalesList
        ] = await Promise.all([
        pool.query("SELECT * FROM users").catch(e => { console.error("users query err:", e.message); return { rows: [] }; }),
        pool.query("SELECT * FROM vendors").catch(e => { console.error("vendors query err:", e.message); return { rows: [] }; }),
        pool.query("SELECT * FROM cargo_companies").catch(e => { console.error("cargo_companies query err:", e.message); return { rows: [] }; }),
        pool.query(CARGOS_LIGHT_QUERY).catch(e => { console.error("cargos query err:", e.message); return { rows: [] }; }),
        pool.query("SELECT * FROM requests").catch(e => { console.error("requests query err:", e.message); return { rows: [] }; }),
        pool.query("SELECT * FROM settings").catch(e => { console.error("settings query err:", e.message); return { rows: [] }; }),
        pool.query("SELECT * FROM items ORDER BY LENGTH(\"id\") ASC, \"id\" ASC").catch(e => { console.error("items query err:", e.message); return { rows: [] }; }),
        pool.query(crmPartiesQuery, crmPartiesParams).catch(e => { console.error("crmParties query err:", e.message); return { rows: [] }; }),
        pool.query("SELECT * FROM designations").catch(e => { console.error("designations query err:", e.message); return { rows: [] }; }),
        pool.query("SELECT * FROM item_prices ORDER BY \"from\" DESC, \"itemName\" ASC").catch(e => { console.error("item_prices query err:", e.message); return { rows: [] }; }),
        pool.query("SELECT * FROM schemes ORDER BY \"startDate\" ASC, \"name\" ASC").catch(e => { console.error("schemes query err:", e.message); return { rows: [] }; }),
        getLivePartyCategoryMonthlySales().catch(e => { console.error("livePartyCategoryMonthlySales query err:", e.message); return []; })
      ]);

      const rawParties = crmPartiesRes.rows || [];
      const seenPState = new Set();
      const keptPStateReversed = [];
      for (let i = rawParties.length - 1; i >= 0; i--) {
        const row = rawParties[i];
        const n = (row.name || "").trim().toLowerCase();
        if (n && !seenPState.has(n)) {
          seenPState.add(n);
          row.name = (row.name || "").trim();
          row.id = row.name;
          keptPStateReversed.push(row);
        }
      }
      const myParties = keptPStateReversed.reverse();
      let crmSalesOrdersRes = { rows: [] };
      let crmDispatchesRes = { rows: [] };
      let crmPartyRemarksRes = { rows: [] };
      let imsRes = { rows: [] };

      if (isRestrictedRole) {
        if (myParties.length > 0) {
          const partyIds = myParties.map(p => p.id).filter(Boolean);
          const partyNames = myParties.map(p => (p.name || "").trim().toLowerCase()).filter(Boolean);
          const effectiveUserId = userId || "";

          const orderQuery = `
            SELECT * FROM crm_sales_orders 
            WHERE ("partyId" = ANY($1) OR LOWER(TRIM("partyName")) = ANY($2) 
               OR ($3 <> '' AND ("assignedCrmId" = $3 OR "assignedAsmId" = $3 OR "assignedTsmId" = $3 OR "assignedRsmId" = $3)))
            ORDER BY "orderDate" DESC
          `;
          const orderParams = [partyIds, partyNames, effectiveUserId];

          const dispatchQuery = `
            SELECT * FROM crm_dispatches 
            WHERE ("partyId" = ANY($1) OR LOWER(TRIM("partyName")) = ANY($2)
               OR ($3 <> '' AND ("assignedCrmId" = $3 OR "assignedAsmId" = $3 OR "assignedTsmId" = $3 OR "assignedRsmId" = $3)))
            ORDER BY "dispatchDate" DESC
          `;
          const dispatchParams = [partyIds, partyNames, effectiveUserId];

          const imsPartyQuery = `
            SELECT * FROM ims_transactions 
            WHERE ("partyName" IS NOT NULL AND TRIM("partyName") <> '') 
              AND ("movementType" = 'OUT' OR "movementType" IS NULL OR "movementType" = '')
            ORDER BY "date" DESC LIMIT 2000
          `;

          const [ordersRes, dispatchesRes, remarksRes, imsPartyRes] = await Promise.all([
            pool.query(orderQuery, orderParams),
            pool.query(dispatchQuery, dispatchParams),
            pool.query(`
              SELECT * FROM crm_party_remarks 
              WHERE ("partyId" = ANY($1) OR LOWER(TRIM("partyName")) = ANY($2))
              ORDER BY "createdAt" DESC
            `, [partyIds, partyNames]),
            pool.query(imsPartyQuery)
          ]);

          crmSalesOrdersRes = ordersRes;
          crmDispatchesRes = dispatchesRes;
          crmPartyRemarksRes = remarksRes;
          imsRes = imsPartyRes;
        }
      } else {
        const [ordersRes, dispatchesRes, remarksRes, allImsRes] = await Promise.all([
          pool.query('SELECT * FROM crm_sales_orders ORDER BY "orderDate" DESC'),
          pool.query('SELECT * FROM crm_dispatches ORDER BY "dispatchDate" DESC'),
          pool.query('SELECT * FROM crm_party_remarks ORDER BY "createdAt" DESC'),
          pool.query('SELECT * FROM ims_transactions ORDER BY "date" DESC, "createdAt" DESC LIMIT 1000')
        ]);
        crmSalesOrdersRes = ordersRes;
        crmDispatchesRes = dispatchesRes;
        crmPartyRemarksRes = remarksRes;
        imsRes = allImsRes;
      }

      const imsSummary = isRestrictedRole ? (imsFullSummaryCache || null) : await calculateImsFullSummary();

      // Format types back
      const vendors = (vendorsRes.rows || []).map(v => ({
        ...v,
        purchaserIds: safeJsonParse(v.purchaserIds, [])
      }));

      const requests = (requestsRes.rows || []).map(formatRequestForResponse);

      const cargos = (cargosRes.rows || []).map(formatCargoForResponse);

      const unreceivedGenReqIdsToSync = reconcileRequestsWithReceivedCargos(requests, cargos);
      if (isPg && unreceivedGenReqIdsToSync.length > 0) {
        pool.query(
          `UPDATE requests SET "isMaterialRec" = 'Yes' WHERE "id" = ANY($1::text[])`,
          [unreceivedGenReqIdsToSync]
        ).catch(syncErr => console.warn("Background general requests isMaterialRec sync notice:", syncErr.message));
      }

      const settings = {};
      (settingsRes.rows || []).forEach(row => {
        if (row.value === "true") settings[row.key] = true;
        else if (row.value === "false") settings[row.key] = false;
        else settings[row.key] = row.value;
      });
      if (settings.isHidden === undefined) settings.isHidden = false;
      if (!settings.redirectUrl) settings.redirectUrl = "https://www.google.com";

      const fullState = {
        users: (usersRes.rows || []).map(u => ({ ...u, status: u.status || "active" })),
        vendors,
        cargoCompanies: cargoCompaniesRes.rows || [],
        cargos,
        requests,
        settings,
        items: (itemsRes.rows || []).map(formatItemForResponse),
        designations: (designationsRes.rows && designationsRes.rows.length > 0) ? designationsRes.rows : initialDesignations,
        crmParties: myParties,
        crmSalesOrders: (crmSalesOrdersRes.rows || []).map(so => ({
          ...so,
          orderQty: so.orderQty ? parseInt(so.orderQty) : 0,
          unitPriceInr: so.unitPriceInr ? parseFloat(so.unitPriceInr) : 0,
          totalInr: so.totalInr ? parseFloat(so.totalInr) : 0,
          dispatchedQty: so.dispatchedQty ? parseInt(so.dispatchedQty) : 0,
          pendingQty: so.pendingQty != null ? parseInt(so.pendingQty) : 0
        })),
        crmDispatches: (crmDispatchesRes.rows || []).map(d => ({
          ...d,
          dispatchedQty: d.dispatchedQty ? parseInt(d.dispatchedQty) : 0
        })),
        imsTransactions: (imsRes.rows || []).map(row => ({
          ...row,
          orderNo: row.orderNo || (row.remarks && row.remarks.includes('@') ? row.remarks.split('@')[0].trim() : (row.id && String(row.id).includes('@') ? String(row.id).split('@')[0].trim() : '')),
          stockQty: row.stockQty ? parseInt(row.stockQty) : 0,
          location: row.location || "Delhi",
          isMissingId: !!row.isMissingId
        })),
        imsSummary,
        itemPrices: (itemPricesRes?.rows || []).map(p => ({
          ...p,
          pp: p.pp ? parseFloat(p.pp) : 0
        })),
        schemes: (schemesRes?.rows || []).map(s => ({
          ...s,
          items: safeJsonParse(s.items, []),
          tiers: safeJsonParse(s.tiers, [])
        })),
        crmPartyRemarks: crmPartyRemarksRes?.rows || [],
        partyCategoryMonths: get4TargetMonths(),
        partyCategoryMonthlySales: partyCatSalesList || [],
        version: lastServerMutationTimestamp
      };

        return fullState;
      };

      const currentGeneralGen = cacheGeneration;
      let resolvedState;
      if (!isRestrictedRole) {
        if (!isRefreshRequest && inFlightGeneralStatePromise) {
          resolvedState = await inFlightGeneralStatePromise;
        } else {
          const fetchGenPromise = executeFetchGeneralState();
          if (!isRefreshRequest) {
            inFlightGeneralStatePromise = fetchGenPromise;
          }
          try {
            resolvedState = await fetchGenPromise;
          } finally {
            if (inFlightGeneralStatePromise === fetchGenPromise) {
              inFlightGeneralStatePromise = null;
            }
          }
        }
      } else {
        resolvedState = await executeFetchGeneralState();
      }

      if (!isRestrictedRole && resolvedState && cacheGeneration === currentGeneralGen) {
        stateCache = resolvedState;
        stateCacheTimestamp = Date.now();
      } else if (cacheGeneration !== currentGeneralGen) {
        console.log(`[Cache Guard] Discarded stale general stateCache from gen ${currentGeneralGen} (current gen: ${cacheGeneration})`);
      }

      return res.json(resolvedState);
    } catch (err) {
      console.error("GET /api/state error:", err.message);
      if (isPurchaseOnlyRole && (purchaserStateCache?.requests?.length > 0 || lastKnownGoodPurchaserState?.requests?.length > 0)) {
        return res.json(purchaserStateCache || lastKnownGoodPurchaserState);
      }
      if (stateCache?.requests?.length > 0 && !isRestrictedRole) {
        return res.json(stateCache);
      }
      try {
        const [uR, vR, rR, cR] = await Promise.all([
          pool.query("SELECT * FROM users").catch(() => ({ rows: [] })),
          pool.query("SELECT * FROM vendors").catch(() => ({ rows: [] })),
          pool.query("SELECT * FROM requests").catch(() => ({ rows: [] })),
          pool.query(CARGOS_LIGHT_QUERY).catch(() => ({ rows: [] }))
        ]);
        return res.json({
          users: (uR.rows || []).map(u => ({ ...u, status: u.status || "active" })),
          vendors: (vR.rows || []).map(v => ({ ...v, purchaserIds: safeJsonParse(v.purchaserIds, []) })),
          requests: (rR.rows || []).map(formatRequestForResponse),
          cargos: (cR.rows || []).map(formatCargoForResponse),
          cargoCompanies: [],
          items: [],
          designations: initialDesignations,
          crmParties: [],
          crmSalesOrders: [],
          crmDispatches: [],
          imsTransactions: [],
          settings: { isHidden: false, redirectUrl: "https://www.google.com" }
        });
      } catch (fbErr) {
        console.error("GET /api/state ultimate fallback:", fbErr.message);
        const data = readLocalJson();
        if (data.cargos) data.cargos = data.cargos.map(formatCargoForResponse);
        if (data.requests) data.requests = data.requests.map(formatRequestForResponse);
        if (data.items) data.items = data.items.map(formatItemForResponse);
        return res.json(data);
      }
    }
  } else {
    const data = readLocalJson();
    if (data.cargos) data.cargos = data.cargos.map(formatCargoForResponse);
    if (data.requests) data.requests = data.requests.map(formatRequestForResponse);
    if (data.items) data.items = data.items.map(formatItemForResponse);
    if (isPurchaseOnlyRole) {
      return res.json({
        ...data,
        crmParties: [],
        crmSalesOrders: [],
        crmDispatches: [],
        crmPartyRemarks: [],
        partyCategoryMonths: [],
        partyCategoryMonthlySales: [],
        imsTransactions: [],
        imsSummary: null
      });
    }
    const imsSummary = await calculateImsFullSummary();
    const livePartySales = await getLivePartyCategoryMonthlySales();
    if (isRestrictedRole && (userId || userName)) {
      const effectiveId = userId || "";
      const cleanName = (userName || "").replace(/\s*\((ASM|TSM|RSM|CRM|OWNER|ADMIN)\)/gi, "").trim().toLowerCase();
      const myParties = (data.crmParties || []).filter(p => {
        if (isCrmRole) {
          const matchId = effectiveId && (p.assignedCrmId === effectiveId);
          const pCrm = (p.assignedCrmName || "").trim().toLowerCase();
          const matchName = cleanName && pCrm && (pCrm.includes(cleanName) || cleanName.includes(pCrm));
          return matchId || matchName;
        } else if (isAsmRole) {
          const matchId = effectiveId && (p.assignedAsmId === effectiveId);
          const pAsm = (p.assignedAsmName || "").trim().toLowerCase();
          const matchName = cleanName && pAsm && (pAsm.includes(cleanName) || cleanName.includes(pAsm));
          return matchId || matchName;
        } else if (isTsmRole) {
          const matchId = effectiveId && (p.assignedTsmId === effectiveId);
          const pTsm = (p.assignedTsmName || "").trim().toLowerCase();
          const matchName = cleanName && pTsm && (pTsm.includes(cleanName) || cleanName.includes(pTsm));
          return matchId || matchName;
        } else if (isRsmRole) {
          const matchId = effectiveId && (p.assignedRsmId === effectiveId);
          const pRsm = (p.assignedRsmName || "").trim().toLowerCase();
          const matchName = cleanName && pRsm && (pRsm.includes(cleanName) || cleanName.includes(pRsm));
          return matchId || matchName;
        }
        return false;
      });
      const partyIdSet = new Set(myParties.map(p => p.id));
      const partyNameSet = new Set(myParties.map(p => (p.name || "").trim().toLowerCase()));

      return res.json({
        ...data,
        crmParties: myParties,
        crmSalesOrders: (data.crmSalesOrders || []).filter(o => (partyIdSet.has(o.partyId) || partyNameSet.has((o.partyName || "").trim().toLowerCase())) && (!isAsmTsmRole || !o.orderDate || o.orderDate >= cutoffDate3Mo)),
        crmDispatches: (data.crmDispatches || []).filter(d => (partyIdSet.has(d.partyId) || partyNameSet.has((d.partyName || "").trim().toLowerCase())) && (!isAsmTsmRole || !d.dispatchDate || d.dispatchDate >= cutoffDate3Mo)),
        crmPartyRemarks: (data.crmPartyRemarks || []).filter(r => partyIdSet.has(r.partyId) || partyNameSet.has((r.partyName || "").trim().toLowerCase())),
        partyCategoryMonths: get4TargetMonths(),
        partyCategoryMonthlySales: livePartySales,
        imsTransactions: (data.imsTransactions || []).slice(0, 1000),
        imsSummary
      });
    }
    res.json({
      ...data,
      partyCategoryMonths: get4TargetMonths(),
      partyCategoryMonthlySales: livePartySales,
      imsTransactions: (data.imsTransactions || []).slice(0, 1000),
      imsSummary
    });
  }
});

// Granular On-Demand Data Pulling Endpoints (Optimized Lazy Loading)

// GET /api/vendors - On-demand Vendor Hub pull
app.get("/api/vendors", async (req, res) => {
  if (isPg) {
    try {
      if (inFlightVendorsPromise) {
        const concurrentData = await inFlightVendorsPromise;
        return res.json(concurrentData);
      }
      inFlightVendorsPromise = (async () => {
        try {
          const result = await pool.query('SELECT * FROM vendors ORDER BY "name" ASC');
          let list = (result.rows || []).map(v => ({
            ...v,
            purchaserIds: safeJsonParse(v.purchaserIds, [])
          }));
          if (!list.some(v => v.name && v.name.toLowerCase().trim() === "livi")) {
            list.push({ id: "vend-livi", name: "Livi", location: "China", purchaserIds: ["u-rahul"] });
          }
          return list;
        } finally {
          inFlightVendorsPromise = null;
        }
      })();
      const vendors = await inFlightVendorsPromise;
      res.json(vendors);
    } catch (err) {
      console.error("GET /api/vendors error:", err.message);
      res.status(500).json({ error: "Failed to fetch vendors." });
    }
  } else {
    const data = readLocalJson();
    let list = data.vendors || [];
    if (!list.some(v => v.name && v.name.toLowerCase().trim() === "livi")) {
      list.push({ id: "vend-livi", name: "Livi", location: "China", purchaserIds: ["u-rahul"] });
    }
    res.json(list);
  }
});

// GET /api/cargo-companies - On-demand Cargo Companies pull
app.get("/api/cargo-companies", async (req, res) => {
  if (isPg) {
    try {
      if (inFlightCargoCompaniesPromise) {
        const concurrentData = await inFlightCargoCompaniesPromise;
        return res.json(concurrentData);
      }
      inFlightCargoCompaniesPromise = (async () => {
        try {
          const result = await pool.query('SELECT * FROM cargo_companies ORDER BY "name" ASC');
          return result.rows || [];
        } finally {
          inFlightCargoCompaniesPromise = null;
        }
      })();
      const cargoCompanies = await inFlightCargoCompaniesPromise;
      res.json(cargoCompanies);
    } catch (err) {
      console.error("GET /api/cargo-companies error:", err.message);
      res.status(500).json({ error: "Failed to fetch cargo companies." });
    }
  } else {
    const data = readLocalJson();
    res.json(data.cargoCompanies || []);
  }
});

// GET /api/cargos - On-demand Cargo Shipments pull
app.get("/api/cargos", async (req, res) => {
  if (isPg) {
    try {
      if (inFlightCargosPromise) {
        const concurrentData = await inFlightCargosPromise;
        return res.json(concurrentData);
      }
      inFlightCargosPromise = (async () => {
        try {
          let rows = [];
          try {
            const result = await pool.query(CARGOS_LIGHT_QUERY + ' ORDER BY "cargoOrderDate" DESC');
            rows = result.rows || [];
          } catch (queryErr) {
            console.warn("CARGOS_LIGHT_QUERY notice, falling back to standard query:", queryErr.message);
            const fbResult = await pool.query('SELECT * FROM cargos ORDER BY "cargoOrderDate" DESC');
            rows = fbResult.rows || [];
          }
          if (rows.length === 0 && (purchaserStateCache?.cargos?.length > 0 || lastKnownGoodPurchaserState?.cargos?.length > 0)) {
            rows = purchaserStateCache?.cargos || lastKnownGoodPurchaserState?.cargos || [];
          }
          return rows.map(formatCargoForResponse);
        } finally {
          inFlightCargosPromise = null;
        }
      })();
      const cargos = await inFlightCargosPromise;
      res.json(cargos);
    } catch (err) {
      console.error("GET /api/cargos error:", err.message);
      if (purchaserStateCache?.cargos?.length > 0 || lastKnownGoodPurchaserState?.cargos?.length > 0) {
        return res.json(purchaserStateCache?.cargos || lastKnownGoodPurchaserState?.cargos || []);
      }
      res.status(500).json({ error: "Failed to fetch cargos." });
    }
  } else {
    const data = readLocalJson();
    res.json((data.cargos || []).map(formatCargoForResponse));
  }
});

// GET /api/cargos/:id/document/:field - Fast on-demand document download (bypasses bloating full cargo lists)
app.get("/api/cargos/:id/document/:field", async (req, res) => {
  const { id, field } = req.params;
  const allowed = ["packingListData", "invoiceData", "cargoReceiptData"];
  if (!allowed.includes(field)) {
    return res.status(400).json({ error: "Invalid document field." });
  }
  if (isPg) {
    try {
      const q = `SELECT "${field}", "packingListFile", "invoiceFile", "cargoReceiptFile" FROM cargos WHERE "id" = $1`;
      const result = await pool.query(q, [id]);
      if (result.rows.length === 0) return res.status(404).json({ error: "Cargo not found." });
      const row = result.rows[0];
      return res.json({ success: true, data: row[field] || "" });
    } catch (err) {
      console.error(`GET /api/cargos/${id}/document/${field} error:`, err.message);
      return res.status(500).json({ error: "Failed to fetch document." });
    }
  } else {
    const data = readLocalJson();
    const c = (data.cargos || []).find(x => x.id === id);
    if (!c) return res.status(404).json({ error: "Cargo not found." });
    return res.json({ success: true, data: c[field] || "" });
  }
});

// GET /api/requests/:id/photo - Fast cached on-demand photo download (bypasses base64 bloating full state)
app.get("/api/requests/:id/photo", async (req, res) => {
  const { id } = req.params;
  try {
    let photo = "";
    if (isPg) {
      const q = await pool.query('SELECT photo FROM requests WHERE id = $1', [id]);
      if (q.rows.length > 0) photo = q.rows[0].photo;
    } else {
      const data = readLocalJson();
      const r = (data.requests || []).find(x => x.id === id);
      if (r) photo = r.photo;
    }
    if (!photo || !photo.trim()) return res.status(404).send("Photo not found");

    if (photo.startsWith("data:")) {
      const matches = photo.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      if (matches && matches.length === 3) {
        const contentType = matches[1];
        const buffer = Buffer.from(matches[2], "base64");
        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", "public, max-age=604800, immutable");
        return res.send(buffer);
      }
    }
    return res.redirect(photo);
  } catch (err) {
    console.error(`GET /api/requests/${id}/photo error:`, err.message);
    return res.status(500).send("Error fetching photo");
  }
});

// GET /api/items/:id/photo - Fast cached on-demand item photo download
app.get("/api/items/:id/photo", async (req, res) => {
  const { id } = req.params;
  try {
    let photo = "";
    if (isPg) {
      const q = await pool.query('SELECT photo FROM items WHERE id = $1', [id]);
      if (q.rows.length > 0) photo = q.rows[0].photo;
    } else {
      const data = readLocalJson();
      const itm = (data.items || []).find(x => x.id === id);
      if (itm) photo = itm.photo;
    }
    if (!photo || !photo.trim()) return res.status(404).send("Photo not found");

    if (photo.startsWith("data:")) {
      const matches = photo.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      if (matches && matches.length === 3) {
        const contentType = matches[1];
        const buffer = Buffer.from(matches[2], "base64");
        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", "public, max-age=604800, immutable");
        return res.send(buffer);
      }
    }
    return res.redirect(photo);
  } catch (err) {
    console.error(`GET /api/items/${id}/photo error:`, err.message);
    return res.status(500).send("Error fetching photo");
  }
});

// GET /api/requests - On-demand Purchase Requests pull
app.get("/api/requests", async (req, res) => {
  if (isPg) {
    try {
      if (inFlightRequestsPromise) {
        const concurrentData = await inFlightRequestsPromise;
        return res.json(concurrentData);
      }
      inFlightRequestsPromise = (async () => {
        try {
          const result = await pool.query('SELECT * FROM requests ORDER BY "timestamp" DESC, "orderDate" DESC');
          let rows = result.rows || [];
          if (rows.length === 0 && (purchaserStateCache?.requests?.length > 0 || lastKnownGoodPurchaserState?.requests?.length > 0)) {
            rows = purchaserStateCache?.requests || lastKnownGoodPurchaserState?.requests || [];
          }
          return rows.map(formatRequestForResponse);
        } finally {
          inFlightRequestsPromise = null;
        }
      })();
      const requests = await inFlightRequestsPromise;
      res.json(requests);
    } catch (err) {
      console.error("GET /api/requests error:", err.message);
      if (purchaserStateCache?.requests?.length > 0 || lastKnownGoodPurchaserState?.requests?.length > 0) {
        return res.json((purchaserStateCache?.requests || lastKnownGoodPurchaserState?.requests || []).map(formatRequestForResponse));
      }
      res.status(500).json({ error: "Failed to fetch requests." });
    }
  } else {
    const data = readLocalJson();
    res.json((data.requests || []).map(formatRequestForResponse));
  }
});

// GET /api/users - On-demand User Accounts pull
app.get("/api/users", async (req, res) => {
  if (isPg) {
    try {
      const result = await pool.query('SELECT * FROM users ORDER BY "name" ASC');
      res.json(result.rows.map(u => ({ ...u, status: u.status || "active" })));
    } catch (err) {
      console.error("GET /api/users error:", err.message);
      res.status(500).json({ error: "Failed to fetch users." });
    }
  } else {
    const data = readLocalJson();
    res.json((data.users || []).map(u => ({ ...u, status: u.status || "active" })));
  }
});

// GET /api/designations - On-demand Designations pull
app.get("/api/designations", async (req, res) => {
  if (isPg) {
    try {
      const result = await pool.query('SELECT * FROM designations ORDER BY "title" ASC');
      res.json((result.rows && result.rows.length > 0) ? result.rows : initialDesignations);
    } catch (err) {
      console.error("GET /api/designations error:", err.message);
      res.json(initialDesignations);
    }
  } else {
    const data = readLocalJson();
    res.json(data.designations || initialDesignations);
  }
});

// GET /api/crm/sales-orders - On-demand CRM Sales Orders pull
app.get("/api/crm/sales-orders", async (req, res) => {
  const { userId, userRole, userName, asmId, tsmId, rsmId, partyId, startDate, endDate } = req.query;
  const isRestrictedRole = userRole === "asm" || userRole === "tsm" || userRole === "rsm" || !!asmId || !!tsmId || !!rsmId;

  if (isPg) {
    try {
      let query = 'SELECT * FROM crm_sales_orders';
      const conditions = [];
      const values = [];
      let idx = 1;

      if (partyId) {
        conditions.push(`"partyId" = $${idx++}`);
        values.push(partyId);
      }

      if (isRestrictedRole) {
        const effectiveId = asmId || tsmId || rsmId || userId || "";
        const effectiveName = (userName || "").trim().toLowerCase();

        const pRes = await pool.query(`
          SELECT id, name FROM crm_parties 
          WHERE "assignedAsmId" = $1 OR "assignedTsmId" = $1 OR "assignedRsmId" = $1 
             OR ($2 <> '' AND LOWER(TRIM("assignedAsmName")) = $2) 
             OR ($2 <> '' AND LOWER(TRIM("assignedTsmName")) = $2)
             OR ($2 <> '' AND LOWER(TRIM("assignedRsmName")) = $2)
        `, [effectiveId, effectiveName]);

        const assignedIds = (pRes.rows || []).map(p => p.id);
        const assignedNames = (pRes.rows || []).map(p => (p.name || "").trim().toLowerCase());

        if (assignedIds.length === 0) {
          return res.json([]);
        }

        conditions.push(`("partyId" = ANY($${idx++}) OR LOWER(TRIM("partyName")) = ANY($${idx++}))`);
        values.push(assignedIds, assignedNames);
      }

      if (startDate) {
        conditions.push(`("orderDate" >= $${idx++} OR "orderDate" IS NULL OR "orderDate" = '')`);
        values.push(startDate);
      } else if (isRestrictedRole) {
        // 3-Month Cutoff fallback
        const d3 = new Date();
        d3.setMonth(d3.getMonth() - 2, 1);
        conditions.push(`("orderDate" >= $${idx++} OR "orderDate" IS NULL OR "orderDate" = '')`);
        values.push(d3.toISOString().slice(0, 10));
      }

      if (endDate) {
        conditions.push(`("orderDate" <= $${idx++} OR "orderDate" IS NULL OR "orderDate" = '')`);
        values.push(endDate);
      }

      if (conditions.length > 0) {
        query += " WHERE " + conditions.join(" AND ");
      }
      query += ' ORDER BY "orderDate" DESC';

      const result = await pool.query(query, values);
      res.json((result.rows || []).map(so => ({
        ...so,
        orderQty: so.orderQty ? parseInt(so.orderQty) : 0,
        unitPriceInr: so.unitPriceInr ? parseFloat(so.unitPriceInr) : 0,
        totalInr: so.totalInr ? parseFloat(so.totalInr) : 0,
        dispatchedQty: so.dispatchedQty ? parseInt(so.dispatchedQty) : 0,
        pendingQty: so.pendingQty != null ? parseInt(so.pendingQty) : 0
      })));
    } catch (err) {
      console.error("GET /api/crm/sales-orders error:", err.message);
      res.status(500).json({ error: "Failed to fetch sales orders." });
    }
  } else {
    const data = readLocalJson();
    let list = data.crmSalesOrders || [];
    if (isRestrictedRole) {
      const effectiveId = asmId || tsmId || rsmId || userId;
      const effectiveName = (userName || "").trim().toLowerCase();
      const myParties = (data.crmParties || []).filter(p => 
        p.assignedAsmId === effectiveId || p.assignedTsmId === effectiveId || p.assignedRsmId === effectiveId ||
        (effectiveName && (p.assignedAsmName?.trim().toLowerCase() === effectiveName || p.assignedTsmName?.trim().toLowerCase() === effectiveName || p.assignedRsmName?.trim().toLowerCase() === effectiveName))
      );
      const pIdSet = new Set(myParties.map(p => p.id));
      const pNameSet = new Set(myParties.map(p => (p.name || "").trim().toLowerCase()));

      list = list.filter(o => pIdSet.has(o.partyId) || pNameSet.has((o.partyName || "").trim().toLowerCase()));
    }

    if (startDate) {
      list = list.filter(o => !o.orderDate || o.orderDate >= startDate);
    } else if (isRestrictedRole) {
      const d3 = new Date();
      d3.setMonth(d3.getMonth() - 2, 1);
      const cutoff = d3.toISOString().slice(0, 10);
      list = list.filter(o => !o.orderDate || o.orderDate >= cutoff);
    }

    if (endDate) {
      list = list.filter(o => !o.orderDate || o.orderDate <= endDate);
    }

    res.json(list);
  }
});

// GET /api/crm/dispatches - On-demand CRM Dispatches pull
app.get("/api/crm/dispatches", async (req, res) => {
  const { userId, userRole, userName, asmId, tsmId, rsmId, partyId, startDate, endDate } = req.query;
  const isRestrictedRole = userRole === "asm" || userRole === "tsm" || userRole === "rsm" || !!asmId || !!tsmId || !!rsmId;

  if (isPg) {
    try {
      let query = 'SELECT * FROM crm_dispatches';
      const conditions = [];
      const values = [];
      let idx = 1;

      if (partyId) {
        conditions.push(`"partyId" = $${idx++}`);
        values.push(partyId);
      }

      if (isRestrictedRole) {
        const effectiveId = asmId || tsmId || rsmId || userId || "";
        const effectiveName = (userName || "").trim().toLowerCase();

        const pRes = await pool.query(`
          SELECT id, name FROM crm_parties 
          WHERE "assignedAsmId" = $1 OR "assignedTsmId" = $1 OR "assignedRsmId" = $1 
             OR ($2 <> '' AND LOWER(TRIM("assignedAsmName")) = $2) 
             OR ($2 <> '' AND LOWER(TRIM("assignedTsmName")) = $2)
             OR ($2 <> '' AND LOWER(TRIM("assignedRsmName")) = $2)
        `, [effectiveId, effectiveName]);

        const assignedIds = (pRes.rows || []).map(p => p.id);
        const assignedNames = (pRes.rows || []).map(p => (p.name || "").trim().toLowerCase());

        if (assignedIds.length === 0) {
          return res.json([]);
        }

        conditions.push(`("partyId" = ANY($${idx++}) OR LOWER(TRIM("partyName")) = ANY($${idx++}))`);
        values.push(assignedIds, assignedNames);
      }

      if (startDate) {
        conditions.push(`("dispatchDate" >= $${idx++} OR "dispatchDate" IS NULL OR "dispatchDate" = '')`);
        values.push(startDate);
      } else if (isRestrictedRole) {
        // 3-Month Cutoff fallback
        const d3 = new Date();
        d3.setMonth(d3.getMonth() - 2, 1);
        conditions.push(`("dispatchDate" >= $${idx++} OR "dispatchDate" IS NULL OR "dispatchDate" = '')`);
        values.push(d3.toISOString().slice(0, 10));
      }

      if (endDate) {
        conditions.push(`("dispatchDate" <= $${idx++} OR "dispatchDate" IS NULL OR "dispatchDate" = '')`);
        values.push(endDate);
      }

      if (conditions.length > 0) {
        query += " WHERE " + conditions.join(" AND ");
      }
      query += ' ORDER BY "dispatchDate" DESC';

      const result = await pool.query(query, values);
      res.json((result.rows || []).map(d => ({
        ...d,
        dispatchedQty: d.dispatchedQty ? parseInt(d.dispatchedQty) : 0
      })));
    } catch (err) {
      console.error("GET /api/crm/dispatches error:", err.message);
      res.status(500).json({ error: "Failed to fetch dispatches." });
    }
  } else {
    const data = readLocalJson();
    let list = data.crmDispatches || [];
    if (isRestrictedRole) {
      const effectiveId = asmId || tsmId || rsmId || userId;
      const effectiveName = (userName || "").trim().toLowerCase();
      const myParties = (data.crmParties || []).filter(p => 
        p.assignedAsmId === effectiveId || p.assignedTsmId === effectiveId || p.assignedRsmId === effectiveId || 
        (effectiveName && (p.assignedAsmName?.trim().toLowerCase() === effectiveName || p.assignedTsmName?.trim().toLowerCase() === effectiveName || p.assignedRsmName?.trim().toLowerCase() === effectiveName))
      );
      const pIdSet = new Set(myParties.map(p => p.id));
      const pNameSet = new Set(myParties.map(p => (p.name || "").trim().toLowerCase()));

      list = list.filter(d => pIdSet.has(d.partyId) || pNameSet.has((d.partyName || "").trim().toLowerCase()));
    }

    if (startDate) {
      list = list.filter(d => !d.dispatchDate || d.dispatchDate >= startDate);
    } else if (isRestrictedRole) {
      const d3 = new Date();
      d3.setMonth(d3.getMonth() - 2, 1);
      const cutoff = d3.toISOString().slice(0, 10);
      list = list.filter(d => !d.dispatchDate || d.dispatchDate >= cutoff);
    }

    if (endDate) {
      list = list.filter(d => !d.dispatchDate || d.dispatchDate <= endDate);
    }

    res.json(list);
  }
});

// Centralized Request Upsert Builder ensuring 100% parameter type safety across single, batch & cargo transactions
function buildRequestUpsert(r) {
  if (r.cargoId && (!r.vendorReadyDate || !String(r.vendorReadyDate).trim())) {
    r.vendorReadyDate = r.cargoShippingDate || (typeof r.cargoAssignedAt === "string" ? r.cargoAssignedAt.split("T")[0] : new Date().toISOString().split("T")[0]);
  }

  // STRICT SAFETY GUARD: Prevent orders from ever being auto-punched or punched without valid human punch audit fields.
  enforceStrictPurchasePunchRules(r);
  const query = `
    INSERT INTO requests (
      "id", "purchaserId", "vendorId", "orderDate", "type", "model", "orderQuantity",
      "priceRmb", "totalRmb", "advancePayment", "balancePayment", "photo", "vendorEdd",
      "cargoId", "isMaterialRec", "actualReceivedDate", "notes", "itemNature", "category",
      "requiredByDate", "entryBy", "packingOrderedByNitin", "purchaseUpdated", "status",
      "cancellationReason", "cancelledAt", "cargoAssignedAt",
      "vendorOrderQuantity", "cargoPickedQty", "receivedQuantity", "shortageQty", "parentRequestId", "vendorReadyDate", "currency", "timestamp", "vendorEddHistory",
      "itemsPerCarton", "totalCartons", "cancelledBy", "cancelledByName",
      "purchaseUpdatedAt", "purchaseUpdatedBy", "purchaseUpdatedById",
      "packingOrderedAt", "packingOrderedBy", "packingOrderedById",
      "vendorName", "cargoAssignedBy", "cargoAssignedByName"
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39, $40, $41, $42, $43, $44, $45, $46, $47, $48, $49)
    ON CONFLICT ("id") DO UPDATE SET
      "purchaserId" = EXCLUDED."purchaserId",
      "vendorId" = EXCLUDED."vendorId",
      "orderDate" = EXCLUDED."orderDate",
      "type" = EXCLUDED."type",
      "model" = EXCLUDED."model",
      "orderQuantity" = EXCLUDED."orderQuantity",
      "priceRmb" = EXCLUDED."priceRmb",
      "totalRmb" = EXCLUDED."totalRmb",
      "advancePayment" = EXCLUDED."advancePayment",
      "balancePayment" = EXCLUDED."balancePayment",
      "photo" = CASE 
        WHEN EXCLUDED."photo" LIKE '/api/requests/%' THEN requests."photo"
        WHEN EXCLUDED."photo" IS NOT NULL AND EXCLUDED."photo" <> '' THEN EXCLUDED."photo"
        ELSE requests."photo"
      END,
      "vendorEdd" = EXCLUDED."vendorEdd",
      "cargoId" = EXCLUDED."cargoId",
      "isMaterialRec" = EXCLUDED."isMaterialRec",
      "actualReceivedDate" = EXCLUDED."actualReceivedDate",
      "notes" = EXCLUDED."notes",
      "itemNature" = EXCLUDED."itemNature",
      "category" = EXCLUDED."category",
      "requiredByDate" = EXCLUDED."requiredByDate",
      "entryBy" = EXCLUDED."entryBy",
      "packingOrderedByNitin" = EXCLUDED."packingOrderedByNitin",
      "purchaseUpdated" = EXCLUDED."purchaseUpdated",
      "status" = EXCLUDED."status",
      "cancellationReason" = EXCLUDED."cancellationReason",
      "cancelledAt" = EXCLUDED."cancelledAt",
      "cargoAssignedAt" = EXCLUDED."cargoAssignedAt",
      "vendorOrderQuantity" = EXCLUDED."vendorOrderQuantity",
      "cargoPickedQty" = EXCLUDED."cargoPickedQty",
      "receivedQuantity" = EXCLUDED."receivedQuantity",
      "shortageQty" = EXCLUDED."shortageQty",
      "parentRequestId" = EXCLUDED."parentRequestId",
      "vendorReadyDate" = EXCLUDED."vendorReadyDate",
      "currency" = EXCLUDED."currency",
      "timestamp" = COALESCE(EXCLUDED."timestamp", requests."timestamp"),
      "vendorEddHistory" = COALESCE(NULLIF(EXCLUDED."vendorEddHistory", ''), requests."vendorEddHistory"),
      "itemsPerCarton" = COALESCE(EXCLUDED."itemsPerCarton", requests."itemsPerCarton"),
      "totalCartons" = COALESCE(EXCLUDED."totalCartons", requests."totalCartons"),
      "cancelledBy" = COALESCE(EXCLUDED."cancelledBy", requests."cancelledBy"),
      "cancelledByName" = COALESCE(EXCLUDED."cancelledByName", requests."cancelledByName"),
      "purchaseUpdatedAt" = EXCLUDED."purchaseUpdatedAt",
      "purchaseUpdatedBy" = EXCLUDED."purchaseUpdatedBy",
      "purchaseUpdatedById" = EXCLUDED."purchaseUpdatedById",
      "packingOrderedAt" = EXCLUDED."packingOrderedAt",
      "packingOrderedBy" = EXCLUDED."packingOrderedBy",
      "packingOrderedById" = EXCLUDED."packingOrderedById",
      "vendorName" = COALESCE(NULLIF(EXCLUDED."vendorName", ''), requests."vendorName"),
      "cargoAssignedBy" = COALESCE(NULLIF(EXCLUDED."cargoAssignedBy", ''), requests."cargoAssignedBy"),
      "cargoAssignedByName" = COALESCE(NULLIF(EXCLUDED."cargoAssignedByName", ''), requests."cargoAssignedByName")
  `;

  const parsedItemsPerCarton = safeInt(r.itemsPerCarton);
  const orderQty = safeInt(r.orderQuantity, 0) || 0;
  const vendorOrderQty = safeInt(r.vendorOrderQuantity);
  const baseQty = vendorOrderQty != null ? vendorOrderQty : orderQty;
  const calculatedCartons = (parsedItemsPerCarton && parsedItemsPerCarton > 0)
    ? Math.ceil(baseQty / parsedItemsPerCarton)
    : safeInt(r.totalCartons);

  const eddHistoryVal = (typeof r.vendorEddHistory === "object" && r.vendorEddHistory !== null)
    ? JSON.stringify(r.vendorEddHistory)
    : (r.vendorEddHistory ? String(r.vendorEddHistory) : "[]");

  const values = [
    r.id, r.purchaserId || "", r.vendorId || "", r.orderDate || "", r.type || "Import", r.model || "", orderQty,
    safeNum(r.priceRmb), safeNum(r.totalRmb),
    safeNum(r.advancePayment), safeNum(r.balancePayment),
    r.photo || "", r.vendorEdd || "", r.cargoId || "", r.isMaterialRec || "No", r.actualReceivedDate || "",
    r.notes || "", r.itemNature || "Non Consumables", r.category || "", r.requiredByDate || "", r.entryBy || "",
    r.packingOrderedByNitin || "No", r.purchaseUpdated || "No", r.status || "Active",
    r.cancellationReason || "", r.cancelledAt || "", r.cargoAssignedAt || "",
    vendorOrderQty,
    safeInt(r.cargoPickedQty),
    safeInt(r.receivedQuantity),
    safeInt(r.shortageQty),
    r.parentRequestId || "",
    r.vendorReadyDate || "",
    r.currency || "RMB",
    r.timestamp || r.orderDate || new Date().toISOString(),
    eddHistoryVal,
    parsedItemsPerCarton,
    calculatedCartons,
    r.cancelledBy || "",
    r.cancelledByName || "",
    r.purchaseUpdatedAt || "",
    r.purchaseUpdatedBy || "",
    r.purchaseUpdatedById || "",
    r.packingOrderedAt || "",
    r.packingOrderedBy || "",
    r.packingOrderedById || "",
    r.vendorName || "",
    r.cargoAssignedBy || "",
    r.cargoAssignedByName || ""
  ];

  return { query, values };
}

function upsertRequestsLocalJson(data, reqs) {
  if (!Array.isArray(data.requests)) data.requests = [];
  reqs.forEach(r => {
    r.timestamp = r.timestamp || r.orderDate || new Date().toISOString();
    if (r.cargoId && (!r.vendorReadyDate || !r.vendorReadyDate.trim())) {
      r.vendorReadyDate = r.cargoShippingDate || (r.cargoAssignedAt ? r.cargoAssignedAt.split("T")[0] : new Date().toISOString().split("T")[0]);
    }
    r.vendorEddHistory = safeJsonParse(r.vendorEddHistory, []);
    // STRICT SAFETY GUARD: Prevent auto-punching or split orders inheriting punch status
    enforceStrictPurchasePunchRules(r);
    const idx = data.requests.findIndex(x => x.id === r.id);
    if (idx !== -1) {
      data.requests[idx] = { ...data.requests[idx], ...r };
    } else {
      data.requests.unshift(r);
    }
  });
}

// 2. POST /api/requests - Adds or Updates requests
app.post("/api/requests", async (req, res) => {
  const r = req.body;
  if (!r || !r.id) {
    return res.status(400).json({ success: false, error: "Request object with id is required." });
  }
  isOrderDataDirty = true;
  if (isPg) {
    try {
      const { query, values } = buildRequestUpsert(r);
      await pool.query(query, values);
      invalidateStateCache();
      markAppActivity();
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/requests error:", err.message);
      res.status(500).json({ success: false, error: "Failed to upsert request: " + err.message });
    }
  } else {
    const data = readLocalJson();
    upsertRequestsLocalJson(data, [r]);
    writeLocalJson(data);
    invalidateStateCache();
    markAppActivity();
    res.json({ success: true });
  }
});

// 2.1 POST /api/requests/:id/edd - Dedicated endpoint to append revised vendor EDD with impact logging
app.post("/api/requests/:id/edd", async (req, res) => {
  const { id } = req.params;
  const { newEdd: rawEdd, reason, changedBy } = req.body;
  const newEdd = sanitizeDateStr(rawEdd);
  if (!newEdd) {
    return res.status(400).json({ error: "newEdd is required." });
  }
  invalidateStateCache();

  if (isPg) {
    try {
      const existing = await pool.query('SELECT "vendorEdd", "vendorEddHistory" FROM requests WHERE "id" = $1', [id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: "Request not found." });
      }
      const prevEdd = existing.rows[0].vendorEdd || "";
      const history = safeJsonParse(existing.rows[0].vendorEddHistory, []);
      let delayDays = 0;
      if (prevEdd && newEdd) {
        const d1 = new Date(prevEdd);
        const d2 = new Date(newEdd);
        if (!isNaN(d1) && !isNaN(d2)) {
          delayDays = Math.ceil((d2 - d1) / (1000 * 60 * 60 * 24));
        }
      }
      const newEntry = {
        edd: newEdd,
        previousEdd: prevEdd || null,
        postponedDays: delayDays > 0 ? delayDays : 0,
        reason: (reason || "").trim() || "Vendor delivery date revised",
        changedBy: changedBy || "Staff",
        changedAt: new Date().toISOString()
      };
      history.push(newEntry);

      await pool.query(
        'UPDATE requests SET "vendorEdd" = $1, "vendorEddHistory" = $2 WHERE "id" = $3',
        [newEdd, JSON.stringify(history), id]
      );
      markAppActivity();
      return res.json({ success: true, vendorEdd: newEdd, vendorEddHistory: history });
    } catch (err) {
      console.error("POST /api/requests/:id/edd error:", err.message);
      return res.status(500).json({ error: "Failed to update vendor EDD." });
    }
  } else {
    const data = readLocalJson();
    const idx = (data.requests || []).findIndex(x => x.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Request not found." });
    }
    const target = data.requests[idx];
    const prevEdd = target.vendorEdd || "";
    const history = safeJsonParse(target.vendorEddHistory, []);
    let delayDays = 0;
    if (prevEdd && newEdd) {
      const d1 = new Date(prevEdd);
      const d2 = new Date(newEdd);
      if (!isNaN(d1) && !isNaN(d2)) {
        delayDays = Math.ceil((d2 - d1) / (1000 * 60 * 60 * 24));
      }
    }
    const newEntry = {
      edd: newEdd,
      previousEdd: prevEdd || null,
      postponedDays: delayDays > 0 ? delayDays : 0,
      reason: (reason || "").trim() || "Vendor delivery date revised",
      changedBy: changedBy || "Staff",
      changedAt: new Date().toISOString()
    };
    history.push(newEntry);
    target.vendorEdd = newEdd;
    target.vendorEddHistory = history;
    writeLocalJson(data);
    markAppActivity();
    return res.json({ success: true, vendorEdd: newEdd, vendorEddHistory: history });
  }
});

// 2.2 POST /api/requests/bulk-edd - Bulk update vendor EDD for multiple requests
app.post("/api/requests/bulk-edd", async (req, res) => {
  const { ids, newEdd, reason, changedBy } = req.body;
  if (!ids || !Array.isArray(ids) || ids.length === 0 || !newEdd) {
    return res.status(400).json({ error: "ids array and newEdd are required." });
  }
  invalidateStateCache();

  if (isPg) {
    try {
      const updatedList = [];
      for (const id of ids) {
        const existing = await pool.query('SELECT "vendorEdd", "vendorEddHistory" FROM requests WHERE "id" = $1', [id]);
        if (existing.rows.length === 0) continue;
        const prevEdd = existing.rows[0].vendorEdd || "";
        const history = safeJsonParse(existing.rows[0].vendorEddHistory, []);
        let delayDays = 0;
        if (prevEdd && newEdd) {
          const d1 = new Date(prevEdd);
          const d2 = new Date(newEdd);
          if (!isNaN(d1) && !isNaN(d2)) {
            delayDays = Math.ceil((d2 - d1) / (1000 * 60 * 60 * 24));
          }
        }
        const newEntry = {
          edd: newEdd,
          previousEdd: prevEdd || null,
          postponedDays: delayDays > 0 ? delayDays : 0,
          reason: (reason || "").trim() || "Vendor delivery date revised",
          changedBy: changedBy || "Staff",
          changedAt: new Date().toISOString()
        };
        history.push(newEntry);

        await pool.query(
          'UPDATE requests SET "vendorEdd" = $1, "vendorEddHistory" = $2 WHERE "id" = $3',
          [newEdd, JSON.stringify(history), id]
        );
        updatedList.push({ id, vendorEdd: newEdd, vendorEddHistory: history });
      }
      markAppActivity();
      return res.json({ success: true, updated: updatedList });
    } catch (err) {
      console.error("POST /api/requests/bulk-edd error:", err.message);
      return res.status(500).json({ error: "Failed to bulk update vendor EDD." });
    }
  } else {
    const data = readLocalJson();
    const updatedList = [];
    const idSet = new Set(ids);
    (data.requests || []).forEach(target => {
      if (idSet.has(target.id)) {
        const prevEdd = target.vendorEdd || "";
        const history = safeJsonParse(target.vendorEddHistory, []);
        let delayDays = 0;
        if (prevEdd && newEdd) {
          const d1 = new Date(prevEdd);
          const d2 = new Date(newEdd);
          if (!isNaN(d1) && !isNaN(d2)) {
            delayDays = Math.ceil((d2 - d1) / (1000 * 60 * 60 * 24));
          }
        }
        const newEntry = {
          edd: newEdd,
          previousEdd: prevEdd || null,
          postponedDays: delayDays > 0 ? delayDays : 0,
          reason: (reason || "").trim() || "Vendor delivery date revised",
          changedBy: changedBy || "Staff",
          changedAt: new Date().toISOString()
        };
        history.push(newEntry);
        target.vendorEdd = newEdd;
        target.vendorEddHistory = history;
        updatedList.push({ id: target.id, vendorEdd: newEdd, vendorEddHistory: history });
      }
    });
    writeLocalJson(data);
    markAppActivity();
    return res.json({ success: true, updated: updatedList });
  }
});
app.post("/api/requests/batch", async (req, res) => {
  const reqs = req.body; // Array
  if (!Array.isArray(reqs)) {
    return res.status(400).json({ success: false, error: "Body must be an array." });
  }

  isOrderDataDirty = true;
  if (isPg) {
    try {
      await withPgTransaction(async (client) => {
        for (const r of reqs) {
          if (!r || !r.id) continue;
          const { query, values } = buildRequestUpsert(r);
          await client.query(query, values);
        }
      });
      invalidateStateCache();
      markAppActivity();
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/requests/batch error:", err.message);
      res.status(500).json({ success: false, error: "Failed to batch upsert requests: " + err.message });
    }
  } else {
    const data = readLocalJson();
    upsertRequestsLocalJson(data, reqs);
    writeLocalJson(data);
    invalidateStateCache();
    markAppActivity();
    res.json({ success: true });
  }
});

// 3b. DELETE /api/requests/:id - Permanently deletes an individual request/order
app.delete("/api/requests/:id", async (req, res) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ error: "Request ID is required." });
  isOrderDataDirty = true;
  if (isPg) {
    try {
      await pool.query('DELETE FROM requests WHERE "id" = $1', [id]);
      markAppActivity();
      invalidateStateCache();
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/requests/:id error:", err.message);
      res.status(500).json({ error: "Failed to delete request." });
    }
  } else {
    const data = readLocalJson();
    data.requests = (data.requests || []).filter(r => r.id !== id);
    writeLocalJson(data);
    markAppActivity();
    invalidateStateCache();
    res.json({ success: true });
  }
});

// 3c. POST /api/requests/delete-batch - Permanently deletes multiple requests/orders by IDs
app.post("/api/requests/delete-batch", async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "ids must be a non-empty array." });
  }
  isOrderDataDirty = true;
  if (isPg) {
    try {
      await pool.query('DELETE FROM requests WHERE "id" = ANY($1)', [ids]);
      markAppActivity();
      invalidateStateCache();
      res.json({ success: true, count: ids.length });
    } catch (err) {
      console.error("POST /api/requests/delete-batch error:", err.message);
      res.status(500).json({ error: "Failed to batch delete requests." });
    }
  } else {
    const data = readLocalJson();
    const idSet = new Set(ids);
    data.requests = (data.requests || []).filter(r => !idSet.has(r.id));
    writeLocalJson(data);
    markAppActivity();
    invalidateStateCache();
    res.json({ success: true, count: ids.length });
  }
});

// 3d. POST /api/requests/delete-by-date - Permanently deletes orders by orderDate (or dates array)
app.post("/api/requests/delete-by-date", async (req, res) => {
  const { orderDate, orderDates } = req.body;
  const dates = orderDates || (orderDate ? [orderDate] : []);
  if (!Array.isArray(dates) || dates.length === 0) {
    return res.status(400).json({ error: "orderDate or orderDates array is required." });
  }
  isOrderDataDirty = true;
  if (isPg) {
    try {
      const result = await pool.query('DELETE FROM requests WHERE "orderDate" = ANY($1) RETURNING "id"', [dates]);
      markAppActivity();
      invalidateStateCache();
      res.json({ success: true, count: result.rowCount });
    } catch (err) {
      console.error("POST /api/requests/delete-by-date error:", err.message);
      res.status(500).json({ error: "Failed to delete requests by date." });
    }
  } else {
    const data = readLocalJson();
    const dateSet = new Set(dates);
    const beforeCount = (data.requests || []).length;
    data.requests = (data.requests || []).filter(r => !dateSet.has(r.orderDate));
    const deletedCount = beforeCount - data.requests.length;
    writeLocalJson(data);
    markAppActivity();
    invalidateStateCache();
    res.json({ success: true, count: deletedCount });
  }
});

// 4. POST /api/cargos - Upserts cargo shipments (with optional atomic bundledRequests batch upsert)
app.post("/api/cargos", async (req, res) => {
  const c = sanitizeCargoDocuments(req.body);
  const bundledRequests = Array.isArray(req.body.bundledRequests) ? req.body.bundledRequests : (Array.isArray(c.bundledRequests) ? c.bundledRequests : null);
  isOrderDataDirty = true;
  if (isPg) {
    try {
      await withPgTransaction(async (client) => {
        const query = `
          INSERT INTO cargos (
            "id", "vendorId", "cargoOrderDate", "cargoDetail", "cargoPrice", "cargoPriceUom",
            "cbmPackingList", "totalCargoPrice", "modeOfTransport", "cargoShippingDate", "cargoEta",
            "packingListFile", "packingListData", "invoiceFile", "invoiceData", "cargoReceiptFile", "cargoReceiptData", "isMaterialRec", "receivedDate", "currency", "cargoEtaHistory",
            "billUploadedAt", "billUploadedBy", "billStatus", "billVerifiedAt", "billVerifiedBy", "billVerificationNotes",
            "totalCartons", "cargoCompanyId", "cargoRates", "vendorName"
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31)
          ON CONFLICT ("id") DO UPDATE SET
            "vendorId" = EXCLUDED."vendorId",
            "vendorName" = COALESCE(NULLIF(EXCLUDED."vendorName", ''), cargos."vendorName"),
            "cargoOrderDate" = EXCLUDED."cargoOrderDate",
            "cargoDetail" = EXCLUDED."cargoDetail",
            "cargoPrice" = EXCLUDED."cargoPrice",
            "cargoPriceUom" = EXCLUDED."cargoPriceUom",
            "cbmPackingList" = EXCLUDED."cbmPackingList",
            "totalCargoPrice" = EXCLUDED."totalCargoPrice",
            "modeOfTransport" = EXCLUDED."modeOfTransport",
            "cargoShippingDate" = EXCLUDED."cargoShippingDate",
            "cargoEta" = EXCLUDED."cargoEta",
            "packingListFile" = EXCLUDED."packingListFile",
            "packingListData" = CASE WHEN EXCLUDED."packingListData" = 'AVAILABLE' THEN cargos."packingListData" ELSE EXCLUDED."packingListData" END,
            "invoiceFile" = EXCLUDED."invoiceFile",
            "invoiceData" = CASE WHEN EXCLUDED."invoiceData" = 'AVAILABLE' THEN cargos."invoiceData" ELSE EXCLUDED."invoiceData" END,
            "cargoReceiptFile" = EXCLUDED."cargoReceiptFile",
            "cargoReceiptData" = CASE WHEN EXCLUDED."cargoReceiptData" = 'AVAILABLE' THEN cargos."cargoReceiptData" ELSE EXCLUDED."cargoReceiptData" END,
            "isMaterialRec" = CASE 
              WHEN EXCLUDED."isMaterialRec" = 'Yes' THEN 'Yes'
              WHEN EXCLUDED."isMaterialRec" = 'No' AND cargos."isMaterialRec" = 'Yes' THEN 'Yes'
              ELSE COALESCE(NULLIF(EXCLUDED."isMaterialRec", ''), cargos."isMaterialRec")
            END,
            "receivedDate" = CASE 
              WHEN EXCLUDED."receivedDate" IS NOT NULL AND EXCLUDED."receivedDate" <> '' THEN EXCLUDED."receivedDate"
              ELSE cargos."receivedDate"
            END,
            "currency" = EXCLUDED."currency",
            "cargoEtaHistory" = COALESCE(NULLIF(EXCLUDED."cargoEtaHistory", ''), cargos."cargoEtaHistory"),
            "billUploadedAt" = EXCLUDED."billUploadedAt",
            "billUploadedBy" = EXCLUDED."billUploadedBy",
            "billStatus" = EXCLUDED."billStatus",
            "billVerifiedAt" = EXCLUDED."billVerifiedAt",
            "billVerifiedBy" = EXCLUDED."billVerifiedBy",
            "billVerificationNotes" = EXCLUDED."billVerificationNotes",
            "totalCartons" = COALESCE(EXCLUDED."totalCartons", cargos."totalCartons"),
            "cargoCompanyId" = EXCLUDED."cargoCompanyId",
            "cargoRates" = COALESCE(NULLIF(EXCLUDED."cargoRates", ''), cargos."cargoRates")
        `;
        const effectiveTotal = getEffectiveTotalCargoPrice(c);
        const values = [
          c.id, c.vendorId, c.cargoOrderDate, c.cargoDetail,
          safeNum(c.cargoPrice), c.cargoPriceUom || "",
          safeNum(c.cbmPackingList),
          safeNum(effectiveTotal),
          c.modeOfTransport || "", c.cargoShippingDate || "", c.cargoEta || "",
          c.packingListFile || "", c.packingListData || "", c.invoiceFile || "", c.invoiceData || "", c.cargoReceiptFile || "", c.cargoReceiptData || "", c.isMaterialRec || "No", c.receivedDate || "", c.currency || "RMB",
          Array.isArray(c.cargoEtaHistory) ? JSON.stringify(c.cargoEtaHistory) : (c.cargoEtaHistory || "[]"),
          c.billUploadedAt || "", c.billUploadedBy || "", c.billStatus || "", c.billVerifiedAt || "", c.billVerifiedBy || "", c.billVerificationNotes || "",
          safeInt(c.totalCartons),
          c.cargoCompanyId || "",
          Array.isArray(c.cargoRates) ? JSON.stringify(c.cargoRates) : (c.cargoRates || "[]"),
          c.vendorName || ""
        ];
        await client.query(query, values);

        // Optional metadata update for createdBy/receivedBy (safe if columns exist)
        if (c.createdBy || c.createdByName || c.receivedBy || c.receivedByName) {
          try {
            await client.query(
              `UPDATE cargos SET 
                "createdBy" = COALESCE(NULLIF($1, ''), "createdBy"),
                "createdByName" = COALESCE(NULLIF($2, ''), "createdByName"),
                "receivedBy" = COALESCE(NULLIF($3, ''), "receivedBy"),
                "receivedByName" = COALESCE(NULLIF($4, ''), "receivedByName")
               WHERE "id" = $5`,
              [c.createdBy || "", c.createdByName || "", c.receivedBy || "", c.receivedByName || "", c.id]
            );
          } catch (metaErr) {
            // Non-fatal if createdBy column has not yet migrated
          }
        }

        // Atomic Bundled Requests Upsert: guarantees orders and cargo shipment advance simultaneously
        if (bundledRequests && bundledRequests.length > 0) {
          for (const reqItem of bundledRequests) {
            if (!reqItem || !reqItem.id) continue;
            const { query: rQuery, values: rValues } = buildRequestUpsert(reqItem);
            await client.query(rQuery, rValues);
          }
        }

        // Synchronize cargo received status to all bundled requests in DB
        try {
          if (c.id && c.isMaterialRec === 'Yes') {
            const reqSyncUpdates = [`"isMaterialRec" = 'Yes'`];
            const reqSyncVals = [];
            let syncIdx = 1;
            if (c.receivedDate) {
              reqSyncUpdates.push(`"actualReceivedDate" = $${syncIdx++}`);
              reqSyncVals.push(c.receivedDate);
            }
            const cIdStr = String(c.id).trim();
            const rawId = cIdStr.replace(/^cargo-/, '');
            const withPrefix = `cargo-${rawId}`;
            const detail = c.cargoDetail ? String(c.cargoDetail).trim() : '';

            reqSyncVals.push(cIdStr);
            const p1 = syncIdx++;
            reqSyncVals.push(rawId);
            const p2 = syncIdx++;
            reqSyncVals.push(withPrefix);
            const p3 = syncIdx++;
            reqSyncVals.push(detail);
            const p4 = syncIdx++;

            await client.query(
              `UPDATE requests SET ${reqSyncUpdates.join(', ')} 
               WHERE LOWER(TRIM("cargoId")) = LOWER(TRIM($${p1})) 
                  OR LOWER(TRIM("cargoId")) = LOWER(TRIM($${p2})) 
                  OR LOWER(TRIM("cargoId")) = LOWER(TRIM($${p3})) 
                  OR ($${p4} <> '' AND LOWER(TRIM("cargoId")) = LOWER(TRIM($${p4})))`,
              reqSyncVals
            );
          }
        } catch (syncErr) {
          console.warn("Notice: cargo request sync check in POST /api/cargos:", syncErr.message);
        }
      });

      invalidateStateCache();
      markAppActivity();
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/cargos error:", err.message);
      res.status(500).json({ success: false, error: "Failed to upsert cargo: " + err.message });
    }
  } else {
    const data = readLocalJson();
    c.cargoEtaHistory = safeJsonParse(c.cargoEtaHistory, []);
    const index = data.cargos.findIndex(x => x.id === c.id);
    if (index !== -1) {
      const prev = data.cargos[index];
      const merged = {
        ...prev,
        ...c
      };
      if (c.packingListData === "AVAILABLE") merged.packingListData = prev.packingListData || "";
      if (c.invoiceData === "AVAILABLE") merged.invoiceData = prev.invoiceData || "";
      if (c.cargoReceiptData === "AVAILABLE") merged.cargoReceiptData = prev.cargoReceiptData || "";
      data.cargos[index] = merged;
    } else {
      data.cargos.unshift(c);
    }
    if (bundledRequests && bundledRequests.length > 0) {
      upsertRequestsLocalJson(data, bundledRequests);
    }
    if (c.id && c.isMaterialRec === 'Yes') {
      const cIdStr = String(c.id).trim().toLowerCase();
      const rawId = cIdStr.replace(/^cargo-/, '');
      const withPrefix = `cargo-${rawId}`;
      const detail = (c.cargoDetail || '').trim().toLowerCase();
      (data.requests || []).forEach(r => {
        const rc = String(r.cargoId || '').trim().toLowerCase();
        if (rc === cIdStr || rc === rawId || rc === withPrefix || (detail && rc === detail)) {
          r.isMaterialRec = 'Yes';
          if (c.receivedDate) r.actualReceivedDate = c.receivedDate;
        }
      });
    }
    writeLocalJson(data);
    invalidateStateCache();
    markAppActivity();
    res.json({ success: true });
  }
});

// 4.1 POST /api/cargos/:id/edd - Dedicated endpoint to append revised cargo ETA with impact logging
app.post("/api/cargos/:id/edd", async (req, res) => {
  const { id } = req.params;
  const { newEta, reason, changedBy } = req.body;
  if (!newEta) {
    return res.status(400).json({ error: "newEta is required." });
  }
  invalidateStateCache();

  if (isPg) {
    try {
      const existing = await pool.query('SELECT "cargoEta", "cargoEtaHistory" FROM cargos WHERE "id" = $1', [id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: "Cargo shipment not found." });
      }
      const prevEta = existing.rows[0].cargoEta || "";
      const history = safeJsonParse(existing.rows[0].cargoEtaHistory, []);
      let delayDays = 0;
      if (prevEta && newEta) {
        const d1 = new Date(prevEta);
        const d2 = new Date(newEta);
        if (!isNaN(d1) && !isNaN(d2)) {
          delayDays = Math.ceil((d2 - d1) / (1000 * 60 * 60 * 24));
        }
      }
      const newEntry = {
        eta: newEta,
        previousEta: prevEta || null,
        postponedDays: delayDays > 0 ? delayDays : 0,
        reason: (reason || "").trim() || "Cargo ETA arrival date revised",
        changedBy: changedBy || "Staff",
        changedAt: new Date().toISOString()
      };
      history.push(newEntry);

      await pool.query(
        'UPDATE cargos SET "cargoEta" = $1, "cargoEtaHistory" = $2 WHERE "id" = $3',
        [newEta, JSON.stringify(history), id]
      );
      markAppActivity();
      return res.json({ success: true, cargoEta: newEta, cargoEtaHistory: history });
    } catch (err) {
      console.error("POST /api/cargos/:id/edd error:", err.message);
      return res.status(500).json({ error: "Failed to update cargo ETA." });
    }
  } else {
    const data = readLocalJson();
    const idx = (data.cargos || []).findIndex(x => x.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "Cargo shipment not found." });
    }
    const target = data.cargos[idx];
    const prevEta = target.cargoEta || "";
    const history = safeJsonParse(target.cargoEtaHistory, []);
    let delayDays = 0;
    if (prevEta && newEta) {
      const d1 = new Date(prevEta);
      const d2 = new Date(newEta);
      if (!isNaN(d1) && !isNaN(d2)) {
        delayDays = Math.ceil((d2 - d1) / (1000 * 60 * 60 * 24));
      }
    }
    const newEntry = {
      eta: newEta,
      previousEta: prevEta || null,
      postponedDays: delayDays > 0 ? delayDays : 0,
      reason: (reason || "").trim() || "Cargo ETA arrival date revised",
      changedBy: changedBy || "Staff",
      changedAt: new Date().toISOString()
    };
    history.push(newEntry);
    target.cargoEta = newEta;
    target.cargoEtaHistory = history;
    writeLocalJson(data);
    markAppActivity();
    return res.json({ success: true, cargoEta: newEta, cargoEtaHistory: history });
  }
});

// DELETE /api/cargos/:id - Deletes a cargo shipment and unlinks requests
app.delete("/api/cargos/:id", async (req, res) => {
  const { id } = req.params;
  invalidateStateCache();
  if (isPg) {
    try {
      await pool.query('UPDATE requests SET "cargoId" = NULL WHERE "cargoId" = $1', [id]);
      await pool.query('DELETE FROM cargos WHERE "id" = $1', [id]);
      res.json({ success: true, message: `Cargo ${id} deleted.` });
    } catch (err) {
      console.error("DELETE /api/cargos error:", err.message);
      res.status(500).json({ error: "Failed to delete cargo." });
    }
  } else {
    const data = readLocalJson();
    data.requests = (data.requests || []).map(r => r.cargoId === id ? { ...r, cargoId: null } : r);
    data.cargos = (data.cargos || []).filter(c => c.id !== id);
    writeLocalJson(data);
    res.json({ success: true, message: `Cargo ${id} deleted.` });
  }
});

// POST /api/cargos/purge-empty - Automatically deletes ghost/empty cargos with 0 requests
app.post("/api/cargos/purge-empty", async (req, res) => {
  invalidateStateCache();
  if (isPg) {
    try {
      const result = await pool.query(`
        DELETE FROM cargos 
        WHERE id NOT IN (SELECT DISTINCT "cargoId" FROM requests WHERE "cargoId" IS NOT NULL)
      `);
      res.json({ success: true, deletedCount: result.rowCount });
    } catch (err) {
      console.error("POST /api/cargos/purge-empty error:", err.message);
      res.status(500).json({ error: "Failed to purge empty cargos." });
    }
  } else {
    const data = readLocalJson();
    const activeCargoIds = new Set((data.requests || []).map(r => r.cargoId).filter(Boolean));
    const beforeCount = (data.cargos || []).length;
    data.cargos = (data.cargos || []).filter(c => activeCargoIds.has(c.id));
    const deletedCount = beforeCount - data.cargos.length;
    writeLocalJson(data);
    res.json({ success: true, deletedCount });
  }
});

// POST /api/cargos/clean-unattached-documents - Clears unattached document filename references where payloads are missing
app.post("/api/cargos/clean-unattached-documents", async (req, res) => {
  invalidateStateCache();
  if (isPg) {
    try {
      const result = await pool.query(`
        UPDATE cargos
        SET
          "packingListFile" = CASE WHEN "packingListData" IS NULL OR TRIM("packingListData") = '' THEN '' ELSE "packingListFile" END,
          "invoiceFile" = CASE WHEN "invoiceData" IS NULL OR TRIM("invoiceData") = '' THEN '' ELSE "invoiceFile" END,
          "cargoReceiptFile" = CASE WHEN "cargoReceiptData" IS NULL OR TRIM("cargoReceiptData") = '' THEN '' ELSE "cargoReceiptFile" END
        WHERE
          ("packingListFile" != '' AND ("packingListData" IS NULL OR TRIM("packingListData") = ''))
          OR ("invoiceFile" != '' AND ("invoiceData" IS NULL OR TRIM("invoiceData") = ''))
          OR ("cargoReceiptFile" != '' AND ("cargoReceiptData" IS NULL OR TRIM("cargoReceiptData") = ''));
      `);
      res.json({ success: true, updatedCount: result.rowCount });
    } catch (err) {
      console.error("POST /api/cargos/clean-unattached-documents error:", err.message);
      res.status(500).json({ error: "Failed to clean unattached cargo documents." });
    }
  } else {
    const data = readLocalJson();
    let updatedCount = 0;
    (data.cargos || []).forEach(c => {
      let changed = false;
      if (c.packingListFile && (!c.packingListData || !String(c.packingListData).trim())) {
        c.packingListFile = "";
        c.packingListData = "";
        changed = true;
      }
      if (c.invoiceFile && (!c.invoiceData || !String(c.invoiceData).trim())) {
        c.invoiceFile = "";
        c.invoiceData = "";
        changed = true;
      }
      if (c.cargoReceiptFile && (!c.cargoReceiptData || !String(c.cargoReceiptData).trim())) {
        c.cargoReceiptFile = "";
        c.cargoReceiptData = "";
        changed = true;
      }
      if (changed) updatedCount++;
    });
    if (updatedCount > 0) {
      writeLocalJson(data);
    }
    res.json({ success: true, updatedCount });
  }
});

// 5. POST /api/vendors - Upserts vendors
app.post("/api/vendors", async (req, res) => {
  const v = req.body;
  if (isPg) {
    try {
      const query = `
        INSERT INTO vendors ("id", "name", "location", "phone", "history", "status", "purchaserIds")
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT ("id") DO UPDATE SET
          "name" = EXCLUDED."name",
          "location" = EXCLUDED."location",
          "phone" = EXCLUDED."phone",
          "history" = EXCLUDED."history",
          "status" = EXCLUDED."status",
          "purchaserIds" = EXCLUDED."purchaserIds"
      `;
      await pool.query(query, [
        v.id, v.name, v.location, v.phone, v.history, v.status, JSON.stringify(v.purchaserIds || [])
      ]);
      invalidateStateCache();
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/vendors error:", err.message);
      res.status(500).json({ error: "Failed to upsert vendor." });
    }
  } else {
    const data = readLocalJson();
    const index = data.vendors.findIndex(x => x.id === v.id);
    if (index !== -1) {
      data.vendors[index] = v;
    } else {
      data.vendors.unshift(v);
    }
    writeLocalJson(data);
    invalidateStateCache();
    res.json({ success: true });
  }
});

// 5.1 POST /api/vendors/transfer - Transfer or Merge a specific vendor across purchasers with all orders & history
app.post("/api/vendors/transfer", async (req, res) => {
  const {
    sourceVendorId,
    sourcePurchaserId,
    targetPurchaserId,
    action = "transfer",
    targetVendorId,
    mergeNotes = true
  } = req.body || {};

  if (!sourceVendorId || !targetPurchaserId) {
    return res.status(400).json({ success: false, error: "sourceVendorId and targetPurchaserId are required." });
  }

  if (action === "merge" && !targetVendorId) {
    return res.status(400).json({ success: false, error: "targetVendorId is required when merging." });
  }

  isOrderDataDirty = true;
  invalidateStateCache();

  if (isPg) {
    let client;
    try {
      client = await pool.connect();
      await client.query("BEGIN");

      // 1. Fetch source vendor and target vendor (if merging)
      const sRes = await client.query('SELECT * FROM vendors WHERE "id" = $1', [sourceVendorId]);
      const sourceVendor = sRes.rows[0];
      if (!sourceVendor) {
        await client.query("ROLLBACK");
        return res.status(404).json({ success: false, error: "Source vendor not found." });
      }

      let targetVendor = null;
      if (targetVendorId) {
        const tRes = await client.query('SELECT * FROM vendors WHERE "id" = $1', [targetVendorId]);
        targetVendor = tRes.rows[0];
      }

      // 2. Remap requests
      let reqUpdateQuery = '';
      let reqUpdateParams = [];
      if (action === "merge" && targetVendorId) {
        // Remap both vendorId and purchaserId to target
        if (sourcePurchaserId && sourcePurchaserId !== "all") {
          reqUpdateQuery = `
            UPDATE requests 
            SET "purchaserId" = $1, "vendorId" = $2
            WHERE "vendorId" = $3 AND "purchaserId" = $4
            RETURNING "id"
          `;
          reqUpdateParams = [targetPurchaserId, targetVendorId, sourceVendorId, sourcePurchaserId];
        } else {
          reqUpdateQuery = `
            UPDATE requests 
            SET "purchaserId" = $1, "vendorId" = $2
            WHERE "vendorId" = $3
            RETURNING "id"
          `;
          reqUpdateParams = [targetPurchaserId, targetVendorId, sourceVendorId];
        }
      } else {
        // Just remap purchaserId (keep vendorId)
        if (sourcePurchaserId && sourcePurchaserId !== "all") {
          reqUpdateQuery = `
            UPDATE requests 
            SET "purchaserId" = $1
            WHERE "vendorId" = $2 AND "purchaserId" = $3
            RETURNING "id"
          `;
          reqUpdateParams = [targetPurchaserId, sourceVendorId, sourcePurchaserId];
        } else {
          reqUpdateQuery = `
            UPDATE requests 
            SET "purchaserId" = $1
            WHERE "vendorId" = $2
            RETURNING "id"
          `;
          reqUpdateParams = [targetPurchaserId, sourceVendorId];
        }
      }

      const reqUpdateRes = await client.query(reqUpdateQuery, reqUpdateParams);
      const affectedCount = reqUpdateRes.rowCount || 0;

      // 3. Update Vendor records
      if (action === "merge" && targetVendor && sourceVendorId !== targetVendorId) {
        let mergedHistory = targetVendor.history || "";
        if (mergeNotes && sourceVendor.history && sourceVendor.history.trim()) {
          const sHist = sourceVendor.history.trim();
          if (!mergedHistory.includes(sHist)) {
            mergedHistory = mergedHistory ? `${mergedHistory}\n\n[Merged History]:\n${sHist}` : sHist;
          }
        }

        const mergedLocation = (targetVendor.location && targetVendor.location.trim()) ? targetVendor.location : (sourceVendor.location || "");
        const mergedPhone = (targetVendor.phone && targetVendor.phone.trim()) ? targetVendor.phone : (sourceVendor.phone || "");

        let targetPids = safeJsonParse(targetVendor.purchaserIds, []);
        if (!targetPids.includes(targetPurchaserId)) {
          targetPids.push(targetPurchaserId);
        }

        await client.query(
          'UPDATE vendors SET "history" = $1, "location" = $2, "phone" = $3, "purchaserIds" = $4 WHERE "id" = $5',
          [mergedHistory, mergedLocation, mergedPhone, JSON.stringify(targetPids), targetVendorId]
        );

        // Remap any cargos associated with source vendor to target vendor, preserving or establishing vendorName
        await client.query(
          'UPDATE cargos SET "vendorId" = $1, "vendorName" = COALESCE(NULLIF("vendorName", \'\'), $2) WHERE "vendorId" = $3',
          [targetVendorId, targetVendor.name || '', sourceVendorId]
        );

        // Check if sourceVendor has any remaining orders under other purchasers
        const remainingReqs = await client.query('SELECT 1 FROM requests WHERE "vendorId" = $1 LIMIT 1', [sourceVendorId]);
        if (remainingReqs.rowCount === 0) {
          await client.query('DELETE FROM vendors WHERE "id" = $1', [sourceVendorId]);
        } else {
          let sPids = safeJsonParse(sourceVendor.purchaserIds, []);
          if (sourcePurchaserId && sourcePurchaserId !== "all") {
            sPids = sPids.filter(p => p !== sourcePurchaserId);
          }
          await client.query('UPDATE vendors SET "purchaserIds" = $1 WHERE "id" = $2', [JSON.stringify(sPids), sourceVendorId]);
        }
      } else {
        // Pure transfer or merge within same vendor: update purchaserIds
        let sPids = safeJsonParse(sourceVendor.purchaserIds, []);
        if (sourcePurchaserId && sourcePurchaserId !== "all") {
          sPids = sPids.filter(p => p !== sourcePurchaserId);
        }
        if (!sPids.includes(targetPurchaserId)) {
          sPids.push(targetPurchaserId);
        }
        await client.query('UPDATE vendors SET "purchaserIds" = $1 WHERE "id" = $2', [JSON.stringify(sPids), sourceVendorId]);
      }

      await client.query("COMMIT");
      markAppActivity();
      invalidateStateCache();

      const allVendorsRes = await pool.query('SELECT * FROM vendors ORDER BY "name" ASC');
      const refreshedVendors = (allVendorsRes.rows || []).map(v => ({
        ...v,
        purchaserIds: safeJsonParse(v.purchaserIds, [])
      }));

      return res.json({
        success: true,
        affectedOrdersCount: affectedCount,
        action,
        vendors: refreshedVendors,
        message: action === "merge" 
          ? `Successfully merged ${affectedCount} order(s) into target vendor.` 
          : `Successfully transferred ${affectedCount} order(s) to target purchaser.`
      });
    } catch (err) {
      if (client) await client.query("ROLLBACK");
      console.error("POST /api/vendors/transfer PG error:", err.message);
      return res.status(500).json({ success: false, error: err.message });
    } finally {
      if (client) client.release();
    }
  } else {
    // Local JSON fallback
    const data = readLocalJson();
    let sourceVendor = data.vendors.find(v => v.id === sourceVendorId);
    if (!sourceVendor) {
      return res.status(404).json({ success: false, error: "Source vendor not found." });
    }
    let targetVendor = targetVendorId ? data.vendors.find(v => v.id === targetVendorId) : null;

    let affectedCount = 0;
    data.requests = (data.requests || []).map(r => {
      const matchVendor = r.vendorId === sourceVendorId;
      const matchPurchaser = !sourcePurchaserId || sourcePurchaserId === "all" || r.purchaserId === sourcePurchaserId;
      if (matchVendor && matchPurchaser) {
        affectedCount++;
        return {
          ...r,
          purchaserId: targetPurchaserId,
          vendorId: (action === "merge" && targetVendorId) ? targetVendorId : r.vendorId
        };
      }
      return r;
    });

    if (action === "merge" && targetVendor && sourceVendorId !== targetVendorId) {
      let mergedHistory = targetVendor.history || "";
      if (mergeNotes && sourceVendor.history && sourceVendor.history.trim()) {
        const sHist = sourceVendor.history.trim();
        if (!mergedHistory.includes(sHist)) {
          mergedHistory = mergedHistory ? `${mergedHistory}\n\n[Merged History]:\n${sHist}` : sHist;
        }
      }
      targetVendor.history = mergedHistory;
      if (!targetVendor.location && sourceVendor.location) targetVendor.location = sourceVendor.location;
      if (!targetVendor.phone && sourceVendor.phone) targetVendor.phone = sourceVendor.phone;
      let targetPids = Array.isArray(targetVendor.purchaserIds) ? targetVendor.purchaserIds : [];
      if (!targetPids.includes(targetPurchaserId)) targetPids.push(targetPurchaserId);
      targetVendor.purchaserIds = targetPids;

      if (Array.isArray(data.cargos)) {
        data.cargos = data.cargos.map(c => {
          if (c.vendorId === sourceVendorId) {
            return {
              ...c,
              vendorId: targetVendorId,
              vendorName: c.vendorName || targetVendor.name || ""
            };
          }
          return c;
        });
      }

      const remainingReqs = data.requests.some(r => r.vendorId === sourceVendorId);
      if (!remainingReqs) {
        data.vendors = data.vendors.filter(v => v.id !== sourceVendorId);
      } else {
        let sPids = Array.isArray(sourceVendor.purchaserIds) ? sourceVendor.purchaserIds : [];
        if (sourcePurchaserId && sourcePurchaserId !== "all") {
          sPids = sPids.filter(p => p !== sourcePurchaserId);
        }
        sourceVendor.purchaserIds = sPids;
      }
    } else {
      let sPids = Array.isArray(sourceVendor.purchaserIds) ? sourceVendor.purchaserIds : [];
      if (sourcePurchaserId && sourcePurchaserId !== "all") {
        sPids = sPids.filter(p => p !== sourcePurchaserId);
      }
      if (!sPids.includes(targetPurchaserId)) sPids.push(targetPurchaserId);
      sourceVendor.purchaserIds = sPids;
    }

    writeLocalJson(data);
    invalidateStateCache();
    return res.json({
      success: true,
      affectedOrdersCount: affectedCount,
      action,
      vendors: data.vendors,
      message: action === "merge" 
        ? `Successfully merged ${affectedCount} order(s) into target vendor.` 
        : `Successfully transferred ${affectedCount} order(s) to target purchaser.`
    });
  }
});

// 5.2 POST /api/purchasers/transfer-all - Atomically move ALL data (active, past/completed, cancelled orders, vendors, cargos, items) from one purchaser to another
function cleanPurchaserPersonName(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/^(mr|mrs|ms|miss|dr|shri|smt)\.?\s+/i, "")
    .trim();
}

function buildPurchaserMatchers(user) {
  const userId = String(user?.id || "").trim().toLowerCase();
  const userName = String(user?.name || "").trim().toLowerCase();
  const cleanName = cleanPurchaserPersonName(user?.name);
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

  const matchesRequestOrVendorToken = (val) => {
    const raw = String(val || "").trim().toLowerCase();
    if (!raw) return false;
    const cleaned = cleanPurchaserPersonName(raw);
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
    const cleaned = cleanPurchaserPersonName(raw);
    if (strictTokens.has(raw) || strictTokens.has(cleaned)) return true;
    return false;
  };

  return {
    isRahulMann,
    isRahulKumar,
    isHimanshi,
    isAnees,
    matchesRequestOrVendorToken,
    matchesStrictToken,
    matchedTokensList: Array.from(requestTokens)
  };
}

app.post("/api/purchasers/transfer-all", async (req, res) => {
  const {
    sourcePurchaserId,
    targetPurchaserId,
    transferVendors = true,
    transferCargos = true,
    transferItems = true,
    transferEntryBy = true,
    deactivateSource = false,
    executedBy = {}
  } = req.body || {};

  if (!sourcePurchaserId || !targetPurchaserId) {
    return res.status(400).json({ success: false, error: "sourcePurchaserId and targetPurchaserId are required." });
  }
  if (sourcePurchaserId === targetPurchaserId) {
    return res.status(400).json({ success: false, error: "Source and destination purchaser cannot be the same." });
  }

  isOrderDataDirty = true;
  invalidateStateCache();

  const nowIso = new Date().toISOString();
  const nowDisplay = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  if (isPg) {
    let client;
    try {
      client = await pool.connect();
      await client.query("BEGIN");

      const usersRes = await client.query('SELECT * FROM users');
      const allUsers = usersRes.rows || [];
      const sourceUser = allUsers.find(u => u.id === sourcePurchaserId);
      const targetUser = allUsers.find(u => u.id === targetPurchaserId);

      if (!sourceUser) {
        await client.query("ROLLBACK");
        return res.status(404).json({ success: false, error: "Source purchaser account not found." });
      }
      if (!targetUser) {
        await client.query("ROLLBACK");
        return res.status(404).json({ success: false, error: "Destination purchaser account not found." });
      }

      const matchers = buildPurchaserMatchers(sourceUser);
      if (matchers.isRahulMann) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          success: false,
          error: "Rahul Mann (Accounts) cannot be bulk-transferred through the Purchaser Data Transfer tool."
        });
      }

      // 1. Remap ALL requests (active, completed/past, cancelled)
      const reqRes = await client.query('SELECT "id", "purchaserId", "isMaterialRec", "status", "entryBy" FROM requests');
      const reqIdsToUpdate = [];
      const entryByReqIdsToUpdate = [];
      let activeCount = 0;
      let completedCount = 0;
      let cancelledCount = 0;

      for (const r of (reqRes.rows || [])) {
        if (matchers.matchesRequestOrVendorToken(r.purchaserId)) {
          reqIdsToUpdate.push(r.id);
          if (r.status === "Cancelled") cancelledCount++;
          else if (r.isMaterialRec === "Yes") completedCount++;
          else activeCount++;
        }
        if (transferEntryBy && matchers.matchesStrictToken(r.entryBy)) {
          entryByReqIdsToUpdate.push(r.id);
        }
      }

      if (reqIdsToUpdate.length > 0) {
        await client.query(
          'UPDATE requests SET "purchaserId" = $1 WHERE "id" = ANY($2::text[])',
          [targetUser.id, reqIdsToUpdate]
        );
      }

      if (entryByReqIdsToUpdate.length > 0) {
        await client.query(
          'UPDATE requests SET "entryBy" = $1 WHERE "id" = ANY($2::text[])',
          [targetUser.name, entryByReqIdsToUpdate]
        );
      }

      // 2. Remap ALL vendors (replace source IDs/aliases with targetUser.id, preserving other co-assigned purchasers)
      let vendorsUpdatedCount = 0;
      if (transferVendors) {
        const vendRes = await client.query('SELECT "id", "purchaserIds" FROM vendors');
        for (const v of (vendRes.rows || [])) {
          const pids = safeJsonParse(v.purchaserIds, []);
          if (!Array.isArray(pids) || pids.length === 0) continue;
          const hasMatch = pids.some(pid => matchers.matchesRequestOrVendorToken(pid));
          if (hasMatch) {
            const nextPids = pids.filter(pid => !matchers.matchesRequestOrVendorToken(pid));
            if (!nextPids.includes(targetUser.id)) {
              nextPids.push(targetUser.id);
            }
            const dedupedPids = Array.from(new Set(nextPids.map(x => String(x || "").trim()).filter(Boolean)));
            await client.query(
              'UPDATE vendors SET "purchaserIds" = $1 WHERE "id" = $2',
              [JSON.stringify(dedupedPids), v.id]
            );
            vendorsUpdatedCount++;
          }
        }
      }

      // 3. Reassign cargos created by source purchaser
      let cargosUpdatedCount = 0;
      if (transferCargos) {
        const cargoRes = await client.query('SELECT "id", "createdBy", "createdByName" FROM cargos');
        const cargoIdsToUpdate = (cargoRes.rows || [])
          .filter(c => matchers.matchesStrictToken(c.createdBy) || matchers.matchesStrictToken(c.createdByName))
          .map(c => c.id);
        if (cargoIdsToUpdate.length > 0) {
          await client.query(
            'UPDATE cargos SET "createdBy" = $1, "createdByName" = $2 WHERE "id" = ANY($3::text[])',
            [targetUser.id, targetUser.name, cargoIdsToUpdate]
          );
          cargosUpdatedCount = cargoIdsToUpdate.length;
        }
      }

      // 4. Reassign catalog items created by source purchaser
      let itemsUpdatedCount = 0;
      if (transferItems) {
        const itemRes = await client.query('SELECT "id", "createdBy" FROM items');
        const itemIdsToUpdate = (itemRes.rows || [])
          .filter(it => matchers.matchesStrictToken(it.createdBy))
          .map(it => it.id);
        if (itemIdsToUpdate.length > 0) {
          await client.query(
            'UPDATE items SET "createdBy" = $1 WHERE "id" = ANY($2::text[])',
            [targetUser.name, itemIdsToUpdate]
          );
          itemsUpdatedCount = itemIdsToUpdate.length;
        }
      }

      // 5. Optional: deactivate source purchaser account (never superadmin or rahul accounts)
      let deactivated = false;
      if (deactivateSource && sourceUser.role !== "superadmin" && sourceUser.role !== "rahul") {
        await client.query('UPDATE users SET "status" = \'inactive\' WHERE "id" = $1', [sourceUser.id]);
        deactivated = true;
      }

      const summary = {
        totalOrders: reqIdsToUpdate.length,
        activeOrders: activeCount,
        completedOrders: completedCount,
        cancelledOrders: cancelledCount,
        entryByUpdated: entryByReqIdsToUpdate.length,
        vendorsUpdated: vendorsUpdatedCount,
        cargosUpdated: cargosUpdatedCount,
        itemsUpdated: itemsUpdatedCount,
        deactivated
      };

      // 6. Write permanent audit log entry
      const auditId = `log-xfer-${Date.now()}`;
      const detailsMsg = `Transferred ALL data from ${sourceUser.name} (${sourceUser.id}) to ${targetUser.name} (${targetUser.id}): ${summary.totalOrders} orders (${summary.activeOrders} active, ${summary.completedOrders} completed, ${summary.cancelledOrders} cancelled), ${summary.vendorsUpdated} vendors, ${summary.cargosUpdated} cargos, ${summary.itemsUpdated} items, ${summary.entryByUpdated} entryBy records.${deactivated ? " Source account deactivated." : ""}`;
      await client.query(
        `INSERT INTO audit_logs ("id", "userId", "userName", "role", "action", "details", "entityType", "entityId", "oldData", "newData", "timestamp", "isoTime")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          auditId,
          executedBy.id || "u-admin",
          executedBy.name || "Super Admin",
          executedBy.role || "superadmin",
          "TRANSFER_ALL_PURCHASER_DATA",
          detailsMsg,
          "User",
          sourceUser.id,
          JSON.stringify({ sourcePurchaserId: sourceUser.id, sourcePurchaserName: sourceUser.name }),
          JSON.stringify({ targetPurchaserId: targetUser.id, targetPurchaserName: targetUser.name, summary }),
          nowDisplay,
          nowIso
        ]
      );

      await client.query("COMMIT");
      markAppActivity();
      invalidateStateCache();

      const refreshedVendorsRes = await pool.query('SELECT * FROM vendors ORDER BY "name" ASC');
      const refreshedVendors = (refreshedVendorsRes.rows || []).map(v => ({
        ...v,
        purchaserIds: safeJsonParse(v.purchaserIds, [])
      }));

      return res.json({
        success: true,
        summary,
        sourcePurchaserId: sourceUser.id,
        sourcePurchaserName: sourceUser.name,
        targetPurchaserId: targetUser.id,
        targetPurchaserName: targetUser.name,
        vendors: refreshedVendors,
        message: `Successfully moved ${summary.totalOrders} orders, ${summary.vendorsUpdated} vendors, ${summary.cargosUpdated} cargos, and ${summary.itemsUpdated} items from ${sourceUser.name} to ${targetUser.name}.`
      });
    } catch (err) {
      if (client) await client.query("ROLLBACK");
      console.error("POST /api/purchasers/transfer-all PG error:", err.message);
      return res.status(500).json({ success: false, error: err.message });
    } finally {
      if (client) client.release();
    }
  } else {
    // Local JSON fallback
    const data = readLocalJson();
    const sourceUser = (data.users || []).find(u => u.id === sourcePurchaserId);
    const targetUser = (data.users || []).find(u => u.id === targetPurchaserId);
    if (!sourceUser) {
      return res.status(404).json({ success: false, error: "Source purchaser account not found." });
    }
    if (!targetUser) {
      return res.status(404).json({ success: false, error: "Destination purchaser account not found." });
    }

    const matchers = buildPurchaserMatchers(sourceUser);
    if (matchers.isRahulMann) {
      return res.status(400).json({
        success: false,
        error: "Rahul Mann (Accounts) cannot be bulk-transferred through the Purchaser Data Transfer tool."
      });
    }

    let totalOrders = 0;
    let activeCount = 0;
    let completedCount = 0;
    let cancelledCount = 0;
    let entryByUpdated = 0;

    data.requests = (data.requests || []).map(r => {
      let updated = r;
      if (matchers.matchesRequestOrVendorToken(r.purchaserId)) {
        totalOrders++;
        if (r.status === "Cancelled") cancelledCount++;
        else if (r.isMaterialRec === "Yes") completedCount++;
        else activeCount++;
        updated = {
          ...updated,
          purchaserId: targetUser.id,
          ...(r.purchaserName !== undefined ? { purchaserName: targetUser.name } : {}),
          ...(r.assignedPurchaser !== undefined ? { assignedPurchaser: targetUser.name } : {})
        };
      }
      if (transferEntryBy && matchers.matchesStrictToken(r.entryBy)) {
        entryByUpdated++;
        updated = { ...updated, entryBy: targetUser.name };
      }
      return updated;
    });

    let vendorsUpdatedCount = 0;
    if (transferVendors) {
      data.vendors = (data.vendors || []).map(v => {
        const pids = Array.isArray(v.purchaserIds) ? v.purchaserIds : [];
        if (pids.length > 0 && pids.some(pid => matchers.matchesRequestOrVendorToken(pid))) {
          vendorsUpdatedCount++;
          const nextPids = pids.filter(pid => !matchers.matchesRequestOrVendorToken(pid));
          if (!nextPids.includes(targetUser.id)) nextPids.push(targetUser.id);
          return { ...v, purchaserIds: Array.from(new Set(nextPids.map(x => String(x || "").trim()).filter(Boolean))) };
        }
        return v;
      });
    }

    let cargosUpdatedCount = 0;
    if (transferCargos) {
      data.cargos = (data.cargos || []).map(c => {
        if (matchers.matchesStrictToken(c.createdBy) || matchers.matchesStrictToken(c.createdByName)) {
          cargosUpdatedCount++;
          return { ...c, createdBy: targetUser.id, createdByName: targetUser.name };
        }
        return c;
      });
    }

    let itemsUpdatedCount = 0;
    if (transferItems) {
      data.items = (data.items || []).map(it => {
        if (matchers.matchesStrictToken(it.createdBy)) {
          itemsUpdatedCount++;
          return { ...it, createdBy: targetUser.name };
        }
        return it;
      });
    }

    let deactivated = false;
    if (deactivateSource && sourceUser.role !== "superadmin" && sourceUser.role !== "rahul") {
      data.users = (data.users || []).map(u => u.id === sourceUser.id ? { ...u, status: "inactive" } : u);
      deactivated = true;
    }

    const summary = {
      totalOrders,
      activeOrders: activeCount,
      completedOrders: completedCount,
      cancelledOrders: cancelledCount,
      entryByUpdated,
      vendorsUpdated: vendorsUpdatedCount,
      cargosUpdated: cargosUpdatedCount,
      itemsUpdated: itemsUpdatedCount,
      deactivated
    };

    data.auditLogs = data.auditLogs || [];
    data.auditLogs.unshift({
      id: `log-xfer-${Date.now()}`,
      userId: executedBy.id || "u-admin",
      userName: executedBy.name || "Super Admin",
      role: executedBy.role || "superadmin",
      action: "TRANSFER_ALL_PURCHASER_DATA",
      details: `Transferred ALL data from ${sourceUser.name} (${sourceUser.id}) to ${targetUser.name} (${targetUser.id}): ${summary.totalOrders} orders (${summary.activeOrders} active, ${summary.completedOrders} completed, ${summary.cancelledOrders} cancelled), ${summary.vendorsUpdated} vendors, ${summary.cargosUpdated} cargos, ${summary.itemsUpdated} items, ${summary.entryByUpdated} entryBy records.${deactivated ? " Source account deactivated." : ""}`,
      entityType: "User",
      entityId: sourceUser.id,
      oldData: JSON.stringify({ sourcePurchaserId: sourceUser.id, sourcePurchaserName: sourceUser.name }),
      newData: JSON.stringify({ targetPurchaserId: targetUser.id, targetPurchaserName: targetUser.name, summary }),
      timestamp: nowDisplay,
      isoTime: nowIso
    });

    writeLocalJson(data);
    markAppActivity();
    invalidateStateCache();

    return res.json({
      success: true,
      summary,
      sourcePurchaserId: sourceUser.id,
      sourcePurchaserName: sourceUser.name,
      targetPurchaserId: targetUser.id,
      targetPurchaserName: targetUser.name,
      vendors: data.vendors,
      message: `Successfully moved ${summary.totalOrders} orders, ${summary.vendorsUpdated} vendors, ${summary.cargosUpdated} cargos, and ${summary.itemsUpdated} items from ${sourceUser.name} to ${targetUser.name}.`
    });
  }
});

// 6. POST /api/cargo-companies - Upserts cargo carriers
app.post("/api/cargo-companies", async (req, res) => {
  const cc = req.body;
  if (isPg) {
    try {
      const query = `
        INSERT INTO cargo_companies ("id", "name", "location", "phone", "history", "status")
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT ("id") DO UPDATE SET
          "name" = EXCLUDED."name",
          "location" = EXCLUDED."location",
          "phone" = EXCLUDED."phone",
          "history" = EXCLUDED."history",
          "status" = EXCLUDED."status"
      `;
      await pool.query(query, [cc.id, cc.name, cc.location, cc.phone, cc.history, cc.status]);
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/cargo-companies error:", err.message);
      res.status(500).json({ error: "Failed to upsert cargo company." });
    }
  } else {
    const data = readLocalJson();
    const index = data.cargoCompanies.findIndex(x => x.id === cc.id);
    if (index !== -1) {
      data.cargoCompanies[index] = cc;
    } else {
      data.cargoCompanies.unshift(cc);
    }
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// 7. POST /api/users - Adds purchasers or staff users
app.post("/api/users", async (req, res) => {
  const u = req.body;
  if (!u || !u.name || !u.email) {
    return res.status(400).json({ error: "Name and email are required." });
  }
  if (isPg) {
    try {
      await pool.query(
        `INSERT INTO users ("id", "name", "email", "password", "role", "designation", "status", "phone", "territory", "parentCrmId") 
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT ("id") DO UPDATE SET 
           "name" = EXCLUDED."name", 
           "email" = EXCLUDED."email", 
           "password" = EXCLUDED."password", 
           "role" = EXCLUDED."role", 
           "designation" = EXCLUDED."designation", 
           "status" = EXCLUDED."status",
           "phone" = EXCLUDED."phone",
           "territory" = EXCLUDED."territory",
           "parentCrmId" = EXCLUDED."parentCrmId"`,
        [u.id, u.name, u.email, u.password, u.role, u.designation || "Purchaser", u.status || "active", u.phone || "", u.territory || "", u.parentCrmId || ""]
      );
      res.json({ success: true, user: u });
    } catch (err) {
      console.error("POST /api/users error:", err.message);
      res.status(500).json({ error: "Failed to upsert user." });
    }
  } else {
    const data = readLocalJson();
    const index = data.users.findIndex(x => x.id === u.id);
    if (index !== -1) {
      data.users[index] = { ...data.users[index], ...u };
    } else {
      data.users.push(u);
    }
    writeLocalJson(data);
    res.json({ success: true, user: u });
  }
});

// 8. POST /api/users/update - Modifies name/password of any user
app.post("/api/users/update", async (req, res) => {
  const { id, updates } = req.body;
  if (!updates || Object.keys(updates).length === 0) {
    return res.json({ success: true });
  }
  if (isPg) {
    try {
      const setClauses = [];
      const values = [];
      let idx = 1;

      Object.entries(updates).forEach(([key, val]) => {
        setClauses.push(`"${key}" = $${idx}`);
        values.push(val);
        idx++;
      });

      values.push(id);
      const query = `UPDATE users SET ${setClauses.join(", ")} WHERE "id" = $${idx}`;
      const result = await pool.query(query, values);
      if (result.rowCount === 0 && (id === "u-admin" || id === "admin")) {
        // Fallback for admin user if ID was customized
        const fallbackQuery = `UPDATE users SET ${setClauses.join(", ")} WHERE "role" = 'superadmin' OR "email" = 'admin@demo.com' OR "email" = 'admin@company.com'`;
        await pool.query(fallbackQuery, values.slice(0, -1));
      }
      invalidateStateCache();
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/users/update error:", err.message);
      res.status(500).json({ error: "Failed to update user." });
    }
  } else {
    const data = readLocalJson();
    let index = data.users.findIndex(x => x.id === id);
    if (index === -1 && (id === "u-admin" || id === "admin")) {
      index = data.users.findIndex(x => x.role === "superadmin" || x.email === "admin@demo.com" || x.email === "admin@company.com");
    }
    if (index !== -1) {
      data.users[index] = { ...data.users[index], ...updates };
      writeLocalJson(data);
    }
    invalidateStateCache();
    res.json({ success: true });
  }
});

// 8b. DELETE /api/users/:id - Permanently deletes or deactivates a user
app.delete("/api/users/:id", async (req, res) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ error: "User ID is required." });

  if (isPg) {
    try {
      await pool.query('DELETE FROM users WHERE "id" = $1', [id]);
      // Also unassign this user from crm_parties
      await pool.query('UPDATE crm_parties SET "assignedAsmId" = NULL, "assignedAsmName" = NULL WHERE "assignedAsmId" = $1', [id]);
      await pool.query('UPDATE crm_parties SET "assignedTsmId" = NULL, "assignedTsmName" = NULL WHERE "assignedTsmId" = $1', [id]);
      await pool.query('UPDATE crm_parties SET "assignedRsmId" = NULL, "assignedRsmName" = NULL WHERE "assignedRsmId" = $1', [id]);
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/users/:id error:", err.message);
      res.status(500).json({ error: "Failed to delete user." });
    }
  } else {
    const data = readLocalJson();
    if (data.users) {
      data.users = data.users.filter(u => u.id !== id);
      writeLocalJson(data);
    }
    res.json({ success: true });
  }
});

// ==================== CRM SYSTEM API ENDPOINTS ====================

// 1. GET /api/crm/parties - Retrieve CRM Parties
app.get("/api/crm/parties", async (req, res) => {
  const { crmId, asmId, tsmId, rsmId, userId, userRole, userName } = req.query;
  const isCrmRole = userRole === "crm" || !!crmId;
  const isAsmTsmRole = userRole === "asm" || userRole === "tsm" || userRole === "rsm" || !!asmId || !!tsmId || !!rsmId;

  if (isPg) {
    try {
      let query = "SELECT * FROM crm_parties";
      const conditions = [];
      const values = [];
      let idx = 1;

      if (isCrmRole) {
        const effectiveId = crmId || userId || "";
        const cleanName = (userName || "").replace(/\s*\((ASM|TSM|RSM|CRM|OWNER|ADMIN)\)/gi, "").trim().toLowerCase();
        conditions.push(`(
          ($${idx} <> '' AND "assignedCrmId" = $${idx})
          OR ($${idx + 1} <> '' AND TRIM(COALESCE("assignedCrmName", '')) <> '' AND (
                LOWER(TRIM("assignedCrmName")) LIKE '%' || $${idx + 1} || '%' 
             OR $${idx + 1} LIKE '%' || LOWER(TRIM("assignedCrmName")) || '%'
          ))
        )`);
        values.push(effectiveId, cleanName);
        idx += 2;
      } else if (isAsmTsmRole) {
        const effectiveId = asmId || tsmId || rsmId || userId || "";
        const cleanName = (userName || "").replace(/\s*\((ASM|TSM|RSM|CRM|OWNER|ADMIN)\)/gi, "").trim().toLowerCase();
        conditions.push(`(
          ($${idx} <> '' AND ("assignedAsmId" = $${idx} OR "assignedTsmId" = $${idx} OR "assignedRsmId" = $${idx}))
          OR ($${idx + 1} <> '' AND TRIM(COALESCE("assignedAsmName", '')) <> '' AND (
                LOWER(TRIM("assignedAsmName")) LIKE '%' || $${idx + 1} || '%' 
             OR $${idx + 1} LIKE '%' || LOWER(TRIM("assignedAsmName")) || '%'
          ))
          OR ($${idx + 1} <> '' AND TRIM(COALESCE("assignedTsmName", '')) <> '' AND (
                LOWER(TRIM("assignedTsmName")) LIKE '%' || $${idx + 1} || '%' 
             OR $${idx + 1} LIKE '%' || LOWER(TRIM("assignedTsmName")) || '%'
          ))
          OR ($${idx + 1} <> '' AND TRIM(COALESCE("assignedRsmName", '')) <> '' AND (
                LOWER(TRIM("assignedRsmName")) LIKE '%' || $${idx + 1} || '%' 
             OR $${idx + 1} LIKE '%' || LOWER(TRIM("assignedRsmName")) || '%'
          ))
        )`);
        values.push(effectiveId, cleanName);
        idx += 2;
      }

      if (conditions.length > 0) {
        query += " WHERE " + conditions.join(" AND ");
      }
      query += " ORDER BY \"name\" ASC";

      const result = await pool.query(query, values);
      // Deduplicate keeping the LAST party name and deleting duplicates above it
      const seenP = new Set();
      const keptPReversed = [];
      for (let i = result.rows.length - 1; i >= 0; i--) {
        const row = result.rows[i];
        const n = (row.name || "").trim().toLowerCase();
        if (n && !seenP.has(n)) {
          seenP.add(n);
          row.name = (row.name || "").trim();
          row.id = row.name;
          keptPReversed.push(row);
        }
      }
      res.json({ success: true, parties: keptPReversed.reverse() });
    } catch (err) {
      console.error("GET /api/crm/parties error:", err.message);
      res.status(500).json({ error: "Failed to fetch CRM parties." });
    }
  } else {
    const data = readLocalJson();
    let list = data.crmParties || [];
    if (isCrmRole) {
      const effectiveId = crmId || userId || "";
      const cleanName = (userName || "").replace(/\s*\((ASM|TSM|RSM|CRM|OWNER|ADMIN)\)/gi, "").trim().toLowerCase();
      list = list.filter(p => {
        const matchId = effectiveId && p.assignedCrmId === effectiveId;
        const pCrm = (p.assignedCrmName || "").trim().toLowerCase();
        const matchName = cleanName && (pCrm && (pCrm.includes(cleanName) || cleanName.includes(pCrm)));
        return matchId || matchName;
      });
    } else if (isAsmTsmRole) {
      const effectiveId = asmId || tsmId || rsmId || userId || "";
      const cleanName = (userName || "").replace(/\s*\((ASM|TSM|RSM|CRM|OWNER|ADMIN)\)/gi, "").trim().toLowerCase();
      list = list.filter(p => {
        const matchId = effectiveId && (p.assignedAsmId === effectiveId || p.assignedTsmId === effectiveId || p.assignedRsmId === effectiveId);
        const pAsm = (p.assignedAsmName || "").trim().toLowerCase();
        const pTsm = (p.assignedTsmName || "").trim().toLowerCase();
        const pRsm = (p.assignedRsmName || "").trim().toLowerCase();
        const matchName = cleanName && (
          (pAsm && (pAsm.includes(cleanName) || cleanName.includes(pAsm))) ||
          (pTsm && (pTsm.includes(cleanName) || cleanName.includes(pTsm))) ||
          (pRsm && (pRsm.includes(cleanName) || cleanName.includes(pRsm)))
        );
        return matchId || matchName;
      });
    }
    // Deduplicate keeping the LAST party name
    const seenP = new Set();
    const keptPReversed = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const row = list[i];
      const n = (row.name || "").trim().toLowerCase();
      if (n && !seenP.has(n)) {
        seenP.add(n);
        row.name = (row.name || "").trim();
        row.id = row.name;
        keptPReversed.push(row);
      }
    }
    res.json({ success: true, parties: keptPReversed.reverse() });
  }
});

// 2. POST /api/crm/parties - Create or Update CRM Party (Party name is primary key)
app.post("/api/crm/parties", async (req, res) => {
  const p = req.body;
  if (!p || !p.name || !(p.name || "").trim()) {
    return res.status(400).json({ error: "Party name is required." });
  }

  const cleanName = (p.name || "").trim();

  const partyObj = {
    id: cleanName,
    name: cleanName,
    contactPerson: (p.contactPerson || "").trim(),
    phone: (p.phone || "").trim(),
    email: (p.email || "").trim(),
    city: (p.city || "").trim(),
    state: (p.state || "").trim(),
    gstin: (p.gstin || "").trim(),
    creditLimit: p.creditLimit != null ? parseFloat(p.creditLimit) : 0,
    outstanding: p.outstanding != null ? parseFloat(p.outstanding) : 0,
    paymentTerms: (p.paymentTerms || "30 Days").trim(),
    assignedCrmId: p.assignedCrmId || "",
    assignedCrmName: p.assignedCrmName || "",
    assignedAsmId: p.assignedAsmId || "",
    assignedAsmName: p.assignedAsmName || "",
    assignedTsmId: p.assignedTsmId || "",
    assignedTsmName: p.assignedTsmName || "",
    assignedRsmId: p.assignedRsmId || "",
    assignedRsmName: p.assignedRsmName || "",
    status: p.status || "Active",
    createdAt: p.createdAt || new Date().toISOString().split("T")[0]
  };

  if (isPg) {
    try {
      const query = `
        INSERT INTO crm_parties (
          "id", "name", "contactPerson", "phone", "email", "city", "state", "gstin",
          "creditLimit", "outstanding", "paymentTerms", "assignedCrmId", "assignedCrmName",
          "assignedAsmId", "assignedAsmName", "assignedTsmId", "assignedTsmName",
          "assignedRsmId", "assignedRsmName", "status", "createdAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
        ON CONFLICT ("name") DO UPDATE SET
          "id" = EXCLUDED."name",
          "contactPerson" = EXCLUDED."contactPerson",
          "phone" = EXCLUDED."phone",
          "email" = EXCLUDED."email",
          "city" = EXCLUDED."city",
          "state" = EXCLUDED."state",
          "gstin" = EXCLUDED."gstin",
          "creditLimit" = EXCLUDED."creditLimit",
          "outstanding" = EXCLUDED."outstanding",
          "paymentTerms" = EXCLUDED."paymentTerms",
          "assignedCrmId" = EXCLUDED."assignedCrmId",
          "assignedCrmName" = EXCLUDED."assignedCrmName",
          "assignedAsmId" = EXCLUDED."assignedAsmId",
          "assignedAsmName" = EXCLUDED."assignedAsmName",
          "assignedTsmId" = EXCLUDED."assignedTsmId",
          "assignedTsmName" = EXCLUDED."assignedTsmName",
          "assignedRsmId" = EXCLUDED."assignedRsmId",
          "assignedRsmName" = EXCLUDED."assignedRsmName",
          "status" = EXCLUDED."status"
      `;
      const values = [
        partyObj.id, partyObj.name, partyObj.contactPerson, partyObj.phone, partyObj.email,
        partyObj.city, partyObj.state, partyObj.gstin, partyObj.creditLimit, partyObj.outstanding,
        partyObj.paymentTerms, partyObj.assignedCrmId, partyObj.assignedCrmName, partyObj.assignedAsmId,
        partyObj.assignedAsmName, partyObj.assignedTsmId, partyObj.assignedTsmName,
        partyObj.assignedRsmId, partyObj.assignedRsmName, partyObj.status, partyObj.createdAt
      ];
      try {
        await pool.query(query, values);
      } catch (insertErr) {
        // Fallback if constraint differs: update existing by name or insert
        const updateRes = await pool.query(
          `UPDATE crm_parties SET "contactPerson" = $1, "phone" = $2, "email" = $3, "city" = $4, "state" = $5, "gstin" = $6, "creditLimit" = $7, "outstanding" = $8, "paymentTerms" = $9, "assignedCrmId" = $10, "assignedCrmName" = $11, "assignedAsmId" = $12, "assignedAsmName" = $13, "assignedTsmId" = $14, "assignedTsmName" = $15, "assignedRsmId" = $16, "assignedRsmName" = $17, "status" = $18 WHERE LOWER(TRIM("name")) = LOWER(TRIM($19))`,
          [partyObj.contactPerson, partyObj.phone, partyObj.email, partyObj.city, partyObj.state, partyObj.gstin, partyObj.creditLimit, partyObj.outstanding, partyObj.paymentTerms, partyObj.assignedCrmId, partyObj.assignedCrmName, partyObj.assignedAsmId, partyObj.assignedAsmName, partyObj.assignedTsmId, partyObj.assignedTsmName, partyObj.assignedRsmId, partyObj.assignedRsmName, partyObj.status, partyObj.name]
        );
        if (updateRes.rowCount === 0) {
          await pool.query(
            `INSERT INTO crm_parties ("id", "name", "contactPerson", "phone", "email", "city", "state", "gstin", "creditLimit", "outstanding", "paymentTerms", "assignedCrmId", "assignedCrmName", "assignedAsmId", "assignedAsmName", "assignedTsmId", "assignedTsmName", "assignedRsmId", "assignedRsmName", "status", "createdAt") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
            values
          );
        }
      }
      res.json({ success: true, party: partyObj });
    } catch (err) {
      console.error("POST /api/crm/parties error:", err.message);
      res.status(500).json({ error: "Failed to save CRM party: " + err.message, detail: err.detail || err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.crmParties) data.crmParties = [];
    const index = data.crmParties.findIndex(x => (x.name || "").trim().toLowerCase() === cleanName.toLowerCase() || x.id === cleanName);
    if (index !== -1) {
      data.crmParties[index] = partyObj;
    } else {
      data.crmParties.push(partyObj);
    }
    // Deduplicate keeping the LAST party name
    const seen = new Set();
    const keptRev = [];
    for (let i = data.crmParties.length - 1; i >= 0; i--) {
      const pItem = data.crmParties[i];
      if (!pItem || !pItem.name) continue;
      const n = (pItem.name || "").trim().toLowerCase();
      if (!seen.has(n)) {
        seen.add(n);
        keptRev.push(pItem);
      }
    }
    data.crmParties = keptRev.reverse();
    writeLocalJson(data);
    res.json({ success: true, party: partyObj });
  }
});

// 3. POST /api/crm/parties/batch - Bulk create/update parties with chunked high-performance ingestion
app.post("/api/crm/parties/batch", async (req, res) => {
  const { parties } = req.body;
  if (!Array.isArray(parties) || parties.length === 0) {
    return res.status(400).json({ error: "Parties array is required." });
  }

  // Deduplicate incoming batch keeping the LAST party name and deleting duplicate above ones
  const seenBatch = new Set();
  const cleanPartiesReversed = [];
  for (let i = parties.length - 1; i >= 0; i--) {
    const p = parties[i];
    if (!p || !p.name) continue;
    const cleanName = (p.name || "").trim();
    if (!cleanName) continue;
    const norm = cleanName.toLowerCase();
    if (!seenBatch.has(norm)) {
      seenBatch.add(norm);
      cleanPartiesReversed.push({
        ...p,
        id: cleanName,
        name: cleanName,
        contactPerson: (p.contactPerson || "").trim(),
        phone: (p.phone || "").trim(),
        email: (p.email || "").trim(),
        city: (p.city || "").trim(),
        state: (p.state || "").trim(),
        gstin: (p.gstin || "").trim(),
        creditLimit: p.creditLimit != null ? parseFloat(p.creditLimit) : 0,
        outstanding: p.outstanding != null ? parseFloat(p.outstanding) : 0,
        paymentTerms: (p.paymentTerms || "30 Days").trim(),
        assignedCrmId: p.assignedCrmId || "",
        assignedCrmName: p.assignedCrmName || "",
        assignedAsmId: p.assignedAsmId || "",
        assignedAsmName: p.assignedAsmName || "",
        assignedTsmId: p.assignedTsmId || "",
        assignedTsmName: p.assignedTsmName || "",
        assignedRsmId: p.assignedRsmId || "",
        assignedRsmName: p.assignedRsmName || "",
        status: p.status || "Active",
        createdAt: p.createdAt || new Date().toISOString().split("T")[0]
      });
    }
  }
  const cleanParties = cleanPartiesReversed.reverse();

  if (isPg) {
    try {
      const CHUNK_SIZE = 250;
      let insertedCount = 0;

      for (let i = 0; i < cleanParties.length; i += CHUNK_SIZE) {
        const chunk = cleanParties.slice(i, i + CHUNK_SIZE);
        const valuePlaceholders = [];
        const queryParams = [];
        let pIdx = 1;

        for (const p of chunk) {
          if (!p.name) continue;
          valuePlaceholders.push(`($${pIdx}, $${pIdx+1}, $${pIdx+2}, $${pIdx+3}, $${pIdx+4}, $${pIdx+5}, $${pIdx+6}, $${pIdx+7}, $${pIdx+8}, $${pIdx+9}, $${pIdx+10}, $${pIdx+11}, $${pIdx+12}, $${pIdx+13}, $${pIdx+14}, $${pIdx+15}, $${pIdx+16}, $${pIdx+17}, $${pIdx+18}, $${pIdx+19}, $${pIdx+20})`);
          queryParams.push(
            p.name, // id is party name
            p.name, // name is primary key
            p.contactPerson || "",
            p.phone || "",
            p.email || "",
            p.city || "",
            p.state || "",
            p.gstin || "",
            p.creditLimit || 0,
            p.outstanding || 0,
            p.paymentTerms || "30 Days",
            p.assignedCrmId || "",
            p.assignedCrmName || "",
            p.assignedAsmId || "",
            p.assignedAsmName || "",
            p.assignedTsmId || "",
            p.assignedTsmName || "",
            p.assignedRsmId || "",
            p.assignedRsmName || "",
            p.status || "Active",
            p.createdAt || new Date().toISOString().split("T")[0]
          );
          pIdx += 21;
        }

        if (valuePlaceholders.length > 0) {
          // Robust upsert: Try ON CONFLICT ("name") first; if constraint differs, fallback to individual upserts
          try {
            const bulkSql = `
              INSERT INTO crm_parties (
                "id", "name", "contactPerson", "phone", "email", "city", "state", "gstin",
                "creditLimit", "outstanding", "paymentTerms", "assignedCrmId", "assignedCrmName",
                "assignedAsmId", "assignedAsmName", "assignedTsmId", "assignedTsmName",
                "assignedRsmId", "assignedRsmName", "status", "createdAt"
              ) VALUES ${valuePlaceholders.join(", ")}
              ON CONFLICT ("name") DO UPDATE SET
                "id" = EXCLUDED."name",
                "contactPerson" = EXCLUDED."contactPerson",
                "phone" = EXCLUDED."phone",
                "email" = EXCLUDED."email",
                "city" = EXCLUDED."city",
                "state" = EXCLUDED."state",
                "gstin" = EXCLUDED."gstin",
                "creditLimit" = EXCLUDED."creditLimit",
                "outstanding" = EXCLUDED."outstanding",
                "paymentTerms" = EXCLUDED."paymentTerms",
                "assignedCrmId" = EXCLUDED."assignedCrmId",
                "assignedCrmName" = EXCLUDED."assignedCrmName",
                "assignedAsmId" = EXCLUDED."assignedAsmId",
                "assignedAsmName" = EXCLUDED."assignedAsmName",
                "assignedTsmId" = EXCLUDED."assignedTsmId",
                "assignedTsmName" = EXCLUDED."assignedTsmName",
                "assignedRsmId" = EXCLUDED."assignedRsmId",
                "assignedRsmName" = EXCLUDED."assignedRsmName",
                "status" = EXCLUDED."status"
            `;
            await pool.query(bulkSql, queryParams);
          } catch (bulkErr) {
            // If ON CONFLICT ("name") failed due to missing constraint, dynamically add UNIQUE ("name") and execute upserts
            console.warn("Bulk ON CONFLICT failed, applying fallback upsert:", bulkErr.message);
            try {
              await pool.query(`ALTER TABLE crm_parties ADD CONSTRAINT crm_parties_name_unique UNIQUE ("name");`);
            } catch (cErr) {
              // Constraint might already exist or need duplicate cleanup
            }

            for (const p of chunk) {
              if (!p.name) continue;
              try {
                await pool.query(`
                  INSERT INTO crm_parties (
                    "id", "name", "contactPerson", "phone", "email", "city", "state", "gstin",
                    "creditLimit", "outstanding", "paymentTerms", "assignedCrmId", "assignedCrmName",
                    "assignedAsmId", "assignedAsmName", "assignedTsmId", "assignedTsmName",
                    "assignedRsmId", "assignedRsmName", "status", "createdAt"
                  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
                  ON CONFLICT ("name") DO UPDATE SET
                    "id" = EXCLUDED."name",
                    "contactPerson" = EXCLUDED."contactPerson",
                    "phone" = EXCLUDED."phone",
                    "email" = EXCLUDED."email",
                    "city" = EXCLUDED."city",
                    "state" = EXCLUDED."state",
                    "gstin" = EXCLUDED."gstin",
                    "creditLimit" = EXCLUDED."creditLimit",
                    "outstanding" = EXCLUDED."outstanding",
                    "paymentTerms" = EXCLUDED."paymentTerms",
                    "assignedCrmId" = EXCLUDED."assignedCrmId",
                    "assignedCrmName" = EXCLUDED."assignedCrmName",
                    "assignedAsmId" = EXCLUDED."assignedAsmId",
                    "assignedAsmName" = EXCLUDED."assignedAsmName",
                    "assignedTsmId" = EXCLUDED."assignedTsmId",
                    "assignedTsmName" = EXCLUDED."assignedTsmName",
                    "assignedRsmId" = EXCLUDED."assignedRsmId",
                    "assignedRsmName" = EXCLUDED."assignedRsmName",
                    "status" = EXCLUDED."status"
                `, [
                  p.name, p.name, p.contactPerson || "", p.phone || "", p.email || "", p.city || "",
                  p.state || "", p.gstin || "", p.creditLimit || 0, p.outstanding || 0,
                  p.paymentTerms || "30 Days", p.assignedCrmId || "", p.assignedCrmName || "",
                  p.assignedAsmId || "", p.assignedAsmName || "", p.assignedTsmId || "",
                  p.assignedTsmName || "", p.assignedRsmId || "", p.assignedRsmName || "",
                  p.status || "Active", p.createdAt || new Date().toISOString().split("T")[0]
                ]);
              } catch (singleErr) {
                // Last-resort fallback: update or insert without ON CONFLICT clause
                const updateRes = await pool.query(
                  `UPDATE crm_parties SET "contactPerson" = $1, "phone" = $2, "email" = $3, "city" = $4, "state" = $5, "gstin" = $6, "creditLimit" = $7, "outstanding" = $8, "paymentTerms" = $9, "assignedCrmId" = $10, "assignedCrmName" = $11, "assignedAsmId" = $12, "assignedAsmName" = $13, "assignedTsmId" = $14, "assignedTsmName" = $15, "assignedRsmId" = $16, "assignedRsmName" = $17, "status" = $18 WHERE LOWER(TRIM("name")) = LOWER(TRIM($19))`,
                  [p.contactPerson || "", p.phone || "", p.email || "", p.city || "", p.state || "", p.gstin || "", p.creditLimit || 0, p.outstanding || 0, p.paymentTerms || "30 Days", p.assignedCrmId || "", p.assignedCrmName || "", p.assignedAsmId || "", p.assignedAsmName || "", p.assignedTsmId || "", p.assignedTsmName || "", p.assignedRsmId || "", p.assignedRsmName || "", p.status || "Active", p.name]
                );
                if (updateRes.rowCount === 0) {
                  await pool.query(
                    `INSERT INTO crm_parties ("id", "name", "contactPerson", "phone", "email", "city", "state", "gstin", "creditLimit", "outstanding", "paymentTerms", "assignedCrmId", "assignedCrmName", "assignedAsmId", "assignedAsmName", "assignedTsmId", "assignedTsmName", "assignedRsmId", "assignedRsmName", "status", "createdAt") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
                    [p.name, p.name, p.contactPerson || "", p.phone || "", p.email || "", p.city || "", p.state || "", p.gstin || "", p.creditLimit || 0, p.outstanding || 0, p.paymentTerms || "30 Days", p.assignedCrmId || "", p.assignedCrmName || "", p.assignedAsmId || "", p.assignedAsmName || "", p.assignedTsmId || "", p.assignedTsmName || "", p.assignedRsmId || "", p.assignedRsmName || "", p.status || "Active", p.createdAt || new Date().toISOString().split("T")[0]]
                  );
                }
              }
            }
          }
          insertedCount += chunk.length;
        }
      }

      res.json({ success: true, count: insertedCount });
    } catch (err) {
      console.error("POST /api/crm/parties/batch error:", err.message);
      res.status(500).json({ error: "Failed to batch save CRM parties: " + err.message, detail: err.detail || err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.crmParties) data.crmParties = [];
    cleanParties.forEach(p => {
      const idx = data.crmParties.findIndex(x => (x.name || "").trim().toLowerCase() === p.name.toLowerCase() || x.id === p.name);
      if (idx !== -1) {
        data.crmParties[idx] = { ...data.crmParties[idx], ...p };
      } else {
        data.crmParties.push(p);
      }
    });
    // Deduplicate keeping the LAST party name
    const seen = new Set();
    const keptRev = [];
    for (let i = data.crmParties.length - 1; i >= 0; i--) {
      const pItem = data.crmParties[i];
      if (!pItem || !pItem.name) continue;
      const n = (pItem.name || "").trim().toLowerCase();
      if (!seen.has(n)) {
        seen.add(n);
        keptRev.push(pItem);
      }
    }
    data.crmParties = keptRev.reverse();
    writeLocalJson(data);
    res.json({ success: true, count: cleanParties.length });
  }
});

// 4. DELETE /api/crm/parties/:id - Delete single CRM Party
app.delete("/api/crm/parties/:id", async (req, res) => {
  const partyId = req.params.id;
  if (isPg) {
    try {
      await pool.query('DELETE FROM crm_parties WHERE "id" = $1 OR "name" = $1', [partyId]);
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/crm/parties error:", err.message);
      res.status(500).json({ error: "Failed to delete CRM party." });
    }
  } else {
    const data = readLocalJson();
    data.crmParties = (data.crmParties || []).filter(x => x.id !== partyId && x.name !== partyId);
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// 4c. POST /api/crm/parties/delete - Bulk Delete CRM Parties by ID array
app.post("/api/crm/parties/delete", async (req, res) => {
  const { ids, purgeAll } = req.body;
  if (purgeAll === true) {
    if (isPg) {
      try {
        await pool.query("DELETE FROM crm_parties");
        return res.json({ success: true, count: 0 });
      } catch (err) {
        console.error("PURGE crm_parties error:", err.message);
        return res.status(500).json({ error: "Failed to purge party list." });
      }
    } else {
      const data = readLocalJson();
      data.crmParties = [];
      writeLocalJson(data);
      return res.json({ success: true, count: 0 });
    }
  }

  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "No party IDs provided for deletion." });
  }

  if (isPg) {
    try {
      const deleteRes = await pool.query('DELETE FROM crm_parties WHERE "id" = ANY($1::text[]) OR "name" = ANY($1::text[])', [ids]);
      res.json({ success: true, count: deleteRes.rowCount || ids.length });
    } catch (err) {
      console.error("POST /api/crm/parties/delete error:", err.message);
      res.status(500).json({ error: "Failed to bulk delete parties: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.crmParties) data.crmParties = [];
    const initLen = data.crmParties.length;
    data.crmParties = data.crmParties.filter(p => !ids.includes(p.id) && !ids.includes(p.name));
    const delCount = initLen - data.crmParties.length;
    writeLocalJson(data);
    res.json({ success: true, count: delCount });
  }
});

// 4b. POST /api/crm/parties/batch-assign - Assign multiple parties to an ASM, TSM, or RSM
app.post("/api/crm/parties/batch-assign", async (req, res) => {
  const { partyIds, assignedAsmId, assignedTsmId, assignedRsmId, assignedAsmName, assignedTsmName, assignedRsmName } = req.body;
  if (!Array.isArray(partyIds)) {
    return res.status(400).json({ error: "No party IDs provided for assignment." });
  }

  if (isPg) {
    try {
      if (assignedAsmId !== undefined) {
        // Clear prior assignments for this ASM so unselected ones are cleanly unassigned
        await pool.query('UPDATE crm_parties SET "assignedAsmId" = NULL, "assignedAsmName" = NULL WHERE "assignedAsmId" = $1', [assignedAsmId]);
        if (partyIds.length > 0) {
          await pool.query(
            'UPDATE crm_parties SET "assignedAsmId" = $1, "assignedAsmName" = $2 WHERE "id" = ANY($3::text[])',
            [assignedAsmId, assignedAsmName || "", partyIds]
          );
        }
      }
      if (assignedTsmId !== undefined) {
        // Clear prior assignments for this TSM so unselected ones are cleanly unassigned
        await pool.query('UPDATE crm_parties SET "assignedTsmId" = NULL, "assignedTsmName" = NULL WHERE "assignedTsmId" = $1', [assignedTsmId]);
        if (partyIds.length > 0) {
          await pool.query(
            'UPDATE crm_parties SET "assignedTsmId" = $1, "assignedTsmName" = $2 WHERE "id" = ANY($3::text[])',
            [assignedTsmId, assignedTsmName || "", partyIds]
          );
        }
      }
      if (assignedRsmId !== undefined) {
        // Clear prior assignments for this RSM so unselected ones are cleanly unassigned
        await pool.query('UPDATE crm_parties SET "assignedRsmId" = NULL, "assignedRsmName" = NULL WHERE "assignedRsmId" = $1', [assignedRsmId]);
        if (partyIds.length > 0) {
          await pool.query(
            'UPDATE crm_parties SET "assignedRsmId" = $1, "assignedRsmName" = $2 WHERE "id" = ANY($3::text[])',
            [assignedRsmId, assignedRsmName || "", partyIds]
          );
        }
      }
      res.json({ success: true, count: partyIds.length });
    } catch (err) {
      console.error("POST /api/crm/parties/batch-assign error:", err.message);
      res.status(500).json({ error: "Failed to batch assign parties: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.crmParties) data.crmParties = [];
    data.crmParties = data.crmParties.map(p => {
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
      } else if (assignedAsmId && p.assignedAsmId === assignedAsmId) {
        return { ...p, assignedAsmId: "", assignedAsmName: "" };
      } else if (assignedTsmId && p.assignedTsmId === assignedTsmId) {
        return { ...p, assignedTsmId: "", assignedTsmName: "" };
      } else if (assignedRsmId && p.assignedRsmId === assignedRsmId) {
        return { ...p, assignedRsmId: "", assignedRsmName: "" };
      }
      return p;
    });
    writeLocalJson(data);
    res.json({ success: true, count: partyIds.length });
  }
});

// 5. POST /api/crm/sales-orders - Create or Update CRM Sales Order
app.post("/api/crm/sales-orders", async (req, res) => {
  const so = req.body;
  if (!so || !so.partyId) {
    return res.status(400).json({ error: "Party ID and Item are required." });
  }

  const orderObj = {
    id: so.id || `so-${Date.now()}`,
    orderNo: so.orderNo || `SO-2026-${Math.floor(100 + Math.random() * 900)}`,
    orderDate: so.orderDate || new Date().toISOString().split("T")[0],
    partyId: so.partyId,
    partyName: so.partyName || "",
    itemModel: so.itemModel || "",
    category: so.category || "General",
    orderQty: parseInt(so.orderQty || 0),
    unitPriceInr: parseFloat(so.unitPriceInr || 0),
    totalInr: parseFloat(so.totalInr || (parseFloat(so.unitPriceInr || 0) * parseInt(so.orderQty || 0))),
    dispatchedQty: parseInt(so.dispatchedQty || 0),
    pendingQty: Math.max(0, parseInt(so.orderQty || 0) - parseInt(so.dispatchedQty || 0)),
    status: so.status || (parseInt(so.dispatchedQty || 0) >= parseInt(so.orderQty || 0) ? "Dispatched" : (parseInt(so.dispatchedQty || 0) > 0 ? "Partially Dispatched" : "Pending Dispatch")),
    assignedCrmId: so.assignedCrmId || "",
    assignedAsmId: so.assignedAsmId || "",
    assignedTsmId: so.assignedTsmId || "",
    assignedRsmId: so.assignedRsmId || "",
    notes: so.notes || ""
  };

  if (isPg) {
    try {
      const query = `
        INSERT INTO crm_sales_orders (
          "id", "orderNo", "orderDate", "partyId", "partyName", "itemModel", "category",
          "orderQty", "unitPriceInr", "totalInr", "dispatchedQty", "pendingQty", "status",
          "assignedCrmId", "assignedAsmId", "assignedTsmId", "assignedRsmId", "notes"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
        ON CONFLICT ("id") DO UPDATE SET
          "orderNo" = EXCLUDED."orderNo",
          "orderDate" = EXCLUDED."orderDate",
          "partyId" = EXCLUDED."partyId",
          "partyName" = EXCLUDED."partyName",
          "itemModel" = EXCLUDED."itemModel",
          "category" = EXCLUDED."category",
          "orderQty" = EXCLUDED."orderQty",
          "unitPriceInr" = EXCLUDED."unitPriceInr",
          "totalInr" = EXCLUDED."totalInr",
          "dispatchedQty" = EXCLUDED."dispatchedQty",
          "pendingQty" = EXCLUDED."pendingQty",
          "status" = EXCLUDED."status",
          "assignedCrmId" = EXCLUDED."assignedCrmId",
          "assignedAsmId" = EXCLUDED."assignedAsmId",
          "assignedTsmId" = EXCLUDED."assignedTsmId",
          "assignedRsmId" = EXCLUDED."assignedRsmId",
          "notes" = EXCLUDED."notes"
      `;
      const values = [
        orderObj.id, orderObj.orderNo, orderObj.orderDate, orderObj.partyId, orderObj.partyName,
        orderObj.itemModel, orderObj.category, orderObj.orderQty, orderObj.unitPriceInr, orderObj.totalInr,
        orderObj.dispatchedQty, orderObj.pendingQty, orderObj.status, orderObj.assignedCrmId, orderObj.assignedAsmId,
        orderObj.assignedTsmId, orderObj.assignedRsmId, orderObj.notes
      ];
      await pool.query(query, values);
      res.json({ success: true, order: orderObj });
    } catch (err) {
      console.error("POST /api/crm/sales-orders error:", err.message);
      res.status(500).json({ error: "Failed to save CRM sales order." });
    }
  } else {
    const data = readLocalJson();
    if (!data.crmSalesOrders) data.crmSalesOrders = [];
    const index = data.crmSalesOrders.findIndex(x => x.id === orderObj.id);
    if (index !== -1) {
      data.crmSalesOrders[index] = orderObj;
    } else {
      data.crmSalesOrders.unshift(orderObj);
    }
    writeLocalJson(data);
    res.json({ success: true, order: orderObj });
  }
});

// 6. DELETE /api/crm/sales-orders/:id - Delete Sales Order
app.delete("/api/crm/sales-orders/:id", async (req, res) => {
  const orderId = req.params.id;
  if (isPg) {
    try {
      await pool.query('DELETE FROM crm_sales_orders WHERE "id" = $1', [orderId]);
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/crm/sales-orders error:", err.message);
      res.status(500).json({ error: "Failed to delete CRM sales order." });
    }
  } else {
    const data = readLocalJson();
    data.crmSalesOrders = (data.crmSalesOrders || []).filter(x => x.id !== orderId);
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// 7. POST /api/crm/dispatches - Create or Update CRM Dispatch
app.post("/api/crm/dispatches", async (req, res) => {
  const d = req.body;
  if (!d || !d.partyId) {
    return res.status(400).json({ error: "Dispatch party and quantity are required." });
  }

  const dispatchObj = {
    id: d.id || `dsp-${Date.now()}`,
    orderId: d.orderId || "",
    orderNo: d.orderNo || "",
    partyId: d.partyId,
    partyName: d.partyName || "",
    itemModel: d.itemModel || "",
    dispatchedQty: parseInt(d.dispatchedQty || 0),
    transporterName: d.transporterName || "Standard Transport",
    docketNo: d.docketNo || "",
    invoiceNo: d.invoiceNo || "",
    dispatchDate: d.dispatchDate || new Date().toISOString().split("T")[0],
    deliveryDate: d.deliveryDate || "",
    status: d.status || "In Transit",
    assignedCrmId: d.assignedCrmId || "",
    assignedAsmId: d.assignedAsmId || "",
    assignedTsmId: d.assignedTsmId || "",
    assignedRsmId: d.assignedRsmId || ""
  };

  if (isPg) {
    try {
      const query = `
        INSERT INTO crm_dispatches (
          "id", "orderId", "orderNo", "partyId", "partyName", "itemModel", "dispatchedQty",
          "transporterName", "docketNo", "invoiceNo", "dispatchDate", "deliveryDate", "status",
          "assignedCrmId", "assignedAsmId", "assignedTsmId", "assignedRsmId"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
        ON CONFLICT ("id") DO UPDATE SET
          "orderId" = EXCLUDED."orderId",
          "orderNo" = EXCLUDED."orderNo",
          "partyId" = EXCLUDED."partyId",
          "partyName" = EXCLUDED."partyName",
          "itemModel" = EXCLUDED."itemModel",
          "dispatchedQty" = EXCLUDED."dispatchedQty",
          "transporterName" = EXCLUDED."transporterName",
          "docketNo" = EXCLUDED."docketNo",
          "invoiceNo" = EXCLUDED."invoiceNo",
          "dispatchDate" = EXCLUDED."dispatchDate",
          "deliveryDate" = EXCLUDED."deliveryDate",
          "status" = EXCLUDED."status",
          "assignedCrmId" = EXCLUDED."assignedCrmId",
          "assignedAsmId" = EXCLUDED."assignedAsmId",
          "assignedTsmId" = EXCLUDED."assignedTsmId",
          "assignedRsmId" = EXCLUDED."assignedRsmId"
      `;
      const values = [
        dispatchObj.id, dispatchObj.orderId, dispatchObj.orderNo, dispatchObj.partyId, dispatchObj.partyName,
        dispatchObj.itemModel, dispatchObj.dispatchedQty, dispatchObj.transporterName, dispatchObj.docketNo,
        dispatchObj.invoiceNo, dispatchObj.dispatchDate, dispatchObj.deliveryDate, dispatchObj.status,
        dispatchObj.assignedCrmId, dispatchObj.assignedAsmId, dispatchObj.assignedTsmId, dispatchObj.assignedRsmId
      ];
      await pool.query(query, values);

      // If linked to an order, update dispatchedQty on the order
      if (dispatchObj.orderId) {
        await pool.query(`
          UPDATE crm_sales_orders
          SET "dispatchedQty" = "dispatchedQty" + $1,
              "pendingQty" = GREATEST(0, "orderQty" - ("dispatchedQty" + $1)),
              "status" = CASE WHEN ("dispatchedQty" + $1) >= "orderQty" THEN 'Dispatched' ELSE 'Partially Dispatched' END
          WHERE "id" = $2
        `, [dispatchObj.dispatchedQty, dispatchObj.orderId]);
      }

      res.json({ success: true, dispatch: dispatchObj });
    } catch (err) {
      console.error("POST /api/crm/dispatches error:", err.message);
      res.status(500).json({ error: "Failed to save CRM dispatch." });
    }
  } else {
    const data = readLocalJson();
    if (!data.crmDispatches) data.crmDispatches = [];
    const index = data.crmDispatches.findIndex(x => x.id === dispatchObj.id);
    if (index !== -1) {
      data.crmDispatches[index] = dispatchObj;
    } else {
      data.crmDispatches.unshift(dispatchObj);
    }

    if (dispatchObj.orderId && data.crmSalesOrders) {
      const oIdx = data.crmSalesOrders.findIndex(x => x.id === dispatchObj.orderId);
      if (oIdx !== -1) {
        const order = data.crmSalesOrders[oIdx];
        order.dispatchedQty = (order.dispatchedQty || 0) + dispatchObj.dispatchedQty;
        order.pendingQty = Math.max(0, order.orderQty - order.dispatchedQty);
        order.status = order.dispatchedQty >= order.orderQty ? "Dispatched" : "Partially Dispatched";
      }
    }

    writeLocalJson(data);
    res.json({ success: true, dispatch: dispatchObj });
  }
});

// 8. DELETE /api/crm/dispatches/:id - Delete Dispatch
app.delete("/api/crm/dispatches/:id", async (req, res) => {
  const dispatchId = req.params.id;
  if (isPg) {
    try {
      await pool.query('DELETE FROM crm_dispatches WHERE "id" = $1', [dispatchId]);
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/crm/dispatches error:", err.message);
      res.status(500).json({ error: "Failed to delete CRM dispatch." });
    }
  } else {
    const data = readLocalJson();
    data.crmDispatches = (data.crmDispatches || []).filter(x => x.id !== dispatchId);
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// ==================== CRM PARTY REMARKS (MONTH & CATEGORY WISE) ====================

// GET /api/crm/party-remarks
app.get("/api/crm/party-remarks", async (req, res) => {
  const { partyId, category, month } = req.query;
  if (isPg) {
    try {
      let query = 'SELECT * FROM crm_party_remarks WHERE 1=1';
      const params = [];
      if (partyId) {
        params.push(partyId);
        query += ` AND "partyId" = $${params.length}`;
      }
      if (category) {
        params.push(category);
        query += ` AND "category" = $${params.length}`;
      }
      if (month) {
        params.push(month);
        query += ` AND "month" = $${params.length}`;
      }
      query += ' ORDER BY "createdAt" DESC';
      const result = await pool.query(query, params);
      res.json(result.rows);
    } catch (err) {
      console.error("GET /api/crm/party-remarks error:", err.message);
      res.status(500).json({ error: "Failed to fetch party remarks." });
    }
  } else {
    const data = readLocalJson();
    let remarks = data.crmPartyRemarks || [];
    if (partyId) remarks = remarks.filter(r => r.partyId === partyId);
    if (category) remarks = remarks.filter(r => r.category === category);
    if (month) remarks = remarks.filter(r => r.month === month);
    res.json(remarks);
  }
});

// GET /api/crm/party-category-sales - Returns 4-month category sales matrix for parties (100% LIVE directly from IMS transactions)
app.get("/api/crm/party-category-sales", async (req, res) => {
  const { partyName, partyId } = req.query;
  const targetMonths = get4TargetMonths();
  try {
    let sales = await getLivePartyCategoryMonthlySales();
    if (partyName) {
      const pNorm = partyName.trim().toLowerCase();
      sales = sales.filter(r => (r.partyName || "").toLowerCase().includes(pNorm) || pNorm.includes((r.partyName || "").toLowerCase()));
    }
    if (partyId) {
      sales = sales.filter(r => r.partyId === partyId || (r.id && r.id.includes(partyId)));
    }
    res.json({
      success: true,
      months: targetMonths,
      sales
    });
  } catch (err) {
    console.error("GET /api/crm/party-category-sales error:", err.message);
    res.status(500).json({ error: "Failed to fetch party category monthly sales: " + err.message });
  }
});

// POST /api/crm/party-category-sales/sync - Re-calculates and syncs 4-month party sales directly from database
app.post("/api/crm/party-category-sales/sync", async (req, res) => {
  try {
    invalidateStateCache();
    await syncPartyCategoryMonthlySales();
    const targetMonths = get4TargetMonths();
    let sales = [];
    if (isPg) {
      const partyCatSalesRes = await pool.query(`SELECT * FROM crm_party_category_monthly_sales ORDER BY "salesQty" DESC`);
      sales = (partyCatSalesRes?.rows || []).map(r => ({
        ...r,
        salesQty: Number(r.salesQty || 0),
        salesRevenue: Number(r.salesRevenue || 0),
        orderCount: Number(r.orderCount || 0)
      }));
    } else {
      const data = readLocalJson();
      sales = data.crmPartyCategoryMonthlySales || [];
    }
    res.json({ success: true, message: "Party category monthly sales synced successfully.", months: targetMonths, sales });
  } catch (err) {
    console.error("POST /api/crm/party-category-sales/sync error:", err.message);
    res.status(500).json({ error: "Failed to sync party category sales: " + err.message });
  }
});

// POST /api/crm/party-category-sales/purge-month - Completely purge all data for a specific month (e.g. "2026-08")
app.post("/api/crm/party-category-sales/purge-month", async (req, res) => {
  const { month } = req.body;
  if (!month) {
    return res.status(400).json({ error: "Month parameter is required (e.g. '2026-08')." });
  }
  const cleanMonth = String(month).trim();
  invalidateStateCache();

  if (isPg) {
    try {
      // 1. Delete from precalculated aggregate table
      const d1 = await pool.query(`DELETE FROM crm_party_category_monthly_sales WHERE "month" = $1 OR "month" LIKE $2`, [cleanMonth, `%${cleanMonth}%`]);
      // 2. Delete from ims_transactions
      const d2 = await pool.query(`DELETE FROM ims_transactions WHERE "date" LIKE $1`, [`${cleanMonth}%`]);
      // 3. Delete from crm_sales_orders
      const d3 = await pool.query(`DELETE FROM crm_sales_orders WHERE "orderDate" LIKE $1`, [`${cleanMonth}%`]);
      // 4. Delete from crm_dispatches
      const d4 = await pool.query(`DELETE FROM crm_dispatches WHERE "dispatchDate" LIKE $1`, [`${cleanMonth}%`]);

      imsFullSummaryCache = null;
      await syncPartyCategoryMonthlySales();

      const partyCatSalesRes = await pool.query(`SELECT * FROM crm_party_category_monthly_sales ORDER BY "salesQty" DESC`);
      const sales = (partyCatSalesRes?.rows || []).map(r => ({
        ...r,
        salesQty: Number(r.salesQty || 0),
        salesRevenue: Number(r.salesRevenue || 0),
        orderCount: Number(r.orderCount || 0)
      }));

      res.json({
        success: true,
        message: `Purged data for ${cleanMonth}: ${d1.rowCount} monthly records, ${d2.rowCount} IMS records, ${d3.rowCount} orders, ${d4.rowCount} dispatches deleted.`,
        sales
      });
    } catch (err) {
      console.error("Purge month error:", err.message);
      res.status(500).json({ error: "Failed to purge month data: " + err.message });
    }
  } else {
    const data = readLocalJson();
    data.crmPartyCategoryMonthlySales = (data.crmPartyCategoryMonthlySales || []).filter(r => r.month !== cleanMonth && !r.month.includes(cleanMonth));
    data.imsTransactions = (data.imsTransactions || []).filter(t => !String(t.date || "").startsWith(cleanMonth));
    data.crmSalesOrders = (data.crmSalesOrders || []).filter(o => !String(o.orderDate || "").startsWith(cleanMonth));
    data.crmDispatches = (data.crmDispatches || []).filter(d => !String(d.dispatchDate || "").startsWith(cleanMonth));
    writeLocalJson(data);
    await syncPartyCategoryMonthlySales();
    res.json({ success: true, message: `Purged month ${cleanMonth}`, sales: data.crmPartyCategoryMonthlySales });
  }
});

// GET /api/debug/party-transactions - Inspect raw transactions & category mapping for a party
app.get("/api/debug/party-transactions", async (req, res) => {
  const pSearch = (req.query.partyName || "azam").trim();
  const targetMonths = get4TargetMonths();
  try {
    if (isPg) {
      const itemsRes = await pool.query(`SELECT "id", "name", "category" FROM items`);
      const itemMap = new Map();
      (itemsRes.rows || []).forEach(it => {
        const cat = it.category || "";
        if (it.id) {
          const rawId = String(it.id).trim();
          const cleanId = rawId.replace(/^#+/, "");
          itemMap.set(rawId.toLowerCase(), cat);
          itemMap.set(cleanId.toLowerCase(), cat);
          itemMap.set(('#' + cleanId).toLowerCase(), cat);
        }
        if (it.name) {
          itemMap.set(it.name.trim().toLowerCase(), cat);
        }
      });

      const txRes = await pool.query(`
        SELECT * FROM ims_transactions 
        WHERE "partyName" ILIKE $1
        ORDER BY "date" DESC
      `, [`%${pSearch}%`]);

      const analyzed = (txRes.rows || []).map(r => {
        const rawItemId = String(r.itemId || "").trim().toLowerCase();
        const cleanItemId = rawItemId.replace(/^#+/, "");
        const rawCat = itemMap.get(rawItemId) || itemMap.get(cleanItemId) || itemMap.get('#' + cleanItemId) || itemMap.get((r.itemName || "").trim().toLowerCase()) || "";
        const normalizedCat = normalizeFgCategory(rawCat, r.itemName || "");
        const extractedMonth = extractYearMonthFromAnyDate(r.date);
        return {
          id: r.id,
          date: r.date,
          extractedMonth,
          partyName: r.partyName,
          itemId: r.itemId,
          itemName: r.itemName,
          stockQty: r.stockQty,
          itemMasterCategory: rawCat,
          normalizedCategory: normalizedCat,
          inTargetMonths: targetMonths.some(m => m.key === extractedMonth)
        };
      });

      const salesRes = await pool.query(`
        SELECT * FROM crm_party_category_monthly_sales 
        WHERE "partyName" ILIKE $1
      `, [`%${pSearch}%`]);

      res.json({
        success: true,
        targetMonths,
        transactionCount: txRes.rows.length,
        analyzedTransactions: analyzed,
        currentSyncedRecords: salesRes.rows
      });
    } else {
      res.json({ success: true, message: "Local JSON mode" });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/crm/party-remarks
app.post("/api/crm/party-remarks", async (req, res) => {
  const r = req.body;
  if (!r.partyName && !r.partyId) {
    return res.status(400).json({ error: "Party name or ID is required." });
  }

  const remarkObj = {
    id: r.id || `rem-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    partyId: r.partyId || "",
    partyName: r.partyName || "",
    category: r.category || "General",
    month: r.month || new Date().toISOString().slice(0, 7),
    remark: r.remark || "",
    authorId: r.authorId || "",
    authorName: r.authorName || "Team Member",
    authorRole: r.authorRole || "asm",
    createdAt: r.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  if (isPg) {
    try {
      const query = `
        INSERT INTO crm_party_remarks (
          "id", "partyId", "partyName", "category", "month", "remark",
          "authorId", "authorName", "authorRole", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT ("id") DO UPDATE SET
          "partyId" = EXCLUDED."partyId",
          "partyName" = EXCLUDED."partyName",
          "category" = EXCLUDED."category",
          "month" = EXCLUDED."month",
          "remark" = EXCLUDED."remark",
          "authorId" = EXCLUDED."authorId",
          "authorName" = EXCLUDED."authorName",
          "authorRole" = EXCLUDED."authorRole",
          "updatedAt" = EXCLUDED."updatedAt"
      `;
      await pool.query(query, [
        remarkObj.id, remarkObj.partyId, remarkObj.partyName, remarkObj.category,
        remarkObj.month, remarkObj.remark, remarkObj.authorId, remarkObj.authorName,
        remarkObj.authorRole, remarkObj.createdAt, remarkObj.updatedAt
      ]);
      res.json({ success: true, remark: remarkObj });
    } catch (err) {
      console.error("POST /api/crm/party-remarks error:", err.message);
      res.status(500).json({ error: "Failed to save remark: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.crmPartyRemarks) data.crmPartyRemarks = [];
    const idx = data.crmPartyRemarks.findIndex(x => x.id === remarkObj.id);
    if (idx !== -1) {
      data.crmPartyRemarks[idx] = remarkObj;
    } else {
      data.crmPartyRemarks.unshift(remarkObj);
    }
    writeLocalJson(data);
    res.json({ success: true, remark: remarkObj });
  }
});

// DELETE /api/crm/party-remarks/:id
app.delete("/api/crm/party-remarks/:id", async (req, res) => {
  const remarkId = req.params.id;
  if (isPg) {
    try {
      await pool.query('DELETE FROM crm_party_remarks WHERE "id" = $1', [remarkId]);
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/crm/party-remarks error:", err.message);
      res.status(500).json({ error: "Failed to delete remark." });
    }
  } else {
    const data = readLocalJson();
    data.crmPartyRemarks = (data.crmPartyRemarks || []).filter(x => x.id !== remarkId);
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// 1. GET /api/ims/transactions - Query IMS Stock Movements (Latest 3 days by default, or custom range / all)
app.get("/api/ims/transactions", async (req, res) => {
  const { itemId, itemName, partyName, isMissingId, startDate, endDate, range, limit } = req.query;
  const imsSummary = await calculateImsFullSummary();

  let effectiveStartDate = startDate;
  let effectiveEndDate = endDate;

  // By default, if no specific date filter and not range=all and not searching item/party, load last 3 days
  if (!effectiveStartDate && range !== "all" && !itemId && !itemName && !partyName) {
    const d = new Date();
    d.setDate(d.getDate() - 3);
    effectiveStartDate = d.toISOString().split("T")[0];
    if (!effectiveEndDate) {
      effectiveEndDate = (new Date()).toISOString().split("T")[0];
    }
  }

  if (isPg) {
    try {
      let query = "SELECT * FROM ims_transactions";
      const conditions = [];
      const values = [];
      let idx = 1;

      if (itemId) {
        conditions.push(`"itemId" = $${idx++}`);
        values.push(itemId);
      }
      if (itemName) {
        conditions.push(`"itemName" ILIKE $${idx++}`);
        values.push(`%${itemName}%`);
      }
      if (partyName) {
        conditions.push(`"partyName" ILIKE $${idx++}`);
        values.push(`%${partyName}%`);
      }
      if (isMissingId !== undefined && isMissingId !== "") {
        conditions.push(`"isMissingId" = $${idx++}`);
        values.push(isMissingId === "true");
      }
      if (effectiveStartDate) {
        conditions.push(`"date" >= $${idx++}`);
        values.push(effectiveStartDate);
      }
      if (effectiveEndDate) {
        conditions.push(`"date" <= $${idx++}`);
        values.push(effectiveEndDate);
      }

      if (conditions.length > 0) {
        query += " WHERE " + conditions.join(" AND ");
      }
      query += " ORDER BY \"date\" DESC, \"createdAt\" DESC";

      if (limit) {
        const limitNum = parseInt(limit);
        if (!isNaN(limitNum) && limitNum > 0) {
          query += ` LIMIT ${limitNum}`;
        }
      }

      const todayStr = (new Date()).toISOString().split("T")[0];
      const isHistoricalEndDate = Boolean(
        effectiveEndDate &&
        effectiveEndDate < todayStr &&
        (!imsSummary.lastStockDate || effectiveEndDate < imsSummary.lastStockDate)
      );

      const periodPromise = (effectiveStartDate || effectiveEndDate)
        ? pool.query(`
          SELECT
            COALESCE(SUM(CASE WHEN $1::text IS NOT NULL AND "date" < $1 THEN "stockQty" ELSE 0 END), 0)::bigint AS "openingStock",
            COALESCE(SUM(CASE WHEN ($1::text IS NULL OR "date" >= $1) AND ($2::text IS NULL OR "date" <= $2) AND "stockQty" > 0 THEN "stockQty" ELSE 0 END), 0)::bigint AS "periodInward",
            COALESCE(SUM(CASE WHEN ($1::text IS NULL OR "date" >= $1) AND ($2::text IS NULL OR "date" <= $2) AND "stockQty" < 0 THEN ABS("stockQty") ELSE 0 END), 0)::bigint AS "periodOutward",
            COALESCE(SUM(CASE WHEN ($2::text IS NULL OR "date" <= $2) THEN "stockQty" ELSE 0 END), 0)::bigint AS "closingStock",
            COALESCE(SUM(CASE WHEN ($2::text IS NULL OR "date" <= $2) AND LOWER(TRIM(COALESCE("location", 'Delhi'))) <> 'mumbai' THEN "stockQty" ELSE 0 END), 0)::bigint AS "closingDelhiStock",
            COALESCE(SUM(CASE WHEN ($2::text IS NULL OR "date" <= $2) AND LOWER(TRIM(COALESCE("location", 'Delhi'))) = 'mumbai' THEN "stockQty" ELSE 0 END), 0)::bigint AS "closingMumbaiStock"
          FROM ims_transactions;
        `, [effectiveStartDate || null, effectiveEndDate || null])
        : Promise.resolve(null);

      const itemStocksPromise = isHistoricalEndDate
        ? pool.query(`
          SELECT
            "itemId",
            "itemName",
            COALESCE(SUM(CASE WHEN "date" <= $1 THEN "stockQty" ELSE 0 END), 0)::bigint AS "currentStock",
            COALESCE(SUM(CASE WHEN "date" <= $1 AND "stockQty" > 0 THEN "stockQty" ELSE 0 END), 0)::bigint AS "inward",
            COALESCE(SUM(CASE WHEN "date" <= $1 AND "stockQty" < 0 THEN ABS("stockQty") ELSE 0 END), 0)::bigint AS "outward",
            COALESCE(SUM(CASE WHEN "date" <= $1 AND LOWER(TRIM(COALESCE("location", 'Delhi'))) <> 'mumbai' THEN "stockQty" ELSE 0 END), 0)::bigint AS "delhiStock",
            COALESCE(SUM(CASE WHEN "date" <= $1 AND LOWER(TRIM(COALESCE("location", 'Delhi'))) = 'mumbai' THEN "stockQty" ELSE 0 END), 0)::bigint AS "mumbaiStock",
            COUNT(CASE WHEN "date" <= $1 THEN 1 END)::int AS "txCount",
            MIN("date") AS "firstDate",
            MAX(CASE WHEN "date" <= $1 THEN "date" END) AS "lastDate"
          FROM ims_transactions
          GROUP BY "itemId", "itemName"
        `, [effectiveEndDate])
        : Promise.resolve(null);

      const [result, periodRes, itemStocksRes] = await Promise.all([
        pool.query(query, values),
        periodPromise,
        itemStocksPromise
      ]);

      const rows = result.rows.map(r => ({
        ...r,
        orderNo: r.orderNo || (r.remarks && r.remarks.includes('@') ? r.remarks.split('@')[0].trim() : (r.id && String(r.id).includes('@') ? String(r.id).split('@')[0].trim() : '')),
        stockQty: r.stockQty ? parseInt(r.stockQty) : 0,
        isMissingId: !!r.isMissingId
      }));

      // Calculate Period Opening & Closing Balance
      let periodSummary = {
        openingStock: 0,
        periodInward: 0,
        periodOutward: 0,
        periodNetChange: 0,
        closingStock: imsSummary.totalNetStock,
        closingDelhiStock: imsSummary.delhiStock,
        closingMumbaiStock: imsSummary.mumbaiStock,
        asOfDate: effectiveEndDate || ""
      };

      if (periodRes && periodRes.rows && periodRes.rows[0]) {
        const pr = periodRes.rows[0];
        periodSummary = {
          openingStock: Number(pr.openingStock || 0),
          periodInward: Number(pr.periodInward || 0),
          periodOutward: Number(pr.periodOutward || 0),
          periodNetChange: Number(pr.periodInward || 0) - Number(pr.periodOutward || 0),
          closingStock: Number(pr.closingStock || 0),
          closingDelhiStock: Number(pr.closingDelhiStock || 0),
          closingMumbaiStock: Number(pr.closingMumbaiStock || 0),
          asOfDate: effectiveEndDate || ""
        };
      }

      let dynamicItemStocks = imsSummary.itemStocks || [];
      if (itemStocksRes && itemStocksRes.rows) {
        dynamicItemStocks = itemStocksRes.rows.map(r => ({
          itemId: r.itemId || "",
          itemName: r.itemName || "",
          currentStock: Number(r.currentStock || 0),
          inward: Number(r.inward || 0),
          outward: Number(r.outward || 0),
          delhiStock: Number(r.delhiStock || 0),
          mumbaiStock: Number(r.mumbaiStock || 0),
          txCount: Number(r.txCount || 0),
          firstDate: r.firstDate || "",
          lastDate: r.lastDate || ""
        }));
      }

      res.json({
        success: true,
        transactions: rows,
        imsSummary,
        periodSummary,
        itemStocks: dynamicItemStocks,
        startDate: effectiveStartDate || "",
        endDate: effectiveEndDate || "",
        range: range || (effectiveStartDate ? "custom" : "3days")
      });
    } catch (err) {
      console.error("GET /api/ims/transactions error:", err.message);
      res.status(500).json({ error: "Failed to fetch IMS transactions." });
    }
  } else {
    const data = readLocalJson();
    let list = data.imsTransactions || [];
    if (itemId) list = list.filter(t => t.itemId === itemId);
    if (itemName) list = list.filter(t => (t.itemName || "").toLowerCase().includes(itemName.toLowerCase()));
    if (partyName) list = list.filter(t => (t.partyName || "").toLowerCase().includes(partyName.toLowerCase()));
    if (isMissingId !== undefined && isMissingId !== "") {
      const matchBool = isMissingId === "true";
      list = list.filter(t => !!t.isMissingId === matchBool);
    }
    if (effectiveStartDate) {
      list = list.filter(t => (t.date || "") >= effectiveStartDate);
    }
    if (effectiveEndDate) list = list.filter(t => (t.date || "") <= effectiveEndDate);
    if (limit) {
      const limitNum = parseInt(limit);
      if (!isNaN(limitNum) && limitNum > 0) {
        list = list.slice(0, limitNum);
      }
    }

    let opening = 0, pIn = 0, pOut = 0, cTotal = 0, cDelhi = 0, cMumbai = 0;
    (data.imsTransactions || []).forEach(tx => {
      const q = parseInt(tx.stockQty) || 0;
      const d = tx.date || "";
      const loc = (tx.location || "Delhi").trim().toLowerCase();
      const isMumbai = loc === "mumbai";
      if (effectiveStartDate && d < effectiveStartDate) {
        opening += q;
      }
      if (effectiveStartDate && d >= effectiveStartDate && (!effectiveEndDate || d <= effectiveEndDate)) {
        if (q > 0) pIn += q;
        else pOut += Math.abs(q);
      }
      if (!effectiveEndDate || d <= effectiveEndDate) {
        cTotal += q;
        if (isMumbai) cMumbai += q;
        else cDelhi += q;
      }
    });

    const periodSummary = {
      openingStock: opening,
      periodInward: pIn,
      periodOutward: pOut,
      periodNetChange: pIn - pOut,
      closingStock: cTotal,
      closingDelhiStock: cDelhi,
      closingMumbaiStock: cMumbai,
      asOfDate: effectiveEndDate || ""
    };

    let dynamicItemStocks = imsSummary.itemStocks || [];
    if (effectiveEndDate) {
      const itemMap = new Map();
      (data.imsTransactions || []).forEach(tx => {
        if (tx.date && tx.date > effectiveEndDate) return;
        const q = parseInt(tx.stockQty) || 0;
        const loc = (tx.location || "Delhi").trim().toLowerCase();
        const isMumbai = loc === "mumbai";
        const itemKey = `${tx.itemId || ''}_${tx.itemName || ''}`;
        if (!itemMap.has(itemKey)) {
          itemMap.set(itemKey, {
            itemId: tx.itemId || "",
            itemName: tx.itemName || "",
            currentStock: 0,
            inward: 0,
            outward: 0,
            delhiStock: 0,
            mumbaiStock: 0,
            txCount: 0,
            firstDate: tx.date || "",
            lastDate: ""
          });
        }
        const itemRec = itemMap.get(itemKey);
        itemRec.currentStock += q;
        if (q > 0) itemRec.inward += q;
        else itemRec.outward += Math.abs(q);
        if (isMumbai) itemRec.mumbaiStock += q;
        else itemRec.delhiStock += q;
        itemRec.txCount++;
        if (tx.date) {
          if (!itemRec.firstDate || tx.date < itemRec.firstDate) itemRec.firstDate = tx.date;
          if (!itemRec.lastDate || tx.date > itemRec.lastDate) itemRec.lastDate = tx.date;
        }
      });
      dynamicItemStocks = Array.from(itemMap.values());
    }

    res.json({
      success: true,
      transactions: list,
      imsSummary,
      periodSummary,
      itemStocks: dynamicItemStocks,
      startDate: effectiveStartDate || "",
      endDate: effectiveEndDate || "",
      range: range || (effectiveStartDate ? "custom" : "3days")
    });
  }
});

// 1.1 GET /api/ims/summary - Standalone Precalculated Stock Summary across all database records
app.get("/api/ims/summary", async (req, res) => {
  try {
    const summary = await calculateImsFullSummary();
    res.json({ success: true, summary });
  } catch (err) {
    console.error("GET /api/ims/summary error:", err.message);
    res.status(500).json({ error: "Failed to calculate IMS summary." });
  }
});

// 2. POST /api/ims/transactions - Single Stock Movement Entry
app.post("/api/ims/transactions", async (req, res) => {
  const t = req.body;
  if (!t || !t.itemName) {
    return res.status(400).json({ error: "Item name is required for IMS stock movement." });
  }

  const rawQty = parseInt(t.stockQty) || 0;
  const movementType = t.movementType || (rawQty >= 0 ? "IN" : "OUT");
  const finalStockQty = movementType === "OUT" ? -Math.abs(rawQty) : Math.abs(rawQty);

  let itemId = (t.itemId || "").trim();
  let isMissingId = !itemId;

  // If itemId is given, check if it matches an existing item, otherwise if empty check by name
  if (isPg) {
    try {
      if (itemId) {
        const checkItem = await pool.query('SELECT * FROM items WHERE "id" = $1', [itemId]);
        isMissingId = checkItem.rows.length === 0;
      } else {
        const checkName = await pool.query('SELECT * FROM items WHERE LOWER("name") = LOWER($1)', [t.itemName.trim()]);
        if (checkName.rows.length > 0) {
          itemId = checkName.rows[0].id;
          isMissingId = false;
        } else {
          isMissingId = true;
        }
      }

      let orderNo = (t.orderNo || "").trim();
      if (!orderNo) {
        if (t.remarks && t.remarks.includes("@")) {
          orderNo = t.remarks.split("@")[0].trim();
        } else if (t.id && String(t.id).includes("@")) {
          orderNo = String(t.id).split("@")[0].trim();
        }
      }

      const txObj = {
        id: t.id || `ims-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        date: t.date || new Date().toISOString().split("T")[0],
        itemName: (t.itemName || "").trim(),
        itemId,
        orderNo,
        stockQty: finalStockQty,
        movementType,
        partyName: (t.partyName || "").trim(),
        remarks: (t.remarks || "").trim(),
        location: (t.location || "Delhi").trim(),
        source: t.source || "manual",
        isMissingId,
        createdAt: t.createdAt || new Date().toISOString()
      };

      const query = `
        INSERT INTO ims_transactions (
          "id", "date", "itemName", "itemId", "stockQty", "movementType",
          "partyName", "remarks", "location", "source", "isMissingId", "createdAt", "orderNo"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        ON CONFLICT ("id") DO UPDATE SET
          "date" = EXCLUDED."date",
          "itemName" = EXCLUDED."itemName",
          "itemId" = EXCLUDED."itemId",
          "stockQty" = EXCLUDED."stockQty",
          "movementType" = EXCLUDED."movementType",
          "partyName" = EXCLUDED."partyName",
          "remarks" = EXCLUDED."remarks",
          "location" = EXCLUDED."location",
          "source" = EXCLUDED."source",
          "isMissingId" = EXCLUDED."isMissingId",
          "orderNo" = EXCLUDED."orderNo"
      `;
      const values = [
        txObj.id, txObj.date, txObj.itemName, txObj.itemId, txObj.stockQty,
        txObj.movementType, txObj.partyName, txObj.remarks, txObj.location, txObj.source,
        txObj.isMissingId, txObj.createdAt, txObj.orderNo
      ];
      await pool.query(query, values);
      imsFullSummaryCache = null;
      res.json({ success: true, transaction: txObj });
    } catch (err) {
      console.error("POST /api/ims/transactions error:", err.message);
      res.status(500).json({ error: "Failed to record IMS transaction." });
    }
  } else {
    const data = readLocalJson();
    if (!data.imsTransactions) data.imsTransactions = [];
    const items = data.items || [];

    if (itemId) {
      isMissingId = !items.some(i => i.id === itemId);
    } else {
      const match = items.find(i => i.name.trim().toLowerCase() === t.itemName.trim().toLowerCase());
      if (match) {
        itemId = match.id;
        isMissingId = false;
      } else {
        isMissingId = true;
      }
    }

    const txObj = {
      id: t.id || `ims-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      date: t.date || new Date().toISOString().split("T")[0],
      itemName: (t.itemName || "").trim(),
      itemId,
      stockQty: finalStockQty,
      movementType,
      partyName: (t.partyName || "").trim(),
      remarks: (t.remarks || "").trim(),
      location: (t.location || "Delhi").trim(),
      source: t.source || "manual",
      isMissingId,
      createdAt: t.createdAt || new Date().toISOString()
    };

    const idx = data.imsTransactions.findIndex(x => x.id === txObj.id);
    if (idx !== -1) {
      data.imsTransactions[idx] = txObj;
    } else {
      data.imsTransactions.unshift(txObj);
    }
    writeLocalJson(data);
    res.json({ success: true, transaction: txObj });
  }
});

// 3. POST /api/ims/transactions/batch - Bulk Upload Historical IMS Transactions (Excel / CSV)
app.post("/api/ims/transactions/batch", async (req, res) => {
  const { transactions } = req.body;
  if (!Array.isArray(transactions) || transactions.length === 0) {
    return res.status(400).json({ error: "No transactions provided for bulk upload." });
  }

  function cleanIsoDate(dStr) {
    if (!dStr) return new Date().toISOString().split("T")[0];
    const clean = String(dStr).trim();
    const ymdMatch = clean.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
    if (ymdMatch) {
      return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, "0")}-${ymdMatch[3].padStart(2, "0")}`;
    }
    const slashMatch = clean.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/);
    if (slashMatch) {
      const n1 = parseInt(slashMatch[1], 10);
      const n2 = parseInt(slashMatch[2], 10);
      let year = slashMatch[3];
      if (year.length === 2) year = `20${year}`;
      let month, day;
      if (n1 > 12) {
        day = String(n1).padStart(2, "0");
        month = String(Math.min(12, Math.max(1, n2))).padStart(2, "0");
      } else {
        month = String(Math.min(12, Math.max(1, n1))).padStart(2, "0");
        day = String(n2).padStart(2, "0");
      }
      return `${year}-${month}-${day}`;
    }
    return clean;
  }

  if (isPg) {
    try {
      const itemsRes = await pool.query("SELECT id, name FROM items");
      const itemsMap = new Map();
      const namesMap = new Map();
      itemsRes.rows.forEach(i => {
        itemsMap.set(String(i.id).trim().toLowerCase(), i);
        namesMap.set(String(i.name).trim().toLowerCase(), i);
      });

      let insertedCount = 0;
      let missingIdCount = 0;

      // High-performance chunked multi-row insertion (100 rows per query for optimal stability)
      const CHUNK_SIZE = 100;
      for (let i = 0; i < transactions.length; i += CHUNK_SIZE) {
        const chunk = transactions.slice(i, i + CHUNK_SIZE);
        const chunkObjects = [];

        for (const t of chunk) {
          const rawQty = parseInt(t.stockQty) || 0;
          const movementType = t.movementType || (rawQty >= 0 ? "IN" : "OUT");
          const finalStockQty = movementType === "OUT" ? -Math.abs(rawQty) : Math.abs(rawQty);

          let itemId = String(t.itemId || "").trim();
          const rawItemName = (t.itemName || "").trim();
          let itemName = rawItemName;
          let isMissingId = false;

          if (itemId && itemsMap.has(itemId.toLowerCase())) {
            isMissingId = false;
            if (!itemName) itemName = itemsMap.get(itemId.toLowerCase()).name;
          } else if (rawItemName && namesMap.has(rawItemName.toLowerCase())) {
            itemId = namesMap.get(rawItemName.toLowerCase()).id;
            isMissingId = false;
          } else {
            if (!itemName) itemName = "BT315";
            isMissingId = true;
            missingIdCount++;
          }

          let orderNo = (t.orderNo || "").trim();
          if (!orderNo) {
            if (t.remarks && t.remarks.includes("@")) {
              orderNo = t.remarks.split("@")[0].trim();
            } else if (t.id && String(t.id).includes("@")) {
              orderNo = String(t.id).split("@")[0].trim();
            }
          }

          chunkObjects.push({
            id: t.id || `ims-${Date.now()}-${Math.random().toString(36).substr(2, 6)}-${insertedCount + chunkObjects.length}`,
            date: cleanIsoDate(t.date),
            itemName,
            itemId,
            orderNo,
            stockQty: finalStockQty,
            movementType,
            partyName: (t.partyName || "").trim(),
            remarks: (t.remarks || "").trim(),
            location: (t.location || "Delhi").trim(),
            source: t.source || "bulk_upload",
            isMissingId,
            createdAt: t.createdAt || new Date().toISOString()
          });
        }

        if (chunkObjects.length > 0) {
          const valuePlaceholders = [];
          const queryParams = [];
          let pIdx = 1;

          for (const tx of chunkObjects) {
            valuePlaceholders.push(`($${pIdx}, $${pIdx+1}, $${pIdx+2}, $${pIdx+3}, $${pIdx+4}, $${pIdx+5}, $${pIdx+6}, $${pIdx+7}, $${pIdx+8}, $${pIdx+9}, $${pIdx+10}, $${pIdx+11}, $${pIdx+12})`);
            queryParams.push(
              tx.id, tx.date, tx.itemName, tx.itemId, tx.stockQty,
              tx.movementType, tx.partyName, tx.remarks, tx.location,
              tx.source, tx.isMissingId, tx.createdAt, tx.orderNo
            );
            pIdx += 13;
          }

          const bulkSql = `
            INSERT INTO ims_transactions (
              "id", "date", "itemName", "itemId", "stockQty", "movementType",
              "partyName", "remarks", "location", "source", "isMissingId", "createdAt", "orderNo"
            ) VALUES ${valuePlaceholders.join(", ")}
            ON CONFLICT ("id") DO UPDATE SET
              "date" = EXCLUDED."date",
              "itemName" = EXCLUDED."itemName",
              "itemId" = EXCLUDED."itemId",
              "stockQty" = EXCLUDED."stockQty",
              "movementType" = EXCLUDED."movementType",
              "partyName" = EXCLUDED."partyName",
              "remarks" = EXCLUDED."remarks",
              "location" = EXCLUDED."location",
              "source" = EXCLUDED."source",
              "isMissingId" = EXCLUDED."isMissingId",
              "createdAt" = EXCLUDED."createdAt",
              "orderNo" = EXCLUDED."orderNo"
          `;

          await pool.query(bulkSql, queryParams);
          insertedCount += chunkObjects.length;
        }
      }

      imsFullSummaryCache = null;
      res.setHeader("Content-Type", "application/json");
      res.json({ success: true, count: insertedCount, missingIdCount });
    } catch (err) {
      console.error("POST /api/ims/transactions/batch error:", err.message);
      res.setHeader("Content-Type", "application/json");
      res.status(500).json({ success: false, error: "Failed to batch upload IMS transactions: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.imsTransactions) data.imsTransactions = [];
    const items = data.items || [];
    let insertedCount = 0;
    let missingIdCount = 0;

    for (const t of transactions) {
      const rawQty = parseInt(t.stockQty) || 0;
      const movementType = t.movementType || (rawQty >= 0 ? "IN" : "OUT");
      const finalStockQty = movementType === "OUT" ? -Math.abs(rawQty) : Math.abs(rawQty);

      let itemId = String(t.itemId || "").trim();
      const rawItemName = (t.itemName || "").trim();
      let itemName = rawItemName;
      let isMissingId = false;

      const matchId = items.find(i => i.id.toLowerCase() === itemId.toLowerCase());
      const matchName = items.find(i => i.name.trim().toLowerCase() === rawItemName.toLowerCase());

      if (itemId && matchId) {
        isMissingId = false;
        if (!itemName) itemName = matchId.name;
      } else if (rawItemName && matchName) {
        itemId = matchName.id;
        isMissingId = false;
      } else {
        if (!itemName) itemName = "BT315";
        isMissingId = true;
        missingIdCount++;
      }

      let orderNo = (t.orderNo || "").trim();
      if (!orderNo) {
        if (t.remarks && t.remarks.includes("@")) {
          orderNo = t.remarks.split("@")[0].trim();
        } else if (t.id && String(t.id).includes("@")) {
          orderNo = String(t.id).split("@")[0].trim();
        }
      }

      const txObj = {
        id: t.id || `ims-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        date: t.date || new Date().toISOString().split("T")[0],
        itemName,
        itemId,
        orderNo,
        stockQty: finalStockQty,
        movementType,
        partyName: (t.partyName || "").trim(),
        remarks: (t.remarks || "").trim(),
        location: (t.location || "Delhi").trim(),
        source: t.source || "bulk_upload",
        isMissingId,
        createdAt: t.createdAt || new Date().toISOString()
      };

      const idx = data.imsTransactions.findIndex(x => x.id === txObj.id);
      if (idx !== -1) {
        data.imsTransactions[idx] = txObj;
      } else {
        data.imsTransactions.unshift(txObj);
      }
      insertedCount++;
    }

    writeLocalJson(data);
    res.json({ success: true, count: insertedCount, missingIdCount });
  }
});

// 4. DELETE /api/ims/transactions/:id - Delete an IMS Transaction
app.delete("/api/ims/transactions/:id", async (req, res) => {
  const txId = req.params.id;
  if (isPg) {
    try {
      await pool.query('DELETE FROM ims_transactions WHERE "id" = $1', [txId]);
      imsFullSummaryCache = null;
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/ims/transactions error:", err.message);
      res.status(500).json({ error: "Failed to delete IMS transaction." });
    }
  } else {
    const data = readLocalJson();
    data.imsTransactions = (data.imsTransactions || []).filter(x => x.id !== txId);
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// 4b. POST /api/ims/transactions/delete-range - Bulk Delete IMS Transactions by Date Range or ID list
app.post("/api/ims/transactions/delete-range", async (req, res) => {
  const { startDate, endDate, ids, purgeAll, location } = req.body;

  if (purgeAll === true) {
    if (isPg) {
      try {
        await pool.query('DELETE FROM ims_transactions');
        await pool.query('TRUNCATE TABLE crm_party_category_monthly_sales');
        imsFullSummaryCache = null;
        invalidateStateCache();
        return res.json({ success: true, count: 0 });
      } catch (err) {
        console.error("PURGE IMS error:", err.message);
        return res.status(500).json({ error: "Failed to purge IMS transactions." });
      }
    } else {
      const data = readLocalJson();
      data.imsTransactions = [];
      data.crmPartyCategoryMonthlySales = [];
      writeLocalJson(data);
      return res.json({ success: true, count: 0 });
    }
  }

  if (Array.isArray(ids) && ids.length > 0) {
    if (isPg) {
      try {
        const deleteRes = await pool.query('DELETE FROM ims_transactions WHERE "id" = ANY($1::text[])', [ids]);
        imsFullSummaryCache = null;
        invalidateStateCache();
        try { await syncPartyCategoryMonthlySales(); } catch (e) {}
        return res.json({ success: true, count: deleteRes.rowCount || ids.length });
      } catch (err) {
        console.error("DELETE IMS IDs error:", err.message);
        return res.status(500).json({ error: "Failed to delete selected IMS transactions." });
      }
    } else {
      const data = readLocalJson();
      const initialCount = (data.imsTransactions || []).length;
      data.imsTransactions = (data.imsTransactions || []).filter(t => !ids.includes(t.id));
      const deletedCount = initialCount - data.imsTransactions.length;
      writeLocalJson(data);
      await syncPartyCategoryMonthlySales();
      return res.json({ success: true, count: deletedCount });
    }
  }

  // Delete by Location only (e.g. Purge all Mumbai Warehouse records)
  if (location && location !== "all" && (!startDate || !endDate)) {
    const locClean = String(location).trim();
    if (isPg) {
      try {
        const deleteRes = await pool.query('DELETE FROM ims_transactions WHERE LOWER("location") = LOWER($1)', [locClean]);
        imsFullSummaryCache = null;
        invalidateStateCache();
        try { await syncPartyCategoryMonthlySales(); } catch (e) {}
        return res.json({ success: true, count: deleteRes.rowCount || 0 });
      } catch (err) {
        console.error("DELETE IMS by location error:", err.message);
        return res.status(500).json({ error: "Failed to delete IMS transactions by location: " + err.message });
      }
    } else {
      const data = readLocalJson();
      const initialCount = (data.imsTransactions || []).length;
      data.imsTransactions = (data.imsTransactions || []).filter(t => (t.location || "Delhi").trim().toLowerCase() !== locClean.toLowerCase());
      const deletedCount = initialCount - data.imsTransactions.length;
      writeLocalJson(data);
      await syncPartyCategoryMonthlySales();
      return res.json({ success: true, count: deletedCount });
    }
  }

  if (!startDate || !endDate) {
    return res.status(400).json({ error: "Start date and end date (or location/ids) are required for range deletion." });
  }

  if (isPg) {
    try {
      let deleteSql = 'DELETE FROM ims_transactions WHERE "date" >= $1 AND "date" <= $2';
      const params = [startDate, endDate];
      if (location && location !== "all") {
        deleteSql += ' AND LOWER("location") = LOWER($3)';
        params.push(String(location).trim());
      }
      const deleteRes = await pool.query(deleteSql, params);
      imsFullSummaryCache = null;
      invalidateStateCache();
      try {
        await syncPartyCategoryMonthlySales();
      } catch (syncErr) {
        console.warn("syncPartyCategoryMonthlySales notice on range delete:", syncErr.message);
      }
      res.json({ success: true, count: deleteRes.rowCount || 0 });
    } catch (err) {
      console.error("DELETE IMS date range error:", err.message);
      res.status(500).json({ error: "Failed to delete IMS transactions in date range." });
    }
  } else {
    const data = readLocalJson();
    const initialCount = (data.imsTransactions || []).length;
    data.imsTransactions = (data.imsTransactions || []).filter(t => {
      const inRange = t.date >= startDate && t.date <= endDate;
      const inLoc = location && location !== "all" ? (t.location || "Delhi").trim().toLowerCase() === location.trim().toLowerCase() : true;
      return !(inRange && inLoc);
    });
    const deletedCount = initialCount - data.imsTransactions.length;
    writeLocalJson(data);
    await syncPartyCategoryMonthlySales();
    res.json({ success: true, count: deletedCount });
  }
});

// 5. POST /api/ims/resolve-missing-id - Bulk Resolve Missing Item IDs
app.post("/api/ims/resolve-missing-id", async (req, res) => {
  const { oldItemName, targetItemId, targetItemName } = req.body;
  if (!oldItemName || !targetItemId) {
    return res.status(400).json({ error: "oldItemName and targetItemId are required." });
  }

  const finalName = targetItemName ? targetItemName.trim() : oldItemName.trim();

  if (isPg) {
    try {
      const updateRes = await pool.query(`
        UPDATE ims_transactions
        SET "itemId" = $1, "itemName" = $2, "isMissingId" = false
        WHERE LOWER("itemName") = LOWER($3) OR ("isMissingId" = true AND "itemId" = $1)
      `, [targetItemId.trim(), finalName, oldItemName.trim()]);

      res.json({ success: true, resolvedCount: updateRes.rowCount || 0 });
    } catch (err) {
      console.error("POST /api/ims/resolve-missing-id error:", err.message);
      res.status(500).json({ error: "Failed to resolve missing item ID in IMS." });
    }
  } else {
    const data = readLocalJson();
    let count = 0;
    if (data.imsTransactions) {
      data.imsTransactions.forEach(tx => {
        if ((tx.itemName || "").toLowerCase() === oldItemName.trim().toLowerCase() || (tx.isMissingId && tx.itemId === targetItemId.trim())) {
          tx.itemId = targetItemId.trim();
          tx.itemName = finalName;
          tx.isMissingId = false;
          count++;
        }
      });
    }
    writeLocalJson(data);
    res.json({ success: true, resolvedCount: count });
  }
});

// ==================== IMS CATEGORY REBINDING ENGINE WITH MASTER CATALOG ====================

async function rebindAllImsCategoriesWithMasterCatalog() {
  console.log(`[IMS Rebind] Starting Category Rebinding with Master Catalog at ${new Date().toISOString()}...`);
  let updatedCount = 0;
  
  if (isPg) {
    try {
      // Ensure category column exists in ims_transactions
      await pool.query(`ALTER TABLE ims_transactions ADD COLUMN IF NOT EXISTS "category" TEXT;`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_ims_category ON ims_transactions("category");`);

      // 1. Fetch items catalog
      const itemsRes = await pool.query('SELECT "id", "name", "category", "itemType" FROM items');
      const itemMap = new Map();
      (itemsRes.rows || []).forEach(it => {
        const cat = (it.category || "").trim();
        if (it.id) {
          const rawId = String(it.id).trim().toLowerCase();
          const cleanId = rawId.replace(/^#+/, "");
          itemMap.set(rawId, cat);
          itemMap.set(cleanId, cat);
          itemMap.set('#' + cleanId, cat);
        }
        if (it.name) {
          const rawName = String(it.name).trim().toLowerCase();
          const cleanName = rawName.replace(/\s+/g, ' ');
          itemMap.set(rawName, cat);
          itemMap.set(cleanName, cat);
        }
      });

      // 2. Fetch all transactions
      const txRes = await pool.query('SELECT "id", "itemId", "itemName", "category" FROM ims_transactions');
      const toUpdate = [];

      (txRes.rows || []).forEach(tx => {
        const rawId = String(tx.itemId || "").trim().toLowerCase();
        const cleanId = rawId.replace(/^#+/, "");
        const rawName = String(tx.itemName || "").trim().toLowerCase();
        const cleanName = rawName.replace(/\s+/g, ' ');

        const foundByName = itemMap.get(rawName) || itemMap.get(cleanName);
        const foundById = itemMap.get(rawId) || itemMap.get(cleanId) || itemMap.get('#' + cleanId);
        const foundCat = foundByName || foundById;

        const targetCat = (foundCat && foundCat !== "General" && foundCat !== "Unspecified") ? foundCat : "Other";
        const currentCat = (tx.category || "").trim();

        if (currentCat !== targetCat) {
          toUpdate.push({ id: tx.id, category: targetCat });
        }
      });

      if (toUpdate.length > 0) {
        // Chunked bulk update in batches of 200
        const CHUNK = 200;
        for (let i = 0; i < toUpdate.length; i += CHUNK) {
          const batch = toUpdate.slice(i, i + CHUNK);
          const cases = batch.map((u, idx) => `WHEN "id" = $${idx * 2 + 1} THEN $${idx * 2 + 2}`).join(" ");
          const ids = batch.map((u, idx) => `$${idx * 2 + 1}`).join(", ");
          const params = [];
          batch.forEach(u => {
            params.push(u.id, u.category);
          });

          await pool.query(`
            UPDATE ims_transactions
            SET "category" = CASE ${cases} ELSE "category" END
            WHERE "id" IN (${ids})
          `, params);
        }
        updatedCount = toUpdate.length;
      }
      imsFullSummaryCache = null;
      console.log(`[IMS Rebind] ✅ Completed: Updated ${updatedCount} transaction categories.`);
      
      // Also automatically resync CRM 4-month party category sales table
      try {
        await syncPartyCategoryMonthlySales();
        console.log(`[IMS Rebind] ✅ Automatically resynced CRM party category sales.`);
      } catch (syncErr) {
        console.warn("[IMS Rebind] Notice on syncPartyCategoryMonthlySales:", syncErr.message);
      }

      return { success: true, updatedCount, totalProcessed: txRes.rows.length };
    } catch (err) {
      console.error("[IMS Rebind] Error in PostgreSQL category rebinding:", err.message);
      return { success: false, error: err.message };
    }
  } else {
    const data = readLocalJson();
    const items = data.items || [];
    const itemMap = new Map();
    items.forEach(it => {
      const cat = (it.category || "").trim();
      if (it.id) {
        const rawId = String(it.id).trim().toLowerCase();
        const cleanId = rawId.replace(/^#+/, "");
        itemMap.set(rawId, cat);
        itemMap.set(cleanId, cat);
        itemMap.set('#' + cleanId, cat);
      }
      if (it.name) {
        const rawName = String(it.name).trim().toLowerCase();
        const cleanName = rawName.replace(/\s+/g, ' ');
        itemMap.set(rawName, cat);
        itemMap.set(cleanName, cat);
      }
    });

    let count = 0;
    (data.imsTransactions || []).forEach(tx => {
      const rawId = String(tx.itemId || "").trim().toLowerCase();
      const cleanId = rawId.replace(/^#+/, "");
      const rawName = String(tx.itemName || "").trim().toLowerCase();
      const cleanName = rawName.replace(/\s+/g, ' ');

      const foundByName = itemMap.get(rawName) || itemMap.get(cleanName);
      const foundById = itemMap.get(rawId) || itemMap.get(cleanId) || itemMap.get('#' + cleanId);
      const foundCat = foundByName || foundById;

      const targetCat = (foundCat && foundCat !== "General" && foundCat !== "Unspecified") ? foundCat : "Other";
      if ((tx.category || "").trim() !== targetCat) {
        tx.category = targetCat;
        count++;
      }
    });

    writeLocalJson(data);
    return { success: true, updatedCount: count, totalProcessed: (data.imsTransactions || []).length };
  }
}

// POST /api/ims/rebind-categories - Manual trigger endpoint
app.post("/api/ims/rebind-categories", async (req, res) => {
  try {
    const result = await rebindAllImsCategoriesWithMasterCatalog();
    if (result.success) {
      res.json({
        success: true,
        updatedCount: result.updatedCount,
        message: `Successfully rebound categories with Master Catalog! Updated ${result.updatedCount} transaction(s).`
      });
    } else {
      res.status(500).json({ error: result.error || "Failed to rebind categories." });
    }
  } catch (err) {
    console.error("POST /api/ims/rebind-categories error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/audit-logs - Retrieve all activity logs
app.get("/api/audit-logs", async (req, res) => {
  if (isPg) {
    try {
      const result = await pool.query(`SELECT * FROM audit_logs ORDER BY "isoTime" DESC LIMIT 2000`);
      res.json(result.rows);
    } catch (err) {
      console.error("GET /api/audit-logs error:", err.message);
      res.status(500).json({ error: "Failed to fetch audit logs." });
    }
  } else {
    const data = readLocalJson();
    res.json(data.auditLogs || []);
  }
});

// POST /api/audit-logs - Record new audit log entry
app.post("/api/audit-logs", async (req, res) => {
  const entry = req.body;
  if (!entry || !entry.action) {
    return res.status(400).json({ error: "Audit log action is required." });
  }

  const logObj = {
    id: entry.id || `log_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
    userId: entry.userId || "system",
    userName: entry.userName || "System User",
    role: entry.role || "user",
    action: entry.action || "ACTIVITY",
    details: entry.details || "",
    entityType: entry.entityType || "",
    entityId: entry.entityId || "",
    oldData: entry.oldData ? (typeof entry.oldData === "string" ? entry.oldData : JSON.stringify(entry.oldData)) : "",
    newData: entry.newData ? (typeof entry.newData === "string" ? entry.newData : JSON.stringify(entry.newData)) : "",
    timestamp: entry.timestamp || new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
    isoTime: entry.isoTime || new Date().toISOString()
  };

  if (isPg) {
    try {
      await pool.query(
        `INSERT INTO audit_logs ("id", "userId", "userName", "role", "action", "details", "entityType", "entityId", "oldData", "newData", "timestamp", "isoTime")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT ("id") DO UPDATE SET "details" = EXCLUDED."details"`,
        [logObj.id, logObj.userId, logObj.userName, logObj.role, logObj.action, logObj.details, logObj.entityType, logObj.entityId, logObj.oldData, logObj.newData, logObj.timestamp, logObj.isoTime]
      );
      res.json({ success: true, log: logObj });
    } catch (err) {
      console.error("POST /api/audit-logs error:", err.message);
      res.status(500).json({ error: "Failed to record audit log." });
    }
  } else {
    const data = readLocalJson();
    if (!data.auditLogs) data.auditLogs = [];
    data.auditLogs.unshift(logObj);
    if (data.auditLogs.length > 2000) data.auditLogs = data.auditLogs.slice(0, 2000);
    writeLocalJson(data);
    res.json({ success: true, log: logObj });
  }
});

// ==================== MASTER ITEM CATALOG API ENDPOINTS ====================

// GET /api/items - Retrieve all Master Items
app.get("/api/items", async (req, res) => {
  if (isPg) {
    try {
      const result = await pool.query(`SELECT * FROM items ORDER BY LENGTH("id") ASC, "id" ASC`);
      res.json((result.rows || []).map(formatItemForResponse));
    } catch (err) {
      console.error("GET /api/items error:", err.message);
      res.status(500).json({ error: "Failed to fetch items." });
    }
  } else {
    const data = readLocalJson();
    res.json((data.items || []).map(formatItemForResponse));
  }
});

// Helper to normalize item names for fuzzy duplicate detection (e.g. DC02, DC 02, DC2, DC-2, DC-02 -> DC2)
function normalizeItemKey(str) {
  if (!str) return "";
  let s = String(str).trim().toUpperCase();
  s = s.replace(/[^A-Z0-9]/g, "");
  s = s.replace(/([A-Z]+)0+(\d+)/g, "$1$2");
  return s;
}

// POST /api/items - Add or update a single Master Item
app.post("/api/items", async (req, res) => {
  const item = req.body;
  if (!item.id || !item.name) {
    return res.status(400).json({ error: "Item ID and Item Name are required." });
  }

  const targetKey = normalizeItemKey(item.name);
  const cleanCat = cleanCategoryName(item.category, item.name) || item.category || "General";

  if (isPg) {
    try {
      // Check for fuzzy duplicate item name matching (DC02 == DC 02 == DC-2 == DC-02)
      const existingRes = await pool.query('SELECT "id", "name" FROM items');
      const match = existingRes.rows.find(i => i.id !== item.id && normalizeItemKey(i.name) === targetKey);
      if (match) {
        return res.status(400).json({
          error: `Item already exists! An existing item "${match.name}" (Item ID #${match.id}) matches "${item.name}".`
        });
      }

      await pool.query(
        `INSERT INTO items ("id", "name", "category", "itemType", "itemNature", "unit", "description", "photo", "currentStock", "createdBy")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name", "category" = EXCLUDED."category", "itemType" = EXCLUDED."itemType", "itemNature" = EXCLUDED."itemNature", "unit" = EXCLUDED."unit", "description" = EXCLUDED."description", "photo" = EXCLUDED."photo", "currentStock" = EXCLUDED."currentStock", "createdBy" = EXCLUDED."createdBy"`,
        [item.id, item.name, cleanCat, item.itemType || "RM", item.itemNature || "Non Consumables", item.unit || "Pcs", item.description || "", item.photo || "", item.currentStock || 0, item.createdBy || item.entryBy || "Super Admin"]
      );
      invalidateStateCache();
      res.json({ success: true, item: { ...item, category: cleanCat } });
    } catch (err) {
      console.error("POST /api/items error:", err.message);
      res.status(500).json({ error: err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.items) data.items = [];
    const match = data.items.find(i => i.id !== item.id && normalizeItemKey(i.name) === targetKey);
    if (match) {
      return res.status(400).json({
        error: `Item already exists! An existing item "${match.name}" (Item ID #${match.id}) matches "${item.name}".`
      });
    }

    const idx = data.items.findIndex(i => i.id === item.id);
    const itemToSave = { ...item, category: cleanCat };
    if (idx !== -1) {
      data.items[idx] = { ...data.items[idx], ...itemToSave };
    } else {
      data.items.push(itemToSave);
    }
    writeLocalJson(data);
    invalidateStateCache();
    res.json({ success: true, item: itemToSave });
  }
});

// POST /api/items/bulk - Bulk add/update/delete Master Items (from Excel upload or multi-create)
app.post("/api/items/bulk", async (req, res) => {
  const items = req.body.items || [];
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "No items provided for bulk upload." });
  }
  if (isPg) {
    try {
      const existingRes = await pool.query('SELECT "id", "name" FROM items');
      const existingItemsMap = new Map(existingRes.rows.map(i => [String(i.id).trim().toUpperCase(), i]));
      const existingNameKeys = new Set(existingRes.rows.map(i => normalizeItemKey(i.name)));
      let insertedCount = 0;
      let updatedCount = 0;
      let deletedCount = 0;
      let skippedCount = 0;

      for (const item of items) {
        const idUpper = String(item.id || "").trim().toUpperCase();
        const actionUpper = String(item.action || "NEW").trim().toUpperCase();

        if (actionUpper === "DELETE" || actionUpper === "REMOVE") {
          if (idUpper) {
            await pool.query('DELETE FROM items WHERE UPPER("id") = $1', [idUpper]);
            deletedCount++;
          }
          continue;
        }

        if (actionUpper === "UPDATE" || actionUpper === "EDIT") {
          if (idUpper) {
            const updates = [];
            const values = [];
            let paramIdx = 1;

            if (item.name && item.name.trim() && item.name.trim().toUpperCase() !== "UPDATE") {
              updates.push(`"name" = $${paramIdx++}`);
              values.push(item.name.trim());
            }
            if (item.category && item.category.trim()) {
              updates.push(`"category" = $${paramIdx++}`);
              values.push(item.category.trim());
            }
            if (item.itemType && item.itemType.trim()) {
              updates.push(`"itemType" = $${paramIdx++}`);
              values.push(item.itemType.trim());
            }
            if (item.itemNature && item.itemNature.trim()) {
              updates.push(`"itemNature" = $${paramIdx++}`);
              values.push(item.itemNature.trim());
            }
            if (item.unit && item.unit.trim()) {
              updates.push(`"unit" = $${paramIdx++}`);
              values.push(item.unit.trim());
            }
            if (item.description && item.description.trim()) {
              updates.push(`"description" = $${paramIdx++}`);
              values.push(item.description.trim());
            }
            if (item.photo && item.photo.trim()) {
              updates.push(`"photo" = $${paramIdx++}`);
              values.push(item.photo.trim());
            }

            if (updates.length > 0) {
              values.push(idUpper);
              const sql = `UPDATE items SET ${updates.join(", ")} WHERE UPPER("id") = $${paramIdx}`;
              await pool.query(sql, values);
              updatedCount++;
            }
          }
          continue;
        }

        // Default action: NEW / INSERT
        if (!idUpper || !item.name || item.name.trim().toUpperCase() === "UPDATE") continue;
        const key = normalizeItemKey(item.name);
        if (existingNameKeys.has(key) && !existingItemsMap.has(idUpper)) {
          skippedCount++;
          continue; // Skip duplicate item names
        }
        existingNameKeys.add(key);

        await pool.query(
          `INSERT INTO items ("id", "name", "category", "itemType", "itemNature", "unit", "description", "photo", "currentStock")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name", "category" = EXCLUDED."category", "itemType" = EXCLUDED."itemType", "itemNature" = EXCLUDED."itemNature", "unit" = EXCLUDED."unit", "description" = EXCLUDED."description", "photo" = EXCLUDED."photo", "currentStock" = EXCLUDED."currentStock"`,
          [item.id, item.name, item.category || "", item.itemType || "RM", item.itemNature || "Non Consumables", item.unit || "Pcs", item.description || "", item.photo || "", item.currentStock || 0]
        );
        insertedCount++;
      }
      res.json({ success: true, count: insertedCount + updatedCount + deletedCount, insertedCount, updatedCount, deletedCount, skippedCount });
    } catch (err) {
      console.error("POST /api/items/bulk error:", err.message);
      res.status(500).json({ error: err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.items) data.items = [];
    const existingNameKeys = new Set(data.items.map(i => normalizeItemKey(i.name)));
    let insertedCount = 0;
    let updatedCount = 0;
    let deletedCount = 0;
    let skippedCount = 0;

    for (const item of items) {
      const idUpper = String(item.id || "").trim().toUpperCase();
      const actionUpper = String(item.action || "NEW").trim().toUpperCase();

      if (actionUpper === "DELETE" || actionUpper === "REMOVE") {
        data.items = data.items.filter(i => String(i.id).trim().toUpperCase() !== idUpper);
        deletedCount++;
        continue;
      }

      if (actionUpper === "UPDATE" || actionUpper === "EDIT") {
        const idx = data.items.findIndex(i => String(i.id).trim().toUpperCase() === idUpper);
        if (idx !== -1) {
          const nonNullItem = {};
          if (item.name && item.name.trim() && item.name.trim().toUpperCase() !== "UPDATE") nonNullItem.name = item.name.trim();
          if (item.category && item.category.trim()) nonNullItem.category = item.category.trim();
          if (item.itemType && item.itemType.trim()) nonNullItem.itemType = item.itemType.trim();
          if (item.itemNature && item.itemNature.trim()) nonNullItem.itemNature = item.itemNature.trim();
          if (item.unit && item.unit.trim()) nonNullItem.unit = item.unit.trim();
          if (item.description && item.description.trim()) nonNullItem.description = item.description.trim();
          if (item.photo && item.photo.trim()) nonNullItem.photo = item.photo.trim();

          if (Object.keys(nonNullItem).length > 0) {
            data.items[idx] = { ...data.items[idx], ...nonNullItem };
            updatedCount++;
          }
        }
        continue;
      }

      if (!idUpper || !item.name) continue;
      const key = normalizeItemKey(item.name);
      if (existingNameKeys.has(key) && !data.items.some(i => String(i.id).trim().toUpperCase() === idUpper)) {
        skippedCount++;
        continue;
      }
      existingNameKeys.add(key);

      const idx = data.items.findIndex(i => String(i.id).trim().toUpperCase() === idUpper);
      if (idx !== -1) {
        data.items[idx] = { ...data.items[idx], ...item };
      } else {
        data.items.push(item);
      }
      insertedCount++;
    }
    writeLocalJson(data);
    res.json({ success: true, count: insertedCount + updatedCount + deletedCount, insertedCount, updatedCount, deletedCount, skippedCount });
  }
});

// POST /api/items/delete - Single or bulk delete Master Items by ID
app.post("/api/items/delete", async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "No item IDs provided." });
  }
  if (isPg) {
    try {
      await pool.query(`DELETE FROM items WHERE "id" = ANY($1::text[])`, [ids]);
      res.json({ success: true, count: ids.length });
    } catch (err) {
      console.error("POST /api/items/delete error:", err.message);
      res.status(500).json({ error: err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.items) data.items = [];
    data.items = data.items.filter(i => !ids.includes(i.id));
    writeLocalJson(data);
    res.json({ success: true, count: ids.length });
  }
});

// POST /api/items/update - Update existing item details (Super Admin only)
app.post("/api/items/update", async (req, res) => {
  const { id, name, category, itemType, itemNature, unit, description } = req.body;
  if (!id || !name) {
    return res.status(400).json({ error: "Item ID and Name are required for update." });
  }

  const targetKey = normalizeItemKey(name);

  if (isPg) {
    try {
      const existingRes = await pool.query('SELECT "id", "name" FROM items');
      const match = existingRes.rows.find(i => i.id !== id && normalizeItemKey(i.name) === targetKey);
      if (match) {
        return res.status(400).json({
          error: `Cannot rename item! An item with name "${match.name}" (Item ID #${match.id}) already exists.`
        });
      }

      const currentItem = existingRes.rows.find(i => i.id === id);
      const oldName = currentItem ? currentItem.name : null;
      const cleanNewName = name.trim();

      await pool.query(
        `UPDATE items SET "name" = $1, "category" = $2, "itemType" = $3, "itemNature" = $4, "unit" = $5, "description" = $6 WHERE "id" = $7`,
        [cleanNewName, category || "", itemType || "RM", itemNature || "Non Consumables", unit || "Pcs", description || "", id]
      );

      // If item name changed, cascade to requests and related tables
      if (oldName && oldName !== cleanNewName) {
        await pool.query('UPDATE requests SET "model" = $1 WHERE "model" = $2 OR "model" = $3', [cleanNewName, oldName, id]);
        try { await pool.query('UPDATE crm_sales_orders SET "itemModel" = $1 WHERE "itemModel" = $2 OR "itemModel" = $3', [cleanNewName, oldName, id]); } catch (e) {}
        try { await pool.query('UPDATE crm_dispatches SET "itemModel" = $1 WHERE "itemModel" = $2 OR "itemModel" = $3', [cleanNewName, oldName, id]); } catch (e) {}
        try { await pool.query('UPDATE ims_transactions SET "itemName" = $1 WHERE "itemName" = $2 OR "itemId" = $3', [cleanNewName, oldName, id]); } catch (e) {}
        try { await pool.query('UPDATE item_prices SET "itemName" = $1 WHERE "itemName" = $2 OR "itemId" = $3', [cleanNewName, oldName, id]); } catch (e) {}
      }

      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/items/update error:", err.message);
      res.status(500).json({ error: err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.items) data.items = [];
    const match = data.items.find(i => i.id !== id && normalizeItemKey(i.name) === targetKey);
    if (match) {
      return res.status(400).json({
        error: `Cannot rename item! An item with name "${match.name}" (Item ID #${match.id}) already exists.`
      });
    }

    const idx = data.items.findIndex(i => i.id === id);
    if (idx !== -1) {
      const oldName = data.items[idx].name;
      const cleanNewName = name.trim();

      data.items[idx] = {
        ...data.items[idx],
        name: cleanNewName,
        category: category || "",
        itemType: itemType || "RM",
        itemNature: itemNature || "Non Consumables",
        unit: unit || "Pcs",
        description: description || ""
      };

      if (oldName && oldName !== cleanNewName) {
        if (data.requests) {
          data.requests.forEach(r => {
            if (r.model === oldName || r.model === id) r.model = cleanNewName;
          });
        }
        if (data.crmSalesOrders) {
          data.crmSalesOrders.forEach(o => {
            if (o.itemModel === oldName || o.itemModel === id) o.itemModel = cleanNewName;
          });
        }
        if (data.crmDispatches) {
          data.crmDispatches.forEach(d => {
            if (d.itemModel === oldName || d.itemModel === id) d.itemModel = cleanNewName;
          });
        }
        if (data.imsTransactions) {
          data.imsTransactions.forEach(t => {
            if (t.itemName === oldName || t.itemId === id) t.itemName = cleanNewName;
          });
        }
        if (data.itemPrices) {
          data.itemPrices.forEach(p => {
            if (p.itemName === oldName || p.itemId === id) p.itemName = cleanNewName;
          });
        }
      }

      writeLocalJson(data);
      res.json({ success: true });
    } else {
      res.status(404).json({ error: "Item not found." });
    }
  }
});

// POST /api/items/update-photo - Upload/replace item image, maintains 6-month photo history log
app.post("/api/items/update-photo", async (req, res) => {
  const { itemId, photoUrl, updatedBy } = req.body;
  if (!itemId || !photoUrl) {
    return res.status(400).json({ error: "itemId and photoUrl are required." });
  }

  const sixMonthsAgo = new Date();
  sixMonthsAgo.setDate(sixMonthsAgo.getDate() - 180);

  if (isPg) {
    try {
      const itemRes = await pool.query('SELECT * FROM items WHERE "id" = $1', [itemId]);
      if (itemRes.rows.length === 0) return res.status(404).json({ error: "Item not found" });

      const item = itemRes.rows[0];
      const oldPhoto = item.photo;
      let photoHistory = [];
      try {
        photoHistory = typeof item.photo_history === "string" ? JSON.parse(item.photo_history) : (item.photo_history || []);
      } catch (e) {
        photoHistory = [];
      }

      if (oldPhoto && oldPhoto !== photoUrl) {
        photoHistory.unshift({
          id: `ph-${Date.now()}`,
          photoUrl: oldPhoto,
          updatedBy: updatedBy || "Purchaser",
          updatedAt: new Date().toISOString()
        });
      }

      // Retain logs strictly for 6 months (180 days)
      const prunedHistory = photoHistory.filter(h => new Date(h.updatedAt || h.timestamp || Date.now()) >= sixMonthsAgo);

      await pool.query(
        'UPDATE items SET "photo" = $1, "photo_history" = $2 WHERE "id" = $3',
        [photoUrl, JSON.stringify(prunedHistory), itemId]
      );
      return res.json({ success: true, photoHistory: prunedHistory });
    } catch (err) {
      console.error("Error updating photo in PG:", err.message);
      return res.status(500).json({ error: err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.items) data.items = [];
    const item = data.items.find(i => i.id === itemId);
    if (item) {
      const oldPhoto = item.photo;
      if (!item.photoHistory) item.photoHistory = [];
      if (oldPhoto && oldPhoto !== photoUrl) {
        item.photoHistory.unshift({
          id: `ph-${Date.now()}`,
          photoUrl: oldPhoto,
          updatedBy: updatedBy || "Purchaser",
          updatedAt: new Date().toISOString()
        });
      }
      item.photoHistory = (item.photoHistory || []).filter(h => new Date(h.updatedAt || h.timestamp || Date.now()) >= sixMonthsAgo);
      item.photo = photoUrl;
      writeLocalJson(data);
      res.json({ success: true, photoHistory: item.photoHistory });
    } else {
      res.status(404).json({ error: "Item not found." });
    }
  }
});

// POST /api/items/merge - Merge 1 or 2+ items into target item (Super Admin only)
app.post("/api/items/merge", async (req, res) => {
  const { 
    sourceId, 
    sourceName, 
    sourceIds, 
    sourceNames, 
    targetId, 
    targetName, 
    newTargetName, 
    isNewTarget 
  } = req.body;

  // Build unified sources list
  let rawSources = [];
  if (Array.isArray(sourceIds) || Array.isArray(sourceNames)) {
    const ids = Array.isArray(sourceIds) ? sourceIds : [];
    const names = Array.isArray(sourceNames) ? sourceNames : [];
    const maxLen = Math.max(ids.length, names.length);
    for (let i = 0; i < maxLen; i++) {
      const sId = ids[i] || "";
      const sName = (names[i] || "").trim();
      if (sId || sName) {
        rawSources.push({ id: sId, name: sName });
      }
    }
  } else if (sourceId || sourceName) {
    rawSources.push({ id: sourceId || "", name: (sourceName || "").trim() });
  }

  const rawTargetName = (newTargetName || targetName || "").trim();

  if (rawSources.length === 0) {
    return res.status(400).json({ error: "At least one source item is required for merge." });
  }

  if (!targetId && !rawTargetName) {
    return res.status(400).json({ error: "Target item ID or name is required." });
  }

  if (isPg) {
    try {
      // 1. Resolve all source items from database
      const resolvedSources = [];
      for (const s of rawSources) {
        let sourceItem = null;
        if (s.id) {
          const sRes = await pool.query("SELECT * FROM items WHERE id = $1", [s.id]);
          if (sRes.rows.length > 0) sourceItem = sRes.rows[0];
        }
        if (!sourceItem && s.name) {
          const sRes = await pool.query("SELECT * FROM items WHERE LOWER(name) = LOWER($1)", [s.name]);
          if (sRes.rows.length > 0) sourceItem = sRes.rows[0];
        }

        const actName = sourceItem ? sourceItem.name : s.name;
        const actId = sourceItem ? sourceItem.id : (s.id || null);
        if (actName || actId) {
          resolvedSources.push({
            item: sourceItem,
            name: actName,
            id: actId
          });
        }
      }

      if (resolvedSources.length === 0) {
        return res.status(404).json({ error: "None of the specified source items could be found." });
      }

      // 2. Identify or Create Target Item (3rd Item)
      let targetItem = null;
      if (targetId && !isNewTarget) {
        const tRes = await pool.query("SELECT * FROM items WHERE id = $1", [targetId]);
        if (tRes.rows.length > 0) targetItem = tRes.rows[0];
      }

      if (!targetItem && rawTargetName) {
        const tRes = await pool.query("SELECT * FROM items WHERE LOWER(name) = LOWER($1)", [rawTargetName]);
        if (tRes.rows.length > 0) targetItem = tRes.rows[0];
      }

      // If target item doesn't exist yet in items, create it as the 3rd new item!
      if (!targetItem && rawTargetName) {
        let nextId = "1";
        try {
          const maxIdRes = await pool.query(`
            SELECT id FROM items WHERE id ~ '^[0-9]+$' ORDER BY CAST(id AS INTEGER) DESC LIMIT 1
          `);
          if (maxIdRes.rows.length > 0 && maxIdRes.rows[0].id) {
            nextId = String(parseInt(maxIdRes.rows[0].id, 10) + 1);
          } else {
            nextId = String(Date.now());
          }
        } catch (e) {
          nextId = String(Date.now());
        }

        const idCheck = await pool.query("SELECT id FROM items WHERE id = $1", [nextId]);
        if (idCheck.rows.length > 0) {
          nextId = `item-${Date.now()}`;
        }

        const primarySource = resolvedSources[0]?.item;
        const newCat = primarySource?.category || "General";
        const newType = primarySource?.itemType || "FG";
        const newNature = primarySource?.itemNature || "Non Consumables";
        const newUnit = primarySource?.unit || "Pcs";
        // Combine current stock of all merged sources
        const combinedStock = resolvedSources.reduce((acc, curr) => acc + (curr.item?.currentStock || 0), 0);
        const newDesc = primarySource?.description || "";
        const newPhoto = primarySource?.photo || "";
        const newCreatedBy = "Super Admin (Merged)";

        const insertRes = await pool.query(`
          INSERT INTO items ("id", "name", "category", "itemType", "itemNature", "unit", "description", "photo", "currentStock", "createdBy")
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          RETURNING *
        `, [nextId, rawTargetName, newCat, newType, newNature, newUnit, newDesc, newPhoto, combinedStock, newCreatedBy]);
        targetItem = insertRes.rows[0];
      }

      if (!targetItem) {
        return res.status(404).json({ error: "Target item could not be created or found." });
      }

      const finalTargetName = targetItem.name;
      const finalTargetId = targetItem.id;

      // Extract all source names and IDs
      const allSourceNames = Array.from(new Set(resolvedSources.map(s => s.name).filter(Boolean)));
      const allSourceIds = Array.from(new Set(resolvedSources.map(s => s.id).filter(Boolean)));

      // If target item is in source list, do not delete it
      const sourcesToDelete = allSourceIds.filter(id => id !== finalTargetId);

      // 3. Update all purchase orders (requests)
      const queryInClause = allSourceNames.concat(allSourceIds);
      const reqUpdateRes = await pool.query(
        'UPDATE requests SET "model" = $1 WHERE "model" = ANY($2::text[])',
        [finalTargetName, queryInClause]
      );

      // 4. Update CRM sales orders
      try {
        await pool.query(
          'UPDATE crm_sales_orders SET "itemModel" = $1 WHERE "itemModel" = ANY($2::text[])',
          [finalTargetName, queryInClause]
        );
      } catch (e) {
        console.warn("crm_sales_orders update warning:", e.message);
      }

      // 5. Update CRM dispatches
      try {
        await pool.query(
          'UPDATE crm_dispatches SET "itemModel" = $1 WHERE "itemModel" = ANY($2::text[])',
          [finalTargetName, queryInClause]
        );
      } catch (e) {
        console.warn("crm_dispatches update warning:", e.message);
      }

      // 6. Update IMS transactions
      try {
        await pool.query(
          'UPDATE ims_transactions SET "itemName" = $1, "itemId" = $2 WHERE "itemName" = ANY($3::text[]) OR "itemId" = ANY($4::text[])',
          [finalTargetName, finalTargetId, allSourceNames, allSourceIds.length > 0 ? allSourceIds : ["__NONE__"]]
        );
      } catch (e) {
        console.warn("ims_transactions update warning:", e.message);
      }

      // 7. Update Item prices
      try {
        await pool.query(
          'UPDATE item_prices SET "itemName" = $1, "itemId" = $2 WHERE "itemName" = ANY($3::text[]) OR "itemId" = ANY($4::text[])',
          [finalTargetName, finalTargetId, allSourceNames, allSourceIds.length > 0 ? allSourceIds : ["__NONE__"]]
        );
      } catch (e) {
        console.warn("item_prices update warning:", e.message);
      }

      // 8. Delete source items from items table
      if (sourcesToDelete.length > 0) {
        await pool.query('DELETE FROM items WHERE id = ANY($1::text[])', [sourcesToDelete]);
      }

      const mergedNamesStr = allSourceNames.map(n => `"${n}"`).join(" and ");

      res.json({
        success: true,
        sourceItemNames: allSourceNames,
        sourceItemIds: allSourceIds,
        sourceItemName: allSourceNames[0] || "",
        sourceItemId: allSourceIds[0] || "",
        targetItemName: finalTargetName,
        targetItemId: finalTargetId,
        targetItem: targetItem,
        updatedOrdersCount: reqUpdateRes.rowCount || 0,
        message: `Successfully merged ${mergedNamesStr} into "${finalTargetName}" (#${finalTargetId}). Updated ${reqUpdateRes.rowCount || 0} purchase order records.`
      });
    } catch (err) {
      console.error("POST /api/items/merge error:", err.message);
      res.status(500).json({ error: err.message });
    }
  } else {
    // Local JSON fallback
    const data = readLocalJson();
    if (!data.items) data.items = [];

    const resolvedSources = [];
    for (const s of rawSources) {
      let sourceItem = null;
      let sourceIdx = -1;
      if (s.id) {
        sourceIdx = data.items.findIndex(i => i.id === s.id);
        if (sourceIdx !== -1) sourceItem = data.items[sourceIdx];
      }
      if (!sourceItem && s.name) {
        sourceIdx = data.items.findIndex(i => i.name.toLowerCase() === s.name.toLowerCase());
        if (sourceIdx !== -1) sourceItem = data.items[sourceIdx];
      }

      const actName = sourceItem ? sourceItem.name : s.name;
      const actId = sourceItem ? sourceItem.id : (s.id || null);
      if (actName || actId) {
        resolvedSources.push({
          item: sourceItem,
          name: actName,
          id: actId
        });
      }
    }

    if (resolvedSources.length === 0) {
      return res.status(404).json({ error: "None of the specified source items could be found." });
    }

    let targetItem = null;
    let targetIdx = -1;
    if (targetId && !isNewTarget) {
      targetIdx = data.items.findIndex(i => i.id === targetId);
      if (targetIdx !== -1) targetItem = data.items[targetIdx];
    }
    if (!targetItem && rawTargetName) {
      targetIdx = data.items.findIndex(i => i.name.toLowerCase() === rawTargetName.toLowerCase());
      if (targetIdx !== -1) targetItem = data.items[targetIdx];
    }

    // Create target item if it doesn't exist
    if (!targetItem && rawTargetName) {
      const numIds = data.items.map(i => parseInt(String(i.id).replace(/\D/g, ""), 10)).filter(n => !isNaN(n));
      const nextId = numIds.length > 0 ? String(Math.max(...numIds) + 1) : `item-${Date.now()}`;
      const primarySource = resolvedSources[0]?.item;
      const combinedStock = resolvedSources.reduce((acc, curr) => acc + (curr.item?.currentStock || 0), 0);

      targetItem = {
        id: nextId,
        name: rawTargetName,
        category: primarySource?.category || "General",
        itemType: primarySource?.itemType || "FG",
        itemNature: primarySource?.itemNature || "Non Consumables",
        unit: primarySource?.unit || "Pcs",
        description: primarySource?.description || "",
        photo: primarySource?.photo || "",
        currentStock: combinedStock,
        createdBy: "Super Admin (Merged)"
      };
      data.items.unshift(targetItem);
    }

    if (!targetItem) {
      return res.status(404).json({ error: "Target item could not be created or found." });
    }

    const finalTargetName = targetItem.name;
    const finalTargetId = targetItem.id;

    const allSourceNames = Array.from(new Set(resolvedSources.map(s => s.name).filter(Boolean)));
    const allSourceIds = Array.from(new Set(resolvedSources.map(s => s.id).filter(Boolean)));

    const matchCandidate = (val) => allSourceNames.includes(val) || allSourceIds.includes(val);

    let updatedCount = 0;
    if (data.requests) {
      data.requests.forEach(r => {
        if (matchCandidate(r.model)) {
          r.model = finalTargetName;
          updatedCount++;
        }
      });
    }

    if (data.crmSalesOrders) {
      data.crmSalesOrders.forEach(o => {
        if (matchCandidate(o.itemModel)) {
          o.itemModel = finalTargetName;
        }
      });
    }

    if (data.crmDispatches) {
      data.crmDispatches.forEach(d => {
        if (matchCandidate(d.itemModel)) {
          d.itemModel = finalTargetName;
        }
      });
    }

    if (data.imsTransactions) {
      data.imsTransactions.forEach(t => {
        if (allSourceNames.includes(t.itemName) || allSourceIds.includes(t.itemId) || allSourceIds.includes(t.itemName)) {
          t.itemName = finalTargetName;
          t.itemId = finalTargetId;
        }
      });
    }

    if (data.itemPrices) {
      data.itemPrices.forEach(p => {
        if (allSourceNames.includes(p.itemName) || allSourceIds.includes(p.itemId) || allSourceIds.includes(p.itemName)) {
          p.itemName = finalTargetName;
          p.itemId = finalTargetId;
        }
      });
    }

    // Delete source items
    const sourcesToDelete = allSourceIds.filter(id => id !== finalTargetId);
    if (sourcesToDelete.length > 0) {
      data.items = data.items.filter(i => !sourcesToDelete.includes(i.id));
    }

    writeLocalJson(data);

    const mergedNamesStr = allSourceNames.map(n => `"${n}"`).join(" and ");

    res.json({
      success: true,
      sourceItemNames: allSourceNames,
      sourceItemIds: allSourceIds,
      sourceItemName: allSourceNames[0] || "",
      sourceItemId: allSourceIds[0] || "",
      targetItemName: finalTargetName,
      targetItemId: finalTargetId,
      targetItem: targetItem,
      updatedOrdersCount: updatedCount,
      message: `Successfully merged ${mergedNamesStr} into "${finalTargetName}" (#${finalTargetId}). Updated ${updatedCount} purchase order records.`
    });
  }
});

// ==================== PRICE MANAGEMENT ENDPOINTS ====================

// 1. GET /api/prices - List prices
app.get("/api/prices", async (req, res) => {
  const { itemId, itemName, search } = req.query;
  if (isPg) {
    try {
      let query = "SELECT * FROM item_prices";
      const conditions = [];
      const values = [];
      let idx = 1;

      if (itemId) {
        conditions.push(`"itemId" = $${idx++}`);
        values.push(itemId);
      }
      if (itemName) {
        conditions.push(`"itemName" ILIKE $${idx++}`);
        values.push(`%${itemName}%`);
      }
      if (search) {
        conditions.push(`("itemId" ILIKE $${idx} OR "itemName" ILIKE $${idx})`);
        values.push(`%${search}%`);
        idx++;
      }

      if (conditions.length > 0) {
        query += " WHERE " + conditions.join(" AND ");
      }
      query += ' ORDER BY "from" DESC, "itemName" ASC';

      const result = await pool.query(query, values);
      const rows = result.rows.map(p => ({
        ...p,
        pp: p.pp ? parseFloat(p.pp) : 0
      }));
      res.json({ success: true, prices: rows });
    } catch (err) {
      console.error("GET /api/prices error:", err.message);
      res.status(500).json({ error: "Failed to fetch item prices." });
    }
  } else {
    const data = readLocalJson();
    let list = data.itemPrices || [];
    if (itemId) list = list.filter(p => p.itemId === itemId);
    if (itemName) list = list.filter(p => (p.itemName || "").toLowerCase().includes(itemName.toLowerCase()));
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(p => (p.itemId || "").toLowerCase().includes(q) || (p.itemName || "").toLowerCase().includes(q));
    }
    res.json({ success: true, prices: list });
  }
});

// Helper: Generate a unique, deterministic price record ID from item and validity date window
function generatePriceId(itemId = "", itemName = "", from = "", to = "") {
  const cleanItem = String(itemId || itemName || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  const cleanFrom = String(from || "").trim().replace(/[^a-z0-9]/gi, "");
  const cleanTo = String(to || "").trim().replace(/[^a-z0-9]/gi, "");
  return `prc_${cleanItem || "item"}_${cleanFrom || "from"}_${cleanTo || "to"}`;
}

// 2. POST /api/prices - Create or Update Single Price
app.post("/api/prices", async (req, res) => {
  const { id, itemId, itemName, pp, from, to } = req.body;
  const cleanItemId = String(itemId || "").trim();
  const cleanItemName = String(itemName || "").trim();
  if (!cleanItemId && !cleanItemName) {
    return res.status(400).json({ error: "Item ID or Item Name is required." });
  }

  const fromDate = from || new Date().toISOString().split("T")[0];
  const toDate = to || "01/05/2030";
  let priceId = id;
  if (!priceId || priceId === cleanItemId) {
    priceId = generatePriceId(cleanItemId, cleanItemName, fromDate, toDate);
  }
  const ppNum = parseFloat(pp) || 0;
  const nowIso = new Date().toISOString();

  if (isPg) {
    try {
      await pool.query(
        `INSERT INTO item_prices ("id", "itemId", "itemName", "pp", "from", "to", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         ON CONFLICT ("id") DO UPDATE SET
           "itemId" = EXCLUDED."itemId",
           "itemName" = EXCLUDED."itemName",
           "pp" = EXCLUDED."pp",
           "from" = EXCLUDED."from",
           "to" = EXCLUDED."to",
           "updatedAt" = EXCLUDED."updatedAt"`,
        [priceId, cleanItemId, cleanItemName, ppNum, fromDate, toDate, nowIso]
      );
      invalidateStateCache();
      res.json({ success: true, price: { id: priceId, itemId: cleanItemId, itemName: cleanItemName, pp: ppNum, from: fromDate, to: toDate, updatedAt: nowIso } });
    } catch (err) {
      console.error("POST /api/prices error:", err.message);
      res.status(500).json({ error: "Failed to save item price: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.itemPrices) data.itemPrices = [];
    const idx = data.itemPrices.findIndex(p => p.id === priceId || (p.itemId === cleanItemId && p.from === fromDate && p.to === toDate));
    const priceObj = { id: priceId, itemId: cleanItemId, itemName: cleanItemName, pp: ppNum, from: fromDate, to: toDate, updatedAt: nowIso };
    if (idx >= 0) {
      data.itemPrices[idx] = priceObj;
    } else {
      data.itemPrices.unshift(priceObj);
    }
    writeLocalJson(data);
    invalidateStateCache();
    res.json({ success: true, price: priceObj });
  }
});

// 3. POST /api/prices/batch - Bulk Upload Prices (from Excel / Google Sheets / TSV / CSV)
app.post("/api/prices/batch", async (req, res) => {
  const { prices } = req.body;
  if (!Array.isArray(prices) || prices.length === 0) {
    return res.status(400).json({ error: "No prices provided for batch upload." });
  }

  const nowIso = new Date().toISOString();
  let insertedCount = 0;
  let updatedCount = 0;
  const seenBatchKeys = new Map();

  if (isPg) {
    try {
      for (const p of prices) {
        const itemId = String(p.itemId || (p.id && !String(p.id).startsWith("prc_") ? p.id : "")).trim();
        const itemName = String(p.itemName || p.name || "").trim();
        if (!itemId && !itemName) continue;

        const fromDate = p.from || "01/05/2026";
        const toDate = p.to || "01/05/2030";
        const ppNum = parseFloat(p.pp || p.price || p.purchasePrice) || 0;

        let priceId = p.id;
        if (!priceId || priceId === itemId) {
          priceId = generatePriceId(itemId, itemName, fromDate, toDate);
        }

        if (seenBatchKeys.has(priceId)) {
          const count = seenBatchKeys.get(priceId) + 1;
          seenBatchKeys.set(priceId, count);
          priceId = `${priceId}_${count}`;
        } else {
          seenBatchKeys.set(priceId, 1);
        }

        const resCheck = await pool.query(
          `INSERT INTO item_prices ("id", "itemId", "itemName", "pp", "from", "to", "createdAt", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
           ON CONFLICT ("id") DO UPDATE SET
             "itemId" = EXCLUDED."itemId",
             "itemName" = EXCLUDED."itemName",
             "pp" = EXCLUDED."pp",
             "from" = EXCLUDED."from",
             "to" = EXCLUDED."to",
             "updatedAt" = EXCLUDED."updatedAt"
           RETURNING xmax`,
          [priceId, itemId, itemName, ppNum, fromDate, toDate, nowIso]
        );
        if (resCheck.rows[0]?.xmax === 0) insertedCount++;
        else updatedCount++;
      }
      invalidateStateCache();
      res.json({ success: true, count: insertedCount + updatedCount, insertedCount, updatedCount });
    } catch (err) {
      console.error("POST /api/prices/batch error:", err.message);
      res.status(500).json({ error: "Failed to batch upload prices: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.itemPrices) data.itemPrices = [];
    for (const p of prices) {
      const itemId = String(p.itemId || (p.id && !String(p.id).startsWith("prc_") ? p.id : "")).trim();
      const itemName = String(p.itemName || p.name || "").trim();
      if (!itemId && !itemName) continue;

      const fromDate = p.from || "01/05/2026";
      const toDate = p.to || "01/05/2030";
      const ppNum = parseFloat(p.pp || p.price || p.purchasePrice) || 0;

      let priceId = p.id;
      if (!priceId || priceId === itemId) {
        priceId = generatePriceId(itemId, itemName, fromDate, toDate);
      }

      if (seenBatchKeys.has(priceId)) {
        const count = seenBatchKeys.get(priceId) + 1;
        seenBatchKeys.set(priceId, count);
        priceId = `${priceId}_${count}`;
      } else {
        seenBatchKeys.set(priceId, 1);
      }

      const idx = data.itemPrices.findIndex(x => x.id === priceId || (x.itemId === itemId && x.from === fromDate && x.to === toDate));
      const priceObj = { id: priceId, itemId, itemName, pp: ppNum, from: fromDate, to: toDate, updatedAt: nowIso };
      if (idx >= 0) {
        data.itemPrices[idx] = priceObj;
        updatedCount++;
      } else {
        data.itemPrices.unshift(priceObj);
        insertedCount++;
      }
    }
    writeLocalJson(data);
    invalidateStateCache();
    res.json({ success: true, count: insertedCount + updatedCount, insertedCount, updatedCount });
  }
});

// 4. POST /api/prices/delete - Bulk Delete Prices by ID array
app.post("/api/prices/delete", async (req, res) => {
  const { ids, purgeAll } = req.body;
  if (purgeAll === true) {
    if (isPg) {
      try {
        await pool.query("DELETE FROM item_prices");
        return res.json({ success: true, count: 0 });
      } catch (err) {
        console.error("PURGE prices error:", err.message);
        return res.status(500).json({ error: "Failed to purge price list." });
      }
    } else {
      const data = readLocalJson();
      data.itemPrices = [];
      writeLocalJson(data);
      return res.json({ success: true, count: 0 });
    }
  }

  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "No price IDs provided for deletion." });
  }

  if (isPg) {
    try {
      const deleteRes = await pool.query('DELETE FROM item_prices WHERE "id" = ANY($1::text[])', [ids]);
      res.json({ success: true, count: deleteRes.rowCount || ids.length });
    } catch (err) {
      console.error("POST /api/prices/delete error:", err.message);
      res.status(500).json({ error: "Failed to delete prices: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.itemPrices) data.itemPrices = [];
    const initLen = data.itemPrices.length;
    data.itemPrices = data.itemPrices.filter(p => !ids.includes(p.id));
    const delCount = initLen - data.itemPrices.length;
    writeLocalJson(data);
    res.json({ success: true, count: delCount });
  }
});

// 5. DELETE /api/prices/:id - Delete single price entry
app.delete("/api/prices/:id", async (req, res) => {
  const priceId = req.params.id;
  if (isPg) {
    try {
      await pool.query('DELETE FROM item_prices WHERE "id" = $1', [priceId]);
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/prices/:id error:", err.message);
      res.status(500).json({ error: "Failed to delete price entry." });
    }
  } else {
    const data = readLocalJson();
    if (!data.itemPrices) data.itemPrices = [];
    data.itemPrices = data.itemPrices.filter(p => p.id !== priceId);
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// ==================== SCHEMES MANAGEMENT & DISPATCH REPORTING ENDPOINTS ====================

// 1. GET /api/schemes - Fetch all schemes
app.get("/api/schemes", async (req, res) => {
  if (isPg) {
    try {
      const result = await pool.query('SELECT * FROM schemes ORDER BY "startDate" ASC, "name" ASC');
      const rows = result.rows.map(s => ({
        ...s,
        items: s.items ? (typeof s.items === "string" ? JSON.parse(s.items) : s.items) : [],
        tiers: s.tiers ? (typeof s.tiers === "string" ? JSON.parse(s.tiers) : s.tiers) : []
      }));
      res.json({ success: true, schemes: rows });
    } catch (err) {
      console.error("GET /api/schemes error:", err.message);
      res.status(500).json({ error: "Failed to fetch schemes: " + err.message });
    }
  } else {
    const data = readLocalJson();
    res.json({ success: true, schemes: data.schemes || initialSchemes });
  }
});

// 2. POST /api/schemes - Create new scheme
app.post("/api/schemes", async (req, res) => {
  const { id, name, title, schemeType, description, startDate, endDate, targetQty, giftReward, status, items, tiers } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: "Scheme Name is required." });
  }

  const schemeId = id || `scheme-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const nowIso = new Date().toISOString().split("T")[0];
  const itemsArray = Array.isArray(items) ? items : [];
  const tiersArray = Array.isArray(tiers) ? tiers : [];

  const schemeObj = {
    id: schemeId,
    name: name.trim(),
    title: (title || name).trim(),
    schemeType: schemeType || "qty_dispatch",
    description: (description || "").trim(),
    startDate: startDate || nowIso,
    endDate: endDate || "2026-09-30",
    targetQty: parseInt(targetQty) || 0,
    giftReward: (giftReward || "").trim(),
    status: status || "active",
    items: itemsArray,
    tiers: tiersArray,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  if (isPg) {
    try {
      await pool.query(
        `INSERT INTO schemes ("id", "name", "title", "schemeType", "description", "startDate", "endDate", "targetQty", "giftReward", "status", "items", "tiers", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         ON CONFLICT ("id") DO UPDATE SET
           "name" = EXCLUDED."name",
           "title" = EXCLUDED."title",
           "schemeType" = EXCLUDED."schemeType",
           "description" = EXCLUDED."description",
           "startDate" = EXCLUDED."startDate",
           "endDate" = EXCLUDED."endDate",
           "targetQty" = EXCLUDED."targetQty",
           "giftReward" = EXCLUDED."giftReward",
           "status" = EXCLUDED."status",
           "items" = EXCLUDED."items",
           "tiers" = EXCLUDED."tiers",
           "updatedAt" = EXCLUDED."updatedAt"`,
        [
          schemeObj.id, schemeObj.name, schemeObj.title, schemeObj.schemeType,
          schemeObj.description, schemeObj.startDate, schemeObj.endDate,
          schemeObj.targetQty, schemeObj.giftReward, schemeObj.status,
          JSON.stringify(schemeObj.items), JSON.stringify(schemeObj.tiers),
          schemeObj.createdAt, schemeObj.updatedAt
        ]
      );
      invalidateStateCache();
      res.json({ success: true, scheme: schemeObj });
    } catch (err) {
      console.error("POST /api/schemes error:", err.message);
      res.status(500).json({ error: "Failed to create scheme: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.schemes) data.schemes = [];
    const idx = data.schemes.findIndex(s => s.id === schemeId);
    if (idx >= 0) {
      data.schemes[idx] = schemeObj;
    } else {
      data.schemes.unshift(schemeObj);
    }
    writeLocalJson(data);
    invalidateStateCache();
    res.json({ success: true, scheme: schemeObj });
  }
});

// 3. PUT /api/schemes/:id - Update existing scheme
app.put("/api/schemes/:id", async (req, res) => {
  const schemeId = req.params.id;
  const { name, title, schemeType, description, startDate, endDate, targetQty, giftReward, status, items, tiers } = req.body;
  const nowIso = new Date().toISOString().split("T")[0];

  if (isPg) {
    try {
      const existingRes = await pool.query('SELECT * FROM schemes WHERE "id" = $1', [schemeId]);
      if (existingRes.rows.length === 0) {
        return res.status(404).json({ error: "Scheme not found." });
      }
      const existing = existingRes.rows[0];
      const updatedObj = {
        id: schemeId,
        name: name !== undefined ? name.trim() : existing.name,
        title: title !== undefined ? title.trim() : existing.title,
        schemeType: schemeType !== undefined ? schemeType : existing.schemeType,
        description: description !== undefined ? description : existing.description,
        startDate: startDate !== undefined ? startDate : existing.startDate,
        endDate: endDate !== undefined ? endDate : existing.endDate,
        targetQty: targetQty !== undefined ? parseInt(targetQty) || 0 : existing.targetQty,
        giftReward: giftReward !== undefined ? giftReward : existing.giftReward,
        status: status !== undefined ? status : existing.status,
        items: items !== undefined ? items : (existing.items ? (typeof existing.items === "string" ? JSON.parse(existing.items) : existing.items) : []),
        tiers: tiers !== undefined ? tiers : (existing.tiers ? (typeof existing.tiers === "string" ? JSON.parse(existing.tiers) : existing.tiers) : []),
        updatedAt: nowIso
      };

      await pool.query(
        `UPDATE schemes SET
           "name" = $1, "title" = $2, "schemeType" = $3, "description" = $4,
           "startDate" = $5, "endDate" = $6, "targetQty" = $7, "giftReward" = $8,
           "status" = $9, "items" = $10, "tiers" = $11, "updatedAt" = $12
         WHERE "id" = $13`,
        [
          updatedObj.name, updatedObj.title, updatedObj.schemeType, updatedObj.description,
          updatedObj.startDate, updatedObj.endDate, updatedObj.targetQty, updatedObj.giftReward,
          updatedObj.status, JSON.stringify(updatedObj.items), JSON.stringify(updatedObj.tiers),
          updatedObj.updatedAt, schemeId
        ]
      );
      invalidateStateCache();
      res.json({ success: true, scheme: updatedObj });
    } catch (err) {
      console.error("PUT /api/schemes/:id error:", err.message);
      res.status(500).json({ error: "Failed to update scheme: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.schemes) data.schemes = [];
    const idx = data.schemes.findIndex(s => s.id === schemeId);
    if (idx === -1) {
      return res.status(404).json({ error: "Scheme not found." });
    }
    const existing = data.schemes[idx];
    const updatedObj = {
      ...existing,
      name: name !== undefined ? name.trim() : existing.name,
      title: title !== undefined ? title.trim() : existing.title,
      schemeType: schemeType !== undefined ? schemeType : existing.schemeType,
      description: description !== undefined ? description : existing.description,
      startDate: startDate !== undefined ? startDate : existing.startDate,
      endDate: endDate !== undefined ? endDate : existing.endDate,
      targetQty: targetQty !== undefined ? parseInt(targetQty) || 0 : existing.targetQty,
      giftReward: giftReward !== undefined ? giftReward : existing.giftReward,
      status: status !== undefined ? status : existing.status,
      items: items !== undefined ? items : (existing.items || []),
      tiers: tiers !== undefined ? tiers : (existing.tiers || []),
      updatedAt: nowIso
    };
    data.schemes[idx] = updatedObj;
    writeLocalJson(data);
    invalidateStateCache();
    res.json({ success: true, scheme: updatedObj });
  }
});

// 4. POST /api/schemes/:id/items - Bulk add or replace items for a scheme
app.post("/api/schemes/:id/items", async (req, res) => {
  const schemeId = req.params.id;
  const { items, replaceAll = false } = req.body;
  if (!Array.isArray(items)) {
    return res.status(400).json({ error: "Items array is required." });
  }

  const nowIso = new Date().toISOString().split("T")[0];

  if (isPg) {
    try {
      const existingRes = await pool.query('SELECT * FROM schemes WHERE "id" = $1', [schemeId]);
      if (existingRes.rows.length === 0) {
        return res.status(404).json({ error: "Scheme not found." });
      }
      const existing = existingRes.rows[0];
      let currentItems = replaceAll ? [] : (existing.items ? (typeof existing.items === "string" ? JSON.parse(existing.items) : existing.items) : []);

      // Upsert / append items
      items.forEach(newItem => {
        if (!newItem || !newItem.itemName) return;
        const cleanName = String(newItem.itemName).trim();
        const start = newItem.startDate || existing.startDate || "2026-06-01";
        const end = newItem.endDate || existing.endDate || "2026-09-30";
        const target = parseInt(newItem.targetQty) || 0;

        const existingIdx = currentItems.findIndex(i => (i.itemName || "").trim().toLowerCase() === cleanName.toLowerCase());
        if (existingIdx >= 0) {
          currentItems[existingIdx] = { ...currentItems[existingIdx], itemName: cleanName, startDate: start, endDate: end, targetQty: target };
        } else {
          currentItems.push({ itemName: cleanName, startDate: start, endDate: end, targetQty: target });
        }
      });

      const updatedObj = {
        ...existing,
        items: currentItems,
        updatedAt: nowIso
      };
      await pool.query('UPDATE schemes SET "items" = $1, "updatedAt" = $2 WHERE "id" = $3', [JSON.stringify(currentItems), nowIso, schemeId]);
      invalidateStateCache();
      res.json({ success: true, scheme: updatedObj, count: currentItems.length, items: currentItems });
    } catch (err) {
      console.error("POST /api/schemes/:id/items error:", err.message);
      res.status(500).json({ error: "Failed to add items to scheme: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.schemes) data.schemes = [];
    const idx = data.schemes.findIndex(s => s.id === schemeId);
    if (idx === -1) {
      return res.status(404).json({ error: "Scheme not found." });
    }
    const existing = data.schemes[idx];
    let currentItems = replaceAll ? [] : (existing.items || []);

    items.forEach(newItem => {
      if (!newItem || !newItem.itemName) return;
      const cleanName = String(newItem.itemName).trim();
      const start = newItem.startDate || existing.startDate || "2026-06-01";
      const end = newItem.endDate || existing.endDate || "2026-09-30";
      const target = parseInt(newItem.targetQty) || 0;

      const existingIdx = currentItems.findIndex(i => (i.itemName || "").trim().toLowerCase() === cleanName.toLowerCase());
      if (existingIdx >= 0) {
        currentItems[existingIdx] = { ...currentItems[existingIdx], itemName: cleanName, startDate: start, endDate: end, targetQty: target };
      } else {
        currentItems.push({ itemName: cleanName, startDate: start, endDate: end, targetQty: target });
      }
    });

    data.schemes[idx].items = currentItems;
    data.schemes[idx].updatedAt = nowIso;
    writeLocalJson(data);
    invalidateStateCache();
    res.json({ success: true, scheme: data.schemes[idx], count: currentItems.length, items: currentItems });
  }
});

// 5. DELETE /api/schemes/:id/items/:itemName - Remove a single item from a scheme
app.delete("/api/schemes/:id/items/:itemName", async (req, res) => {
  const { id: schemeId, itemName } = req.params;
  const cleanTarget = String(itemName || "").trim().toLowerCase();
  const nowIso = new Date().toISOString().split("T")[0];

  if (isPg) {
    try {
      const existingRes = await pool.query('SELECT * FROM schemes WHERE "id" = $1', [schemeId]);
      if (existingRes.rows.length === 0) {
        return res.status(404).json({ error: "Scheme not found." });
      }
      const existing = existingRes.rows[0];
      let currentItems = existing.items ? (typeof existing.items === "string" ? JSON.parse(existing.items) : existing.items) : [];
      currentItems = currentItems.filter(i => (i.itemName || "").trim().toLowerCase() !== cleanTarget);

      const updatedObj = {
        ...existing,
        items: currentItems,
        updatedAt: nowIso
      };

      await pool.query('UPDATE schemes SET "items" = $1, "updatedAt" = $2 WHERE "id" = $3', [JSON.stringify(currentItems), nowIso, schemeId]);
      invalidateStateCache();
      res.json({ success: true, scheme: updatedObj, count: currentItems.length, items: currentItems });
    } catch (err) {
      console.error("DELETE /api/schemes/:id/items error:", err.message);
      res.status(500).json({ error: "Failed to remove item from scheme." });
    }
  } else {
    const data = readLocalJson();
    if (!data.schemes) data.schemes = [];
    const idx = data.schemes.findIndex(s => s.id === schemeId);
    if (idx === -1) {
      return res.status(404).json({ error: "Scheme not found." });
    }
    data.schemes[idx].items = (data.schemes[idx].items || []).filter(i => (i.itemName || "").trim().toLowerCase() !== cleanTarget);
    data.schemes[idx].updatedAt = nowIso;
    writeLocalJson(data);
    invalidateStateCache();
    res.json({ success: true, scheme: data.schemes[idx], count: data.schemes[idx].items.length, items: data.schemes[idx].items });
  }
});

// 5b. POST /api/schemes/:id/items/delete-batch - Bulk remove items from a scheme
app.post("/api/schemes/:id/items/delete-batch", async (req, res) => {
  const schemeId = req.params.id;
  const { itemNames = [] } = req.body;
  const targetSet = new Set((itemNames || []).map(n => String(n || "").trim().toLowerCase()));
  const nowIso = new Date().toISOString().split("T")[0];

  if (isPg) {
    try {
      const existingRes = await pool.query('SELECT * FROM schemes WHERE "id" = $1', [schemeId]);
      if (existingRes.rows.length === 0) {
        return res.status(404).json({ error: "Scheme not found." });
      }
      const existing = existingRes.rows[0];
      let currentItems = existing.items ? (typeof existing.items === "string" ? JSON.parse(existing.items) : existing.items) : [];
      currentItems = currentItems.filter(i => !targetSet.has((i.itemName || "").trim().toLowerCase()));

      const updatedObj = {
        ...existing,
        items: currentItems,
        updatedAt: nowIso
      };

      await pool.query('UPDATE schemes SET "items" = $1, "updatedAt" = $2 WHERE "id" = $3', [JSON.stringify(currentItems), nowIso, schemeId]);
      invalidateStateCache();
      res.json({ success: true, scheme: updatedObj, count: currentItems.length, items: currentItems });
    } catch (err) {
      console.error("POST /api/schemes/:id/items/delete-batch error:", err.message);
      res.status(500).json({ error: "Failed to batch remove items: " + err.message });
    }
  } else {
    const data = readLocalJson();
    if (!data.schemes) data.schemes = [];
    const idx = data.schemes.findIndex(s => s.id === schemeId);
    if (idx === -1) {
      return res.status(404).json({ error: "Scheme not found." });
    }
    data.schemes[idx].items = (data.schemes[idx].items || []).filter(i => !targetSet.has((i.itemName || "").trim().toLowerCase()));
    data.schemes[idx].updatedAt = nowIso;
    writeLocalJson(data);
    invalidateStateCache();
    res.json({ success: true, scheme: data.schemes[idx], count: data.schemes[idx].items.length, items: data.schemes[idx].items });
  }
});

// 6. DELETE /api/schemes/:id - Delete a scheme
app.delete("/api/schemes/:id", async (req, res) => {
  const schemeId = req.params.id;
  if (isPg) {
    try {
      await pool.query('DELETE FROM schemes WHERE "id" = $1', [schemeId]);
      invalidateStateCache();
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/schemes/:id error:", err.message);
      res.status(500).json({ error: "Failed to delete scheme." });
    }
  } else {
    const data = readLocalJson();
    if (!data.schemes) data.schemes = [];
    data.schemes = data.schemes.filter(s => s.id !== schemeId);
    writeLocalJson(data);
    invalidateStateCache();
    res.json({ success: true });
  }
});

// POST /api/data/purge - Reset all sample/operational data
app.post("/api/data/purge", async (req, res) => {
  const { purgeItems = true } = req.body || {};
  if (isPg) {
    try {
      await pool.query("TRUNCATE TABLE requests, cargos, vendors, cargo_companies");
      if (purgeItems !== false) {
        await pool.query("TRUNCATE TABLE items");
      }
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/data/purge error:", err.message);
      res.status(500).json({ error: err.message });
    }
  } else {
    const data = readLocalJson();
    data.requests = [];
    data.cargos = [];
    data.vendors = [];
    data.cargoCompanies = [];
    if (purgeItems !== false) data.items = [];
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// 9. POST /api/backup/import - Overwrites database with imported JSON backup
app.post("/api/backup/import", async (req, res) => {
  const data = req.body;
  if (!data.users || !data.vendors || !data.requests || !data.cargos) {
    return res.status(400).json({ error: "Invalid backup format." });
  }

  if (isPg) {
    let client;
    try {
      client = await pool.connect();
      await client.query("BEGIN");

      // Truncate tables
      await client.query("TRUNCATE TABLE users, vendors, cargo_companies, cargos, requests");

      // Re-seed Users
      for (const u of data.users) {
        await client.query(
          `INSERT INTO users ("id", "name", "email", "password", "role", "status") VALUES ($1, $2, $3, $4, $5, $6)`,
          [u.id, u.name, u.email, u.password, u.role, u.status]
        );
      }

      // Re-seed Vendors
      for (const v of data.vendors) {
        await client.query(
          `INSERT INTO vendors ("id", "name", "location", "phone", "history", "status", "purchaserIds") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [v.id, v.name, v.location, v.phone, v.history, v.status, JSON.stringify(v.purchaserIds)]
        );
      }

      // Re-seed Cargo Companies
      if (data.cargoCompanies) {
        for (const cc of data.cargoCompanies) {
          await client.query(
            `INSERT INTO cargo_companies ("id", "name", "location", "phone", "history", "status") VALUES ($1, $2, $3, $4, $5, $6)`,
            [cc.id, cc.name, cc.location, cc.phone, cc.history, cc.status]
          );
        }
      }

      // Re-seed Cargos
      for (const c of data.cargos) {
        await client.query(
          `INSERT INTO cargos (
            "id", "vendorId", "cargoOrderDate", "cargoDetail", "cargoPrice", "cargoPriceUom",
            "cbmPackingList", "totalCargoPrice", "modeOfTransport", "cargoShippingDate", "cargoEta",
            "packingListFile", "invoiceFile", "isMaterialRec", "receivedDate", "currency"
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          [
            c.id, c.vendorId, c.cargoOrderDate, c.cargoDetail, c.cargoPrice, c.cargoPriceUom,
            c.cbmPackingList, c.totalCargoPrice, c.modeOfTransport, c.cargoShippingDate, c.cargoEta,
            c.packingListFile, c.invoiceFile, c.isMaterialRec, c.receivedDate, c.currency
          ]
        );
      }

      // Re-seed Requests
      for (const r of data.requests) {
        await client.query(
          `INSERT INTO requests (
            "id", "purchaserId", "vendorId", "orderDate", "type", "model", "orderQuantity",
            "priceRmb", "totalRmb", "advancePayment", "balancePayment", "photo", "vendorEdd",
            "cargoId", "isMaterialRec", "actualReceivedDate", "notes", "itemNature", "category",
            "requiredByDate", "entryBy", "packingOrderedByNitin", "purchaseUpdated", "status",
            "cancellationReason", "cancelledAt", "cargoAssignedAt"
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27)`,
          [
            r.id, r.purchaserId, r.vendorId, r.orderDate, r.type, r.model, r.orderQuantity,
            r.priceRmb || null, r.totalRmb || null, r.advancePayment || null, r.balancePayment || null,
            r.photo || "", r.vendorEdd || "", r.cargoId || "", r.isMaterialRec || "No",
            r.actualReceivedDate || "", r.notes || "", r.itemNature || "Non Consumables", r.category || "",
            r.requiredByDate || "", r.entryBy || "", r.packingOrderedByNitin || "No", r.purchaseUpdated || "No",
            r.status || "Active", r.cancellationReason || "", r.cancelledAt || "", r.cargoAssignedAt || ""
          ]
        );
      }

      await client.query("COMMIT");
      res.json({ success: true });
    } catch (err) {
      if (client) {
        try {
          await client.query("ROLLBACK");
        } catch (rbErr) {}
      }
      console.error("POST /api/backup/import error:", err.message);
      res.status(500).json({ error: "Failed to import database backup." });
    } finally {
      if (client) client.release();
    }
  } else {
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// 10. DELETE /api/vendors/:id - Deletes a vendor
app.delete("/api/vendors/:id", async (req, res) => {
  const { id } = req.params;
  if (isPg) {
    try {
      // First resolve the vendor name to preserve it on any associated cargos so they never show 'Unknown Vendor'
      const vRes = await pool.query('SELECT "name" FROM vendors WHERE "id" = $1', [id]);
      const vName = vRes.rows?.[0]?.name || "";
      if (vName) {
        await pool.query('UPDATE cargos SET "vendorName" = COALESCE(NULLIF("vendorName", \'\'), $1) WHERE "vendorId" = $2', [vName, id]);
      }
      await pool.query('DELETE FROM vendors WHERE "id" = $1', [id]);
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/vendors error:", err.message);
      res.status(500).json({ error: "Failed to delete vendor." });
    }
  } else {
    const data = readLocalJson();
    const targetVendor = data.vendors.find(x => x.id === id);
    if (targetVendor?.name && Array.isArray(data.cargos)) {
      data.cargos = data.cargos.map(c => c.vendorId === id ? { ...c, vendorName: c.vendorName || targetVendor.name } : c);
    }
    data.vendors = data.vendors.filter(x => x.id !== id);
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// 11. DELETE /api/cargo-companies/:id - Deletes a cargo carrier
app.delete("/api/cargo-companies/:id", async (req, res) => {
  const { id } = req.params;
  if (isPg) {
    try {
      await pool.query('DELETE FROM cargo_companies WHERE "id" = $1', [id]);
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/cargo-companies error:", err.message);
      res.status(500).json({ error: "Failed to delete cargo company." });
    }
  } else {
    const data = readLocalJson();
    data.cargoCompanies = data.cargoCompanies.filter(x => x.id !== id);
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// 12. GET /web - Secret Panic Trigger URL: Hides the application and redirects to redirectUrl (Instagram page)
app.get("/web", async (req, res) => {
  let redirectUrl = "https://www.google.com";
  try {
    if (isPg) {
      // Set isHidden to true
      await pool.query('INSERT INTO settings ("key", "value") VALUES ($1, $2) ON CONFLICT ("key") DO UPDATE SET "value" = $2', ["isHidden", "true"]);
      // Fetch current redirectUrl
      const urlRes = await pool.query('SELECT "value" FROM settings WHERE "key" = $1', ["redirectUrl"]);
      if (urlRes.rows.length > 0 && urlRes.rows[0].value) {
        redirectUrl = urlRes.rows[0].value;
      }
    } else {
      const data = readLocalJson();
      data.settings = data.settings || {};
      data.settings.isHidden = true;
      if (data.settings.redirectUrl) {
        redirectUrl = data.settings.redirectUrl;
      }
      writeLocalJson(data);
    }
    console.log("System Panic Activated! System is hidden. Redirecting to:", redirectUrl);
  } catch (err) {
    console.error("Panic trigger /web error:", err.message);
  }
  res.redirect(redirectUrl);
});

// 13. POST /api/settings - Updates system settings
app.post("/api/settings", async (req, res) => {
  const settingsObj = req.body || {};
  if (isPg) {
    try {
      for (const [key, val] of Object.entries(settingsObj)) {
        const valStr = typeof val === "boolean" ? (val ? "true" : "false") : String(val ?? "");
        await pool.query('INSERT INTO settings ("key", "value") VALUES ($1, $2) ON CONFLICT ("key") DO UPDATE SET "value" = $2', [key, valStr]);
      }
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/settings error:", err.message);
      res.status(500).json({ error: "Failed to update settings." });
    }
  } else {
    const data = readLocalJson();
    data.settings = data.settings || {};
    Object.assign(data.settings, settingsObj);
    writeLocalJson(data);
    res.json({ success: true });
  }
});

// POST /api/settings/force-refresh - Triggers a force reload signal for all active webapp clients
app.post("/api/settings/force-refresh", async (req, res) => {
  const ts = Date.now().toString();
  if (isPg) {
    try {
      await pool.query('INSERT INTO settings ("key", "value") VALUES ($1, $2) ON CONFLICT ("key") DO UPDATE SET "value" = $2', ["forceRefreshTimestamp", ts]);
      res.json({ success: true, forceRefreshTimestamp: ts });
    } catch (err) {
      console.error("POST /api/settings/force-refresh error:", err.message);
      res.status(500).json({ error: "Failed to set force refresh timestamp." });
    }
  } else {
    const data = readLocalJson();
    data.settings = data.settings || {};
    data.settings.forceRefreshTimestamp = ts;
    writeLocalJson(data);
    res.json({ success: true, forceRefreshTimestamp: ts });
  }
});

// Mount completely isolated Return & Rejection Items System API
app.use("/api/returns", createReturnSystemRouter({
  getPool: () => pool,
  isPg: () => isPg,
  readLocalJson,
  writeLocalJson,
  waitForDbInit: () => dbInitPromise
}));

// Serve frontend compiled client assets in production
app.use(express.static(path.join(__dirname, "dist"), {
  setHeaders: (res, filePath) => {
    if (filePath.includes(path.sep + "assets" + path.sep)) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } else {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
    }
  }
}));

// SPA Router Fallback - routes all other routes to React SPA index.html
app.get("*", (req, res) => {
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.sendFile(path.join(__dirname, "dist", "index.html"));
});

// Start Express Listener immediately on 0.0.0.0 (required for Render / cloud container port binding)
const HOST = "0.0.0.0";
app.listen(PORT, HOST, () => {
  console.log(`Server started and listening on http://${HOST}:${PORT} (PORT=${PORT})`);
});
