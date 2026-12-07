import json
import logging
import time
from collections.abc import Callable
from typing import Any
from urllib.parse import urlsplit
from uuid import uuid4

from bottle import Bottle, HTTPError, request, response, static_file
from filelock import Timeout
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from ha_kuma_proxy.domain.clients import DependencyError
from ha_kuma_proxy.domain.service import Service, ServiceError

log = logging.getLogger(__name__)


def create_app(service: Service) -> Any:
    from ha_kuma_proxy.api.routes.sensors import register_sensor_routes

    app = Bottle()

    @app.hook("before_request")
    def before() -> None:
        request.environ["start"] = time.monotonic()
        request.environ["request_id"] = str(uuid4())
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("Origin")
            if origin and urlsplit(origin).netloc != request.headers.get("Host"):
                raise HTTPError(403, "Cross-origin mutations are not allowed")
            if request.headers.get("Content-Type", "").split(";")[0] != "application/json":
                raise HTTPError(415, "Use application/json")
            if request.content_length and request.json is None:
                raise HTTPError(400, "A JSON body is required")

    @app.hook("after_request")
    def after() -> None:
        response.set_header("X-Request-ID", request.environ.get("request_id", ""))
        response.set_header(
            "Cache-Control",
            "public, max-age=604800, immutable" if request.path.startswith("/assets/")
            and response.status_code == 200 else "no-store",
        )
        response.set_header("X-Content-Type-Options", "nosniff")
        log.info(
            "%s %s status=%s duration_ms=%.1f request_id=%s",
            request.method, request.path, response.status_code,
            (time.monotonic() - request.environ.get("start", time.monotonic())) * 1000,
            request.environ.get("request_id"),
        )

    def endpoint(callback: Callable[..., Any]) -> Callable[..., Any]:
        def wrapped(*args: Any, **kwargs: Any) -> Any:
            try:
                return callback(*args, **kwargs)
            except ServiceError as exc:
                raise HTTPError(exc.status, str(exc)) from exc
            except ValidationError as exc:
                messages = "; ".join(error["msg"] for error in exc.errors(include_input=False))
                raise HTTPError(422, messages) from exc
            except DependencyError as exc:
                raise HTTPError(503, str(exc)) from exc
            except Timeout as exc:
                raise HTTPError(409, "Another sync is running; retry shortly") from exc
            except SQLAlchemyError as exc:
                log.error("Database operation failed (%s)", type(exc).__name__)
                raise HTTPError(503, "Database unavailable; check service logs") from exc
        return wrapped

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "service": "ha-kuma-proxy"}

    @app.get("/ready")
    @endpoint
    def ready() -> dict[str, str]:
        with service.engine.connect() as connection:
            connection.execute(text("SELECT entity_id FROM ha_kuma_sensors LIMIT 1"))
        service.ha.states()
        service.kuma.call("GET", "/ready")
        return {"status": "ok"}

    register_sensor_routes(app, service, endpoint)

    def error_handler(error: Any) -> str:
        response.content_type = "application/json"
        codes = {400: "malformed_request", 403: "forbidden", 404: "not_found",
                 409: "conflict", 415: "unsupported_media_type",
                 422: "validation_error", 503: "dependency_not_ready"}
        return json.dumps({
            "status": "error", "code": codes.get(error.status_code, "internal_error"),
            "error": str(error.body) if error.status_code < 500 or error.status_code == 503
            else "Internal server error; check service logs",
        })

    for code in (400, 403, 404, 405, 409, 413, 415, 422, 500, 503):
        app.error(code)(error_handler)

    @app.get("/<path:path>")
    def spa(path: str) -> Any:
        if path.startswith("api/"):
            raise HTTPError(404, "API route not found")
        root = service.settings.static_dir.resolve()
        if (root / path).is_file():
            result = static_file(path, root=str(root))
            if path.startswith("assets/"):
                result.set_header("Cache-Control", "public, max-age=604800, immutable")
            return result
        return static_file("index.html", root=str(root))

    @app.get("/")
    def index() -> Any:
        return static_file("index.html", root=str(service.settings.static_dir.resolve()))

    return app
