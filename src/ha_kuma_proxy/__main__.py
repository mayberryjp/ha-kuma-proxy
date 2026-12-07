from waitress import serve

from ha_kuma_proxy.api.app import create_app
from ha_kuma_proxy.config import Settings
from ha_kuma_proxy.db import create_database
from ha_kuma_proxy.domain.service import Service
from ha_kuma_proxy.logging import configure_logging


def main() -> None:
    settings = Settings()
    configure_logging(settings.log_level)
    service = Service(settings, create_database(settings.database_url))
    serve(create_app(service), host=settings.api_listen_address, port=settings.api_port)


if __name__ == "__main__":
    main()
