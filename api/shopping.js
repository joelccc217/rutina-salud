// Lista de compras: ítems manuales + sugerencias según lo que comes y dónde está más barato.
module.exports = function register(api, h) {
  const { q, one, TZ, bad, UUID_RE, strOrNull } = h;

  const LIST = `SELECT si.id, si.product_id AS "productId", si.name, si.qty, si.done, si.created_at,
      bp.price, bp.qty AS pack, bp.store, p.unit
    FROM shopping_items si
    LEFT JOIN products p ON p.id = si.product_id
    LEFT JOIN LATERAL (SELECT pr.price, pr.qty, s.name AS store FROM prices pr LEFT JOIN stores s ON s.id = pr.store_id
       WHERE pr.product_id = si.product_id AND pr.date >= CURRENT_DATE - 90
       ORDER BY CASE WHEN pr.qty > 0 THEN pr.price / pr.qty END NULLS LAST, pr.date DESC LIMIT 1) bp ON true
    ORDER BY si.done, bp.store NULLS LAST, lower(si.name)`;

  api.get("/shopping", async (req, res) => res.json(await q(LIST)));
  api.post("/shopping", async (req, res) => {
    const b = req.body || {}, name = strOrNull(b.name, 120);
    const pid = UUID_RE.test(b.productId || "") ? b.productId : null;
    if (!name) return bad(res, "Falta el nombre");
    const dup = pid ? await one("SELECT id FROM shopping_items WHERE product_id=$1 AND NOT done", [pid]) : null;
    if (dup) { await q("UPDATE shopping_items SET qty=COALESCE($2, qty) WHERE id=$1", [dup.id, strOrNull(b.qty, 40)]); return res.json(dup); }
    res.json(await one("INSERT INTO shopping_items (product_id, name, qty) VALUES ($1,$2,$3) RETURNING id", [pid, name, strOrNull(b.qty, 40)]));
  });
  api.put("/shopping/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return bad(res, "id inválido");
    const b = req.body || {};
    await q("UPDATE shopping_items SET done=COALESCE($2, done), qty=COALESCE($3, qty) WHERE id=$1",
      [req.params.id, typeof b.done === "boolean" ? b.done : null, strOrNull(b.qty, 40)]);
    res.json({ ok: true });
  });
  api.delete("/shopping/:id", async (req, res) => {
    if (UUID_RE.test(req.params.id)) await q("DELETE FROM shopping_items WHERE id=$1", [req.params.id]);
    res.json({ ok: true });
  });
  api.post("/shopping/clear-done", async (req, res) => { await q("DELETE FROM shopping_items WHERE done"); res.json({ ok: true }); });

  /** Productos que comiste en los últimos 14 días → cuánto necesitas para N días y cuántos envases. */
  api.get("/shopping/suggest", async (req, res) => {
    const days = Math.min(30, Math.max(3, Math.round(+req.query.days || 7)));
    const rows = await q(`
      SELECT p.id, p.name, p.brand, p.unit, sum(m.grams) / 14.0 AS per_day,
        bp.price, bp.qty AS pack, bp.store
      FROM meals m JOIN products p ON p.id = m.product_id
      LEFT JOIN LATERAL (SELECT pr.price, pr.qty, s.name AS store FROM prices pr LEFT JOIN stores s ON s.id = pr.store_id
         WHERE pr.product_id = p.id AND pr.qty > 0 AND pr.date >= CURRENT_DATE - 90 ORDER BY pr.price / pr.qty, pr.date DESC LIMIT 1) bp ON true
      WHERE m.date >= (now() AT TIME ZONE $1)::date - 14 AND m.grams > 0
        AND NOT EXISTS (SELECT 1 FROM shopping_items si WHERE si.product_id = p.id AND NOT si.done)
      GROUP BY p.id, bp.price, bp.qty, bp.store ORDER BY per_day DESC`, [TZ]);
    res.json(rows.map(r => {
      const need = r.per_day * days;
      const packs = r.pack ? Math.max(1, Math.ceil(need / r.pack - 0.15)) : null;   // tolera 15 % de sobrante
      return { productId: r.id, name: r.name + (r.brand ? " · " + r.brand : ""), unit: r.unit, need: Math.round(need),
        packs, pack: r.pack, store: r.store, cost: packs && r.price ? +(packs * r.price).toFixed(2) : null,
        qty: packs ? `${packs} × ${r.pack} ${r.unit}` : `${Math.round(need)} ${r.unit}` };
    }));
  });
};
