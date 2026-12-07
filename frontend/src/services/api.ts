import axios from "axios";

const api = axios.create({
  baseURL: "/api",
  timeout: 120000,
  headers: { "Content-Type": "application/json", Accept: "application/json" },
});

export function errorMessage(error: unknown): string {
  if (axios.isAxiosError<{ error?: string }>(error)) {
    if (error.code === "ECONNABORTED") return "Request timed out. Check sync status before retrying.";
    if (!error.response) return "Cannot reach the backend. Check that it is running.";
    return error.response.data?.error ?? `Request failed (${error.response.status}).`;
  }
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

export default api;
