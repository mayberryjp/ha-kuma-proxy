import api from "@/services/api";
import type { Condition, Inventory } from "@/types/domain";

export async function listSensors(): Promise<Inventory> {
  return (await api.get<Inventory>("/sensors")).data;
}
export async function syncSensors(): Promise<Inventory> {
  return (await api.post<Inventory>("/sync", {})).data;
}
export async function reconcileMonitors(): Promise<Inventory> {
  return (await api.post<Inventory>("/reconcile", {})).data;
}
export async function saveCondition(entityId: string, condition: Condition): Promise<Inventory> {
  return (await api.put<Inventory>(`/sensors/${encodeURIComponent(entityId)}/rule`, condition)).data;
}
export async function removeCondition(entityId: string): Promise<Inventory> {
  return (await api.delete<Inventory>(`/sensors/${encodeURIComponent(entityId)}/rule`)).data;
}

export async function deleteSensor(entityId: string, confirmation: string): Promise<Inventory> {
  return (await api.delete<Inventory>(`/sensors/${encodeURIComponent(entityId)}`, {
    data: { confirmation },
  })).data;
}
