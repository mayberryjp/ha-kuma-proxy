<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useSensorsStore } from "@/stores/sensors";
import { stateLabel, stateOptions } from "@/services/states";
import type { Condition, Operator, Sensor } from "@/types/domain";

const props = defineProps<{ sensor: Sensor; busy: boolean }>();
const store = useSensorsStore();
const emit = defineEmits<{ save: [condition: Condition]; remove: []; dirty: [value: boolean] }>();
const kind = ref<Condition["kind"]>("numeric");
const operator = ref<Operator>(">");
const value = ref<string | null>("");
const interval = ref(60);
const availabilityCheck = ref(true);
const valueCheck = ref(true);
const customState = ref(false);
const options = computed(() => stateOptions(props.sensor));
const dirty = ref(false);
const confirming = ref(false);
const editingDisabled = computed(() => props.busy || !props.sensor.present || !!props.sensor.rule?.deleting);
const removeActivator = computed(() => `#${CSS.escape(`remove-${props.sensor.entity_id}`)}`);
function reset(): void {
  delete store.drafts[props.sensor.entity_id];
  kind.value = props.sensor.rule?.kind ?? props.sensor.kind;
  operator.value = props.sensor.rule?.operator ?? (kind.value === "numeric" ? ">" : "==");
  value.value = props.sensor.rule?.value ?? (["unknown", "unavailable"].includes(props.sensor.state) ? "" : props.sensor.state);
  interval.value = props.sensor.rule?.interval ?? 60;
  availabilityCheck.value = props.sensor.rule?.availability_check ?? true;
  valueCheck.value = props.sensor.rule?.value_check ?? true;
  customState.value = !options.value.includes(value.value ?? "");
  dirty.value = false;
  emit("dirty", false);
}
const draft = store.drafts[props.sensor.entity_id];
if (draft) {
  kind.value = draft.kind;
  operator.value = draft.operator;
  value.value = draft.value;
  interval.value = draft.interval;
  availabilityCheck.value = draft.availability_check ?? true;
  valueCheck.value = draft.value_check ?? true;
  customState.value = !options.value.includes(value.value ?? "");
  dirty.value = true;
} else {
  reset();
}
watch(() => props.sensor.rule, () => { if (!dirty.value) reset(); });
const operators = computed<Operator[]>(() => kind.value === "numeric" ? ["<", "<=", ">", ">=", "==", "!="] : ["==", "!="]);
const operatorLabels: Record<Operator, string> = {
  "<": "Below", "<=": "At most", ">": "Above", ">=": "At least", "==": "Equal to", "!=": "Not equal to",
};
function changed(): void {
  dirty.value = true;
  store.drafts[props.sensor.entity_id] = {
    kind: kind.value, operator: operator.value, value: value.value ?? "",
    interval: Number(interval.value),
    availability_check: availabilityCheck.value, value_check: valueCheck.value,
  };
  emit("dirty", true);
}
function changeKind(): void {
  operator.value = kind.value === "numeric" ? ">" : "==";
  changed();
}
function selectState(event: Event): void {
  const selected = (event.target as HTMLSelectElement).value;
  customState.value = selected === "";
  value.value = selected;
  changed();
}
const valid = computed(() => (availabilityCheck.value || valueCheck.value) &&
  (!valueCheck.value || (typeof value.value === "string" && value.value.length > 0 && value.value.length <= 255 &&
  (kind.value === "enum" ? !["unknown", "unavailable"].includes(value.value)
    : value.value.trim().length > 0 && Number.isFinite(Number(value.value)) && Math.abs(Number(value.value)) <= 1e100))) &&
  Number.isInteger(Number(interval.value)) && Number(interval.value) >= 20 && Number(interval.value) <= 86400);
function save(): void {
  if (valid.value && !editingDisabled.value) {
    emit("save", {
      kind: kind.value, operator: operator.value, value: valueCheck.value ? value.value ?? "" : "",
      interval: Number(interval.value), availability_check: availabilityCheck.value, value_check: valueCheck.value,
    });
  }
}
defineExpose({ reset });
</script>

