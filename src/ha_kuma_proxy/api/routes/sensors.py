from collections.abc import Callable
from typing import Any

from bottle import HTTPError, request, response
from pydantic import BaseModel

from ha_kuma_proxy.domain.conditions import Condition
from ha_kuma_proxy.domain.service import InventoryQuery, Service


class EntityConfirmationRequest(BaseModel):
    confirmation: str


def register_sensor_routes(
    app: Any, service: Service,
    endpoint: Callable[[Callable[..., Any]], Callable[..., Any]],
) -> None:
    def dashboard_query() -> InventoryQuery:
        return InventoryQuery.model_validate(dict(request.query))

    def mutation_query() -> InventoryQuery | None:
        view = request.query.get("view")
        if view not in {None, "dashboard"}:
            raise HTTPError(422, "view must be dashboard")
        return dashboard_query() if view == "dashboard" else None

    def result(query: InventoryQuery | None) -> dict[str, Any]:
        return service.dashboard(query) if query is not None else service.listing()

    @app.get("/api/dashboard")
    @endpoint
    def dashboard() -> dict[str, Any]:
        return service.dashboard(dashboard_query())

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
        query = mutation_query()
        service.sync()
        return result(query)

    @app.post("/api/reconcile")
    @endpoint
    def reconcile() -> dict[str, Any]:
        query = mutation_query()
        service.reconcile()
        return result(query)

    @app.put("/api/sensors/<entity_id>/rule")
    @endpoint
    def save(entity_id: str) -> dict[str, Any]:
        query = mutation_query()
        service.save(entity_id, Condition.model_validate(request.json))
        response.status = 202
        return result(query)

    @app.delete("/api/sensors/<entity_id>/rule")
    @endpoint
    def remove(entity_id: str) -> dict[str, Any]:
        query = mutation_query()
        service.remove(entity_id)
        response.status = 202
        return result(query)

    @app.delete("/api/sensors/<entity_id>/rule/local")
    @endpoint
    def clear_local_rule(entity_id: str) -> dict[str, Any]:
        query = mutation_query()
        body = EntityConfirmationRequest.model_validate(request.json)
        if body.confirmation != entity_id:
            raise HTTPError(422, "Confirmation must match the exact HA entity ID")
        service.clear_local_rule(entity_id)
        return result(query)

    @app.delete("/api/sensors/<entity_id>")
    @endpoint
    def delete_sensor(entity_id: str) -> dict[str, Any]:
        query = mutation_query()
        body = EntityConfirmationRequest.model_validate(request.json)
        if body.confirmation != entity_id:
            raise HTTPError(422, "Confirm deletion by entering the exact HA entity ID")
        service.delete_sensor(entity_id)
        return result(query)
