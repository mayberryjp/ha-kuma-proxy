import type { RouteRecordRaw } from "vue-router";
export default [
  { path: "/error", name: "error", component: () => import("@/views/ErrorView.vue") },
  { path: "/:pathMatch(.*)*", redirect: "/error" },
] satisfies RouteRecordRaw[];
