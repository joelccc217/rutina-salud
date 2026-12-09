// Recordatorios con notificaciones push (Web Push + service worker de Angular) y resumen semanal.
// Las llaves VAPID se generan solas en el primer arranque y se guardan en settings.
const webpush = require("web-push");

const DEFAULTS = {
  workout: { on: true, time: "05:40", days: [1, 2, 3, 4, 5, 6, 0] },
  water: { on: true, from: "09:00", to: "20:00", every: 2 },
  weigh: { on: false, time: "06:15" },
  protein: { on: true, time: "19:30" },
  weekly: { on: true, time: "19:00" },     // domingos
};

module.exports = function register(api, h) {
  const { q, one, TZ, bad } = h;
  let ready = null;

  async function setup() {
    let v = (await one("SELECT value FROM settings WHERE key='_vapid'"))?.value;
    if (!v) {
      v = webpush.generateVAPIDKeys();
      await q("INSERT INTO settings (key, value) VALUES ('_vapid', $1) ON CONFLICT (key) DO NOTHING", [JSON.stringify(v)]);
      v = (await one("SELECT value FROM settings WHERE key='_vapid'")).value;
    }
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@localhost", v.publicKey, v.privateKey);
    return v.publicKey;
  }
  const key = () => (ready ||= setup());
  const config = async () => ({ ...DEFAULTS, ...((await one("SELECT value FROM settings WHERE key='reminders'"))?.value || {}) });

  async function sendAll(title, body, url = "/", opts = {}) {
    const subs = await q("SELECT endpoint, keys FROM push_subs");
    const payload = JSON.stringify({ notification: {
      title, body, icon: "/icon-192.png", badge: "/icon-192.png", tag: opts.tag || title, renotify: true,
      ...(opts.vibrate ? { vibrate: opts.vibrate, requireInteraction: true } : {}),
      data: { onActionClick: { default: { operation: "navigateLastFocusedOrOpen", url } } },
    } });
    let sent = 0;
    for (const s of subs) {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: opts.ttl || 3600, urgency: opts.urgency || "normal" }); sent++; }
      catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await q("DELETE FROM push_subs WHERE endpoint=$1", [s.endpoint]);
        else console.warn("Push:", e.statusCode || "", e.message);
      }
    }
    return sent;
  }

  /* ---------- Rutas ---------- */
  api.get("/push/key", async (req, res) => res.json({ publicKey: await key(), count: (await one("SELECT count(*)::int AS n FROM push_subs")).n }));
  api.post("/push/subscribe", async (req, res) => {
    const s = req.body || {};
    if (!/^https:\/\//.test(s.endpoint || "") || !s.keys?.p256dh || !s.keys?.auth) return bad(res, "Suscripción inválida");
    await key();
    await q(`INSERT INTO push_subs (endpoint, keys) VALUES ($1,$2) ON CONFLICT (endpoint) DO UPDATE SET keys=$2`,
      [s.endpoint, JSON.stringify({ p256dh: s.keys.p256dh, auth: s.keys.auth })]);
    res.json({ ok: true });
  });
  api.post("/push/unsubscribe", async (req, res) => {
    await q("DELETE FROM push_subs WHERE endpoint=$1", [String(req.body?.endpoint || "")]);
    res.json({ ok: true });
  });
  api.post("/push/test", async (req, res) => { await key(); res.json({ sent: await sendAll("Notificaciones activas", "Así se verán tus recordatorios.", "/salud") }); });
  // Fin del descanso con la app en segundo plano o la pantalla apagada: la app avisa al ocultarse y cancela al volver.
  let restTimer = null;
  api.post("/push/rest", async (req, res) => {
    clearTimeout(restTimer); restTimer = null;
    const at = +req.body?.at, wait = at - Date.now();
    if (!(wait > -5e3 && wait < 15 * 60e3)) return res.json({ ok: false });
    await key();
    const title = String(req.body?.title || "¡Descanso terminado!").slice(0, 80);
    const body = String(req.body?.body || "A la siguiente serie").slice(0, 160);
    const url = /^\/[\w\-/~]*$/.test(req.body?.url || "") ? req.body.url : "/rutina";
    restTimer = setTimeout(() => {
      restTimer = null;
      sendAll(title, body, url, { tag: "descanso", vibrate: [300, 120, 300, 120, 500], ttl: 120, urgency: "high" }).catch(e => console.warn("Push descanso:", e.message));
    }, Math.max(0, wait));
    res.json({ ok: true });
  });
  api.post("/push/rest/cancel", (req, res) => { clearTimeout(restTimer); restTimer = null; res.json({ ok: true }); });
  api.get("/reminders", async (req, res) => res.json(await config()));
  api.get("/weekly", async (req, res) => res.json(await weekly()));

  /* ---------- Resumen semanal ---------- */
  async function weekly() {
    const r = await one(`
      WITH d AS (SELECT (now() AT TIME ZONE $1)::date AS today)
      SELECT
        (SELECT count(DISTINCT date)::int FROM workout_sets, d WHERE date > today - 7) AS train_days,
        (SELECT count(DISTINCT date)::int FROM workout_sets, d WHERE date > today - 14 AND date <= today - 7) AS train_prev,
        (SELECT count(*)::int FROM workout_sets, d WHERE date > today - 7) AS sets,
        (SELECT round(avg(p))::int FROM (SELECT sum(protein) p FROM meals, d WHERE date > today - 7 GROUP BY date) x) AS protein,
        (SELECT round(avg(p))::int FROM (SELECT sum(protein) p FROM meals, d WHERE date > today - 14 AND date <= today - 7 GROUP BY date) x) AS protein_prev,
        (SELECT round(avg(ml))::int FROM water, d WHERE date > today - 7 AND ml > 0) AS water,
        (SELECT round(avg(kg), 1) FROM body_weight, d WHERE date > today - 7) AS weight,
        (SELECT round(avg(kg), 1) FROM body_weight, d WHERE date > today - 14 AND date <= today - 7) AS weight_prev,
        (SELECT round(avg(s))::int FROM (SELECT sum(value) s FROM activity_samples, d
           WHERE type='steps' AND (start_time AT TIME ZONE $1)::date > today - 7 GROUP BY (start_time AT TIME ZONE $1)::date) x) AS steps,
        (SELECT round(avg(s))::int FROM (SELECT sum(value) s FROM activity_samples, d
           WHERE type='steps' AND (start_time AT TIME ZONE $1)::date > today - 14 AND (start_time AT TIME ZONE $1)::date <= today - 7
           GROUP BY (start_time AT TIME ZONE $1)::date) x) AS steps_prev`, [TZ]);
    return r;
  }
  function weeklyText(w) {
    const parts = [`${w.train_days}/7 días entrenados (${w.sets} series)`];
    if (w.protein) parts.push(`${w.protein} g de proteína al día`);
    if (w.weight) parts.push(`peso ${w.weight} kg${w.weight_prev ? ` (${w.weight - w.weight_prev >= 0 ? "+" : ""}${(w.weight - w.weight_prev).toFixed(1)})` : ""}`);
    if (w.steps) parts.push(`${w.steps.toLocaleString("es-PE")} pasos/día`);
    return parts.join(" · ");
  }

  /* ---------- Programador (cada minuto, hora de Lima) ---------- */
  const sentToday = new Map();   // clave → fecha
  const once = (k, date) => { if (sentToday.get(k) === date) return false; sentToday.set(k, date); return true; };
  const toMin = t => { const [h, m] = String(t || "").split(":").map(Number); return h * 60 + (m || 0); };
  async function tick() {
    if (!(await one("SELECT 1 FROM push_subs LIMIT 1"))) return;
    const now = await one(`SELECT to_char(now() AT TIME ZONE $1, 'HH24:MI') AS hm, extract(dow FROM now() AT TIME ZONE $1)::int AS dow,
                                  (now() AT TIME ZONE $1)::date AS today`, [TZ]);
    const c = await config(), m = toMin(now.hm), day = now.today, at = t => m === toMin(t);
    const goals = (await one("SELECT value FROM settings WHERE key='goals'"))?.value || {};
    await key();
    if (c.workout?.on && at(c.workout.time) && (c.workout.days || []).includes(now.dow) && once("workout", day)) {
      const done = await one("SELECT 1 FROM workout_sets WHERE date=$1 LIMIT 1", [day]);
      if (!done) await sendAll("Hora de entrenar", "Tu rutina de hoy te espera. Calienta con Bird-Dog y core activo.", "/rutina");
    }
    if (c.water?.on && m >= toMin(c.water.from) && m <= toMin(c.water.to) && (m - toMin(c.water.from)) % (Math.max(1, c.water.every) * 60) === 0
        && once("water" + m, day)) {
      const ml = (await one("SELECT ml FROM water WHERE date=$1", [day]))?.ml || 0, goal = goals.water || 2500;
      if (ml < goal) await sendAll("Toma agua", `Llevas ${ml} de ${goal} ml hoy.`, "/salud");
    }
    if (c.weigh?.on && at(c.weigh.time) && once("weigh", day)) {
      if (!(await one("SELECT 1 FROM body_weight WHERE date=$1", [day]))) await sendAll("Pésate", "En ayunas, antes de desayunar.", "/salud");
    }
    if (c.protein?.on && at(c.protein.time) && once("protein", day)) {
      const p = Math.round((await one("SELECT coalesce(sum(protein),0) AS p FROM meals WHERE date=$1", [day])).p);
      const w = (await one("SELECT kg FROM body_weight ORDER BY date DESC LIMIT 1"))?.kg;
      const goal = goals.protein || (w ? Math.round(w * 1.6) : 120);
      if (p < goal) await sendAll("Proteína del día", `Vas ${p} de ${goal} g. Te faltan ${goal - p} g.`, "/salud");
    }
    if (c.weekly?.on && now.dow === 0 && at(c.weekly.time) && once("weekly", day)) {
      await sendAll("Tu semana", weeklyText(await weekly()), "/salud");
    }
  }
  setInterval(() => tick().catch(e => console.warn("Recordatorios:", e.message)), 60e3).unref();
};
