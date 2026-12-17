<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import { useDisplay } from "vuetify";
import SensorRow from "@/components/feature/SensorRow.vue";
import { useSensorsStore } from "@/stores/sensors";
import type { InventoryQuery } from "@/types/domain";

const store = useSensorsStore();
const route = useRoute();
const router = useRouter();
const { smAndDown } = useDisplay();
const groupsExpanded = ref(true);
const configuredExpanded = ref(false);
const { inventory, loadedQuery, loading, busy, error } = storeToRefs(store);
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
const configured = computed(() => inventory.value?.overview.configured ?? 0);
const missing = computed(() => inventory.value?.overview.missing ?? 0);
const syncIssues = computed(() => inventory.value?.overview.errors ?? 0);
const overviewStats = computed(() => [
  { label: "Sensors", description: "Total", value: inventory.value?.total ?? 0, color: "primary" },
  { label: "Monitors", description: "Configured", value: configured.value, color: "success" },
  { label: "Sensors", description: "Missing", value: missing.value, color: missing.value ? "warning" : "success" },
  { label: "Monitors", description: "Sync errors", value: syncIssues.value, color: syncIssues.value ? "error" : "success" },
]);
const filterCount = computed(() => Number(selection.value !== null && monitoredOnly.value) + Number(availability.value !== "all"));
const groupLabel = computed(() => groupBy.value === "device" ? "Devices" : groupBy.value === "integration" ? "Integrations" : "Domains");
const groups = computed(() => inventory.value?.groups ?? []);
const selectedGroup = computed(() => loadedQuery.value?.group_by === groupBy.value &&
  inventory.value?.selected_group?.key === selection.value ? inventory.value.selected_group : null);
const matched = computed(() => inventory.value?.matched ?? 0);
const showEntityList = computed(() => selectedGroup.value !== null ||
  (selection.value === null && (configured.value > 0 || matched.value > 0 ||
    !!search.value?.trim() || availability.value !== "all")));
const pageCount = computed(() => Math.max(1, Math.ceil(matched.value / 50)));
const page = computed({
  get: () => pages.value[selection.value ?? ""] ?? 1,
  set: (value: number) => { pages.value[selection.value ?? ""] = value; },
});
const pagedSensors = computed(() => selectedGroup.value ||
  (selection.value === null && loadedQuery.value?.group_key === undefined && loadedQuery.value?.monitored_only)
  ? inventory.value?.items ?? [] : []);
watch(groupBy, () => {
  groupSearch.value = "";
  pages.value = {};
  active.value = null;
});
watch(selection, () => { search.value = ""; active.value = null; });
watch([search, monitoredOnly, availability], () => {
  pages.value[selection.value ?? ""] = 1;
  active.value = null;
});
watch(page, () => { active.value = null; });
const requestQuery = computed<InventoryQuery>(() => ({
  group_by: groupBy.value, group_key: selection.value ?? undefined,
  group_search: (groupSearch.value ?? "").trim(), search: (search.value ?? "").trim(),
  monitored_only: selection.value === null || monitoredOnly.value, availability: availability.value, page: page.value, limit: 50,
}));
watch(inventory, result => {
  if (!result || JSON.stringify(loadedQuery.value) !== JSON.stringify(requestQuery.value)) return;
  if (selection.value !== null && result.selected_group === null) {
    void router.replace({ name: "group", params: { groupBy: groupBy.value } });
  } else if (page.value !== result.page) {
    pages.value[selection.value ?? ""] = result.page;
  }
});
let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch(requestQuery, query => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { void store.load(query); }, 200);
}, { immediate: true });
function activate(entity: string, panel: "condition" | "details" | "delete" | null): void {
  active.value = panel ? { entity, panel } : null;
}
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => { void store.load(); }, 60000);
});
onUnmounted(() => {
  if (timer) clearInterval(timer);
  if (searchTimer) clearTimeout(searchTimer);
});
</script>

