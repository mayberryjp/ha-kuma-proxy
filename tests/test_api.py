import json

import pytest
from alembic.config import Config
from filelock import FileLock
from sqlalchemy import inspect
from sqlalchemy.orm import Session

from alembic import command
from ha_kuma_proxy.repository.models import Rule, Sensor


def test_health_and_readiness(app, service):
    assert app.get("/health").json["status"] == "ok"
    assert app.get("/ready").json["status"] == "ok"
    service.ha.fail = True
    assert app.get("/ready", status=503).json["code"] == "dependency_not_ready"
    service.ha.fail = False
    service.kuma.fail = True
    assert app.get("/ready", status=503).json["status"] == "error"


def test_inventory_grouping_options_and_pagination(app):
    listing = app.get("/api/sensors").json
    assert listing["total"] == 3
    assert len(listing["items"]) == 3
    battery = next(sensor for sensor in listing["items"] if sensor["entity_id"] == "sensor.battery")
    assert battery["device"] == "Hallway"
    assert battery["integration"] == "mqtt"
    assert battery["kind"] == "numeric"
    door = next(sensor for sensor in listing["items"] if sensor["entity_id"] == "binary_sensor.door")
    assert door["options"] == ["off", "on"]
    assert len(app.get("/api/sensors?limit=1&offset=1").json["items"]) == 1
    app.get("/api/sensors?limit=-1", status=422)


def test_create_edit_delete_flow(app, service):
    condition = {"kind": "numeric", "operator": ">=", "value": "20", "interval": 60}
    result = app.put_json("/api/sensors/sensor.battery/rule", condition, status=202).json
    assert result["items"][0]["rule"]["status"] == "pending"
    app.post_json("/api/reconcile", {})
    monitor = service.kuma.items[1]
    assert monitor["url"] == "http://ha.test/api/states/sensor.battery"
    assert json.loads(monitor["headers"])["Authorization"] == "Bearer test-ha-token"
    assert monitor["jsonPathOperator"] == "=="
    assert monitor["expectedValue"] == "true"
    assert monitor["conditions"] == []
    assert monitor["maxretries"] == 0
    assert "test-ha-token" not in app.get("/api/sensors").text
    condition["value"] = "30"
    app.put_json("/api/sensors/sensor.battery/rule", condition, status=202)
    app.post_json("/api/reconcile", {})
    assert service.kuma.created == 1
    assert service.kuma.updated == 1
    assert ">= 30" in service.kuma.items[1]["jsonPath"]
    app.delete("/api/sensors/sensor.battery/rule", headers={"Content-Type": "application/json"}, status=202)
    app.post_json("/api/reconcile", {})
    assert service.kuma.items == {}
    assert service.kuma.deleted == 1
    assert app.get("/api/sensors").json["items"][0]["rule"] is None


def test_validation_and_json_errors(app):
    app.put_json("/api/sensors/sensor.battery/rule", {
        "kind": "numeric", "operator": "<", "value": "NaN",
    }, status=422)
    app.put_json("/api/sensors/binary_sensor.door/rule", {
        "kind": "enum", "operator": ">", "value": "on",
    }, status=422)
    app.put_json("/api/sensors/sensor.nope/rule", {
        "kind": "numeric", "operator": ">", "value": "20",
    }, status=404)
    app.put_json("/api/sensors/sensor.battery/rule", {}, status=422)
    assert app.get("/api/does-not-exist", status=404).json["code"] == "not_found"
    app.post("/api/sync", status=415)
    app.post_json("/api/sync", {}, headers={"Origin": "https://evil.example"}, status=403)
    assert app.post("/api/sync", params="{", headers={
        "Content-Type": "application/json",
    }, status=400).json["status"] == "error"


