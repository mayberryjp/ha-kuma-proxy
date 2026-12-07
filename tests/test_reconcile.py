import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from ha_kuma_proxy.domain.clients import DependencyError
from ha_kuma_proxy.domain.conditions import Condition
from ha_kuma_proxy.domain.service import Service
from ha_kuma_proxy.repository.models import Rule


def battery_condition():
    return Condition(kind="numeric", operator=">=", value="20")


@pytest.mark.parametrize("name", ["Battery", None, "b" * 200, "\u00df" * 100])
def test_monitor_name_prefix(service, name):
    service.ha.items[0].attributes["friendly_name"] = name
    service.sync()
    service.save("sensor.battery", battery_condition())
    service.reconcile()
    expected = f"HOMEASSISTANT SENSOR {name or 'sensor.battery'}".upper()[:150]
    assert service.kuma.items[1]["name"] == expected
    item = next(item for item in service.listing()["items"]
                if item["entity_id"] == "sensor.battery")
    assert item["name"] == (name or "sensor.battery")
    service.reconcile()
    assert service.kuma.created == 1
    assert service.kuma.updated == 0


def test_idempotent_reconcile_survives_restart(service):
    service.save("sensor.battery", battery_condition())
    service.reconcile()
    other = Service(service.settings, service.engine, service.ha, service.kuma)
    other.reconcile()
    assert service.kuma.created == 1
    assert service.kuma.updated == 0
    assert other.listing()["items"][0]["rule"]["monitor_id"] == 1


def test_unavailable_sidecar_keeps_desired_state(service):
    service.save("sensor.battery", battery_condition())
    service.kuma.fail = True
    with pytest.raises(DependencyError):
        service.reconcile()
    assert service.listing()["items"][0]["rule"]["status"] == "error"
    service.kuma.fail = False
    service.reconcile()
    assert service.kuma.created == 1


def test_lost_create_ack_adopts_without_duplicate(service):
    service.save("sensor.battery", battery_condition())
    service.kuma.lose_create_reply = True
    service.reconcile()
    assert service.listing()["items"][0]["rule"]["uncertain_create"] is True
    service.reconcile()
    assert service.kuma.created == 1
    assert service.listing()["items"][0]["rule"]["status"] == "synced"


def test_ambiguous_creation_not_repeated_or_forgotten(service):
    service.save("sensor.battery", battery_condition())
    service.kuma.lose_create_reply = True
    service.reconcile()
    service.kuma.items.clear()
    service.reconcile()
    assert service.kuma.created == 1
    assert service.listing()["items"][0]["rule"]["status"] == "error"
    service.remove("sensor.battery")
    service.reconcile()
    assert service.listing()["items"][0]["rule"]["deleting"] is True


def test_lost_delete_ack_resolves_on_next_listing(service):
    service.save("sensor.battery", battery_condition())
    service.reconcile()
    service.remove("sensor.battery")
    service.kuma.lose_delete_reply = True
    service.reconcile()
    service.reconcile()
    assert service.kuma.deleted == 1
    assert service.listing()["items"][0]["rule"] is None


def test_ownership_protects_unrelated_monitor(service):
    service.save("sensor.battery", battery_condition())
    service.reconcile()
    service.kuma.items[1]["description"] = "unrelated monitor"
    service.remove("sensor.battery")
    service.reconcile()
    assert service.kuma.deleted == 0
    assert service.listing()["items"][0]["rule"]["status"] == "error"


def test_owned_marker_recovers_wrong_saved_id_without_touching_foreign_monitor(service):
    service.save("sensor.battery", battery_condition())
    service.reconcile()
    foreign = {"type": "ping", "description": None, "name": "Existing ping"}
    service.kuma.items[41] = dict(foreign)
    with Session(service.engine) as session, session.begin():
        rule = session.get(Rule, "sensor.battery")
        rule.monitor_id = 41
        rule.uncertain_create = True
    service.reconcile()
    rule = service.listing()["items"][0]["rule"]
    assert rule["monitor_id"] == 1
    assert rule["status"] == "synced"
    assert rule["uncertain_create"] is False
    assert service.kuma.items[41] == foreign
    assert service.kuma.created == 1
    assert service.kuma.deleted == 0


