import api from "@/services/api";
import type { Condition, Dashboard, InventoryQuery } from "@/types/domain";

export async function listSensors(query: InventoryQuery, signal?: AbortSignal): Promise<Dashboard> {
  return (await api.get<Dashboard>("/dashboard", { params: query, signal })).data;
}
export async function syncSensors(query: InventoryQuery): Promise<Dashboard> {
  return (await api.post<Dashboard>("/sync", {}, { params: { ...query, view: "dashboard" } })).data;
}
export async function reconcileMonitors(query: InventoryQuery): Promise<Dashboard> {
  return (await api.post<Dashboard>("/reconcile", {}, { params: { ...query, view: "dashboard" } })).data;
}
export async function saveCondition(entityId: string, condition: Condition, query: InventoryQuery): Promise<Dashboard> {
  return (await api.put<Dashboard>(`/sensors/${encodeURIComponent(entityId)}/rule`, condition, {
    params: { ...query, view: "dashboard" },
  })).data;
}
export async function removeCondition(entityId: string, query: InventoryQuery): Promise<Dashboard> {
  return (await api.delete<Dashboard>(`/sensors/${encodeURIComponent(entityId)}/rule`, {
    data: {}, params: { ...query, view: "dashboard" },
  })).data;
}

export async function clearLocalCondition(entityId: string, query: InventoryQuery): Promise<Dashboard> {
  return (await api.delete<Dashboard>(`/sensors/${encodeURIComponent(entityId)}/rule/local`, {
    data: { confirmation: entityId }, params: { ...query, view: "dashboard" },
  })).data;
}

export async function deleteSensor(entityId: string, confirmation: string, query: InventoryQuery): Promise<Dashboard> {
  return (await api.delete<Dashboard>(`/sensors/${encodeURIComponent(entityId)}`, {
    data: { confirmation }, params: { ...query, view: "dashboard" },
  })).data;
}
