import json

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from ha_kuma_proxy.repository.models import Rule, Sensor


@pytest.fixture
def large_inventory(service):
    with Session(service.engine) as session, session.begin():
        session.add_all([
            Sensor(
                entity_id=f"sensor.scale_{index:04}", name=f"Sensor {index:04}",
                state="unavailable" if index % 10 == 0 else "20", unit="%",
                kind="numeric", options=[], device=f"Device {index // 100}",
                integration="mqtt", present=index % 20 != 0, last_seen="",
                details={"device_id": f"device-{index // 100}", "manufacturer": "Acme",
                         "model": "Pack", "original_name": f"Charge {index:04}"},
            ) for index in range(2000)
        ])
        session.flush()
        session.add_all([
            Rule(entity_id=f"sensor.scale_{index:04}", kind="numeric", operator=">=",
                 value="20", interval=60, marker=f"scale-{index}", status="pending")
            for index in range(0, 2000, 2)
        ])
    return service


def test_dashboard_only_serializes_visible_page(app, large_inventory, monkeypatch):
    service = large_inventory
    service.ha.fail = service.kuma.fail = True
    serialized = []
    serialize = service._sensor_data
    statements = []

    def record_sensor(sensor, rule):
        serialized.append(sensor.entity_id)
        return serialize(sensor, rule)

    def record_sql(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    monkeypatch.setattr(service, "_sensor_data", record_sensor)
    event.listen(service.engine, "before_cursor_execute", record_sql)
    try:
        overview = app.get("/api/dashboard").json
        assert overview["total"] == 2003
        assert overview["items"] == []
        assert len(overview["groups"]) == 22
        assert serialized == []
        page = app.get("/api/dashboard", params={
            "group_key": "device-0", "page": 2,
        })
    finally:
        event.remove(service.engine, "before_cursor_execute", record_sql)
    assert len(page.json["items"]) == 50
    assert len(serialized) == 50
    assert serialized[0] == "sensor.scale_0050"
    assert page.json["matched"] == 100
    assert page.json["selected_group"]["total"] == 100
    assert page.json["selected_group"]["configured"] == 50
    assert page.json["selected_group"]["integrations"] == ["mqtt"]
    assert page.json["selected_group"]["description"] == "Acme Pack"
    assert len(page.body) < 80000
    full_sensor_queries = [sql for sql in statements
                           if "ha_kuma_sensors.options" in sql]
    assert full_sensor_queries
    assert all("LIMIT" in sql for sql in full_sensor_queries)


def test_dashboard_filters_searches_and_counts_on_server(app, large_inventory):
    result = app.get("/api/dashboard", params={
        "group_key": "device-0", "search": "CHARGE 00", "monitored_only": "true",
        "availability": "unavailable",
    }).json
    assert result["matched"] == 10
    assert result["selected_group"]["total"] == 100
    assert all(item["rule"] and item["state"] == "unavailable" for item in result["items"])
    missing = app.get("/api/dashboard", params={
        "group_key": "device-0", "availability": "missing",
    }).json
    assert missing["matched"] == 5
    assert all(not item["present"] for item in missing["items"])
    result = app.get("/api/dashboard", params={
        "group_key": "device-0", "group_search": "Charge 0101",
    }).json
    assert [group["key"] for group in result["groups"]] == ["device-1"]
    assert result["selected_group"]["key"] == "device-0"
    assert len(result["items"]) == 50
    assert app.get("/api/dashboard", params={
        "group_key": "device-0", "search": "%_",
    }).json["matched"] == 0


def test_configured_landing_page_is_bounded_and_searches_across_groups(
    app, large_inventory, monkeypatch,
):
    with Session(large_inventory.engine) as session, session.begin():
        session.get(Rule, "sensor.scale_0000").deleting = True
    serialized = []
    serialize = large_inventory._sensor_data

    def record_sensor(sensor, rule):
        serialized.append(sensor.entity_id)
        return serialize(sensor, rule)

    monkeypatch.setattr(large_inventory, "_sensor_data", record_sensor)
    result = app.get("/api/dashboard", params={
        "monitored_only": "true", "page": 2,
    }).json
    assert result["selected_group"] is None
    assert result["matched"] == 1000
    assert result["overview"]["configured"] == 999
    assert result["page"] == 2
    assert len(result["items"]) == len(serialized) == 50
    assert result["items"][0]["entity_id"] == "sensor.scale_0100"
    assert all(item["rule"] for item in result["items"])
    for group_params in ({}, {"group_key": "device-0"}):
        removing = app.get("/api/dashboard", params={
            "monitored_only": "true", "search": "Sensor 0000", **group_params,
        }).json
        assert removing["matched"] == 1
        assert removing["items"][0]["rule"]["deleting"] is True
    filtered = app.get("/api/dashboard", params={
        "monitored_only": "true", "search": "CHARGE 01",
        "availability": "unavailable", "group_search": "Device 19",
    }).json
    assert filtered["matched"] == 10
    assert all(item["state"] == "unavailable" for item in filtered["items"])
    assert [group["key"] for group in filtered["groups"]] == ["device-19"]


def test_configured_landing_page_keeps_pending_changes_until_reconciled(app):
    query = "?view=dashboard&monitored_only=true"
    path = "/api/sensors/sensor.battery/rule"
    assert app.get("/api/dashboard?monitored_only=true").json["items"] == []
    saved = app.put_json(path + query, {
        "kind": "numeric", "operator": ">", "value": "30", "interval": 60,
    }, status=202).json
    assert saved["matched"] == 1
    assert saved["items"][0]["entity_id"] == "sensor.battery"
    assert saved["items"][0]["rule"]["status"] == "pending"
    removed = app.delete(
        path + query, headers={"Content-Type": "application/json"}, status=202,
    ).json
    assert removed["matched"] == 1
    assert removed["overview"]["configured"] == 0
    assert removed["items"][0]["rule"]["deleting"] is True
    app.post_json("/api/reconcile", {})
    assert app.get("/api/dashboard?monitored_only=true").json["items"] == []


@pytest.mark.parametrize(("group_by", "group_key", "matched", "devices"), [
    ("device", "__unassigned", 1, 0),
    ("integration", "mqtt", 2002, 21),
    ("domain", "binary_sensor", 1, 1),
])
def test_dashboard_group_modes(app, large_inventory, group_by, group_key, matched, devices):
    result = app.get("/api/dashboard", params={
        "group_by": group_by, "group_key": group_key,
    }).json
    assert result["matched"] == matched
    assert result["selected_group"]["devices"] == devices
    assert len(result["items"]) <= 50


def test_dashboard_clamps_pages_and_retains_legacy_listing(app):
    page = app.get("/api/dashboard", params={"group_key": "Hallway", "page": 99}).json
    assert page["page"] == 1
    assert page["matched"] == 2
    empty = app.get("/api/dashboard", params={"group_key": "removed-device"}).json
    assert empty["selected_group"] is None
    assert empty["items"] == []
    assert empty["page"] == 1
    assert len(app.get("/api/sensors").json["items"]) == 3


def test_device_group_descriptions_use_available_metadata_without_loading_sensors(app, service):
    with Session(service.engine) as session, session.begin():
        session.get(Sensor, "binary_sensor.door").details = {
            "manufacturer": "REOLINK", "model": "RLC-1224A",
        }
        session.get(Sensor, "sensor.mode").details = {"model": "Model only"}
    result = app.get("/api/dashboard").json
    assert result["items"] == []
    descriptions = {group["key"]: group["description"] for group in result["groups"]}
    assert descriptions["Hallway"] == "REOLINK RLC-1224A"
    assert descriptions["__unassigned"] == "Model only"
    groups = app.get("/api/dashboard", params={"group_by": "integration"}).json["groups"]
    assert all(group["description"] == "" for group in groups)
    with Session(service.engine) as session, session.begin():
        session.get(Sensor, "binary_sensor.door").details = {}
    groups = app.get("/api/dashboard").json["groups"]
    assert next(group for group in groups if group["key"] == "Hallway")["description"] == "Mqtt integration"


@pytest.mark.parametrize(("integrations", "expected"), [
    (["sun", "sun"], "Sun integration"),
    (["sun", None], "Sun integration"),
    (["sun", "mqtt"], "Multiple integrations"),
    ([None, "   "], ""),
])
def test_device_subtitle_falls_back_to_known_integrations(app, service, integrations, expected):
    with Session(service.engine) as session, session.begin():
        for entity_id, integration in zip(
            ("sensor.battery", "binary_sensor.door"), integrations, strict=True,
        ):
            sensor = session.get(Sensor, entity_id)
            sensor.details = {}
            sensor.integration = integration
    result = app.get("/api/dashboard").json
    assert result["items"] == []
    hallway = next(group for group in result["groups"] if group["key"] == "Hallway")
    assert hallway["description"] == expected
    selected = app.get("/api/dashboard", params={"group_key": "Hallway"}).json
    assert selected["selected_group"]["description"] == expected
    with Session(service.engine) as session, session.begin():
        session.get(Sensor, "sensor.battery").details = {"manufacturer": "Acme", "model": "Pack"}
    result = app.get("/api/dashboard").json
    hallway = next(group for group in result["groups"] if group["key"] == "Hallway")
    assert hallway["description"] == "Acme Pack"


@pytest.mark.parametrize(("first", "second", "expected"), [
    ({"icon": "mdi:door", "device_class": "door"},
     {"icon": "mdi:door", "device_class": "door"},
     {"icon": "mdi:door", "device_class": "door"}),
    ({"device_class": "temperature"}, {},
     {"icon": None, "device_class": "temperature"}),
    ({"icon": "mdi:battery", "device_class": "battery"},
     {"icon": "mdi:door", "device_class": "door"},
     {"icon": None, "device_class": None}),
    ({"icon": "", "device_class": ""}, {},
     {"icon": None, "device_class": None}),
])
def test_group_icon_metadata_is_shared_and_independent_of_visible_sensors(
    app, service, first, second, expected,
):
    with Session(service.engine) as session, session.begin():
        session.get(Sensor, "sensor.battery").details = first
        session.get(Sensor, "binary_sensor.door").details = second
    result = app.get("/api/dashboard").json
    assert result["items"] == []
    hallway = next(group for group in result["groups"] if group["key"] == "Hallway")
    assert {field: hallway[field] for field in expected} == expected
    assert hallway["domain"] is None
    selected = app.get("/api/dashboard", params={
        "group_key": "Hallway", "search": "no matching sensor",
    }).json
    assert selected["items"] == []
    assert {field: selected["selected_group"][field] for field in expected} == expected
    domain = app.get("/api/dashboard", params={"group_by": "domain"}).json
    assert all(group["domain"] == group["key"] for group in domain["groups"])


@pytest.mark.parametrize("params", [
    {"group_by": "invalid"}, {"page": 0}, {"limit": 51}, {"limit": -1},
    {"availability": "invalid"}, {"monitored_only": "invalid"}, {"search": "x" * 256},
])
def test_dashboard_rejects_invalid_queries(app, params):
    app.get("/api/dashboard", params=params, status=422)


def test_mutations_return_bounded_views_and_validate_before_saving(app, large_inventory):
    condition = {"kind": "numeric", "operator": ">=", "value": "30", "interval": 60}
    path = "/api/sensors/sensor.scale_0001/rule"
    app.put_json(path + "?view=dashboard&limit=1000", condition, status=422)
    with Session(large_inventory.engine) as session:
        assert session.get(Rule, "sensor.scale_0001") is None
    result = app.put_json(
        path + "?view=dashboard&group_key=device-0", condition, status=202,
    ).json
    assert len(result["items"]) == 50
    assert result["selected_group"]["configured"] == 51
    rule = next(item["rule"] for item in result["items"]
                if item["entity_id"] == "sensor.scale_0001")
    assert rule["status"] == "pending"
    assert "test-ha-token" not in json.dumps(result)
    removed = app.delete(
        path + "?view=dashboard&group_key=device-0",
        headers={"Content-Type": "application/json"}, status=202,
    ).json
    assert len(removed["items"]) == 50
    assert removed["selected_group"]["configured"] == 50
