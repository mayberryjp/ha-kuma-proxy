import { createRouter, createWebHistory } from "vue-router";
import publicRoutes from "@/router/routes/publicRoutes";
import errorRoutes from "@/router/routes/errorRoutes";

const router = createRouter({
  history: createWebHistory(),
  routes: [...publicRoutes, ...errorRoutes],
});
router.onError((error) => {
  console.error("Router navigation failed", error);
  if (router.currentRoute.value.name !== "error") void router.push({ name: "error" });
});
export default router;
