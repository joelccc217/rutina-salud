// API de Rutina + Salud + Productos. Express 5 + PostgreSQL. Sirve también el build de Angular.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const multer = require("multer");
const { Pool, types } = require("pg");

types.setTypeParser(1700, v => (v === null ? null : parseFloat(v))); // NUMERIC → number
types.setTypeParser(1082, v => v);                                   // DATE → 'YYYY-MM-DD'

const PORT = +process.env.PORT || 3000;
const INIT_USER = (process.env.APP_USER || "admin").trim().toLowerCase();
const INIT_PASSWORD = process.env.APP_PASSWORD || "";
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const UPLOADS = path.join(DATA_DIR, "uploads");
const WEB_DIR = process.env.WEB_DIR || path.join(__dirname, "..", "web", "dist", "web", "browser");
fs.mkdirSync(UPLOADS, { recursive: true });

if (!process.env.DATABASE_URL) { console.error("Falta DATABASE_URL"); process.exit(1); }

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
const q = (sql, params) => pool.query(sql, params).then(r => r.rows);
const one = async (sql, params) => (await q(sql, params))[0] || null;

/* ---------- Usuarios y sesión ---------- */
// Contraseñas con scrypt (sal aleatoria). Sesión: cookie firmada con HMAC que incluye usuario y versión;
// al cambiar la contraseña sube la versión y se cierran las demás sesiones.
let SECRET = "";
const sign = s => crypto.createHmac("sha256", SECRET).update(s).digest("hex");
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}
function checkPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored || "").split("$");
  if (alg !== "scrypt" || !saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(String(pw), Buffer.from(saltHex, "hex"), 64);
  const good = Buffer.from(hashHex, "hex");
  return good.length === hash.length && crypto.timingSafeEqual(good, hash);
}
const DUMMY_HASH = hashPassword(crypto.randomBytes(8).toString("hex"));
const makeToken = u => { const body = `${u.id}.${u.session_version}.${Date.now() + 90 * 864e5}`; return `${body}.${sign(body)}`; };
async function userFromToken(tok) {
  if (!tok) return null;
  const parts = String(tok).split(".");
  if (parts.length !== 4) return null;
  const [id, ver, exp, sig] = parts, good = sign(`${id}.${ver}.${exp}`);
  if (+exp < Date.now() || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  const u = await one("SELECT id, username, session_version FROM users WHERE id=$1", [+id]);
  return u && String(u.session_version) === ver ? u : null;
}
function getCookie(req, name) {
  for (const part of (req.headers.cookie || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
async function requireAuth(req, res, next) {
  try { req.user = await userFromToken(getCookie(req, "sess")); } catch (e) { return next(e); }
  req.user ? next() : res.status(401).json({ error: "no auth" });
}
const setSession = (req, res, u) =>
  res.cookie("sess", makeToken(u), { httpOnly: true, sameSite: "strict", secure: req.secure, maxAge: 90 * 864e5, path: "/" });

const fails = new Map();
const tooMany = ip => { const f = fails.get(ip); return f && f.n >= 5 && Date.now() - f.t < 15 * 60e3; };
function addFail(ip) { const f = fails.get(ip) || { n: 0, t: 0 }; if (Date.now() - f.t > 15 * 60e3) f.n = 0; f.n++; f.t = Date.now(); fails.set(ip, f); }

/* ---------- Utilidades ---------- */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const numOrNull = v => (v === "" || v === null || v === undefined || !isFinite(+v) ? null : +v);
const strOrNull = (v, max = 200) => (v === null || v === undefined || String(v).trim() === "" ? null : String(v).trim().slice(0, max));
const bad = (res, msg) => res.status(400).json({ error: msg });

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", true);
app.use((req, res, next) => { res.setHeader("X-Content-Type-Options", "nosniff"); next(); });

/* ---------- Health Connect (app Android "HC Webhook") ---------- */
// La app envía por POST lo nuevo de Health Connect. Se autentica con el encabezado x-api-key
// (token que se ve en Salud → Actividad automática). Va antes del JSON global por su límite mayor.
const TZ = process.env.APP_TZ || "America/Lima";
const SAMPLE_TYPES = { steps: "count", distance: "meters", active_calories: "calories" };
const intOrNull = v => (numOrNull(v) === null ? null : Math.round(+v));
const isoOrNull = v => { const d = new Date(v); return v && !isNaN(d) ? d.toISOString() : null; };
const hcToken = async () => (await one("SELECT value FROM settings WHERE key='_hc_token'"))?.value || null;

async function importHealth(b) {
  const c = await pool.connect();
  const n = { samples: 0, sessions: 0, weight: 0, deleted: 0 };
  try {
    await c.query("BEGIN");
    for (const [type, field] of Object.entries(SAMPLE_TYPES)) {
      for (const r of Array.isArray(b[type]) ? b[type] : []) {
        const s = isoOrNull(r?.start_time), e = isoOrNull(r?.end_time), v = numOrNull(r?.[field]);
        if (!s || !e || v === null) continue;
        const id = strOrNull(r.metadata?.id);
        await c.query(`INSERT INTO activity_samples (key, type, start_time, end_time, value, source, hc_id) VALUES ($1,$2,$3,$4,$5,$6,$7)
                       ON CONFLICT (key) DO UPDATE SET start_time=$3, end_time=$4, value=$5, source=$6`,
          [id ? "hc:" + id : `${type}|${s}`, type, s, e, v, strOrNull(r.metadata?.data_origin), id]);
        n.samples++;
      }
    }
    for (const r of Array.isArray(b.exercise) ? b.exercise : []) {
      const s = isoOrNull(r?.start_time), e = isoOrNull(r?.end_time);
      if (!s || !e) continue;
      const id = strOrNull(r.metadata?.id);
      await c.query(`INSERT INTO activity_sessions (key, kind, type, start_time, end_time, duration_s, steps, distance_m, avg_hr, source, hc_id)
                     VALUES ($1,'exercise',$2,$3,$4,$5,$6,$7,$8,$9,$10)
                     ON CONFLICT (key) DO UPDATE SET type=$2, start_time=$3, end_time=$4, duration_s=$5, steps=$6, distance_m=$7, avg_hr=$8, source=$9`,
        [id ? "hc:" + id : `exercise|${s}`, strOrNull(r.type, 60), s, e, intOrNull(r.duration_seconds), intOrNull(r.steps), numOrNull(r.distance_meters),
         intOrNull(r.avg_heart_rate_bpm), strOrNull(r.metadata?.data_origin), id]);
      n.sessions++;
    }
    for (const r of Array.isArray(b.sleep) ? b.sleep : []) {
      const e = isoOrNull(r?.session_end_time), dur = numOrNull(r?.duration_seconds);
      if (!e || dur === null) continue;
      const s = new Date(Date.parse(e) - dur * 1000).toISOString(), id = strOrNull(r.metadata?.id);
      await c.query(`INSERT INTO activity_sessions (key, kind, start_time, end_time, duration_s, source, hc_id) VALUES ($1,'sleep',$2,$3,$4,$5,$6)
                     ON CONFLICT (key) DO UPDATE SET start_time=$2, end_time=$3, duration_s=$4, source=$5`,
        [id ? "hc:" + id : `sleep|${e}`, s, e, Math.round(dur), strOrNull(r.metadata?.data_origin), id]);
      n.sessions++;
    }
    for (const r of Array.isArray(b.weight) ? b.weight : []) {
      const t = isoOrNull(r?.time), kg = numOrNull(r?.kilograms);
      if (!t || kg === null || kg < 30 || kg > 300) continue;
      await c.query(`INSERT INTO body_weight (date, kg) VALUES (($1::timestamptz AT TIME ZONE $3)::date, $2)
                     ON CONFLICT (date) DO UPDATE SET kg=$2`, [t, +kg.toFixed(1), TZ]);
      n.weight++;
    }
    const del = (Array.isArray(b.deleted) ? b.deleted : []).map(d => strOrNull(d?.id)).filter(Boolean);
    if (del.length) {
      n.deleted += (await c.query("DELETE FROM activity_samples WHERE hc_id = ANY($1)", [del])).rowCount;
      n.deleted += (await c.query("DELETE FROM activity_sessions WHERE hc_id = ANY($1)", [del])).rowCount;
    }
    await c.query(`INSERT INTO settings (key, value) VALUES ('_hc_last', $1) ON CONFLICT (key) DO UPDATE SET value=$1`,
      [JSON.stringify({ at: new Date().toISOString(), app: strOrNull(b.app_version, 40), ...n })]);
    await c.query("COMMIT");
  } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; }
  finally { c.release(); }
  return n;
}

app.post("/api/hc/webhook", express.json({ limit: "30mb" }), async (req, res) => {
  const ip = req.ip;
  if (tooMany(ip)) return res.status(429).json({ error: "Demasiados intentos" });
  const sent = String(req.get("x-api-key") || req.get("authorization")?.replace(/^Bearer\s+/i, "") || "");
  const tok = await hcToken();
  if (!tok || sent.length !== tok.length || !crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(tok))) {
    addFail(ip); return res.status(401).json({ error: "token inválido" });
  }
  if (!req.body || typeof req.body !== "object") return bad(res, "JSON inválido");
  res.json({ ok: true, ...(await importHealth(req.body)) });
});

app.use(express.json({ limit: "5mb" }));

app.get("/api/health", (req, res) => res.json({ ok: true }));

app.post("/api/login", async (req, res) => {
  const ip = req.ip;
  if (tooMany(ip)) return res.status(429).json({ error: "Demasiados intentos. Espera 15 minutos." });
  const username = String(req.body?.username || "").trim().toLowerCase();
  const u = await one("SELECT * FROM users WHERE username=$1", [username]);
  // Siempre se calcula un hash para no revelar por el tiempo si el usuario existe.
  const ok = checkPassword(req.body?.password || "", u ? u.pass_hash : DUMMY_HASH) && !!u;
  if (!ok) { addFail(ip); await new Promise(r => setTimeout(r, 400)); return res.status(401).json({ error: "Usuario o contraseña incorrectos" }); }
  fails.delete(ip);
  await q("UPDATE users SET last_login=now() WHERE id=$1", [u.id]);
  setSession(req, res, u);
  res.json({ username: u.username });
});
app.post("/api/logout", (req, res) => { res.clearCookie("sess", { path: "/" }); res.json({ ok: true }); });
app.get("/api/me", requireAuth, (req, res) => res.json({ username: req.user.username }));
app.post("/api/account/password", requireAuth, async (req, res) => {
  const { current, next } = req.body || {};
  const u = await one("SELECT * FROM users WHERE id=$1", [req.user.id]);
  if (!checkPassword(current || "", u.pass_hash)) return res.status(400).json({ error: "La contraseña actual no es correcta" });
  if (String(next || "").length < 8) return res.status(400).json({ error: "La nueva contraseña debe tener al menos 8 caracteres" });
  const nu = await one("UPDATE users SET pass_hash=$1, session_version=session_version+1 WHERE id=$2 RETURNING *", [hashPassword(next), u.id]);
  setSession(req, res, nu); // esta sesión sigue; las demás se cierran
  res.json({ ok: true });
});
app.post("/api/account/logout-all", requireAuth, async (req, res) => {
  await q("UPDATE users SET session_version=session_version+1 WHERE id=$1", [req.user.id]);
  res.clearCookie("sess", { path: "/" });
  res.json({ ok: true });
});

const api = express.Router();
api.use(requireAuth);

/* ---------- Rutina ---------- */
const setOut = r => ({ k: r.k, t: r.t, date: r.date, time: r.time, day: r.day, exId: r.ex_id, ex: r.ex, set: r.set_no, kg: r.kg, reps: r.reps, rpe: r.rpe === null || r.rpe === undefined ? null : +r.rpe });

api.get("/sets", async (req, res) => {
  res.json((await q("SELECT * FROM workout_sets ORDER BY t")).map(setOut));
});

async function upsertSet(e) {
  const [week, exId, n] = String(e.k || "").split("|");
  if (!DATE_RE.test(week) || !exId || !(+n > 0) || !DATE_RE.test(e.date || "")) return false;
  const rpe = numOrNull(e.rpe);
  await q(`INSERT INTO workout_sets (k, week_start, date, time, day, ex_id, ex, set_no, kg, reps, t, rpe)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,COALESCE($11::timestamptz, now()),$12)
           ON CONFLICT (k) DO UPDATE SET date=$3, time=$4, day=$5, ex=$7, kg=$9, reps=$10, t=COALESCE($11::timestamptz, now()), rpe=$12`,
    [e.k, week, e.date, strOrNull(e.time, 10), strOrNull(e.day), exId, strOrNull(e.ex), +n, numOrNull(e.kg), numOrNull(e.reps) === null ? null : Math.round(e.reps), e.t || null,
     rpe === null ? null : Math.max(1, Math.min(10, rpe))]);
  return true;
}
api.put("/sets", async (req, res) => { if (!(await upsertSet(req.body || {}))) return bad(res, "serie inválida"); res.json({ ok: true }); });
api.post("/sets/delete", async (req, res) => {
  const keys = Array.isArray(req.body?.keys) ? req.body.keys.map(String) : [];
  await q("DELETE FROM workout_sets WHERE k = ANY($1)", [keys]);
  res.json({ ok: true });
});
api.post("/sets/import", async (req, res) => {
  const log = Array.isArray(req.body?.log) ? req.body.log : [];
  let added = 0;
  for (const e of log) {
    const exists = await one("SELECT 1 FROM workout_sets WHERE k=$1", [e?.k]);
    if (!exists && (await upsertSet(e || {}))) added++;
  }
  res.json({ added });
});
api.post("/sets/clear", async (req, res) => { await q("DELETE FROM workout_sets"); res.json({ ok: true }); });

/* ---------- Salud ---------- */
api.get("/health-data", async (req, res) => {
  const from = DATE_RE.test(req.query.from || "") ? req.query.from : "1970-01-01";
  const [meals, water, weight, settings] = await Promise.all([
    q("SELECT id, date, name, protein, kcal, carbs, fat, slot, grams, product_id AS \"productId\", t FROM meals WHERE date >= $1 ORDER BY t", [from]),
    q("SELECT date, ml FROM water WHERE date >= $1", [from]),
    q("SELECT date, kg FROM body_weight ORDER BY date"),
    q("SELECT key, value FROM settings WHERE key NOT LIKE '\\_%'")
  ]);
  res.json({ meals, water, weight, settings: Object.fromEntries(settings.map(s => [s.key, s.value])) });
});
api.put("/meals/:id", async (req, res) => {
  const b = req.body || {};
  if (!UUID_RE.test(req.params.id) || !DATE_RE.test(b.date || "") || !strOrNull(b.name)) return bad(res, "comida inválida");
  const pid = UUID_RE.test(b.productId || "") ? b.productId : null;
  const slot = ["desayuno", "almuerzo", "cena", "snack"].includes(b.slot) ? b.slot : null;
  await q(`INSERT INTO meals (id, date, name, protein, kcal, grams, product_id, t, carbs, fat, slot) VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz, now()),$9,$10,$11)
           ON CONFLICT (id) DO UPDATE SET date=$2, name=$3, protein=$4, kcal=$5, grams=$6, product_id=$7, carbs=$9, fat=$10, slot=$11`,
    [req.params.id, b.date, strOrNull(b.name), numOrNull(b.protein) || 0, numOrNull(b.kcal) || 0, numOrNull(b.grams), pid, b.t || null,
     numOrNull(b.carbs) || 0, numOrNull(b.fat) || 0, slot]);
  res.json({ ok: true });
});
api.delete("/meals/:id", async (req, res) => {
  if (UUID_RE.test(req.params.id)) await q("DELETE FROM meals WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});
api.put("/water/:date", async (req, res) => {
  const ml = Math.max(0, Math.round(numOrNull(req.body?.ml) || 0));
  if (!DATE_RE.test(req.params.date)) return bad(res, "fecha inválida");
  await q("INSERT INTO water (date, ml) VALUES ($1,$2) ON CONFLICT (date) DO UPDATE SET ml=$2", [req.params.date, ml]);
  res.json({ ok: true });
});
api.put("/weight/:date", async (req, res) => {
  const kg = numOrNull(req.body?.kg);
  if (!DATE_RE.test(req.params.date)) return bad(res, "fecha inválida");
  if (kg === null) await q("DELETE FROM body_weight WHERE date=$1", [req.params.date]);
  else await q("INSERT INTO body_weight (date, kg) VALUES ($1,$2) ON CONFLICT (date) DO UPDATE SET kg=$2", [req.params.date, kg]);
  res.json({ ok: true });
});
api.put("/settings/:key", async (req, res) => {
  if (!/^[a-z][a-z0-9_]{0,40}$/.test(req.params.key)) return bad(res, "clave inválida");
  await q("INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2", [req.params.key, JSON.stringify(req.body?.value ?? null)]);
  res.json({ ok: true });
});

/* ---------- Actividad (Health Connect) ---------- */
api.get("/activity", async (req, res) => {
  const days = Math.min(400, Math.max(1, Math.round(numOrNull(req.query.days) || 30)));
  const [daily, sessions, last, cfg] = await Promise.all([
    q(`SELECT (start_time AT TIME ZONE $2)::date AS date,
         round(sum(value) FILTER (WHERE type='steps'))::int AS steps,
         round(sum(value) FILTER (WHERE type='distance'))::int AS distance_m,
         round(sum(value) FILTER (WHERE type='active_calories'))::int AS active_kcal
       FROM activity_samples WHERE start_time >= now() - make_interval(days => $1 + 1)
       GROUP BY 1 ORDER BY 1`, [days, TZ]),
    q(`SELECT key, kind, type, start_time, end_time, duration_s, steps, distance_m, avg_hr, source,
         (end_time AT TIME ZONE $2)::date AS date
       FROM activity_sessions WHERE end_time >= now() - make_interval(days => $1 + 1) ORDER BY start_time DESC`, [days, TZ]),
    one("SELECT value FROM settings WHERE key='_hc_last'"),
    one("SELECT value FROM settings WHERE key='activity'")
  ]);
  res.json({ daily, sessions, lastSync: last?.value || null, settings: cfg?.value || {} });
});
api.get("/hc/config", async (req, res) => {
  let tok = await hcToken();
  if (!tok) {
    tok = crypto.randomBytes(24).toString("base64url");
    await q("INSERT INTO settings (key, value) VALUES ('_hc_token', $1) ON CONFLICT (key) DO NOTHING", [JSON.stringify(tok)]);
    tok = await hcToken();
  }
  const last = await one("SELECT value FROM settings WHERE key='_hc_last'");
  res.json({ path: "/api/hc/webhook", header: "x-api-key", token: tok, lastSync: last?.value || null });
});
api.post("/hc/token", async (req, res) => {
  const tok = crypto.randomBytes(24).toString("base64url");
  await q("INSERT INTO settings (key, value) VALUES ('_hc_token', $1) ON CONFLICT (key) DO UPDATE SET value=$1", [JSON.stringify(tok)]);
  res.json({ token: tok });
});
api.post("/activity/clear", async (req, res) => {
  await q("DELETE FROM activity_samples"); await q("DELETE FROM activity_sessions");
  res.json({ ok: true });
});

/* ---------- Biblioteca de ejercicios ---------- */
api.get("/exercise-notes", async (req, res) =>
  res.json(await q(`SELECT ex_id AS "exId", video_url AS "videoUrl", notes FROM exercise_notes`)));
api.put("/exercise-notes/:id", async (req, res) => {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(req.params.id)) return bad(res, "id inválido");
  const url = strOrNull(req.body?.videoUrl, 300), notes = strOrNull(req.body?.notes, 2000);
  if (url && !/^https:\/\//.test(url)) return bad(res, "El video debe ser un enlace https");
  if (!url && !notes) await q("DELETE FROM exercise_notes WHERE ex_id=$1", [req.params.id]);
  else await q(`INSERT INTO exercise_notes (ex_id, video_url, notes) VALUES ($1,$2,$3)
                ON CONFLICT (ex_id) DO UPDATE SET video_url=$2, notes=$3, updated_at=now()`, [req.params.id, url, notes]);
  res.json({ ok: true });
});

/* ---------- Cambios de ejercicio en la rutina ---------- */
const SLOT_RE = /^d[1-7]_[0-9a-z]{1,4}$/, EX_RE = /^[A-Za-z0-9_-]{1,80}$/;
api.get("/routine-swaps", async (req, res) =>
  res.json(await q(`SELECT slot, ex_id AS "exId", sets, rest FROM routine_swaps`)));
api.put("/routine-swaps/:slot", async (req, res) => {
  const slot = req.params.slot, exId = strOrNull(req.body?.exId, 80);
  if (!SLOT_RE.test(slot)) return bad(res, "ejercicio de rutina inválido");
  if (!exId) { await q("DELETE FROM routine_swaps WHERE slot=$1", [slot]); return res.json({ ok: true }); }
  if (!EX_RE.test(exId)) return bad(res, "ejercicio inválido");
  const sets = strOrNull(req.body?.sets, 40), rest = numOrNull(req.body?.rest);
  await q(`INSERT INTO routine_swaps (slot, ex_id, sets, rest) VALUES ($1,$2,$3,$4)
           ON CONFLICT (slot) DO UPDATE SET ex_id=$2, sets=$3, rest=$4, updated_at=now()`,
    [slot, exId, sets, rest === null ? null : Math.max(0, Math.min(600, Math.round(rest)))]);
  res.json({ ok: true });
});

/* ---------- Tiendas ---------- */
api.get("/stores", async (req, res) => res.json(await q("SELECT id, name FROM stores ORDER BY name")));
async function storeId(name) {
  const n = strOrNull(name, 80);
  if (!n) return null;
  const same = await one("SELECT id FROM stores WHERE lower(name)=lower($1)", [n]);
  if (same) return same.id;
  const r = await one("INSERT INTO stores (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name=EXCLUDED.name RETURNING id", [n]);
  return r.id;
}

/* ---------- Productos ---------- */
const NUTRI = ["kcal", "protein", "carbs", "sugar", "fat", "sat_fat", "fiber", "sodium", "serving_g"];
const LIST_SQL = `
  SELECT p.*,
    (SELECT file FROM product_photos ph WHERE ph.product_id = p.id ORDER BY (ph.kind = 'frente') DESC, ph.created_at LIMIT 1) AS photo,
    (SELECT row_to_json(x) FROM (SELECT pr.price, pr.qty, pr.is_offer, pr.offer_note, pr.date, pr.valid_until, s.name AS store
       FROM prices pr LEFT JOIN stores s ON s.id = pr.store_id WHERE pr.product_id = p.id ORDER BY pr.date DESC, pr.created_at DESC LIMIT 1) x) AS last_price,
    (SELECT row_to_json(x) FROM (SELECT pr.price, pr.qty, pr.is_offer, pr.date, s.name AS store
       FROM prices pr LEFT JOIN stores s ON s.id = pr.store_id WHERE pr.product_id = p.id AND pr.qty > 0 ORDER BY pr.price / pr.qty, pr.date DESC LIMIT 1) x) AS best_price
  FROM products p`;

api.get("/products", async (req, res) => res.json(await q(`${LIST_SQL} ORDER BY lower(p.name)`)));
api.get("/products/:id", async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "no existe" });
  const p = await one(`${LIST_SQL} WHERE p.id = $1`, [req.params.id]);
  if (!p) return res.status(404).json({ error: "no existe" });
  p.photos = await q("SELECT id, kind, file, created_at FROM product_photos WHERE product_id=$1 ORDER BY created_at", [p.id]);
  p.prices = await q(`SELECT pr.*, s.name AS store, ph.file AS photo FROM prices pr LEFT JOIN stores s ON s.id = pr.store_id
                      LEFT JOIN product_photos ph ON ph.id = pr.photo_id WHERE pr.product_id=$1 ORDER BY pr.date DESC, pr.created_at DESC`, [p.id]);
  res.json(p);
});
const PRODUCT_COLS = ["name", "brand", "category", "unit", ...NUTRI, "rating", "notes", "barcode", "nutriscore", "alert_price"];
const barcodeOrNull = v => { const s = String(v ?? "").replace(/\D/g, ""); return s.length >= 6 && s.length <= 14 ? s : null; };
function productValues(b) {
  return [strOrNull(b.name, 120), strOrNull(b.brand, 80), strOrNull(b.category, 60), b.unit === "ml" ? "ml" : "g",
    ...NUTRI.map(k => numOrNull(b[k])), numOrNull(b.rating), strOrNull(b.notes, 2000),
    barcodeOrNull(b.barcode), /^[a-e]$/i.test(b.nutriscore || "") ? b.nutriscore.toLowerCase() : null, numOrNull(b.alert_price)];
}
api.post("/products", async (req, res) => {
  const v = productValues(req.body || {});
  if (!v[0]) return bad(res, "Falta el nombre");
  const r = await one(`INSERT INTO products (${PRODUCT_COLS.join(",")})
                       VALUES (${v.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING id`, v);
  res.json(r);
});
api.put("/products/:id", async (req, res) => {
  const v = productValues(req.body || {});
  if (!UUID_RE.test(req.params.id) || !v[0]) return bad(res, "Falta el nombre");
  const cols = PRODUCT_COLS;
  await q(`UPDATE products SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(",")}, updated_at=now() WHERE id=$${cols.length + 1}`, [...v, req.params.id]);
  res.json({ ok: true });
});
api.delete("/products/:id", async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.json({ ok: true });
  const photos = await q("SELECT file FROM product_photos WHERE product_id=$1", [req.params.id]);
  await q("DELETE FROM products WHERE id=$1", [req.params.id]);
  photos.forEach(p => fs.rm(path.join(UPLOADS, p.file), () => {}));
  res.json({ ok: true });
});

/* ---------- Fotos ---------- */
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + ({ "image/png": ".png", "image/webp": ".webp" }[file.mimetype] || ".jpg"))
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype))
});
api.post("/products/:id/photos", upload.single("photo"), async (req, res) => {
  if (!req.file) return bad(res, "Imagen no válida (JPG, PNG o WebP)");
  if (!UUID_RE.test(req.params.id) || !(await one("SELECT 1 FROM products WHERE id=$1", [req.params.id]))) {
    fs.rm(req.file.path, () => {}); return res.status(404).json({ error: "no existe" });
  }
  const kind = ["frente", "etiqueta", "precio", "otro"].includes(req.body.kind) ? req.body.kind : "otro";
  res.json(await one("INSERT INTO product_photos (product_id, kind, file) VALUES ($1,$2,$3) RETURNING id, kind, file", [req.params.id, kind, req.file.filename]));
});
api.delete("/photos/:id", async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.json({ ok: true });
  const p = await one("DELETE FROM product_photos WHERE id=$1 RETURNING file", [req.params.id]);
  if (p) fs.rm(path.join(UPLOADS, p.file), () => {});
  res.json({ ok: true });
});

