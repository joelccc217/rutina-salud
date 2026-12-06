# ---------- 1) Build del frontend Angular ----------
FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npx ng build --configuration production

# ---------- 2) API Node + estáticos ----------
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data WEB_DIR=/app/public
COPY api/package.json api/package-lock.json ./api/
RUN cd api && npm ci --omit=dev --no-audit --no-fund
COPY api/ ./api/
COPY --from=web /web/dist/web/browser ./public
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "api/server.js"]
