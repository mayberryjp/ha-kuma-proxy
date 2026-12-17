import hashlib
import json
import logging
import math
from datetime import datetime
from typing import Any, Literal
from uuid import uuid4

from filelock import FileLock
from pydantic import BaseModel, Field
from sqlalchemy import Engine, and_, case, false, func, literal, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.sql import ColumnElement

from ha_kuma_proxy.config import Settings
from ha_kuma_proxy.db import database_path
from ha_kuma_proxy.domain.clients import DependencyError, HomeAssistant, Kuma, MutationRejected
from ha_kuma_proxy.domain.conditions import Condition, expression, monitor_payload
from ha_kuma_proxy.repository.models import Rule, Sensor, SyncState

log = logging.getLogger(__name__)


class InventoryQuery(BaseModel):
    group_by: Literal["device", "integration", "domain"] = "device"
    group_key: str | None = None
    group_search: str = Field("", max_length=255)
    search: str = Field("", max_length=255)
    monitored_only: bool = False
    availability: Literal["all", "missing", "unavailable"] = "all"
    page: int = Field(1, ge=1)
    limit: int = Field(50, ge=1, le=50)


class ServiceError(Exception):
    def __init__(self, message: str, status: int = 409) -> None:
        super().__init__(message)
        self.status = status


def timestamp() -> str:
    return datetime.now().astimezone().isoformat()


def numeric(value: str) -> bool:
    try:
        return math.isfinite(float(value))
    except ValueError:
        return False


def rule_condition(rule: Rule) -> Condition:
    return Condition.model_validate({
        "kind": rule.kind, "operator": rule.operator,
        "value": rule.value, "interval": rule.interval,
        "availability_check": rule.availability_check, "value_check": rule.value_check,
    })