/* ---------- Precios y ofertas ---------- */
api.post("/products/:id/prices", async (req, res) => {
  const b = req.body || {}, price = numOrNull(b.price);
  if (!UUID_RE.test(req.params.id) || price === null || price < 0) return bad(res, "Precio inválido");
  const r = await one(`INSERT INTO prices (product_id, store_id, price, qty, is_offer, offer_note, date, valid_until, photo_id)
                       VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::date, CURRENT_DATE),$8,$9) RETURNING id`,
    [req.params.id, await storeId(b.store), price, numOrNull(b.qty), !!b.is_offer, strOrNull(b.offer_note, 120),
     DATE_RE.test(b.date || "") ? b.date : null, DATE_RE.test(b.valid_until || "") ? b.valid_until : null, UUID_RE.test(b.photo_id || "") ? b.photo_id : null]);
  res.json(r);
});
api.delete("/prices/:id", async (req, res) => {
  if (UUID_RE.test(req.params.id)) await q("DELETE FROM prices WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});
api.get("/offers", async (req, res) => {
  res.json(await q(`SELECT pr.*, s.name AS store, p.name AS product, p.brand, p.unit,
      (SELECT file FROM product_photos ph WHERE ph.product_id = p.id ORDER BY (ph.kind = 'frente') DESC, ph.created_at LIMIT 1) AS photo
    FROM prices pr JOIN products p ON p.id = pr.product_id LEFT JOIN stores s ON s.id = pr.store_id
    WHERE pr.is_offer AND (pr.valid_until >= CURRENT_DATE OR (pr.valid_until IS NULL AND pr.date >= CURRENT_DATE - 21))
    ORDER BY pr.date DESC`));
});

/* ---------- Chat de registro y código de barras ---------- */
require("./chat")(api, { q, one, pool, UPLOADS, TZ, storeId, productValues, PRODUCT_COLS, numOrNull, strOrNull, barcodeOrNull, bad, UUID_RE, DATE_RE });

/* ---------- Importar etiquetas (JSON) ---------- */
require("./labels")(api, { q, one, pool, bad, UUID_RE });

/* ---------- Lista de compras ---------- */
require("./shopping")(api, { q, one, TZ, bad, UUID_RE, strOrNull });

/* ---------- Recordatorios push y resumen semanal ---------- */
require("./push")(api, { q, one, TZ, bad });

/* ---------- Ingreso con huella o rostro (passkeys) ---------- */
require("./passkeys")(app, api, { q, one, bad, setSession, tooMany, addFail, clearFail: ip => fails.delete(ip) });

app.use("/api", api);
app.use("/api", (req, res) => res.status(404).json({ error: "no existe" }));

// Fotos (solo con sesión)
app.use("/uploads", requireAuth, express.static(UPLOADS, { maxAge: "365d", immutable: true, index: false }));

// Frontend Angular (SPA)
if (fs.existsSync(WEB_DIR)) {
  app.use(express.static(WEB_DIR, {
    index: false,
    setHeaders: (res, file) => {
      if (/\.(html|webmanifest)$|ngsw|worker/.test(file)) res.setHeader("Cache-Control", "no-cache");
      else res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    }
  }));
  app.get(/.*/, (req, res) => { res.setHeader("Cache-Control", "no-cache"); res.sendFile(path.join(WEB_DIR, "index.html")); });
} else console.warn("No se encontró el build de Angular en", WEB_DIR);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.type === "entity.too.large" ? "Archivo muy grande" : "Error del servidor" });
});

