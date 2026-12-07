<script setup lang="ts">
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { useDisplay, useTheme } from "vuetify";
import { useSensorsStore } from "@/stores/sensors";

const theme = useTheme();
const { smAndDown } = useDisplay();
const store = useSensorsStore();
const { inventory, busy } = storeToRefs(store);
const dark = computed(() => theme.global.current.value.dark);
try {
  if (localStorage.getItem("sensor-theme") === "sensorLight") theme.change("sensorLight");
} catch (error) {
  console.warn("Could not read the saved theme preference", error);
}
function toggleTheme(): void {
  const name = dark.value ? "sensorLight" : "sensorDark";
  theme.change(name);
  try {
    localStorage.setItem("sensor-theme", name);
  } catch (error) {
    console.warn("Theme changed for this visit; could not save preference", error);
  }
}
</script>

<template>
  <v-app>
    <v-app-bar
      color="header"
      flat
      height="64"
      class="app-header"
    >
      <div class="app-brand">
        <v-icon
          icon="mdi-home-assistant"
          size="48"
          color="brand"
        />
        <span>Sensor Bridge</span>
      </div>
      <v-spacer />
      <span
        v-if="inventory?.sync.last_success && !smAndDown"
        class="sync-time muted mr-4"
        :title="new Date(inventory.sync.last_success).toLocaleString()"
      >Synced {{ new Date(inventory.sync.last_success).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }}</span>
      <v-btn
        v-if="smAndDown"
        icon="mdi-sync"
        aria-label="Sync sensors"
        :loading="busy"
        :color="dark ? 'primary' : undefined"
        @click="store.sync()"
      />
      <v-btn
        v-else
        prepend-icon="mdi-sync"
        class="nav-btn mr-3"
        variant="text"
        :color="dark ? 'primary' : undefined"
        :loading="busy"
        @click="store.sync()"
      >
        Sync sensors
      </v-btn>
      <v-btn
        :icon="dark ? 'mdi-white-balance-sunny' : 'mdi-weather-night'"
        :aria-label="dark ? 'Switch to light theme' : 'Switch to dark theme'"
        class="mr-3"
        @click="toggleTheme"
      />
    </v-app-bar>
    <v-main>
      <router-view />
    </v-main>
  </v-app>
</template>
