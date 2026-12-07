from collections.abc import Callable
from typing import Any

from bottle import HTTPError, request, response
from pydantic import BaseModel

from ha_kuma_proxy.domain.conditions import Condition
from ha_kuma_proxy.domain.service import Service


class DeleteSensorRequest(BaseModel):
    confirmation: str


def register_sensor_routes(
    app: Any, service: Service,
    endpoint: Callable[[Callable[..., Any]], Callable[..., Any]],
) -> None:
    @app.get("/api/sensors")
    @endpoint
    def listing() -> dict[str, Any]:
        result = service.listing()
        try:
            offset = int(request.query.get("offset", "0"))
            limit_raw = request.query.get("limit")
            limit = int(limit_raw) if limit_raw is not None else None
            if offset < 0 or (limit is not None and limit < 1):
                raise ValueError
        except ValueError as exc:
            raise HTTPError(422, "limit must be positive and offset must be nonnegative") from exc
        result["items"] = result["items"][offset:offset + limit if limit is not None else None]
        return result

    @app.post("/api/sync")
    @endpoint
    def sync() -> dict[str, Any]:
        service.sync()
        return service.listing()

    @app.post("/api/reconcile")
    @endpoint
    def reconcile() -> dict[str, Any]:
        service.reconcile()
        return service.listing()

    @app.put("/api/sensors/<entity_id>/rule")
    @endpoint
    def save(entity_id: str) -> dict[str, Any]:
        service.save(entity_id, Condition.model_validate(request.json))
        response.status = 202
        return service.listing()

    @app.delete("/api/sensors/<entity_id>/rule")
    @endpoint
    def remove(entity_id: str) -> dict[str, Any]:
        service.remove(entity_id)
        response.status = 202
        return service.listing()

    @app.delete("/api/sensors/<entity_id>")
    @endpoint
    def delete_sensor(entity_id: str) -> dict[str, Any]:
        body = DeleteSensorRequest.model_validate(request.json)
        if body.confirmation != entity_id:
            raise HTTPError(422, "Confirm deletion by entering the exact HA entity ID")
        service.delete_sensor(entity_id)
        return service.listing()
