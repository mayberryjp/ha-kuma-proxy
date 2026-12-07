import sys
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import inspect, text
from sqlalchemy.exc import OperationalError

from alembic import command
from ha_kuma_proxy import runtime
from ha_kuma_proxy.config import Settings
from ha_kuma_proxy.db import create_database


@pytest.fixture
def runtime_database(tmp_path: Path, monkeypatch):
    url = "sqlite:///" + (tmp_path / "startup.db").as_posix()
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("HA_BASE_URL", "http://ha.test")
    monkeypatch.setenv("HA_BEARER_TOKEN", "test-ha-token")
    monkeypatch.setenv("UK_V2_BASE_URL", "http://kuma.test")
    monkeypatch.setenv("UK_V2_API_KEY", "test-kuma-key")
    monkeypatch.setattr(sys, "argv", ["runtime", "container"])
    engine = create_database(url)
    yield engine
    engine.dispose()


@pytest.mark.parametrize("deployment", range(5))
def test_container_migrates_before_starting_supervisor(runtime_database, monkeypatch, deployment):
    launches = []

    def start_supervisor(file, args):
        with runtime_database.connect() as connection:
            context = MigrationContext.configure(
                connection, opts={"version_table": "alembic_version_ha_kuma"}
            )
            assert context.get_current_heads() == ("0003",)
            assert "ha_kuma_rules" in inspect(connection).get_table_names()
        launches.append((file, args))

    monkeypatch.setattr(runtime.os, "execv", start_supervisor)
    runtime.main()
    runtime.wait_for_migrations(Settings())
    with runtime_database.begin() as connection:
        connection.execute(
            text("INSERT INTO ha_kuma_sync_state (id, last_success) VALUES (1, :value)"),
            {"value": f"deployment-{deployment}"},
        )

    runtime.main()

    with runtime_database.connect() as connection:
        assert connection.execute(
            text("SELECT last_success FROM ha_kuma_sync_state WHERE id = 1")
        ).scalar_one() == f"deployment-{deployment}"
    assert launches == [
        ("/usr/local/bin/supervisord", ["supervisord", "-c", "/app/supervisord.conf", "-n"]),
        ("/usr/local/bin/supervisord", ["supervisord", "-c", "/app/supervisord.conf", "-n"]),
    ]


def test_container_upgrades_existing_database(runtime_database, monkeypatch):
    command.upgrade(Config("alembic.ini"), "0001")
    with runtime_database.begin() as connection:
        connection.execute(
            text("INSERT INTO ha_kuma_sync_state (id, last_success) VALUES (1, 'existing')")
        )
    launches = []

    def start_supervisor(file, args):
        with runtime_database.connect() as connection:
            assert connection.execute(
                text("SELECT last_success FROM ha_kuma_sync_state WHERE id = 1")
            ).scalar_one() == "existing"
            columns = {column["name"] for column in inspect(connection).get_columns("ha_kuma_rules")}
            assert {"availability_check", "value_check"} <= columns
        launches.append(file)

    monkeypatch.setattr(runtime.os, "execv", start_supervisor)
    runtime.main()

    assert launches == ["/usr/local/bin/supervisord"]


def test_container_does_not_start_supervisor_when_migration_fails(runtime_database, monkeypatch):
    failure = OperationalError("migration", {}, PermissionError("data directory is not writable"))
    launches = []

    def fail_migration(config, revision):
        raise failure

    monkeypatch.setattr(runtime.command, "upgrade", fail_migration)
    monkeypatch.setattr(runtime.os, "execv", lambda file, args: launches.append(file))

    with pytest.raises(OperationalError) as error:
        runtime.main()

    assert error.value is failure
    assert launches == []
