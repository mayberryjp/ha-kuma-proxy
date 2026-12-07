from pathlib import Path

import pytest
from alembic.config import Config
from pydantic import SecretStr
from webtest import TestApp

from alembic import command
from ha_kuma_proxy.api.app import create_app
from ha_kuma_proxy.config import Settings
from ha_kuma_proxy.db import create_database
from ha_kuma_proxy.domain.clients import DependencyError, HAState, RemoteMonitor
from ha_kuma_proxy.domain.service import Service


class FakeHA:
    def __init__(self):
        self.fail = False
        self.warning = None
        self.deleted = []
        self.delete_fail = False
        self.lose_delete_reply = False
        self.items = [
            HAState(entity_id="sensor.battery", state="20", attributes={
                "friendly_name": "Battery", "unit_of_measurement": "%",
            }),
            HAState(entity_id="binary_sensor.door", state="off", attributes={
                "friendly_name": "Door",
            }),
            HAState(entity_id="sensor.mode", state="idle", attributes={
                "friendly_name": "Mode", "device_class": "enum", "options": ["idle", "running"],
            }),
            HAState(entity_id="light.lamp", state="on"),
        ]

    def states(self):
        if self.fail:
            raise DependencyError("HA unreachable")
        return self.items

    def grouping(self):
        return {
            "sensor.battery": {"device": "Hallway", "integration": "mqtt"},
            "binary_sensor.door": {"device": "Hallway", "integration": "mqtt"},
        }, self.warning

    def registry_entity(self, entity_id):
        if self.fail:
            raise DependencyError("HA unreachable")
        return {"entity_id": entity_id} if any(
            item.entity_id == entity_id for item in self.items
        ) else None

    def delete_entity(self, entity_id):
        if self.delete_fail:
            raise DependencyError("Administrator permissions required")
        self.deleted.append(entity_id)
        self.items = [item for item in self.items if item.entity_id != entity_id]
        if self.lose_delete_reply:
            raise DependencyError("Deletion acknowledgement unavailable")


class FakeKuma:
    def __init__(self):
        self.items = {}
        self.created = 0
        self.updated = 0
        self.deleted = 0
        self.fail = False
        self.lose_create_reply = False
        self.lose_delete_reply = False

    def call(self, *_):
        if self.fail:
            raise DependencyError("Kuma unreachable")
        return {"status": "ok"}

    def monitors(self):
        self.call()
        return [RemoteMonitor.model_validate({"id": key, **value}) for key, value in self.items.items()]

    def monitor(self, monitor_id):
        self.call()
        if monitor_id not in self.items:
            raise DependencyError("Kuma monitor lookup failed")
        return RemoteMonitor.model_validate({"id": monitor_id, **self.items[monitor_id]})

    def create(self, payload):
        self.created += 1
        self.items[self.created] = dict(payload)
        if self.lose_create_reply:
            raise DependencyError("Create timed out")
        return self.created

    def update(self, monitor_id, payload):
        self.updated += 1
        self.items[monitor_id] = dict(payload)

    def delete(self, monitor_id):
        self.deleted += 1
        del self.items[monitor_id]
        if self.lose_delete_reply:
            raise DependencyError("Delete timed out")


@pytest.fixture
def service(tmp_path: Path, monkeypatch):
    url = "sqlite:///" + (tmp_path / "sensors.db").as_posix()
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("HA_BASE_URL", "http://ha.test")
    monkeypatch.setenv("HA_BEARER_TOKEN", "test-ha-token")
    monkeypatch.setenv("UK_V2_BASE_URL", "http://kuma.test")
    monkeypatch.setenv("UK_V2_API_KEY", "test-kuma-key")
    command.upgrade(Config("alembic.ini"), "head")
    settings = Settings(
        database_url=url, ha_base_url="http://ha.test", ha_bearer_token=SecretStr("test-ha-token"),
        uk_v2_base_url="http://kuma.test", uk_v2_api_key=SecretStr("test-kuma-key"),
    )
    engine = create_database(url)
    result = Service(settings, engine, FakeHA(), FakeKuma())
    result.sync()
    yield result
    engine.dispose()


@pytest.fixture
def app(service):
    return TestApp(create_app(service))