@pytest.mark.parametrize(("deleting", "uncertain_create"), [
    (False, False), (True, False), (False, True),
])
def test_clear_local_rule_preserves_sensor_and_remote_monitor(
    app, service, monkeypatch, deleting, uncertain_create,
):
    app.put_json("/api/sensors/sensor.battery/rule", {
        "kind": "numeric", "operator": ">", "value": "20",
    }, status=202)
    app.post_json("/api/reconcile", {})
    app.put_json("/api/sensors/sensor.mode/rule", {
        "kind": "enum", "operator": "==", "value": "idle",
    }, status=202)
    with Session(service.engine) as session, session.begin():
        rule = session.get(Rule, "sensor.battery")
        rule.deleting = deleting
        rule.uncertain_create = uncertain_create
        rule.status, rule.error = "error", "Kuma sync failed"
        if uncertain_create:
            rule.monitor_id = None
    monitors = dict(service.kuma.items)

    def unexpected_remote_call(*args, **kwargs):
        pytest.fail("Clearing local configuration must not contact HA or Kuma")

    with monkeypatch.context() as patch:
        for name in ("states", "grouping", "registry_entity", "delete_entity"):
            patch.setattr(service.ha, name, unexpected_remote_call)
        for name in ("call", "monitors", "monitor", "create", "update", "delete"):
            patch.setattr(service.kuma, name, unexpected_remote_call)
        result = app.delete_json(
            "/api/sensors/sensor.battery/rule/local?view=dashboard&monitored_only=true",
            {"confirmation": "sensor.battery"},
        ).json
    assert result["total"] == 3
    assert result["overview"]["configured"] == result["matched"] == 1
    assert result["items"][0]["entity_id"] == "sensor.mode"
    assert service.kuma.items == monitors
    assert service.kuma.deleted == 0
    assert service.ha.deleted == []
    with Session(service.engine) as session:
        assert session.get(Sensor, "sensor.battery") is not None
        assert session.get(Rule, "sensor.battery") is None
        assert session.get(Rule, "sensor.mode") is not None
    service.sync()
    with Session(service.engine) as session:
        assert session.get(Rule, "sensor.battery") is None


def test_clear_local_rule_requires_confirmation_and_valid_query(app, service):
    app.put_json("/api/sensors/sensor.battery/rule", {
        "kind": "numeric", "operator": ">", "value": "20",
    }, status=202)
    path = "/api/sensors/sensor.battery/rule/local"
    app.delete_json(path, {}, status=422)
    app.delete_json(path, {"confirmation": "sensor.mode"}, status=422)
    app.delete_json(
        path + "?view=dashboard&limit=51", {"confirmation": "sensor.battery"}, status=422,
    )
    with Session(service.engine) as session:
        assert session.get(Rule, "sensor.battery") is not None
    app.delete_json("/api/sensors/sensor.mode/rule/local", {
        "confirmation": "sensor.mode",
    }, status=404)
    app.delete_json("/api/sensors/sensor.missing/rule/local", {
        "confirmation": "sensor.missing",
    }, status=404)


def test_clear_local_rule_does_not_race_worker_operations(app, service):
    app.put_json("/api/sensors/sensor.battery/rule", {
        "kind": "numeric", "operator": ">", "value": "20",
    }, status=202)
    with FileLock(service.lock.lock_file, timeout=0):
        app.delete_json("/api/sensors/sensor.battery/rule/local", {
            "confirmation": "sensor.battery",
        }, status=409)
    with Session(service.engine) as session:
        assert session.get(Rule, "sensor.battery") is not None


def test_independent_checks_persist_and_reconcile(app, service):
    app.put_json("/api/sensors/sensor.battery/rule", {
        "kind": "numeric", "operator": "<",
        "availability_check": True, "value_check": False,
    }, status=202)
    rule = app.get("/api/sensors").json["items"][0]["rule"]
    assert rule["availability_check"] is True
    assert rule["value_check"] is False
    assert rule["value"] == ""
    app.post_json("/api/reconcile", {})
    assert service.kuma.items[1]["jsonPath"] == rule["query"]
    assert "$number" not in rule["query"]
    app.put_json("/api/sensors/sensor.battery/rule", {
        "kind": "numeric", "operator": ">=", "value": "20",
        "availability_check": False, "value_check": True,
    }, status=202)
    app.post_json("/api/reconcile", {})
    rule = app.get("/api/sensors").json["items"][0]["rule"]
    assert rule["availability_check"] is False
    assert rule["value_check"] is True
    assert "$number" in service.kuma.items[1]["jsonPath"]
    assert service.kuma.created == 1
    assert service.kuma.updated == 1


