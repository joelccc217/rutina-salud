// Importar etiquetas (JSON con identificación, nutrición, ingredientes, alérgenos…) y asociarlas a productos existentes.
// Formato aceptado: { productos: [ {...} ] }, un arreglo de productos o un solo producto.
module.exports = function register(api, h) {
  const { q, one, pool, bad, UUID_RE } = h;

  const obj = v => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
  const txt = v => (typeof v === "string" && v.trim() ? v.trim() : null);
  const num = v => (v === null || v === undefined || v === "" || !isFinite(+v) ? null : +v);
  /** "Angel Flakes" → "angel flakes"; sin tildes, mayúsculas ni signos. */
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const words = s => new Set(norm(s).split(" ").filter(w => w.length > 1));

  function entriesOf(body) {
    const list = Array.isArray(body) ? body : Array.isArray(body?.productos) ? body.productos : Array.isArray(body?.entries) ? body.entries : obj(body) ? [body] : [];
    return list.filter(obj).slice(0, 200);
  }
  const ident = e => obj(e.identificacion) || {};
  const nameOf = e => txt(ident(e).nombre_comercial) || txt(ident(e).nombre) || txt(e.nombre_comercial) || txt(e.nombre);
  const brandOf = e => txt(ident(e).marca) || txt(e.marca);
  const refOf = e => (txt(e.id_producto) || "").slice(0, 120) || null;
  const barcodeOf = e => {
    const s = String(ident(e).codigo_barras ?? ident(e).ean ?? e.codigo_barras ?? "").replace(/\D/g, "");
    return s.length >= 6 && s.length <= 14 ? s : null;
  };

  /** Valor por 100 g/ml de un nutriente; si solo hay por porción, lo calcula con el peso de la porción. */
  function per100(v, portion, target) {
    v = obj(v); if (!v) return null;
    const conv = (x, unit) => {
      const n = num(x); if (n === null) return null;
      const u = norm(unit);
      if (target === "kcal") return u === "kj" ? n / 4.184 : n;
      if (target === "mg") return u === "g" ? n * 1000 : u === "ug" || u === "mcg" ? n / 1000 : n;
      return u === "mg" ? n / 1000 : n;   // g
    };
    const p = obj(v.por_100g) || obj(v.por_100ml);
    if (p && num(p.valor) !== null) return conv(p.valor, p.unidad);
    const pk = obj(v.por_100g_kj);
    if (target === "kcal" && pk && num(pk.valor) !== null) return num(pk.valor) / 4.184;
    const s = obj(v.por_porcion);
    if (s && num(s.valor) !== null && portion > 0) return (conv(s.valor, s.unidad) * 100) / portion;
    return null;
  }
  const NUTRIENTS = {
    kcal: [["energia", "energia_kcal", "calorias", "valor_energetico"], "kcal"],
    protein: [["proteinas", "proteina"], "g"],
    carbs: [["carbohidratos_disponibles", "carbohidratos", "carbohidratos_totales", "hidratos_de_carbono"], "g"],
    sugar: [["azucares", "azucares_totales", "azucar"], "g"],
    fat: [["grasa_total", "grasas_totales", "grasa", "grasas"], "g"],
    sat_fat: [["acidos_grasos_saturados", "grasa_saturada", "grasas_saturadas"], "g"],
    fiber: [["fibra_dietetica", "fibra", "fibra_alimentaria"], "g"],
    sodium: [["sodio"], "mg"],
  };
  function nutritionOf(e) {
    const inf = obj(e.informacion_nutricional) || {}, vals = obj(inf.valores) || {};
    const tp = obj(inf.tamano_porcion), portion = tp ? num(tp.peso) : null;
    const out = {};
    for (const [col, [keys, target]] of Object.entries(NUTRIENTS)) {
      const k = keys.find(k => vals[k] !== undefined);
      const v = k ? per100(vals[k], portion, target) : null;
      out[col] = v === null ? null : +v.toFixed(target === "kcal" || target === "mg" ? 0 : 2);
    }
    const u = norm(tp?.unidad || ident(e).presentacion?.unidad_peso);
    return { values: out, portion, unit: u === "ml" ? "ml" : u === "g" ? "g" : null };
  }

  /** Busca el producto al que corresponde la entrada: por id de la etiqueta, por nombre exacto o por parecido. */
  function matchOf(e, products) {
    const ref = refOf(e), name = nameOf(e), brand = brandOf(e);
    if (ref) { const p = products.find(p => p.label_ref === ref); if (p) return { match: p, how: "etiqueta", candidates: [p] }; }
    const n = norm(name);
    if (n) {
      const exact = products.filter(p => norm(p.name) === n);
      if (exact.length === 1) return { match: exact[0], how: "nombre", candidates: exact };
      if (exact.length > 1) {
        const byBrand = brand ? exact.filter(p => norm(p.brand) === norm(brand)) : [];
        return byBrand.length === 1 ? { match: byBrand[0], how: "nombre y marca", candidates: exact } : { match: null, how: "varios", candidates: exact };
      }
    }
    const ew = new Set([...words(name), ...words(brand)]);
    const scored = products.map(p => {
      const pw = words(`${p.name} ${p.brand || ""}`), nw = words(p.name);
      const hit = [...nw].filter(w => ew.has(w)).length;
      const inter = [...pw].filter(w => ew.has(w)).length;
      const contains = n && norm(p.name) && (n.includes(norm(p.name)) || norm(p.name).includes(n));
      return { p, s: contains ? 1 : nw.size ? (hit / nw.size) * 0.7 + (inter / Math.max(pw.size, ew.size, 1)) * 0.3 : 0 };
    }).filter(x => x.s >= 0.5).sort((a, b) => b.s - a.s);
    const candidates = scored.slice(0, 5).map(x => x.p);
    if (scored.length === 1 || (scored.length > 1 && scored[0].s - scored[1].s >= 0.3)) return { match: scored[0].p, how: "parecido", candidates };
    return { match: null, how: candidates.length ? "varios" : "sin coincidencia", candidates };
  }

  const lite = p => p && { id: p.id, name: p.name, brand: p.brand };

  api.post("/labels/preview", async (req, res) => {
    const entries = entriesOf(req.body);
    if (!entries.length) return bad(res, "El JSON no tiene productos");
    const products = await q("SELECT id, name, brand, label_ref FROM products");
    res.json(entries.map((e, i) => {
      const m = matchOf(e, products), n = nutritionOf(e);
      return {
        index: i, ref: refOf(e), name: nameOf(e), brand: brandOf(e),
        nutrition: Object.values(n.values).some(v => v !== null) ? n.values : null,
        match: lite(m.match), how: m.how, candidates: m.candidates.map(lite),
      };
    }));
  });

  // body: { items: [{ entry, product_id }] } — product_id = UUID de un producto existente o "nuevo".
  api.post("/labels/import", async (req, res) => {
    const items = (Array.isArray(req.body?.items) ? req.body.items : []).filter(it => obj(it?.entry) && (it.product_id === "nuevo" || UUID_RE.test(it.product_id || "")));
    if (!items.length) return bad(res, "Nada que importar");
    const ids = items.map(it => it.product_id).filter(id => id !== "nuevo");
    if (new Set(ids).size !== ids.length) return bad(res, "Dos etiquetas apuntan al mismo producto");
    const c = await pool.connect();
    const done = [];
    try {
      await c.query("BEGIN");
      for (const { entry, product_id } of items) {
        const ref = refOf(entry), name = nameOf(entry), brand = brandOf(entry), { values, portion, unit } = nutritionOf(entry);
        let id = product_id;
        if (ref) await c.query("UPDATE products SET label_ref=NULL WHERE label_ref=$1 AND id::text<>$2", [ref, id]);
        if (id === "nuevo") {
          if (!name) throw Object.assign(new Error("Una etiqueta sin nombre no puede crear producto"), { status: 400 });
          id = (await c.query("INSERT INTO products (name, brand, unit) VALUES ($1,$2,$3) RETURNING id", [name.slice(0, 120), brand?.slice(0, 80) || null, unit || "g"])).rows[0].id;
        }
        const cols = Object.keys(values);
        // La etiqueta manda en la nutrición; lo que falta en el JSON se conserva. Marca, porción, unidad y código solo si estaban vacíos.
        const r = await c.query(`UPDATE products SET label=$1, label_ref=$2, label_at=now(),
            ${cols.map((k, i) => `${k}=COALESCE($${i + 3}, ${k})`).join(", ")},
            brand=COALESCE(brand, $${cols.length + 3}), serving_g=COALESCE(serving_g, $${cols.length + 4}),
            unit=CASE WHEN $${cols.length + 5}::text IS NOT NULL AND kcal IS NULL AND protein IS NULL THEN $${cols.length + 5} ELSE unit END,
            barcode=COALESCE(barcode, $${cols.length + 6}), updated_at=now()
          WHERE id=$${cols.length + 7} RETURNING id, name`,
          [JSON.stringify(entry), ref, ...cols.map(k => values[k]), brand?.slice(0, 80) || null, portion, unit, barcodeOf(entry), id]);
        if (!r.rows[0]) throw Object.assign(new Error("Producto no encontrado"), { status: 404 });
        done.push(r.rows[0]);
      }
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      if (e.status) return res.status(e.status).json({ error: e.message });
      throw e;
    } finally { c.release(); }
    res.json({ imported: done });
  });

  api.delete("/products/:id/label", async (req, res) => {
    if (UUID_RE.test(req.params.id)) await q("UPDATE products SET label=NULL, label_ref=NULL, label_at=NULL WHERE id=$1", [req.params.id]);
    res.json({ ok: true });
  });

  return { norm, matchOf, nutritionOf, entriesOf };
};
