FROM node:24-bookworm-slim AS frontend
WORKDIR /web
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt npm ci --no-audit --no-fund
COPY src/ src/
COPY public/ public/
COPY voice/lines.json voice/generic.json voice/
COPY index.html vite.config.ts tsconfig.json ./
RUN npm run build

FROM python:3.12-slim-bookworm AS backend
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt export SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt PIP_CERT=/etc/ssl/certs/ca-certificates.crt && pip install --no-cache-dir uv==0.13.9 && uv sync --no-dev --frozen --no-cache --no-install-project

FROM python:3.12-slim-bookworm
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 SAATHI_DB_PATH=/data/saathi.sqlite3
RUN mkdir /data && chown 10001:10001 /data
COPY --from=backend /app/.venv .venv/
COPY --chown=10001:10001 --from=frontend /web/dist dist/
COPY --chown=10001:10001 server/ server/
COPY --chown=10001:10001 voice/lines.json voice/generic.json voice/
USER 10001:10001
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD ["python", "-c", "from urllib.request import urlopen; urlopen('http://127.0.0.1:3000/api/health', timeout=4).read()"]
CMD ["/app/.venv/bin/uvicorn", "server.main:app", "--host", "0.0.0.0", "--port", "3000", "--no-access-log"]
