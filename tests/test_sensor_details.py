from alembic.config import Config
from sqlalchemy.orm import Session

from alembic import command
from ha_kuma_proxy.domain.clients import HAState
from ha_kuma_proxy.repository.models import Sensor


def test_metadata_persistence_and_safe_attribute_selection(service):
    service.ha.items = [HAState(
        entity_id="sensor.battery", state="55", last_changed="2026-01-01T00:00:00Z",
        attributes={"device_class": "battery", "state_class": "measurement",
                    "secret_attribute": "do-not-expose"},
    )]
    service.ha.grouping = lambda: ({
        "sensor.battery": {"device": "Hallway", "integration": "mqtt", "device_id": "dev1",
                           "manufacturer": "Acme", "model": "Pack", "original_name": "Charge"},
    }, None)
    service.sync()
    item = next(item for item in service.listing()["items"] if item["entity_id"] == "sensor.battery")
    assert item["details"]["manufacturer"] == "Acme"
    assert item["details"]["device_class"] == "battery"
    assert item["details"]["last_changed"] == "2026-01-01T00:00:00Z"
    assert "do-not-expose" not in str(service.listing())
    with Session(service.engine) as session:
        assert session.get(Sensor, "sensor.battery").details["device_id"] == "dev1"
    service.ha.grouping = lambda: ({}, "Registry unavailable")
    service.sync()
    item = next(item for item in service.listing()["items"] if item["entity_id"] == "sensor.battery")
    assert item["details"]["model"] == "Pack"


def test_upgrade_preserves_inventory_and_downgrade(service):
    config = Config("alembic.ini")
    command.downgrade(config, "0001")
    command.upgrade(config, "head")
    assert service.listing()["total"] == 3
    assert service.listing()["items"][0]["details"] == {}
