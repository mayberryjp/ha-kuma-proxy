<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import SensorRow from "@/components/feature/SensorRow.vue";
import IntegrationChips from "@/components/feature/IntegrationChips.vue";
import { useSensorsStore } from "@/stores/sensors";
import type { Sensor } from "@/types/domain";

interface SensorGroup {
  key: string;
  title: string;
  rows: Sensor[];
  configured: number;
  missing: number;
}

const store = useSensorsStore();
const route = useRoute();
const router = useRouter();
const { inventory, loading, busy, error } = storeToRefs(store);
const groupSearch = ref<string | null>("");
const search = ref<string | null>("");
const groupBy = computed<"device" | "integration" | "domain">({
  get: () => route.params.groupBy === "integration" || route.params.groupBy === "domain" ? route.params.groupBy : "device",
  set: value => { void router.push({ name: "group", params: { groupBy: value } }); },
});
const selection = computed(() => typeof route.params.groupKey === "string" && route.params.groupKey ? route.params.groupKey : null);
const monitoredOnly = ref(false);
const availability = ref<"all" | "missing" | "unavailable">("all");
const filtersOpen = ref(false);
const pages = ref<Record<string, number>>({});
const active = ref<{ entity: string; panel: "condition" | "details" | "delete" } | null>(null);
const sensors = computed(() => inventory.value?.items ?? []);
const configured = computed(() => sensors.value.filter(sensor => sensor.rule && !sensor.rule.deleting).length);
const missing = computed(() => sensors.value.filter(sensor => !sensor.present).length);
const syncIssues = computed(() => sensors.value.filter(sensor => sensor.rule?.status === "error").length);
const overviewStats = computed(() => [
  { label: "Sensors", description: "Total", value: sensors.value.length, color: "primary" },
  { label: "Monitors", description: "Configured", value: configured.value, color: "success" },
  { label: "Sensors", description: "Missing", value: missing.value, color: missing.value ? "warning" : "success" },
  { label: "Monitors", description: "Sync errors", value: syncIssues.value, color: syncIssues.value ? "error" : "success" },
]);
const groupIcon = computed(() => groupBy.value === "device" ? "mdi-devices" : groupBy.value === "integration" ? "mdi-puzzle-outline" : "mdi-shape-outline");
const filterCount = computed(() => Number(monitoredOnly.value) + Number(availability.value !== "all"));
const groupLabel = computed(() => groupBy.value === "device" ? "Devices" : groupBy.value === "integration" ? "Integrations" : "Domains");
function group(sensor: Sensor): { key: string; title: string } {
  if (groupBy.value === "device") return {
    key: sensor.details?.device_id ?? sensor.device ?? "__unassigned",
    title: sensor.device ?? "No device / registry unavailable",
  };
  const title = groupBy.value === "integration" ? sensor.integration ?? "Integration unknown" : sensor.entity_id.split(".")[0] ?? "Sensors";
  return { key: title, title };
}
function matches(sensor: Sensor, needle: string): boolean {
  return [sensor.name, sensor.entity_id, sensor.device, sensor.integration,
    sensor.details?.manufacturer, sensor.details?.model, sensor.details?.device_class,
    sensor.details?.original_name].some(field => field?.toLowerCase().includes(needle));
}
const allGroups = computed(() => {
  const result = new Map<string, SensorGroup>();
  for (const sensor of sensors.value) {
    const info = group(sensor);
    const existing = result.get(info.key) ?? { ...info, rows: [], configured: 0, missing: 0 };
    existing.rows.push(sensor);
    if (sensor.rule && !sensor.rule.deleting) existing.configured += 1;
    if (!sensor.present) existing.missing += 1;
    result.set(info.key, existing);
  }
  return [...result.values()].sort((a, b) => a.title.localeCompare(b.title));
});
const groups = computed(() => {
  const needle = (groupSearch.value ?? "").trim().toLowerCase();
  return needle ? allGroups.value.filter(item => item.title.toLowerCase().includes(needle) || item.rows.some(sensor => matches(sensor, needle))) : allGroups.value;
});
const selectedGroup = computed(() => allGroups.value.find(item => item.key === selection.value) ?? null);
const filteredSensors = computed(() => {
  const needle = (search.value ?? "").trim().toLowerCase();
  return (selectedGroup.value?.rows ?? []).filter(sensor =>
    (!monitoredOnly.value || !!sensor.rule) &&
    (availability.value !== "missing" || !sensor.present) &&
    (availability.value !== "unavailable" || ["unknown", "unavailable"].includes(sensor.state)) &&
    (!needle || matches(sensor, needle)));
});
const pageCount = computed(() => Math.max(1, Math.ceil(filteredSensors.value.length / 50)));
const page = computed({
  get: () => Math.min(selection.value !== null ? pages.value[selection.value] ?? 1 : 1, pageCount.value),
  set: (value: number) => { if (selection.value !== null) pages.value[selection.value] = value; },
});
const pagedSensors = computed(() => filteredSensors.value.slice((page.value - 1) * 50, page.value * 50));
watch(groupBy, () => {
  groupSearch.value = "";
  pages.value = {};
  active.value = null;
});
watch(selection, () => { search.value = ""; active.value = null; });
watch([search, monitoredOnly, availability], () => {
  if (selection.value !== null) pages.value[selection.value] = 1;
  active.value = null;
});
watch(allGroups, items => {
  if (inventory.value !== null && selection.value !== null && !items.some(item => item.key === selection.value)) {
    void router.replace({ name: "group", params: { groupBy: groupBy.value } });
  }
});
function integrations(items: Sensor[]): string[] {
  return [...new Set(items.flatMap(sensor => sensor.integration ? [sensor.integration] : []))].sort();
}
function deviceCount(items: Sensor[]): number {
  return new Set(items.flatMap(sensor => sensor.details?.device_id || sensor.device ? [sensor.details?.device_id ?? sensor.device] : [])).size;
}
function deviceDescription(items: Sensor[]): string {
  return [items[0]?.details?.manufacturer, items[0]?.details?.model].filter(Boolean).join(" ");
}
function activate(entity: string, panel: "condition" | "details" | "delete" | null): void {
  active.value = panel ? { entity, panel } : null;
}
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  void store.load();
  timer = setInterval(() => { void store.load(); }, 10000);
});
onUnmounted(() => { if (timer) clearInterval(timer); });
</script>