<template>
  <v-container
    fluid
    class="inventory-page pa-3 pa-sm-4 pa-lg-6 pb-0 pb-sm-0 pb-lg-0"
  >
    <h1
      v-if="!inventory?.total"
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
      v-if="!loading && inventory?.total === 0 && !error"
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
      v-if="inventory?.total"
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
          <div class="group-navigation-heading">
            <h2>
              <button
                v-if="smAndDown"
                type="button"
                class="mobile-section-toggle"
                :aria-expanded="groupsExpanded"
                aria-controls="group-navigation-controls sensor-group-list"
                @click="groupsExpanded = !groupsExpanded"
              >
                {{ groupLabel }}: <span class="text-warning">({{ groups.length }})</span>
                <v-icon
                  :icon="groupsExpanded ? 'mdi-chevron-up' : 'mdi-chevron-down'"
                  size="20"
                />
              </button>
              <template v-else>
                {{ groupLabel }}: <span class="text-warning">({{ groups.length }})</span>
              </template>
            </h2>
          </div>
          <div
            v-show="!smAndDown || groupsExpanded"
            id="group-navigation-controls"
            class="group-navigation-controls"
          >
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
            v-show="!smAndDown || groupsExpanded"
            id="sensor-group-list"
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
                  :aria-description="`${item.configured} of ${item.total} entities configured${item.missing ? `; ${item.missing} missing in HA` : ''}`"
                  :aria-current="selection === item.key ? 'true' : undefined"
                  aria-controls="selected-group-panel"
                  @click="router.push({ name: 'group', params: { groupBy, groupKey: item.key } })"
                >
                  <span
                    class="group-item-title"
                    :title="item.title"
                  >{{ item.title }}</span>
                  <span
                    v-if="groupBy === 'device' && item.description"
                    class="group-item-description muted"
                    :title="item.description"
                  >{{ item.description }}</span>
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
                    :title="`${item.configured} of ${item.total} entities configured`"
                  >{{ item.configured }} / {{ item.total }}</span>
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
            <v-row class="quickstats-background d-none d-md-flex ma-0 rounded-lg mb-4">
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
            <div
              v-if="!showEntityList"
              class="group-selection-empty"
            >
              <p class="muted mb-2">
                No configured sensors
              </p>
              <h2>Select {{ groupBy === "integration" ? "an integration" : groupBy === "domain" ? "a domain" : "a device" }}</h2>
              <p class="muted mt-2">
                {{ smAndDown ? `Expand ${groupLabel.toLowerCase()} and choose a group to view its entities.` : "Choose a group on the left to view its entities." }}
              </p>
            </div>
          </div>
          <div
            v-if="showEntityList"
            class="selected-group-card"
          >
            <v-card
              v-if="selectedGroup"
              class="sensor-card mb-4"
            >
              <v-card-text>
                <header class="selected-group-heading">
                  <div class="selected-group-title">
                    <h2>{{ selectedGroup.title }}</h2>
                    <p
                      v-if="groupBy === 'device' && selectedGroup.description"
                      class="group-context muted"
                    >
                      {{ selectedGroup.description }}
                    </p>
                    <p
                      v-else-if="groupBy !== 'device'"
                      class="group-context muted"
                    >
                      {{ selectedGroup.devices }} devices
                    </p>
                  </div>
                </header>
              </v-card-text>
            </v-card>
            <section class="entity-list">
              <h3 class="entity-section-heading mb-2">
                <button
                  v-if="smAndDown && !selectedGroup"
                  type="button"
                  class="mobile-section-toggle"
                  :aria-expanded="configuredExpanded"
                  aria-controls="entity-list-content"
                  @click="configuredExpanded = !configuredExpanded"
                >
                  Configured sensors
                  <v-icon
                    :icon="configuredExpanded ? 'mdi-chevron-up' : 'mdi-chevron-down'"
                    size="20"
                  />
                </button>
                <template v-else>
                  {{ selectedGroup ? "Entities" : "Configured sensors" }}
                </template>
              </h3>
              <div
                v-show="!smAndDown || selectedGroup !== null || configuredExpanded"
                id="entity-list-content"
              >
                <div class="entity-toolbar">
                  <v-text-field
                    v-model="search"
                    label="Search entities"
                    :placeholder="selectedGroup ? 'Search this group' : 'Search configured sensors'"
                    variant="outlined"
                    prepend-inner-icon="mdi-magnify"
                    clearable
                    hide-details
                    density="compact"
                  />
                  <v-btn
                    variant="outlined"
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
                    v-if="selection !== null"
                    v-model="monitoredOnly"
                    label="Configured only"
                    color="primary"
                    hide-details
                    density="compact"
                  />
                  <v-btn
                    size="small"
                    variant="outlined"
                    :disabled="busy"
                    @click="store.reconcile()"
                  >
                    Retry Kuma sync
                  </v-btn>
                </div>
                <p
                  v-if="matched > 0 && (pageCount > 1 || (selectedGroup ? matched !== selectedGroup.total : !!search?.trim() || availability !== 'all'))"
                  class="entity-results muted"
                >
                  {{ pageCount > 1 ? `${(page - 1) * 50 + 1}–${Math.min(page * 50, matched)} of ${matched} entities` : `${matched} matching ${matched === 1 ? "entity" : "entities"}` }}
                </p>
                <div class="table-scroll entity-table-scroll">
                  <table
                    class="sensor-table compact-table inventory-sensors"
                    :aria-label="selectedGroup ? `Entities for ${selectedGroup.title}` : 'Configured sensors'"
                  >
                    <thead>
                      <tr>
                        <th scope="col">
                          Sensor
                        </th>
                        <th scope="col">
                          Last seen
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
                        :show-device="selection === null || groupBy !== 'device'"
                        :panel="active?.entity === sensor.entity_id ? active.panel : null"
                        @activate="activate(sensor.entity_id, $event)"
                      />
                    </tbody>
                  </table>
                </div>
                <p
                  v-if="!matched"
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
                  :aria-label="selectedGroup ? `Pages for ${selectedGroup.title}` : 'Pages for configured sensors'"
                />
              </div>
            </section>
          </div>
        </section>
      </v-col>
    </v-row>
  </v-container>
</template>
