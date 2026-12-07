from alembic import context
from ha_kuma_proxy.config import Settings
from ha_kuma_proxy.db import Base, create_database
from ha_kuma_proxy.repository import models  # noqa: F401

settings = Settings()

if context.is_offline_mode():
    context.configure(
        url=settings.database_url, target_metadata=Base.metadata, literal_binds=True,
        version_table="alembic_version_ha_kuma",
    )
    with context.begin_transaction():
        context.run_migrations()
else:
    engine = create_database(settings.database_url)
    with engine.connect() as connection:
        context.configure(
            connection=connection, target_metadata=Base.metadata, render_as_batch=True,
            version_table="alembic_version_ha_kuma",
        )
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()