<template>
  <v-container
    fluid
    class="inventory-page pa-3 pa-sm-4 pa-lg-6 pb-0 pb-sm-0 pb-lg-0"
  >
    <h1
      v-if="!sensors.length"
      class="page-title"
    >
      Sensor monitors
    </h1>
    <v-alert
      v-if="error"
      type="error"
      variant="tonal"
      density="compact"
      class="mb-3"
      role="alert"
    >
      {{ error }}
    </v-alert>
    <v-alert
      v-if="inventory?.sync.error"
      type="error"
      variant="tonal"
      density="compact"
      class="mb-3"
      role="alert"
    >
      {{ inventory.sync.error }}. Showing saved inventory.
    </v-alert>
    <v-alert
      v-if="inventory?.sync.grouping_warning"
      type="warning"
      variant="tonal"
      density="compact"
      class="mb-3"
    >
      {{ inventory.sync.grouping_warning }}
    </v-alert>
    <v-progress-linear
      v-if="loading"
      indeterminate
      color="primary"
      aria-label="Loading sensors"
    />
    <v-card
      v-if="!loading && !sensors.length && !error"
      class="pa-6 text-center sensor-card"
    >
      <h2 class="text-h6">
        No sensors yet
      </h2>
      <p class="muted mt-2">
        Use Sync sensors to import your Home Assistant inventory.
      </p>
    </v-card>
    <v-row
      v-if="sensors.length"
      class="inventory-workspace"
    >
      <v-col
        cols="12"
        md="3"
        class="group-navigation-column"
      >
        <v-sheet
          rounded="lg"
          color="surface-card"
          class="group-navigation"
        >
          <div class="group-navigation-controls">
            <div class="group-navigation-heading">
              <h2>{{ groupLabel }}</h2><span class="muted">{{ groups.length }}</span>
            </div>
            <v-select
              v-model="groupBy"
              label="Group by"
              variant="outlined"
              :items="[{title:'Device',value:'device'},{title:'Integration',value:'integration'},{title:'Domain',value:'domain'}]"
              hide-details
              density="compact"
            />
            <v-text-field
              v-model="groupSearch"
              label="Search groups"
              placeholder="Find a group"
              variant="outlined"
              prepend-inner-icon="mdi-magnify"
              clearable
              hide-details
              density="compact"
            />
          </div>
          <nav
            class="group-list"
            aria-label="Sensor groups"
          >
            <ul>
              <li
                v-for="item in groups"
                :key="item.key"
              >
                <button
                  class="group-item"
                  :class="{ 'group-item-selected': selection === item.key }"
                  :aria-label="`Select ${item.title}`"
                  :aria-description="`${item.configured} of ${item.rows.length} entities configured${item.missing ? `; ${item.missing} missing in HA` : ''}`"
                  :aria-current="selection === item.key ? 'true' : undefined"
                  aria-controls="selected-group-panel"
                  @click="router.push({ name: 'group', params: { groupBy, groupKey: item.key } })"
                >
                  <span class="group-icon-container"><v-icon
                    :icon="groupIcon"
                    size="24"
                    :color="item.configured ? 'success' : 'info'"
                  /></span>
                  <span
                    class="group-item-title"
                    :title="item.title"
                  >{{ item.title }}</span>
                  <v-icon
                    v-if="item.missing"
                    icon="mdi-alert-circle-outline"
                    size="14"
                    color="warning"
                    class="group-missing-icon"
                    :title="`${item.missing} missing in HA`"
                  />
                  <span
                    class="group-item-count"
                    :class="item.configured ? 'text-success' : ''"
                    :title="`${item.configured} of ${item.rows.length} entities configured`"
                  >{{ item.configured }} / {{ item.rows.length }}</span>
                </button>
              </li>
            </ul>
            <p
              v-if="!groups.length"
              class="group-list-empty muted"
            >
              No groups match your search.
            </p>
          </nav>
        </v-sheet>
      </v-col>
      <v-col
        cols="12"
        md="9"
      >
        <section
          id="selected-group-panel"
          class="entity-pane"
          aria-label="Selected group entities"
        >
          <div
            v-if="!selectedGroup"
            class="inventory-overview"
          >
            <h1 class="page-title">
              Sensor monitors
            </h1>
            <v-row class="quickstats-background ma-0 rounded-lg mb-4">
              <v-col
                v-for="stat in overviewStats"
                :key="stat.description"
                cols="6"
                md
              >
                <v-card
                  variant="plain"
                  class="text-center pa-2 pa-sm-4 bg-transparent"
                >
                  <div class="stat-label mb-1">
                    {{ stat.label }}
                  </div>
                  <div class="stat-description mb-1">
                    {{ stat.description }}
                  </div>
                  <div
                    class="stat-value"
                    :class="`text-${stat.color}`"
                  >
                    {{ stat.value.toLocaleString() }}
                  </div>
                </v-card>
              </v-col>
            </v-row>
            <div class="group-selection-empty">
              <h2>Select {{ groupBy === "integration" ? "an integration" : groupBy === "domain" ? "a domain" : "a device" }}</h2>
              <p class="muted mt-2">
                Choose a group on the left to view its entities.
              </p>
            </div>
          </div>
          <div
            v-else
            class="selected-group-card"
          >
            <v-card class="sensor-card mb-4">
              <v-card-text>
                <header class="selected-group-heading">
                  <div class="selected-group-title">
                    <h2>{{ selectedGroup.title }}</h2>
                    <p
                      v-if="groupBy === 'device' && deviceDescription(selectedGroup.rows)"
                      class="group-context muted"
                    >
                      {{ deviceDescription(selectedGroup.rows) }}
                    </p>
                    <p
                      v-else-if="groupBy !== 'device'"
                      class="group-context muted"
                    >
                      {{ deviceCount(selectedGroup.rows) }} devices
                    </p>
                  </div>
                  <div class="selected-group-summary">
                    <div class="selected-group-stats">
                      <span :class="selectedGroup.configured ? 'text-success' : ''">{{ selectedGroup.configured }} / {{ selectedGroup.rows.length }} configured</span>
                      <span
                        v-if="selectedGroup.missing"
                        class="text-warning"
                      >{{ selectedGroup.missing }} missing</span>
                    </div>
                    <IntegrationChips :integrations="integrations(selectedGroup.rows)" />
                  </div>
                </header>
              </v-card-text>
            </v-card>
            <section class="entity-list">
              <h3 class="entity-section-heading mb-2">
                Entities<span class="muted">{{ selectedGroup.rows.length.toLocaleString() }} total</span>
              </h3>
              <div>
                <div class="entity-toolbar">
                  <v-text-field
                    v-model="search"
                    label="Search entities"
                    placeholder="Search this group"
                    variant="outlined"
                    prepend-inner-icon="mdi-magnify"
                    clearable
                    hide-details
                    density="compact"
                  />
                  <v-btn
                    variant="text"
                    size="small"
                    prepend-icon="mdi-filter-variant"
                    :aria-expanded="filtersOpen"
                    aria-controls="inventory-filters"
                    @click="filtersOpen = !filtersOpen"
                  >
                    Filters{{ filterCount ? ` (${filterCount})` : "" }}
                  </v-btn>
                </div>
                <div
                  v-if="filtersOpen"
                  id="inventory-filters"
                  class="inventory-filters"
                >
                  <v-select
                    v-model="availability"
                    label="Sensor availability"
                    variant="outlined"
                    :items="[{title:'All sensors',value:'all'},{title:'Missing in HA',value:'missing'},{title:'Unknown / unavailable',value:'unavailable'}]"
                    hide-details
                    density="compact"
                  />
                  <v-checkbox
                    v-model="monitoredOnly"
                    label="Configured only"
                    color="primary"
                    hide-details
                    density="compact"
                  />
                  <v-btn
                    size="small"
                    variant="text"
                    :disabled="busy"
                    @click="store.reconcile()"
                  >
                    Retry Kuma sync
                  </v-btn>
                </div>
                <p class="entity-results muted">
                  {{ filteredSensors.length ? `${(page - 1) * 50 + 1}–${Math.min(page * 50, filteredSensors.length)} of ${filteredSensors.length} entities` : "0 matching entities" }}
                </p>
                <div class="table-scroll entity-table-scroll">
                  <table
                    class="sensor-table compact-table inventory-sensors"
                    :aria-label="`Entities for ${selectedGroup.title}`"
                  >
                    <thead>
                      <tr>
                        <th scope="col">
                          Sensor
                        </th>
                        <th scope="col">
                          State
                        </th>
                        <th scope="col">
                          Healthy condition
                        </th>
                        <th
                          scope="col"
                          title="Configuration delivery, not live UP/DOWN"
                        >
                          Kuma
                        </th>
                        <th scope="col">
                          Last seen
                        </th>
                        <th scope="col">
                          <span class="sr-only">Details and cleanup</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <SensorRow
                        v-for="sensor in pagedSensors"
                        :key="sensor.entity_id"
                        :sensor="sensor"
                        :busy="busy"
                        :save="store.save"
                        :remove="store.remove"
                        :show-device="groupBy !== 'device'"
                        :panel="active?.entity === sensor.entity_id ? active.panel : null"
                        @activate="activate(sensor.entity_id, $event)"
                      />
                    </tbody>
                  </table>
                </div>
                <p
                  v-if="!filteredSensors.length"
                  class="pa-6 muted"
                >
                  No entities match your filters.
                </p>
                <v-pagination
                  v-if="pageCount > 1"
                  v-model="page"
                  :length="pageCount"
                  :total-visible="5"
                  density="compact"
                  :aria-label="`Pages for ${selectedGroup.title}`"
                />
              </div>
            </section>
          </div>
        </section>
      </v-col>
    </v-row>
  </v-container>
</template>
