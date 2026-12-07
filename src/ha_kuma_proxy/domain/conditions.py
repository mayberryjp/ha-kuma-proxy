import json
from decimal import Decimal, InvalidOperation
from typing import Literal, Self

from pydantic import BaseModel, Field, model_validator

NUMERIC_PATTERN = r"^-?[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?$"
UNAVAILABLE = {"unknown", "unavailable"}


class Condition(BaseModel):
    kind: Literal["numeric", "enum"]
    operator: Literal[">", ">=", "<", "<=", "==", "!="]
    value: str = Field("", max_length=255)
    interval: int = Field(60, ge=20, le=86400)
    availability_check: bool = Field(True, strict=True)
    value_check: bool = Field(True, strict=True)

    @model_validator(mode="after")
    def validate_condition(self) -> Self:
        if not self.availability_check and not self.value_check:
            raise ValueError("Enable at least one check")
        if not self.value_check:
            return self
        if not self.value:
            raise ValueError("A value is required for the value check")
        if self.kind == "numeric":
            try:
                number = Decimal(self.value)
            except InvalidOperation as exc:
                raise ValueError("Threshold must be a finite number") from exc
            if not number.is_finite() or abs(number) > Decimal("1e100"):
                raise ValueError("Threshold must be finite and no larger than 1e100")
            self.value = str(number)
        else:
            if self.operator not in {"==", "!="}:
                raise ValueError("Enum conditions support equals and not equals")
            if self.value in UNAVAILABLE:
                raise ValueError("unknown and unavailable always report DOWN")
        return self


def expression(condition: Condition) -> str:
    if not condition.value_check:
        return (
            '$exists(state) and $type(state) = "string" ? '
            '(state != "unknown" and state != "unavailable") : false'
        )
    operator = "=" if condition.operator == "==" else condition.operator
    if condition.kind == "numeric":
        comparison = (
            f"$exists($match(state, /{NUMERIC_PATTERN}/)) "
            f"? $number(state) {operator} {condition.value} : false"
        )
    else:
        comparison = f"state {operator} {json.dumps(condition.value, ensure_ascii=True)}"
    return (
        '$exists(state) and $type(state) = "string" ? '
        '(state = "unknown" or state = "unavailable" ? false : '
        f"({comparison})) : false"
    )


def monitor_payload(
    condition: Condition, entity_id: str, name: str, marker: str, ha_url: str, token: str
) -> dict[str, object]:
    return {
        "type": "json-query",
        "name": f"HOMEASSISTANT SENSOR {name}".upper()[:150],
        "url": f"{ha_url}/api/states/{entity_id}",
        "method": "GET",
        "headers": json.dumps({"Authorization": f"Bearer {token}"}),
        "jsonPath": expression(condition),
        "jsonPathOperator": "==",
        "expectedValue": "true",
        "conditions": [],
        "interval": condition.interval,
        "retryInterval": condition.interval,
        "maxretries": 0,
        "maxredirects": 0,
        "accepted_statuscodes": ["200"],
        "description": marker,
        "upsideDown": False,
    }
