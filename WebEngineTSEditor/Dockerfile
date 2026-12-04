# Dockerfile
# Multi-stage: builds the engine from source, then the Angular editor, then
# serves it from nginx under /editor/.
#
# Build context is the repository root (what it may read: Dockerfile.dockerignore).
# The image stands alone, but it is meant to sit behind virtual-lab's nginx
# (virtual-lab/docker-compose.editor.yml), which gives the editor the platform's
# origin — and with it /api/.

# ── Stage 0: engine, from the monorepo's WebEngineTS/ ─
FROM node:20.20.2-alpine3.23 AS engine
WORKDIR /engine
COPY WebEngineTS/package.json WebEngineTS/package-lock.json ./
RUN npm install --no-audit --no-fund
COPY WebEngineTS/ .
RUN mkdir /out && npm run build \
 && npm pack --ignore-scripts --pack-destination /out \
 && mv /out/*.tgz /out/WebEngineTS.tgz

# ── Stage 1: build ────────────────────────────────────
FROM node:20.20.2-alpine3.23 AS build
WORKDIR /app

COPY WebEngineTSEditor/app/package.json WebEngineTSEditor/app/package-lock.json ./
COPY --from=engine /out/WebEngineTS.tgz /engine/WebEngineTS.tgz
RUN npm pkg set dependencies.WebEngineTS=file:/engine/WebEngineTS.tgz

# `npm install`, not `npm ci`: the lockfile is generated on Windows and cannot
# record the optional native packages Alpine resolves instead.
RUN npm install --no-audit --no-fund

COPY WebEngineTSEditor/app/ .
RUN npx ng build --base-href /editor/

# ── Stage 2: nginx ────────────────────────────────────
FROM nginx:1.31.8-alpine
COPY --from=build /app/dist/browser /usr/share/nginx/html/editor
COPY WebEngineTSEditor/docker/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
