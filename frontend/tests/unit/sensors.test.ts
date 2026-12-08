import { once } from "node:events";
import { createServer } from "node:http";
import { expect, it } from "vitest";
import api from "@/services/api";
import { removeCondition } from "@/services/sensors";

it("removes a monitor with a JSON body and content type accepted by the backend", async () => {
  let method: string | undefined;
  let url: string | undefined;
  let contentType: string | undefined;
  let body = "";
  const dashboard = { status: "ok", items: [] };
  const server = createServer((request, response) => {
    response.setHeader("Access-Control-Allow-Origin", "*");
    if (request.method === "OPTIONS") {
      response.writeHead(204, {
        "Access-Control-Allow-Methods": "DELETE",
        "Access-Control-Allow-Headers": "Content-Type",
      });
      response.end();
      return;
    }
    method = request.method;
    url = request.url;
    contentType = request.headers["content-type"];
    request.setEncoding("utf8");
    request.on("data", chunk => { body += chunk; });
    request.on("end", () => {
      response.writeHead(contentType === "application/json" ? 202 : 415, {
        "Content-Type": "application/json",
      });
      response.end(JSON.stringify(dashboard));
    });
  });
  const baseURL = api.defaults.baseURL;
  const adapter = api.defaults.adapter;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    api.defaults.baseURL = `http://127.0.0.1:${address.port}/api`;
    api.defaults.adapter = "xhr";
    const result = await removeCondition("sensor.backup_backup_manager_state", {
      group_by: "device", group_key: "backup", group_search: "", search: "",
      monitored_only: false, availability: "all", page: 1, limit: 50,
    });
    expect(result).toEqual(dashboard);
    expect(method).toBe("DELETE");
    expect(contentType).toBe("application/json");
    expect(JSON.parse(body)).toEqual({});
    if (!url) throw new Error("Missing deletion request");
    const requestURL = new URL(url, api.defaults.baseURL);
    expect(requestURL.pathname).toBe("/api/sensors/sensor.backup_backup_manager_state/rule");
    expect(requestURL.searchParams.get("group_key")).toBe("backup");
    expect(requestURL.searchParams.get("view")).toBe("dashboard");
  } finally {
    api.defaults.baseURL = baseURL;
    api.defaults.adapter = adapter;
    await new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
});