@pytest.mark.parametrize("condition", [
    {"availability_check": False, "value_check": False},
    {"availability_check": False, "value_check": True},
    {"availability_check": "false", "value_check": False},
])
def test_invalid_check_configuration_is_rejected(app, condition):
    app.put_json("/api/sensors/sensor.battery/rule", {
        "kind": "numeric", "operator": "<", **condition,
    }, status=422)


def test_checks_migration_preserves_existing_rules(app, service):
    app.put_json("/api/sensors/binary_sensor.door/rule", {
        "kind": "enum", "operator": "==", "value": "off",
    }, status=202)
    app.post_json("/api/reconcile", {})
    query = service.kuma.items[1]["jsonPath"]
    config = Config("alembic.ini")
    command.downgrade(config, "0002")
    command.upgrade(config, "head")
    door = next(item for item in service.listing()["items"]
                if item["entity_id"] == "binary_sensor.door")
    assert door["rule"]["availability_check"] is True
    assert door["rule"]["value_check"] is True
    assert door["rule"]["value"] == "off"
    assert door["rule"]["monitor_id"] == 1
    assert door["rule"]["query"] == query


def test_sync_failure_keeps_inventory_and_marks_missing(app, service):
    service.ha.fail = True
    app.post_json("/api/sync", {}, status=503)
    assert app.get("/api/sensors").json["total"] == 3
    assert app.get("/api/sensors").json["sync"]["error"] == "HA unreachable"
    service.ha.fail = False
    service.ha.items = [item for item in service.ha.items if item.entity_id != "sensor.battery"]
    service.ha.warning = "Grouping unavailable"
    app.post_json("/api/sync", {})
    listing = app.get("/api/sensors").json
    assert listing["items"][0]["present"] is False
    assert listing["sync"]["error"] is None
    assert listing["sync"]["grouping_warning"] == "Grouping unavailable"


@pytest.mark.parametrize("configured", [False, True])
def test_sync_prunes_deleted_sensors_only_without_conditions(app, service, configured):
    if configured:
        app.put_json("/api/sensors/sensor.mode/rule", {
            "kind": "enum", "operator": "==", "value": "idle",
        }, status=202)
        app.post_json("/api/reconcile", {})
    service.ha.items = [item for item in service.ha.items if item.entity_id != "sensor.mode"]
    result = app.post_json("/api/sync", {}).json
    assert result["total"] == (3 if configured else 2)
    with Session(service.engine) as session:
        assert (session.get(Sensor, "sensor.mode") is not None) == configured
        assert (session.get(Rule, "sensor.mode") is not None) == configured
    assert service.kuma.deleted == 0
    assert len(service.kuma.items) == int(configured)
    if configured:
        mode = next(item for item in result["items"] if item["entity_id"] == "sensor.mode")
        assert mode["present"] is False
        assert mode["rule"]["status"] == "synced"
    app.post_json("/api/sync", {})
    assert app.get("/api/sensors").json["total"] == result["total"]


def test_sync_keeps_missing_sensor_still_in_registry(app, service):
    service.ha.items = [item for item in service.ha.items if item.entity_id != "sensor.battery"]
    result = app.post_json("/api/sync", {}).json
    assert result["total"] == 3
    battery = next(item for item in result["items"] if item["entity_id"] == "sensor.battery")
    assert battery["present"] is False


