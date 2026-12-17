import type { Request } from "@playwright/test";
import type { Dashboard, Inventory, Sensor } from "../../src/types/domain";

export function dashboardResponse(data: Inventory, request: Request): Dashboard {
  const params = new URL(request.url()).searchParams;
  const mode = params.get("group_by") ?? "device";
  const key = (sensor: Sensor): string => mode === "device"
    ? sensor.details?.device_id ?? sensor.device ?? "__unassigned"
    : mode === "integration" ? sensor.integration ?? "Integration unknown" : sensor.entity_id.split(".")[0]!;
  const title = (sensor: Sensor): string => mode === "device"
    ? sensor.device ?? "No device / registry unavailable" : key(sensor);
  const description = (sensor: Sensor): string =>
    [sensor.details?.manufacturer, sensor.details?.model].filter(Boolean).join(" ");
  const groupDescription = (items: Sensor[]): string => {
    if (mode !== "device") return "";
    const metadata = items.map(description).map(value => value.trim()).filter(Boolean).sort()[0];
    if (metadata) return metadata;
    const integrations = [...new Set(items.map(item => item.integration?.trim()).filter(Boolean))];
    if (integrations.length > 1) return "Multiple integrations";
    const name = integrations[0];
    return name ? `${name.charAt(0).toUpperCase()}${name.slice(1)} integration` : "";
  };
  const matches = (sensor: Sensor, needle: string): boolean => [
    sensor.name, sensor.entity_id, sensor.device, sensor.integration, sensor.details?.manufacturer,
    sensor.details?.model, sensor.details?.device_class, sensor.details?.original_name,
  ].some(value => value?.toLowerCase().includes(needle.toLowerCase()));
  const counts = (items: Sensor[]) => ({
    total: items.length, configured: items.filter(item => item.rule && !item.rule.deleting).length,
    missing: items.filter(item => !item.present).length,
    errors: items.filter(item => item.rule?.status === "error").length,
  });
  const iconMetadata = (items: Sensor[]) => {
    const shared = (values: (string | null | undefined)[]): string | null => {
      const unique = [...new Set(values.filter((value): value is string => !!value))];
      return unique.length === 1 ? unique[0]! : null;
    };
    return {
      icon: shared(items.map(item => item.details?.icon)),
      device_class: shared(items.map(item => item.details?.device_class)),
      domain: shared(items.map(item => item.entity_id.split(".")[0])),
    };
  };
  const grouped = new Map<string, Sensor[]>();
  for (const sensor of data.items) {
    const items = grouped.get(key(sensor)) ?? [];
    items.push(sensor);
    grouped.set(key(sensor), items);
  }
  const groupSearch = params.get("group_search") ?? "";
  const groups = [...grouped].filter(([, items]) =>
    title(items[0]!).toLowerCase().includes(groupSearch.toLowerCase()) ||
    items.some(item => matches(item, groupSearch)),
  ).map(([key, items]) => ({
    key, title: title(items[0]!), description: groupDescription(items), ...counts(items), ...iconMetadata(items),
  }));
  const selected = grouped.get(params.get("group_key") ?? "");
  const selectedGroup = selected ? {
    key: key(selected[0]!), title: title(selected[0]!), ...counts(selected), ...iconMetadata(selected),
    integrations: [...new Set(selected.flatMap(item => item.integration ? [item.integration] : []))].sort(),
    devices: new Set(selected.flatMap(item => item.details?.device_id ?? item.device ?? [])).size,
    description: groupDescription(selected),
  } : null;
  const candidates = selected ?? (!params.has("group_key") && params.get("monitored_only") === "true" ? data.items : []);
  const filtered = candidates.filter(item =>
    matches(item, params.get("search") ?? "") &&
    (params.get("monitored_only") !== "true" || item.rule) &&
    (params.get("availability") !== "missing" || !item.present) &&
    (params.get("availability") !== "unavailable" || ["unknown", "unavailable"].includes(item.state)),
  );
  const limit = Number(params.get("limit") ?? 50);
  const page = Math.min(Number(params.get("page") ?? 1), Math.max(1, Math.ceil(filtered.length / limit)));
  return {
    ...data, items: filtered.slice((page - 1) * limit, page * limit),
    overview: counts(data.items), groups, selected_group: selectedGroup,
    matched: filtered.length, page, limit,
  };
}
