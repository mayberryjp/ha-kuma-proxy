<script setup lang="ts">
defineProps<{ integrations: string[] }>();
function color(name: string): string {
  if (["mqtt", "esphome"].includes(name)) return "primary";
  if (["zha", "deconz", "zwave_js"].includes(name)) return "secondary";
  if (["template", "rest", "command_line"].includes(name)) return "warning";
  return "secondary";
}
</script>

<template>
  <div class="integration-chips">
    <v-chip
      v-for="name in integrations"
      :key="name"
      :color="color(name)"
      size="small"
      variant="tonal"
    >
      {{ name }}
    </v-chip>
    <span
      v-if="!integrations.length"
      class="text-caption muted"
    >Unknown</span>
  </div>
</template>
