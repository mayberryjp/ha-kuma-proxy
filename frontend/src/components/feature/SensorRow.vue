<script setup lang="ts">
import { computed, ref } from "vue";
import ConditionEditor from "@/components/feature/ConditionEditor.vue";
import { useSensorsStore } from "@/stores/sensors";
import { stateLabel, stateOptions } from "@/services/states";
import { sensorIcon } from "@/services/icons";
import { formatTimestamp } from "@/services/dates";
import type { Condition, Sensor } from "@/types/domain";

const props = defineProps<{
  sensor: Sensor; busy: boolean; showDevice: boolean; panel: "condition" | "details" | "delete" | null;
  save: (entity: string, condition: Condition) => Promise<boolean>;
  remove: (entity: string) => Promise<boolean>;
}>();
const emit = defineEmits<{ activate: [panel: "condition" | "details" | "delete" | null] }>();
const store = useSensorsStore();
const editor = ref<InstanceType<typeof ConditionEditor> | null>(null);
const clearLocalOpen = ref(false);
const conditionActivator = computed(() => `#${CSS.escape(`condition-${props.sensor.entity_id}`)}`);
const deleteActivator = computed(() => `#${CSS.escape(`delete-${props.sensor.entity_id}`)}`);
const clearLocalActivator = computed(() => `#${CSS.escape(`clear-local-${props.sensor.entity_id}`)}`);
const statusColor = computed(() => props.sensor.rule?.status === "synced" ? "success" : props.sensor.rule?.status === "error" ? "error" : "warning");
const healthyCondition = computed(() => {
  const rule = props.sensor.rule;
  if (!rule) return "";
  if (rule.value_check === false) return "Available";
  const value = rule.kind === "enum" ? stateLabel(props.sensor, rule.value) : rule.value;
  const unit = rule.kind === "numeric" && props.sensor.unit ? ` ${props.sensor.unit}` : "";
  return `${rule.operator} ${value}${unit}`;
});
async function saveRule(condition: Condition): Promise<void> {
  if (await props.save(props.sensor.entity_id, condition)) {
    editor.value?.reset();
    emit("activate", null);
  }
}
async function removeRule(): Promise<void> {
  if (await props.remove(props.sensor.entity_id)) {
    editor.value?.reset();
    emit("activate", null);
  }
}
function date(value?: string | null): string {
  return value ? formatTimestamp(value) : "Not supplied by HA";
}
function toggle(panel: "condition" | "details" | "delete"): void {
  emit("activate", props.panel === panel ? null : panel);
}
function updateDialog(panel: "condition" | "delete", open: boolean): void {
  if (!props.busy) emit("activate", open ? panel : null);
}
async function deleteEntity(): Promise<void> {
  if (await store.deleteSensor(props.sensor.entity_id, props.sensor.entity_id)) emit("activate", null);
}
async function clearLocalRule(): Promise<void> {
  if (await store.clearLocalRule(props.sensor.entity_id)) {
    clearLocalOpen.value = false;
    emit("activate", null);
  }
}
</script>

