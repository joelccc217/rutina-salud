// Registro rápido sin IA:
// - Chat: frases simples («avena 900 g 11.50 Tottus oferta») y códigos de barras → borrador de producto + precio.
// - Pendientes: fotos (producto, etiqueta, precio) guardadas al instante para transcribirlas después a mano.
// Nada se guarda como producto hasta que el usuario confirma.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const multer = require("multer");

const KINDS = ["frente", "etiqueta", "precio", "otro"];
const NUTRI = ["kcal", "protein", "carbs", "sugar", "fat", "sat_fat", "fiber", "sodium", "serving_g"];
const FILE_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

/* ---------- Lector de frases ---------- */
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
  if (best && score >= 0.6) Object.assign(item, { match_id: best.id, name: best.name, brand: best.brand, category: best.category, unit: best.unit });
  const items = item.name || item.match_id || item.barcode ? [item] : [];
  const missing = [];
  if (items.length && item.price === null) missing.push("¿Cuál es el precio?");
  if (items.length && !item.store) missing.push("¿En qué tienda?");
  return { item, reply: items.length ? "Revisa los campos y guarda." : "No entendí el producto. Prueba: «yogur griego Gloria 1 kg S/ 12.90 en Plaza Vea oferta».", items, missing };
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
  const INBOX = path.join(UPLOADS, "inbox");
  fs.mkdirSync(INBOX, { recursive: true });
  // Fotos subidas que nunca llegaron a guardarse en un pendiente: se borran a los 2 días.
  const sweep = async () => {
    const used = new Set((await q("SELECT jsonb_array_elements(photos)->>'file' AS f FROM captures")).map(r => r.f));
    for (const f of fs.readdirSync(INBOX)) {
      const p = path.join(INBOX, f), st = fs.statSync(p, { throwIfNoEntry: false });
      if (st && !used.has(f) && Date.now() - st.mtimeMs > 2 * 864e5) fs.rm(p, () => {});
    }
  };
  setTimeout(() => sweep().catch(() => {}), 10e3).unref(); setInterval(() => sweep().catch(() => {}), 6 * 3600e3).unref();

  const today = async () => (await one("SELECT (now() AT TIME ZONE $1)::date AS d", [TZ])).d;
  const context = async () => ({
    products: await q("SELECT id, name, brand, category, unit, barcode FROM products ORDER BY updated_at DESC LIMIT 400"),
    stores: (await q("SELECT name FROM stores ORDER BY name")).map(s => s.name),
  });

  /** Valida el borrador, completa con Open Food Facts si hay código y agrega la comparación con tus precios. */
  async function enrich(items, products) {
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
      it.photos = [];
      it.source = null;
      if (it.barcode && !it.match_id && NUTRI.slice(0, 2).some(k => it[k] === null)) {
        const off = await offLookup(it.barcode);
        if (off) {
          for (const k of [...NUTRI, "nutriscore"]) if (it[k] == null && off[k] != null) it[k] = off[k];
          if (!it.name && off.name) it.name = off.name;
          if (!it.brand && off.brand) it.brand = off.brand;
          if (off.unit) it.unit = off.unit;
          if (it.qty == null && off.qty) it.qty = off.qty;
          it.source = "Open Food Facts";
        }
      }
      it.insight = it.match_id ? await priceInsight(it.match_id, it.price, it.qty) : null;
      if (it.name || it.match_id || it.barcode) out.push(it);
    }
    return out;
  }
  async function priceInsight(pid, price, qty) {
    const s = await one(`SELECT avg(price / qty) AS avg, min(price / qty) AS min, count(*)::int AS n,
        (SELECT s.name FROM prices x LEFT JOIN stores s ON s.id = x.store_id WHERE x.product_id=$1 AND x.qty > 0 ORDER BY x.price / x.qty LIMIT 1) AS min_store
      FROM prices WHERE product_id=$1 AND qty > 0 AND date >= CURRENT_DATE - 365`, [pid]);
    const target = (await one("SELECT alert_price FROM products WHERE id=$1", [pid]))?.alert_price;
    const hit = target && price != null && qty ? (price / qty) * 1000 <= target : false;
    const alertTxt = hit ? ` ¡Está por debajo de tu precio objetivo (S/ ${target.toFixed(2)}/kg-L)!` : "";
    if (!s || !s.n) return "Primer precio de este producto." + alertTxt;
    if (price == null || !qty) return `Tienes ${s.n} precio${s.n > 1 ? "s" : ""} guardado${s.n > 1 ? "s" : ""}.`;
    const per = price / qty, diff = (per / s.avg - 1) * 100;
    const k = n => "S/ " + (n * 1000).toFixed(2);
    let txt = Math.abs(diff) < 2 ? `Igual a tu promedio (${k(s.avg)}/kg-L).`
      : `${Math.abs(diff).toFixed(0)}% ${diff < 0 ? "más barato" : "más caro"} que tu promedio (${k(s.avg)}/kg-L).`;
    if (per <= s.min + 1e-9) txt += " Es el mejor precio que has visto.";
    else txt += ` Tu mejor precio: ${k(s.min)}${s.min_store ? " en " + s.min_store : ""}.`;
    return txt + alertTxt;
  }

  /** Guarda un producto (nuevo o existente), sus fotos (desde la bandeja) y el precio. */
  async function commitItem(it) {
    let pid = UUID_RE.test(it.match_id || "") && (await one("SELECT 1 FROM products WHERE id=$1", [it.match_id])) ? it.match_id : null;
    const v = productValues(it);
    if (!pid) {
      if (!v[0]) throw Object.assign(new Error("Falta el nombre del producto"), { status: 400 });
      pid = (await one(`INSERT INTO products (${PRODUCT_COLS.join(",")}) VALUES (${v.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING id`, v)).id;
    } else {
      // Producto existente: solo se actualizan los campos con valor (no se borra lo que ya tenías).
      const sets = [], vals = [];
      PRODUCT_COLS.forEach((col, i) => {
        if (["rating", "notes", "alert_price"].includes(col) || v[i] === null || (col === "unit" && !it.unit)) return;
        vals.push(v[i]); sets.push(`${col}=$${vals.length}`);
      });
      if (sets.length) { vals.push(pid); await q(`UPDATE products SET ${sets.join(",")}, updated_at=now() WHERE id=$${vals.length}`, vals); }
    }
    let pricePhoto = null;
    for (const ph of Array.isArray(it.photos) ? it.photos : []) {
      if (!FILE_RE.test(ph?.file || "")) continue;
      const src = path.join(INBOX, ph.file);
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
    return { id: pid, name: v[0] || it.name, price };
  }

  /* ---------- Chat (frases y códigos de barras) ---------- */
  api.post("/chat/parse", async (req, res) => {
    const b = req.body || {};
    const text = String(b.text || "").slice(0, 2000);
    const draft = Array.isArray(b.draft) ? b.draft.slice(0, 10) : [];
    if (!text.trim()) return bad(res, "Escribe algo");
    const { products, stores } = await context();
    const result = rulesParse(text, products, stores, await today());
    // Con un borrador abierto, el mensaje lo corrige: se combinan los campos nuevos.
    if (draft.length) {
      const n = result.item, base = { ...draft[0] };
      for (const [k, v] of Object.entries(n)) if (v !== null && v !== false && v !== "" && !(Array.isArray(v) && !v.length) && k !== "date" && !(k === "unit" && v === "g")) base[k] = v;
      if (!n.match_id && !n.barcode && n.name && draft[0].name) base.name = draft[0].name;
      result.items = [base];
      result.reply = "Actualicé el borrador. Revisa los campos y guarda.";
    }
    res.json({ reply: result.reply, items: await enrich(result.items, products), missing: result.missing || [] });
  });

  api.post("/chat/commit", async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 10) : [];
    if (!items.length) return bad(res, "Nada que guardar");
    const saved = [];
    try { for (const it of items) saved.push(await commitItem({ ...it, photos: [] })); }
    catch (e) { if (e.status === 400) return bad(res, e.message); throw e; }
    res.json({ saved });
  });

  /* ---------- Pendientes: fotos para transcribir después ---------- */
  const upload = multer({
    storage: multer.diskStorage({
      destination: INBOX,
      filename: (req, file, cb) => cb(null, crypto.randomUUID() + ({ "image/png": ".png", "image/webp": ".webp" }[file.mimetype] || ".jpg")),
    }),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
  });
  api.post("/captures/photo", upload.single("photo"), (req, res) => {
    if (!req.file) return bad(res, "Imagen no válida (JPG, PNG o WebP)");
    res.json({ file: req.file.filename });
  });
  const photosOf = list => (Array.isArray(list) ? list : []).filter(p => FILE_RE.test(p?.file || "") && fs.existsSync(path.join(INBOX, p.file)))
    .slice(0, 12).map(p => ({ file: p.file, kind: KINDS.includes(p.kind) ? p.kind : "otro" }));
  const capVals = b => [strOrNull(b.store, 80), numOrNull(b.price), numOrNull(b.qty), !!b.is_offer, strOrNull(b.offer_note, 120),
    DATE_RE.test(b.date || "") ? b.date : null, DATE_RE.test(b.valid_until || "") ? b.valid_until : null, strOrNull(b.note, 500)];
  api.get("/captures", async (req, res) => res.json(await q("SELECT * FROM captures ORDER BY created_at DESC")));
  api.get("/captures/:id", async (req, res) => {
    const c = UUID_RE.test(req.params.id) ? await one("SELECT * FROM captures WHERE id=$1", [req.params.id]) : null;
    c ? res.json(c) : res.status(404).json({ error: "no existe" });
  });
  api.post("/captures", async (req, res) => {
    const b = req.body || {}, photos = photosOf(b.photos);
    if (!photos.length) return bad(res, "Agrega al menos una foto");
    res.json(await one(`INSERT INTO captures (photos, store, price, qty, is_offer, offer_note, date, valid_until, note)
                        VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::date, (now() AT TIME ZONE '${TZ}')::date),$8,$9) RETURNING id`,
      [JSON.stringify(photos), ...capVals(b)]));
  });
  api.put("/captures/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return bad(res, "id inválido");
    const b = req.body || {};
    await q(`UPDATE captures SET photos=COALESCE($2, photos), store=$3, price=$4, qty=$5, is_offer=$6, offer_note=$7,
             date=COALESCE($8::date, date), valid_until=$9, note=$10 WHERE id=$1`,
      [req.params.id, Array.isArray(b.photos) ? JSON.stringify(photosOf(b.photos)) : null, ...capVals(b)]);
    res.json({ ok: true });
  });
  api.delete("/captures/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.json({ ok: true });
    const c = await one("DELETE FROM captures WHERE id=$1 RETURNING photos", [req.params.id]);
    (c?.photos || []).forEach(p => FILE_RE.test(p.file) && fs.rm(path.join(INBOX, p.file), () => {}));
    res.json({ ok: true });
  });
  /** Transcrito: guarda el producto con sus fotos y precio, y saca el pendiente de la bandeja. */
  api.post("/captures/:id/commit", async (req, res) => {
    const c = UUID_RE.test(req.params.id) ? await one("SELECT * FROM captures WHERE id=$1", [req.params.id]) : null;
    if (!c) return res.status(404).json({ error: "no existe" });
    const it = req.body?.item || {};
    const keep = new Set((Array.isArray(it.photos) ? it.photos : []).map(p => p.file));
    let saved;
    try { saved = await commitItem({ ...it, photos: photosOf(it.photos).filter(p => c.photos.some(x => x.file === p.file)) }); }
    catch (e) { if (e.status === 400) return bad(res, e.message); throw e; }
    await q("DELETE FROM captures WHERE id=$1", [c.id]);
    c.photos.filter(p => !keep.has(p.file)).forEach(p => fs.rm(path.join(INBOX, p.file), () => {}));
    res.json(saved);
  });
  api.get("/captures-context", async (req, res) => {
    const pid = UUID_RE.test(req.query.product || "") ? req.query.product : null;
    const price = numOrNull(req.query.price), qty = numOrNull(req.query.qty);
    res.json({ insight: pid ? await priceInsight(pid, price, qty) : null });
  });

  /* ---------- Código de barras ---------- */
  api.get("/barcode/:code", async (req, res) => {
    const code = barcodeOrNull(req.params.code);
    if (!code) return bad(res, "Código inválido");
    const mine = await one("SELECT id, name FROM products WHERE barcode=$1", [code]);
    res.json({ mine, off: await offLookup(code) });
  });
};