class Service:
    def __init__(
        self, settings: Settings, engine: Engine,
        ha: HomeAssistant | None = None, kuma: Kuma | None = None,
    ) -> None:
        self.settings = settings
        self.engine = engine
        self.ha = ha or HomeAssistant(settings)
        self.kuma = kuma or Kuma(settings)
        self.lock = FileLock(str(database_path(settings.database_url)) + ".operations.lock", timeout=1)

    def sync(self) -> None:
        with self.lock:
            try:
                states = self.ha.states()
                grouping, warning = self.ha.grouping()
                if warning:
                    log.warning(warning)
                with Session(self.engine) as session, session.begin():
                    for existing in session.scalars(select(Sensor)):
                        existing.present = False
                    seen = timestamp()
                    for state in states:
                        domain = state.entity_id.split(".")[0]
                        if domain not in {"sensor", "binary_sensor"}:
                            continue
                        attributes = state.attributes
                        sensor = session.get(Sensor, state.entity_id)
                        old_kind = sensor.kind if sensor else "enum"
                        if sensor is None:
                            sensor = Sensor(entity_id=state.entity_id)
                            session.add(sensor)
                        sensor.name = str(attributes.get("friendly_name") or state.entity_id)
                        sensor.state = state.state
                        sensor.details = {
                            **(sensor.details or {}),
                            "last_changed": state.last_changed,
                            "last_updated": state.last_updated,
                            "device_class": attributes.get("device_class"),
                            "state_class": attributes.get("state_class"),
                            "icon": attributes.get("icon"),
                        }
                        sensor.unit = (
                            str(attributes["unit_of_measurement"])
                            if attributes.get("unit_of_measurement") is not None else None
                        )
                        sensor.kind = (
                            "enum" if domain == "binary_sensor" or attributes.get("options")
                            or attributes.get("device_class") == "enum"
                            else "numeric" if numeric(state.state) or sensor.unit
                            else old_kind if state.state in {"unknown", "unavailable"}
                            else "enum"
                        )
                        options = attributes.get("options", [])
                        configured = options if isinstance(options, list) else []
                        sensor.options = sorted(set(
                            [str(option) for option in configured]
                            + (["on", "off"] if domain == "binary_sensor" else [])
                            + (sensor.options or [])
                            + ([state.state] if sensor.kind == "enum"
                               and state.state not in {"unknown", "unavailable"} else [])
                        ))
                        metadata = grouping.get(state.entity_id)
                        if metadata is not None:
                            sensor.device = metadata["device"]
                            sensor.integration = metadata["integration"]
                            sensor.details = {
                                **sensor.details,
                                **{key: value for key, value in metadata.items()
                                   if key not in {"device", "integration"}},
                            }
                        elif warning is None:
                            sensor.device = None
                            sensor.integration = None
                            sensor.details = {
                                key: value for key, value in sensor.details.items()
                                if key in {"last_changed", "last_updated", "device_class",
                                           "state_class", "icon"}
                            }
                        sensor.present = True
                        sensor.last_seen = seen
                    if warning is None:
                        configured_entities = set(session.scalars(select(Rule.entity_id)))
                        missing = select(Sensor).where(Sensor.present.is_(False))
                        for sensor in session.scalars(missing):
                            if (sensor.entity_id not in grouping
                                    and sensor.entity_id not in configured_entities):
                                session.delete(sensor)
                                log.info(
                                    "Removed deleted HA sensor from inventory: %s", sensor.entity_id,
                                )
                    sync = session.get(SyncState, 1) or SyncState(id=1)
                    sync.last_success, sync.error, sync.grouping_warning = seen, None, warning
                    session.add(sync)
            except DependencyError as exc:
                with Session(self.engine) as session, session.begin():
                    sync = session.get(SyncState, 1) or SyncState(id=1)
                    sync.error = str(exc)
                    session.add(sync)
                log.error("Sensor sync failed: %s", exc)
                raise

    def _sensor_data(self, sensor: Sensor, rule: Rule | None) -> dict[str, Any]:
        condition = rule_condition(rule) if rule else None
        return {
            "entity_id": sensor.entity_id, "name": sensor.name, "state": sensor.state,
            "unit": sensor.unit, "kind": sensor.kind, "options": sensor.options,
            "device": sensor.device, "integration": sensor.integration,
            "present": sensor.present, "last_seen": sensor.last_seen,
            "details": sensor.details,
            "rule": {
                **condition.model_dump(), "monitor_id": rule.monitor_id,
                "status": rule.status, "error": rule.error, "deleting": rule.deleting,
                "uncertain_create": rule.uncertain_create,
                "query": expression(condition),
                "url": f"{self.settings.ha_base_url}/api/states/{sensor.entity_id}",
            } if rule and condition else None,
        }

    def _sync_status(self, session: Session) -> dict[str, Any]:
        sync = session.get(SyncState, 1)
        return {
            "last_success": sync.last_success if sync else None,
            "error": sync.error if sync else None,
            "grouping_warning": sync.grouping_warning if sync else None,
            "interval_seconds": self.settings.sync_interval_seconds,
        }

    def listing(self) -> dict[str, Any]:
        with Session(self.engine) as session:
            rows = session.execute(
                select(Sensor, Rule).outerjoin(Rule).order_by(Sensor.name, Sensor.entity_id)
            )
            items = [self._sensor_data(sensor, rule) for sensor, rule in rows]
            return {
                "status": "ok", "items": items, "total": len(items),
                "sync": self._sync_status(session),
            }

    def dashboard(self, query: InventoryQuery) -> dict[str, Any]:
        device_key = func.coalesce(Sensor.details["device_id"].as_string(), Sensor.device)
        key: ColumnElement[str]
        title: ColumnElement[str]
        if query.group_by == "device":
            key = func.coalesce(device_key, "__unassigned")
            title = func.coalesce(Sensor.device, "No device / registry unavailable")
        elif query.group_by == "integration":
            key = title = func.coalesce(Sensor.integration, "Integration unknown")
        else:
            key = title = func.substr(Sensor.entity_id, 1, func.instr(Sensor.entity_id, ".") - 1)
        description = func.trim(
            func.coalesce(Sensor.details["manufacturer"].as_string(), "") + " "
            + func.coalesce(Sensor.details["model"].as_string(), "")
        ) if query.group_by == "device" else literal("")
        metadata_description = func.min(func.nullif(description, ""))
        group_description = func.coalesce(metadata_description, "")
        if query.group_by == "device":
            integration = func.nullif(func.trim(Sensor.integration), "")
            integration_name = func.min(integration)
            integration_description = func.upper(func.substr(integration_name, 1, 1)).concat(
                func.substr(integration_name, 2)
            ).concat(" integration")
            group_description = func.coalesce(
                metadata_description,
                case(
                    (func.count(func.distinct(integration)) > 1, "Multiple integrations"),
                    else_=integration_description,
                ),
                "",
            )
        monitored = Rule.entity_id.is_not(None)
        configured = and_(monitored, Rule.deleting.is_(False))
        counts = [
            func.count().label("total"),
            func.sum(case((configured, 1), else_=0)).label("configured"),
            func.sum(case((Sensor.present.is_(False), 1), else_=0)).label("missing"),
            func.sum(case((Rule.status == "error", 1), else_=0)).label("errors"),
        ]
        icon_metadata = {
            "icon": func.nullif(Sensor.details["icon"].as_string(), ""),
            "device_class": func.nullif(Sensor.details["device_class"].as_string(), ""),
            "domain": func.substr(Sensor.entity_id, 1, func.instr(Sensor.entity_id, ".") - 1),
        }
        search_fields = [
            Sensor.name, Sensor.entity_id, Sensor.device, Sensor.integration,
            *(Sensor.details[field].as_string()
              for field in ("manufacturer", "model", "device_class", "original_name")),
        ]

        with Session(self.engine) as session:
            overview = dict(session.execute(
                select(*counts).select_from(Sensor).outerjoin(Rule)
            ).mappings().one())
            overview = {name: value or 0 for name, value in overview.items()}
            group_rows = session.execute(
                select(
                    key.label("key"), func.min(title).label("title"),
                    group_description.label("description"),
                    *(case((func.count(func.distinct(field)) == 1, func.min(field))).label(name)
                      for name, field in icon_metadata.items()),
                    *counts,
                )
                .select_from(Sensor).outerjoin(Rule).group_by(key)
                .order_by(func.lower(func.min(title)), key)
            ).mappings()
            groups = [dict(row) for row in group_rows]
            selected = next((dict(group) for group in groups
                             if group["key"] == query.group_key), None)
            needle = query.group_search.strip().lower()
            if needle:
                matching_keys = set(session.scalars(select(key).where(or_(
                    func.lower(title).contains(needle, autoescape=True),
                    *(func.lower(field).contains(needle, autoescape=True)
                      for field in search_fields),
                ))))
                groups = [group for group in groups if group["key"] in matching_keys]
            group_filter = key == query.group_key if query.group_key is not None else false()
            if query.group_key is None and query.monitored_only:
                group_filter = monitored
            if selected is not None:
                selected["integrations"] = list(session.scalars(
                    select(Sensor.integration).where(
                        group_filter, Sensor.integration.is_not(None), Sensor.integration != "",
                    ).distinct().order_by(Sensor.integration)
                ))
                selected["devices"] = session.scalar(
                    select(func.count(func.distinct(device_key))).where(group_filter)
                )
                first = session.execute(select(
                    Sensor.details["manufacturer"].as_string(),
                    Sensor.details["model"].as_string(),
                ).where(group_filter).order_by(Sensor.name, Sensor.entity_id).limit(1)).one()
                selected["description"] = selected["description"] or " ".join(
                    str(value) for value in first if value
                )
            filters = [group_filter]
            needle = query.search.strip().lower()
            if needle:
                filters.append(or_(*(func.lower(field).contains(needle, autoescape=True)
                                     for field in search_fields)))
            if query.monitored_only:
                filters.append(monitored)
            if query.availability == "missing":
                filters.append(Sensor.present.is_(False))
            elif query.availability == "unavailable":
                filters.append(Sensor.state.in_(["unknown", "unavailable"]))
            matched = session.scalar(
                select(func.count()).select_from(Sensor).outerjoin(Rule).where(*filters)
            ) or 0
            page = min(query.page, max(1, math.ceil(matched / query.limit)))
            rows = session.execute(
                select(Sensor, Rule).outerjoin(Rule).where(*filters)
                .order_by(Sensor.name, Sensor.entity_id)
                .offset((page - 1) * query.limit).limit(query.limit)
            )
            return {
                "status": "ok", "total": overview["total"], "overview": overview,
                "groups": groups, "selected_group": selected,
                "items": [self._sensor_data(sensor, rule) for sensor, rule in rows],
                "matched": matched, "page": page, "limit": query.limit,
                "sync": self._sync_status(session),
            }

    def save(self, entity_id: str, condition: Condition) -> None:
        with self.lock, Session(self.engine) as session, session.begin():
            sensor = session.get(Sensor, entity_id)
            if sensor is None:
                raise ServiceError("Sensor not found", 404)
            if not sensor.present:
                raise ServiceError("Sensor is no longer present in HA")
            rule = session.get(Rule, entity_id)
            if rule and rule.deleting:
                raise ServiceError("Wait for the pending monitor deletion")
            if rule is None:
                rule = Rule(entity_id=entity_id, marker=f"ha-kuma-proxy:{uuid4()}")
                session.add(rule)
            rule.kind, rule.operator, rule.value = condition.kind, condition.operator, condition.value
            rule.interval = condition.interval
            rule.availability_check = condition.availability_check
            rule.value_check = condition.value_check
            rule.status, rule.error = "pending", None

    def remove(self, entity_id: str) -> None:
        with self.lock, Session(self.engine) as session, session.begin():
            rule = session.get(Rule, entity_id)
            if rule is None:
                raise ServiceError("Condition not found", 404)
            rule.deleting, rule.status, rule.error = True, "pending", None

    def clear_local_rule(self, entity_id: str) -> None:
        with self.lock, Session(self.engine) as session, session.begin():
            rule = session.get(Rule, entity_id)
            if rule is None:
                raise ServiceError("Condition not found", 404)
            monitor_id = rule.monitor_id
            session.delete(rule)
        log.warning(
            "Cleared local monitor configuration for %s; Kuma monitor %s was not deleted",
            entity_id, monitor_id if monitor_id is not None else "ID unknown",
        )

    def delete_sensor(self, entity_id: str) -> None:
        with self.lock:
            with Session(self.engine) as session:
                if session.get(Sensor, entity_id) is None:
                    raise ServiceError("Sensor not found", 404)
            entry = self.ha.registry_entity(entity_id)
            if entry is None and any(state.entity_id == entity_id for state in self.ha.states()):
                raise ServiceError(
                    "This active entity is not in HA's entity registry and cannot be deleted "
                    "through registry cleanup. Its monitor has not been removed."
                )
            with Session(self.engine) as session, session.begin():
                rule = session.get(Rule, entity_id)
                if rule is not None:
                    rule.deleting, rule.status, rule.error = True, "pending", None
            try:
                with Session(self.engine) as session:
                    has_rule = session.get(Rule, entity_id) is not None
                if has_rule:
                    self.reconcile(entity_id=entity_id)
                    with Session(self.engine) as session:
                        remaining = session.get(Rule, entity_id)
                        if remaining is not None:
                            raise DependencyError(remaining.error or "Kuma deletion still pending")
            except DependencyError as exc:
                raise DependencyError(
                    f"Sensor cleanup stopped before HA deletion: {exc}"
                ) from exc
            try:
                self.ha.delete_entity(entity_id)
            except DependencyError as exc:
                raise DependencyError(
                    f"Kuma monitor is removed (or none existed), but HA cleanup failed: {exc}. "
                    "The sensor remains in this app so you can retry."
                ) from exc
            with Session(self.engine) as session, session.begin():
                sensor = session.get(Sensor, entity_id)
                if sensor is not None:
                    session.delete(sensor)
            log.info("Deleted HA registry entity and local inventory: %s", entity_id)

    def reconcile(self, *, entity_id: str | None = None) -> None:
        with self.lock:
            try:
                monitors = self.kuma.monitors()
            except DependencyError as exc:
                with Session(self.engine) as session, session.begin():
                    pending_query = select(Rule)
                    if entity_id is not None:
                        pending_query = pending_query.where(Rule.entity_id == entity_id)
                    for pending in session.scalars(pending_query):
                        pending.status, pending.error = "error", str(exc)
                raise
            with Session(self.engine) as session:
                query = select(Rule)
                if entity_id is not None:
                    query = query.where(Rule.entity_id == entity_id)
                for rule in list(session.scalars(query)):
                    try:
                        matches = [monitor for monitor in monitors if monitor.description == rule.marker]
                        if len(matches) > 1:
                            raise DependencyError("Multiple Kuma monitors share this rule marker")
                        if matches:
                            if matches[0].type != "json-query":
                                raise DependencyError("Recovered monitor has an unexpected type")
                            # The marker is the identity; a previously saved ID can be wrong.
                            if rule.monitor_id != matches[0].id or rule.uncertain_create:
                                rule.monitor_id = matches[0].id
                                rule.uncertain_create = False
                                session.commit()
                        elif rule.monitor_id is not None:
                            owned = next(
                                (monitor for monitor in monitors if monitor.id == rule.monitor_id), None
                            )
                            if owned and (
                                owned.description != rule.marker or owned.type != "json-query"
                            ):
                                raise DependencyError(
                                    "Kuma monitor ownership changed; refusing to modify it"
                                )
                            if owned is None:
                                if rule.deleting:
                                    session.delete(rule)
                                    session.commit()
                                    continue
                                raise DependencyError(
                                    "Managed monitor missing from Kuma; remove and re-add the condition"
                                )
                        if rule.uncertain_create:
                            raise DependencyError(
                                "Create acknowledgement missing. Automatic creation is blocked to "
                                "avoid duplicates. Restore sidecar connectivity; an existing monitor "
                                "will be recovered by its description marker. If no monitor exists, "
                                "operator recovery is required (see README)."
                            )
                        if rule.deleting:
                            if rule.monitor_id is not None:
                                self.kuma.delete(rule.monitor_id)
                            session.delete(rule)
                        else:
                            sensor = session.get(Sensor, rule.entity_id)
                            if sensor is None:
                                raise DependencyError("Rule sensor is missing from the database")
                            condition = rule_condition(rule)
                            payload = monitor_payload(
                                condition, rule.entity_id, sensor.name, rule.marker,
                                self.settings.ha_base_url,
                                self.settings.ha_bearer_token.get_secret_value(),
                            )
                            digest = hashlib.sha256(
                                json.dumps(payload, sort_keys=True).encode()
                            ).hexdigest()
                            if rule.monitor_id is None:
                                # Persist intent before an external mutation: a lost reply must not
                                # cause a second create after a restart.
                                rule.uncertain_create = True
                                session.commit()
                                try:
                                    created_id = self.kuma.create(payload)
                                except MutationRejected:
                                    rule.uncertain_create = False
                                    raise
                                created = self.kuma.monitor(created_id)
                                if (
                                    created.description != rule.marker
                                    or created.type != "json-query"
                                ):
                                    raise DependencyError(
                                        "Kuma creation returned an unverified monitor. "
                                        "Retry sync to recover it by the app's marker; "
                                        "automatic creation is blocked to avoid duplicates."
                                    )
                                rule.monitor_id = created.id
                                rule.uncertain_create = False
                            elif rule.applied_hash != digest:
                                self.kuma.update(rule.monitor_id, payload)
                            rule.applied_hash = digest
                            rule.status, rule.error = "synced", None
                        session.commit()
                    except DependencyError as exc:
                        rule.status, rule.error = "error", str(exc)
                        session.commit()
                        log.error("Monitor reconciliation failed for %s: %s", rule.entity_id, exc)
