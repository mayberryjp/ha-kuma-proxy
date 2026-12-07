from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ha_kuma_proxy.db import Base


class Sensor(Base):
    __tablename__ = "ha_kuma_sensors"

    entity_id: Mapped[str] = mapped_column(String(255), primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    state: Mapped[str] = mapped_column(Text)
    unit: Mapped[str | None] = mapped_column(String(100))
    kind: Mapped[str] = mapped_column(String(20))
    options: Mapped[list[str]] = mapped_column(JSON)
    device: Mapped[str | None] = mapped_column(String(255))
    integration: Mapped[str | None] = mapped_column(String(255))
    present: Mapped[bool] = mapped_column(Boolean, default=True)
    last_seen: Mapped[str] = mapped_column(String(50))
    details: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)


class Rule(Base):
    __tablename__ = "ha_kuma_rules"

    entity_id: Mapped[str] = mapped_column(
        ForeignKey("ha_kuma_sensors.entity_id"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(20))
    operator: Mapped[str] = mapped_column(String(5))
    value: Mapped[str] = mapped_column(Text)
    interval: Mapped[int] = mapped_column(Integer)
    availability_check: Mapped[bool] = mapped_column(Boolean, default=True)
    value_check: Mapped[bool] = mapped_column(Boolean, default=True)
    monitor_id: Mapped[int | None] = mapped_column(Integer, unique=True)
    deleting: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(30), default="pending")
    error: Mapped[str | None] = mapped_column(Text)
    uncertain_create: Mapped[bool] = mapped_column(Boolean, default=False)
    applied_hash: Mapped[str | None] = mapped_column(String(64))
    marker: Mapped[str] = mapped_column(String(100), unique=True)


class SyncState(Base):
    __tablename__ = "ha_kuma_sync_state"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    last_success: Mapped[str | None] = mapped_column(String(50))
    error: Mapped[str | None] = mapped_column(Text)
    grouping_warning: Mapped[str | None] = mapped_column(Text)
