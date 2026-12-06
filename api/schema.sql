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
