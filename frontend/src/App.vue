<script setup lang="ts">
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { useDisplay, useTheme } from "vuetify";
import { useSensorsStore } from "@/stores/sensors";
import { formatTimestamp } from "@/services/dates";

const theme = useTheme();
const { smAndDown } = useDisplay();
const store = useSensorsStore();
const { inventory, busy } = storeToRefs(store);
function syncSensors(): void {
  void store.sync();
}
const syncedAt = computed(() => {
  if (!inventory.value?.sync.last_success) return "";
  return formatTimestamp(inventory.value.sync.last_success);
});
try {
  if (localStorage.getItem("sensor-theme") === "sensorLight") theme.change("sensorLight");
} catch (error) {
  console.warn("Could not read the saved theme preference", error);
}
</script>

<template>
  <v-app>
    <v-app-bar
      color="header"
      flat
      :height="smAndDown ? 120 : 64"
      class="app-header"
    >
      <div class="app-navigation">
        <router-link
          to="/"
          class="app-brand"
          aria-label="HA+UK SIDECAR"
        >
          <img
            :src="'/favicon.svg'"
            alt=""
            width="36"
            height="36"
            class="brand-logo"
          />
          <span class="brand-title">
            HA+UK <span class="brand-suffix">SIDECAR</span>
          </span>
        </router-link>
        <nav
          class="header-actions"
          aria-label="Main navigation"
        >
          <v-btn
            href="https://github.com/mayberryjp/ha-kuma-proxy/issues"
            target="_blank"
            rel="noopener noreferrer"
            prepend-icon="mdi-github"
            class="nav-btn"
            variant="text"
            color="on-header"
          >
            Requests &amp; Roadmap
          </v-btn>
          <time
            v-if="inventory?.sync.last_success"
            class="sync-time muted"
            :datetime="inventory.sync.last_success"
          >Synced {{ syncedAt }}</time>
          <v-btn
            prepend-icon="mdi-sync"
            variant="flat"
            color="primary"
            class="sync-button"
            :loading="busy"
            @click="syncSensors"
          >
            Sync sensors
          </v-btn>
        </nav>
      </div>
    </v-app-bar>
    <v-main>
      <router-view />
    </v-main>
  </v-app>
</template>
