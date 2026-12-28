/* global process, Buffer */
import express from "express";
import crypto from "crypto";

const RETURN_TOKEN_SECRET =
  process.env.RETURN_SYSTEM_SECRET ||
  crypto
    .createHash("sha256")
    .update((process.env.DATABASE_URL || "makpower-local-dev") + "::return-system-v1")
    .digest("hex");

const RETURN_ENC_KEY = crypto.createHash("sha256").update(RETURN_TOKEN_SECRET + "::enc").digest();

function encryptSecret(plain) {
  if (!plain) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", RETURN_ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decryptSecret(enc) {
  if (!enc || !String(enc).includes(":")) return "";
  try {
    const [ivHex, tagHex, dataHex] = String(enc).split(":");
    if (!ivHex || !tagHex || !dataHex) return "";
    const decipher = crypto.createDecipheriv("aes-256-gcm", RETURN_ENC_KEY, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

function hashPassword(password, salt = null) {
  const actualSalt = salt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), actualSalt, 64).toString("hex");
  return `${actualSalt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !String(storedHash).includes(":")) return false;
  const [salt, keyHex] = String(storedHash).split(":");
  if (!salt || !keyHex) return false;
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derivedBuf.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, keyBuf);
}

function signToken(payload) {
  const data = Buffer.from(JSON.stringify({ ...payload, iat: Date.now() })).toString("base64url");
  const sig = crypto.createHmac("sha256", RETURN_TOKEN_SECRET).update(data).digest("base64url");
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [data, sig] = token.split(".");
  if (!data || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", RETURN_TOKEN_SECRET).update(data).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function getIstDateTimeParts(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  const validDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(validDate);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(validDate);
  return {
    date,
    time,
    iso: validDate.toISOString()
  };
}

function cleanReturnItemCategory(category, itemName = "") {
  const itemStr = itemName && typeof itemName === "string" ? itemName.trim() : "";
  const itemLower = itemStr.toLowerCase();
  if (itemLower.includes("pouch")) return "Pouch Battery";
  if (!category || typeof category !== "string") return "";
  let str = category.trim();
  str = str.replace(/^((ZZ|Z|S)[\s\-_]+)+/gi, "");
  str = str.replace(/([\s\-_]+(ZZ|Z|S))+$/gi, "");
  str = str.replace(/\b(ZZ|Z|S)\b[\s\-_]*/gi, " ");
  str = str.replace(/\s+/g, " ").trim();
  if (!str) return "";
  const lower = str.toLowerCase();
  if (lower === "pouch" || lower.includes("pouch") || lower.includes("pouch battery") || lower.includes("pouch batteries")) {
    return "Pouch Battery";
  }
  if (!lower.includes("pouch") && (lower === "polymer" || lower.includes("polymer") || lower.includes("li-poly") || lower.includes("lithium poly") || lower.includes("poly battery") || lower === "polymers" || lower.startsWith("poly "))) {
    return "Polymer";
  }
  if (lower === "data cable" || lower.includes("data cable") || lower.includes("datacable") || lower.includes("data-cable") || lower.includes("data_cable") || lower === "cables" || lower === "cable" || lower.includes("usb cable") || lower.includes("charging cable") || lower.includes("type-c cable") || lower.includes("braided cable")) {
    return "Data Cable";
  }
  return str;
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

function parseNumericOwQty(rawOwQty, rawLegacyOw) {
  const target = rawOwQty !== undefined && rawOwQty !== null && rawOwQty !== "" ? rawOwQty : rawLegacyOw;
  if (target === undefined || target === null || target === "") return 0;
  const str = String(target).trim().toLowerCase();
  if (str === "yes" || str === "no" || str === "true" || str === "false") return 0;
  const n = Number(str);
  return Number.isFinite(n) ? n : NaN;
}

function formatAliasDisplayName(aliasName, canonicalName) {
  const cleanCanonical = String(canonicalName || "").trim();
  const cleanAlias = extractAliasPart(aliasName, cleanCanonical);
  if (!cleanAlias) return cleanCanonical;
  if (!cleanCanonical) return cleanAlias;
  return `${cleanAlias}/${cleanCanonical}`;
}

function normalizeCustomItem(it) {
  if (!it) return null;
  return {
    id: String(it.id),
    name: String(it.name || "").trim(),
    category: String(it.category || "").trim() || "General",
    unit: String(it.unit || "Pcs").trim(),
    status: it.status || "pending",
    mergedIntoItemName: it.mergedIntoItemName || "",
    mergedIntoCategory: it.mergedIntoCategory || "",
    createdById: it.createdById || "",
    createdByName: it.createdByName || "",
    createdAt: it.createdAt || "",
    mergedById: it.mergedById || "",
    mergedByName: it.mergedByName || "",
    mergedAt: it.mergedAt || ""
  };
}

function isFinishedGoodItem(it) {
  if (!it) return false;
  const t = String(it.itemType || it.type || "").trim().toUpperCase();
  return t === "FG" || t.includes("FG") || t.includes("FINISHED");
}

function normalizeFgCategoryValue(rawCat, itemName = "") {
  const cleaned = cleanReturnItemCategory(rawCat || "", itemName);
  const upper = cleaned.toUpperCase();
  if (!cleaned || upper === "GENERAL" || upper === "UNSPECIFIED" || upper === "RM" || upper === "RAW") {
    return "";
  }
  return cleaned;
}

export function getDefaultReturnUsers() {
  const now = new Date().toISOString();
  return [
    {
      id: "ret-u-return",
      username: "return_dept",
      email: "return@makpowerindia.com",
      name: "Arvind",
      department: "return_dept",
      designation: "Return Department",
      phone: "",
      passwordHash: hashPassword("Return@2026"),
      passwordEnc: encryptSecret("Return@2026"),
      status: "active",
      createdAt: now,
      updatedAt: now
    },
    {
      id: "ret-u-rejection",
      username: "rejection_dept",
      email: "rejection@makpowerindia.com",
      name: "Rejection Store / Department",
      department: "rejection_dept",
      designation: "Rejection Department",
      phone: "",
      passwordHash: hashPassword("Rejection@2026"),
      passwordEnc: encryptSecret("Rejection@2026"),
      status: "active",
      createdAt: now,
      updatedAt: now
    }
  ];
}

export function ensureLocalReturnData(data) {
  let changed = false;
  if (!Array.isArray(data.returnUsers) || data.returnUsers.length === 0) {
    data.returnUsers = getDefaultReturnUsers();
    changed = true;
  } else {
    for (const defUser of getDefaultReturnUsers()) {
      const existing = data.returnUsers.find(u => u.id === defUser.id || u.department === defUser.department);
      if (!existing) {
        data.returnUsers.push(defUser);
        changed = true;
      } else {
        if (existing.id === "ret-u-return" && existing.name === "Return Department") {
          existing.name = defUser.name;
          changed = true;
        }
        if (!existing.email) { existing.email = defUser.email; changed = true; }
        if (!existing.designation) { existing.designation = defUser.designation; changed = true; }
        if (!existing.passwordEnc && existing.id === defUser.id) { existing.passwordEnc = defUser.passwordEnc; changed = true; }
      }
    }
  }
  if (!Array.isArray(data.returnBatches)) {
    data.returnBatches = [];
    changed = true;
  } else {
    let maxSerial = data.returnBatches.reduce((m, b) => Math.max(m, Number(b.serialNo) || 0), 0);
    for (const b of data.returnBatches) {
      if (!b.serialNo || !Number.isFinite(Number(b.serialNo))) {
        maxSerial += 1;
        b.serialNo = maxSerial;
        changed = true;
      }
      const expectedRef = String(b.serialNo).padStart(2, "0");
      if (b.backendRefNo !== expectedRef) {
        b.backendRefNo = expectedRef;
        changed = true;
      }
      if (!b.generatedDate || !b.generatedTime) {
        const gen = getIstDateTimeParts(b.createdAt || Date.now());
        if (!b.generatedDate) { b.generatedDate = gen.date; changed = true; }
        if (!b.generatedTime) { b.generatedTime = gen.time; changed = true; }
      }
      if (b.updatedAt && b.createdAt && b.updatedAt !== b.createdAt && (!b.editDate || !b.editTime)) {
        const ed = getIstDateTimeParts(b.updatedAt);
        if (!b.editDate) { b.editDate = ed.date; changed = true; }
        if (!b.editTime) { b.editTime = ed.time; changed = true; }
      }
    }
  }
  if (!Array.isArray(data.returnBatchItems)) {
    data.returnBatchItems = [];
    changed = true;
  }
  if (!Array.isArray(data.returnNotifications)) {
    data.returnNotifications = [];
    changed = true;
  }
  if (!Array.isArray(data.returnCustomParties)) {
    data.returnCustomParties = [];
    changed = true;
  }
  if (!Array.isArray(data.returnCustomItems)) {
    data.returnCustomItems = [];
    changed = true;
  }
  if (!Array.isArray(data.returnItemAliases)) {
    data.returnItemAliases = [];
    changed = true;
  }
  for (const it of data.returnBatchItems) {
    if (it.aliasName === undefined) {
      it.aliasName = "";
      changed = true;
    }
    if (!it.displayItemName) {
      it.displayItemName = it.aliasName ? formatAliasDisplayName(it.aliasName, it.itemName) : it.itemName;
      changed = true;
    }
    if (it.qtyReceived === undefined) {
      it.qtyReceived = Number(it.qty) || 0;
      changed = true;
    }
    if (it.customerQty === undefined) {
      it.customerQty = null;
      changed = true;
    }
    if (it.owQty === undefined) {
      const parsedOw = parseNumericOwQty(it.owQty, it.ow);
      it.owQty = Number.isFinite(parsedOw) && parsedOw >= 0 ? parsedOw : 0;
      changed = true;
    }
    if (it.rplcQty === undefined) {
      it.rplcQty = Math.max(0, (Number(it.qtyReceived ?? it.qty) || 0) - (Number(it.owQty) || 0));
      changed = true;
    }
    if (it.ow === undefined || it.ow === "No" || it.ow === "Yes") {
      it.ow = String(it.owQty || 0);
      changed = true;
    }
  }
  return changed;
}

const pgSetupPromises = new WeakMap();

export async function setupReturnSystemPg(pool) {
  if (!pool) return;
  if (pgSetupPromises.has(pool)) {
    return pgSetupPromises.get(pool);
  }
  const runSetup = (async () => {
    try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS return_users (
        "id" TEXT PRIMARY KEY,
        "username" TEXT UNIQUE NOT NULL,
        "email" TEXT,
        "name" TEXT NOT NULL,
        "department" TEXT NOT NULL,
        "designation" TEXT,
        "phone" TEXT,
        "passwordHash" TEXT NOT NULL,
        "passwordEnc" TEXT,
        "status" TEXT DEFAULT 'active',
        "createdAt" TEXT,
        "updatedAt" TEXT
      );
      ALTER TABLE return_users ADD COLUMN IF NOT EXISTS "email" TEXT;
      ALTER TABLE return_users ADD COLUMN IF NOT EXISTS "designation" TEXT;
      ALTER TABLE return_users ADD COLUMN IF NOT EXISTS "phone" TEXT;
      ALTER TABLE return_users ADD COLUMN IF NOT EXISTS "passwordEnc" TEXT;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS return_batches (
        "id" TEXT PRIMARY KEY,
        "serialNo" SERIAL,
        "backendRefNo" TEXT,
        "partyName" TEXT NOT NULL,
        "replacementNo" TEXT NOT NULL,
        "parcelQty" NUMERIC NOT NULL DEFAULT 1,
        "receiveDate" TEXT NOT NULL,
        "openDate" TEXT,
        "openTime" TEXT,
        "status" TEXT NOT NULL DEFAULT 'draft',
        "createdById" TEXT,
        "createdByName" TEXT,
        "createdAt" TEXT,
        "generatedDate" TEXT,
        "generatedTime" TEXT,
        "updatedAt" TEXT,
        "editDate" TEXT,
        "editTime" TEXT,
        "editedAt" TEXT,
        "editedById" TEXT,
        "editedByName" TEXT,
        "submittedAt" TEXT,
        "submittedById" TEXT,
        "submittedByName" TEXT,
        "takenInAt" TEXT,
        "takenInById" TEXT,
        "takenInByName" TEXT,
        "storeRemarks" TEXT,
        "storeEditLog" TEXT
      );
      ALTER TABLE return_batches ADD COLUMN IF NOT EXISTS "serialNo" SERIAL;
      ALTER TABLE return_batches ADD COLUMN IF NOT EXISTS "backendRefNo" TEXT;
      ALTER TABLE return_batches ADD COLUMN IF NOT EXISTS "generatedDate" TEXT;
      ALTER TABLE return_batches ADD COLUMN IF NOT EXISTS "generatedTime" TEXT;
      ALTER TABLE return_batches ADD COLUMN IF NOT EXISTS "editDate" TEXT;
      ALTER TABLE return_batches ADD COLUMN IF NOT EXISTS "editTime" TEXT;
      ALTER TABLE return_batches ADD COLUMN IF NOT EXISTS "editedAt" TEXT;
      ALTER TABLE return_batches ADD COLUMN IF NOT EXISTS "editedById" TEXT;
      ALTER TABLE return_batches ADD COLUMN IF NOT EXISTS "editedByName" TEXT;
      ALTER TABLE return_batches ADD COLUMN IF NOT EXISTS "storeEditLog" TEXT;
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS return_notifications (
        "id" TEXT PRIMARY KEY,
        "batchId" TEXT,
        "replacementNo" TEXT,
        "partyName" TEXT,
        "type" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "description" TEXT NOT NULL,
        "actorId" TEXT,
        "actorName" TEXT,
        "targetDepartment" TEXT DEFAULT 'return_dept',
        "changesJson" TEXT,
        "isRead" BOOLEAN DEFAULT FALSE,
        "createdAt" TEXT,
        "createdDate" TEXT,
        "createdTime" TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_return_notifications_created ON return_notifications("createdAt" DESC);
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS return_batch_items (
        "id" TEXT PRIMARY KEY,
        "batchId" TEXT NOT NULL REFERENCES return_batches("id") ON DELETE CASCADE,
        "itemName" TEXT NOT NULL,
        "aliasName" TEXT DEFAULT '',
        "displayItemName" TEXT,
        "category" TEXT NOT NULL,
        "customerQty" NUMERIC,
        "qtyReceived" NUMERIC,
        "qty" NUMERIC NOT NULL,
        "owQty" NUMERIC DEFAULT 0,
        "rplcQty" NUMERIC,
        "ow" TEXT DEFAULT '0',
        "condition" TEXT DEFAULT '',
        "remarks" TEXT,
        "sortOrder" INTEGER,
        "addedById" TEXT,
        "addedByName" TEXT,
        "addedAt" TEXT,
        "updatedAt" TEXT
      );
      ALTER TABLE return_batch_items ADD COLUMN IF NOT EXISTS "aliasName" TEXT DEFAULT '';
      ALTER TABLE return_batch_items ADD COLUMN IF NOT EXISTS "displayItemName" TEXT;
      ALTER TABLE return_batch_items ADD COLUMN IF NOT EXISTS "customerQty" NUMERIC;
      ALTER TABLE return_batch_items ADD COLUMN IF NOT EXISTS "qtyReceived" NUMERIC;
      ALTER TABLE return_batch_items ADD COLUMN IF NOT EXISTS "owQty" NUMERIC DEFAULT 0;
      ALTER TABLE return_batch_items ADD COLUMN IF NOT EXISTS "rplcQty" NUMERIC;
      ALTER TABLE return_batch_items ADD COLUMN IF NOT EXISTS "ow" TEXT DEFAULT '0';
      ALTER TABLE return_batch_items ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER;
      ALTER TABLE return_batch_items ALTER COLUMN "condition" DROP NOT NULL;
      ALTER TABLE return_batch_items ALTER COLUMN "condition" SET DEFAULT '';
    `);

    await pool.query(`
      UPDATE return_batch_items
      SET "qtyReceived" = "qty"
      WHERE "qtyReceived" IS NULL;
    `).catch(() => {});

    await pool.query(`
      UPDATE return_batch_items
      SET "owQty" = CASE
        WHEN TRIM(COALESCE("ow", '')) ~ '^[0-9]+(\\.[0-9]+)?$' THEN TRIM("ow")::numeric
        ELSE 0
      END
      WHERE "owQty" IS NULL;
    `).catch(() => {});

    await pool.query(`
      UPDATE return_batch_items
      SET "rplcQty" = GREATEST(0, COALESCE("qtyReceived", "qty", 0) - COALESCE("owQty", 0))
      WHERE "rplcQty" IS NULL;
    `).catch(() => {});

    await pool.query(`
      UPDATE return_batch_items
      SET "displayItemName" = CASE
        WHEN COALESCE(TRIM("aliasName"), '') <> '' THEN TRIM("aliasName") || '/' || "itemName"
        ELSE "itemName"
      END
      WHERE "displayItemName" IS NULL OR TRIM("displayItemName") = '';
    `).catch(() => {});

    await pool.query(`
      CREATE TABLE IF NOT EXISTS return_custom_parties (
        "id" TEXT PRIMARY KEY,
        "name" TEXT NOT NULL,
        "city" TEXT DEFAULT '',
        "state" TEXT DEFAULT '',
        "phone" TEXT DEFAULT '',
        "status" TEXT NOT NULL DEFAULT 'pending',
        "mergedIntoPartyName" TEXT DEFAULT '',
        "createdById" TEXT,
        "createdByName" TEXT,
        "createdAt" TEXT,
        "mergedById" TEXT,
        "mergedByName" TEXT,
        "mergedAt" TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_return_custom_parties_status ON return_custom_parties("status");
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS return_custom_items (
        "id" TEXT PRIMARY KEY,
        "name" TEXT NOT NULL,
        "category" TEXT DEFAULT '',
        "unit" TEXT DEFAULT 'Pcs',
        "status" TEXT NOT NULL DEFAULT 'pending',
        "mergedIntoItemName" TEXT DEFAULT '',
        "mergedIntoCategory" TEXT DEFAULT '',
        "createdById" TEXT,
        "createdByName" TEXT,
        "createdAt" TEXT,
        "mergedById" TEXT,
        "mergedByName" TEXT,
        "mergedAt" TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_return_custom_items_status ON return_custom_items("status");
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS return_item_aliases (
        "id" TEXT PRIMARY KEY,
        "aliasName" TEXT NOT NULL,
        "canonicalItemName" TEXT NOT NULL,
        "displayName" TEXT NOT NULL,
        "category" TEXT DEFAULT '',
        "createdById" TEXT,
        "createdByName" TEXT,
        "createdAt" TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_return_item_aliases_canonical ON return_item_aliases("canonicalItemName");
    `);

    await pool.query(`CREATE INDEX IF NOT EXISTS idx_return_batches_status ON return_batches("status");`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_return_batches_serial_no ON return_batches("serialNo");`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_return_batch_items_batch_id ON return_batch_items("batchId");`);

    await pool.query(`
      UPDATE return_batches
      SET "backendRefNo" = LPAD("serialNo"::text, 2, '0')
      WHERE "serialNo" IS NOT NULL AND ("backendRefNo" IS NULL OR "backendRefNo" = '');
    `);
    await pool.query(`
      UPDATE return_batches
      SET
        "generatedDate" = COALESCE(NULLIF("generatedDate", ''), TO_CHAR(COALESCE(NULLIF("createdAt", '')::timestamptz, NOW()) AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')),
        "generatedTime" = COALESCE(NULLIF("generatedTime", ''), TO_CHAR(COALESCE(NULLIF("createdAt", '')::timestamptz, NOW()) AT TIME ZONE 'Asia/Kolkata', 'HH24:MI:SS'))
      WHERE "generatedDate" IS NULL OR "generatedDate" = '' OR "generatedTime" IS NULL OR "generatedTime" = '';
    `).catch(() => {});

    try {
      await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_return_batches_replacement_no_unique ON return_batches (LOWER(TRIM("replacementNo")));`);
    } catch (uniqErr) {
      console.warn("Return System unique replacementNo index skipped (existing duplicates):", uniqErr.message);
    }

    const defaults = getDefaultReturnUsers();
    for (const u of defaults) {
      await pool.query(
        `INSERT INTO return_users ("id", "username", "email", "name", "department", "designation", "phone", "passwordHash", "passwordEnc", "status", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT ("id") DO UPDATE SET
           "name" = CASE WHEN return_users."id" = 'ret-u-return' AND return_users."name" = 'Return Department' THEN EXCLUDED."name" ELSE return_users."name" END,
           "email" = COALESCE(NULLIF(return_users."email", ''), EXCLUDED."email"),
           "designation" = COALESCE(NULLIF(return_users."designation", ''), EXCLUDED."designation"),
           "passwordEnc" = COALESCE(NULLIF(return_users."passwordEnc", ''), EXCLUDED."passwordEnc")`,
        [u.id, u.username, u.email, u.name, u.department, u.designation, u.phone || "", u.passwordHash, u.passwordEnc, u.status, u.createdAt, u.updatedAt]
      );
    }
      console.log("Return & Rejection System tables verified in PostgreSQL.");
    } catch (err) {
      pgSetupPromises.delete(pool);
      console.error("Return System PG setup warning:", err.message);
      throw err;
    }
  })();
  pgSetupPromises.set(pool, runSetup);
  return runSetup;
}

export function createReturnSystemRouter({ getPool, isPg, readLocalJson, writeLocalJson, waitForDbInit }) {
  const router = express.Router();
  const returnSseClients = new Set();
  let pgInitDone = false;

  router.use(async (req, res, next) => {
    try {
      if (typeof waitForDbInit === "function") {
        await Promise.race([
          waitForDbInit(),
          new Promise(resolve => setTimeout(resolve, 12000))
        ]).catch(() => {});
      }
      if (isPg() && !pgInitDone) {
        await setupReturnSystemPg(getPool());
        pgInitDone = true;
      }
    } catch (err) {
      pgInitDone = false;
      console.error("Return System lazy PG init error:", err.message);
    }
    next();
  });

  function broadcastReturnEvent(eventData = {}) {
    if (returnSseClients.size === 0) return;
    const payload = `data: ${JSON.stringify({ type: "RETURN_UPDATE", timestamp: Date.now(), ...eventData })}\n\n`;
    for (const client of returnSseClients) {
      try {
        client.write(payload);
      } catch {
        returnSseClients.delete(client);
      }
    }
  }

  async function findUserByLogin(identifier) {
    const clean = String(identifier || "").trim().toLowerCase();
    if (!clean) return null;
    if (isPg()) {
      const res = await getPool().query(
        `SELECT * FROM return_users WHERE LOWER(TRIM("username")) = $1 OR LOWER(TRIM(COALESCE("email", ''))) = $1 LIMIT 1`,
        [clean]
      );
      return res.rows[0] || null;
    }
    const data = readLocalJson();
    if (ensureLocalReturnData(data)) writeLocalJson(data);
    return (data.returnUsers || []).find(
      u =>
        String(u.username || "").trim().toLowerCase() === clean ||
        String(u.email || "").trim().toLowerCase() === clean
    ) || null;
  }

  async function findUserById(id) {
    if (!id) return null;
    if (isPg()) {
      const res = await getPool().query(`SELECT * FROM return_users WHERE "id" = $1 LIMIT 1`, [id]);
      return res.rows[0] || null;
    }
    const data = readLocalJson();
    if (ensureLocalReturnData(data)) writeLocalJson(data);
    return (data.returnUsers || []).find(u => u.id === id) || null;
  }

  async function resolveSuperAdminUser(identifier) {
    const clean = String(identifier || "").trim();
    if (!clean) return null;
    if (isPg()) {
      const uRes = await getPool().query(
        `SELECT "id", "name", "email", "role", "status" FROM users
         WHERE ("id" = $1 OR LOWER(TRIM(COALESCE("email", ''))) = LOWER($1))
           AND "role" = 'superadmin'
           AND COALESCE("status", 'active') <> 'inactive'
         LIMIT 1`,
        [clean]
      );
      return uRes.rows[0] || null;
    }
    const data = readLocalJson();
    return (data.users || []).find(
      u =>
        u.role === "superadmin" &&
        u.status !== "inactive" &&
        (u.id === clean || String(u.email || "").trim().toLowerCase() === clean.toLowerCase())
    ) || null;
  }

  async function withPgAuthRetry(fn) {
    try {
      return await fn();
    } catch (firstErr) {
      if (isPg() && getPool()) {
        if (firstErr?.code === "42P01") {
          pgSetupPromises.delete(getPool());
          pgInitDone = false;
          await setupReturnSystemPg(getPool()).catch(() => {});
        }
        await new Promise(resolve => setTimeout(resolve, 250));
        return await fn();
      }
      throw firstErr;
    }
  }

  async function requireReturnAuth(req, res, next) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : (req.query.token || "");
    if (token) {
      const decoded = verifyToken(token);
      if (!decoded || !decoded.id) {
        return res.status(401).json({ success: false, error: "Authentication required for Return System." });
      }
      try {
        const user = await withPgAuthRetry(() => findUserById(decoded.id));
        if (!user || user.status === "inactive") {
          return res.status(401).json({ success: false, error: "Account not active or not found." });
        }
        req.returnUser = {
          id: user.id,
          username: user.username,
          email: user.email || "",
          name: user.name,
          department: user.department,
          designation: user.designation || (user.department === "return_dept" ? "Return Department" : "Rejection Department"),
          phone: user.phone || "",
          isSuperAdmin: false
        };
        return next();
      } catch (err) {
        console.error("Return auth verification error:", err.message);
        return res.status(500).json({
          success: false,
          error: `Authentication verification failed (${err?.code || err?.message || "Database busy"}). Please click Refresh.`
        });
      }
    }

    const adminIdentifier = String(req.headers["x-admin-id"] || req.query.adminId || req.body?.adminId || "").trim();
    if (adminIdentifier) {
      try {
        const adminRow = await withPgAuthRetry(() => resolveSuperAdminUser(adminIdentifier));
        if (adminRow) {
          req.returnUser = {
            id: adminRow.id,
            username: adminRow.email || adminRow.id,
            name: adminRow.name || "Super Admin",
            department: "superadmin",
            isSuperAdmin: true
          };
          return next();
        }
      } catch (err) {
        console.error("Return SuperAdmin auth error:", err.message);
        return res.status(500).json({
          success: false,
          error: `Authentication verification failed (${err?.code || err?.message || "Database busy"}). Please click Refresh.`
        });
      }
    }

    return res.status(401).json({ success: false, error: "Authentication required for Return System." });
  }

  function requireDepartment(dept) {
    return (req, res, next) => {
      if (!req.returnUser || (req.returnUser.department !== dept && !req.returnUser.isSuperAdmin)) {
        return res.status(403).json({
          success: false,
          error: dept === "return_dept"
            ? "Only Return Department or Admin can perform this action."
            : "Only Rejection Department / Store or Admin can perform this action."
        });
      }
      next();
    };
  }

  async function fetchExistingDbMasters() {
    if (isPg()) {
      const pool = getPool();
      const [partiesRes, itemsRes, customPartiesRes, customItemsRes, aliasesRes, batchCountsRes, itemCountsRes] = await Promise.all([
        pool.query(`SELECT "name", "city", "state" FROM crm_parties WHERE "name" IS NOT NULL AND TRIM("name") <> '' ORDER BY "name" ASC`),
        pool.query(`SELECT "id", "name", "category", "itemType", "unit" FROM items WHERE "name" IS NOT NULL AND TRIM("name") <> '' ORDER BY "name" ASC`),
        pool.query(`SELECT * FROM return_custom_parties ORDER BY "createdAt" DESC, "name" ASC`),
        pool.query(`SELECT * FROM return_custom_items ORDER BY "createdAt" DESC, "name" ASC`),
        pool.query(`SELECT * FROM return_item_aliases ORDER BY "createdAt" DESC, "displayName" ASC`),
        pool.query(`SELECT LOWER(TRIM("partyName")) AS "k", COUNT(*)::int AS "cnt" FROM return_batches GROUP BY 1`),
        pool.query(`SELECT LOWER(TRIM("itemName")) AS "k", COUNT(*)::int AS "cnt", COALESCE(SUM("qty"), 0)::numeric AS "totalQty" FROM return_batch_items GROUP BY 1`)
      ]);

      const partyUsageMap = new Map(batchCountsRes.rows.map(r => [r.k, Number(r.cnt) || 0]));
      const itemUsageMap = new Map(itemCountsRes.rows.map(r => [r.k, { count: Number(r.cnt) || 0, totalQty: Number(r.totalQty) || 0 }]));

      const officialParties = partiesRes.rows.map(r => ({
        name: String(r.name).trim(),
        city: r.city || "",
        state: r.state || "",
        isCustomPending: false
      }));
      const officialPartyLower = new Set(officialParties.map(p => p.name.toLowerCase()));

      const customParties = (customPartiesRes.rows || []).map(cp => ({
        ...cp,
        name: String(cp.name || "").trim(),
        usageCount: partyUsageMap.get(String(cp.name || "").trim().toLowerCase()) || 0
      }));

      const pendingCustomParties = customParties
        .filter(cp => cp.status === "pending" && cp.name && !officialPartyLower.has(cp.name.toLowerCase()))
        .map(cp => ({
          name: cp.name,
          city: cp.city || "",
          state: cp.state || "",
          isCustomPending: true,
          customPartyId: cp.id
        }));

      const fgItems = (itemsRes.rows || [])
        .filter(isFinishedGoodItem)
        .map(r => {
          const name = String(r.name).trim();
          const category = normalizeFgCategoryValue(r.category, name);
          return {
            id: String(r.id),
            name,
            category,
            itemType: String(r.itemType || "FG").trim(),
            unit: r.unit || "Pcs",
            isCustomPending: false
          };
        });
      const officialItemLower = new Set(fgItems.map(i => i.name.toLowerCase()));

      const customItems = (customItemsRes.rows || []).map(ci => {
        const norm = normalizeCustomItem(ci);
        const usage = itemUsageMap.get(norm.name.toLowerCase()) || { count: 0, totalQty: 0 };
        return {
          ...norm,
          usageCount: usage.count,
          totalQty: usage.totalQty
        };
      });

      const pendingCustomItems = customItems
        .filter(ci => ci.status === "pending" && ci.name && !officialItemLower.has(ci.name.toLowerCase()))
        .map(ci => ({
          id: ci.id,
          name: ci.name,
          category: ci.category || "General",
          itemType: "FG",
          unit: ci.unit || "Pcs",
          isCustomPending: true,
          customItemId: ci.id
        }));

      const allParties = [...officialParties, ...pendingCustomParties].sort((a, b) => a.name.localeCompare(b.name));
      const allItems = [...fgItems, ...pendingCustomItems].sort((a, b) => a.name.localeCompare(b.name));
      const categories = Array.from(new Set(allItems.map(i => i.category).filter(Boolean))).sort((a, b) => a.localeCompare(b));
      const aliases = (aliasesRes.rows || []).map(a => ({
        ...a,
        displayName: formatAliasDisplayName(a.aliasName, a.canonicalItemName)
      }));

      return {
        parties: allParties,
        officialParties,
        items: allItems,
        officialItems: fgItems,
        categories,
        aliases,
        customParties,
        customItems
      };
    }

    const data = readLocalJson();
    ensureLocalReturnData(data);

    const partyUsageMap = new Map();
    for (const b of data.returnBatches || []) {
      const k = String(b.partyName || "").trim().toLowerCase();
      if (k) partyUsageMap.set(k, (partyUsageMap.get(k) || 0) + 1);
    }
    const itemUsageMap = new Map();
    for (const it of data.returnBatchItems || []) {
      const k = String(it.itemName || "").trim().toLowerCase();
      if (!k) continue;
      const prev = itemUsageMap.get(k) || { count: 0, totalQty: 0 };
      prev.count += 1;
      prev.totalQty += Number(it.qty) || 0;
      itemUsageMap.set(k, prev);
    }

    const officialParties = (data.crmParties || [])
      .filter(p => p && p.name && String(p.name).trim())
      .map(p => ({ name: String(p.name).trim(), city: p.city || "", state: p.state || "", isCustomPending: false }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const officialPartyLower = new Set(officialParties.map(p => p.name.toLowerCase()));

    const customParties = (data.returnCustomParties || []).map(cp => ({
      ...cp,
      name: String(cp.name || "").trim(),
      usageCount: partyUsageMap.get(String(cp.name || "").trim().toLowerCase()) || 0
    }));

    const pendingCustomParties = customParties
      .filter(cp => cp.status === "pending" && cp.name && !officialPartyLower.has(cp.name.toLowerCase()))
      .map(cp => ({
        name: cp.name,
        city: cp.city || "",
        state: cp.state || "",
        isCustomPending: true,
        customPartyId: cp.id
      }));

    const fgItems = (data.items || [])
      .filter(i => i && i.name && String(i.name).trim() && isFinishedGoodItem(i))
      .map(i => {
        const name = String(i.name).trim();
        return {
          id: String(i.id),
          name,
          category: normalizeFgCategoryValue(i.category, name),
          itemType: String(i.itemType || i.type || "FG").trim(),
          unit: i.unit || "Pcs",
          isCustomPending: false
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const officialItemLower = new Set(fgItems.map(i => i.name.toLowerCase()));

    const customItems = (data.returnCustomItems || []).map(ci => {
      const norm = normalizeCustomItem(ci);
      const usage = itemUsageMap.get(norm.name.toLowerCase()) || { count: 0, totalQty: 0 };
      return {
        ...norm,
        usageCount: usage.count,
        totalQty: usage.totalQty
      };
    });

    const pendingCustomItems = customItems
      .filter(ci => ci.status === "pending" && ci.name && !officialItemLower.has(ci.name.toLowerCase()))
      .map(ci => ({
        id: ci.id,
        name: ci.name,
        category: ci.category || "General",
        itemType: "FG",
        unit: ci.unit || "Pcs",
        isCustomPending: true,
        customItemId: ci.id
      }));

    const allParties = [...officialParties, ...pendingCustomParties].sort((a, b) => a.name.localeCompare(b.name));
    const allItems = [...fgItems, ...pendingCustomItems].sort((a, b) => a.name.localeCompare(b.name));
    const categories = Array.from(new Set(allItems.map(i => i.category).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const aliases = (data.returnItemAliases || []).map(a => ({
      ...a,
      displayName: formatAliasDisplayName(a.aliasName, a.canonicalItemName)
    }));

    return {
      parties: allParties,
      officialParties,
      items: allItems,
      officialItems: fgItems,
      categories,
      aliases,
      customParties,
      customItems
    };
  }

  function buildItemResolverMaps(masters) {
    const itemMap = new Map();
    for (const it of masters.items || []) {
      itemMap.set(it.name.toLowerCase(), it);
    }
    for (const ci of masters.customItems || []) {
      if (ci.status === "merged" && ci.mergedIntoItemName) {
        const target = itemMap.get(ci.mergedIntoItemName.toLowerCase());
        if (target) {
          itemMap.set(ci.name.toLowerCase(), target);
        }
      }
    }
    const aliasByDisplayMap = new Map();
    for (const al of masters.aliases || []) {
      const disp = formatAliasDisplayName(al.aliasName, al.canonicalItemName);
      aliasByDisplayMap.set(disp.toLowerCase(), {
        ...al,
        displayName: disp
      });
    }
    return { itemMap, aliasByDisplayMap };
  }

  function resolveBatchItemInput(row, { itemMap, aliasByDisplayMap }) {
    const rawItemName = String(row.itemName || "").trim();
    const rawAlias = String(row.aliasName || "").trim();
    const rawDisplay = String(row.displayItemName || "").trim();

    // 1. Check direct item match (canonical or pending custom item)
    let matchedItem = itemMap.get(rawItemName.toLowerCase());
    if (matchedItem) {
      if (rawAlias) {
        const cleanAlias = extractAliasPart(rawAlias, matchedItem.name);
        const disp = formatAliasDisplayName(cleanAlias, matchedItem.name);
        return { matchedItem, aliasName: cleanAlias, displayItemName: disp };
      }
      if (rawDisplay && rawDisplay.toLowerCase() !== matchedItem.name.toLowerCase()) {
        const cleanAlias = extractAliasPart(rawDisplay, matchedItem.name);
        const disp = formatAliasDisplayName(cleanAlias, matchedItem.name);
        return { matchedItem, aliasName: cleanAlias, displayItemName: disp };
      }
      return { matchedItem, aliasName: "", displayItemName: matchedItem.name };
    }

    // 2. Check saved alias displayName match (e.g. "Tarzan/Dc104")
    const aliasMatch = aliasByDisplayMap.get(rawItemName.toLowerCase()) || (rawDisplay ? aliasByDisplayMap.get(rawDisplay.toLowerCase()) : null);
    if (aliasMatch) {
      matchedItem = itemMap.get(String(aliasMatch.canonicalItemName || "").toLowerCase());
      if (matchedItem) {
        const disp = formatAliasDisplayName(aliasMatch.aliasName, matchedItem.name);
        return { matchedItem, aliasName: aliasMatch.aliasName, displayItemName: disp };
      }
    }

    // 3. Check inline "Alias/Canonical" string (including canonical names containing "/")
    if (rawItemName.includes("/")) {
      const lowerRaw = rawItemName.toLowerCase();
      let bestMatch = null;
      for (const [canonLower, itObj] of itemMap.entries()) {
        if (lowerRaw.endsWith(`/${canonLower}`)) {
          if (!bestMatch || canonLower.length > bestMatch.name.length) {
            bestMatch = itObj;
          }
        }
      }
      if (bestMatch) {
        const aliasPart = extractAliasPart(rawItemName, bestMatch.name);
        if (aliasPart) {
          return {
            matchedItem: bestMatch,
            aliasName: aliasPart,
            displayItemName: formatAliasDisplayName(aliasPart, bestMatch.name)
          };
        }
      }
    }

    return null;
  }

  async function ensureAliasesSaved(normalizedItems, actor) {
    const toSave = [];
    const seen = new Set();
    for (const it of normalizedItems || []) {
      if (!it.aliasName || !it.itemName) continue;
      const key = `${it.aliasName.toLowerCase()}::${it.itemName.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      toSave.push({
        aliasName: it.aliasName,
        canonicalItemName: it.itemName,
        displayName: it.displayItemName || formatAliasDisplayName(it.aliasName, it.itemName),
        category: it.category || ""
      });
    }
    if (toSave.length === 0) return;

    const now = new Date().toISOString();
    if (isPg()) {
      const existingRes = await getPool().query(`SELECT "aliasName", "canonicalItemName" FROM return_item_aliases`);
      const existingSet = new Set(
        existingRes.rows.map(r => `${String(r.aliasName || "").trim().toLowerCase()}::${String(r.canonicalItemName || "").trim().toLowerCase()}`)
      );
      for (const al of toSave) {
        const k = `${al.aliasName.toLowerCase()}::${al.canonicalItemName.toLowerCase()}`;
        if (existingSet.has(k)) continue;
        existingSet.add(k);
        await getPool().query(
          `INSERT INTO return_item_aliases ("id", "aliasName", "canonicalItemName", "displayName", "category", "createdById", "createdByName", "createdAt")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            `ret-alias-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
            al.aliasName,
            al.canonicalItemName,
            al.displayName,
            al.category,
            actor?.id || "",
            actor?.name || "",
            now
          ]
        );
      }
    } else {
      const data = readLocalJson();
      ensureLocalReturnData(data);
      const existingSet = new Set(
        (data.returnItemAliases || []).map(r => `${String(r.aliasName || "").trim().toLowerCase()}::${String(r.canonicalItemName || "").trim().toLowerCase()}`)
      );
      let changed = false;
      for (const al of toSave) {
        const k = `${al.aliasName.toLowerCase()}::${al.canonicalItemName.toLowerCase()}`;
        if (existingSet.has(k)) continue;
        existingSet.add(k);
        data.returnItemAliases.push({
          id: `ret-alias-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          aliasName: al.aliasName,
          canonicalItemName: al.canonicalItemName,
          displayName: al.displayName,
          category: al.category,
          createdById: actor?.id || "",
          createdByName: actor?.name || "",
          createdAt: now
        });
        changed = true;
      }
      if (changed) writeLocalJson(data);
    }
  }

  async function validateAndNormalizeBatchPayload(body, requireAtLeastOneItem = false) {
    const masters = await fetchExistingDbMasters();
    const isDraftMode = !requireAtLeastOneItem && body.action !== "append" && body.action !== "admin_update";

    const partyMap = new Map();
    for (const p of masters.parties) {
      partyMap.set(p.name.toLowerCase(), p.name);
    }
    for (const cp of masters.customParties || []) {
      if (cp.status === "merged" && cp.mergedIntoPartyName) {
        const target = partyMap.get(cp.mergedIntoPartyName.toLowerCase()) || cp.mergedIntoPartyName;
        partyMap.set(cp.name.toLowerCase(), target);
      }
    }

    const resolverMaps = buildItemResolverMaps(masters);

    const rawParty = String(body.partyName || "").trim();
    let canonicalParty = "";
    if (rawParty) {
      canonicalParty = partyMap.get(rawParty.toLowerCase()) || "";
      if (!canonicalParty) {
        return {
          error: `Party "${rawParty}" was not found. Select a Party Name from the list or add it via "+ New Party".`
        };
      }
    } else if (!isDraftMode) {
      return { error: "Party Name is required." };
    }

    const replacementNo = String(body.replacementNo || "").trim();
    if (!replacementNo) {
      return { error: "Replacement No is required." };
    }

    const rawParcelEmpty = body.parcelQty === "" || body.parcelQty === null || body.parcelQty === undefined;
    const parcelQty = rawParcelEmpty && isDraftMode ? 0 : Number(body.parcelQty);
    if (!Number.isFinite(parcelQty) || (isDraftMode ? parcelQty < 0 : parcelQty <= 0)) {
      return {
        error: isDraftMode
          ? "Parcel / Carton Qty cannot be negative."
          : "Parcel / Carton Qty must be greater than 0."
      };
    }

    const receiveDate = String(body.receiveDate || "").trim();
    if (!receiveDate && !isDraftMode) {
      return { error: "Receive Date is required." };
    }

    const openDate = String(body.openDate || "").trim();
    const openTime = String(body.openTime || "").trim();

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (requireAtLeastOneItem && rawItems.length === 0) {
      return { error: "Add at least one item before Final Submit to Rejection Store." };
    }

    const normalizedItems = [];
    for (let idx = 0; idx < rawItems.length; idx++) {
      const row = rawItems[idx] || {};
      const rawItemName = String(row.itemName || "").trim();
      const rawDisplayName = String(row.displayItemName || "").trim();
      if (isDraftMode && !rawItemName && !rawDisplayName) {
        continue;
      }
      const resolved = resolveBatchItemInput(row, resolverMaps);
      if (!resolved) {
        return {
          error: rawItemName
            ? `Row ${idx + 1}: FG Item "${rawItemName}" was not found. Select an FG Item from the list or add it via "+ New Item".`
            : `Row ${idx + 1}: FG Item Name is required.`
        };
      }

      const { matchedItem, aliasName, displayItemName } = resolved;
      const allowZeroDraftQty = isDraftMode;

      const rawCustEmpty = row.customerQty === "" || row.customerQty === null || row.customerQty === undefined;
      const customerQty = rawCustEmpty ? null : Number(row.customerQty);
      if (customerQty !== null && (!Number.isFinite(customerQty) || customerQty < 0)) {
        return { error: `Row ${idx + 1} (${displayItemName}): Customer Qty cannot be negative.` };
      }

      const rawRecv = row.qtyReceived !== undefined ? row.qtyReceived : row.qty;
      const rawQtyEmpty = rawRecv === "" || rawRecv === null || rawRecv === undefined;
      const qtyReceived = rawQtyEmpty && allowZeroDraftQty ? 0 : Number(rawRecv);
      if (!Number.isFinite(qtyReceived) || (allowZeroDraftQty ? qtyReceived < 0 : qtyReceived <= 0)) {
        return {
          error: allowZeroDraftQty
            ? `Row ${idx + 1} (${displayItemName}): Qty Received cannot be negative.`
            : `Row ${idx + 1} (${displayItemName}): Qty Received must be greater than 0.`
        };
      }

      const owQty = parseNumericOwQty(row.owQty, row.ow);
      if (!Number.isFinite(owQty) || owQty < 0) {
        return { error: `Row ${idx + 1} (${displayItemName}): OW Qty cannot be negative.` };
      }
      if (!isDraftMode && qtyReceived > 0 && owQty > qtyReceived) {
        return { error: `Row ${idx + 1} (${displayItemName}): OW Qty (${owQty}) cannot exceed Qty Received (${qtyReceived}).` };
      }
      const rplcQty = Math.max(0, qtyReceived - owQty);

      const category = String(row.category || matchedItem.category || "").trim() || matchedItem.category || "General";

      normalizedItems.push({
        id: row.id && String(row.id).trim() ? String(row.id).trim() : `ret-item-${Date.now()}-${idx}-${crypto.randomBytes(3).toString("hex")}`,
        itemName: matchedItem.name,
        aliasName: aliasName || "",
        displayItemName: displayItemName || matchedItem.name,
        category,
        customerQty,
        qtyReceived,
        qty: qtyReceived,
        owQty,
        rplcQty,
        ow: String(owQty),
        condition: String(row.condition || "").trim(),
        remarks: String(row.remarks || "").trim(),
        sortOrder: normalizedItems.length + 1
      });
    }

    return {
      value: {
        partyName: canonicalParty,
        replacementNo,
        parcelQty,
        receiveDate,
        openDate,
        openTime,
        items: normalizedItems
      }
    };
  }

  function formatBatchWithItems(batch, itemsList) {
    const safeBatch = { ...(batch || {}) };
    delete safeBatch.serialNo;
    delete safeBatch.backendRefNo;
    const sortedItems = [...(itemsList || [])].sort((a, b) => {
      const sa = a.sortOrder !== null && a.sortOrder !== undefined ? Number(a.sortOrder) : Number.MAX_SAFE_INTEGER;
      const sb = b.sortOrder !== null && b.sortOrder !== undefined ? Number(b.sortOrder) : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return 0;
    });
    const items = sortedItems.map(it => {
      const aliasName = String(it.aliasName || "").trim();
      const canonicalName = String(it.itemName || "").trim();
      const displayItemName = String(it.displayItemName || "").trim() || (aliasName ? formatAliasDisplayName(aliasName, canonicalName) : canonicalName);
      const qtyReceived = Number(it.qtyReceived !== null && it.qtyReceived !== undefined ? it.qtyReceived : it.qty) || 0;
      const customerQty = it.customerQty === null || it.customerQty === undefined || it.customerQty === "" ? null : (Number(it.customerQty) || 0);
      const parsedOw = parseNumericOwQty(it.owQty, it.ow);
      const owQty = Number.isFinite(parsedOw) && parsedOw >= 0 ? parsedOw : 0;
      const rplcQty = Math.max(0, qtyReceived - owQty);
      return {
        ...it,
        itemName: canonicalName,
        aliasName,
        displayItemName,
        customerQty,
        qtyReceived,
        qty: qtyReceived,
        owQty,
        rplcQty,
        ow: owQty
      };
    });
    const totalCustomerQty = items.reduce((acc, i) => acc + (Number(i.customerQty) || 0), 0);
    const totalQtyReceived = items.reduce((acc, i) => acc + (Number(i.qtyReceived) || 0), 0);
    const totalOwQty = items.reduce((acc, i) => acc + (Number(i.owQty) || 0), 0);
    const totalRplcQty = items.reduce((acc, i) => acc + (Number(i.rplcQty) || 0), 0);
    return {
      ...safeBatch,
      parcelQty: Number(safeBatch.parcelQty) || 0,
      items,
      totalItemsCount: items.length,
      totalCustomerQty,
      totalQtyReceived,
      totalQty: totalQtyReceived,
      totalOwQty,
      totalRplcQty
    };
  }

  // SSE stream for real-time updates between Return Dept, Rejection Store & Admin
  router.get("/events", async (req, res) => {
    const token = req.query.token || "";
    const adminId = req.query.adminId || "";
    let authorized = false;
    if (token) {
      const decoded = verifyToken(token);
      if (decoded && decoded.id) authorized = true;
    } else if (adminId) {
      try {
        const adminRow = await resolveSuperAdminUser(adminId);
        if (adminRow) authorized = true;
      } catch {
        authorized = false;
      }
    }
    if (!authorized) {
      return res.status(401).end();
    }
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify({ type: "CONNECTED", timestamp: Date.now() })}\n\n`);
    returnSseClients.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(keepAlive);
        returnSseClients.delete(res);
      }
    }, 25000);

    req.on("close", () => {
      clearInterval(keepAlive);
      returnSseClients.delete(res);
    });
  });

  function formatAdminReturnUser(u) {
    return {
      id: u.id,
      name: u.name,
      username: u.username,
      email: u.email || u.username,
      role: u.department,
      department: u.department,
      designation: u.designation || (u.department === "return_dept" ? "Return Department" : "Rejection Department"),
      phone: u.phone || "",
      password: decryptSecret(u.passwordEnc),
      status: u.status || "active",
      createdAt: u.createdAt || "",
      isReturnSystemUser: true
    };
  }

  async function requireSuperAdmin(req, res, next) {
    const adminId = String(req.headers["x-admin-id"] || req.query.adminId || req.body?.adminId || "").trim();
    if (!adminId) {
      return res.status(403).json({ success: false, error: "SuperAdmin verification required." });
    }
    try {
      const adminRow = await resolveSuperAdminUser(adminId);
      if (!adminRow) {
        return res.status(403).json({ success: false, error: "Only SuperAdmin can manage Return & Rejection accounts." });
      }
      next();
    } catch (err) {
      console.error("SuperAdmin verify error:", err.message);
      res.status(500).json({ success: false, error: "Failed to verify SuperAdmin." });
    }
  }

  // 1. POST /api/returns/auth/login
  router.post("/auth/login", async (req, res) => {
    try {
      const { username, password } = req.body || {};
      const user = await findUserByLogin(username);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ success: false, error: "Invalid Login ID or Password." });
      }
      if (user.status === "inactive") {
        return res.status(403).json({ success: false, error: "This account is inactive." });
      }
      const token = signToken({
        id: user.id,
        username: user.username,
        department: user.department
      });
      res.json({
        success: true,
        token,
        user: {
          id: user.id,
          username: user.username,
          email: user.email || "",
          name: user.name,
          department: user.department,
          designation: user.designation || (user.department === "return_dept" ? "Return Department" : "Rejection Department"),
          phone: user.phone || ""
        }
      });
    } catch (err) {
      console.error("POST /api/returns/auth/login error:", err.message);
      res.status(500).json({ success: false, error: "Login failed." });
    }
  });

  // 2. GET /api/returns/auth/me
  router.get("/auth/me", requireReturnAuth, (req, res) => {
    res.json({ success: true, user: req.returnUser });
  });

  // 2b. PUT / POST /api/returns/auth/profile - Allow Return/Rejection user to update their name & phone
  async function handleUpdateOwnProfile(req, res) {
    try {
      if (!req.returnUser || req.returnUser.isSuperAdmin) {
        return res.status(400).json({ success: false, error: "Profile update is only for Return System accounts." });
      }
      const existing = await findUserById(req.returnUser.id);
      if (!existing) {
        return res.status(404).json({ success: false, error: "User account not found." });
      }
      const { name, phone } = req.body || {};
      const nextName = name !== undefined ? String(name).trim() : existing.name;
      const nextPhone = phone !== undefined ? String(phone).trim() : (existing.phone || "");
      if (!nextName) {
        return res.status(400).json({ success: false, error: "Name cannot be empty." });
      }
      const now = new Date().toISOString();
      if (isPg()) {
        await getPool().query(
          `UPDATE return_users SET "name" = $1, "phone" = $2, "updatedAt" = $3 WHERE "id" = $4`,
          [nextName, nextPhone, now, existing.id]
        );
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const target = data.returnUsers.find(u => u.id === existing.id);
        if (target) {
          target.name = nextName;
          target.phone = nextPhone;
          target.updatedAt = now;
        }
        writeLocalJson(data);
      }
      res.json({
        success: true,
        user: {
          id: existing.id,
          username: existing.username,
          email: existing.email || "",
          name: nextName,
          department: existing.department,
          designation: existing.designation || (existing.department === "return_dept" ? "Return Department" : "Rejection Department"),
          phone: nextPhone
        }
      });
    } catch (err) {
      console.error("PUT /api/returns/auth/profile error:", err.message);
      res.status(500).json({ success: false, error: "Failed to update profile." });
    }
  }
  router.put("/auth/profile", requireReturnAuth, handleUpdateOwnProfile);
  router.post("/auth/profile", requireReturnAuth, handleUpdateOwnProfile);

  // 3. POST /api/returns/auth/change-password
  router.post("/auth/change-password", requireReturnAuth, async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      if (!currentPassword || !newPassword || String(newPassword).length < 6) {
        return res.status(400).json({ success: false, error: "New password must be at least 6 characters." });
      }
      const user = await findUserById(req.returnUser.id);
      if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
        return res.status(401).json({ success: false, error: "Current password is incorrect." });
      }
      const newHash = hashPassword(newPassword);
      const newEnc = encryptSecret(newPassword);
      const now = new Date().toISOString();
      if (isPg()) {
        await getPool().query(
          `UPDATE return_users SET "passwordHash" = $1, "passwordEnc" = $2, "updatedAt" = $3 WHERE "id" = $4`,
          [newHash, newEnc, now, user.id]
        );
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const target = data.returnUsers.find(u => u.id === user.id);
        if (target) {
          target.passwordHash = newHash;
          target.passwordEnc = newEnc;
          target.updatedAt = now;
        }
        writeLocalJson(data);
      }
      res.json({ success: true, message: "Password updated successfully." });
    } catch (err) {
      console.error("POST /api/returns/auth/change-password error:", err.message);
      res.status(500).json({ success: false, error: "Failed to change password." });
    }
  });

  // 4. GET /api/returns/masters - Strictly read-only Party Names & Item Names from existing DB
  router.get("/masters", requireReturnAuth, async (req, res) => {
    try {
      const masters = await fetchExistingDbMasters();
      res.json({ success: true, ...masters });
    } catch (err) {
      console.error("GET /api/returns/masters error:", err.message);
      res.status(500).json({ success: false, error: "Failed to load Party & Item database lists." });
    }
  });

  // 5. GET /api/returns/batches
  router.get("/batches", requireReturnAuth, async (req, res) => {
    try {
      const isRejection = req.returnUser.department === "rejection_dept";
      if (isPg()) {
        const pool = getPool();
        const batchesRes = isRejection
          ? await pool.query(`SELECT * FROM return_batches WHERE "status" IN ('submitted', 'taken_in') ORDER BY "updatedAt" DESC, "createdAt" DESC`)
          : await pool.query(`SELECT * FROM return_batches ORDER BY "updatedAt" DESC, "createdAt" DESC`);

        const batchIds = batchesRes.rows.map(b => b.id);
        let itemsByBatch = new Map();
        if (batchIds.length > 0) {
          const itemsRes = await pool.query(
            `SELECT * FROM return_batch_items WHERE "batchId" = ANY($1::text[]) ORDER BY "sortOrder" ASC NULLS LAST, "addedAt" ASC, "id" ASC`,
            [batchIds]
          );
          for (const it of itemsRes.rows) {
            if (!itemsByBatch.has(it.batchId)) itemsByBatch.set(it.batchId, []);
            itemsByBatch.get(it.batchId).push(it);
          }
        }
        const batches = batchesRes.rows.map(b => formatBatchWithItems(b, itemsByBatch.get(b.id) || []));
        return res.json({ success: true, batches });
      }

      const data = readLocalJson();
      if (ensureLocalReturnData(data)) writeLocalJson(data);
      let batches = (data.returnBatches || []).filter(b =>
        isRejection ? (b.status === "submitted" || b.status === "taken_in") : true
      );
      batches = batches
        .sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")))
        .map(b => formatBatchWithItems(b, (data.returnBatchItems || []).filter(it => it.batchId === b.id)));
      res.json({ success: true, batches });
    } catch (err) {
      console.error("GET /api/returns/batches error:", err.message);
      res.status(500).json({ success: false, error: "Failed to load return entries." });
    }
  });

  // 6. POST /api/returns/batches - Create a Draft or directly Final Submit (Return Dept only)
  router.post("/batches", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const isFinalSubmit = req.body?.action === "submit";
      const validation = await validateAndNormalizeBatchPayload(req.body || {}, isFinalSubmit);
      if (validation.error) {
        return res.status(400).json({ success: false, error: validation.error });
      }

      const { partyName, replacementNo, parcelQty, receiveDate, openDate, openTime, items } = validation.value;
      const ist = getIstDateTimeParts();
      const now = ist.iso;
      const batchId = `ret-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
      let newBatch = {
        id: batchId,
        partyName,
        replacementNo,
        parcelQty,
        receiveDate,
        openDate,
        openTime,
        status: isFinalSubmit ? "submitted" : "draft",
        createdById: req.returnUser.id,
        createdByName: req.returnUser.name,
        createdAt: now,
        generatedDate: ist.date,
        generatedTime: ist.time,
        updatedAt: now,
        editDate: "",
        editTime: "",
        editedAt: "",
        editedById: "",
        editedByName: "",
        submittedAt: isFinalSubmit ? now : "",
        submittedById: isFinalSubmit ? req.returnUser.id : "",
        submittedByName: isFinalSubmit ? req.returnUser.name : "",
        takenInAt: "",
        takenInById: "",
        takenInByName: "",
        storeRemarks: ""
      };

      const itemRows = items.map(it => ({
        ...it,
        batchId,
        addedById: req.returnUser.id,
        addedByName: req.returnUser.name,
        addedAt: now,
        updatedAt: now
      }));

      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const dupCheck = await client.query(
            `SELECT "id" FROM return_batches WHERE LOWER(TRIM("replacementNo")) = LOWER(TRIM($1)) LIMIT 1`,
            [replacementNo]
          );
          if (dupCheck.rows.length > 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({
              success: false,
              error: `Replacement No "${replacementNo}" already exists. Replacement No must be unique.`
            });
          }

          const insRes = await client.query(
            `INSERT INTO return_batches (
              "id", "partyName", "replacementNo", "parcelQty", "receiveDate", "openDate", "openTime",
              "status", "createdById", "createdByName", "createdAt", "generatedDate", "generatedTime",
              "updatedAt", "editDate", "editTime", "editedAt", "editedById", "editedByName",
              "submittedAt", "submittedById", "submittedByName",
              "takenInAt", "takenInById", "takenInByName", "storeRemarks"
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
            RETURNING *`,
            [
              newBatch.id, newBatch.partyName, newBatch.replacementNo, newBatch.parcelQty,
              newBatch.receiveDate, newBatch.openDate, newBatch.openTime, newBatch.status,
              newBatch.createdById, newBatch.createdByName, newBatch.createdAt, newBatch.generatedDate, newBatch.generatedTime,
              newBatch.updatedAt, newBatch.editDate, newBatch.editTime, newBatch.editedAt, newBatch.editedById, newBatch.editedByName,
              newBatch.submittedAt, newBatch.submittedById, newBatch.submittedByName,
              newBatch.takenInAt, newBatch.takenInById, newBatch.takenInByName, newBatch.storeRemarks
            ]
          );
          const inserted = insRes.rows[0];
          const refRes = await client.query(
            `UPDATE return_batches SET "backendRefNo" = LPAD("serialNo"::text, 2, '0') WHERE "id" = $1 RETURNING *`,
            [batchId]
          );
          newBatch = refRes.rows[0] || inserted;

          for (const row of itemRows) {
            await client.query(
              `INSERT INTO return_batch_items (
                "id", "batchId", "itemName", "aliasName", "displayItemName", "category",
                "customerQty", "qtyReceived", "qty", "owQty", "rplcQty", "ow", "condition", "remarks", "sortOrder",
                "addedById", "addedByName", "addedAt", "updatedAt"
              ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
              [
                row.id, row.batchId, row.itemName, row.aliasName || "", row.displayItemName || row.itemName,
                row.category, row.customerQty, row.qtyReceived, row.qty, row.owQty ?? 0, row.rplcQty ?? row.qtyReceived,
                String(row.owQty ?? 0), row.condition || "", row.remarks, row.sortOrder ?? null,
                row.addedById, row.addedByName, row.addedAt, row.updatedAt
              ]
            );
          }
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          if (txErr?.code === "23505") {
            return res.status(400).json({
              success: false,
              error: `Replacement No "${replacementNo}" already exists. Replacement No must be unique.`
            });
          }
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const dupLocal = (data.returnBatches || []).some(
          b => String(b.replacementNo || "").trim().toLowerCase() === replacementNo.toLowerCase()
        );
        if (dupLocal) {
          return res.status(400).json({
            success: false,
            error: `Replacement No "${replacementNo}" already exists. Replacement No must be unique.`
          });
        }
        const nextSerialNo = data.returnBatches.reduce((m, b) => Math.max(m, Number(b.serialNo) || 0), 0) + 1;
        newBatch = {
          ...newBatch,
          serialNo: nextSerialNo,
          backendRefNo: String(nextSerialNo).padStart(2, "0")
        };
        data.returnBatches.push(newBatch);
        data.returnBatchItems.push(...itemRows);
        writeLocalJson(data);
      }

      await ensureAliasesSaved(itemRows, req.returnUser).catch(() => {});
      broadcastReturnEvent({ action: isFinalSubmit ? "FINAL_SUBMIT" : "DRAFT_CREATED", batchId });
      res.json({ success: true, batch: formatBatchWithItems(newBatch, itemRows) });
    } catch (err) {
      console.error("POST /api/returns/batches error:", err.message);
      res.status(500).json({ success: false, error: "Failed to save return entry." });
    }
  });

  // 7. PUT /api/returns/batches/:id - Update Draft, Append Items after Final Submit, or Full Admin Edit
  function validateBatchUpdatePermissions({ isAdmin, existing, existingItems, incoming }) {
    if (existing.status === "draft") {
      return { ok: true };
    }
    if (existing.status === "taken_in" && !isAdmin) {
      return {
        ok: false,
        error: "This entry has already been Taken In by Rejection Store. Only Admin can edit it."
      };
    }
    if (existing.status === "submitted" && !isAdmin) {
      const headerChanged =
        String(existing.partyName || "").trim() !== incoming.partyName ||
        String(existing.replacementNo || "").trim() !== incoming.replacementNo ||
        Number(existing.parcelQty) !== Number(incoming.parcelQty) ||
        String(existing.receiveDate || "").trim() !== incoming.receiveDate ||
        String(existing.openDate || "").trim() !== incoming.openDate ||
        String(existing.openTime || "").trim() !== incoming.openTime;

      if (headerChanged) {
        return {
          ok: false,
          error: "After Final Submit, header details (Party Name, Replacement No, Parcel Qty, Dates) can only be edited by Admin."
        };
      }

      const incomingById = new Map((incoming.items || []).map(it => [String(it.id), it]));
      const sameOptionalNum = (a, b) => {
        const na = a === null || a === undefined || a === "" ? null : Number(a);
        const nb = b === null || b === undefined || b === "" ? null : Number(b);
        return na === nb;
      };
      for (const oldIt of existingItems || []) {
        const match = incomingById.get(String(oldIt.id));
        if (!match) {
          return {
            ok: false,
            error: "After Final Submit, existing items cannot be deleted. You can only add new items."
          };
        }
        const sameItem =
          String(match.itemName || "").trim() === String(oldIt.itemName || "").trim() &&
          String(match.aliasName || "").trim() === String(oldIt.aliasName || "").trim() &&
          String(match.category || "").trim() === String(oldIt.category || "").trim() &&
          sameOptionalNum(match.customerQty, oldIt.customerQty) &&
          Number(match.qtyReceived ?? match.qty) === Number(oldIt.qtyReceived ?? oldIt.qty) &&
          Number(match.owQty ?? 0) === Number(parseNumericOwQty(oldIt.owQty, oldIt.ow) || 0) &&
          String(match.remarks || "").trim() === String(oldIt.remarks || "").trim();
        if (!sameItem) {
          return {
            ok: false,
            error: "After Final Submit, existing items and quantities cannot be changed. You can only add new items."
          };
        }
      }
      if ((incoming.items || []).length === 0) {
        return { ok: false, error: "Entry must contain at least one item." };
      }
    }
    return { ok: true };
  }

  router.put("/batches/:id", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const { id } = req.params;
      const isAdmin = Boolean(req.returnUser?.isSuperAdmin);
      const isAutosave = Boolean(req.body?.autosave);
      const isFinalSubmit = !isAutosave && req.body?.action === "submit";
      const validation = await validateAndNormalizeBatchPayload(req.body || {}, isFinalSubmit);
      if (validation.error) {
        return res.status(400).json({ success: false, error: validation.error });
      }
      const { partyName, replacementNo, parcelQty, receiveDate, openDate, openTime, items } = validation.value;
      const ist = getIstDateTimeParts();
      const now = ist.iso;

      let updatedBatch = null;
      let itemRows = [];
      let broadcastAction = "DRAFT_UPDATED";

      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const existingRes = await client.query(`SELECT * FROM return_batches WHERE "id" = $1 FOR UPDATE`, [id]);
          const existing = existingRes.rows[0];
          if (!existing) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Return entry not found." });
          }

          if (isAutosave && existing.status !== "draft") {
            await client.query("ROLLBACK");
            return res.status(409).json({
              success: false,
              error: "This entry has already been finalized. Autosave stopped."
            });
          }

          const existingItemsRes = await client.query(`SELECT * FROM return_batch_items WHERE "batchId" = $1`, [id]);
          const permCheck = validateBatchUpdatePermissions({
            isAdmin,
            existing,
            existingItems: existingItemsRes.rows,
            incoming: validation.value
          });
          if (!permCheck.ok) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: permCheck.error });
          }

          const dupCheck = await client.query(
            `SELECT "id" FROM return_batches WHERE LOWER(TRIM("replacementNo")) = LOWER(TRIM($1)) AND "id" <> $2 LIMIT 1`,
            [replacementNo, id]
          );
          if (dupCheck.rows.length > 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({
              success: false,
              error: `Replacement No "${replacementNo}" already exists. Replacement No must be unique.`
            });
          }

          const oldItemsMap = new Map(existingItemsRes.rows.map(it => [it.id, it]));
          itemRows = items.map(it => {
            const prev = oldItemsMap.get(it.id);
            const prevCust = prev?.customerQty === null || prev?.customerQty === undefined || prev?.customerQty === "" ? null : Number(prev.customerQty);
            const prevOw = Number(parseNumericOwQty(prev?.owQty, prev?.ow) || 0);
            const isUnchangedOld =
              prev &&
              String(prev.itemName || "").trim() === it.itemName &&
              String(prev.aliasName || "").trim() === (it.aliasName || "") &&
              String(prev.category || "").trim() === it.category &&
              prevCust === it.customerQty &&
              Number(prev.qtyReceived ?? prev.qty) === Number(it.qtyReceived) &&
              prevOw === Number(it.owQty) &&
              String(prev.remarks || "").trim() === it.remarks;
            return {
              ...it,
              batchId: id,
              addedById: prev?.addedById || req.returnUser.id,
              addedByName: prev?.addedByName || req.returnUser.name,
              addedAt: prev?.addedAt || now,
              updatedAt: isUnchangedOld ? (prev.updatedAt || prev.addedAt || now) : now
            };
          });

          const nextStatus = existing.status === "draft" ? (isFinalSubmit ? "submitted" : "draft") : existing.status;
          const becomingSubmitted = existing.status === "draft" && isFinalSubmit;
          const submittedAt = becomingSubmitted ? now : existing.submittedAt || "";
          const submittedById = becomingSubmitted ? req.returnUser.id : existing.submittedById || "";
          const submittedByName = becomingSubmitted ? req.returnUser.name : existing.submittedByName || "";
          broadcastAction = becomingSubmitted ? "FINAL_SUBMIT" : existing.status === "draft" ? "DRAFT_UPDATED" : "BATCH_UPDATED";

          const updRes = await client.query(
            `UPDATE return_batches SET
              "partyName" = $1, "replacementNo" = $2, "parcelQty" = $3,
              "receiveDate" = $4, "openDate" = $5, "openTime" = $6,
              "status" = $7, "updatedAt" = $8,
              "editDate" = $9, "editTime" = $10, "editedAt" = $11, "editedById" = $12, "editedByName" = $13,
              "submittedAt" = $14, "submittedById" = $15, "submittedByName" = $16
             WHERE "id" = $17 RETURNING *`,
            [
              partyName, replacementNo, parcelQty, receiveDate, openDate, openTime,
              nextStatus, now,
              ist.date, ist.time, now, req.returnUser.id, req.returnUser.name,
              submittedAt, submittedById, submittedByName, id
            ]
          );
          updatedBatch = updRes.rows[0];

          await client.query(`DELETE FROM return_batch_items WHERE "batchId" = $1`, [id]);
          for (const row of itemRows) {
            await client.query(
              `INSERT INTO return_batch_items (
                "id", "batchId", "itemName", "aliasName", "displayItemName", "category",
                "customerQty", "qtyReceived", "qty", "owQty", "rplcQty", "ow", "condition", "remarks", "sortOrder",
                "addedById", "addedByName", "addedAt", "updatedAt"
              ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
              [
                row.id, row.batchId, row.itemName, row.aliasName || "", row.displayItemName || row.itemName,
                row.category, row.customerQty, row.qtyReceived, row.qty, row.owQty ?? 0, row.rplcQty ?? row.qtyReceived,
                String(row.owQty ?? 0), row.condition || "", row.remarks, row.sortOrder ?? null,
                row.addedById, row.addedByName, row.addedAt, row.updatedAt
              ]
            );
          }
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          if (txErr?.code === "23505") {
            return res.status(400).json({
              success: false,
              error: `Replacement No "${replacementNo}" already exists. Replacement No must be unique.`
            });
          }
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const idx = data.returnBatches.findIndex(b => b.id === id);
        if (idx === -1) {
          return res.status(404).json({ success: false, error: "Return entry not found." });
        }
        const existing = data.returnBatches[idx];
        if (isAutosave && existing.status !== "draft") {
          return res.status(409).json({
            success: false,
            error: "This entry has already been finalized. Autosave stopped."
          });
        }
        const existingItems = data.returnBatchItems.filter(it => it.batchId === id);
        const permCheck = validateBatchUpdatePermissions({
          isAdmin,
          existing,
          existingItems,
          incoming: validation.value
        });
        if (!permCheck.ok) {
          return res.status(400).json({ success: false, error: permCheck.error });
        }

        const dupLocal = (data.returnBatches || []).some(
          b => b.id !== id && String(b.replacementNo || "").trim().toLowerCase() === replacementNo.toLowerCase()
        );
        if (dupLocal) {
          return res.status(400).json({
            success: false,
            error: `Replacement No "${replacementNo}" already exists. Replacement No must be unique.`
          });
        }
        const oldItemsMap = new Map(existingItems.map(it => [it.id, it]));
        itemRows = items.map(it => {
          const prev = oldItemsMap.get(it.id);
          const prevCust = prev?.customerQty === null || prev?.customerQty === undefined || prev?.customerQty === "" ? null : Number(prev.customerQty);
          const prevOw = Number(parseNumericOwQty(prev?.owQty, prev?.ow) || 0);
          const isUnchangedOld =
            prev &&
            String(prev.itemName || "").trim() === it.itemName &&
            String(prev.aliasName || "").trim() === (it.aliasName || "") &&
            String(prev.category || "").trim() === it.category &&
            prevCust === it.customerQty &&
            Number(prev.qtyReceived ?? prev.qty) === Number(it.qtyReceived) &&
            prevOw === Number(it.owQty) &&
            String(prev.remarks || "").trim() === it.remarks;
          return {
            ...it,
            batchId: id,
            addedById: prev?.addedById || req.returnUser.id,
            addedByName: prev?.addedByName || req.returnUser.name,
            addedAt: prev?.addedAt || now,
            updatedAt: isUnchangedOld ? (prev.updatedAt || prev.addedAt || now) : now
          };
        });
        const nextStatus = existing.status === "draft" ? (isFinalSubmit ? "submitted" : "draft") : existing.status;
        const becomingSubmitted = existing.status === "draft" && isFinalSubmit;
        broadcastAction = becomingSubmitted ? "FINAL_SUBMIT" : existing.status === "draft" ? "DRAFT_UPDATED" : "BATCH_UPDATED";
        updatedBatch = {
          ...existing,
          partyName,
          replacementNo,
          parcelQty,
          receiveDate,
          openDate,
          openTime,
          status: nextStatus,
          updatedAt: now,
          editDate: ist.date,
          editTime: ist.time,
          editedAt: now,
          editedById: req.returnUser.id,
          editedByName: req.returnUser.name,
          submittedAt: becomingSubmitted ? now : (existing.submittedAt || ""),
          submittedById: becomingSubmitted ? req.returnUser.id : (existing.submittedById || ""),
          submittedByName: becomingSubmitted ? req.returnUser.name : (existing.submittedByName || "")
        };
        data.returnBatches[idx] = updatedBatch;
        data.returnBatchItems = data.returnBatchItems.filter(it => it.batchId !== id);
        data.returnBatchItems.push(...itemRows);
        writeLocalJson(data);
      }

      await ensureAliasesSaved(itemRows, req.returnUser).catch(() => {});
      broadcastReturnEvent({ action: broadcastAction, batchId: id });
      res.json({ success: true, batch: formatBatchWithItems(updatedBatch, itemRows) });
    } catch (err) {
      console.error("PUT /api/returns/batches/:id error:", err.message);
      res.status(500).json({ success: false, error: "Failed to update return entry." });
    }
  });

  // 8. POST /api/returns/batches/:id/submit - Final submit an existing draft directly
  router.post("/batches/:id/submit", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const { id } = req.params;
      const ist = getIstDateTimeParts();
      const now = ist.iso;
      let updatedBatch = null;
      let itemRows = [];

      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const existingRes = await client.query(`SELECT * FROM return_batches WHERE "id" = $1 FOR UPDATE`, [id]);
          const existing = existingRes.rows[0];
          if (!existing) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Return entry not found." });
          }
          if (existing.status !== "draft") {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: "Entry is already submitted." });
          }
          if (!String(existing.partyName || "").trim()) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: "Party Name is required before Final Submit. Open Draft to complete it." });
          }
          if (!(Number(existing.parcelQty) > 0)) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: "Parcel / Carton Qty must be greater than 0 before Final Submit. Open Draft to complete it." });
          }
          if (!String(existing.receiveDate || "").trim()) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: "Receive Date is required before Final Submit. Open Draft to complete it." });
          }
          const itemsRes = await client.query(`SELECT * FROM return_batch_items WHERE "batchId" = $1 ORDER BY "sortOrder" ASC NULLS LAST, "addedAt" ASC, "id" ASC`, [id]);
          if (itemsRes.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: "Add at least one item before Final Submit." });
          }
          const zeroQtyItem = itemsRes.rows.find(r => !(Number(r.qtyReceived ?? r.qty) > 0));
          if (zeroQtyItem) {
            await client.query("ROLLBACK");
            return res.status(400).json({
              success: false,
              error: `Item "${zeroQtyItem.displayItemName || zeroQtyItem.itemName}" needs Qty Received > 0 before Final Submit. Open Draft to add Qty Received.`
            });
          }
          const badOwItem = itemsRes.rows.find(r => Number(parseNumericOwQty(r.owQty, r.ow) || 0) > Number(r.qtyReceived ?? r.qty));
          if (badOwItem) {
            await client.query("ROLLBACK");
            return res.status(400).json({
              success: false,
              error: `Item "${badOwItem.displayItemName || badOwItem.itemName}": OW Qty cannot exceed Qty Received. Open Draft to fix it.`
            });
          }
          const updRes = await client.query(
            `UPDATE return_batches SET
              "status" = 'submitted', "updatedAt" = $1,
              "editDate" = $2, "editTime" = $3, "editedAt" = $4, "editedById" = $5, "editedByName" = $6,
              "submittedAt" = $1, "submittedById" = $5, "submittedByName" = $6
             WHERE "id" = $7 RETURNING *`,
            [now, ist.date, ist.time, now, req.returnUser.id, req.returnUser.name, id]
          );
          updatedBatch = updRes.rows[0];
          itemRows = itemsRes.rows;
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const idx = data.returnBatches.findIndex(b => b.id === id);
        if (idx === -1) return res.status(404).json({ success: false, error: "Return entry not found." });
        if (data.returnBatches[idx].status !== "draft") {
          return res.status(400).json({ success: false, error: "Entry is already submitted." });
        }
        const localExisting = data.returnBatches[idx];
        if (!String(localExisting.partyName || "").trim()) {
          return res.status(400).json({ success: false, error: "Party Name is required before Final Submit. Open Draft to complete it." });
        }
        if (!(Number(localExisting.parcelQty) > 0)) {
          return res.status(400).json({ success: false, error: "Parcel / Carton Qty must be greater than 0 before Final Submit. Open Draft to complete it." });
        }
        if (!String(localExisting.receiveDate || "").trim()) {
          return res.status(400).json({ success: false, error: "Receive Date is required before Final Submit. Open Draft to complete it." });
        }
        itemRows = data.returnBatchItems.filter(it => it.batchId === id);
        if (itemRows.length === 0) {
          return res.status(400).json({ success: false, error: "Add at least one item before Final Submit." });
        }
        const zeroQtyItem = itemRows.find(r => !(Number(r.qtyReceived ?? r.qty) > 0));
        if (zeroQtyItem) {
          return res.status(400).json({
            success: false,
            error: `Item "${zeroQtyItem.displayItemName || zeroQtyItem.itemName}" needs Qty Received > 0 before Final Submit. Open Draft to add Qty Received.`
          });
        }
        const badOwItem = itemRows.find(r => Number(parseNumericOwQty(r.owQty, r.ow) || 0) > Number(r.qtyReceived ?? r.qty));
        if (badOwItem) {
          return res.status(400).json({
            success: false,
            error: `Item "${badOwItem.displayItemName || badOwItem.itemName}": OW Qty cannot exceed Qty Received. Open Draft to fix it.`
          });
        }
        updatedBatch = {
          ...data.returnBatches[idx],
          status: "submitted",
          updatedAt: now,
          editDate: ist.date,
          editTime: ist.time,
          editedAt: now,
          editedById: req.returnUser.id,
          editedByName: req.returnUser.name,
          submittedAt: now,
          submittedById: req.returnUser.id,
          submittedByName: req.returnUser.name
        };
        data.returnBatches[idx] = updatedBatch;
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "FINAL_SUBMIT", batchId: id });
      res.json({ success: true, batch: formatBatchWithItems(updatedBatch, itemRows) });
    } catch (err) {
      console.error("POST /api/returns/batches/:id/submit error:", err.message);
      res.status(500).json({ success: false, error: "Failed to finalize return entry." });
    }
  });

  // 9. DELETE /api/returns/batches/:id - Delete draft (or any batch for SuperAdmin)
  router.delete("/batches/:id", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const { id } = req.params;
      const isAdmin = Boolean(req.returnUser?.isSuperAdmin);
      if (isPg()) {
        const existingRes = await getPool().query(`SELECT "status" FROM return_batches WHERE "id" = $1`, [id]);
        if (existingRes.rows.length === 0) {
          return res.status(404).json({ success: false, error: "Entry not found." });
        }
        if (!isAdmin && existingRes.rows[0].status !== "draft") {
          return res.status(400).json({ success: false, error: "Only Draft entries can be deleted." });
        }
        await getPool().query(`DELETE FROM return_batches WHERE "id" = $1`, [id]);
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const existing = data.returnBatches.find(b => b.id === id);
        if (!existing) return res.status(404).json({ success: false, error: "Entry not found." });
        if (!isAdmin && existing.status !== "draft") {
          return res.status(400).json({ success: false, error: "Only Draft entries can be deleted." });
        }
        data.returnBatches = data.returnBatches.filter(b => b.id !== id);
        data.returnBatchItems = data.returnBatchItems.filter(it => it.batchId !== id);
        writeLocalJson(data);
      }
      broadcastReturnEvent({ action: "DRAFT_DELETED", batchId: id });
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/returns/batches/:id error:", err.message);
      res.status(500).json({ success: false, error: "Failed to delete draft." });
    }
  });

  // 10. POST /api/returns/batches/:id/take-in & PUT /api/returns/batches/:id/store-edit
  async function normalizeStoreItemEdits(existingItems, incomingItems) {
    if (!Array.isArray(incomingItems) || incomingItems.length === 0) {
      return { updatedItems: existingItems, diffs: [] };
    }
    const masters = await fetchExistingDbMasters();
    const resolverMaps = buildItemResolverMaps(masters);
    const incomingMap = new Map(incomingItems.map(it => [String(it.id || ""), it]));
    const diffs = [];
    const updatedItems = [];

    for (const oldIt of existingItems) {
      const patch = incomingMap.get(String(oldIt.id));
      if (!patch) {
        updatedItems.push(oldIt);
        continue;
      }
      const oldDisplay = String(oldIt.displayItemName || "").trim() || (oldIt.aliasName ? formatAliasDisplayName(oldIt.aliasName, oldIt.itemName) : String(oldIt.itemName || "").trim());
      const rawName = String(patch.itemName !== undefined ? patch.itemName : oldDisplay).trim();
      if (!rawName) {
        return { error: "Item Name cannot be empty." };
      }

      let nextName = rawName;
      let nextAlias = "";
      let nextDisplay = rawName;
      let nextCategory = String(patch.category || oldIt.category || "General").trim();

      const resolved = resolveBatchItemInput({ itemName: rawName, aliasName: patch.aliasName, displayItemName: patch.displayItemName }, resolverMaps);
      if (resolved) {
        nextName = resolved.matchedItem.name;
        nextAlias = resolved.aliasName || "";
        nextDisplay = resolved.displayItemName || resolved.matchedItem.name;
        nextCategory = resolved.matchedItem.category || nextCategory;
      } else if (rawName.toLowerCase() === oldDisplay.toLowerCase()) {
        nextName = oldIt.itemName;
        nextAlias = oldIt.aliasName || "";
        nextDisplay = oldDisplay;
      }

      const oldQty = Number(oldIt.qtyReceived ?? oldIt.qty);
      const rawNextQty = patch.qtyReceived !== undefined ? patch.qtyReceived : (patch.qty !== undefined ? patch.qty : oldQty);
      const nextQty = Number(rawNextQty);
      if (!Number.isFinite(nextQty) || nextQty <= 0) {
        return { error: `Item "${nextDisplay}": Qty Received must be greater than 0.` };
      }

      const oldCust = oldIt.customerQty === null || oldIt.customerQty === undefined || oldIt.customerQty === "" ? null : Number(oldIt.customerQty);
      const rawNextCust = patch.customerQty !== undefined ? patch.customerQty : oldCust;
      const nextCust = rawNextCust === "" || rawNextCust === null || rawNextCust === undefined ? null : Number(rawNextCust);
      if (nextCust !== null && (!Number.isFinite(nextCust) || nextCust < 0)) {
        return { error: `Item "${nextDisplay}": Customer Qty cannot be negative.` };
      }

      const oldOwParsed = parseNumericOwQty(oldIt.owQty, oldIt.ow);
      const oldOw = Number.isFinite(oldOwParsed) && oldOwParsed >= 0 ? oldOwParsed : 0;
      const nextOwParsed = patch.owQty !== undefined || patch.ow !== undefined
        ? parseNumericOwQty(patch.owQty, patch.ow)
        : oldOw;
      if (!Number.isFinite(nextOwParsed) || nextOwParsed < 0) {
        return { error: `Item "${nextDisplay}": OW Qty cannot be negative.` };
      }
      if (nextOwParsed > nextQty) {
        return { error: `Item "${nextDisplay}": OW Qty (${nextOwParsed}) cannot exceed Qty Received (${nextQty}).` };
      }
      const nextOw = nextOwParsed;
      const nextRplc = Math.max(0, nextQty - nextOw);

      const nameChanged = oldDisplay !== nextDisplay || String(oldIt.itemName || "").trim() !== nextName;
      const qtyChanged = oldQty !== nextQty;
      const owChanged = oldOw !== nextOw;
      if (nameChanged) {
        diffs.push({
          kind: "name",
          itemId: oldIt.id,
          oldName: oldDisplay,
          newName: nextDisplay,
          text: `Item renamed: "${oldDisplay}" → "${nextDisplay}"`
        });
      }
      if (qtyChanged) {
        diffs.push({
          kind: "qty",
          itemId: oldIt.id,
          itemName: nextDisplay,
          oldQty,
          newQty: nextQty,
          text: `Qty Received changed (${nextDisplay}): ${oldQty} → ${nextQty}`
        });
      }
      if (owChanged) {
        diffs.push({
          kind: "ow",
          itemId: oldIt.id,
          itemName: nextDisplay,
          oldOw,
          newOw: nextOw,
          text: `OW Qty changed (${nextDisplay}): ${oldOw} → ${nextOw}`
        });
      }

      updatedItems.push({
        ...oldIt,
        itemName: nextName,
        aliasName: nextAlias,
        displayItemName: nextDisplay,
        category: nextCategory,
        customerQty: nextCust,
        qtyReceived: nextQty,
        qty: nextQty,
        owQty: nextOw,
        rplcQty: nextRplc,
        ow: String(nextOw),
        changed: nameChanged || qtyChanged || owChanged || oldCust !== nextCust
      });
    }
    return { updatedItems, diffs };
  }

  async function saveStoreNotificationsPg(client, notifications) {
    for (const n of notifications) {
      await client.query(
        `INSERT INTO return_notifications (
          "id", "batchId", "replacementNo", "partyName", "type", "title", "description",
          "actorId", "actorName", "targetDepartment", "changesJson", "isRead",
          "createdAt", "createdDate", "createdTime"
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          n.id, n.batchId, n.replacementNo, n.partyName, n.type, n.title, n.description,
          n.actorId, n.actorName, n.targetDepartment, n.changesJson, false,
          n.createdAt, n.createdDate, n.createdTime
        ]
      );
    }
  }

  function buildStoreNotifications({ batch, diffs, isTakeIn, storeRemarks, actor, ist }) {
    const notifications = [];
    const actorLabel = actor?.name || "Rejection Store";
    const repLabel = batch.replacementNo ? `#${batch.replacementNo}` : "";
    const partyLabel = batch.partyName || "";

    const qtyDiffs = diffs.filter(d => d.kind === "qty");
    const nameDiffs = diffs.filter(d => d.kind === "name");

    if (nameDiffs.length > 0) {
      notifications.push({
        id: `ret-notif-${Date.now()}-name-${crypto.randomBytes(2).toString("hex")}`,
        batchId: batch.id,
        replacementNo: batch.replacementNo,
        partyName: partyLabel,
        type: "item_changed",
        title: `Store Changed Item Name (${repLabel})`,
        description: `${actorLabel} updated item name for ${partyLabel}: ${nameDiffs.map(d => d.text).join("; ")}`,
        actorId: actor?.id || "",
        actorName: actorLabel,
        targetDepartment: "return_dept",
        changesJson: JSON.stringify(nameDiffs),
        isRead: false,
        createdAt: ist.iso,
        createdDate: ist.date,
        createdTime: ist.time
      });
    }

    if (qtyDiffs.length > 0) {
      notifications.push({
        id: `ret-notif-${Date.now()}-qty-${crypto.randomBytes(2).toString("hex")}`,
        batchId: batch.id,
        replacementNo: batch.replacementNo,
        partyName: partyLabel,
        type: "qty_changed",
        title: `Store Changed Qty (${repLabel})`,
        description: `${actorLabel} updated qty for ${partyLabel}: ${qtyDiffs.map(d => d.text).join("; ")}`,
        actorId: actor?.id || "",
        actorName: actorLabel,
        targetDepartment: "return_dept",
        changesJson: JSON.stringify(qtyDiffs),
        isRead: false,
        createdAt: ist.iso,
        createdDate: ist.date,
        createdTime: ist.time
      });
    }

    if (isTakeIn) {
      const editSummary = diffs.length > 0 ? ` (${diffs.map(d => d.text).join("; ")})` : "";
      const remNote = storeRemarks ? ` • Remarks: ${storeRemarks}` : "";
      notifications.push({
        id: `ret-notif-${Date.now()}-takein-${crypto.randomBytes(2).toString("hex")}`,
        batchId: batch.id,
        replacementNo: batch.replacementNo,
        partyName: partyLabel,
        type: "taken_in",
        title: `Taken In by Rejection Store (${repLabel})`,
        description: `${actorLabel} took in ${partyLabel} (${repLabel})${editSummary}${remNote}`,
        actorId: actor?.id || "",
        actorName: actorLabel,
        targetDepartment: "return_dept",
        changesJson: JSON.stringify(diffs),
        isRead: false,
        createdAt: ist.iso,
        createdDate: ist.date,
        createdTime: ist.time
      });
    }

    return notifications;
  }

  function mergeStoreEditLog(existingLogRaw, diffs, actorName, ist) {
    let prevLogs = [];
    try {
      const parsed = JSON.parse(existingLogRaw || "[]");
      if (Array.isArray(parsed)) prevLogs = parsed;
    } catch {
      prevLogs = [];
    }
    if (!diffs || diffs.length === 0) return JSON.stringify(prevLogs);
    const nextEntry = {
      at: ist.iso,
      date: ist.date,
      time: ist.time,
      by: actorName || "Rejection Store",
      changes: diffs.map(d => d.text)
    };
    return JSON.stringify([nextEntry, ...prevLogs].slice(0, 25));
  }

  router.post("/batches/:id/take-in", requireReturnAuth, requireDepartment("rejection_dept"), async (req, res) => {
    try {
      const { id } = req.params;
      const storeRemarks = String(req.body?.storeRemarks || "").trim();
      const incomingItems = req.body?.items;
      const ist = getIstDateTimeParts();
      const now = ist.iso;
      let updatedBatch = null;
      let itemRows = [];

      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const existingRes = await client.query(`SELECT * FROM return_batches WHERE "id" = $1 FOR UPDATE`, [id]);
          const existing = existingRes.rows[0];
          if (!existing) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Return batch not found." });
          }
          if (existing.status !== "submitted") {
            await client.query("ROLLBACK");
            return res.status(400).json({
              success: false,
              error: existing.status === "taken_in"
                ? "This batch has already been taken into Rejection Store."
                : "Draft entries cannot be taken in until Return Department does Final Submit."
            });
          }

          const itemsRes = await client.query(`SELECT * FROM return_batch_items WHERE "batchId" = $1 ORDER BY "sortOrder" ASC NULLS LAST, "addedAt" ASC, "id" ASC`, [id]);
          const normResult = await normalizeStoreItemEdits(itemsRes.rows, incomingItems);
          if (normResult.error) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: normResult.error });
          }

          for (const it of normResult.updatedItems) {
            if (it.changed) {
              await client.query(
                `UPDATE return_batch_items SET "itemName" = $1, "aliasName" = $2, "displayItemName" = $3, "category" = $4, "customerQty" = $5, "qtyReceived" = $6, "qty" = $7, "owQty" = $8, "rplcQty" = $9, "ow" = $10, "updatedAt" = $11 WHERE "id" = $12`,
                [it.itemName, it.aliasName || "", it.displayItemName || it.itemName, it.category, it.customerQty, it.qtyReceived, it.qty, it.owQty ?? 0, it.rplcQty ?? it.qtyReceived, String(it.owQty ?? 0), now, it.id]
              );
            }
          }

          const nextEditLog = mergeStoreEditLog(existing.storeEditLog, normResult.diffs, req.returnUser.name, ist);
          const updRes = await client.query(
            `UPDATE return_batches SET
              "status" = 'taken_in', "updatedAt" = $1,
              "editDate" = $2, "editTime" = $3, "editedAt" = $4, "editedById" = $5, "editedByName" = $6,
              "takenInAt" = $1, "takenInById" = $5, "takenInByName" = $6,
              "storeRemarks" = $7, "storeEditLog" = $8
             WHERE "id" = $9 RETURNING *`,
            [now, ist.date, ist.time, now, req.returnUser.id, req.returnUser.name, storeRemarks, nextEditLog, id]
          );
          updatedBatch = updRes.rows[0];
          itemRows = normResult.updatedItems.map(({ changed: _c, ...rest }) => ({ ...rest, updatedAt: _c ? now : rest.updatedAt }));

          const notifs = buildStoreNotifications({
            batch: updatedBatch,
            diffs: normResult.diffs,
            isTakeIn: true,
            storeRemarks,
            actor: req.returnUser,
            ist
          });
          await saveStoreNotificationsPg(client, notifs);
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const idx = data.returnBatches.findIndex(b => b.id === id);
        if (idx === -1) return res.status(404).json({ success: false, error: "Return batch not found." });
        const existing = data.returnBatches[idx];
        if (existing.status !== "submitted") {
          return res.status(400).json({
            success: false,
            error: existing.status === "taken_in"
              ? "This batch has already been taken into Rejection Store."
              : "Draft entries cannot be taken in until Return Department does Final Submit."
          });
        }
        const existingItems = data.returnBatchItems.filter(it => it.batchId === id);
        const normResult = await normalizeStoreItemEdits(existingItems, incomingItems);
        if (normResult.error) {
          return res.status(400).json({ success: false, error: normResult.error });
        }

        const updatedMap = new Map(normResult.updatedItems.map(it => [it.id, it]));
        data.returnBatchItems = data.returnBatchItems.map(it => {
          const u = updatedMap.get(it.id);
          if (!u || !u.changed) return it;
          return { ...it, itemName: u.itemName, aliasName: u.aliasName || "", displayItemName: u.displayItemName || u.itemName, category: u.category, customerQty: u.customerQty, qtyReceived: u.qtyReceived, qty: u.qty, owQty: u.owQty ?? 0, rplcQty: u.rplcQty ?? u.qtyReceived, ow: String(u.owQty ?? 0), updatedAt: now };
        });

        const nextEditLog = mergeStoreEditLog(existing.storeEditLog, normResult.diffs, req.returnUser.name, ist);
        updatedBatch = {
          ...existing,
          status: "taken_in",
          updatedAt: now,
          editDate: ist.date,
          editTime: ist.time,
          editedAt: now,
          editedById: req.returnUser.id,
          editedByName: req.returnUser.name,
          takenInAt: now,
          takenInById: req.returnUser.id,
          takenInByName: req.returnUser.name,
          storeRemarks,
          storeEditLog: nextEditLog
        };
        data.returnBatches[idx] = updatedBatch;
        itemRows = data.returnBatchItems.filter(it => it.batchId === id);

        const notifs = buildStoreNotifications({
          batch: updatedBatch,
          diffs: normResult.diffs,
          isTakeIn: true,
          storeRemarks,
          actor: req.returnUser,
          ist
        });
        data.returnNotifications = [...notifs, ...(data.returnNotifications || [])].slice(0, 200);
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "TAKEN_IN", batchId: id });
      res.json({ success: true, batch: formatBatchWithItems(updatedBatch, itemRows) });
    } catch (err) {
      console.error("POST /api/returns/batches/:id/take-in error:", err.message);
      res.status(500).json({ success: false, error: "Failed to take in batch." });
    }
  });

  // 10b. PUT /api/returns/batches/:id/store-edit - Rejection Dept edits Item Name / Qty (and notifies Return Dept)
  router.put("/batches/:id/store-edit", requireReturnAuth, requireDepartment("rejection_dept"), async (req, res) => {
    try {
      const { id } = req.params;
      const incomingItems = req.body?.items;
      const hasStoreRemarks = req.body?.storeRemarks !== undefined;
      const incomingRemarks = String(req.body?.storeRemarks || "").trim();
      const ist = getIstDateTimeParts();
      const now = ist.iso;
      let updatedBatch = null;
      let itemRows = [];

      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const existingRes = await client.query(`SELECT * FROM return_batches WHERE "id" = $1 FOR UPDATE`, [id]);
          const existing = existingRes.rows[0];
          if (!existing) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Return batch not found." });
          }
          if (existing.status === "draft") {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: "Draft entries cannot be edited by Rejection Store." });
          }

          const itemsRes = await client.query(`SELECT * FROM return_batch_items WHERE "batchId" = $1 ORDER BY "sortOrder" ASC NULLS LAST, "addedAt" ASC, "id" ASC`, [id]);
          const normResult = await normalizeStoreItemEdits(itemsRes.rows, incomingItems);
          if (normResult.error) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: normResult.error });
          }

          for (const it of normResult.updatedItems) {
            if (it.changed) {
              await client.query(
                `UPDATE return_batch_items SET "itemName" = $1, "aliasName" = $2, "displayItemName" = $3, "category" = $4, "customerQty" = $5, "qtyReceived" = $6, "qty" = $7, "owQty" = $8, "rplcQty" = $9, "ow" = $10, "updatedAt" = $11 WHERE "id" = $12`,
                [it.itemName, it.aliasName || "", it.displayItemName || it.itemName, it.category, it.customerQty, it.qtyReceived, it.qty, it.owQty ?? 0, it.rplcQty ?? it.qtyReceived, String(it.owQty ?? 0), now, it.id]
              );
            }
          }

          const nextRemarks = hasStoreRemarks ? incomingRemarks : (existing.storeRemarks || "");
          const nextEditLog = mergeStoreEditLog(existing.storeEditLog, normResult.diffs, req.returnUser.name, ist);
          const updRes = await client.query(
            `UPDATE return_batches SET
              "updatedAt" = $1, "editDate" = $2, "editTime" = $3, "editedAt" = $4,
              "editedById" = $5, "editedByName" = $6, "storeRemarks" = $7, "storeEditLog" = $8
             WHERE "id" = $9 RETURNING *`,
            [now, ist.date, ist.time, now, req.returnUser.id, req.returnUser.name, nextRemarks, nextEditLog, id]
          );
          updatedBatch = updRes.rows[0];
          itemRows = normResult.updatedItems.map(({ changed: _c, ...rest }) => ({ ...rest, updatedAt: _c ? now : rest.updatedAt }));

          const notifs = buildStoreNotifications({
            batch: updatedBatch,
            diffs: normResult.diffs,
            isTakeIn: false,
            storeRemarks: nextRemarks,
            actor: req.returnUser,
            ist
          });
          if (notifs.length > 0) {
            await saveStoreNotificationsPg(client, notifs);
          }
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const idx = data.returnBatches.findIndex(b => b.id === id);
        if (idx === -1) return res.status(404).json({ success: false, error: "Return batch not found." });
        const existing = data.returnBatches[idx];
        if (existing.status === "draft") {
          return res.status(400).json({ success: false, error: "Draft entries cannot be edited by Rejection Store." });
        }

        const existingItems = data.returnBatchItems.filter(it => it.batchId === id);
        const normResult = await normalizeStoreItemEdits(existingItems, incomingItems);
        if (normResult.error) {
          return res.status(400).json({ success: false, error: normResult.error });
        }

        const updatedMap = new Map(normResult.updatedItems.map(it => [it.id, it]));
        data.returnBatchItems = data.returnBatchItems.map(it => {
          const u = updatedMap.get(it.id);
          if (!u || !u.changed) return it;
          return { ...it, itemName: u.itemName, aliasName: u.aliasName || "", displayItemName: u.displayItemName || u.itemName, category: u.category, customerQty: u.customerQty, qtyReceived: u.qtyReceived, qty: u.qty, owQty: u.owQty ?? 0, rplcQty: u.rplcQty ?? u.qtyReceived, ow: String(u.owQty ?? 0), updatedAt: now };
        });

        const nextRemarks = hasStoreRemarks ? incomingRemarks : (existing.storeRemarks || "");
        const nextEditLog = mergeStoreEditLog(existing.storeEditLog, normResult.diffs, req.returnUser.name, ist);
        updatedBatch = {
          ...existing,
          updatedAt: now,
          editDate: ist.date,
          editTime: ist.time,
          editedAt: now,
          editedById: req.returnUser.id,
          editedByName: req.returnUser.name,
          storeRemarks: nextRemarks,
          storeEditLog: nextEditLog
        };
        data.returnBatches[idx] = updatedBatch;
        itemRows = data.returnBatchItems.filter(it => it.batchId === id);

        const notifs = buildStoreNotifications({
          batch: updatedBatch,
          diffs: normResult.diffs,
          isTakeIn: false,
          storeRemarks: nextRemarks,
          actor: req.returnUser,
          ist
        });
        if (notifs.length > 0) {
          data.returnNotifications = [...notifs, ...(data.returnNotifications || [])].slice(0, 200);
        }
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "STORE_EDITED", batchId: id });
      res.json({ success: true, batch: formatBatchWithItems(updatedBatch, itemRows) });
    } catch (err) {
      console.error("PUT /api/returns/batches/:id/store-edit error:", err.message);
      res.status(500).json({ success: false, error: "Failed to save Rejection Store edits." });
    }
  });

  // 10c. GET /api/returns/notifications & POST /api/returns/notifications/read
  router.get("/notifications", requireReturnAuth, async (req, res) => {
    try {
      if (isPg()) {
        const resRows = await getPool().query(
          `SELECT * FROM return_notifications ORDER BY "createdAt" DESC LIMIT 100`
        );
        return res.json({ success: true, notifications: resRows.rows });
      }
      const data = readLocalJson();
      if (ensureLocalReturnData(data)) writeLocalJson(data);
      const list = [...(data.returnNotifications || [])]
        .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
        .slice(0, 100);
      res.json({ success: true, notifications: list });
    } catch (err) {
      console.error("GET /api/returns/notifications error:", err.message);
      res.status(500).json({ success: false, error: "Failed to load notifications." });
    }
  });

  router.post("/notifications/read", requireReturnAuth, async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : null;
      if (isPg()) {
        if (ids && ids.length > 0) {
          await getPool().query(`UPDATE return_notifications SET "isRead" = TRUE WHERE "id" = ANY($1::text[])`, [ids]);
        } else {
          await getPool().query(`UPDATE return_notifications SET "isRead" = TRUE WHERE "isRead" = FALSE`);
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const idSet = ids && ids.length > 0 ? new Set(ids) : null;
        data.returnNotifications = (data.returnNotifications || []).map(n =>
          !idSet || idSet.has(n.id) ? { ...n, isRead: true } : n
        );
        writeLocalJson(data);
      }
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/returns/notifications/read error:", err.message);
      res.status(500).json({ success: false, error: "Failed to mark notifications read." });
    }
  });

  // 11. SuperAdmin Management for Isolated Return & Rejection Accounts
  router.get("/admin/users", requireSuperAdmin, async (req, res) => {
    try {
      if (isPg()) {
        const result = await getPool().query(
          `SELECT * FROM return_users WHERE COALESCE("status", 'active') <> 'inactive' ORDER BY "createdAt" ASC, "id" ASC`
        );
        return res.json({ success: true, users: result.rows.map(formatAdminReturnUser) });
      }
      const data = readLocalJson();
      if (ensureLocalReturnData(data)) writeLocalJson(data);
      const users = (data.returnUsers || [])
        .filter(u => u.status !== "inactive")
        .map(formatAdminReturnUser);
      res.json({ success: true, users });
    } catch (err) {
      console.error("GET /api/returns/admin/users error:", err.message);
      res.status(500).json({ success: false, error: "Failed to load Return & Rejection staff accounts." });
    }
  });

  router.post("/admin/users", requireSuperAdmin, async (req, res) => {
    try {
      const { name, email, username, password, department, role, designation, phone } = req.body || {};
      const cleanName = String(name || "").trim();
      const cleanEmail = String(email || username || "").trim();
      const cleanUsername = String(username || email || "").trim();
      const dept = (department || role) === "rejection_dept" ? "rejection_dept" : "return_dept";
      if (!cleanName || !cleanEmail || !password) {
        return res.status(400).json({ success: false, error: "Name, Email/Login ID, and Password are required." });
      }
      const existing = (await findUserByLogin(cleanEmail)) || (await findUserByLogin(cleanUsername));
      if (existing) {
        return res.status(400).json({ success: false, error: "An account with this Login ID / Email already exists in Return System." });
      }

      const now = new Date().toISOString();
      const newUser = {
        id: `ret-u-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
        username: cleanUsername,
        email: cleanEmail,
        name: cleanName,
        department: dept,
        designation: String(designation || (dept === "return_dept" ? "Return Department" : "Rejection Department")).trim(),
        phone: String(phone || "").trim(),
        passwordHash: hashPassword(password),
        passwordEnc: encryptSecret(password),
        status: "active",
        createdAt: now,
        updatedAt: now
      };

      if (isPg()) {
        await getPool().query(
          `INSERT INTO return_users ("id", "username", "email", "name", "department", "designation", "phone", "passwordHash", "passwordEnc", "status", "createdAt", "updatedAt")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            newUser.id, newUser.username, newUser.email, newUser.name,
            newUser.department, newUser.designation, newUser.phone,
            newUser.passwordHash, newUser.passwordEnc, newUser.status,
            newUser.createdAt, newUser.updatedAt
          ]
        );
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        data.returnUsers.push(newUser);
        writeLocalJson(data);
      }
      res.json({ success: true, user: formatAdminReturnUser(newUser) });
    } catch (err) {
      console.error("POST /api/returns/admin/users error:", err.message);
      res.status(500).json({ success: false, error: "Failed to create Return & Rejection account." });
    }
  });

  router.put("/admin/users/:id", requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { name, email, department, role, designation, phone, password, status } = req.body || {};
      const existing = await findUserById(id);
      if (!existing) {
        return res.status(404).json({ success: false, error: "Return system account not found." });
      }

      const nextDept = (department || role)
        ? ((department || role) === "rejection_dept" ? "rejection_dept" : "return_dept")
        : existing.department;
      const nextName = name !== undefined ? String(name).trim() : existing.name;
      const nextEmail = email !== undefined ? String(email).trim() : (existing.email || existing.username);
      const nextDesignation = designation !== undefined ? String(designation).trim() : existing.designation;
      const nextPhone = phone !== undefined ? String(phone).trim() : (existing.phone || "");
      const nextStatus = status !== undefined ? String(status).trim() : (existing.status || "active");
      const nextHash = password && String(password).trim() ? hashPassword(password) : existing.passwordHash;
      const nextEnc = password && String(password).trim() ? encryptSecret(password) : existing.passwordEnc;
      const now = new Date().toISOString();

      let updatedRow = null;
      if (isPg()) {
        const upd = await getPool().query(
          `UPDATE return_users SET
            "name" = $1, "email" = $2, "department" = $3, "designation" = $4,
            "phone" = $5, "passwordHash" = $6, "passwordEnc" = $7, "status" = $8, "updatedAt" = $9
           WHERE "id" = $10 RETURNING *`,
          [nextName, nextEmail, nextDept, nextDesignation, nextPhone, nextHash, nextEnc, nextStatus, now, id]
        );
        updatedRow = upd.rows[0];
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const idx = data.returnUsers.findIndex(u => u.id === id);
        if (idx !== -1) {
          data.returnUsers[idx] = {
            ...data.returnUsers[idx],
            name: nextName,
            email: nextEmail,
            department: nextDept,
            designation: nextDesignation,
            phone: nextPhone,
            passwordHash: nextHash,
            passwordEnc: nextEnc,
            status: nextStatus,
            updatedAt: now
          };
          updatedRow = data.returnUsers[idx];
          writeLocalJson(data);
        }
      }
      res.json({ success: true, user: formatAdminReturnUser(updatedRow) });
    } catch (err) {
      console.error("PUT /api/returns/admin/users/:id error:", err.message);
      res.status(500).json({ success: false, error: "Failed to update Return & Rejection account." });
    }
  });

  router.delete("/admin/users/:id", requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (isPg()) {
        await getPool().query(`DELETE FROM return_users WHERE "id" = $1`, [id]);
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        data.returnUsers = data.returnUsers.filter(u => u.id !== id);
        writeLocalJson(data);
      }
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/returns/admin/users/:id error:", err.message);
      res.status(500).json({ success: false, error: "Failed to remove Return & Rejection account." });
    }
  });

  // 12. Custom Parties, Custom Items, Return-Only Aliases & Admin Merge / Compare Tools
  router.post("/custom-parties", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const cleanName = String(req.body?.name || "").trim();
      const city = String(req.body?.city || "").trim();
      const state = String(req.body?.state || "").trim();
      const phone = String(req.body?.phone || "").trim();
      if (!cleanName) {
        return res.status(400).json({ success: false, error: "Party Name is required." });
      }

      const masters = await fetchExistingDbMasters();
      const existingOfficial = (masters.officialParties || []).find(p => p.name.toLowerCase() === cleanName.toLowerCase());
      if (existingOfficial) {
        return res.json({
          success: true,
          alreadyExists: true,
          resolvedName: existingOfficial.name,
          message: `Party "${existingOfficial.name}" already exists in main database and has been selected.`
        });
      }

      const existingCustom = (masters.customParties || []).find(cp => cp.name.toLowerCase() === cleanName.toLowerCase());
      if (existingCustom) {
        const resolvedName = existingCustom.status === "merged" && existingCustom.mergedIntoPartyName
          ? existingCustom.mergedIntoPartyName
          : existingCustom.name;
        return res.json({
          success: true,
          alreadyExists: true,
          resolvedName,
          party: existingCustom,
          message: existingCustom.status === "merged"
            ? `Party "${existingCustom.name}" was already merged into "${resolvedName}". Selected "${resolvedName}".`
            : `Party "${existingCustom.name}" is already in pending custom list and has been selected.`
        });
      }

      const now = new Date().toISOString();
      const newParty = {
        id: `ret-cp-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
        name: cleanName,
        city,
        state,
        phone,
        status: "pending",
        mergedIntoPartyName: "",
        createdById: req.returnUser.id,
        createdByName: req.returnUser.name,
        createdAt: now,
        mergedById: "",
        mergedByName: "",
        mergedAt: ""
      };

      if (isPg()) {
        await getPool().query(
          `INSERT INTO return_custom_parties (
            "id", "name", "city", "state", "phone", "status", "mergedIntoPartyName",
            "createdById", "createdByName", "createdAt", "mergedById", "mergedByName", "mergedAt"
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            newParty.id, newParty.name, newParty.city, newParty.state, newParty.phone,
            newParty.status, newParty.mergedIntoPartyName,
            newParty.createdById, newParty.createdByName, newParty.createdAt,
            newParty.mergedById, newParty.mergedByName, newParty.mergedAt
          ]
        );
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        data.returnCustomParties.push(newParty);
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "CUSTOM_PARTY_ADDED", partyName: newParty.name });
      res.json({ success: true, resolvedName: newParty.name, party: newParty });
    } catch (err) {
      console.error("POST /api/returns/custom-parties error:", err.message);
      res.status(500).json({ success: false, error: "Failed to save new party." });
    }
  });

  router.post("/custom-items", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const cleanName = String(req.body?.name || "").trim();
      const rawCat = String(req.body?.category || "").trim();
      const category = normalizeFgCategoryValue(rawCat, cleanName) || rawCat || "General";
      const unit = String(req.body?.unit || "Pcs").trim() || "Pcs";
      if (!cleanName) {
        return res.status(400).json({ success: false, error: "Item Name is required." });
      }

      const masters = await fetchExistingDbMasters();
      const existingOfficial = (masters.officialItems || []).find(i => i.name.toLowerCase() === cleanName.toLowerCase());
      if (existingOfficial) {
        return res.json({
          success: true,
          alreadyExists: true,
          resolvedName: existingOfficial.name,
          resolvedCategory: existingOfficial.category || category,
          message: `Item "${existingOfficial.name}" already exists in main FG catalog and has been selected.`
        });
      }

      const existingCustom = (masters.customItems || []).find(ci => ci.name.toLowerCase() === cleanName.toLowerCase());
      if (existingCustom) {
        const resolvedName = existingCustom.status === "merged" && existingCustom.mergedIntoItemName
          ? existingCustom.mergedIntoItemName
          : existingCustom.name;
        const resolvedCategory = existingCustom.status === "merged" && existingCustom.mergedIntoCategory
          ? existingCustom.mergedIntoCategory
          : existingCustom.category;
        return res.json({
          success: true,
          alreadyExists: true,
          resolvedName,
          resolvedCategory: resolvedCategory || category,
          item: existingCustom,
          message: existingCustom.status === "merged"
            ? `Item "${existingCustom.name}" was already merged into "${resolvedName}".`
            : `Item "${existingCustom.name}" is already in pending custom list and has been selected.`
        });
      }

      const now = new Date().toISOString();
      const newItem = {
        id: `ret-ci-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
        name: cleanName,
        category,
        unit,
        status: "pending",
        mergedIntoItemName: "",
        mergedIntoCategory: "",
        createdById: req.returnUser.id,
        createdByName: req.returnUser.name,
        createdAt: now,
        mergedById: "",
        mergedByName: "",
        mergedAt: ""
      };

      if (isPg()) {
        await getPool().query(
          `INSERT INTO return_custom_items (
            "id", "name", "category", "unit", "status", "mergedIntoItemName", "mergedIntoCategory",
            "createdById", "createdByName", "createdAt", "mergedById", "mergedByName", "mergedAt"
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            newItem.id, newItem.name, newItem.category, newItem.unit, newItem.status,
            newItem.mergedIntoItemName, newItem.mergedIntoCategory,
            newItem.createdById, newItem.createdByName, newItem.createdAt,
            newItem.mergedById, newItem.mergedByName, newItem.mergedAt
          ]
        );
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        data.returnCustomItems.push(newItem);
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "CUSTOM_ITEM_ADDED", itemName: newItem.name });
      res.json({ success: true, resolvedName: newItem.name, resolvedCategory: newItem.category, item: newItem });
    } catch (err) {
      console.error("POST /api/returns/custom-items error:", err.message);
      res.status(500).json({ success: false, error: "Failed to save new item." });
    }
  });

  router.put("/custom-parties/:id", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const { id } = req.params;
      const cleanName = String(req.body?.name || "").trim();
      const city = String(req.body?.city || "").trim();
      const state = String(req.body?.state || "").trim();
      const phone = String(req.body?.phone || "").trim();
      if (!cleanName) {
        return res.status(400).json({ success: false, error: "Party Name cannot be empty." });
      }

      let updatedParty = null;
      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const curRes = await client.query(`SELECT * FROM return_custom_parties WHERE "id" = $1 FOR UPDATE`, [id]);
          const cur = curRes.rows[0];
          if (!cur) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Custom party not found." });
          }
          if (cur.status !== "pending") {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: "Already merged or approved parties cannot be renamed here." });
          }
          const updRes = await client.query(
            `UPDATE return_custom_parties SET "name" = $1, "city" = $2, "state" = $3, "phone" = $4 WHERE "id" = $5 RETURNING *`,
            [cleanName, city, state, phone, id]
          );
          updatedParty = updRes.rows[0];
          if (cur.name.trim().toLowerCase() !== cleanName.toLowerCase() || cur.name.trim() !== cleanName) {
            await client.query(
              `UPDATE return_batches SET "partyName" = $1 WHERE LOWER(TRIM("partyName")) = LOWER(TRIM($2))`,
              [cleanName, cur.name]
            );
            await client.query(
              `UPDATE return_notifications SET "partyName" = $1 WHERE LOWER(TRIM("partyName")) = LOWER(TRIM($2))`,
              [cleanName, cur.name]
            );
          }
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const idx = (data.returnCustomParties || []).findIndex(c => c.id === id);
        if (idx === -1) return res.status(404).json({ success: false, error: "Custom party not found." });
        const cur = data.returnCustomParties[idx];
        if (cur.status !== "pending") {
          return res.status(400).json({ success: false, error: "Already merged or approved parties cannot be renamed here." });
        }
        const oldLower = String(cur.name || "").trim().toLowerCase();
        updatedParty = { ...cur, name: cleanName, city, state, phone };
        data.returnCustomParties[idx] = updatedParty;
        data.returnBatches = (data.returnBatches || []).map(b =>
          String(b.partyName || "").trim().toLowerCase() === oldLower ? { ...b, partyName: cleanName } : b
        );
        data.returnNotifications = (data.returnNotifications || []).map(n =>
          String(n.partyName || "").trim().toLowerCase() === oldLower ? { ...n, partyName: cleanName } : n
        );
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "CUSTOM_PARTY_UPDATED", partyId: id });
      res.json({ success: true, party: updatedParty });
    } catch (err) {
      console.error("PUT /api/returns/custom-parties/:id error:", err.message);
      res.status(500).json({ success: false, error: "Failed to update new party." });
    }
  });

  router.put("/custom-items/:id", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const { id } = req.params;
      const cleanName = String(req.body?.name || "").trim();
      const rawCat = String(req.body?.category || "").trim();
      const category = normalizeFgCategoryValue(rawCat, cleanName) || rawCat || "General";
      const unit = String(req.body?.unit || "Pcs").trim() || "Pcs";
      if (!cleanName) {
        return res.status(400).json({ success: false, error: "Item Name cannot be empty." });
      }

      let updatedItem = null;
      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const curRes = await client.query(`SELECT * FROM return_custom_items WHERE "id" = $1 FOR UPDATE`, [id]);
          const cur = curRes.rows[0];
          if (!cur) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Custom item not found." });
          }
          if (cur.status !== "pending") {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: "Already merged or approved items cannot be renamed here." });
          }
          const updRes = await client.query(
            `UPDATE return_custom_items SET "name" = $1, "category" = $2, "unit" = $3 WHERE "id" = $4 RETURNING *`,
            [cleanName, category, unit, id]
          );
          updatedItem = updRes.rows[0];
          await client.query(
            `UPDATE return_batch_items SET
              "itemName" = $1,
              "displayItemName" = CASE
                WHEN COALESCE(TRIM("aliasName"), '') <> '' THEN TRIM("aliasName") || '/' || $1
                ELSE $1
              END,
              "category" = $2,
              "updatedAt" = $3
             WHERE LOWER(TRIM("itemName")) = LOWER(TRIM($4))`,
            [cleanName, category, new Date().toISOString(), cur.name]
          );
          await client.query(
            `UPDATE return_item_aliases SET
              "canonicalItemName" = $1,
              "displayName" = TRIM("aliasName") || '/' || $1,
              "category" = $2
             WHERE LOWER(TRIM("canonicalItemName")) = LOWER(TRIM($3))`,
            [cleanName, category, cur.name]
          );
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const idx = (data.returnCustomItems || []).findIndex(c => c.id === id);
        if (idx === -1) return res.status(404).json({ success: false, error: "Custom item not found." });
        const cur = data.returnCustomItems[idx];
        if (cur.status !== "pending") {
          return res.status(400).json({ success: false, error: "Already merged or approved items cannot be renamed here." });
        }
        const oldLower = String(cur.name || "").trim().toLowerCase();
        updatedItem = { ...cur, name: cleanName, category, unit };
        data.returnCustomItems[idx] = updatedItem;
        const now = new Date().toISOString();
        data.returnBatchItems = (data.returnBatchItems || []).map(it => {
          if (String(it.itemName || "").trim().toLowerCase() === oldLower) {
            return {
              ...it,
              itemName: cleanName,
              displayItemName: it.aliasName ? formatAliasDisplayName(it.aliasName, cleanName) : cleanName,
              category,
              updatedAt: now
            };
          }
          return it;
        });
        data.returnItemAliases = (data.returnItemAliases || []).map(al => {
          if (String(al.canonicalItemName || "").trim().toLowerCase() === oldLower) {
            return {
              ...al,
              canonicalItemName: cleanName,
              displayName: formatAliasDisplayName(al.aliasName, cleanName),
              category
            };
          }
          return al;
        });
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "CUSTOM_ITEM_UPDATED", itemId: id });
      res.json({ success: true, item: updatedItem });
    } catch (err) {
      console.error("PUT /api/returns/custom-items/:id error:", err.message);
      res.status(500).json({ success: false, error: "Failed to update new item." });
    }
  });

  router.post("/item-aliases", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const rawCanonical = String(req.body?.canonicalItemName || "").trim();
      const rawAlias = String(req.body?.aliasName || "").trim();
      const propagateAll = req.body?.propagateAll !== false;
      if (!rawCanonical || !rawAlias) {
        return res.status(400).json({ success: false, error: "Existing Item Name and Different/Alias Name are required." });
      }
      const masters = await fetchExistingDbMasters();
      const matched = (masters.items || []).find(i => i.name.toLowerCase() === rawCanonical.toLowerCase());
      if (!matched) {
        return res.status(400).json({ success: false, error: `Item "${rawCanonical}" was not found.` });
      }

      const cleanAlias = extractAliasPart(rawAlias, matched.name);
      const displayName = formatAliasDisplayName(cleanAlias, matched.name);
      if (!cleanAlias) {
        return res.status(400).json({ success: false, error: "Different/Alias Name cannot be empty." });
      }

      const existing = (masters.aliases || []).find(
        a => a.canonicalItemName.toLowerCase() === matched.name.toLowerCase() &&
          a.aliasName.toLowerCase() === cleanAlias.toLowerCase()
      );
      if (existing) {
        if (propagateAll) {
          const now = new Date().toISOString();
          if (isPg()) {
            await getPool().query(
              `UPDATE return_batch_items SET
                "itemName" = $1, "aliasName" = $2, "displayItemName" = $3, "updatedAt" = $4
               WHERE LOWER(TRIM("itemName")) = LOWER(TRIM($1))
                 AND COALESCE(TRIM("aliasName"), '') = ''`,
              [matched.name, cleanAlias, displayName, now]
            );
          } else {
            const data = readLocalJson();
            ensureLocalReturnData(data);
            data.returnBatchItems = (data.returnBatchItems || []).map(it =>
              String(it.itemName || "").trim().toLowerCase() === matched.name.toLowerCase() && !String(it.aliasName || "").trim()
                ? { ...it, itemName: matched.name, aliasName: cleanAlias, displayItemName: displayName, updatedAt: now }
                : it
            );
            writeLocalJson(data);
          }
          broadcastReturnEvent({ action: "ITEM_ALIAS_PROPAGATED", displayName });
        }
        return res.json({ success: true, alreadyExists: true, alias: existing });
      }

      const now = new Date().toISOString();
      const aliasRow = {
        id: `ret-alias-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
        aliasName: cleanAlias,
        canonicalItemName: matched.name,
        displayName,
        category: matched.category || "",
        createdById: req.returnUser.id,
        createdByName: req.returnUser.name,
        createdAt: now
      };

      if (isPg()) {
        await getPool().query(
          `INSERT INTO return_item_aliases ("id", "aliasName", "canonicalItemName", "displayName", "category", "createdById", "createdByName", "createdAt")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            aliasRow.id, aliasRow.aliasName, aliasRow.canonicalItemName, aliasRow.displayName,
            aliasRow.category, aliasRow.createdById, aliasRow.createdByName, aliasRow.createdAt
          ]
        );
        if (propagateAll) {
          await getPool().query(
            `UPDATE return_batch_items SET
              "itemName" = $1, "aliasName" = $2, "displayItemName" = $3, "updatedAt" = $4
             WHERE LOWER(TRIM("itemName")) = LOWER(TRIM($1))
               AND COALESCE(TRIM("aliasName"), '') = ''`,
            [matched.name, cleanAlias, displayName, now]
          );
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        data.returnItemAliases.push(aliasRow);
        if (propagateAll) {
          data.returnBatchItems = (data.returnBatchItems || []).map(it =>
            String(it.itemName || "").trim().toLowerCase() === matched.name.toLowerCase() && !String(it.aliasName || "").trim()
              ? { ...it, itemName: matched.name, aliasName: cleanAlias, displayItemName: displayName, updatedAt: now }
              : it
          );
        }
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "ITEM_ALIAS_ADDED", displayName: aliasRow.displayName });
      res.json({ success: true, alias: aliasRow });
    } catch (err) {
      console.error("POST /api/returns/item-aliases error:", err.message);
      res.status(500).json({ success: false, error: "Failed to save item alias." });
    }
  });

  router.put("/item-aliases/:id", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const { id } = req.params;
      const rawCanonical = String(req.body?.canonicalItemName || "").trim();
      const rawAlias = String(req.body?.aliasName || "").trim();
      if (!rawAlias) {
        return res.status(400).json({ success: false, error: "Different/Alias Name cannot be empty." });
      }

      const masters = await fetchExistingDbMasters();
      let updatedAlias = null;

      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const curRes = await client.query(`SELECT * FROM return_item_aliases WHERE "id" = $1 FOR UPDATE`, [id]);
          const cur = curRes.rows[0];
          if (!cur) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Item alias not found." });
          }

          const targetCanonicalInput = rawCanonical || cur.canonicalItemName;
          const matched = (masters.items || []).find(i => i.name.toLowerCase() === targetCanonicalInput.toLowerCase());
          if (!matched) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: `Item "${targetCanonicalInput}" was not found.` });
          }

          const cleanAlias = extractAliasPart(rawAlias, matched.name);
          const displayName = formatAliasDisplayName(cleanAlias, matched.name);
          if (!cleanAlias) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: "Different/Alias Name cannot be empty." });
          }

          const updRes = await client.query(
            `UPDATE return_item_aliases SET
              "aliasName" = $1, "canonicalItemName" = $2, "displayName" = $3, "category" = $4
             WHERE "id" = $5 RETURNING *`,
            [cleanAlias, matched.name, displayName, matched.category || cur.category || "", id]
          );
          updatedAlias = updRes.rows[0];

          await client.query(
            `UPDATE return_batch_items SET
              "itemName" = $1, "aliasName" = $2, "displayItemName" = $3,
              "category" = COALESCE(NULLIF($4, ''), "category"),
              "updatedAt" = $5
             WHERE (LOWER(TRIM("itemName")) = LOWER(TRIM($6)) AND LOWER(TRIM(COALESCE("aliasName", ''))) = LOWER(TRIM($7)))
                OR (LOWER(TRIM("itemName")) = LOWER(TRIM($1)) AND COALESCE(TRIM("aliasName"), '') = '')`,
            [
              matched.name, cleanAlias, displayName, matched.category || "", new Date().toISOString(),
              cur.canonicalItemName, cur.aliasName
            ]
          );
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const idx = (data.returnItemAliases || []).findIndex(a => a.id === id);
        if (idx === -1) return res.status(404).json({ success: false, error: "Item alias not found." });
        const cur = data.returnItemAliases[idx];
        const targetCanonicalInput = rawCanonical || cur.canonicalItemName;
        const matched = (masters.items || []).find(i => i.name.toLowerCase() === targetCanonicalInput.toLowerCase());
        if (!matched) {
          return res.status(400).json({ success: false, error: `Item "${targetCanonicalInput}" was not found.` });
        }
        const cleanAlias = extractAliasPart(rawAlias, matched.name);
        const displayName = formatAliasDisplayName(cleanAlias, matched.name);
        if (!cleanAlias) {
          return res.status(400).json({ success: false, error: "Different/Alias Name cannot be empty." });
        }

        const oldCanonicalLower = String(cur.canonicalItemName || "").trim().toLowerCase();
        const oldAliasLower = String(cur.aliasName || "").trim().toLowerCase();
        const nextCanonicalLower = matched.name.toLowerCase();
        updatedAlias = {
          ...cur,
          aliasName: cleanAlias,
          canonicalItemName: matched.name,
          displayName,
          category: matched.category || cur.category || ""
        };
        data.returnItemAliases[idx] = updatedAlias;

        const now = new Date().toISOString();
        data.returnBatchItems = (data.returnBatchItems || []).map(it => {
          const itNameLower = String(it.itemName || "").trim().toLowerCase();
          const itAliasLower = String(it.aliasName || "").trim().toLowerCase();
          if (
            (itNameLower === oldCanonicalLower && itAliasLower === oldAliasLower) ||
            (itNameLower === nextCanonicalLower && !itAliasLower)
          ) {
            return {
              ...it,
              itemName: matched.name,
              aliasName: cleanAlias,
              displayItemName: displayName,
              category: matched.category || it.category,
              updatedAt: now
            };
          }
          return it;
        });
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "ITEM_ALIAS_UPDATED", aliasId: id });
      res.json({ success: true, alias: updatedAlias });
    } catch (err) {
      console.error("PUT /api/returns/item-aliases/:id error:", err.message);
      res.status(500).json({ success: false, error: "Failed to update item alias." });
    }
  });

  router.delete("/item-aliases/:id", requireReturnAuth, requireDepartment("return_dept"), async (req, res) => {
    try {
      const { id } = req.params;
      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const curRes = await client.query(`SELECT * FROM return_item_aliases WHERE "id" = $1`, [id]);
          const cur = curRes.rows[0];
          await client.query(`DELETE FROM return_item_aliases WHERE "id" = $1`, [id]);
          if (cur) {
            await client.query(
              `UPDATE return_batch_items SET
                "aliasName" = '', "displayItemName" = "itemName", "updatedAt" = $1
               WHERE LOWER(TRIM("itemName")) = LOWER(TRIM($2))
                 AND LOWER(TRIM(COALESCE("aliasName", ''))) = LOWER(TRIM($3))`,
              [new Date().toISOString(), cur.canonicalItemName, cur.aliasName]
            );
          }
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const cur = (data.returnItemAliases || []).find(a => a.id === id);
        data.returnItemAliases = (data.returnItemAliases || []).filter(a => a.id !== id);
        if (cur) {
          const now = new Date().toISOString();
          const cLower = String(cur.canonicalItemName || "").trim().toLowerCase();
          const aLower = String(cur.aliasName || "").trim().toLowerCase();
          data.returnBatchItems = (data.returnBatchItems || []).map(it => {
            if (
              String(it.itemName || "").trim().toLowerCase() === cLower &&
              String(it.aliasName || "").trim().toLowerCase() === aLower
            ) {
              return { ...it, aliasName: "", displayItemName: it.itemName, updatedAt: now };
            }
            return it;
          });
        }
        writeLocalJson(data);
      }
      broadcastReturnEvent({ action: "ITEM_ALIAS_DELETED", aliasId: id });
      res.json({ success: true });
    } catch (err) {
      console.error("DELETE /api/returns/item-aliases/:id error:", err.message);
      res.status(500).json({ success: false, error: "Failed to delete item alias." });
    }
  });

  router.post("/admin/merge-party", requireSuperAdmin, async (req, res) => {
    try {
      const customPartyId = String(req.body?.customPartyId || "").trim();
      const rawTargetName = String(req.body?.targetPartyName || "").trim();
      if (!customPartyId || !rawTargetName) {
        return res.status(400).json({ success: false, error: "Custom Party and Existing Target Party are required." });
      }
      const adminIdentifier = String(req.headers["x-admin-id"] || req.query.adminId || req.body?.adminId || "").trim();
      const adminUser = await resolveSuperAdminUser(adminIdentifier);
      const masters = await fetchExistingDbMasters();
      const targetParty = (masters.officialParties || []).find(p => p.name.toLowerCase() === rawTargetName.toLowerCase());
      if (!targetParty) {
        return res.status(400).json({ success: false, error: `Existing Party "${rawTargetName}" was not found in CRM database.` });
      }

      const now = new Date().toISOString();
      let mergedCount = 0;

      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const cpRes = await client.query(`SELECT * FROM return_custom_parties WHERE "id" = $1 FOR UPDATE`, [customPartyId]);
          const customParty = cpRes.rows[0];
          if (!customParty) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Custom party entry not found." });
          }

          const updBatches = await client.query(
            `UPDATE return_batches SET "partyName" = $1 WHERE LOWER(TRIM("partyName")) = LOWER(TRIM($2))`,
            [targetParty.name, customParty.name]
          );
          mergedCount = updBatches.rowCount || 0;

          await client.query(
            `UPDATE return_notifications SET "partyName" = $1 WHERE LOWER(TRIM("partyName")) = LOWER(TRIM($2))`,
            [targetParty.name, customParty.name]
          );

          await client.query(
            `UPDATE return_custom_parties SET
              "status" = 'merged', "mergedIntoPartyName" = $1,
              "mergedById" = $2, "mergedByName" = $3, "mergedAt" = $4
             WHERE "id" = $5`,
            [targetParty.name, adminUser?.id || "u-admin", adminUser?.name || "Super Admin", now, customPartyId]
          );
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const cp = (data.returnCustomParties || []).find(c => c.id === customPartyId);
        if (!cp) return res.status(404).json({ success: false, error: "Custom party entry not found." });

        const oldLower = String(cp.name || "").trim().toLowerCase();
        data.returnBatches = (data.returnBatches || []).map(b => {
          if (String(b.partyName || "").trim().toLowerCase() === oldLower) {
            mergedCount += 1;
            return { ...b, partyName: targetParty.name };
          }
          return b;
        });
        data.returnNotifications = (data.returnNotifications || []).map(n =>
          String(n.partyName || "").trim().toLowerCase() === oldLower ? { ...n, partyName: targetParty.name } : n
        );
        cp.status = "merged";
        cp.mergedIntoPartyName = targetParty.name;
        cp.mergedById = adminUser?.id || "u-admin";
        cp.mergedByName = adminUser?.name || "Super Admin";
        cp.mergedAt = now;
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "CUSTOM_PARTY_MERGED", targetPartyName: targetParty.name });
      res.json({ success: true, targetPartyName: targetParty.name, updatedBatches: mergedCount });
    } catch (err) {
      console.error("POST /api/returns/admin/merge-party error:", err.message);
      res.status(500).json({ success: false, error: "Failed to merge custom party." });
    }
  });

  router.post("/admin/promote-party", requireSuperAdmin, async (req, res) => {
    try {
      const customPartyId = String(req.body?.customPartyId || "").trim();
      if (!customPartyId) {
        return res.status(400).json({ success: false, error: "customPartyId is required." });
      }
      const adminIdentifier = String(req.headers["x-admin-id"] || req.query.adminId || req.body?.adminId || "").trim();
      const adminUser = await resolveSuperAdminUser(adminIdentifier);
      const now = new Date().toISOString();

      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const cpRes = await client.query(`SELECT * FROM return_custom_parties WHERE "id" = $1 FOR UPDATE`, [customPartyId]);
          const cp = cpRes.rows[0];
          if (!cp) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Custom party entry not found." });
          }
          await client.query(
            `INSERT INTO crm_parties ("name", "id", "phone", "city", "state", "status", "createdAt")
             VALUES ($1, $1, $2, $3, $4, 'active', $5)
             ON CONFLICT ("name") DO NOTHING`,
            [cp.name.trim(), cp.phone || "", cp.city || "", cp.state || "", now]
          );
          await client.query(
            `UPDATE return_custom_parties SET
              "status" = 'promoted', "mergedIntoPartyName" = $1,
              "mergedById" = $2, "mergedByName" = $3, "mergedAt" = $4
             WHERE "id" = $5`,
            [cp.name.trim(), adminUser?.id || "u-admin", adminUser?.name || "Super Admin", now, customPartyId]
          );
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const cp = (data.returnCustomParties || []).find(c => c.id === customPartyId);
        if (!cp) return res.status(404).json({ success: false, error: "Custom party entry not found." });
        data.crmParties = data.crmParties || [];
        if (!data.crmParties.some(p => String(p.name || "").trim().toLowerCase() === cp.name.trim().toLowerCase())) {
          data.crmParties.push({
            id: cp.name.trim(),
            name: cp.name.trim(),
            phone: cp.phone || "",
            city: cp.city || "",
            state: cp.state || "",
            status: "active",
            createdAt: now
          });
        }
        cp.status = "promoted";
        cp.mergedIntoPartyName = cp.name.trim();
        cp.mergedById = adminUser?.id || "u-admin";
        cp.mergedByName = adminUser?.name || "Super Admin";
        cp.mergedAt = now;
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "CUSTOM_PARTY_PROMOTED" });
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/returns/admin/promote-party error:", err.message);
      res.status(500).json({ success: false, error: "Failed to add custom party to CRM database." });
    }
  });

  router.post("/admin/merge-item", requireSuperAdmin, async (req, res) => {
    try {
      const customItemId = String(req.body?.customItemId || "").trim();
      const rawTargetName = String(req.body?.targetItemName || "").trim();
      const keepAsAlias = Boolean(req.body?.keepAsAlias);
      if (!customItemId || !rawTargetName) {
        return res.status(400).json({ success: false, error: "Custom Item and Existing Target Item are required." });
      }

      const adminIdentifier = String(req.headers["x-admin-id"] || req.query.adminId || req.body?.adminId || "").trim();
      const adminUser = await resolveSuperAdminUser(adminIdentifier);
      const masters = await fetchExistingDbMasters();
      const targetItem = (masters.officialItems || []).find(i => i.name.toLowerCase() === rawTargetName.toLowerCase());
      if (!targetItem) {
        return res.status(400).json({ success: false, error: `Existing FG Item "${rawTargetName}" was not found in Item Catalog.` });
      }

      const now = new Date().toISOString();
      let updatedRows = 0;

      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const ciRes = await client.query(`SELECT * FROM return_custom_items WHERE "id" = $1 FOR UPDATE`, [customItemId]);
          const customItem = ciRes.rows[0];
          if (!customItem) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Custom item entry not found." });
          }

          const nextAlias = keepAsAlias ? customItem.name.trim() : "";
          const nextDisplay = keepAsAlias
            ? formatAliasDisplayName(customItem.name, targetItem.name)
            : targetItem.name;

          const updItems = await client.query(
            `UPDATE return_batch_items SET
              "itemName" = $1,
              "aliasName" = $2,
              "displayItemName" = $3,
              "category" = COALESCE(NULLIF($4, ''), "category"),
              "updatedAt" = $5
             WHERE LOWER(TRIM("itemName")) = LOWER(TRIM($6))`,
            [targetItem.name, nextAlias, nextDisplay, targetItem.category || "", now, customItem.name]
          );
          updatedRows = updItems.rowCount || 0;

          if (keepAsAlias && nextAlias) {
            const alCheck = await client.query(
              `SELECT "id" FROM return_item_aliases WHERE LOWER(TRIM("aliasName")) = LOWER(TRIM($1)) AND LOWER(TRIM("canonicalItemName")) = LOWER(TRIM($2)) LIMIT 1`,
              [nextAlias, targetItem.name]
            );
            if (alCheck.rows.length === 0) {
              await client.query(
                `INSERT INTO return_item_aliases ("id", "aliasName", "canonicalItemName", "displayName", "category", "createdById", "createdByName", "createdAt")
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
                [
                  `ret-alias-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
                  nextAlias, targetItem.name, nextDisplay, targetItem.category || "",
                  adminUser?.id || "u-admin", adminUser?.name || "Super Admin", now
                ]
              );
            }
          }

          await client.query(
            `UPDATE return_custom_items SET
              "status" = 'merged', "mergedIntoItemName" = $1, "mergedIntoCategory" = $2,
              "mergedById" = $3, "mergedByName" = $4, "mergedAt" = $5
             WHERE "id" = $6`,
            [targetItem.name, targetItem.category || "", adminUser?.id || "u-admin", adminUser?.name || "Super Admin", now, customItemId]
          );
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const ci = (data.returnCustomItems || []).find(c => c.id === customItemId);
        if (!ci) return res.status(404).json({ success: false, error: "Custom item entry not found." });

        const oldLower = String(ci.name || "").trim().toLowerCase();
        const nextAlias = keepAsAlias ? ci.name.trim() : "";
        const nextDisplay = keepAsAlias ? formatAliasDisplayName(ci.name, targetItem.name) : targetItem.name;

        data.returnBatchItems = (data.returnBatchItems || []).map(it => {
          if (String(it.itemName || "").trim().toLowerCase() === oldLower) {
            updatedRows += 1;
            return {
              ...it,
              itemName: targetItem.name,
              aliasName: nextAlias,
              displayItemName: nextDisplay,
              category: targetItem.category || it.category,
              updatedAt: now
            };
          }
          return it;
        });

        if (keepAsAlias && nextAlias) {
          const existsAl = (data.returnItemAliases || []).some(
            a => a.aliasName.toLowerCase() === nextAlias.toLowerCase() && a.canonicalItemName.toLowerCase() === targetItem.name.toLowerCase()
          );
          if (!existsAl) {
            data.returnItemAliases.push({
              id: `ret-alias-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
              aliasName: nextAlias,
              canonicalItemName: targetItem.name,
              displayName: nextDisplay,
              category: targetItem.category || "",
              createdById: adminUser?.id || "u-admin",
              createdByName: adminUser?.name || "Super Admin",
              createdAt: now
            });
          }
        }

        ci.status = "merged";
        ci.mergedIntoItemName = targetItem.name;
        ci.mergedIntoCategory = targetItem.category || "";
        ci.mergedById = adminUser?.id || "u-admin";
        ci.mergedByName = adminUser?.name || "Super Admin";
        ci.mergedAt = now;
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "CUSTOM_ITEM_MERGED", targetItemName: targetItem.name });
      res.json({ success: true, targetItemName: targetItem.name, updatedRows });
    } catch (err) {
      console.error("POST /api/returns/admin/merge-item error:", err.message);
      res.status(500).json({ success: false, error: "Failed to merge custom item." });
    }
  });

  router.post("/admin/promote-item", requireSuperAdmin, async (req, res) => {
    try {
      const customItemId = String(req.body?.customItemId || "").trim();
      if (!customItemId) {
        return res.status(400).json({ success: false, error: "customItemId is required." });
      }
      const adminIdentifier = String(req.headers["x-admin-id"] || req.query.adminId || req.body?.adminId || "").trim();
      const adminUser = await resolveSuperAdminUser(adminIdentifier);
      const now = new Date().toISOString();

      if (isPg()) {
        const client = await getPool().connect();
        try {
          await client.query("BEGIN");
          const ciRes = await client.query(`SELECT * FROM return_custom_items WHERE "id" = $1 FOR UPDATE`, [customItemId]);
          const ci = ciRes.rows[0];
          if (!ci) {
            await client.query("ROLLBACK");
            return res.status(404).json({ success: false, error: "Custom item entry not found." });
          }
          const existingCheck = await client.query(
            `SELECT "id", "name" FROM items WHERE LOWER(TRIM("name")) = LOWER(TRIM($1)) LIMIT 1`,
            [ci.name]
          );
          if (existingCheck.rows.length === 0) {
            await client.query(
              `INSERT INTO items ("id", "name", "category", "itemType", "unit", "currentStock", "createdBy")
               VALUES ($1, $2, $3, 'FG', $4, 0, $5)`,
              [
                `item-fg-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
                ci.name.trim(),
                ci.category || "General",
                ci.unit || "Pcs",
                adminUser?.name || "Super Admin"
              ]
            );
          }
          await client.query(
            `UPDATE return_custom_items SET
              "status" = 'promoted', "mergedIntoItemName" = $1, "mergedIntoCategory" = $2,
              "mergedById" = $3, "mergedByName" = $4, "mergedAt" = $5
             WHERE "id" = $6`,
            [ci.name.trim(), ci.category || "General", adminUser?.id || "u-admin", adminUser?.name || "Super Admin", now, customItemId]
          );
          await client.query("COMMIT");
        } catch (txErr) {
          await client.query("ROLLBACK").catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const ci = (data.returnCustomItems || []).find(c => c.id === customItemId);
        if (!ci) return res.status(404).json({ success: false, error: "Custom item entry not found." });
        data.items = data.items || [];
        if (!data.items.some(i => String(i.name || "").trim().toLowerCase() === ci.name.trim().toLowerCase())) {
          data.items.push({
            id: `item-fg-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
            name: ci.name.trim(),
            category: ci.category || "General",
            itemType: "FG",
            unit: ci.unit || "Pcs",
            currentStock: 0,
            createdBy: adminUser?.name || "Super Admin"
          });
        }
        ci.status = "promoted";
        ci.mergedIntoItemName = ci.name.trim();
        ci.mergedIntoCategory = ci.category || "General";
        ci.mergedById = adminUser?.id || "u-admin";
        ci.mergedByName = adminUser?.name || "Super Admin";
        ci.mergedAt = now;
        writeLocalJson(data);
      }

      broadcastReturnEvent({ action: "CUSTOM_ITEM_PROMOTED" });
      res.json({ success: true });
    } catch (err) {
      console.error("POST /api/returns/admin/promote-item error:", err.message);
      res.status(500).json({ success: false, error: "Failed to add custom item to catalog." });
    }
  });

  // Admin Table Comparison: Aggregates Return & Rejection strictly by canonical itemName (e.g. Dc104 only)
  // and compares against main Item Catalog & IMS Stock table
  router.get("/admin/compare-stock", requireSuperAdmin, async (req, res) => {
    try {
      const masters = await fetchExistingDbMasters();
      const officialMap = new Map((masters.officialItems || []).map(i => [i.name.toLowerCase(), i]));

      let returnRows = [];
      let imsStockMap = new Map();

      if (isPg()) {
        const pool = getPool();
        const [retRes, imsRes] = await Promise.all([
          pool.query(`
            SELECT
              rbi."itemName",
              rbi."displayItemName",
              rbi."category",
              rbi."customerQty",
              rbi."qtyReceived",
              rbi."qty",
              rbi."owQty",
              rbi."rplcQty",
              rbi."ow",
              rb."status"
            FROM return_batch_items rbi
            JOIN return_batches rb ON rb."id" = rbi."batchId"
          `),
          pool.query(`
            SELECT
              LOWER(TRIM("itemName")) AS "key",
              MAX("itemName") AS "itemName",
              COALESCE(SUM("stockQty"), 0)::bigint AS "imsNetStock",
              COALESCE(SUM(CASE WHEN "stockQty" > 0 THEN "stockQty" ELSE 0 END), 0)::bigint AS "imsInward",
              COALESCE(SUM(CASE WHEN "stockQty" < 0 THEN ABS("stockQty") ELSE 0 END), 0)::bigint AS "imsOutward",
              COUNT(*)::int AS "txCount"
            FROM ims_transactions
            WHERE "itemName" IS NOT NULL AND TRIM("itemName") <> ''
            GROUP BY LOWER(TRIM("itemName"))
          `).catch(() => ({ rows: [] }))
        ]);
        returnRows = retRes.rows || [];
        for (const r of imsRes.rows || []) {
          imsStockMap.set(r.key, {
            itemName: r.itemName,
            imsNetStock: Number(r.imsNetStock) || 0,
            imsInward: Number(r.imsInward) || 0,
            imsOutward: Number(r.imsOutward) || 0,
            txCount: Number(r.txCount) || 0
          });
        }
      } else {
        const data = readLocalJson();
        ensureLocalReturnData(data);
        const batchStatusMap = new Map((data.returnBatches || []).map(b => [b.id, b.status]));
        returnRows = (data.returnBatchItems || []).map(rbi => ({
          ...rbi,
          status: batchStatusMap.get(rbi.batchId) || "draft"
        }));
        for (const tx of data.imsTransactions || []) {
          const k = String(tx.itemName || "").trim().toLowerCase();
          if (!k) continue;
          const prev = imsStockMap.get(k) || { itemName: tx.itemName, imsNetStock: 0, imsInward: 0, imsOutward: 0, txCount: 0 };
          const q = Number(tx.stockQty) || 0;
          prev.imsNetStock += q;
          if (q > 0) prev.imsInward += q;
          else if (q < 0) prev.imsOutward += Math.abs(q);
          prev.txCount += 1;
          imsStockMap.set(k, prev);
        }
      }

      const aggMap = new Map();
      for (const r of returnRows) {
        const canonical = String(r.itemName || "").trim();
        if (!canonical) continue;
        const key = canonical.toLowerCase();
        if (!aggMap.has(key)) {
          const off = officialMap.get(key);
          const ims = imsStockMap.get(key);
          aggMap.set(key, {
            itemName: off ? off.name : canonical,
            category: (off?.category || r.category || "General").trim(),
            existsInMasterCatalog: Boolean(off),
            returnDisplayNames: new Set(),
            draftQty: 0,
            pendingStoreQty: 0,
            takenInCustomerQty: 0,
            takenInOwQty: 0,
            takenInRplcQty: 0,
            takenInTotalQty: 0,
            returnTotalQty: 0,
            imsNetStock: ims ? ims.imsNetStock : 0,
            imsInward: ims ? ims.imsInward : 0,
            imsOutward: ims ? ims.imsOutward : 0,
            imsTxCount: ims ? ims.txCount : 0
          });
        }
        const entry = aggMap.get(key);
        const disp = String(r.displayItemName || canonical).trim();
        if (disp) entry.returnDisplayNames.add(disp);
        const qty = Number(r.qtyReceived ?? r.qty) || 0;
        const custQty = Number(r.customerQty) || 0;
        const parsedOw = parseNumericOwQty(r.owQty, r.ow);
        const owQty = Number.isFinite(parsedOw) && parsedOw >= 0 ? parsedOw : 0;
        const rplcQty = Math.max(0, qty - owQty);
        entry.returnTotalQty += qty;
        if (r.status === "draft") entry.draftQty += qty;
        else if (r.status === "submitted") entry.pendingStoreQty += qty;
        else if (r.status === "taken_in") {
          entry.takenInTotalQty += qty;
          entry.takenInCustomerQty += custQty;
          entry.takenInOwQty += owQty;
          entry.takenInRplcQty += rplcQty;
        }
      }

      const rows = Array.from(aggMap.values())
        .map(r => ({
          ...r,
          returnDisplayNames: Array.from(r.returnDisplayNames)
        }))
        .sort((a, b) => b.returnTotalQty - a.returnTotalQty || a.itemName.localeCompare(b.itemName));

      res.json({ success: true, rows });
    } catch (err) {
      console.error("GET /api/returns/admin/compare-stock error:", err.message);
      res.status(500).json({ success: false, error: "Failed to compare return items with stock table." });
    }
  });

  return router;
}
