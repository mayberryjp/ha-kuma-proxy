import argparse
import logging
import os
import time

from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy.exc import SQLAlchemyError

from alembic import command
from ha_kuma_proxy.config import Settings
from ha_kuma_proxy.db import create_database
from ha_kuma_proxy.logging import configure_logging


def wait_for_migrations(settings: Settings) -> None:
    engine = create_database(settings.database_url)
    target = set(ScriptDirectory.from_config(Config("alembic.ini")).get_heads())
    try:
        for _ in range(60):
            try:
                with engine.connect() as connection:
                    context = MigrationContext.configure(
                        connection, opts={"version_table": "alembic_version_ha_kuma"}
                    )
                    if set(context.get_current_heads()) == target:
                        return
            except SQLAlchemyError:
                logging.getLogger(__name__).warning("Waiting for database migration readiness")
            time.sleep(1)
        raise RuntimeError("Migrations did not reach the required head; refusing to start")
    finally:
        engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("process", choices=["container", "migrate", "api", "worker"])
    args = parser.parse_args()
    settings = Settings()
    configure_logging(settings.log_level)
    if args.process in {"container", "migrate"}:
        command.upgrade(Config("alembic.ini"), "head")
        if args.process == "container":
            # Fixed image-owned executable and arguments; no shell.
            os.execv(  # nosec B606
                "/usr/local/bin/supervisord",
                ["supervisord", "-c", "/app/supervisord.conf", "-n"],
            )
        return
    wait_for_migrations(settings)
    if args.process == "api":
        from ha_kuma_proxy.__main__ import main as run_api
        run_api()
    else:
        from ha_kuma_proxy.workers.sync import main as run_worker
        run_worker()


if __name__ == "__main__":
    main()
