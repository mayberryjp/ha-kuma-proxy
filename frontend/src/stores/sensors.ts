import { defineStore } from "pinia";
import { ref } from "vue";
import { errorMessage } from "@/services/api";
import * as sensors from "@/services/sensors";
import type { Condition, Dashboard, InventoryQuery } from "@/types/domain";

export const useSensorsStore = defineStore("sensors", () => {
  const inventory = ref<Dashboard | null>(null);
  const loading = ref(false);
  const busy = ref(false);
  const error = ref<string | null>(null);
  const drafts = ref<Record<string, Condition>>({});
  const loadedQuery = ref<InventoryQuery | null>(null);
  const query = ref<InventoryQuery>({
    group_by: "device", group_search: "", search: "", monitored_only: false,
    availability: "all", page: 1, limit: 50,
  });
  let generation = 0;
  let controller: AbortController | null = null;

  async function load(nextQuery?: InventoryQuery): Promise<void> {
    const changed = nextQuery !== undefined && JSON.stringify(nextQuery) !== JSON.stringify(query.value);
    if (changed) {
      query.value = { ...nextQuery };
      generation += 1;
      controller?.abort();
      loading.value = false;
    }
    if (loading.value || busy.value) return;
    const currentGeneration = ++generation;
    controller = new AbortController();
    loading.value = true;
    try {
      const result = await sensors.listSensors(query.value, controller.signal);
      if (currentGeneration === generation) {
        inventory.value = result;
        loadedQuery.value = { ...query.value };
        error.value = null;
      }
    } catch (cause) {
      if (currentGeneration === generation) error.value = errorMessage(cause);
    } finally {
      if (currentGeneration === generation) loading.value = false;
    }
  }

  async function mutate(operation: (query: InventoryQuery) => Promise<Dashboard>): Promise<boolean> {
    if (busy.value) {
      error.value = "Another operation is in progress; wait for it to finish.";
      return false;
    }
    const currentGeneration = ++generation;
    controller?.abort();
    loading.value = false;
    busy.value = true;
    error.value = null;
    let saved = false;
    try {
      const result = await operation({ ...query.value });
      if (currentGeneration === generation) {
        inventory.value = result;
        loadedQuery.value = { ...query.value };
      }
      saved = true;
    } catch (cause) {
      error.value = errorMessage(cause);
    } finally {
      busy.value = false;
      if (currentGeneration !== generation) void load();
    }
    return saved;
  }

  const sync = (): Promise<boolean> => mutate(sensors.syncSensors);
  const reconcile = (): Promise<boolean> => mutate(sensors.reconcileMonitors);
  const save = (entity: string, condition: Condition): Promise<boolean> =>
    mutate(query => sensors.saveCondition(entity, condition, query));
  const remove = (entity: string): Promise<boolean> =>
    mutate(query => sensors.removeCondition(entity, query));
  async function clearLocalRule(entity: string): Promise<boolean> {
    const cleared = await mutate(query => sensors.clearLocalCondition(entity, query));
    if (cleared) delete drafts.value[entity];
    return cleared;
  }
  async function deleteSensor(entity: string, confirmation: string): Promise<boolean> {
    const removed = await mutate(query => sensors.deleteSensor(entity, confirmation, query));
    if (removed) {
      delete drafts.value[entity];
    } else {
      // Cleanup spans two systems; refresh locally committed monitor removals even
      // when HA rejects the subsequent entity deletion.
      busy.value = true;
      const currentGeneration = generation;
      try {
        const result = await sensors.listSensors(query.value);
        if (currentGeneration === generation) {
          inventory.value = result;
          loadedQuery.value = { ...query.value };
        }
      } catch (cause) {
        error.value = `${error.value} Inventory refresh also failed: ${errorMessage(cause)}`;
      } finally {
        busy.value = false;
        if (currentGeneration !== generation) void load();
      }
    }
    return removed;
  }

  return { inventory, loadedQuery, loading, busy, error, drafts, load, sync, reconcile, save, remove, clearLocalRule, deleteSensor };
});
