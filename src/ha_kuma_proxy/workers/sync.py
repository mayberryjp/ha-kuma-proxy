import logging
import signal
import threading
import time

from filelock import Timeout
from sqlalchemy.exc import SQLAlchemyError

from ha_kuma_proxy.config import Settings
from ha_kuma_proxy.db import create_database
from ha_kuma_proxy.domain.clients import DependencyError
from ha_kuma_proxy.domain.service import Service
from ha_kuma_proxy.logging import configure_logging

log = logging.getLogger(__name__)


def main() -> None:
    settings = Settings()
    configure_logging(settings.log_level)
    service = Service(settings, create_database(settings.database_url))
    stopped = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stopped.set())
    signal.signal(signal.SIGINT, lambda *_: stopped.set())
    next_sync = 0.0
    while not stopped.is_set():
        if time.monotonic() >= next_sync:
            try:
                service.sync()
            except (DependencyError, Timeout, SQLAlchemyError) as exc:
                log.error("Sensor sync iteration failed (%s)", type(exc).__name__)
            next_sync = time.monotonic() + settings.sync_interval_seconds
        try:
            service.reconcile()
        except (DependencyError, Timeout, SQLAlchemyError) as exc:
            log.error("Kuma reconciliation iteration failed (%s)", type(exc).__name__)
        stopped.wait(settings.reconcile_interval_seconds)
    service.engine.dispose()


if __name__ == "__main__":
    main()