@pytest.mark.parametrize("failure", ["wrong_id", "wrong_type", "missing_marker", "lookup"])
def test_creation_is_unverified_until_identity_matches_and_recovers_without_duplicate(
    service, monkeypatch, failure
):
    service.save("sensor.battery", battery_condition())
    create = service.kuma.create
    lookup = service.kuma.monitor
    foreign = {"type": "ping", "description": None, "name": "Existing ping"}

    def faulty_create(payload):
        monitor_id = create(payload)
        if failure == "wrong_id":
            service.kuma.items[41] = dict(foreign)
            return 41
        if failure == "wrong_type":
            service.kuma.items[monitor_id]["type"] = "ping"
        elif failure == "missing_marker":
            service.kuma.items[monitor_id]["description"] = None
        return monitor_id

    def unavailable_lookup(_):
        raise DependencyError("Monitor verification temporarily unavailable")

    monkeypatch.setattr(service.kuma, "create", faulty_create)
    if failure == "lookup":
        monkeypatch.setattr(service.kuma, "monitor", unavailable_lookup)
    service.reconcile()
    rule = service.listing()["items"][0]["rule"]
    assert rule["monitor_id"] is None
    assert rule["status"] == "error"
    assert rule["uncertain_create"] is True
    assert service.kuma.created == 1
    with Session(service.engine) as session:
        marker = session.get(Rule, "sensor.battery").marker
    service.kuma.items[1]["type"] = "json-query"
    service.kuma.items[1]["description"] = marker
    monkeypatch.setattr(service.kuma, "monitor", lookup)
    service.reconcile()
    rule = service.listing()["items"][0]["rule"]
    assert rule["monitor_id"] == 1
    assert rule["status"] == "synced"
    assert rule["uncertain_create"] is False
    assert service.kuma.created == 1
    assert service.kuma.deleted == 0
    if failure == "wrong_id":
        assert service.kuma.items[41] == foreign


def test_token_rotation_updates_headers(service):
    from pydantic import SecretStr
    service.save("sensor.battery", battery_condition())
    service.reconcile()
    service.settings.ha_bearer_token = SecretStr("rotated-test-token")
    service.reconcile()
    assert service.kuma.created == 1
    assert service.kuma.updated == 1
    assert "rotated-test-token" in service.kuma.items[1]["headers"]
    assert "rotated-test-token" not in str(service.listing())


def test_enum_condition_and_pending_delete_before_create(service):
    service.save("binary_sensor.door", Condition(kind="enum", operator="==", value="off"))
    service.reconcile()
    assert 'state = "off"' in service.kuma.items[1]["jsonPath"]
    service.save("sensor.battery", battery_condition())
    service.remove("sensor.battery")
    service.reconcile()
    assert service.kuma.created == 1
    with Session(service.engine) as session:
        assert len(list(session.scalars(select(Rule)))) == 1


@pytest.mark.parametrize("failure", ["sidecar", "ownership", "uncertain"])
def test_entity_cleanup_blocks_ha_when_monitor_cleanup_is_unsafe(service, failure):
    service.save("sensor.battery", battery_condition())
    service.reconcile()
    if failure == "sidecar":
        service.kuma.fail = True
    elif failure == "ownership":
        service.kuma.items[1]["description"] = "somebody else's monitor"
    else:
        with Session(service.engine) as session, session.begin():
            rule = session.get(Rule, "sensor.battery")
            rule.monitor_id, rule.uncertain_create = None, True
        service.kuma.items.clear()
    with pytest.raises(DependencyError, match="stopped before HA deletion"):
        service.delete_sensor("sensor.battery")
    assert service.ha.deleted == []
    assert service.kuma.deleted == 0
    assert service.listing()["total"] == 3


@pytest.mark.parametrize("system", ["ha", "kuma"])
def test_entity_cleanup_lost_ack_keeps_inventory_until_retry(service, system):
    service.save("sensor.battery", battery_condition())
    service.reconcile()
    if system == "ha":
        service.ha.lose_delete_reply = True
    else:
        service.kuma.lose_delete_reply = True
    with pytest.raises(DependencyError):
        service.delete_sensor("sensor.battery")
    assert service.listing()["total"] == 3
    if system == "kuma":
        assert service.ha.deleted == []
    service.ha.lose_delete_reply = False
    service.kuma.lose_delete_reply = False
    service.delete_sensor("sensor.battery")
    assert service.listing()["total"] == 2
    assert service.kuma.deleted == 1


def test_cleanup_does_not_remove_monitor_for_active_unregistered_entity(service, monkeypatch):
    from ha_kuma_proxy.domain.service import ServiceError
    service.save("sensor.battery", battery_condition())
    service.reconcile()
    monkeypatch.setattr(service.ha, "registry_entity", lambda _: None)
    with pytest.raises(ServiceError, match="not in HA's entity registry"):
        service.delete_sensor("sensor.battery")
    assert service.kuma.deleted == 0
    assert service.ha.deleted == []
