FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim AS python-base

FROM python-base AS backend
ARG PIP_INDEX_URL=https://pypi.org/simple/
WORKDIR /build
COPY pyproject.toml README.md ./
COPY src/ ./src/
RUN pip install --no-cache-dir --no-compile --prefix=/install . "supervisor>=4.3,<5"

FROM python-base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    API_LISTEN_ADDRESS=0.0.0.0 \
    STATIC_DIR=/app/frontend/dist \
    DATABASE_URL=sqlite:////app/data/ha-kuma.db \
    TZ=America/New_York
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home appuser \
    && mkdir /app/data \
    && chown appuser:appuser /app/data
COPY --from=backend /install/ /usr/local/
COPY alembic.ini supervisord.conf ./
COPY alembic/ ./alembic/
COPY --from=frontend /build/dist/ ./frontend/dist/
USER appuser
EXPOSE 8000
CMD ["python", "-m", "ha_kuma_proxy.runtime", "container"]
