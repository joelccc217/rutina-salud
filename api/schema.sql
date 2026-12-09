-- Esquema idempotente: se ejecuta al arrancar el servidor.

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

-- Rutina: una fila por serie. k = inicioSemana|ejercicio|nSerie (igual que la versión HTML).
CREATE TABLE IF NOT EXISTS workout_sets (
  k          TEXT PRIMARY KEY,
  week_start DATE NOT NULL,
  date       DATE NOT NULL,
  time       TEXT,
  day        TEXT,
  ex_id      TEXT NOT NULL,
  ex         TEXT,
  set_no     INT  NOT NULL,
  kg         NUMERIC,
  reps       INT,
  t          TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Esfuerzo percibido (RPE 6-10) anotado durante el descanso.
ALTER TABLE workout_sets ADD COLUMN IF NOT EXISTS rpe NUMERIC;
CREATE INDEX IF NOT EXISTS workout_sets_ex_date ON workout_sets (ex_id, date);
CREATE INDEX IF NOT EXISTS workout_sets_date ON workout_sets (date);

-- Productos y precios
CREATE TABLE IF NOT EXISTS stores (
  id   SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS products (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  brand      TEXT,
  category   TEXT,
  unit       TEXT NOT NULL DEFAULT 'g',      -- g o ml (la nutrición es por 100 g/ml)
  kcal       NUMERIC,
  protein    NUMERIC,
  carbs      NUMERIC,
  sugar      NUMERIC,
  fat        NUMERIC,
  sat_fat    NUMERIC,
  fiber      NUMERIC,
  sodium     NUMERIC,                        -- mg por 100 g/ml
  serving_g  NUMERIC,                        -- porción habitual que comes
  rating     INT,                            -- 1 a 5, opinión personal
  notes      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS products_name ON products (lower(name));

CREATE TABLE IF NOT EXISTS product_photos (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL DEFAULT 'frente', -- frente | etiqueta | precio | otro
  file       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_photos_product ON product_photos (product_id);

CREATE TABLE IF NOT EXISTS prices (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  store_id    INT REFERENCES stores(id) ON DELETE SET NULL,
  price       NUMERIC NOT NULL,              -- precio pagado / visto (S/)
  qty         NUMERIC,                       -- contenido total en g o ml (p. ej. 1000)
  is_offer    BOOLEAN NOT NULL DEFAULT false,
  offer_note  TEXT,                          -- "2x1", "-30%", etc.
  date        DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_until DATE,
  photo_id    UUID REFERENCES product_photos(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS prices_product ON prices (product_id, date DESC);

-- Salud
CREATE TABLE IF NOT EXISTS meals (
  id         UUID PRIMARY KEY,
  date       DATE NOT NULL,
  name       TEXT NOT NULL,
  protein    NUMERIC NOT NULL DEFAULT 0,
  kcal       NUMERIC NOT NULL DEFAULT 0,
  grams      NUMERIC,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  t          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meals_date ON meals (date);

CREATE TABLE IF NOT EXISTS water (
  date DATE PRIMARY KEY,
  ml   INT NOT NULL
);

CREATE TABLE IF NOT EXISTS body_weight (
  date DATE PRIMARY KEY,
  kg   NUMERIC NOT NULL
);

-- Usuarios (uno: el dueño). Contraseña con scrypt.
CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  username        TEXT NOT NULL UNIQUE,
  pass_hash       TEXT NOT NULL,
  session_version INT NOT NULL DEFAULT 1,
  last_login      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Actividad automática desde Health Connect (app Android "HC Webhook").
-- Intervalos de pasos, distancia y calorías activas. key = id de Health Connect o tipo|inicio.
CREATE TABLE IF NOT EXISTS activity_samples (
  key        TEXT PRIMARY KEY,
  type       TEXT NOT NULL,                  -- steps | distance | active_calories
  start_time TIMESTAMPTZ NOT NULL,
  end_time   TIMESTAMPTZ NOT NULL,
  value      NUMERIC NOT NULL,               -- pasos, metros o kcal
  source     TEXT,                           -- app que lo registró
  hc_id      TEXT
);
CREATE INDEX IF NOT EXISTS activity_samples_type_start ON activity_samples (type, start_time);
CREATE INDEX IF NOT EXISTS activity_samples_hc_id ON activity_samples (hc_id);

-- Sesiones de ejercicio y de sueño.
CREATE TABLE IF NOT EXISTS activity_sessions (
  key        TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,                  -- exercise | sleep
  type       TEXT,                           -- tipo de ejercicio de Health Connect
  start_time TIMESTAMPTZ NOT NULL,
  end_time   TIMESTAMPTZ NOT NULL,
  duration_s INT,
  steps      INT,
  distance_m NUMERIC,
  avg_hr     INT,
  source     TEXT,
  hc_id      TEXT
);
CREATE INDEX IF NOT EXISTS activity_sessions_start ON activity_sessions (start_time);
CREATE INDEX IF NOT EXISTS activity_sessions_hc_id ON activity_sessions (hc_id);

-- Biblioteca de ejercicios: video y notas propias por ejercicio.
CREATE TABLE IF NOT EXISTS exercise_notes (
  ex_id      TEXT PRIMARY KEY,
  video_url  TEXT,
  notes      TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Rutina: ejercicio de la biblioteca que reemplaza a uno de la rutina (slot = id del ejercicio original, p. ej. d1_1).
CREATE TABLE IF NOT EXISTS routine_swaps (
  slot       TEXT PRIMARY KEY,
  ex_id      TEXT NOT NULL,
  sets       TEXT,
  rest       INT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Código de barras y Nutri-Score (de Open Food Facts cuando existe).
ALTER TABLE products ADD COLUMN IF NOT EXISTS barcode TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS nutriscore TEXT;
CREATE INDEX IF NOT EXISTS products_barcode ON products (barcode);

-- Pendientes: fotos tomadas en la tienda para transcribir después (fotos en /data/uploads/inbox).
CREATE TABLE IF NOT EXISTS captures (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  photos      JSONB NOT NULL DEFAULT '[]',   -- [{ file, kind: frente | etiqueta | precio | otro }]
  store       TEXT,
  price       NUMERIC,
  qty         NUMERIC,
  is_offer    BOOLEAN NOT NULL DEFAULT false,
  offer_note  TEXT,
  date        DATE,
  valid_until DATE,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Diario de comidas: macros y momento del día.
ALTER TABLE meals ADD COLUMN IF NOT EXISTS carbs NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE meals ADD COLUMN IF NOT EXISTS fat NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE meals ADD COLUMN IF NOT EXISTS slot TEXT;   -- desayuno | almuerzo | cena | snack

-- Mejor compra: precio objetivo (S/ por kg o L) y lista de compras.
ALTER TABLE products ADD COLUMN IF NOT EXISTS alert_price NUMERIC;
CREATE TABLE IF NOT EXISTS shopping_items (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID REFERENCES products(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  qty        TEXT,                           -- "2 paquetes", "1 kg"…
  done       BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Notificaciones push (una fila por navegador/celular suscrito).
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint   TEXT PRIMARY KEY,
  keys       JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Etiqueta importada desde JSON (identificación, nutrición completa, ingredientes, alérgenos, claims…).
ALTER TABLE products ADD COLUMN IF NOT EXISTS label JSONB;
ALTER TABLE products ADD COLUMN IF NOT EXISTS label_ref TEXT;      -- id_producto del JSON, para reimportar sin duplicar
ALTER TABLE products ADD COLUMN IF NOT EXISTS label_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS products_label_ref ON products (label_ref);

-- Passkeys (huella / rostro del celular). Una fila por dispositivo registrado.
CREATE TABLE IF NOT EXISTS passkeys (
  id          TEXT PRIMARY KEY,                -- credential id (base64url)
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key  BYTEA NOT NULL,
  counter     BIGINT NOT NULL DEFAULT 0,
  transports  TEXT[],
  device_type TEXT,
  backed_up   BOOLEAN NOT NULL DEFAULT false,
  name        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS passkeys_user ON passkeys (user_id);
