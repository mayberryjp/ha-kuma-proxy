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

it.each(["save", "remove"] as const)("%s returns to the inventory without waiting for Kuma", async operation => {
  vi.mocked(service.saveCondition).mockResolvedValue(inventory);
  vi.mocked(service.removeCondition).mockResolvedValue(inventory);
  let finishReconcile!: (value: Inventory) => void;
  vi.mocked(service.reconcileMonitors).mockReturnValue(new Promise(resolve => { finishReconcile = resolve; }));
  const store = useSensorsStore();
  let completed = false;
  const mutation = operation === "save"
    ? store.save("sensor.battery", { kind: "numeric", operator: ">=", value: "20", interval: 60 })
    : store.remove("sensor.battery");
  void mutation.then(() => { completed = true; });
  try {
    await vi.waitFor(() => {
      expect(completed).toBe(true);
      expect(store.busy).toBe(false);
    });
    expect(await mutation).toBe(true);
    expect(store.inventory).toEqual(inventory);
    expect(service.reconcileMonitors).not.toHaveBeenCalled();
    const refreshed = { ...inventory, total: 1 };
    vi.mocked(service.listSensors).mockResolvedValue(refreshed);
    await store.load();
    expect(store.inventory).toEqual(refreshed);
  } finally {
    finishReconcile(inventory);
    await mutation;
  }
});

it("keeps a failed save visible without starting reconciliation", async () => {
  vi.mocked(service.saveCondition).mockRejectedValue(new Error("Database unavailable"));
  const store = useSensorsStore();
  expect(await store.save("sensor.battery", { kind: "numeric", operator: ">=", value: "20", interval: 60 })).toBe(false);
  expect(store.error).toBe("Database unavailable");
  expect(store.busy).toBe(false);
  expect(service.reconcileMonitors).not.toHaveBeenCalled();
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
  const store = useSensorsStore();
  const loading = store.load();
  await store.save("sensor.battery", { kind: "numeric", operator: ">=", value: "20", interval: 60 });
  finishLoad(inventory);
  await loading;
  expect(store.inventory?.total).toBe(10);
});
