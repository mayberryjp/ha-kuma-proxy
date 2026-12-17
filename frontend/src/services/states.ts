import type { Sensor } from "@/types/domain";
import { formatTimestamp } from "@/services/dates";

const binaryLabels: Record<string, readonly [string, string]> = {
  battery: ["Normal", "Low"],
  battery_charging: ["Not charging", "Charging"],
  carbon_monoxide: ["Clear", "Detected"],
  cold: ["Normal", "Cold"],
  connectivity: ["Disconnected", "Connected"],
  door: ["Closed", "Open"],
  garage_door: ["Closed", "Open"],
  gas: ["Clear", "Detected"],
  heat: ["Normal", "Hot"],
  light: ["No light", "Light detected"],
  lock: ["Locked", "Unlocked"],
  moisture: ["Dry", "Wet"],
  motion: ["Clear", "Detected"],
  moving: ["Not moving", "Moving"],
  occupancy: ["Clear", "Detected"],
  opening: ["Closed", "Open"],
  plug: ["Unplugged", "Plugged in"],
  power: ["No power", "Power detected"],
  presence: ["Away", "Home"],
  problem: ["OK", "Problem"],
  running: ["Not running", "Running"],
  safety: ["Safe", "Unsafe"],
  smoke: ["Clear", "Detected"],
  sound: ["Clear", "Detected"],
  tamper: ["Clear", "Detected"],
  update: ["Up to date", "Update available"],
  vibration: ["Clear", "Detected"],
  window: ["Closed", "Open"],
};

export function stateLabel(sensor: Sensor, state: string): string {
  if (state && !["unknown", "unavailable"].includes(state) &&
      (sensor.details?.device_class === "timestamp" ||
       /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(state))) {
    return formatTimestamp(state);
  }
  const labels = sensor.entity_id.startsWith("binary_sensor.")
    ? binaryLabels[sensor.details?.device_class ?? ""] : undefined;
  const label = state === "off" ? labels?.[0] : state === "on" ? labels?.[1] : undefined;
  return label ? `${state} (${label})` : state;
}

export function stateOptions(sensor: Sensor): string[] {
  return [...new Set([
    ...(sensor.entity_id.startsWith("binary_sensor.") ? ["off", "on"] : []),
    ...sensor.options,
    ...(sensor.kind === "enum" ? [sensor.state] : []),
  ])].filter(state => state !== "" && !["unknown", "unavailable"].includes(state));
}