<template>
  <form
    class="inline-condition"
    :aria-label="`Condition for ${sensor.name}`"
    @submit.prevent="save"
  >
    <p
      v-if="!sensor.present"
      class="check-help muted mb-4"
    >
      This sensor is missing from Home Assistant. You can remove its monitor,
      but cannot change its condition until it returns.
    </p>
    <fieldset :disabled="editingDisabled">
      <label class="check-toggle">
        <input
          v-model="availabilityCheck"
          type="checkbox"
          :aria-label="`Availability check for ${sensor.name}`"
          @change="changed"
        />
        Availability check (unknown / unavailable)
      </label>
      <label class="check-toggle">
        <input
          v-model="valueCheck"
          type="checkbox"
          :aria-label="`Value check for ${sensor.name}`"
          @change="changed"
        />
        Value check
      </label>
      <p class="check-help muted">
        {{ valueCheck ? "Healthy when available and the value matches." : "Healthy whenever the state is not unknown or unavailable." }}
      </p>
      <label v-if="valueCheck">
        Value type
        <select
          v-model="kind"
          :aria-label="`Value type for ${sensor.name}`"
          @change="changeKind"
        >
          <option value="numeric">
            Number
          </option>
          <option value="enum">
            State
          </option>
        </select>
      </label>
      <label v-if="valueCheck">
        Healthy comparison
        <select
          v-model="operator"
          :aria-label="`Healthy operator for ${sensor.name}`"
          @change="changed"
        >
          <option
            v-for="op in operators"
            :key="op"
            :value="op"
          >
            {{ operatorLabels[op] }} ({{ op }})
          </option>
        </select>
      </label>
      <label v-if="valueCheck">
        {{ kind === "numeric" ? "Threshold" : "Expected state" }}
        <span class="editor-value">
          <select
            v-if="kind === 'enum' && options.length"
            :value="customState ? '' : value"
            :aria-label="`Expected state for ${sensor.name}`"
            @change="selectState"
          >
            <option
              v-for="option in options"
              :key="option"
              :value="option"
            >
              {{ stateLabel(sensor, option) }}
            </option>
            <option value="">Custom state...</option>
          </select>
          <input
            v-if="kind === 'numeric' || !options.length || customState"
            v-model="value"
            :aria-label="`${kind === 'numeric' ? 'Threshold' : options.length ? 'Custom state' : 'Expected state'} for ${sensor.name}`"
            :inputmode="kind === 'numeric' ? 'decimal' : 'text'"
            placeholder="Healthy value"
            class="threshold-input"
            @input="changed"
          />
          <span v-if="sensor.unit && kind === 'numeric'">{{ sensor.unit }}</span>
        </span>
      </label>
      <label>
        Check every (seconds)
        <input
          v-model="interval"
          type="number"
          min="20"
          max="86400"
          :aria-label="`Check interval for ${sensor.name}`"
          class="interval-input"
          @input="changed"
        />
      </label>
    </fieldset>
    <div class="condition-actions">
      <v-btn
        type="submit"
        size="small"
        color="primary"
        variant="flat"
        :loading="busy"
        :disabled="editingDisabled || !valid || (!!sensor.rule && !dirty)"
        :aria-label="`Save ${sensor.name} condition`"
      >
        {{ busy ? "Saving" : sensor.rule ? "Save" : "Add monitor" }}
      </v-btn>
      <v-btn
        v-if="dirty"
        size="small"
        variant="outlined"
        :disabled="editingDisabled"
        :aria-label="`Reset ${sensor.name} condition`"
        @click="reset"
      >
        Reset
      </v-btn>
      <v-btn
        v-if="sensor.rule"
        :id="`remove-${sensor.entity_id}`"
        icon="mdi-delete-outline"
        size="x-small"
        color="error"
        variant="text"
        :disabled="busy || !!sensor.rule?.deleting"
        :aria-label="`Remove ${sensor.name} condition`"
      />
    </div>
    <span
      v-if="dirty && !valid"
      class="text-caption text-error"
    >Enable at least one check. Value checks need a finite number or valid state; interval must be 20–86400s.</span>
  </form>
  <v-dialog
    v-model="confirming"
    :activator="removeActivator"
    :persistent="busy"
    max-width="440"
    :aria-labelledby="`remove-title-${sensor.entity_id}`"
  >
    <v-card class="sensor-dialog">
      <v-card-title :id="`remove-title-${sensor.entity_id}`">
        Remove {{ sensor.name }} monitor?
      </v-card-title>
      <v-card-text>
        This removes the managed Kuma monitor only. The HA entity stays in Home Assistant.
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
          @click="confirming = false"
        >
          Cancel
        </v-btn>
        <v-btn
          color="error"
          variant="flat"
          :loading="busy"
          :disabled="busy"
          :aria-label="`Confirm remove ${sensor.name}`"
          @click="emit('remove')"
        >
          Remove monitor
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
