import json
from unittest.mock import Mock

import httpx
import pytest

from ha_kuma_proxy.domain.clients import DependencyError, HomeAssistant, Kuma, MutationRejected
from ha_kuma_proxy.domain.conditions import Condition


def mock_http(monkeypatch, handler):
    original = httpx.Client
    monkeypatch.setattr(httpx, "Client", lambda **kwargs: original(
        transport=httpx.MockTransport(handler), **kwargs,
    ))


def test_exact_ha_and_sidecar_authorization(service, monkeypatch):
    requests = []

    def handler(request):
        requests.append(request)
        if request.url.path == "/api/states":
            return httpx.Response(200, json=[{
                "entity_id": "sensor.test", "state": "20", "attributes": {},
            }])
        if request.method == "POST":
            return httpx.Response(200, json={"ok": True, "monitorID": 123})
        if request.method in {"PATCH", "DELETE"}:
            return httpx.Response(200, json={"ok": True})
        return httpx.Response(200, json={
            "monitors": [{"id": 123, "type": "json-query", "description": "owned"}],
        })

    mock_http(monkeypatch, handler)
    assert HomeAssistant(service.settings).states()[0].entity_id == "sensor.test"
    kuma = Kuma(service.settings)
    assert kuma.create({"type": "json-query"}) == 123
    kuma.update(123, {"type": "json-query", "jsonPath": "state"})
    kuma.delete(123)
    assert kuma.monitors()[0].id == 123
    assert requests[0].headers["Authorization"] == "Bearer test-ha-token"
    assert requests[1].headers["X-API-Key"] == "test-kuma-key"
    assert json.loads(requests[2].content) == {"jsonPath": "state"}


def test_sidecar_rejects_unknown_acknowledgement(service, monkeypatch):
    mock_http(monkeypatch, lambda _: httpx.Response(200, json={}))
    with pytest.raises(DependencyError, match="acknowledgement"):
        Kuma(service.settings).update(1, {"jsonPath": "state"})


def test_definite_rejection_can_retry_create(service, monkeypatch):
    service.save("sensor.battery", Condition(kind="numeric", operator=">", value="20"))
    create = service.kuma.create
    service.kuma.create = Mock(side_effect=MutationRejected("Unsupported monitor type"))
    service.reconcile()
    assert service.listing()["items"][0]["rule"]["uncertain_create"] is False
    service.kuma.create = Mock(side_effect=create)
    service.reconcile()
    assert service.listing()["items"][0]["rule"]["monitor_id"] == 1


@pytest.mark.parametrize("response", [{"id": 2}, {"id": 0}, {}])
def test_monitor_detail_rejects_wrong_or_invalid_identity(service, monkeypatch, response):
    mock_http(monkeypatch, lambda _: httpx.Response(200, json=response))
    with pytest.raises(DependencyError):
        Kuma(service.settings).monitor(1)


def test_monitor_detail_preserves_identity_metadata(service, monkeypatch):
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(200, json={
            "id": 123, "type": "json-query", "description": "owned",
        })

    mock_http(monkeypatch, handler)
    monitor = Kuma(service.settings).monitor(123)
    assert (monitor.id, monitor.type, monitor.description) == (123, "json-query", "owned")
    assert requests[0].url.path == "/v1/monitors/123"
    assert requests[0].headers["X-API-Key"] == "test-kuma-key"


@pytest.mark.parametrize("status", [401, 422, 503])
def test_http_failures_are_safe_and_explicit(service, monkeypatch, status):
    mock_http(monkeypatch, lambda _: httpx.Response(status, text="SECRET-UPSTREAM-BODY"))
    with pytest.raises(DependencyError) as error:
        Kuma(service.settings).create({"type": "json-query"})
    assert "SECRET-UPSTREAM-BODY" not in str(error.value)
    assert isinstance(error.value, MutationRejected) == (status != 503)