<template>
  <tr
    class="sensor-row"
    :class="{ 'sensor-row-active': panel }"
    :data-entity="sensor.entity_id"
  >
    <td>
      <div
        class="sensor-identity"
        :title="showDevice && sensor.device ? `${sensor.device} / ${sensor.name}` : sensor.name"
      >
        <v-icon
          :icon="sensorIcon(sensor)"
          size="18"
          class="sensor-type-icon"
        />
        <span
          v-if="showDevice && sensor.device"
          class="muted"
        >{{ sensor.device }} / </span>{{ sensor.name }}
      </div>
      <div
        class="sensor-id muted"
        :title="sensor.entity_id"
      >
        {{ sensor.entity_id }}
      </div>
    </td>
    <td
      class="last-seen-column"
      data-label="Last seen"
      :title="sensor.last_seen ? `Last successful discovery: ${date(sensor.last_seen)}; not the last value change` : 'Never observed in HA states'"
    >
      <time
        v-if="sensor.last_seen"
        :datetime="sensor.last_seen"
      >{{ date(sensor.last_seen) }}</time>
      <span
        v-else
        class="muted"
      >Never observed</span>
    </td>
    <td data-label="State">
      <div
        class="state-reading"
        :title="[stateLabel(sensor, sensor.state), sensor.unit].filter(Boolean).join(' ')"
      >
        <span
          class="state-value"
          :class="!sensor.present || ['unknown', 'unavailable'].includes(sensor.state) ? 'text-warning' : 'text-primary'"
        >{{ stateLabel(sensor, sensor.state) }}</span>
        <span
          v-if="sensor.unit"
          class="muted ml-1"
        >{{ sensor.unit }}</span>
      </div>
      <div
        v-if="!sensor.present"
        class="text-caption text-warning"
      >
        Missing in HA
      </div>
    </td>
    <td data-label="Healthy condition">
      <v-btn
        :id="`condition-${sensor.entity_id}`"
        :class="sensor.rule ? 'condition-link' : ''"
        :variant="sensor.rule ? 'text' : 'flat'"
        size="small"
        color="primary"
        :title="sensor.rule ? `${healthyCondition} · ${sensor.rule.interval}s` : undefined"
        :disabled="busy || (!sensor.present && !sensor.rule) || !!sensor.rule?.deleting"
        :aria-label="`${sensor.rule ? 'Edit' : 'Configure'} ${sensor.name} condition`"
        :aria-expanded="panel === 'condition'"
        aria-haspopup="dialog"
      >
        <template v-if="sensor.rule">
          {{ healthyCondition }}
          <span class="condition-interval muted"> · {{ sensor.rule.interval }}s</span>
        </template>
        <template v-else>
          {{ store.drafts[sensor.entity_id] ? "Resume draft" : "Configure" }}
        </template>
      </v-btn>
    </td>
    <td data-label="Kuma">
      <span
        v-if="sensor.rule"
        class="monitor-status"
        :class="`text-${statusColor}`"
        title="Configuration delivery, not a live Kuma heartbeat"
      >
        <span class="status-dot"></span>{{ sensor.rule.deleting ? "Removing" : sensor.rule.status === "synced" ? "Synced" : sensor.rule.status === "error" ? "Sync failed" : "Pending" }}
      </span>
      <span
        v-else
        class="muted"
      >Not monitored</span>
      <div
        v-if="sensor.rule?.error"
        class="rule-error text-error"
        :title="sensor.rule.error"
      >
        {{ sensor.rule.error }}
      </div>
    </td>
    <td class="row-actions">
      <div class="row-action-buttons">
        <v-btn
          :icon="panel === 'details' ? 'mdi-chevron-up' : 'mdi-chevron-down'"
          size="x-small"
          variant="text"
          :aria-label="`Details for ${sensor.name}`"
          :aria-expanded="panel === 'details'"
          :disabled="busy"
          @click="toggle('details')"
        />
        <v-btn
          :id="`delete-${sensor.entity_id}`"
          icon="mdi-delete-outline"
          color="error"
          size="x-small"
          variant="text"
          class="delete-action"
          :disabled="busy"
          :aria-label="`Delete ${sensor.name} from HA`"
          aria-haspopup="dialog"
        />
      </div>
    </td>
  </tr>
  <v-dialog
    :model-value="panel === 'condition'"
    :activator="conditionActivator"
    :persistent="busy"
    max-width="640"
    :aria-labelledby="`condition-title-${sensor.entity_id}`"
    @update:model-value="updateDialog('condition', $event)"
  >
    <v-card class="condition-dialog sensor-dialog">
      <v-card-title :id="`condition-title-${sensor.entity_id}`">
        {{ sensor.rule ? "Edit" : "Configure" }} {{ sensor.name }}
      </v-card-title>
      <v-card-text>
        <p class="muted dialog-entity">
          {{ sensor.entity_id }}
        </p>
        <p class="mb-5">
          Choose availability monitoring, a healthy value condition, or both.
        </p>
        <v-alert
          v-if="store.error"
          type="error"
          variant="tonal"
          density="compact"
          class="mb-4"
          role="alert"
        >
          {{ store.error }}
        </v-alert>
        <ConditionEditor
          v-if="panel === 'condition'"
          ref="editor"
          :sensor="sensor"
          :busy="busy"
          @save="saveRule"
          @remove="removeRule"
        />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn
          size="small"
          variant="outlined"
          :disabled="busy"
          :aria-label="`Close ${sensor.name} editor`"
          @click="emit('activate', null)"
        >
          Close
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  <v-dialog
    :model-value="panel === 'delete'"
    :activator="deleteActivator"
    :persistent="busy"
    max-width="480"
    :aria-labelledby="`delete-title-${sensor.entity_id}`"
    @update:model-value="updateDialog('delete', $event)"
  >
    <v-card class="sensor-dialog">
      <v-card-title :id="`delete-title-${sensor.entity_id}`">
        Delete {{ sensor.name }}?
      </v-card-title>
      <v-card-text>
        <p class="muted dialog-entity">
          {{ sensor.entity_id }}
        </p>
        <p>This removes the entity from Home Assistant and its managed Kuma monitor.</p>
        <p class="text-caption muted mt-3">
          Automations and dashboards may be affected. Active integrations may recreate the entity; recorder history is not deleted.
        </p>
        <v-alert
          v-if="store.error"
          type="error"
          variant="tonal"
          density="compact"
          class="mt-4"
          role="alert"
        >
          {{ store.error }}
        </v-alert>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn
          variant="outlined"
          :disabled="busy"
          :aria-label="`Cancel deleting ${sensor.name}`"
          @click="emit('activate', null)"
        >
          Cancel
        </v-btn>
        <v-btn
          color="error"
          variant="flat"
          :loading="busy"
          :disabled="busy"
          :aria-label="`Permanently delete ${sensor.name} from HA`"
          @click="deleteEntity"
        >
          Delete
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  <v-dialog
    v-model="clearLocalOpen"
    :activator="panel === 'details' && sensor.rule ? clearLocalActivator : undefined"
    :persistent="busy"
    max-width="560"
    :aria-labelledby="`clear-local-title-${sensor.entity_id}`"
  >
    <v-card class="sensor-dialog">
      <v-card-title :id="`clear-local-title-${sensor.entity_id}`">
        Clear local configuration for {{ sensor.name }}?
      </v-card-title>
      <v-card-text>
        <p class="muted dialog-entity">
          {{ sensor.entity_id }}
        </p>
        <p>This permanently deletes the saved condition, monitor link, and pending or failed sync state from this app's database only. The HA sensor stays.</p>
        <v-alert
          type="warning"
          variant="tonal"
          density="compact"
          class="mt-4"
        >
          No requests will be sent to Home Assistant or Uptime Kuma. Any existing Kuma monitor is left untouched. Delete it manually in Kuma before reconfiguring to avoid duplicate monitors.
        </v-alert>
        <v-alert
          v-if="store.error"
          type="error"
          variant="tonal"
          density="compact"
          class="mt-4"
          role="alert"
        >
          {{ store.error }}
        </v-alert>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn
          variant="outlined"
          :disabled="busy"
          :aria-label="`Cancel clearing local configuration for ${sensor.name}`"
          @click="clearLocalOpen = false"
        >
          Cancel
        </v-btn>
        <v-btn
          color="error"
          variant="flat"
          :loading="busy"
          :disabled="busy"
          :aria-label="`Confirm clearing local configuration for ${sensor.name}`"
          @click="clearLocalRule"
        >
          Clear local configuration
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  <tr
    v-if="panel === 'details'"
    class="sensor-details"
  >
    <td colspan="6">
      <div class="details-heading">
        <strong>{{ sensor.name }}</strong><v-btn
          size="x-small"
          variant="outlined"
          :aria-label="`Close ${sensor.name} details`"
          @click="emit('activate', null)"
        >
          Close
        </v-btn>
      </div>
      <dl class="details-grid">
        <div><dt>Entity ID</dt><dd>{{ sensor.entity_id }}</dd></div>
        <div><dt>Device / integration</dt><dd>{{ sensor.device ?? "No device" }} / {{ sensor.integration ?? "Not supplied" }}</dd></div>
        <div><dt>Manufacturer / model</dt><dd>{{ sensor.details?.manufacturer ?? "Not supplied" }} / {{ sensor.details?.model ?? "Not supplied" }}</dd></div>
        <div><dt>Original name</dt><dd>{{ sensor.details?.original_name ?? sensor.name }}</dd></div>
        <div><dt>Device class / state class</dt><dd>{{ sensor.details?.device_class ?? "Not supplied" }} / {{ sensor.details?.state_class ?? "Not supplied" }}</dd></div>
        <div><dt>Category / area ID</dt><dd>{{ sensor.details?.entity_category ?? "Not supplied" }} / {{ sensor.details?.area_id ?? "Not assigned" }}</dd></div>
        <div><dt>Last state change</dt><dd>{{ date(sensor.details?.last_changed) }}</dd></div>
        <div><dt>Last HA update / discovery</dt><dd>{{ date(sensor.details?.last_updated) }} / {{ date(sensor.last_seen) }}</dd></div>
        <div><dt>Known enum states</dt><dd>{{ stateOptions(sensor).map(state => stateLabel(sensor, state)).join(", ") || "None reported" }}</dd></div>
        <div><dt>Kuma configuration</dt><dd>{{ sensor.rule ? `${sensor.rule.status} · monitor #${sensor.rule.monitor_id ?? 'pending'}` : "No monitor created" }}</dd></div>
      </dl>
      <pre
        v-if="sensor.rule"
        class="query-preview"
      >GET {{ sensor.rule.url }}
Authorization: configured server-side (hidden)
JSONata: {{ sensor.rule.query }}
Compare result == true · every {{ sensor.rule.interval }} seconds</pre>
      <div
        v-if="sensor.rule"
        class="my-4"
      >
        <p class="muted mb-2">
          Stuck Kuma sync? Recovery override affects this app's database only.
        </p>
        <v-btn
          :id="`clear-local-${sensor.entity_id}`"
          color="error"
          variant="outlined"
          size="small"
          prepend-icon="mdi-database-remove-outline"
          :disabled="busy"
          :aria-label="`Clear local monitor configuration for ${sensor.name}`"
          aria-haspopup="dialog"
        >
          Clear local monitor configuration
        </v-btn>
      </div>
      <div class="details-footer">
        <span class="muted">Synced means configuration delivered, not live UP/DOWN.</span>
      </div>
    </td>
  </tr>
</template>
