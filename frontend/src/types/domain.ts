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
