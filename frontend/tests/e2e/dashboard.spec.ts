import { expect, test } from "@playwright/test";
import type { Inventory, Rule } from "../../src/types/domain";
import { dashboardResponse } from "./inventory";

test.describe("dashboard header and action styling", () => {
  test.use({ timezoneId: "Asia/Tokyo" });

  test("navigation, sync timestamps and blue actions work across screen sizes", async ({ page }) => {
    const data: Inventory = {
      status: "ok", total: 1,
      sync: { last_success: "2026-01-02T18:04:05Z", error: null, grouping_warning: null, interval_seconds: 300 },
      items: [{ entity_id: "sensor.battery", name: "Battery", state: "20", unit: "%", kind: "numeric",
        options: [], device: "Hallway", integration: "mqtt", present: true, last_seen: "", rule: null }],
    };
    let syncs = 0;
    await page.route("**/api/**", async route => {
      if (route.request().method() === "POST") {
        syncs += 1;
        data.sync.last_success = "2026-01-03T19:06:07Z";
      }
      await route.fulfill({ json: dashboardResponse(data, route.request()) });
    });
    await page.goto("/");
    const brand = page.getByRole("link", { name: "HA+UK SIDECAR", exact: true });
    const roadmap = page.getByRole("link", { name: "Requests & Roadmap", exact: true });
    const sync = page.getByRole("button", { name: "Sync sensors", exact: true });
    await expect(brand).toHaveAttribute("href", "/");
    await expect(brand.locator(".brand-title")).toHaveText("HA+UK SIDECAR");
    await expect(brand.locator(".brand-title")).toHaveCSS("color", "rgb(46, 196, 160)");
    await expect(brand.locator(".brand-suffix")).toHaveCSS("color", "rgb(75, 145, 216)");
    await expect(page).toHaveTitle("HA+UK SIDECAR");
    const logo = brand.locator(".brand-logo");
    await expect(logo).toHaveAttribute("src", "/favicon.svg");
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/favicon.svg");
    await expect.poll(() => logo.evaluate(element => element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0)).toBe(true);
    await expect(brand).toHaveCSS("font-size", "26px");
    await expect(brand).toHaveCSS("font-weight", "700");
    await expect(logo).toHaveCSS("width", "36px");
    await expect(logo).toHaveCSS("height", "36px");
    await expect(roadmap).toHaveAttribute("href", "https://github.com/mayberryjp/ha-kuma-proxy/issues");
    await expect(roadmap).toHaveCSS("color", "rgb(177, 184, 192)");
    await expect(page.getByRole("button", { name: /Switch to .* theme/ })).toHaveCount(0);
    await expect(page.locator(".group-navigation-heading")).toHaveText("Devices: (1)");
    await expect(sync).toHaveCSS("background-color", "rgb(75, 145, 216)");
    await expect(sync).toHaveCSS("border-radius", "8px");
    const setup = page.getByRole("button", { name: "Open setup menu", exact: true });
    for (const width of [1920, 1440, 1280, 1024, 960, 959, 768, 600, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(brand).toBeVisible();
      await expect(page.getByText("No configured sensors", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Select a device", exact: true })).toBeVisible();
      if (width < 960) {
        await expect(page.locator(".quickstats-background")).toBeHidden();
        await expect(roadmap).toBeHidden();
        await expect(sync).toBeHidden();
        await expect(page.locator(".sync-time")).toBeHidden();
        await expect(setup).toHaveAttribute("aria-expanded", "false");
        await setup.click();
        await expect(setup).toHaveAttribute("aria-expanded", "true");
      } else {
        await expect(brand).toHaveCSS("font-size", "26px");
        await expect(page.locator(".quickstats-background")).toBeVisible();
        await expect(setup).toHaveCount(0);
      }
      await expect(roadmap).toBeVisible();
      await expect(sync).toBeVisible();
      await expect(page.locator(".sync-time")).toHaveText("Synced 2026-01-03 03:04:05");
      if (width < 960) {
        const menu = page.getByRole("navigation", { name: "Setup", exact: true });
        await expect(menu).toBeVisible();
        await expect(sync).toHaveClass(/v-list-item/);
        await expect(sync).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        const bounds = await menu.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
        await expect(setup).toBeFocused();
      } else {
        await expect.poll(async () => page.locator(".header-actions").evaluate(element => {
          const link = element.querySelector(".nav-btn")!.getBoundingClientRect();
          const button = element.querySelector(".sync-button")!.getBoundingClientRect();
          return Math.abs(link.top + link.height / 2 - button.top - button.height / 2);
        }), { message: `Navbar buttons align at ${width}px` }).toBeLessThan(1);
      }
      await expect(page.locator(".v-toolbar__content")).toHaveCSS("height", "64px");
      await expect.poll(async () => page.locator(".app-navigation").evaluate(element => {
        const header = element.closest(".v-toolbar__content")!.getBoundingClientRect();
        return [...element.querySelectorAll("a, button, time, .brand-logo, .brand-title")].flatMap(child => {
          const bounds = child.getBoundingClientRect();
          return bounds.left >= header.left && bounds.right <= header.right &&
            bounds.top >= header.top && bounds.bottom <= header.bottom
            ? [] : [{ text: child.textContent, left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom }];
        });
      }), { message: `Header controls fit at ${width}px` }).toEqual([]);
    }
    data.sync.last_success = null;
    await page.reload();
    await setup.click();
    await expect(page.locator(".sync-time")).toHaveCount(0);
    await sync.click();
    await expect(page.locator(".sync-time")).toHaveText("Synced 2026-01-04 04:06:07");
    await expect(page.getByRole("navigation", { name: "Setup", exact: true })).toBeVisible();
    await expect(page.locator(".v-toolbar__content")).toHaveCSS("height", "64px");
    expect(syncs).toBe(1);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
    await expect(page.getByText("No configured sensors", { exact: true })).toHaveCount(0);
    const configure = page.getByRole("button", { name: "Configure Battery condition", exact: true });
    await expect(configure).toHaveCSS("background-color", "rgb(75, 145, 216)");
    await configure.click();
    await expect(page.getByRole("dialog", { name: "Configure Battery", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Close Battery editor", exact: true }).click();
    await brand.click();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: "Select a device", exact: true })).toBeVisible();
  });
});

test("mobile devices start expanded and configured sensors collapsed with independent toggles", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 1,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: [{
      entity_id: "sensor.battery", name: "Battery", state: "85", unit: "%", kind: "numeric",
      options: [], device: "Hallway", integration: "mqtt", present: true, last_seen: "",
      rule: { kind: "numeric", operator: ">=", value: "20", interval: 60, monitor_id: 1,
        status: "synced", error: null, deleting: false, uncertain_create: false, query: "state",
        url: "http://ha/api/states/sensor.battery" },
    }],
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/**", route => route.fulfill({ json: dashboardResponse(data, route.request()) }));
  await page.goto("/");
  const devices = page.getByRole("button", { name: "Devices: (1)", exact: true });
  const configured = page.getByRole("button", { name: "Configured sensors", exact: true });
  const groupSearch = page.getByLabel("Search groups", { exact: true });
  const entitySearch = page.getByLabel("Search entities", { exact: true });
  const table = page.getByRole("table", { name: "Configured sensors", exact: true });
  await expect(devices).toHaveAttribute("aria-expanded", "true");
  await expect(configured).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("heading", { name: "Sensor monitors", exact: true })).toHaveCount(0);
  await expect(groupSearch).toBeVisible();
  await expect(table).toBeHidden();
  await devices.focus();
  await page.keyboard.press("Enter");
  await expect(groupSearch).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(groupSearch).toBeVisible();
  await expect(table).toBeHidden();
  await configured.click();
  await expect(table).toBeVisible();
  await entitySearch.fill("Battery");
  await configured.click();
  await expect(table).toBeHidden();
  await configured.click();
  await expect(entitySearch).toHaveValue("Battery");
  await devices.click();
  await expect(groupSearch).toBeHidden();
  await expect(table).toBeVisible();
  await configured.click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(groupSearch).toBeVisible();
  await expect(table).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table).toBeHidden();
  await devices.click();
  await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
  await expect(page.getByRole("table", { name: "Entities for Hallway", exact: true })).toBeVisible();
  await page.reload();
  await expect(devices).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("table", { name: "Entities for Hallway", exact: true })).toBeVisible();
});

test("expanded mobile device navigation uses sixty percent of the available screen", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 40,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: Array.from({ length: 40 }, (_, index) => ({
      entity_id: `sensor.device_${index}`, name: `Sensor ${index}`, state: "85", unit: "%",
      kind: "numeric", options: [], device: `Device ${index}`, integration: "mqtt",
      present: true, last_seen: "",
      rule: { kind: "numeric", operator: ">=", value: "20", interval: 60, monitor_id: index + 1,
        status: "synced", error: null, deleting: false, uncertain_create: false, query: "state",
        url: `http://ha/api/states/sensor.device_${index}` },
    })),
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/**", route => route.fulfill({ json: dashboardResponse(data, route.request()) }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Devices: (40)", exact: true })).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Configured sensors", exact: true }).click();
  for (const height of [844, 667]) {
    await page.setViewportSize({ width: 390, height });
    await expect.poll(async () => page.locator(".group-navigation").evaluate(element =>
      element.getBoundingClientRect().height / (window.innerHeight - 88),
    )).toBeCloseTo(0.6, 2);
    await expect(page.getByRole("heading", { name: "Configured sensors", exact: true })).toBeInViewport();
    const groups = page.getByRole("navigation", { name: "Sensor groups", exact: true });
    expect(await groups.evaluate(element => element.scrollHeight)).toBeGreaterThan(
      await groups.evaluate(element => element.clientHeight),
    );
    await groups.getByRole("button").last().scrollIntoViewIfNeeded();
    await expect(groups.getByRole("button").last()).toBeInViewport();
  }
});

test("mobile sensor cards show long values and actions without horizontal scrolling", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 1,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: [{
      entity_id: `sensor.${"long_entity_id_".repeat(8)}`,
      name: "Battery with a long descriptive name for the upstairs hallway",
      state: "A lengthy state value that should wrap inside the card instead of scrolling sideways",
      unit: null, kind: "enum", options: [], device: "Hallway", integration: "mqtt",
      present: true, last_seen: "2026-01-02T18:06:07Z",
      rule: { kind: "enum", operator: "==", value: "A long healthy condition that must remain readable",
        interval: 60, monitor_id: 1, status: "error", error: "Sync failed: ".repeat(12),
        deleting: false, uncertain_create: false, query: "state",
        url: "http://ha/api/states/sensor.battery" },
    }],
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/**", route => route.fulfill({ json: dashboardResponse(data, route.request()) }));
  await page.goto("/");
  await page.getByRole("button", { name: "Configured sensors", exact: true }).click();
  const row = page.locator(".sensor-row");
  const table = page.locator(".entity-table-scroll");
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(row).toHaveCSS("display", "grid");
    const sizes = await row.evaluate(element => ({
      width: element.clientWidth, contentWidth: element.scrollWidth,
      fields: [...element.querySelectorAll(".sensor-identity, .sensor-id, .state-reading, .condition-link, .rule-error")]
        .map(field => ({ width: field.clientWidth, contentWidth: field.scrollWidth })),
    }));
    expect(sizes.contentWidth).toBeLessThanOrEqual(sizes.width + 1);
    for (const field of sizes.fields) expect(field.contentWidth).toBeLessThanOrEqual(field.width + 1);
    expect(await table.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.locator("body").evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(row.locator(".state-value")).toHaveText(data.items[0]!.state);
    await expect(row.locator(".rule-error")).toHaveText(data.items[0]!.rule!.error!);
  }
  await page.setViewportSize({ width: 320, height: 844 });
  const name = data.items[0]!.name;
  await page.getByRole("button", { name: `Edit ${name} condition`, exact: true }).click();
  await expect(page.getByRole("dialog", { name: `Edit ${name}`, exact: true })).toBeVisible();
  await page.getByRole("button", { name: `Close ${name} editor`, exact: true }).click();
  await page.getByRole("button", { name: `Details for ${name}`, exact: true }).click();
  await expect(page.locator(".sensor-details")).toBeVisible();
  expect(await table.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: `Delete ${name} from HA`, exact: true }).click();
  await expect(page.getByRole("dialog", { name: `Delete ${name}?`, exact: true })).toBeVisible();
  await page.getByRole("button", { name: `Cancel deleting ${name}`, exact: true }).click();
  await expect(row).toBeVisible();
});

test("state values use an accent on both layouts while exceptional states keep their warning color", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 4,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: ["85", "unknown", "unavailable", "20"].map((state, index) => ({
      entity_id: `sensor.state_${index}`, name: `State ${index}`, state, unit: "%",
      kind: "numeric", options: [], device: "Hallway", integration: "mqtt",
      present: index !== 3, last_seen: "", rule: null,
    })),
  };
  await page.route("**/api/**", route => route.fulfill({ json: dashboardResponse(data, route.request()) }));
  await page.goto("/groups/device/Hallway");
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('[data-entity="sensor.state_0"] .state-value')).toHaveCSS("color", "rgb(75, 145, 216)");
    for (const index of [1, 2, 3]) {
      await expect(page.locator(`[data-entity="sensor.state_${index}"] .state-value`)).toHaveCSS("color", "rgb(234, 179, 8)");
    }
  }
});

test("landing page lists configured, pending and removing sensors across groups with search and pagination", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 54,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: Array.from({ length: 54 }, (_, index) => ({
      entity_id: `sensor.home_${index}`, name: `Sensor ${String(index).padStart(2, "0")}`,
      state: "20", unit: "%", kind: "numeric", options: [],
      device: index % 2 ? "Kitchen" : "Hallway", integration: "mqtt",
      present: true, last_seen: "",
      rule: index === 52 ? null : {
        kind: "numeric", operator: ">", value: "10", interval: 60,
        monitor_id: index + 1, status: index % 2 ? "synced" : "pending",
        error: null, deleting: index === 53, uncertain_create: false, query: "state",
        url: `http://ha/api/states/sensor.home_${index}`,
      },
    })),
  };
  const payloadSizes: number[] = [];
  await page.route("**/api/**", route => {
    expect(new URL(route.request().url()).pathname).not.toBe("/api/sensors");
    const result = dashboardResponse(data, route.request());
    payloadSizes.push(result.items.length);
    return route.fulfill({ json: result });
  });
  await page.goto("/");
  const table = page.getByRole("table", { name: "Configured sensors", exact: true });
  await expect(table).toBeVisible();
  await expect(table.locator(".sensor-row")).toHaveCount(50);
  await expect(table.locator(".sensor-identity").first()).toHaveText("Hallway / Sensor 00");
  await expect(table.locator(".sensor-identity").nth(1)).toHaveText("Kitchen / Sensor 01");
  await expect(table.locator(".monitor-status").first()).toHaveText("Pending");
  await expect(page.locator(".entity-results")).toHaveText("1–50 of 53 entities");
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(table.locator(".sensor-row")).toHaveCount(3);
  await expect(table.locator(".sensor-row").first()).toHaveAttribute("data-entity", "sensor.home_50");
  await expect(page.locator(".entity-results")).toHaveText("51–53 of 53 entities");
  await expect(page.locator('[data-entity="sensor.home_52"]')).toHaveCount(0);
  await expect(page.locator('[data-entity="sensor.home_53"] .monitor-status')).toHaveText("Removing");
  await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
  await expect(page.getByRole("table", { name: "Entities for Hallway", exact: true })).toBeVisible();
  await expect(page.locator('[data-entity="sensor.home_52"]')).toBeVisible();
  await page.getByRole("link", { name: "HA+UK SIDECAR", exact: true }).click();
  await expect(table.locator(".sensor-row")).toHaveCount(3);
  await page.getByLabel("Search entities", { exact: true }).fill("Kitchen");
  await expect(table.locator(".sensor-row")).toHaveCount(27);
  await expect(page.locator(".entity-results")).toHaveText("27 matching entities");
  await expect(table.locator(".sensor-identity").first()).toHaveText("Kitchen / Sensor 01");
  await page.getByLabel("Search entities", { exact: true }).fill("no-match");
  await expect(table.locator(".sensor-row")).toHaveCount(0);
  await expect(page.getByText("No entities match your filters.", { exact: true })).toBeVisible();
  await page.getByLabel("Search entities", { exact: true }).fill("");
  await expect(table.locator(".sensor-row")).toHaveCount(50);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.locator("body").evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(390);
  expect(payloadSizes.length).toBeGreaterThan(1);
  expect(payloadSizes.every(size => size <= 50)).toBe(true);
});

test.describe("timestamp and state rendering", () => {
  test.use({ timezoneId: "Asia/Tokyo" });

  test("timestamps use one local format and state values never wrap", async ({ page }) => {
    const data: Inventory = {
      status: "ok", total: 3,
      sync: { last_success: "2026-01-02T18:06:07Z", error: null, grouping_warning: null, interval_seconds: 300 },
      items: [
        { entity_id: "sensor.next_dawn", name: "Next dawn", state: "2026-01-02T18:04:05.123Z",
          unit: null, kind: "enum", options: [], device: "Sun", integration: "sun", present: true,
          last_seen: "2026-01-02T18:06:07Z", rule: null,
          details: { device_class: "timestamp", last_changed: "2026-01-02T13:01:02-05:00", last_updated: "2026-01-02T18:03:04Z" } },
        { entity_id: "sensor.description", name: "Description",
          state: "A very long human readable state that must not wrap into multiple lines",
          unit: null, kind: "enum", options: [], device: "Sun", integration: "sun", present: true,
          last_seen: "", rule: {
            kind: "enum", operator: "==", value: "A very long healthy condition that must remain on one line",
            interval: 60, monitor_id: 1, status: "error", deleting: false, uncertain_create: false,
            error: "The monitor could not be updated because the remote service is currently unavailable",
            query: "state", url: "http://ha/api/states/sensor.description",
          } },
        { entity_id: "sensor.energy", name: "Energy", state: "123456789.123456789",
          unit: "kilowatt-hours accumulated", kind: "numeric", options: [], device: "Sun",
          integration: "sun", present: true, last_seen: "", rule: null },
      ],
    };
    await page.route("**/api/**", route => route.fulfill({ json: dashboardResponse(data, route.request()) }));
    await page.goto("/");
    await page.getByRole("button", { name: "Select Sun", exact: true }).click();
    const timestampRow = page.locator('[data-entity="sensor.next_dawn"]');
    await expect(timestampRow.locator(".state-value")).toHaveText("2026-01-03 03:04:05");
    await expect(timestampRow.locator(".last-seen-column time")).toHaveText("2026-01-03 03:06:07");
    await expect(timestampRow.locator("td").nth(1)).toHaveText("2026-01-03 03:06:07");
    await expect(timestampRow.locator(".last-seen-column time")).toHaveAttribute("datetime", "2026-01-02T18:06:07Z");
    await expect(page.locator(".sync-time")).toHaveText("Synced 2026-01-03 03:06:07");
    for (const width of [1440, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator(".state-reading")).toHaveCount(3);
      const stateLines = await page.locator(".state-reading").evaluateAll(elements => elements.map(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const tops = [...range.getClientRects()].map(rect => rect.top);
        return Math.max(...tops) - Math.min(...tops);
      }));
      for (const difference of stateLines) expect(difference).toBeLessThan(1);
      const fieldHeights = await page.locator(
        ".sensor-identity, .sensor-id, .last-seen-column time, .state-reading, .condition-link .v-btn__content, .monitor-status, .rule-error, .sensor-row > td:nth-child(5) > .muted",
      ).evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
      for (const height of fieldHeights) expect(height).toBeLessThanOrEqual(26);
      const timestampWidth = await timestampRow.locator(".state-reading").evaluate(element => ({
        content: element.scrollWidth, available: element.clientWidth,
      }));
      expect(timestampWidth.content).toBeLessThanOrEqual(timestampWidth.available);
      expect(await page.locator("body").evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(width);
    }
    const longState = page.locator('[data-entity="sensor.description"] .state-reading');
    await expect(longState).toHaveAttribute("title", data.items[1]!.state);
    await expect(longState).toHaveCSS("text-overflow", "ellipsis");
    await expect(page.getByRole("button", { name: "Edit Description condition", exact: true }))
      .toHaveAttribute("title", `== ${data.items[1]!.rule!.value} · 60s`);
    await expect(page.locator('[data-entity="sensor.description"] .rule-error'))
      .toHaveAttribute("title", data.items[1]!.rule!.error!);
    const detailsToggle = page.getByRole("button", { name: "Details for Next dawn", exact: true });
    await expect(detailsToggle.locator(".mdi-chevron-down")).toHaveCount(1);
    await expect(detailsToggle).toHaveAttribute("aria-expanded", "false");
    await detailsToggle.click();
    await expect(detailsToggle.locator(".mdi-chevron-up")).toHaveCount(1);
    await expect(detailsToggle).toHaveAttribute("aria-expanded", "true");
    const details = page.locator(".sensor-details");
    await expect(details).toContainText("2026-01-03 03:01:02");
    await expect(details).toContainText("2026-01-03 03:03:04 / 2026-01-03 03:06:07");
    await expect(details).not.toContainText("2026-01-02T");
    await detailsToggle.click();
    await expect(details).toHaveCount(0);
    await expect(detailsToggle.locator(".mdi-chevron-down")).toHaveCount(1);
    await expect(detailsToggle).toHaveAttribute("aria-expanded", "false");
  });
});

test("saving closes the editor while pending and polling updates sync status", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 2,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: ["Battery", "Temperature"].map(name => ({
      entity_id: `sensor.${name.toLowerCase()}`, name, state: "20", unit: null,
      kind: "numeric", options: [], device: "Hallway", integration: "mqtt",
      present: true, last_seen: "", rule: null,
    })),
  };
  let reconciliations = 0;
  let reads = 0;
  await page.route("**/api/**", async route => {
    if (route.request().method() === "GET") reads += 1;
    if (new URL(route.request().url()).pathname.endsWith("/reconcile")) {
      reconciliations += 1;
      await route.abort("timedout");
      return;
    }
    if (route.request().method() === "PUT") {
      data.items[0]!.rule = {
        ...route.request().postDataJSON(), monitor_id: null, status: "pending",
        error: null, deleting: false, uncertain_create: false, query: "state",
        url: "http://ha/api/states/sensor.battery",
      };
    }
    await route.fulfill({ json: dashboardResponse(data, route.request()) });
  });
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
  await page.getByRole("button", { name: "Configure Battery condition", exact: true }).click();
  const comparison = page.getByLabel("Healthy operator for Battery", { exact: true });
  const valueType = page.getByLabel("Value type for Battery", { exact: true });
  await expect(comparison).toHaveValue(">");
  await valueType.selectOption("enum");
  await expect(comparison).toHaveValue("==");
  await valueType.selectOption("numeric");
  await expect(comparison).toHaveValue(">");
  await comparison.selectOption("<");
  await page.getByRole("button", { name: "Close Battery editor", exact: true }).click();
  await page.getByRole("button", { name: "Configure Battery condition", exact: true }).click();
  await expect(comparison).toHaveValue("<");
  await page.getByRole("button", { name: "Reset Battery condition", exact: true }).click();
  await expect(comparison).toHaveValue(">");
  await comparison.selectOption("<");
  await page.getByLabel("Threshold for Battery", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Save Battery condition", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator('[data-entity="sensor.battery"]')).toContainText("Pending");
  expect(reconciliations).toBe(0);
  await page.getByRole("button", { name: "Configure Temperature condition", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Configure Temperature", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close Temperature editor", exact: true }).click();
  data.items[0]!.rule!.status = "synced";
  data.items[0]!.rule!.monitor_id = 1;
  const readsBeforePolling = reads;
  await page.clock.fastForward(10000);
  await expect(page.locator('[data-entity="sensor.battery"]')).toContainText("Pending");
  expect(reads).toBe(readsBeforePolling);
  await page.clock.fastForward(50000);
  await expect(page.locator('[data-entity="sensor.battery"]')).toContainText("Synced");
  await page.getByRole("button", { name: "Edit Battery condition", exact: true }).click();
  await expect(comparison).toHaveValue("<");
  await expect(page.getByLabel("Threshold for Battery", { exact: true })).toHaveValue("30");
  await expect(page.getByRole("button", { name: "Save Battery condition", exact: true })).toBeDisabled();
});

for (const theme of ["sensorDark", "sensorLight"]) {
  test(`monitor fields are visibly outlined and keyboard accessible in ${theme}`, async ({ page }) => {
    await page.addInitScript(name => localStorage.setItem("sensor-theme", name), theme);
    const data: Inventory = {
      status: "ok", total: 1,
      sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
      items: [
        { entity_id: "sensor.battery", name: "Battery", state: "20", unit: "%", kind: "numeric", options: [], device: "Hallway", integration: "mqtt", present: true, last_seen: "", rule: null,
          details: { manufacturer: "REOLINK", model: "RLC-1224A" } },
      ],
    };
    await page.route("**/api/**", route => route.fulfill({ json: dashboardResponse(data, route.request()) }));
    await page.goto("/");
    const navigationItem = page.getByRole("button", { name: "Select Hallway", exact: true });
    const navigationTitle = navigationItem.locator(".group-item-title");
    await expect(navigationTitle).toHaveCSS("font-family", "system-ui, Avenir, Helvetica, Arial, sans-serif");
    await expect(navigationTitle).toHaveCSS("font-size", "16px");
    await expect(navigationTitle).toHaveCSS("line-height", "24px");
    await expect(navigationTitle).toHaveCSS("font-weight", "400");
    await expect(navigationTitle).toHaveCSS("text-transform", "uppercase");
    await expect(navigationTitle).toHaveCSS("color", theme === "sensorDark" ? "rgb(177, 184, 192)" : "rgb(51, 65, 85)");
    await expect(navigationItem.locator(".group-item-description")).toHaveText("REOLINK RLC-1224A");
    await expect(navigationItem.locator(".group-item-description")).toHaveCSS("font-size", "10px");
    const navigationLayout = await navigationItem.evaluate(element => {
      const title = element.querySelector(".group-item-title")!.getBoundingClientRect();
      const description = element.querySelector(".group-item-description")!.getBoundingClientRect();
      const count = element.querySelector(".group-item-count")!.getBoundingClientRect();
      return {
        leftInset: title.left - element.getBoundingClientRect().left,
        subtitleAlignment: Math.abs(description.left - title.left),
        subtitleGap: description.top - title.bottom,
        countAlignment: Math.abs(title.y + title.height / 2 - count.y - count.height / 2),
      };
    });
    expect(navigationLayout.leftInset).toBeLessThanOrEqual(16);
    expect(navigationLayout.subtitleAlignment).toBeLessThan(1);
    expect(navigationLayout.subtitleGap).toBeGreaterThanOrEqual(0);
    expect(navigationLayout.countAlignment).toBeLessThan(1);
    await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
    await page.getByRole("button", { name: "Configure Battery condition", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Configure Battery", exact: true });
    const fields = dialog.locator("input:not([type=checkbox]), select");
    await expect(fields).toHaveCount(4);
    const contrasts = await fields.evaluateAll(elements => {
      function rgb(value: string): number[] {
        return value.match(/[\d.]+/g)!.map(Number);
      }
      function luminance(color: number[]): number {
        return color.slice(0, 3).reduce((sum, channel, index) => {
          const value = channel / 255;
          return sum + (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index]!;
        }, 0);
      }
      return elements.map(element => {
        const style = getComputedStyle(element);
        const background = rgb(style.backgroundColor);
        const border = rgb(style.borderTopColor);
        const alpha = border[3] ?? 1;
        const paintedBorder = border.slice(0, 3).map((channel, index) => channel * alpha + background[index]! * (1 - alpha));
        const borderLight = luminance(paintedBorder);
        const backgroundLight = luminance(background);
        return (Math.max(borderLight, backgroundLight) + 0.05) / (Math.min(borderLight, backgroundLight) + 0.05);
      });
    });
    for (const contrast of contrasts) expect(contrast).toBeGreaterThanOrEqual(3);
    const kind = page.getByLabel("Value type for Battery", { exact: true });
    await expect(kind).toHaveCSS("appearance", "auto");
    await kind.focus();
    await kind.press("s");
    await kind.press("Enter");
    await expect(page.getByLabel("Expected state for Battery", { exact: true })).toBeVisible();
    const value = page.getByLabel("Expected state for Battery", { exact: true });
    await value.focus();
    await expect(value).toBeFocused();
    await expect(value).toHaveCSS("outline-style", "solid");
    await value.fill("custom-state");
    await expect(page.getByRole("button", { name: "Save Battery condition", exact: true })).toBeEnabled();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => fields.first().evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    const bounds = await fields.evaluateAll(elements => elements.map(element => {
      const field = element.getBoundingClientRect();
      const card = element.closest(".condition-dialog")!.getBoundingClientRect();
      return { height: field.height, left: field.left - card.left, right: card.right - field.right };
    }));
    for (const bound of bounds) {
      expect(bound.height).toBeGreaterThanOrEqual(44);
      expect(bound.left).toBeGreaterThanOrEqual(0);
      expect(bound.right).toBeGreaterThanOrEqual(0);
    }
  });
}

test("type-aware states save raw values and independent checks survive reopening", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 1,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: [{ entity_id: "binary_sensor.door", name: "Door", state: "off", unit: null,
      kind: "enum", options: [], device: "Hallway", integration: "mqtt", present: true,
      last_seen: "", rule: null, details: { device_class: "door" } }],
  };
  await page.route("**/api/**", async route => {
    if (route.request().method() === "PUT") {
      data.items[0]!.rule = { ...route.request().postDataJSON(), monitor_id: 1, status: "synced",
        error: null, deleting: false, uncertain_create: false, query: "state", url: "http://ha/api/states/binary_sensor.door" };
    }
    await route.fulfill({ json: dashboardResponse(data, route.request()) });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
  await expect(page.locator(".state-value")).toHaveText("off (Closed)");
  await page.getByRole("button", { name: "Configure Door condition", exact: true }).click();
  const states = page.getByLabel("Expected state for Door", { exact: true });
  await expect(states.locator("option")).toHaveText(["off (Closed)", "on (Open)", "Custom state..."]);
  await states.selectOption("on");
  await page.getByLabel("Availability check for Door", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Save Door condition", exact: true }).click();
  await expect.poll(() => data.items[0]!.rule).toMatchObject({ value: "on", availability_check: false, value_check: true });
  await expect(page.getByRole("button", { name: "Edit Door condition", exact: true })).toContainText("on (Open)");
  await page.getByRole("button", { name: "Edit Door condition", exact: true }).click();
  await expect(page.getByLabel("Availability check for Door", { exact: true })).not.toBeChecked();
  await expect(states).toHaveValue("on");
  await states.selectOption("");
  await page.getByLabel("Custom state for Door", { exact: true }).fill("custom-state");
  await page.getByRole("button", { name: "Save Door condition", exact: true }).click();
  await expect.poll(() => data.items[0]!.rule?.value).toBe("custom-state");
  await page.getByRole("button", { name: "Edit Door condition", exact: true }).click();
  await page.getByLabel("Value check for Door", { exact: true }).uncheck();
  await expect(page.getByRole("button", { name: "Save Door condition", exact: true })).toBeDisabled();
  await page.getByLabel("Availability check for Door", { exact: true }).check();
  await expect(states).toHaveCount(0);
  await page.getByRole("button", { name: "Save Door condition", exact: true }).click();
  await expect.poll(() => data.items[0]!.rule).toMatchObject({ value: "", availability_check: true, value_check: false });
  await expect(page.getByRole("button", { name: "Edit Door condition", exact: true })).toContainText("Available");
  await page.reload();
  await page.getByRole("button", { name: "Edit Door condition", exact: true }).click();
  await expect(page.getByLabel("Value check for Door", { exact: true })).not.toBeChecked();
  await expect(page.getByLabel("Availability check for Door", { exact: true })).toBeChecked();
});

test("navigation omits type icons while entity rows keep HA sensor icons", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 4,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: [
      { entity_id: "sensor.charge", name: "Charge", device: "Battery pack", details: { device_class: "battery" } },
      { entity_id: "sensor.heat", name: "Heat", device: "Weather", details: { device_class: "temperature" } },
      { entity_id: "binary_sensor.entry", name: "Entry", device: "Entrance", details: { device_class: "door", icon: "mdi:door-sliding" } },
      { entity_id: "binary_sensor.movement", name: "Movement", device: "Entrance", details: { device_class: "motion", icon: "mdi:motion-sensor" } },
    ].map(item => ({ ...item, state: "20", unit: null, kind: "numeric", options: [],
      integration: "mqtt", present: true, last_seen: "", rule: null })),
  };
  await page.route("**/api/**", route => route.fulfill({ json: dashboardResponse(data, route.request()) }));
  await page.goto("/");
  await expect(page.locator(".group-item .v-icon")).toHaveCount(0);
  const entrance = page.getByRole("button", { name: "Select Entrance", exact: true });
  await expect(entrance.locator(".group-item-description")).toHaveText("Mqtt integration");
  await entrance.click();
  await expect(page.locator('[data-entity="binary_sensor.entry"] .sensor-type-icon')).toHaveClass(/mdi-door-sliding/);
  await expect(page.locator('[data-entity="binary_sensor.movement"] .sensor-type-icon')).toHaveClass(/mdi-motion-sensor/);
});

test("group routes restore selection on refresh and browser back/forward", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 2,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: [
      { entity_id: "sensor.battery", name: "Battery", state: "20", unit: "%", kind: "numeric", options: [], device: "Hallway / East #1", integration: "mqtt", present: true, last_seen: "", rule: null },
      { entity_id: "binary_sensor.door", name: "Door", state: "off", unit: null, kind: "enum", options: ["on", "off"], device: "Kitchen", integration: "zha", present: true, last_seen: "", rule: null, details: { device_id: "kitchen-id" } },
    ],
  };
  await page.route("**/api/**", route => route.fulfill({ json: dashboardResponse(data, route.request()) }));
  await page.goto("/");
  await page.getByRole("button", { name: "Select Hallway / East #1", exact: true }).click();
  const hallwayURL = `/groups/device/${encodeURIComponent("Hallway / East #1")}`;
  await expect(page).toHaveURL(new RegExp(`${hallwayURL}$`));
  await page.reload();
  await expect(page.getByRole("table", { name: "Entities for Hallway / East #1", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Select Hallway / East #1", exact: true })).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: "Select Kitchen", exact: true }).click();
  await expect(page).toHaveURL(/\/groups\/device\/kitchen-id$/);
  await page.reload();
  await expect(page.getByRole("table", { name: "Entities for Kitchen", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("table", { name: "Entities for Hallway / East #1", exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("table", { name: "Entities for Kitchen", exact: true })).toBeVisible();

  for (const grouping of [
    { label: "Integration", mode: "integration", key: "mqtt" },
    { label: "Domain", mode: "domain", key: "sensor" },
  ]) {
    await page.getByRole("combobox", { name: "Group by", exact: true }).press("ArrowDown");
    await page.getByRole("option", { name: grouping.label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/groups/${grouping.mode}$`));
    await expect(page.getByRole("table")).toHaveCount(0);
    await page.getByRole("button", { name: `Select ${grouping.key}`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/groups/${grouping.mode}/${grouping.key}$`));
    await page.reload();
    await expect(page.getByRole("table", { name: `Entities for ${grouping.key}`, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: `Select ${grouping.key}`, exact: true })).toHaveAttribute("aria-current", "true");
  }
});

for (const width of [1280, 390]) {
  test(`missing sensors allow monitor-only removal without enabling edits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const data: Inventory = {
      status: "ok", total: 3,
      sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
      items: ["Battery", "Temperature", "Humidity"].map((name, index) => ({
        entity_id: `sensor.${name.toLowerCase()}`, name, state: "20", unit: "%",
        kind: "numeric", options: [], device: "Hallway", integration: "mqtt",
        present: false, last_seen: "",
        rule: index === 1 ? null : {
          kind: "numeric", operator: ">=", value: "20", interval: 60, monitor_id: index + 1,
          status: index === 2 ? "pending" : "synced", error: null, deleting: index === 2,
          uncertain_create: false, query: "state", url: `http://ha/api/states/sensor.${name.toLowerCase()}`,
        },
      })),
    };
    const mutations: string[] = [];
    let releaseRemoval!: () => void;
    const pendingRemoval = new Promise<void>(resolve => { releaseRemoval = resolve; });
    await page.route("**/api/**", async route => {
      const request = route.request();
      if (request.method() !== "GET") {
        mutations.push(`${request.method()} ${new URL(request.url()).pathname}`);
        if (mutations.length === 1) {
          await pendingRemoval;
          await route.fulfill({ status: 503, json: {
            status: "error", code: "dependency_not_ready", error: "Database unavailable",
          } });
          return;
        }
        data.items[0]!.rule = { ...data.items[0]!.rule!, deleting: true, status: "pending" };
      }
      await route.fulfill({ json: dashboardResponse(data, request) });
    });
    await page.goto("/groups/device/Hallway");
    const edit = page.getByRole("button", { name: "Edit Battery condition", exact: true });
    await expect(edit).toBeEnabled();
    await expect(page.getByRole("button", { name: "Configure Temperature condition", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Edit Humidity condition", exact: true })).toBeDisabled();
    await edit.click();
    await expect(page.getByLabel("Threshold for Battery", { exact: true })).toBeDisabled();
    await expect(page.getByLabel("Value type for Battery", { exact: true })).toBeDisabled();
    const save = page.getByRole("button", { name: "Save Battery condition", exact: true });
    await expect(save).toBeDisabled();
    await page.getByRole("form", { name: "Condition for Battery", exact: true }).evaluate(element => {
      (element as HTMLFormElement).requestSubmit();
    });
    expect(mutations).toEqual([]);
    const remove = page.getByRole("button", { name: "Remove Battery condition", exact: true });
    await expect(remove).toBeEnabled();
    await remove.click();
    const confirmation = page.getByRole("dialog", { name: "Remove Battery monitor?", exact: true });
    await expect(confirmation).toContainText("The HA entity stays in Home Assistant");
    await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(confirmation).toBeHidden();
    expect(mutations).toEqual([]);
    await remove.click();
    const confirm = page.getByRole("button", { name: "Confirm remove Battery", exact: true });
    await confirm.click();
    await expect.poll(() => mutations.length).toBe(1);
    await expect(confirm).toBeDisabled();
    await expect(remove).toBeDisabled();
    releaseRemoval();
    await expect(confirmation).toContainText("Database unavailable");
    await expect(confirm).toBeEnabled();
    await expect(save).toBeDisabled();
    await confirm.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator('[data-entity="sensor.battery"] .monitor-status')).toHaveText("Removing");
    await expect(edit).toBeDisabled();
    expect(mutations).toEqual([
      "DELETE /api/sensors/sensor.battery/rule", "DELETE /api/sensors/sensor.battery/rule",
    ]);
  });
}

test("discover, configure numeric and enum conditions, edit and remove", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 4,
    sync: { last_success: "2026-01-01T00:00:00-05:00", error: null, grouping_warning: null, interval_seconds: 300 },
    items: [
      { entity_id: "sensor.battery", name: "Battery", state: "20", unit: "%", kind: "numeric", options: [], device: "Hallway", integration: "mqtt", present: true, last_seen: "", rule: null },
      { entity_id: "binary_sensor.door", name: "Door", state: "off", unit: null, kind: "enum", options: ["on", "off"], device: "Hallway", integration: "mqtt", present: true, last_seen: "", rule: null },
      { entity_id: "sensor.temperature", name: "Temperature", state: "21", unit: "C", kind: "numeric", options: [], device: "Hallway", integration: "mqtt", present: true, last_seen: "", rule: null },
      { entity_id: "binary_sensor.motion", name: "Motion", state: "off", unit: null, kind: "enum", options: ["on", "off"], device: "Hallway", integration: "mqtt", present: true, last_seen: "", rule: null },
    ],
  };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      const entity = request.url().split("/sensors/")[1]?.split("/rule")[0];
      const sensor = data.items.find((item) => item.entity_id === entity);
      if (sensor) sensor.rule = { ...request.postDataJSON(), monitor_id: 1, status: "synced", error: null, deleting: false, uncertain_create: false, query: "state", url: `http://ha/api/states/${entity}` } satisfies Rule;
    }
    if (request.method() === "DELETE") data.items[0]!.rule = null;
    await route.fulfill({ json: dashboardResponse(data, route.request()) });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sensor monitors" })).toBeVisible();
  await page.getByRole("button", { name: "Sync sensors", exact: true }).click();
  await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
  const groupCount = page.getByRole("button", { name: "Select Hallway", exact: true }).locator(".group-item-count");
  await expect(groupCount).toHaveText("0 / 4");
  await expect(page.locator(".selected-group-summary")).toHaveCount(0);
  await expect(page.locator(".entity-section-heading")).toHaveText("Entities");
  await expect(page.locator(".entity-results")).toHaveCount(0);
  const inlineCount = await page.getByRole("button", { name: "Select Hallway", exact: true }).evaluate(element => {
    const title = element.querySelector(".group-item-title")!.getBoundingClientRect();
    const count = element.querySelector(".group-item-count")!.getBoundingClientRect();
    return { titleCenter: title.y + title.height / 2, countCenter: count.y + count.height / 2, titleRight: title.right, countLeft: count.left };
  });
  expect(Math.abs(inlineCount.titleCenter - inlineCount.countCenter)).toBeLessThan(1);
  expect(inlineCount.countLeft).toBeGreaterThan(inlineCount.titleRight);
  await expect(page.locator(".inline-condition")).toHaveCount(0);
  await page.getByRole("button", { name: "Configure Battery condition", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Configure Battery", exact: true })).toBeVisible();
  await page.getByLabel("Threshold for Battery", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Save Battery condition" }).click();
  await expect(page.locator('[data-entity="sensor.battery"]')).toContainText("Synced");
  await expect(groupCount).toHaveText("1 / 4");
  await expect(page.locator(".inline-condition")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit Battery condition", exact: true }).click();
  await page.getByLabel("Threshold for Battery", { exact: true }).fill("25");
  await page.getByRole("button", { name: "Save Battery condition" }).click();
  await expect(page.getByRole("button", { name: "Edit Battery condition", exact: true })).toContainText("25");
  await page.getByRole("button", { name: "Configure Door condition", exact: true }).click();
  await page.getByRole("button", { name: "Save Door condition" }).click();
  await expect(page.locator('[data-entity="binary_sensor.door"]')).toContainText("Synced");
  await expect(groupCount).toHaveText("2 / 4");
  await page.getByRole("button", { name: "Edit Battery condition", exact: true }).click();
  await page.getByRole("button", { name: "Remove Battery condition" }).click();
  await expect(page.getByRole("dialog", { name: "Remove Battery monitor?", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Confirm remove Battery" }).click();
  await expect(page.locator('[data-entity="sensor.battery"]')).toContainText("Not monitored");
  await expect(groupCount).toHaveText("1 / 4");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("Search entities", { exact: true }).fill("Battery");
  await expect(page.locator(".entity-results")).toHaveText("1 matching entity");
  await page.getByLabel("Search entities", { exact: true }).fill("no-match");
  await expect(page.getByText("No entities match your filters.")).toBeVisible();
  await expect(page.locator(".entity-results")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Select Hallway", exact: true })).toHaveAttribute("aria-current", "true");
});

test("40 entities flow to the page bottom without a card or inner scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1397, height: 758 });
  const data: Inventory = {
    status: "ok", total: 40,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: Array.from({ length: 40 }, (_, index) => ({
      entity_id: `sensor.test_${index}`, name: `Sensor ${index}`, state: "20", unit: "%",
      kind: "numeric", options: [], device: "Hallway", integration: "mqtt",
      present: true, last_seen: "2026-01-01T00:00:00Z", rule: null,
    })),
  };
  await page.route("**/api/**", route => route.fulfill({ json: dashboardResponse(data, route.request()) }));
  await page.goto("/groups/device/Hallway");
  await expect(page.locator(".sensor-row")).toHaveCount(40);
  const table = page.locator(".entity-table-scroll");
  const bounds = await table.evaluate(element => ({
    height: element.clientHeight,
    contentHeight: element.scrollHeight,
    viewportHeight: window.innerHeight,
    bottomGap: element.closest(".entity-list")!.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom,
    enclosingCard: element.closest(".v-card") !== null,
  }));
  expect(bounds.height).toBeGreaterThan(bounds.viewportHeight);
  expect(bounds.contentHeight).toBeLessThanOrEqual(bounds.height + 1);
  expect(bounds.bottomGap).toBe(0);
  expect(bounds.enclosingCard).toBe(false);
  await page.locator(".sensor-row").last().scrollIntoViewIfNeeded();
  await expect(page.locator(".sensor-row").last()).toBeInViewport();
  expect(await table.evaluate(element => element.scrollTop)).toBe(0);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test("2000 sensors use left group navigation and one paginated table with preserved drafts", async ({ page }) => {
  const items: Inventory["items"] = Array.from({ length: 2000 }, (_, index) => ({
    entity_id: `sensor.test_${index}`, name: `Sensor ${index}`, state: "20", unit: "%",
    kind: "numeric", options: [], device: `Device ${Math.floor(index / 100)}`,
    integration: "mqtt", present: true, last_seen: "2026-01-01T00:00:00Z", rule: null,
    details: { device_id: `device-${Math.floor(index / 100)}`, manufacturer: "Acme", model: "Battery pack", device_class: "battery", last_changed: "2026-01-01T00:00:00Z" },
  }));
  const data: Inventory = {
    status: "ok", total: 2000, items,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
  };
  const payloadSizes: number[] = [];
  await page.route("**/api/**", route => {
    expect(new URL(route.request().url()).pathname).not.toBe("/api/sensors");
    const result = dashboardResponse(data, route.request());
    payloadSizes.push(result.items.length);
    return route.fulfill({ json: result });
  });
  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: "Sensor groups", exact: true });
  await expect(navigation.getByRole("button")).toHaveCount(20);
  await expect(page.getByRole("heading", { name: "Select a device", exact: true })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.locator(".sensor-row")).toHaveCount(0);
  await expect(page.locator(".quickstats-background .stat-value")).toHaveText(["2,000", "0", "0", "0"]);
  await page.getByLabel("Search groups", { exact: true }).fill("Device 0");
  await expect(navigation.getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: "Select Device 0", exact: true }).click();
  await page.getByLabel("Search groups", { exact: true }).fill("");
  await expect(navigation.getByRole("button")).toHaveCount(20);
  await expect(page.getByRole("button", { name: "Select Device 0", exact: true })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("button", { name: "Select Device 0", exact: true }).locator(".group-item-count")).toHaveText("0 / 100");
  await expect(page.getByRole("table", { name: "Entities for Device 0", exact: true }).getByRole("columnheader")).toHaveText([
    "Sensor", "Last seen", "State", "Healthy condition", "Kuma", "Details and cleanup",
  ]);
  await expect(page.locator(".sensor-row")).toHaveCount(50);
  await expect(page.locator(".entity-results")).toHaveText("1–50 of 100 entities");
  await expect(page.locator(".selected-group-heading .integration-chips")).toHaveCount(0);
  await expect(page.locator(".selected-group-heading")).not.toContainText("configured");
  await expect(page.locator(".selected-group-heading")).toContainText("Acme Battery pack");
  await expect(page.locator(".sensor-row").first().locator("td")).toHaveCount(6);
  await expect(page.locator(".sensor-row").first().locator(".last-seen-column")).not.toHaveText("Never observed");
  await expect(page.locator(".inline-condition")).toHaveCount(0);
  const height = await page.locator(".sensor-row").first().evaluate(element => element.getBoundingClientRect().height);
  expect(height).toBeLessThanOrEqual(60);
  const panes = await page.locator(".inventory-workspace").evaluate(element => ({
    leftRight: element.querySelector(".group-navigation")!.getBoundingClientRect().right,
    rightLeft: element.querySelector(".entity-pane")!.getBoundingClientRect().left,
    leftWidth: element.children[0]!.getBoundingClientRect().width,
    rightWidth: element.children[1]!.getBoundingClientRect().width,
  }));
  expect(panes.rightLeft).toBeGreaterThan(panes.leftRight);
  expect(panes.rightWidth / panes.leftWidth).toBeCloseTo(3, 1);
  await expect(page.locator(".selected-group-card > .v-card")).toHaveCount(1);
  expect(await page.locator(".app-header").evaluate(element => element.getBoundingClientRect().height)).toBe(64);
  const tableViewport = page.locator(".entity-table-scroll");
  async function expectPageScrolling(): Promise<void> {
    const bounds = await tableViewport.evaluate(element => ({
      height: element.getBoundingClientRect().height,
      viewportHeight: window.innerHeight,
      contentHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
    }));
    expect(bounds.height).toBeGreaterThan(bounds.viewportHeight);
    expect(bounds.contentHeight).toBeLessThanOrEqual(bounds.clientHeight + 1);
    const spacing = await tableViewport.evaluate(element => {
      const section = element.closest(".entity-list")!;
      const pane = element.closest(".entity-pane")!;
      const sectionBounds = section.getBoundingClientRect();
      const paneBounds = pane.getBoundingClientRect();
      return {
        leftInset: sectionBounds.left - paneBounds.left,
        rightInset: paneBounds.right - sectionBounds.right,
        pagePadding: getComputedStyle(element.closest(".inventory-page")!).paddingBottom,
      };
    });
    expect(spacing.leftInset).toBe(0);
    expect(spacing.rightInset).toBe(0);
    expect(spacing.pagePadding).toBe("0px");
    await page.locator(".sensor-row").last().scrollIntoViewIfNeeded();
    await expect(page.locator(".sensor-row").last()).toBeInViewport();
    expect(await tableViewport.evaluate(element => element.scrollTop)).toBe(0);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await expectPageScrolling();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await page.locator(".group-navigation").evaluate(element => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(64);
  await page.evaluate(() => window.scrollTo(0, 0));
  const sensorWidths = await page.locator(".inventory-sensors").evaluate(element => ({
    table: element.getBoundingClientRect().width,
    viewport: element.parentElement!.getBoundingClientRect().width,
  }));
  expect(sensorWidths.table).toBeGreaterThanOrEqual(sensorWidths.viewport);
  await page.setViewportSize({ width: 1024, height: 900 });
  const narrowPanes = await page.locator(".inventory-workspace").evaluate(element => ({
    navigationRight: element.querySelector(".group-navigation")!.getBoundingClientRect().right,
    paneLeft: element.querySelector(".entity-pane")!.getBoundingClientRect().left,
  }));
  expect(narrowPanes.paneLeft).toBeGreaterThan(narrowPanes.navigationRight);
  const narrowWidths = await page.locator(".inventory-sensors").evaluate(element => ({
    table: element.getBoundingClientRect().width,
    viewport: element.parentElement!.getBoundingClientRect().width,
  }));
  expect(narrowWidths.table).toBeGreaterThan(narrowWidths.viewport);
  expect(await page.locator("body").evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(1024);
  expect(await page.locator(".sensor-row").first().evaluate(element => element.getBoundingClientRect().height)).toBeLessThanOrEqual(60);
  await expectPageScrolling();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: "Details for Sensor 0", exact: true }).click();
  await expect(page.locator(".sensor-details")).toContainText("Acme / Battery pack");
  await expect(page.locator(".sensor-details")).toContainText("sensor.test_0");
  await page.getByRole("button", { name: "Configure Sensor 0 condition", exact: true }).click();
  await page.getByLabel("Threshold for Sensor 0", { exact: true }).fill("42");
  await page.getByRole("button", { name: "Close Sensor 0 editor", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Configure Sensor 1 condition", exact: true }).click();
  await expect(page.locator(".inline-condition")).toHaveCount(1);
  await expect(page.getByLabel("Threshold for Sensor 0", { exact: true })).toHaveCount(0);
  await expect.poll(() => page.getByRole("dialog", { name: "Configure Sensor 1", exact: true })
    .evaluate(element => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Configure Sensor 1 condition", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Configure Sensor 0 condition", exact: true }).click();
  await expect(page.getByLabel("Threshold for Sensor 0", { exact: true })).toHaveValue("42");
  await page.getByRole("button", { name: "Close Sensor 0 editor", exact: true }).click();
  await page.getByRole("button", { name: "Sync sensors", exact: true }).click();
  await page.getByRole("button", { name: "Configure Sensor 0 condition", exact: true }).click();
  await expect(page.getByLabel("Threshold for Sensor 0", { exact: true })).toHaveValue("42");
  await page.getByRole("button", { name: "Close Sensor 0 editor", exact: true }).click();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator(".sensor-row")).toHaveCount(50);
  await expect(page.locator(".entity-results")).toHaveText("51–100 of 100 entities");
  await expect(page.locator(".sensor-row").first()).toHaveAttribute("data-entity", "sensor.test_50");
  await page.getByRole("button", { name: "Select Device 1", exact: true }).click();
  await expect(page.getByRole("table", { name: "Entities for Device 1", exact: true })).toBeVisible();
  await expect(page.locator(".sensor-row").first()).toHaveAttribute("data-entity", "sensor.test_100");
  await page.getByRole("button", { name: "Select Device 0", exact: true }).click();
  await expect(page.locator(".sensor-row").first()).toHaveAttribute("data-entity", "sensor.test_50");
  await page.getByRole("button", { name: "Previous page", exact: true }).click();
  await page.getByRole("button", { name: "Configure Sensor 0 condition", exact: true }).click();
  await expect(page.getByLabel("Threshold for Sensor 0", { exact: true })).toHaveValue("42");
  await page.getByRole("button", { name: "Close Sensor 0 editor", exact: true }).click();
  await page.getByLabel("Search entities", { exact: true }).fill("no-match");
  await expect(page.getByText("No entities match your filters.")).toBeVisible();
  await expect(navigation.getByRole("button")).toHaveCount(20);
  await expect(page.getByRole("button", { name: "Select Device 0", exact: true })).toHaveAttribute("aria-current", "true");
  await page.getByLabel("Search entities", { exact: true }).fill("");
  await page.getByLabel("Search groups", { exact: true }).fill("Device 1");
  await expect(page.getByRole("heading", { name: "Device 0", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Select Device 1", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Device 1", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const stacked = await page.locator(".inventory-workspace").evaluate(element => ({
    navigationBottom: element.querySelector(".group-navigation")!.getBoundingClientRect().bottom,
    paneTop: element.querySelector(".entity-pane")!.getBoundingClientRect().top,
  }));
  expect(stacked.paneTop).toBeGreaterThanOrEqual(stacked.navigationBottom);
  expect(await page.locator("body").evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(390);
  await expectPageScrolling();
  expect(payloadSizes[0]).toBe(0);
  expect(Math.max(...payloadSizes)).toBe(50);
});

test("trash icon opens no-typing confirmation, cancellation is safe and failure can retry", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 2,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: [
      { entity_id: "sensor.battery", name: "Battery", state: "20", unit: "%", kind: "numeric", options: [], device: "Hallway", integration: "mqtt", present: true, last_seen: "2026-01-01T00:00:00Z", rule: {
        kind: "numeric", operator: ">=", value: "20", interval: 60, monitor_id: 1,
        status: "synced", error: null, deleting: false, uncertain_create: false, query: "state", url: "http://ha/api/states/sensor.battery",
      } },
      { entity_id: "binary_sensor.door", name: "Door", state: "off", unit: null, kind: "enum", options: ["on", "off"], device: "Hallway", integration: "mqtt", present: false, last_seen: "", rule: null },
    ],
  };
  let deletions = 0;
  await page.route("**/api/**", async route => {
    if (route.request().method() === "DELETE") {
      expect(new URL(route.request().url()).pathname).toBe("/api/sensors/sensor.battery");
      expect(route.request().postDataJSON()).toEqual({ confirmation: "sensor.battery" });
      deletions += 1;
      if (deletions === 1) {
        data.items[0]!.rule = null;
        await route.fulfill({ status: 503, json: {
          status: "error", code: "dependency_not_ready",
          error: "Kuma monitor is removed, but HA cleanup failed: administrator permissions required. The sensor remains for retry.",
        } });
        return;
      }
      data.items = data.items.filter(sensor => sensor.entity_id !== "sensor.battery");
      data.total = data.items.length;
    }
    await route.fulfill({ json: dashboardResponse(data, route.request()) });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
  await expect(page.getByRole("button", { name: "Select Hallway", exact: true }).locator(".group-item-count")).toHaveText("1 / 2");
  await expect(page.getByRole("button", { name: "Select Hallway", exact: true }).locator(".group-missing-icon")).toHaveAttribute("title", "1 missing in HA");
  await expect(page.locator('[data-entity="sensor.battery"] .row-action-buttons button')).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Delete Battery from HA", exact: true }).locator(".v-icon"))
    .toHaveCSS("color", "rgb(239, 68, 68)");
  await page.getByRole("button", { name: "Delete Battery from HA", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Delete Battery?", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("sensor.battery");
  await expect(dialog).toContainText("Active integrations may recreate");
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel deleting Battery", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(deletions).toBe(0);
  await expect(page.getByRole("button", { name: "Delete Battery from HA", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Delete Battery from HA", exact: true }).click();
  const confirm = page.getByRole("button", { name: "Permanently delete Battery from HA", exact: true });
  await expect(confirm).toBeEnabled();
  expect(deletions).toBe(0);
  await confirm.click();
  await expect(dialog.getByRole("alert")).toContainText("Kuma monitor is removed");
  await expect(page.locator('[data-entity="sensor.battery"]')).toContainText("Not monitored");
  await expect(page.getByRole("button", { name: "Select Hallway", exact: true }).locator(".group-item-count")).toHaveText("0 / 2");
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.locator('[data-entity="sensor.battery"]')).toHaveCount(0);
  await expect(page.locator('[data-entity="binary_sensor.door"]')).toHaveCount(1);
  await expect(dialog).toHaveCount(0);
  expect(deletions).toBe(2);
  await page.getByRole("combobox", { name: "Group by", exact: true }).press("ArrowDown");
  await page.getByRole("option", { name: "Integration", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Select an integration", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Select mqtt", exact: true }).click();
  await expect(page.getByRole("table", { name: "Entities for mqtt", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("combobox", { name: "Sensor availability", exact: true }).press("ArrowDown");
  await page.getByRole("option", { name: "Missing in HA", exact: true }).click();
  await expect(page.getByRole("button", { name: "Select mqtt", exact: true }).locator(".group-item-count")).toHaveText("0 / 1");
});

for (const fromHome of [false, true]) {
  test(`local recovery from ${fromHome ? "home" : "a group"} confirms, reports failure and clears only configuration`, async ({ page }) => {
    const data: Inventory = {
      status: "ok", total: 2,
      sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
      items: [
        {
          entity_id: "sensor.battery", name: "Battery", state: "20", unit: "%",
          kind: "numeric", options: [], device: "Hallway", integration: "mqtt",
          present: true, last_seen: "",
          rule: {
            kind: "numeric", operator: ">", value: "20", interval: 60, monitor_id: null,
            status: "error", error: "Kuma sync failed", deleting: true,
            uncertain_create: fromHome, query: "state", url: "http://ha/api/states/sensor.battery",
          },
        },
        {
          entity_id: "binary_sensor.door", name: "Door", state: "off", unit: null,
          kind: "enum", options: ["off", "on"], device: "Hallway", integration: "mqtt",
          present: true, last_seen: "", rule: null,
        },
      ],
    };
    let clears = 0;
    if (fromHome) await page.setViewportSize({ width: 390, height: 844 });
    await page.route("**/api/**", async route => {
      if (route.request().method() !== "GET") {
        expect(route.request().method()).toBe("DELETE");
        expect(new URL(route.request().url()).pathname).toBe("/api/sensors/sensor.battery/rule/local");
        expect(route.request().postDataJSON()).toEqual({ confirmation: "sensor.battery" });
        clears += 1;
        if (clears === 1) {
          await route.fulfill({ status: 503, json: {
            status: "error", code: "dependency_not_ready", error: "Database unavailable",
          } });
          return;
        }
        data.items[0]!.rule = null;
      }
      await route.fulfill({ json: dashboardResponse(data, route.request()) });
    });
    await page.goto("/");
    if (!fromHome) await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
    if (fromHome) {
      await page.getByRole("button", { name: "Configured sensors", exact: true }).click();
      await expect(page.locator(".monitor-status")).toHaveText("Removing");
      await expect(page.locator(".quickstats-background .stat-value")).toHaveText(["2", "0", "0", "1"]);
      await expect(page.locator(".entity-results")).toHaveCount(0);
      await page.getByLabel("Search entities", { exact: true }).fill("no-match");
      await expect(page.locator(".sensor-row")).toHaveCount(0);
      await expect(page.getByLabel("Search entities", { exact: true })).toBeVisible();
      await expect(page.getByText("No entities match your filters.", { exact: true })).toBeVisible();
      await page.getByLabel("Search entities", { exact: true }).fill("");
      await expect(page.locator(".monitor-status")).toHaveText("Removing");
    }
    await page.getByRole("button", { name: "Details for Battery", exact: true }).click();
    const override = page.getByRole("button", { name: "Clear local monitor configuration for Battery", exact: true });
    await expect(override).toBeVisible();
    await override.click();
    const dialog = page.getByRole("dialog", { name: "Clear local configuration for Battery?", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("sensor.battery");
    await expect(dialog).toContainText("No requests will be sent to Home Assistant or Uptime Kuma");
    await expect(dialog).toContainText("avoid duplicate monitors");
    expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
    await page.getByRole("button", { name: "Cancel clearing local configuration for Battery", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(override).toBeFocused();
    expect(clears).toBe(0);
    await override.click();
    const confirm = page.getByRole("button", { name: "Confirm clearing local configuration for Battery", exact: true });
    await confirm.click();
    await expect(dialog).toContainText("Database unavailable");
    await expect(confirm).toBeEnabled();
    expect(data.items[0]!.rule).not.toBeNull();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(clears).toBe(2);
    if (fromHome) {
      await expect(page.getByRole("heading", { name: "Select a device", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
    }
    await expect(page.locator(".sensor-row")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Configure Battery condition", exact: true })).toBeVisible();
    await expect(page.locator('[data-entity="sensor.battery"]')).toContainText("Not monitored");
    await expect(page.getByRole("button", { name: "Select Hallway", exact: true }).locator(".group-item-count")).toHaveText("0 / 2");
    await page.reload();
    await expect(page.getByRole("button", { name: "Configure Battery condition", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Details for Battery", exact: true }).click();
    await expect(override).toHaveCount(0);
  });
}

test("deleting the last entity in the selected group clears the right pane without selecting another group", async ({ page }) => {
  const data: Inventory = {
    status: "ok", total: 2,
    sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    items: [
      { entity_id: "sensor.battery", name: "Battery", state: "20", unit: "%", kind: "numeric", options: [], device: "Hallway", integration: "mqtt", present: true, last_seen: "", rule: null },
      { entity_id: "sensor.temperature", name: "Temperature", state: "20", unit: "C", kind: "numeric", options: [], device: "Kitchen", integration: "mqtt", present: true, last_seen: "", rule: null },
    ],
  };
  await page.route("**/api/**", async route => {
    if (route.request().method() === "DELETE") {
      data.items = data.items.filter(sensor => sensor.entity_id !== "sensor.battery");
      data.total = data.items.length;
    }
    await route.fulfill({ json: dashboardResponse(data, route.request()) });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Select Hallway", exact: true }).click();
  await page.getByRole("button", { name: "Delete Battery from HA", exact: true }).click();
  await page.getByRole("button", { name: "Permanently delete Battery from HA", exact: true }).click();
  await expect(page.getByRole("button", { name: "Select Hallway", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Select a device", exact: true })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await page.getByRole("button", { name: "Select Kitchen", exact: true }).click();
  await expect(page.getByRole("table", { name: "Entities for Kitchen", exact: true })).toContainText("Temperature");
});

test("backend failure is visible", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({
    status: 503, json: { status: "error", code: "dependency_not_ready", error: "HA unavailable" },
  }));
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("HA unavailable");
});

test("saved theme preference is honored without a toggle and the mobile layout fits", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({
    json: dashboardResponse({
      status: "ok", total: 0, items: [],
      sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    }, route.request()),
  }));
  await page.goto("/");
  await expect(page.locator(".v-application")).toHaveClass(/v-theme--sensorDark/);
  await expect(page.getByRole("button", { name: /Switch to .* theme/ })).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("sensor-theme", "sensorLight"));
  await page.reload();
  await expect(page.locator(".v-application")).toHaveClass(/v-theme--sensorLight/);
  await page.reload();
  await expect(page.locator(".v-application")).toHaveClass(/v-theme--sensorLight/);
  await page.setViewportSize({ width: 390, height: 844 });
  const setup = page.getByRole("button", { name: "Open setup menu", exact: true });
  await expect(setup).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main navigation", exact: true })).toHaveCount(0);
  await setup.click();
  await expect(page.getByRole("navigation", { name: "Setup", exact: true })).toBeVisible();
  const width = await page.locator("body").evaluate(element => element.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  await expect(page.getByRole("heading", { name: "Sensor monitors" })).toBeVisible();
});
