import { defineStore } from "pinia";
import { ref } from "vue";
import { errorMessage } from "@/services/api";
import * as sensors from "@/services/sensors";
import type { Condition, Inventory } from "@/types/domain";

export const useSensorsStore = defineStore("sensors", () => {
  const inventory = ref<Inventory | null>(null);
  const loading = ref(false);
  const busy = ref(false);
  const error = ref<string | null>(null);
  const drafts = ref<Record<string, Condition>>({});
  let generation = 0;

  async function load(): Promise<void> {
    if (loading.value || busy.value) return;
    const currentGeneration = generation;
    loading.value = true;
    try {
      const result = await sensors.listSensors();
      if (currentGeneration === generation) {
        inventory.value = result;
        error.value = null;
      }
    } catch (cause) {
      if (currentGeneration === generation) error.value = errorMessage(cause);
    } finally {
      loading.value = false;
    }
  }

  async function mutate(operation: () => Promise<Inventory>, apply = false): Promise<boolean> {
    generation += 1;
    busy.value = true;
    error.value = null;
    let saved = false;
    try {
      inventory.value = await operation();
      saved = true;
      if (apply) {
        try {
          inventory.value = await sensors.reconcileMonitors();
        } catch (cause) {
          error.value = `Saved locally, but Kuma sync failed: ${errorMessage(cause)}`;
        }
      }
    } catch (cause) {
      error.value = errorMessage(cause);
    } finally {
      busy.value = false;
    }
    return saved;
  }

  const sync = (): Promise<boolean> => mutate(sensors.syncSensors);
  const reconcile = (): Promise<boolean> => mutate(sensors.reconcileMonitors);
  const save = (entity: string, condition: Condition): Promise<boolean> =>
    mutate(() => sensors.saveCondition(entity, condition), true);
  const remove = (entity: string): Promise<boolean> =>
    mutate(() => sensors.removeCondition(entity), true);
  async function deleteSensor(entity: string, confirmation: string): Promise<boolean> {
    const removed = await mutate(() => sensors.deleteSensor(entity, confirmation));
    if (removed) {
      delete drafts.value[entity];
    } else {
      // Cleanup spans two systems; refresh locally committed monitor removals even
      // when HA rejects the subsequent entity deletion.
      busy.value = true;
      try {
        inventory.value = await sensors.listSensors();
      } catch (cause) {
        error.value = `${error.value} Inventory refresh also failed: ${errorMessage(cause)}`;
      } finally {
        busy.value = false;
      }
    }
    return removed;
  }

  return { inventory, loading, busy, error, drafts, load, sync, reconcile, save, remove, deleteSensor };
});
