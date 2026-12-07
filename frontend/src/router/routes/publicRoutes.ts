import type { RouteRecordRaw } from "vue-router";
const homeView = () => import("@/views/HomeView.vue");
export default [
  { path: "/", name: "home", component: homeView },
  { path: "/groups/:groupBy(device|integration|domain)/:groupKey?", name: "group", component: homeView },
] satisfies RouteRecordRaw[];
