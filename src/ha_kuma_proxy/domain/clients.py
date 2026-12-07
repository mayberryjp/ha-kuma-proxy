import json
import re
from collections.abc import Iterator
from contextlib import closing, contextmanager
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import httpx
import websocket
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ha_kuma_proxy.config import Settings


class DependencyError(Exception):
    pass


class MutationRejected(DependencyError):
    pass


class HAState(BaseModel):
    entity_id: str = Field(pattern=r"^[a-z0-9_]+\.[a-z0-9_]+$")
    state: str
    attributes: dict[str, Any] = Field(default_factory=dict)
    last_changed: str | None = None
    last_updated: str | None = None


class RemoteMonitor(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: int = Field(ge=1)
    description: str | None = None
    type: str | None = None


class HomeAssistant:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def states(self) -> list[HAState]:
        try:
            with httpx.Client(timeout=self.settings.request_timeout_seconds) as client:
                response = client.get(
                    f"{self.settings.ha_base_url}/api/states",
                    headers={"Authorization": (
                        f"Bearer {self.settings.ha_bearer_token.get_secret_value()}"
                    )},
                )
                response.raise_for_status()
                data = response.json()
            if not isinstance(data, list):
                raise DependencyError("HA returned an invalid states response")
            return [HAState.model_validate(item) for item in data]
        except (httpx.HTTPError, ValueError, ValidationError) as exc:
            raise DependencyError("HA sensor sync failed; check URL, token, and connectivity") from exc

    @contextmanager
    def connection(self) -> Iterator[websocket.WebSocket]:
        parts = urlsplit(self.settings.ha_base_url)
        url = urlunsplit((
            "wss" if parts.scheme == "https" else "ws",
            parts.netloc, parts.path + "/api/websocket", "", "",
        ))
        with closing(websocket.create_connection(
            url, timeout=self.settings.request_timeout_seconds
        )) as connection:
            handshake = json.loads(connection.recv())
            if not isinstance(handshake, dict) or handshake.get("type") != "auth_required":
                raise DependencyError("Unexpected HA WebSocket handshake")
            connection.send(json.dumps({
                "type": "auth",
                "access_token": self.settings.ha_bearer_token.get_secret_value(),
            }))
            auth = json.loads(connection.recv())
            if not isinstance(auth, dict) or auth.get("type") != "auth_ok":
                raise DependencyError("HA registry authentication failed")
            yield connection

    def command(
        self, connection: websocket.WebSocket, index: int, command: str,
        fields: dict[str, object] | None = None, *, allow_not_found: bool = False,
    ) -> Any:
        connection.send(json.dumps({"id": index, "type": command, **(fields or {})}))
        result = json.loads(connection.recv())
        if not isinstance(result, dict) or result.get("id") != index:
            raise DependencyError("HA returned an invalid WebSocket response")
        if result.get("success") is not True:
            error = result.get("error")
            if not isinstance(error, dict):
                raise DependencyError("HA returned an invalid WebSocket error response")
            code = error.get("code")
            if allow_not_found and code == "not_found":
                return None
            if code in {"unauthorized", "not_allowed"}:
                raise DependencyError(f"HA rejected {command}: administrator permissions required")
            raise DependencyError(f"HA rejected {command}; check registry availability")
        if "result" not in result:
            raise DependencyError("HA returned an incomplete WebSocket acknowledgement")
        return result.get("result")

    def registry_entity(self, entity_id: str) -> dict[str, Any] | None:
        try:
            with self.connection() as connection:
                result = self.command(
                    connection, 1, "config/entity_registry/get",
                    {"entity_id": entity_id}, allow_not_found=True,
                )
                if result is not None and not isinstance(result, dict):
                    raise DependencyError("HA returned an invalid entity registry entry")
                if result is not None and result.get("entity_id") != entity_id:
                    raise DependencyError("HA returned a registry entry for a different entity")
                return result
        except (websocket.WebSocketException, OSError, ValueError) as exc:
            raise DependencyError("HA registry lookup failed; check WebSocket access and token") from exc

    def delete_entity(self, entity_id: str) -> None:
        try:
            with self.connection() as connection:
                result = self.command(
                    connection, 1, "config/entity_registry/remove",
                    {"entity_id": entity_id}, allow_not_found=True,
                )
                if result is not None:
                    raise DependencyError("HA returned an unexpected entity deletion acknowledgement")
        except (websocket.WebSocketException, OSError, ValueError) as exc:
            raise DependencyError(
                "HA deletion acknowledgement unavailable. Refresh sensors before retrying."
            ) from exc

    def grouping(self) -> tuple[dict[str, dict[str, Any]], str | None]:
        try:
            with self.connection() as connection:
                results: list[list[dict[str, Any]]] = []
                for index, command in enumerate(
                    ["config/entity_registry/list", "config/device_registry/list"], start=1
                ):
                    result = self.command(connection, index, command)
                    if not isinstance(result, list):
                        raise DependencyError("HA returned an invalid registry")
                    results.append(result)
                entities, devices = results
                device_map = {device["id"]: device for device in devices}
                return {
                    entity["entity_id"]: {
                        "device": device_map.get(entity.get("device_id"), {}).get("name_by_user")
                        or device_map.get(entity.get("device_id"), {}).get("name"),
                        "integration": entity.get("platform"),
                        "device_id": entity.get("device_id"),
                        "manufacturer": device_map.get(entity.get("device_id"), {}).get("manufacturer"),
                        "model": device_map.get(entity.get("device_id"), {}).get("model"),
                        "area_id": entity.get("area_id")
                        or device_map.get(entity.get("device_id"), {}).get("area_id"),
                        "original_name": entity.get("original_name"),
                        "entity_category": entity.get("entity_category"),
                    }
                    for entity in entities
                    if re.fullmatch(r"(sensor|binary_sensor)\.[a-z0-9_]+", entity["entity_id"])
                }, None
        except (websocket.WebSocketException, OSError, ValueError, KeyError,
                TypeError, DependencyError) as exc:
            detail = str(exc) if isinstance(exc, DependencyError) else (
                f"WebSocket communication failed ({type(exc).__name__})"
            )
            return {}, (
                "Device/integration grouping unavailable. Check HA WebSocket access and "
                f"registry permissions; sensors are still listed by domain. {detail}"
            )


class Kuma:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def call(self, method: str, path: str, payload: dict[str, object] | None = None) -> Any:
        try:
            with httpx.Client(timeout=self.settings.request_timeout_seconds) as client:
                response = client.request(
                    method, f"{self.settings.uk_v2_base_url}{path}",
                    headers={"X-API-Key": self.settings.uk_v2_api_key.get_secret_value()},
                    json=payload,
                )
                response.raise_for_status()
                data = response.json()
            if isinstance(data, dict) and data.get("ok") is False:
                raise DependencyError("Kuma rejected the monitor operation")
            if method != "GET" and (
                not isinstance(data, dict) or data.get("ok") is not True
            ):
                raise DependencyError("Kuma returned an invalid operation acknowledgement")
            return data
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code in {400, 401, 403, 404, 405, 415, 422}:
                raise MutationRejected(
                    f"Kuma rejected the request (HTTP {exc.response.status_code}); "
                    "check the API key and JSON-query compatibility patch"
                ) from exc
            raise DependencyError(
                "Kuma request failed; check sidecar readiness and connectivity"
            ) from exc
        except (httpx.HTTPError, ValueError) as exc:
            raise DependencyError(
                "Kuma request failed; check sidecar readiness, API key, and JSON-query patch"
            ) from exc

    def monitors(self) -> list[RemoteMonitor]:
        data = self.call("GET", "/v1/monitors")
        try:
            return [RemoteMonitor.model_validate(item) for item in data["monitors"]]
        except (KeyError, TypeError, ValidationError) as exc:
            raise DependencyError("Kuma returned an invalid monitor listing") from exc

    def monitor(self, monitor_id: int) -> RemoteMonitor:
        data = self.call("GET", f"/v1/monitors/{monitor_id}")
        try:
            monitor = RemoteMonitor.model_validate(data)
        except ValidationError as exc:
            raise DependencyError("Kuma returned an invalid monitor detail") from exc
        if monitor.id != monitor_id:
            raise DependencyError("Kuma returned a different monitor than requested")
        return monitor

    def create(self, payload: dict[str, object]) -> int:
        data = self.call("POST", "/v1/monitors", payload)
        monitor_id = data.get("monitorID") if isinstance(data, dict) else None
        if type(monitor_id) is not int or monitor_id < 1:
            raise DependencyError("Kuma did not acknowledge a valid monitor ID")
        return monitor_id

    def update(self, monitor_id: int, payload: dict[str, object]) -> None:
        patch = {key: value for key, value in payload.items() if key != "type"}
        self.call("PATCH", f"/v1/monitors/{monitor_id}", patch)

    def delete(self, monitor_id: int) -> None:
        self.call("DELETE", f"/v1/monitors/{monitor_id}")
