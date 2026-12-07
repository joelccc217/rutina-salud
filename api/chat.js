// Chat de registro: convierte texto y fotos (producto, etiqueta, precio) en un borrador de producto + precio.
// Con ANTHROPIC_API_KEY usa Claude (lee fotos); sin ella, un lector de reglas para frases simples.
// Nada se guarda hasta que el usuario confirma (POST /chat/commit).
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const multer = require("multer");

const MODEL = process.env.AI_MODEL || "claude-haiku-5-5";
const KINDS = ["frente", "etiqueta", "precio", "otro"];
const NUTRI = ["kcal", "protein", "carbs", "sugar", "fat", "sat_fat", "fiber", "sodium", "serving_g"];
const FILE_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const MAX_FILES = 6;

let client = null;
function ai() {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  if (!client) { const Anthropic = require("@anthropic-ai/sdk").default; client = new Anthropic(); }
  return client;
}

/* ---------- Esquema de la respuesta del modelo ---------- */
const nul = t => ({ anyOf: [{ type: t }, { type: "null" }] });
const ITEM = {
  type: "object", additionalProperties: false,
  properties: {
    match_id: nul("string"), name: { type: "string" }, brand: nul("string"), category: nul("string"),
    unit: { type: "string", enum: ["g", "ml"] }, barcode: nul("string"),
    ...Object.fromEntries(NUTRI.map(k => [k, nul("number")])),
    price: nul("number"), qty: nul("number"), store: nul("string"), is_offer: { type: "boolean" },
    offer_note: nul("string"), valid_until: nul("string"), date: nul("string"),
    photos: { type: "array", items: { type: "object", additionalProperties: false,
      properties: { index: { type: "integer" }, kind: { type: "string", enum: KINDS } }, required: ["index", "kind"] } },
  },
};
ITEM.required = Object.keys(ITEM.properties);
const SCHEMA = {
  type: "object", additionalProperties: false,
  properties: { reply: { type: "string" }, items: { type: "array", items: ITEM }, missing: { type: "array", items: { type: "string" } } },
  required: ["reply", "items", "missing"],
};

const SYSTEM = `Eres el asistente de registro de una app personal de nutrición y compras en Lima, Perú (precios en soles, S/).
El usuario te manda texto y/o fotos de productos de supermercado: el frente, la tabla nutricional, el cartel o ticket de precio, el código de barras.
Tu trabajo: convertirlo en datos para guardar. Devuelve SOLO el JSON del esquema.

Reglas:
- Un item por producto distinto. Si no hay ningún producto identificable, items vacío y pregunta en "reply".
- match_id: el id de la lista "Productos guardados" solo si es claramente el mismo producto (misma marca y tipo). Si dudas, null.
- Si hay match_id, en name/brand/category/unit repite los del producto guardado salvo que el usuario pida cambiarlos.
- Nutrición SIEMPRE por 100 g o 100 ml. Si la etiqueta da valores por porción, conviértelos usando el tamaño de la porción.
  sodium en mg. kcal en kcal (si solo hay kJ, divide entre 4.184). serving_g: la porción de la etiqueta, en g o ml.
- Nunca inventes valores: lo que no se ve o no se dice va en null.
- qty = contenido total del envase en g o ml (1 kg = 1000, 1 L = 1000). Si es un pack (6 x 200 ml) usa el total.
- price = precio final que se paga por ese envase o pack. Si es oferta, is_offer=true y offer_note breve ("2x1", "-30%", "precio tarjeta").
  Si una oferta tipo 2x1 obliga a llevar 2, pon el precio total y qty total de lo que se lleva.
- store: nombre corto de la tienda (Plaza Vea, Tottus, Wong, Metro, Makro, Mass, mercado…). Si no se sabe y hay tienda del borrador, mantenla.
- Fechas en formato AAAA-MM-DD. date = fecha en que vio el precio (por defecto hoy). valid_until solo si se indica la vigencia.
- category: una palabra o dos en español (Lácteos, Carnes, Cereales, Frutas, Bebidas, Snacks, Suplementos…).
- barcode: solo si se leen los dígitos completos.
- photos: clasifica cada foto (índice desde 0) como frente, etiqueta (tabla nutricional), precio u otro, y asígnala al item que corresponde.
- Si te pasan un borrador, aplícale las correcciones del usuario y devuelve los items completos actualizados.
- reply: una o dos frases en español, tono directo: qué entendiste y qué falta. "missing": preguntas cortas por datos clave que faltan (precio, tienda, contenido).`;