(async function start() {
  for (let i = 1; ; i++) {
    try { await pool.query("SELECT 1"); break; }
    catch (e) { if (i >= 30) throw e; console.log("Esperando a PostgreSQL…", e.message); await new Promise(r => setTimeout(r, 2000)); }
  }
  await pool.query(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
  let s = await one("SELECT value FROM settings WHERE key='_secret'");
  if (!s) { await q("INSERT INTO settings (key, value) VALUES ('_secret', $1) ON CONFLICT DO NOTHING", [JSON.stringify(crypto.randomBytes(32).toString("hex"))]); s = await one("SELECT value FROM settings WHERE key='_secret'"); }
  SECRET = s.value;
  // Primer arranque: crea el usuario con APP_USER / APP_PASSWORD. Después la contraseña se cambia desde la app.
  const { n } = await one("SELECT count(*)::int AS n FROM users");
  if (n === 0) {
    if (!INIT_PASSWORD) { console.error("Define APP_PASSWORD para crear el usuario inicial."); process.exit(1); }
    if (INIT_PASSWORD.length < 8) console.warn("AVISO: APP_PASSWORD es corta; cámbiala desde la app (Cuenta → Cambiar contraseña).");
    await q("INSERT INTO users (username, pass_hash) VALUES ($1,$2)", [INIT_USER, hashPassword(INIT_PASSWORD)]);
    console.log(`Usuario inicial creado: ${INIT_USER}`);
  } else if (process.env.RESET_PASSWORD === "1" && INIT_PASSWORD.length >= 8) {
    // Recuperación: con RESET_PASSWORD=1 se fija APP_PASSWORD para APP_USER y se cierran todas las sesiones.
    const r = await q("UPDATE users SET pass_hash=$1, session_version=session_version+1 WHERE username=$2 RETURNING id", [hashPassword(INIT_PASSWORD), INIT_USER]);
    console.log(r.length ? `Contraseña restablecida para ${INIT_USER}. Quita RESET_PASSWORD.` : `RESET_PASSWORD: no existe el usuario ${INIT_USER}`);
  }
  app.listen(PORT, () => console.log(`Escuchando en :${PORT}`));
})().catch(e => { console.error(e); process.exit(1); });
