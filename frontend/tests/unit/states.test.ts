import { describe, expect, it } from "vitest";
import { stateLabel, stateOptions } from "@/services/states";
import type { Sensor } from "@/types/domain";

const door: Sensor = {
  entity_id: "binary_sensor.door", name: "Door", state: "unavailable",
  kind: "enum", options: [], unit: null, device: null, integration: null,
  present: true, last_seen: "", rule: null, details: { device_class: "door" },
};

describe("HA state choices and labels", () => {
  it("infers both door states even when unavailable with no options", () => {
    expect(stateOptions(door)).toEqual(["off", "on"]);
    expect(stateLabel(door, "off")).toBe("off (Closed)");
    expect(stateLabel(door, "on")).toBe("on (Open)");
    expect(stateLabel(door, "unavailable")).toBe("unavailable");
  });
  it("uses device-class semantics, not entity names", () => {
    const battery = { ...door, details: { device_class: "battery" } };
    expect(stateLabel(battery, "on")).toBe("on (Low)");
    expect(stateLabel(battery, "off")).toBe("off (Normal)");
    expect(stateLabel({ ...door, details: {} }, "off")).toBe("off");
    expect(stateLabel({ ...door, entity_id: "sensor.door" }, "off")).toBe("off");
  });
  it("preserves reported and observed custom states without suggesting invalid states", () => {
    const mode = { ...door, entity_id: "sensor.mode", state: "idle", options: ["active", "idle", "unknown", ""] };
    expect(stateOptions(mode)).toEqual(["active", "idle"]);
    expect(stateLabel(mode, "active")).toBe("active");
    expect(stateOptions({ ...mode, state: "unavailable" })).toEqual(["active", "idle"]);
  });
});
