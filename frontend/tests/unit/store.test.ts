import { createPinia, setActivePinia } from "pinia";
import { beforeEach, expect, it, vi } from "vitest";
import { useSensorsStore } from "@/stores/sensors";
import * as service from "@/services/sensors";
import type { Dashboard, InventoryQuery } from "@/types/domain";

vi.mock("@/services/sensors");
const inventory: Dashboard = {
  status: "ok", items: [], total: 0,
  sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
  overview: { total: 0, configured: 0, missing: 0, errors: 0 },
  groups: [], selected_group: null, matched: 0, page: 1, limit: 50,
};
const query: InventoryQuery = {
  group_by: "device", group_key: "hallway", group_search: "", search: "",
  monitored_only: false, availability: "all", page: 1, limit: 50,
};
beforeEach(() => { setActivePinia(createPinia()); vi.resetAllMocks(); });

it.each(["save", "remove"] as const)("%s returns to the inventory without waiting for Kuma", async operation => {
  vi.mocked(service.saveCondition).mockResolvedValue(inventory);
  vi.mocked(service.removeCondition).mockResolvedValue(inventory);
  let finishReconcile!: (value: Dashboard) => void;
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

it("clears local configuration and its draft without contacting remote sync operations", async () => {
  vi.mocked(service.listSensors).mockResolvedValue(inventory);
  vi.mocked(service.clearLocalCondition).mockResolvedValue(inventory);
  const store = useSensorsStore();
  await store.load(query);
  const draft = { kind: "numeric", operator: ">", value: "999", interval: 60 } as const;
  store.drafts["sensor.battery"] = draft;
  store.drafts["sensor.other"] = draft;
  expect(await store.clearLocalRule("sensor.battery")).toBe(true);
  expect(service.clearLocalCondition).toHaveBeenCalledWith("sensor.battery", query);
  expect(store.drafts["sensor.battery"]).toBeUndefined();
  expect(store.drafts["sensor.other"]).toEqual(draft);
  expect(store.inventory).toEqual(inventory);
  expect(service.reconcileMonitors).not.toHaveBeenCalled();
  expect(service.syncSensors).not.toHaveBeenCalled();
  expect(service.deleteSensor).not.toHaveBeenCalled();
});

it("keeps local drafts and reports failed local recovery so it can be retried", async () => {
  vi.mocked(service.clearLocalCondition).mockRejectedValue(new Error("Database unavailable"));
  const store = useSensorsStore();
  const draft = { kind: "numeric", operator: ">", value: "999", interval: 60 } as const;
  store.drafts["sensor.battery"] = draft;
  expect(await store.clearLocalRule("sensor.battery")).toBe(false);
  expect(store.drafts["sensor.battery"]).toEqual(draft);
  expect(store.error).toBe("Database unavailable");
  expect(store.busy).toBe(false);
});

it("does not overwrite a save with an older inventory request", async () => {
  let finishLoad!: (value: Dashboard) => void;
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

it("aborts old pages and ignores their responses after navigating", async () => {
  let finishOld!: (value: Dashboard) => void;
  vi.mocked(service.listSensors)
    .mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }))
    .mockResolvedValueOnce({ ...inventory, total: 2 });
  const store = useSensorsStore();
  const old = store.load(query);
  const oldSignal = vi.mocked(service.listSensors).mock.calls[0]![1]!;
  await store.load({ ...query, group_key: "kitchen", page: 2 });
  expect(oldSignal.aborted).toBe(true);
  finishOld({ ...inventory, total: 99 });
  await old;
  expect(store.inventory?.total).toBe(2);
  expect(store.loadedQuery).toMatchObject({ group_key: "kitchen", page: 2, limit: 50 });
  expect(store.loading).toBe(false);
});

it("does not apply an old save response to a newly selected group", async () => {
  let finishSave!: (value: Dashboard) => void;
  vi.mocked(service.listSensors).mockResolvedValue(inventory);
  vi.mocked(service.saveCondition).mockReturnValue(new Promise(resolve => { finishSave = resolve; }));
  const store = useSensorsStore();
  await store.load(query);
  const saving = store.save("sensor.battery", { kind: "numeric", operator: ">=", value: "20", interval: 60 });
  await store.load({ ...query, group_key: "kitchen" });
  finishSave({ ...inventory, total: 99 });
  await saving;
  await vi.waitFor(() => {
    expect(store.loadedQuery?.group_key).toBe("kitchen");
    expect(store.inventory?.total).toBe(0);
  });
  expect(service.saveCondition).toHaveBeenCalledWith(
    "sensor.battery", expect.any(Object), query,
  );
  expect(service.listSensors).toHaveBeenLastCalledWith(
    { ...query, group_key: "kitchen" }, expect.any(AbortSignal),
  );
});
