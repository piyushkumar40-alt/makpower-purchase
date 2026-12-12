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
  return changed;
}

export async function setupReturnSystemPg(pool) {
  if (!pool) return;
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
        "category" TEXT NOT NULL,
        "qty" NUMERIC NOT NULL,
        "condition" TEXT NOT NULL,
        "remarks" TEXT,
        "addedById" TEXT,
        "addedByName" TEXT,
        "addedAt" TEXT,
        "updatedAt" TEXT
      );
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
    console.error("Return System PG setup warning:", err.message);
  }
}

export function createReturnSystemRouter({ getPool, isPg, readLocalJson, writeLocalJson }) {
  const router = express.Router();
  const returnSseClients = new Set();
  let pgInitPromise = null;
  let pgInitDone = false;

  router.use(async (req, res, next) => {
    if (isPg() && !pgInitDone) {
      try {
        if (!pgInitPromise) {
          pgInitPromise = setupReturnSystemPg(getPool())
            .then(() => { pgInitDone = true; })
            .catch(err => {
              pgInitPromise = null;
              throw err;
            });
        }
        await pgInitPromise;
      } catch (err) {
        console.error("Return System lazy PG init error:", err.message);
      }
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

  async function requireReturnAuth(req, res, next) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : (req.query.token || "");
    if (token) {
      const decoded = verifyToken(token);
      if (!decoded || !decoded.id) {
        return res.status(401).json({ success: false, error: "Authentication required for Return System." });
      }
      try {
        const user = await findUserById(decoded.id);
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
        return res.status(500).json({ success: false, error: "Authentication verification failed." });
      }
    }

    const adminIdentifier = String(req.headers["x-admin-id"] || req.query.adminId || req.body?.adminId || "").trim();
    if (adminIdentifier) {
      try {
        const adminRow = await resolveSuperAdminUser(adminIdentifier);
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
        return res.status(500).json({ success: false, error: "Authentication verification failed." });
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
      const [partiesRes, itemsRes] = await Promise.all([
        pool.query(`SELECT "name", "city", "state" FROM crm_parties WHERE "name" IS NOT NULL AND TRIM("name") <> '' ORDER BY "name" ASC`),
        pool.query(`SELECT "id", "name", "category", "itemType", "unit" FROM items WHERE "name" IS NOT NULL AND TRIM("name") <> '' ORDER BY "name" ASC`)
      ]);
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
            unit: r.unit || "Pcs"
          };
        });
      const categories = Array.from(new Set(fgItems.map(i => i.category).filter(Boolean))).sort((a, b) => a.localeCompare(b));
      return {
        parties: partiesRes.rows.map(r => ({
          name: String(r.name).trim(),
          city: r.city || "",
          state: r.state || ""
        })),
        items: fgItems,
        categories
      };
    }
    const data = readLocalJson();
    const parties = (data.crmParties || [])
      .filter(p => p && p.name && String(p.name).trim())
      .map(p => ({ name: String(p.name).trim(), city: p.city || "", state: p.state || "" }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const items = (data.items || [])
      .filter(i => i && i.name && String(i.name).trim() && isFinishedGoodItem(i))
      .map(i => {
        const name = String(i.name).trim();
        return {
          id: String(i.id),
          name,
          category: normalizeFgCategoryValue(i.category, name),
          itemType: String(i.itemType || i.type || "FG").trim(),
          unit: i.unit || "Pcs"
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const categories = Array.from(new Set(items.map(i => i.category).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    return { parties, items, categories };
  }

  async function validateAndNormalizeBatchPayload(body, requireAtLeastOneItem = false) {
    const { parties, items: dbItems } = await fetchExistingDbMasters();

    const partyMap = new Map();
    for (const p of parties) {
      partyMap.set(p.name.toLowerCase(), p.name);
    }

    const itemMap = new Map();
    for (const it of dbItems) {
      itemMap.set(it.name.toLowerCase(), it);
    }

    const rawParty = String(body.partyName || "").trim();
    const canonicalParty = partyMap.get(rawParty.toLowerCase());
    if (!canonicalParty) {
      return {
        error: rawParty
          ? `Party "${rawParty}" was not found in the existing database. Select a Party Name from the database list only.`
          : "Party Name is required and must be selected from the existing database."
      };
    }

    const replacementNo = String(body.replacementNo || "").trim();
    if (!replacementNo) {
      return { error: "Replacement No is required." };
    }

    const parcelQty = Number(body.parcelQty);
    if (!Number.isFinite(parcelQty) || parcelQty <= 0) {
      return { error: "Parcel / Carton Qty must be greater than 0." };
    }

    const receiveDate = String(body.receiveDate || "").trim();
    if (!receiveDate) {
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
      const matchedItem = itemMap.get(rawItemName.toLowerCase());
      if (!matchedItem) {
        return {
          error: rawItemName
            ? `Row ${idx + 1}: FG Item "${rawItemName}" was not found in the existing database. Select an FG Item Name from the database list only.`
            : `Row ${idx + 1}: FG Item Name is required and must be selected from the existing database.`
        };
      }

      const qty = Number(row.qty);
      if (!Number.isFinite(qty) || qty <= 0) {
        return { error: `Row ${idx + 1} (${matchedItem.name}): Qty must be greater than 0.` };
      }

      const rawCond = String(row.condition || "").trim().toLowerCase();
      if (rawCond !== "fresh" && rawCond !== "damage") {
        return { error: `Row ${idx + 1} (${matchedItem.name}): Item Condition must be Fresh or Damage.` };
      }

      const category = String(row.category || matchedItem.category || "").trim() || matchedItem.category || "General";

      normalizedItems.push({
        id: row.id && String(row.id).trim() ? String(row.id).trim() : `ret-item-${Date.now()}-${idx}-${crypto.randomBytes(3).toString("hex")}`,
        itemName: matchedItem.name,
        category,
        qty,
        condition: rawCond === "fresh" ? "Fresh" : "Damage",
        remarks: String(row.remarks || "").trim()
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
    const items = (itemsList || []).map(it => ({
      ...it,
      qty: Number(it.qty) || 0
    }));
    const freshQty = items.filter(i => i.condition === "Fresh").reduce((acc, i) => acc + i.qty, 0);
    const damageQty = items.filter(i => i.condition === "Damage").reduce((acc, i) => acc + i.qty, 0);
    return {
      ...safeBatch,
      parcelQty: Number(safeBatch.parcelQty) || 0,
      items,
      totalItemsCount: items.length,
      totalQty: freshQty + damageQty,
      freshQty,
      damageQty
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
            `SELECT * FROM return_batch_items WHERE "batchId" = ANY($1::text[]) ORDER BY "addedAt" ASC, "id" ASC`,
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
                "id", "batchId", "itemName", "category", "qty", "condition", "remarks",
                "addedById", "addedByName", "addedAt", "updatedAt"
              ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
              [
                row.id, row.batchId, row.itemName, row.category, row.qty,
                row.condition, row.remarks, row.addedById, row.addedByName, row.addedAt, row.updatedAt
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
          String(match.category || "").trim() === String(oldIt.category || "").trim() &&
          Number(match.qty) === Number(oldIt.qty) &&
          String(match.condition || "").trim() === String(oldIt.condition || "").trim() &&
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
      const isFinalSubmit = req.body?.action === "submit";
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
            const isUnchangedOld =
              prev &&
              String(prev.itemName || "").trim() === it.itemName &&
              String(prev.category || "").trim() === it.category &&
              Number(prev.qty) === Number(it.qty) &&
              String(prev.condition || "").trim() === it.condition &&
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
                "id", "batchId", "itemName", "category", "qty", "condition", "remarks",
                "addedById", "addedByName", "addedAt", "updatedAt"
              ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
              [
                row.id, row.batchId, row.itemName, row.category, row.qty,
                row.condition, row.remarks, row.addedById, row.addedByName, row.addedAt, row.updatedAt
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
          const isUnchangedOld =
            prev &&
            String(prev.itemName || "").trim() === it.itemName &&
            String(prev.category || "").trim() === it.category &&
            Number(prev.qty) === Number(it.qty) &&
            String(prev.condition || "").trim() === it.condition &&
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
          const itemsRes = await client.query(`SELECT * FROM return_batch_items WHERE "batchId" = $1`, [id]);
          if (itemsRes.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: "Add at least one item before Final Submit." });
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
        itemRows = data.returnBatchItems.filter(it => it.batchId === id);
        if (itemRows.length === 0) {
          return res.status(400).json({ success: false, error: "Add at least one item before Final Submit." });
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
    const { items: dbItems } = await fetchExistingDbMasters();
    const dbItemMap = new Map(dbItems.map(it => [it.name.toLowerCase(), it]));
    const incomingMap = new Map(incomingItems.map(it => [String(it.id || ""), it]));
    const diffs = [];
    const updatedItems = [];

    for (const oldIt of existingItems) {
      const patch = incomingMap.get(String(oldIt.id));
      if (!patch) {
        updatedItems.push(oldIt);
        continue;
      }
      const rawName = String(patch.itemName !== undefined ? patch.itemName : oldIt.itemName).trim();
      if (!rawName) {
        return { error: "Item Name cannot be empty." };
      }
      const dbMatch = dbItemMap.get(rawName.toLowerCase());
      const nextName = dbMatch ? dbMatch.name : rawName;
      const nextCategory = dbMatch
        ? (dbMatch.category || oldIt.category || "General")
        : String(patch.category || oldIt.category || "General").trim();

      const nextQty = Number(patch.qty !== undefined ? patch.qty : oldIt.qty);
      if (!Number.isFinite(nextQty) || nextQty <= 0) {
        return { error: `Item "${nextName}": Qty must be greater than 0.` };
      }

      const nameChanged = String(oldIt.itemName || "").trim() !== nextName;
      const qtyChanged = Number(oldIt.qty) !== nextQty;
      if (nameChanged) {
        diffs.push({
          kind: "name",
          itemId: oldIt.id,
          oldName: oldIt.itemName,
          newName: nextName,
          text: `Item renamed: "${oldIt.itemName}" → "${nextName}"`
        });
      }
      if (qtyChanged) {
        diffs.push({
          kind: "qty",
          itemId: oldIt.id,
          itemName: nextName,
          oldQty: Number(oldIt.qty),
          newQty: nextQty,
          text: `Qty changed (${nextName}): ${Number(oldIt.qty)} → ${nextQty}`
        });
      }

      updatedItems.push({
        ...oldIt,
        itemName: nextName,
        category: nextCategory,
        qty: nextQty,
        changed: nameChanged || qtyChanged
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

          const itemsRes = await client.query(`SELECT * FROM return_batch_items WHERE "batchId" = $1 ORDER BY "addedAt" ASC, "id" ASC`, [id]);
          const normResult = await normalizeStoreItemEdits(itemsRes.rows, incomingItems);
          if (normResult.error) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: normResult.error });
          }

          for (const it of normResult.updatedItems) {
            if (it.changed) {
              await client.query(
                `UPDATE return_batch_items SET "itemName" = $1, "category" = $2, "qty" = $3, "updatedAt" = $4 WHERE "id" = $5`,
                [it.itemName, it.category, it.qty, now, it.id]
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
          return { ...it, itemName: u.itemName, category: u.category, qty: u.qty, updatedAt: now };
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

          const itemsRes = await client.query(`SELECT * FROM return_batch_items WHERE "batchId" = $1 ORDER BY "addedAt" ASC, "id" ASC`, [id]);
          const normResult = await normalizeStoreItemEdits(itemsRes.rows, incomingItems);
          if (normResult.error) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, error: normResult.error });
          }

          for (const it of normResult.updatedItems) {
            if (it.changed) {
              await client.query(
                `UPDATE return_batch_items SET "itemName" = $1, "category" = $2, "qty" = $3, "updatedAt" = $4 WHERE "id" = $5`,
                [it.itemName, it.category, it.qty, now, it.id]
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
          return { ...it, itemName: u.itemName, category: u.category, qty: u.qty, updatedAt: now };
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

  return router;
}
