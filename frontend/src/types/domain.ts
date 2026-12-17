export type Operator = ">" | ">=" | "<" | "<=" | "==" | "!=";
export interface Condition {
  kind: "numeric" | "enum";
  operator: Operator;
  value: string;
  interval: number;
  availability_check?: boolean;
  value_check?: boolean;
}
export interface Rule extends Condition {
  monitor_id: number | null;
  status: "pending" | "synced" | "error";
  error: string | null;
  deleting: boolean;
  uncertain_create: boolean;
  query: string;
  url: string;
}
export interface Sensor {
  entity_id: string;
  name: string;
  state: string;
  unit: string | null;
  kind: "numeric" | "enum";
  options: string[];
  device: string | null;
  integration: string | null;
  present: boolean;
  last_seen: string;
  details?: {
    device_id?: string | null;
    manufacturer?: string | null;
    model?: string | null;
    area_id?: string | null;
    original_name?: string | null;
    entity_category?: string | null;
    device_class?: string | null;
    state_class?: string | null;
    icon?: string | null;
    last_changed?: string | null;
    last_updated?: string | null;
  };
  rule: Rule | null;
}
export interface Inventory {
  status: "ok";
  items: Sensor[];
  total: number;
  sync: {
    last_success: string | null;
    error: string | null;
    grouping_warning: string | null;
    interval_seconds: number;
  };
}

export interface InventoryQuery {
  group_by: "device" | "integration" | "domain";
  group_key?: string;
  group_search: string;
  search: string;
  monitored_only: boolean;
  availability: "all" | "missing" | "unavailable";
  page: number;
  limit: number;
}

export interface SensorGroup {
  key: string;
  title: string;
  description: string;
  icon: string | null;
  device_class: string | null;
  domain: string | null;
  total: number;
  configured: number;
  missing: number;
  errors: number;
}

export interface Dashboard extends Inventory {
  overview: { total: number; configured: number; missing: number; errors: number };
  groups: SensorGroup[];
  selected_group: (SensorGroup & {
    integrations: string[];
    devices: number;
  }) | null;
  matched: number;
  page: number;
  limit: number;
}
