import { createPinia, setActivePinia } from "pinia";
import { beforeEach, expect, it, vi } from "vitest";
import { useSensorsStore } from "@/stores/sensors";
import * as service from "@/services/sensors";
import type { Inventory } from "@/types/domain";

vi.mock("@/services/sensors");
const inventory: Inventory = {
  status: "ok", items: [], total: 0,
  sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
};
beforeEach(() => { setActivePinia(createPinia()); vi.resetAllMocks(); });

it("preserves local saves when remote reconciliation fails", async () => {
  vi.mocked(service.saveCondition).mockResolvedValue(inventory);
  vi.mocked(service.reconcileMonitors).mockRejectedValue(new Error("Kuma offline"));
  const store = useSensorsStore();
  expect(await store.save("sensor.battery", { kind: "numeric", operator: ">=", value: "20", interval: 60 })).toBe(true);
  expect(store.inventory).toEqual(inventory);
  expect(store.error).toContain("Saved locally");
  expect(store.busy).toBe(false);
});

it("renders load failure state without claiming an empty success", async () => {
  vi.mocked(service.listSensors).mockRejectedValue(new Error("Backend offline"));
  const store = useSensorsStore();
  await store.load();
  expect(store.inventory).toBeNull();
  expect(store.error).toBe("Backend offline");
  expect(store.loading).toBe(false);
});

it("does not overwrite a save with an older inventory request", async () => {
  let finishLoad!: (value: Inventory) => void;
  vi.mocked(service.listSensors).mockReturnValue(new Promise((resolve) => { finishLoad = resolve; }));
  const saved = { ...inventory, total: 10 };
  vi.mocked(service.saveCondition).mockResolvedValue(saved);
  vi.mocked(service.reconcileMonitors).mockResolvedValue(saved);
  const store = useSensorsStore();
  const loading = store.load();
  await store.save("sensor.battery", { kind: "numeric", operator: ">=", value: "20", interval: 60 });
  finishLoad(inventory);
  await loading;
  expect(store.inventory?.total).toBe(10);
});