@pytest.mark.parametrize("state", ["unknown", "unavailable"])
def test_sync_keeps_exposed_unregistered_sensor(app, service, state):
    mode = next(item for item in service.ha.items if item.entity_id == "sensor.mode")
    mode.state = state
    result = app.post_json("/api/sync", {}).json
    assert result["total"] == 3
    sensor = next(item for item in result["items"] if item["entity_id"] == "sensor.mode")
    assert sensor["present"] is True
    assert sensor["state"] == state


def test_entity_cleanup_confirmation_and_targeted_owned_monitor(app, service):
    condition = {"kind": "numeric", "operator": ">=", "value": "20", "interval": 60}
    app.put_json("/api/sensors/sensor.battery/rule", condition, status=202)
    app.post_json("/api/reconcile", {})
    app.put_json("/api/sensors/sensor.mode/rule", {
        "kind": "enum", "operator": "==", "value": "idle",
    }, status=202)
    app.delete_json("/api/sensors/sensor.battery", {}, status=422)
    app.delete_json("/api/sensors/sensor.battery", {"confirmation": "sensor.mode"}, status=422)
    assert service.kuma.deleted == 0
    assert service.ha.deleted == []
    result = app.delete_json("/api/sensors/sensor.battery", {
        "confirmation": "sensor.battery",
    }).json
    assert result["total"] == 2
    assert all(item["entity_id"] != "sensor.battery" for item in result["items"])
    assert service.ha.deleted == ["sensor.battery"]
    assert service.kuma.deleted == 1
    assert service.kuma.created == 1  # Unrelated pending rule is not reconciled.
    app.post_json("/api/sync", {})
    assert app.get("/api/sensors").json["total"] == 2


def test_entity_cleanup_without_monitor_or_registry_entry(app, service):
    service.kuma.fail = True  # No monitor requires no Kuma dependency.
    service.ha.items = [item for item in service.ha.items if item.entity_id != "sensor.battery"]
    result = app.delete_json("/api/sensors/sensor.battery", {
        "confirmation": "sensor.battery",
    }).json
    assert result["total"] == 2
    assert service.kuma.deleted == 0
    app.delete_json("/api/sensors/sensor.battery", {
        "confirmation": "sensor.battery",
    }, status=404)


def test_entity_cleanup_partial_ha_failure_is_visible_and_retryable(app, service):
    app.put_json("/api/sensors/sensor.battery/rule", {
        "kind": "numeric", "operator": ">=", "value": "20",
    }, status=202)
    app.post_json("/api/reconcile", {})
    service.ha.delete_fail = True
    result = app.delete_json("/api/sensors/sensor.battery", {
        "confirmation": "sensor.battery",
    }, status=503).json
    assert "Kuma monitor is removed" in result["error"]
    assert "Administrator permissions" in result["error"]
    assert service.kuma.deleted == 1
    battery = next(item for item in app.get("/api/sensors").json["items"] if item["entity_id"] == "sensor.battery")
    assert battery["rule"] is None
    service.ha.delete_fail = False
    app.delete_json("/api/sensors/sensor.battery", {"confirmation": "sensor.battery"})
    assert service.kuma.deleted == 1


def test_entity_cleanup_monitor_is_gone_before_ha_deletion(app, service, monkeypatch):
    app.put_json("/api/sensors/sensor.battery/rule", {
        "kind": "numeric", "operator": ">=", "value": "20",
    }, status=202)
    app.post_json("/api/reconcile", {})
    delete = service.ha.delete_entity

    def delete_after_monitor(entity_id):
        assert service.kuma.items == {}
        assert service.kuma.deleted == 1
        delete(entity_id)

    monkeypatch.setattr(service.ha, "delete_entity", delete_after_monitor)
    app.delete_json("/api/sensors/sensor.battery", {"confirmation": "sensor.battery"})


def test_migration_downgrade_and_upgrade(service):
    config = Config("alembic.ini")
    command.downgrade(config, "base")
    assert "ha_kuma_sensors" not in inspect(service.engine).get_table_names()
    command.upgrade(config, "head")
    assert "ha_kuma_rules" in inspect(service.engine).get_table_names()
