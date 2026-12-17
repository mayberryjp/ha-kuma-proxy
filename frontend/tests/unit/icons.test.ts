import { describe, expect, it } from "vitest";
import { sensorIcon } from "@/services/icons";
import type { Sensor } from "@/types/domain";

const sensor: Sensor = {
  entity_id: "binary_sensor.door", name: "Temperature battery",
  kind: "enum", state: "off", options: [], unit: null, device: null,
  integration: null, present: true, last_seen: "", rule: null,
};

describe("HA sensor icons", () => {
  it("uses explicit HA MDI icons ahead of device classes", () => {
    expect(sensorIcon({ ...sensor, details: { icon: "mdi:door-sliding", device_class: "door" } }))
      .toBe("mdi-door-sliding");
  });

  it.each([
    ["battery", "mdi-battery"], ["temperature", "mdi-thermometer"],
    ["door", "mdi-door"], ["motion", "mdi-motion-sensor"],
  ])("maps %s metadata without guessing from entity names", (device_class, expected) => {
    expect(sensorIcon({ ...sensor, details: { device_class } })).toBe(expected);
  });

  it("falls back safely for missing, unsupported or malformed icons", () => {
    for (const icon of ["hass:door", "mdi:door extra-class", "<svg>", null]) {
      expect(sensorIcon({ ...sensor, details: { icon, device_class: "door" } })).toBe("mdi-door");
    }
    expect(sensorIcon(sensor)).toBe("mdi-toggle-switch-outline");
    expect(sensorIcon({ ...sensor, entity_id: "sensor.unknown", details: { device_class: "custom" } }))
      .toBe("mdi-gauge");
  });
});
