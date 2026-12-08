# Rutina L5-S1 · Salud · Productos

App web instalable en el celular (PWA) para:

- **Rutina**: 7 días, registro de kg/reps por serie, historial, temporizador de descanso a pantalla completa, export CSV/JSON. Funciona **sin señal** en el gimnasio y sube los cambios al volver la conexión.
- **Salud**: proteína y calorías con botones rápidos (o desde un producto guardado), agua, peso corporal con gráfico y resumen de 7 días.
- **Productos**: fotos (frente, etiqueta nutricional, precio), nutrición por 100 g/ml, precios por tienda y fecha, ofertas vigentes, y **comparador** (proteína por 100 kcal, proteína por sol, precio por kg, azúcar, sodio…).

Stack: **Angular 22 + Angular Material** (frontend) · **Node 24 + Express 5** (API) · **PostgreSQL** · fotos en un volumen. Un solo contenedor para la app y un servicio Postgres.

```
api/        API Node (server.js, schema.sql: tablas creadas al arrancar)
web/        Frontend Angular (PWA)
Dockerfile  Build en 2 etapas: Angular → imagen Node que sirve todo en el puerto 3000
```

## Desplegar en Easypanel

1. **Proyecto**: crea uno (p. ej. `salud`) o usa uno existente.
2. **Base de datos**: *+ Service → Postgres*. Nombre `db`. Al crearse, copia la **Internal Connection URL** (algo como `postgres://postgres:CLAVE@salud_db:5432/salud`).
3. **App**: *+ Service → App*, nombre `app`.
   - **Source → GitHub**: owner `joelccc217`, repo `rutina-salud`, branch `main`, build path `/`.
     (Si no aparece, en *Settings → GitHub* de Easypanel agrega un token de GitHub con acceso al repo.)
   - **Build → Dockerfile** (archivo `Dockerfile`).
   - **Environment**:
     ```
     DATABASE_URL=<la Internal Connection URL del paso 2>
     APP_USER=<tu usuario, p. ej. joel>
     APP_PASSWORD=<contraseña inicial>
     ```
     El usuario se crea en el primer arranque. Después cambias la contraseña desde la app (ícono de cuenta → *Cambiar contraseña*); `APP_PASSWORD` ya no se usa salvo para recuperarla.
   - **Mounts → Add Volume**: name `data`, mount path `/data` (ahí se guardan las fotos).
   - **Domains**: agrega tu dominio o el que te da Easypanel, **puerto 3000**, HTTPS activado.
4. **Deploy**. Comprueba `https://tu-dominio/api/health` → `{"ok":true}`.

### Despliegue automático
Cada PR se compila en GitHub Actions (API, Angular e imagen Docker). Al hacer merge a `main`, la acción llama al webhook de Easypanel y se despliega solo.

Configuración (una vez):
1. Easypanel → `app` → **Implementaciones** → copia la URL de *Activación de implementación*.
2. GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**: nombre `EASYPANEL_DEPLOY_URL`, valor esa URL.

No actives también el *Auto Deploy* de Easypanel, o se desplegará dos veces por cada cambio.

### Registrar productos y ofertas (sin IA)
Pestaña **Registrar**:
- **Pendientes**: en la tienda tomas fotos (frente, etiqueta, precio) y opcionalmente tienda, precio y oferta; se guardan al instante. Luego tocas *Transcribir* y llenas los datos viendo la foto al lado (toca la foto para acercar). Al guardar, las fotos pasan al producto.
- **Escribir**: frases simples («avena Quaker 900 g 11.50 Tottus oferta hasta 15/12») o el escáner de código de barras, que trae la nutrición de Open Food Facts.
Siempre ves una tarjeta para revisar antes de guardar, con la comparación contra tus precios anteriores.

### Instalar en el celular
Abre el dominio, entra con la contraseña y:
- **Android (Chrome)**: menú ⋮ → *Instalar app*.
- **iPhone (Safari)**: Compartir → *Agregar a inicio*.

### Pasar tu historial de la versión HTML anterior
En el HTML viejo: *Historial → Respaldo* (descarga un JSON). En la app: *Rutina → Historial → Importar*.

### Seguridad y acceso
- Usuario y contraseña (guardada con hash scrypt). Sesión de 90 días en cookie `HttpOnly`.
- 5 intentos fallidos bloquean el acceso 15 minutos.
- Menú de cuenta: cambiar contraseña (cierra las sesiones en otros dispositivos), cerrar sesión en todos.
- **Ingreso con huella o rostro (passkeys):** entra una vez con contraseña y la app ofrece activarlo en ese celular (también en ícono de cuenta → *Ingreso con huella*, donde ves y quitas dispositivos). Requiere HTTPS. El dominio se toma del pedido; si cambias de dominio o algo falla detrás del proxy, fija `WEBAUTHN_RP_ID=salud-app.3ppxcv.easypanel.host` y `WEBAUTHN_ORIGIN=https://salud-app.3ppxcv.easypanel.host`. Al cambiar de dominio hay que volver a registrar los dispositivos.
- **¿Olvidaste la contraseña?** En Easypanel → Entorno pon `APP_PASSWORD=<nueva>` y `RESET_PASSWORD=1`, implementa, entra, y luego borra `RESET_PASSWORD`.

### Pasos y actividad automáticos (Android)

1. En Google Health / Fit activa compartir con **Health Connect**.
2. Instala **HC Webhook** (Google Play, gratis, código abierto: github.com/mcnaveen/health-connect-webhook).
3. En la app web: *Salud → Actividad → Conectar celular*. Copia la URL (`/api/hc/webhook`) y el token, y en HC Webhook agrega el webhook en formato JSON con el encabezado `x-api-key: <token>`.
4. Tipos sugeridos: Pasos (resolución 15 min, «Count overlapping apps once»), Distancia, Calorías activas, Ejercicio, Sueño y Peso.

Los días se agrupan en la zona `APP_TZ` (por defecto `America/Lima`).

### Biblioteca de ejercicios

*Ejercicios* lista solo ejercicios compatibles con L5-S1, con fotos de [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (dominio público, Unlicense) guardadas en `web/public/ex-img/`. Cada ficha permite guardar un enlace de YouTube propio y notas.

## Respaldos
- Base de datos: en Easypanel, servicio Postgres → *Backups* (programa uno diario).
- Fotos: volumen `data` de la app.
- Desde la app: *Historial → Exportar CSV / Respaldo*.

## Desarrollo local
Con Docker: `docker compose up --build` → http://localhost:3000 (usuario `joel`, contraseña `cambia-esto`).

Sin Docker (necesitas un Postgres):
```
cd api && npm install && DATABASE_URL=postgres://... APP_PASSWORD=prueba node server.js
cd web && npm install && npx ng serve     # http://localhost:4200 (proxy a la API en :3000)
```

Las cifras de nutrición son aproximadas y orientativas; no sustituyen la indicación de un profesional de salud.
