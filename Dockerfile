FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ARG PIP_INDEX_URL=https://pypi.org/simple/
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    API_LISTEN_ADDRESS=0.0.0.0 \
    STATIC_DIR=/app/frontend/dist \
    DATABASE_URL=sqlite:////app/data/ha-kuma.db \
    TZ=America/New_York
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends supervisor tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home appuser \
    && mkdir /app/data \
    && chown appuser:appuser /app/data
COPY pyproject.toml README.md alembic.ini supervisord.conf ./
COPY src/ ./src/
COPY alembic/ ./alembic/
COPY --from=frontend /build/dist/ ./frontend/dist/
RUN pip install --no-cache-dir .
USER appuser
EXPOSE 8000
CMD ["supervisord", "-c", "/app/supervisord.conf", "-n"]
