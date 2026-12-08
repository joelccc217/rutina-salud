// Ingreso con biometría del celular (passkeys / WebAuthn): huella, rostro o bloqueo de pantalla.
// La contraseña sigue funcionando como respaldo y es la forma de entrar para registrar el primer dispositivo.
// WebAuthn exige HTTPS y que el dominio coincida. Por defecto se toman del pedido (detrás del proxy de
// Easypanel llegan X-Forwarded-Proto/Host); se pueden fijar con WEBAUTHN_RP_ID y WEBAUTHN_ORIGIN.
const {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} = require("@simplewebauthn/server");

module.exports = function register(app, api, h) {
  const { q, one, bad, setSession, tooMany, addFail, clearFail } = h;
  const RP_NAME = "Rutina L5-S1";
  const ENV_RP_ID = (process.env.WEBAUTHN_RP_ID || "").trim();
  const ENV_ORIGINS = (process.env.WEBAUTHN_ORIGIN || "").split(",").map(s => s.trim().replace(/\/$/, "")).filter(Boolean);
  const rpIdOf = req => ENV_RP_ID || req.hostname;
  const originsOf = req => (ENV_ORIGINS.length ? ENV_ORIGINS : [`${req.protocol}://${req.get("host")}`]);

  // Retos de un solo uso, 5 minutos (un solo contenedor: basta memoria).
  const challenges = new Map();
  const TTL = 5 * 60e3;
  function keep(challenge, kind, userId = null) {
    const now = Date.now();
    for (const [k, v] of challenges) if (v.exp < now) challenges.delete(k);
    challenges.set(challenge, { kind, userId, exp: now + TTL });
  }
  const take = (kind, userId = null) => challenge => {
    const c = challenges.get(challenge);
    challenges.delete(challenge);
    return !!c && c.kind === kind && c.exp >= Date.now() && (userId === null || c.userId === userId);
  };

  function deviceName(ua = "") {
    const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iPhone" : /Mac OS/i.test(ua) ? "Mac" : /Windows/i.test(ua) ? "Windows" : /Linux/i.test(ua) ? "Linux" : "Dispositivo";
    const br = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
    return br ? `${os} · ${br}` : os;
  }
  const out = r => ({ id: r.id, name: r.name, createdAt: r.created_at, lastUsed: r.last_used, synced: r.backed_up });

  /* ----- Con sesión: registrar y administrar dispositivos ----- */
  api.get("/passkeys", async (req, res) => {
    res.json((await q("SELECT * FROM passkeys WHERE user_id=$1 ORDER BY created_at", [req.user.id])).map(out));
  });

  api.post("/passkeys/register/options", async (req, res) => {
    const existing = await q("SELECT id, transports FROM passkeys WHERE user_id=$1", [req.user.id]);
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: rpIdOf(req),
      userName: req.user.username,
      userID: Buffer.from(`u${req.user.id}`),
      attestationType: "none",
      excludeCredentials: existing.map(c => ({ id: c.id, transports: c.transports || undefined })),
      authenticatorSelection: { residentKey: "required", userVerification: "required", authenticatorAttachment: "platform" },
    });
    keep(options.challenge, "reg", req.user.id);
    res.json(options);
  });

  api.post("/passkeys/register/verify", async (req, res) => {
    let v;
    try {
      v = await verifyRegistrationResponse({
        response: req.body?.response,
        expectedChallenge: take("reg", req.user.id),
        expectedOrigin: originsOf(req),
        expectedRPID: rpIdOf(req),
        requireUserVerification: true,
      });
    } catch (e) { return bad(res, `No se pudo registrar: ${e.message}`); }
    if (!v.verified) return bad(res, "No se pudo verificar el dispositivo");
    const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
    const name = String(req.body?.name || "").trim().slice(0, 60) || deviceName(req.get("user-agent"));
    await q(`INSERT INTO passkeys (id, user_id, public_key, counter, transports, device_type, backed_up, name)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
      [credential.id, req.user.id, Buffer.from(credential.publicKey), credential.counter, credential.transports || null, credentialDeviceType, credentialBackedUp, name]);
    res.json(out(await one("SELECT * FROM passkeys WHERE id=$1", [credential.id])));
  });

  api.put("/passkeys/:id", async (req, res) => {
    const name = String(req.body?.name || "").trim().slice(0, 60);
    if (!name) return bad(res, "Falta el nombre");
    const r = await one("UPDATE passkeys SET name=$1 WHERE id=$2 AND user_id=$3 RETURNING *", [name, req.params.id, req.user.id]);
    r ? res.json(out(r)) : res.status(404).json({ error: "no existe" });
  });

  api.delete("/passkeys/:id", async (req, res) => {
    await q("DELETE FROM passkeys WHERE id=$1 AND user_id=$2", [req.params.id, req.user.id]);
    res.json({ ok: true });
  });

  /* ----- Sin sesión: entrar con huella o rostro ----- */
  // Passkeys "descubribles": el celular ofrece la cuenta guardada, no hace falta escribir el usuario.
  app.post("/api/passkey/login/options", async (req, res) => {
    if (tooMany(req.ip)) return res.status(429).json({ error: "Demasiados intentos. Espera 15 minutos." });
    const options = await generateAuthenticationOptions({ rpID: rpIdOf(req), userVerification: "required" });
    keep(options.challenge, "auth");
    res.json(options);
  });

  app.post("/api/passkey/login/verify", async (req, res) => {
    const ip = req.ip;
    if (tooMany(ip)) return res.status(429).json({ error: "Demasiados intentos. Espera 15 minutos." });
    const response = req.body?.response;
    const cred = response?.id ? await one("SELECT * FROM passkeys WHERE id=$1", [String(response.id)]) : null;
    if (!cred) { addFail(ip); return bad(res, "Este dispositivo no está registrado. Entra con tu contraseña y actívalo en Cuenta → Ingreso con huella."); }
    let v;
    try {
      v = await verifyAuthenticationResponse({
        response,
        expectedChallenge: take("auth"),
        expectedOrigin: originsOf(req),
        expectedRPID: rpIdOf(req),
        credential: { id: cred.id, publicKey: new Uint8Array(cred.public_key), counter: +cred.counter, transports: cred.transports || undefined },
        requireUserVerification: true,
      });
    } catch (e) { addFail(ip); return bad(res, `No se pudo verificar: ${e.message}`); }
    if (!v.verified) { addFail(ip); return bad(res, "No se pudo verificar"); }
    clearFail(ip);
    await q("UPDATE passkeys SET counter=$1, last_used=now() WHERE id=$2", [v.authenticationInfo.newCounter, cred.id]);
    const u = await one("UPDATE users SET last_login=now() WHERE id=$1 RETURNING *", [cred.user_id]);
    setSession(req, res, u);
    res.json({ username: u.username });
  });
};