/* ---------- Lector sin IA ---------- */
const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
function rulesParse(text, products, stores, today) {
  let t = " " + String(text || "").replace(/\s+/g, " ") + " ";
  const item = { match_id: null, name: "", brand: null, category: null, unit: "g", barcode: null,
    ...Object.fromEntries(NUTRI.map(k => [k, null])), price: null, qty: null, store: null, is_offer: false,
    offer_note: null, valid_until: null, date: today, photos: [] };
  const cut = re => { const m = t.match(re); if (m) t = t.replace(m[0], " "); return m; };
  let m;
  if ((m = cut(/\b(\d{8,14})\b/))) item.barcode = m[1];
  if ((m = cut(/(?:s\/\.?|soles?\s*)\s*(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s*(?:soles|s\/)/i))) item.price = +(m[1] || m[2]).replace(",", ".");
  if ((m = cut(/\b(\d+)\s*x\s*(\d+(?:[.,]\d+)?)\s*(kg|g|gr|grs|l|lt|lts|litros?|ml)\b/i))) {
    const u = m[3].toLowerCase(), v = +m[2].replace(",", ".");
    item.qty = +m[1] * (/^(kg|l|lt|lts|litro|litros)$/.test(u) ? v * 1000 : v); item.unit = /^(l|lt|lts|litros?|ml)$/.test(u) ? "ml" : "g";
  } else if ((m = cut(/\b(\d+(?:[.,]\d+)?)\s*(kg|g|gr|grs|l|lt|lts|litros?|ml)\b/i))) {
    const u = m[2].toLowerCase(), v = +m[1].replace(",", ".");
    item.qty = /^(kg|l|lt|lts|litro|litros)$/.test(u) ? v * 1000 : v; item.unit = /^(l|lt|lts|litros?|ml)$/.test(u) ? "ml" : "g";
  }
  if (item.price === null && (m = cut(/\b(\d+[.,]\d{2})\b/))) item.price = +m[1].replace(",", ".");
  if ((m = cut(/\b(\d+\s*x\s*\d+|-?\s*\d{1,2}\s*%(?:\s*dcto)?|precio tarjeta)\b/i))) { item.is_offer = true; item.offer_note = m[1].replace(/\s+/g, ""); }
  if ((m = cut(/\b(oferta|promo(?:cion|ción)?|descuento)\b/i))) item.is_offer = true;
  if ((m = cut(/\bhasta(?: el)? (\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/i))) {
    const y = m[3] ? (m[3].length === 2 ? "20" + m[3] : m[3]) : today.slice(0, 4);
    item.valid_until = `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  const nt = norm(t);
  const st = [...stores].sort((a, b) => b.length - a.length).find(s => nt.includes(norm(s)));
  if (st) { item.store = st; t = t.replace(new RegExp(st.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " "); }
  else if ((m = cut(/\ben ([A-ZÁÉÍÓÚÑ][\wáéíóúñ]+(?: [A-ZÁÉÍÓÚÑ][\wáéíóúñ]+)?)\s*$/))) item.store = m[1];
  item.name = t.replace(/\b(en|a|de|del|el|la|por)\s*$/i, "").replace(/[,;]+/g, " ").replace(/\s+/g, " ").trim();
  // Producto guardado más parecido (palabras en común)
  const words = new Set(norm(item.name).split(/\W+/).filter(w => w.length > 2));
  let best = null, score = 0;
  for (const p of products) {
    const pw = norm(`${p.name} ${p.brand || ""}`).split(/\W+/).filter(w => w.length > 2);
    const s = pw.filter(w => words.has(w)).length / Math.max(1, Math.max(words.size, pw.length));
    if (s > score) { score = s; best = p; }
  }
  if (item.barcode) { const b = products.find(p => p.barcode === item.barcode); if (b) { best = b; score = 1; } }
  if (best && score >= 0.5) Object.assign(item, { match_id: best.id, name: best.name, brand: best.brand, category: best.category, unit: best.unit });
  const items = item.name || item.match_id || item.barcode ? [item] : [];
  const missing = [];
  if (items.length && item.price === null) missing.push("¿Cuál es el precio?");
  if (items.length && !item.store) missing.push("¿En qué tienda?");
  return { item, reply: items.length ? "Lo leí sin IA: revisa los campos antes de guardar." : "No entendí el producto. Prueba: «yogur griego Gloria 1 kg S/ 12.90 en Plaza Vea oferta».", items, missing };
}

/* ---------- Open Food Facts ---------- */
const offCache = new Map();
async function offLookup(code) {
  if (offCache.has(code)) return offCache.get(code);
  const fields = "product_name,product_name_es,brands,quantity,product_quantity,product_quantity_unit,categories_tags_es,nutriments,nutriscore_grade,serving_quantity";
  let out = null;
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${fields}`, {
      headers: { "User-Agent": "RutinaSaludApp/1.0 (uso personal)" }, signal: AbortSignal.timeout(8000),
    });
    const j = r.ok ? await r.json() : null;
    const p = j && j.status === 1 ? j.product : null;
    if (p) {
      const n = p.nutriments || {}, num = v => (v === undefined || v === null || v === "" || !isFinite(+v) ? null : +(+v).toFixed(2));
      const unit = /ml|l/i.test(p.product_quantity_unit || p.quantity || "") && !/g/i.test(p.product_quantity_unit || "") ? "ml" : "g";
      out = {
        barcode: code, name: p.product_name_es || p.product_name || null, brand: (p.brands || "").split(",")[0].trim() || null,
        category: null, unit, qty: num(p.product_quantity), serving_g: num(p.serving_quantity),
        kcal: num(n["energy-kcal_100g"] ?? (n["energy_100g"] ? n["energy_100g"] / 4.184 : null)), protein: num(n.proteins_100g),
        carbs: num(n.carbohydrates_100g), sugar: num(n.sugars_100g), fat: num(n.fat_100g), sat_fat: num(n["saturated-fat_100g"]),
        fiber: num(n.fiber_100g), sodium: n.sodium_100g != null ? Math.round(n.sodium_100g * 1000) : null,
        nutriscore: /^[a-e]$/.test(p.nutriscore_grade || "") ? p.nutriscore_grade : null,
      };
      if (out.kcal !== null) out.kcal = Math.round(out.kcal);
    }
  } catch (e) { console.warn("Open Food Facts:", e.message); return null; }
  offCache.set(code, out);
  return out;
}

module.exports = function register(api, h) {
  const { q, one, UPLOADS, TZ, storeId, productValues, PRODUCT_COLS, numOrNull, strOrNull, barcodeOrNull, bad, UUID_RE, DATE_RE } = h;
  const CHAT_DIR = path.join(UPLOADS, "chat");
  fs.mkdirSync(CHAT_DIR, { recursive: true });
  // Fotos del chat que nunca se confirmaron: se borran a los 2 días.
  const sweep = () => fs.readdir(CHAT_DIR, (e, files) => (files || []).forEach(f => {
    const p = path.join(CHAT_DIR, f);
    fs.stat(p, (e2, s) => { if (s && Date.now() - s.mtimeMs > 2 * 864e5) fs.rm(p, () => {}); });
  }));
  sweep(); setInterval(sweep, 6 * 3600e3).unref();

  const today = async () => (await one("SELECT (now() AT TIME ZONE $1)::date AS d", [TZ])).d;
  const context = async () => ({
    products: await q("SELECT id, name, brand, category, unit, barcode FROM products ORDER BY updated_at DESC LIMIT 400"),
    stores: (await q("SELECT name FROM stores ORDER BY name")).map(s => s.name),
  });

  /** Completa y valida lo que propone el modelo; agrega comparación con tus precios. */
  async function enrich(items, products, files) {
    const out = [];
    for (const raw of Array.isArray(items) ? items.slice(0, 10) : []) {
      const it = { ...raw };
      if (it.match_id && !products.some(p => p.id === it.match_id)) it.match_id = null;
      it.barcode = barcodeOrNull(it.barcode);
      if (!it.match_id && it.barcode) { const b = products.find(p => p.barcode === it.barcode); if (b) it.match_id = b.id; }
      for (const k of [...NUTRI, "price", "qty"]) it[k] = numOrNull(it[k]);
      for (const k of ["date", "valid_until"]) if (!DATE_RE.test(it[k] || "")) it[k] = null;
      it.unit = it.unit === "ml" ? "ml" : "g";
      it.is_offer = !!it.is_offer;
      it.photos = (Array.isArray(it.photos) ? it.photos : []).filter(p => Number.isInteger(p?.index) && files[p.index])
        .map(p => ({ file: files[p.index], kind: KINDS.includes(p.kind) ? p.kind : "otro" }));
      // Nutrición desde Open Food Facts si falta y hay código
      it.source = null;
      if (it.barcode && NUTRI.slice(0, 2).some(k => it[k] === null)) {
        const off = await offLookup(it.barcode);
        if (off) {
          for (const k of [...NUTRI, "nutriscore"]) if (it[k] == null && off[k] != null) it[k] = off[k];
          if (!it.name && off.name) it.name = off.name;
          if (!it.brand && off.brand) it.brand = off.brand;
          if (it.qty == null && off.qty) it.qty = off.qty;
          it.source = "Open Food Facts";
        }
      }
      it.insight = it.match_id ? await priceInsight(it.match_id, it.price, it.qty) : null;
      if (it.name || it.match_id) out.push(it);
    }
    return out;
  }
  async function priceInsight(pid, price, qty) {
    const s = await one(`SELECT avg(price / qty) AS avg, min(price / qty) AS min, count(*)::int AS n,
        (SELECT s.name FROM prices x LEFT JOIN stores s ON s.id = x.store_id WHERE x.product_id=$1 AND x.qty > 0 ORDER BY x.price / x.qty LIMIT 1) AS min_store
      FROM prices WHERE product_id=$1 AND qty > 0 AND date >= CURRENT_DATE - 365`, [pid]);
    if (!s || !s.n) return "Primer precio de este producto.";
    if (price == null || !qty) return `Tienes ${s.n} precio${s.n > 1 ? "s" : ""} guardado${s.n > 1 ? "s" : ""}.`;
    const per = price / qty, diff = (per / s.avg - 1) * 100;
    const k = n => "S/ " + (n * 1000).toFixed(2);
    let txt = Math.abs(diff) < 2 ? `Igual a tu promedio (${k(s.avg)}/kg-L).`
      : `${Math.abs(diff).toFixed(0)}% ${diff < 0 ? "más barato" : "más caro"} que tu promedio (${k(s.avg)}/kg-L).`;
    if (per <= s.min + 1e-9) txt += " Es el mejor precio que has visto.";
    else txt += ` Tu mejor precio: ${k(s.min)}${s.min_store ? " en " + s.min_store : ""}.`;
    return txt;
  }

  /* ---------- Rutas ---------- */
  api.get("/chat/status", (req, res) => res.json({ ai: !!process.env.ANTHROPIC_API_KEY, model: process.env.ANTHROPIC_API_KEY ? MODEL : null }));

  const upload = multer({
    storage: multer.diskStorage({
      destination: CHAT_DIR,
      filename: (req, file, cb) => cb(null, crypto.randomUUID() + ({ "image/png": ".png", "image/webp": ".webp" }[file.mimetype] || ".jpg")),
    }),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
  });
  api.post("/chat/photo", upload.single("photo"), (req, res) => {
    if (!req.file) return bad(res, "Imagen no válida (JPG, PNG o WebP)");
    res.json({ file: req.file.filename });
  });

  api.post("/chat/parse", async (req, res) => {
    const b = req.body || {};
    const text = String(b.text || "").slice(0, 2000);
    const files = (Array.isArray(b.files) ? b.files : []).filter(f => FILE_RE.test(f) && fs.existsSync(path.join(CHAT_DIR, f))).slice(-MAX_FILES);
    const draft = Array.isArray(b.draft) ? b.draft.slice(0, 10) : [];
    if (!text.trim() && !files.length) return bad(res, "Escribe algo o adjunta una foto");
    const { products, stores } = await context();
    const d = await today();
    const c = ai();
    let result, mode = "ai";
    if (c && (files.length || text.trim())) {
      try { result = await askClaude(c, { text, files, draft, products, stores, today: d }); }
      catch (e) {
        console.warn("Chat IA:", e?.status || "", e?.message);
        result = rulesParse(text, products, stores, d); mode = "rules";
        result.reply = (e?.status === 401 ? "La API key de Anthropic no es válida. " : "La IA no respondió. ") + result.reply;
      }
    } else {
      mode = "rules";
      result = rulesParse(text, products, stores, d);
      if (files.length && !text.trim()) result.reply = "Sin IA no puedo leer fotos. Escribe el producto y el precio, o escanea el código de barras.";
      // Sin IA, las correcciones no reemplazan el borrador: se combinan los campos nuevos.
      if (draft.length) {
        const n = result.item, base = { ...draft[0] };
        for (const [k, v] of Object.entries(n)) if (v !== null && v !== false && v !== "" && !(Array.isArray(v) && !v.length) && k !== "date" && !(k === "unit" && v === "g")) base[k] = v;
        if (!n.match_id && !n.barcode && n.name && draft[0].name) base.name = draft[0].name;
        result.items = [base];
        result.reply = "Actualicé el borrador. Revisa los campos antes de guardar.";
      }
    }
    // Las fotos que el modelo no asignó van al primer item.
    const items = await enrich(result.items, products, files);
    const used = new Set(items.flatMap(i => i.photos.map(p => p.file)));
    if (items[0]) files.filter(f => !used.has(f)).forEach(f => items[0].photos.push({ file: f, kind: "otro" }));
    res.json({ reply: result.reply, items, missing: result.missing || [], mode });
  });

  async function askClaude(c, { text, files, draft, products, stores, today: d }) {
    const content = [];
    for (const [i, f] of files.entries()) {
      const ext = path.extname(f).slice(1);
      content.push({ type: "text", text: `Foto ${i}:` });
      content.push({ type: "image", source: { type: "base64", media_type: ext === "jpg" ? "image/jpeg" : "image/" + ext, data: fs.readFileSync(path.join(CHAT_DIR, f)).toString("base64") } });
    }
    const list = products.map(p => `${p.id} | ${p.name}${p.brand ? " | " + p.brand : ""} | ${p.unit}${p.barcode ? " | " + p.barcode : ""}`).join("\n");
    content.push({ type: "text", text:
      `Hoy es ${d}.\nTiendas usadas: ${stores.join(", ") || "ninguna aún"}.\n` +
      `Productos guardados (id | nombre | marca | unidad | código):\n${list || "(ninguno)"}\n` +
      (draft.length ? `\nBorrador actual (JSON, índices de foto como arriba):\n${JSON.stringify(draft.map(it => stripDraft(it, files)))}\n` : "") +
      `\nMensaje del usuario: ${text || "(solo fotos)"}` });
    const r = await c.messages.create({
      model: MODEL, max_tokens: 8000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content }],
    });
    if (r.stop_reason === "refusal") throw Object.assign(new Error("refusal"), { status: 0 });
    const txt = r.content.filter(x => x.type === "text").map(x => x.text).join("");
    return JSON.parse(txt);
  }
  const stripDraft = (it, files) => {
    const o = { ...it };
    delete o.insight; delete o.source;
    o.photos = (it.photos || []).map(p => ({ index: files.indexOf(p.file), kind: p.kind })).filter(p => p.index >= 0);
    return o;
  };

  /* ---------- Confirmar y guardar ---------- */
  api.post("/chat/commit", async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 10) : [];
    if (!items.length) return bad(res, "Nada que guardar");
    const saved = [];
    for (const it of items) {
      let pid = UUID_RE.test(it.match_id || "") && (await one("SELECT 1 FROM products WHERE id=$1", [it.match_id])) ? it.match_id : null;
      const v = productValues(it);
      if (!pid) {
        if (!v[0]) return bad(res, "Falta el nombre del producto");
        pid = (await one(`INSERT INTO products (${PRODUCT_COLS.join(",")}) VALUES (${v.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING id`, v)).id;
      } else {
        // Producto existente: solo se actualizan los campos con valor (no se borra lo que ya tenías).
        const sets = [], vals = [];
        PRODUCT_COLS.forEach((col, i) => {
          if (["rating", "notes"].includes(col) || v[i] === null || (col === "unit" && !it.unit)) return;
          vals.push(v[i]); sets.push(`${col}=$${vals.length}`);
        });
        if (sets.length) { vals.push(pid); await q(`UPDATE products SET ${sets.join(",")}, updated_at=now() WHERE id=$${vals.length}`, vals); }
      }
      let pricePhoto = null;
      for (const ph of Array.isArray(it.photos) ? it.photos : []) {
        if (!FILE_RE.test(ph?.file || "")) continue;
        const src = path.join(CHAT_DIR, ph.file);
        if (!fs.existsSync(src)) continue;
        fs.renameSync(src, path.join(UPLOADS, ph.file));
        const kind = KINDS.includes(ph.kind) ? ph.kind : "otro";
        const row = await one("INSERT INTO product_photos (product_id, kind, file) VALUES ($1,$2,$3) RETURNING id", [pid, kind, ph.file]);
        if (kind === "precio" && !pricePhoto) pricePhoto = row.id;
      }
      const price = numOrNull(it.price);
      if (price !== null && price >= 0) {
        await q(`INSERT INTO prices (product_id, store_id, price, qty, is_offer, offer_note, date, valid_until, photo_id)
                 VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::date, CURRENT_DATE),$8,$9)`,
          [pid, await storeId(it.store), price, numOrNull(it.qty), !!it.is_offer, strOrNull(it.offer_note, 120),
           DATE_RE.test(it.date || "") ? it.date : null, DATE_RE.test(it.valid_until || "") ? it.valid_until : null, pricePhoto]);
      }
      saved.push({ id: pid, name: v[0] || it.name, price });
    }
    res.json({ saved });
  });

  /* ---------- Código de barras ---------- */
  api.get("/barcode/:code", async (req, res) => {
    const code = barcodeOrNull(req.params.code);
    if (!code) return bad(res, "Código inválido");
    const mine = await one("SELECT id, name FROM products WHERE barcode=$1", [code]);
    res.json({ mine, off: await offLookup(code) });
  });
};
