import type { Sensor } from "@/types/domain";

const deviceClassIcons: Record<string, string> = {
  apparent_power: "mdi-flash",
  atmospheric_pressure: "mdi-gauge",
  battery: "mdi-battery",
  battery_charging: "mdi-battery-charging",
  carbon_dioxide: "mdi-molecule-co2",
  carbon_monoxide: "mdi-molecule-co",
  cold: "mdi-snowflake",
  connectivity: "mdi-lan-connect",
  current: "mdi-current-ac",
  data_rate: "mdi-speedometer",
  data_size: "mdi-database",
  distance: "mdi-map-marker-distance",
  door: "mdi-door",
  duration: "mdi-timer-outline",
  energy: "mdi-lightning-bolt",
  frequency: "mdi-sine-wave",
  garage_door: "mdi-garage",
  gas: "mdi-meter-gas",
  heat: "mdi-fire",
  humidity: "mdi-water-percent",
  illuminance: "mdi-brightness-5",
  light: "mdi-lightbulb-outline",
  lock: "mdi-lock",
  moisture: "mdi-water",
  motion: "mdi-motion-sensor",
  moving: "mdi-motion",
  occupancy: "mdi-home-account",
  opening: "mdi-square-outline",
  plug: "mdi-power-plug",
  power: "mdi-flash",
  power_factor: "mdi-angle-acute",
  precipitation: "mdi-weather-rainy",
  precipitation_intensity: "mdi-weather-pouring",
  presence: "mdi-account",
  pressure: "mdi-gauge",
  problem: "mdi-alert-circle-outline",
  running: "mdi-play-circle-outline",
  safety: "mdi-shield-check",
  signal_strength: "mdi-wifi",
  smoke: "mdi-smoke-detector",
  sound: "mdi-volume-high",
  sound_pressure: "mdi-volume-high",
  speed: "mdi-speedometer",
  tamper: "mdi-shield-alert",
  temperature: "mdi-thermometer",
  timestamp: "mdi-clock-outline",
  update: "mdi-package-up",
  vibration: "mdi-vibrate",
  voltage: "mdi-sine-wave",
  volume: "mdi-cup-water",
  volume_flow_rate: "mdi-waves-arrow-right",
  water: "mdi-water",
  weight: "mdi-weight",
  wind_speed: "mdi-weather-windy",
  window: "mdi-window-closed",
};

function metadataIcon(
  details: Pick<NonNullable<Sensor["details"]>, "icon" | "device_class"> | undefined,
): string | undefined {
  const icon = details?.icon?.replace(/^mdi:/, "mdi-");
  if (icon && /^mdi-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(icon)) return icon;
  return deviceClassIcons[details?.device_class ?? ""];
}

function domainIcon(domain: string): string {
  return domain === "binary_sensor" ? "mdi-toggle-switch-outline" : "mdi-gauge";
}

export function sensorIcon(sensor: Sensor): string {
  return metadataIcon(sensor.details) ?? domainIcon(sensor.entity_id.split(".")[0]!);
}