def test_websocket_grouping_protocol_and_cleanup(service, monkeypatch):
    connection = Mock()
    connection.recv.side_effect = [
        json.dumps({"type": "auth_required"}),
        json.dumps({"type": "auth_ok"}),
        json.dumps({"id": 1, "success": True, "result": [{
            "entity_id": "sensor.test", "device_id": "device1", "platform": "mqtt",
        }]}),
        json.dumps({"id": 2, "success": True, "result": [{
            "id": "device1", "name": "Fallback", "name_by_user": "Hallway",
        }]}),
    ]
    factory = Mock(return_value=connection)
    monkeypatch.setattr("ha_kuma_proxy.domain.clients.websocket.create_connection", factory)
    groups, warning = HomeAssistant(service.settings).grouping()
    assert warning is None
    assert groups["sensor.test"]["device"] == "Hallway"
    assert groups["sensor.test"]["integration"] == "mqtt"
    assert groups["sensor.test"]["device_id"] == "device1"
    assert factory.call_args.args[0] == "ws://ha.test/api/websocket"
    assert json.loads(connection.send.call_args_list[0].args[0]) == {
        "type": "auth", "access_token": "test-ha-token",
    }
    connection.close.assert_called_once()


def test_registry_permission_failure_is_visible_and_closes_connection(service, monkeypatch):
    connection = Mock()
    connection.recv.side_effect = [
        '{"type":"auth_required"}', '{"type":"auth_ok"}',
        '{"id":1,"success":false,"error":{"code":"unauthorized"}}',
    ]
    monkeypatch.setattr("ha_kuma_proxy.domain.clients.websocket.create_connection", lambda *_, **__: connection)
    groups, warning = HomeAssistant(service.settings).grouping()
    assert groups == {}
    assert "permissions" in warning
    connection.close.assert_called_once()


@pytest.mark.parametrize("reply", [
    '{"id":1,"success":true,"result":null}',
    '{"id":1,"success":false,"error":{"code":"not_found"}}',
])
def test_ha_registry_deletion_auth_and_idempotent_ack(service, monkeypatch, reply):
    connection = Mock()
    connection.recv.side_effect = ['{"type":"auth_required"}', '{"type":"auth_ok"}', reply]
    monkeypatch.setattr("ha_kuma_proxy.domain.clients.websocket.create_connection", lambda *_, **__: connection)
    HomeAssistant(service.settings).delete_entity("sensor.battery")
    assert json.loads(connection.send.call_args_list[1].args[0]) == {
        "id": 1, "type": "config/entity_registry/remove", "entity_id": "sensor.battery",
    }
    connection.close.assert_called_once()


@pytest.mark.parametrize("reply", [
    '{"id":1,"success":false,"error":{"code":"unauthorized","message":"private upstream data"}}',
    '{"id":2,"success":true,"result":null}',
    '{"id":1,"success":true}',
    '{"id":1,"success":true,"result":{}}',
    '{"id":1,"success":false,"error":null}',
    '[]',
    '',
])
def test_ha_registry_deletion_rejects_denial_and_invalid_ack(service, monkeypatch, reply):
    connection = Mock()
    connection.recv.side_effect = ['{"type":"auth_required"}', '{"type":"auth_ok"}', reply]
    monkeypatch.setattr("ha_kuma_proxy.domain.clients.websocket.create_connection", lambda *_, **__: connection)
    with pytest.raises(DependencyError) as error:
        HomeAssistant(service.settings).delete_entity("sensor.battery")
    assert "private upstream data" not in str(error.value)
    connection.close.assert_called_once()


@pytest.mark.parametrize("entity_id", ["sensor.battery", "sensor.other"])
def test_ha_registry_lookup_validates_entity_identity(service, monkeypatch, entity_id):
    connection = Mock()
    connection.recv.side_effect = [
        '{"type":"auth_required"}', '{"type":"auth_ok"}',
        json.dumps({"id": 1, "success": True, "result": {"entity_id": entity_id}}),
    ]
    monkeypatch.setattr("ha_kuma_proxy.domain.clients.websocket.create_connection", lambda *_, **__: connection)
    client = HomeAssistant(service.settings)
    if entity_id == "sensor.battery":
        assert client.registry_entity("sensor.battery") == {"entity_id": entity_id}
    else:
        with pytest.raises(DependencyError, match="different entity"):
            client.registry_entity("sensor.battery")
    connection.close.assert_called_once()
