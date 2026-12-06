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
const PASSWORD = process.env.APP_PASSWORD || "";
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const UPLOADS = path.join(DATA_DIR, "uploads");
const WEB_DIR = process.env.WEB_DIR || path.join(__dirname, "..", "web", "dist", "web", "browser");
fs.mkdirSync(UPLOADS, { recursive: true });

if (!process.env.DATABASE_URL) { console.error("Falta DATABASE_URL"); process.exit(1); }
if (!PASSWORD) console.warn("AVISO: APP_PASSWORD vacío; la app queda sin contraseña.");

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
const q = (sql, params) => pool.query(sql, params).then(r => r.rows);
const one = async (sql, params) => (await q(sql, params))[0] || null;

/* ---------- Sesión ---------- */
let SECRET = "";
const sign = s => crypto.createHmac("sha256", SECRET).update(s).digest("hex");
const makeToken = () => { const exp = String(Date.now() + 180 * 864e5); return `${exp}.${sign(exp)}`; };
function validToken(tok) {
  if (!tok) return false;
  const [exp, sig] = String(tok).split(".");
  if (!exp || !sig || +exp < Date.now()) return false;
  const good = sign(exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
function getCookie(req, name) {
  for (const part of (req.headers.cookie || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
const isAuthed = req => !PASSWORD || validToken(getCookie(req, "sess"));
function requireAuth(req, res, next) { isAuthed(req) ? next() : res.status(401).json({ error: "no auth" }); }

const fails = new Map();
const tooMany = ip => { const f = fails.get(ip); return f && f.n >= 8 && Date.now() - f.t < 15 * 60e3; };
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
app.use(express.json({ limit: "5mb" }));
app.use((req, res, next) => { res.setHeader("X-Content-Type-Options", "nosniff"); next(); });

app.get("/api/health", (req, res) => res.json({ ok: true }));

app.post("/api/login", (req, res) => {
  const ip = req.ip;
  if (tooMany(ip)) return res.status(429).json({ error: "Demasiados intentos. Espera 15 minutos." });
  const a = Buffer.from(String(req.body?.password || "")), b = Buffer.from(PASSWORD);
  if (PASSWORD && (a.length !== b.length || !crypto.timingSafeEqual(a, b))) { addFail(ip); return res.status(401).json({ error: "Contraseña incorrecta" }); }
  res.cookie("sess", makeToken(), { httpOnly: true, sameSite: "lax", secure: req.secure, maxAge: 180 * 864e5, path: "/" });
  res.json({ ok: true });
});
app.post("/api/logout", (req, res) => { res.clearCookie("sess", { path: "/" }); res.json({ ok: true }); });
app.get("/api/me", (req, res) => (isAuthed(req) ? res.json({ ok: true }) : res.status(401).json({ error: "no auth" })));

const api = express.Router();
api.use(requireAuth);

/* ---------- Rutina ---------- */
const setOut = r => ({ k: r.k, t: r.t, date: r.date, time: r.time, day: r.day, exId: r.ex_id, ex: r.ex, set: r.set_no, kg: r.kg, reps: r.reps });

api.get("/sets", async (req, res) => {
  res.json((await q("SELECT * FROM workout_sets ORDER BY t")).map(setOut));
});

async function upsertSet(e) {
  const [week, exId, n] = String(e.k || "").split("|");
  if (!DATE_RE.test(week) || !exId || !(+n > 0) || !DATE_RE.test(e.date || "")) return false;
  await q(`INSERT INTO workout_sets (k, week_start, date, time, day, ex_id, ex, set_no, kg, reps, t)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,COALESCE($11::timestamptz, now()))
           ON CONFLICT (k) DO UPDATE SET date=$3, time=$4, day=$5, ex=$7, kg=$9, reps=$10, t=COALESCE($11::timestamptz, now())`,
    [e.k, week, e.date, strOrNull(e.time, 10), strOrNull(e.day), exId, strOrNull(e.ex), +n, numOrNull(e.kg), numOrNull(e.reps) === null ? null : Math.round(e.reps), e.t || null]);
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
    q("SELECT id, date, name, protein, kcal, grams, product_id AS \"productId\", t FROM meals WHERE date >= $1 ORDER BY t", [from]),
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
  await q(`INSERT INTO meals (id, date, name, protein, kcal, grams, product_id, t) VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz, now()))
           ON CONFLICT (id) DO UPDATE SET date=$2, name=$3, protein=$4, kcal=$5, grams=$6, product_id=$7`,
    [req.params.id, b.date, strOrNull(b.name), numOrNull(b.protein) || 0, numOrNull(b.kcal) || 0, numOrNull(b.grams), pid, b.t || null]);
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

/* ---------- Tiendas ---------- */
api.get("/stores", async (req, res) => res.json(await q("SELECT id, name FROM stores ORDER BY name")));
async function storeId(name) {
  const n = strOrNull(name, 80);
  if (!n) return null;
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
function productValues(b) {
  return [strOrNull(b.name, 120), strOrNull(b.brand, 80), strOrNull(b.category, 60), b.unit === "ml" ? "ml" : "g",
    ...NUTRI.map(k => numOrNull(b[k])), numOrNull(b.rating), strOrNull(b.notes, 2000)];
}
api.post("/products", async (req, res) => {
  const v = productValues(req.body || {});
  if (!v[0]) return bad(res, "Falta el nombre");
  const r = await one(`INSERT INTO products (name, brand, category, unit, ${NUTRI.join(",")}, rating, notes)
                       VALUES (${v.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING id`, v);
  res.json(r);
});
api.put("/products/:id", async (req, res) => {
  const v = productValues(req.body || {});
  if (!UUID_RE.test(req.params.id) || !v[0]) return bad(res, "Falta el nombre");
  const cols = ["name", "brand", "category", "unit", ...NUTRI, "rating", "notes"];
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
  SECRET = s.value + "|" + PASSWORD;
  app.listen(PORT, () => console.log(`Escuchando en :${PORT}`));
})().catch(e => { console.error(e); process.exit(1); });
