import { expect, test } from "@playwright/test";
import type { Inventory, Rule } from "../../src/types/domain";
import { dashboardResponse } from "./inventory";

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
    await expect(navigationItem.locator(".group-item-description")).toHaveText("REOLINK RLC-1224A");
    await expect(navigationItem.locator(".group-item-description")).toHaveCSS("font-size", "10px");
    const navigationLayout = await navigationItem.evaluate(element => {
      const title = element.querySelector(".group-item-title")!.getBoundingClientRect();
      const description = element.querySelector(".group-item-description")!.getBoundingClientRect();
      const count = element.querySelector(".group-item-count")!.getBoundingClientRect();
      return {
        subtitleGap: description.top - title.bottom,
        countAlignment: Math.abs(title.y + title.height / 2 - count.y - count.height / 2),
      };
    });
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
  await expect(page.locator(".selected-group-stats")).toHaveText("0 / 4 configured");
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
  await expect(page.locator(".selected-group-stats")).toHaveText("1 / 4 configured");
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
  await page.getByLabel("Search entities", { exact: true }).fill("no-match");
  await expect(page.getByText("No entities match your filters.")).toBeVisible();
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
    "Sensor", "State", "Healthy condition", "Kuma", "Last seen", "Details and cleanup",
  ]);
  await expect(page.locator(".sensor-row")).toHaveCount(50);
  await expect(page.locator(".selected-group-heading .integration-chips")).toContainText("mqtt");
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
  expect(sensorWidths.table).toBeLessThanOrEqual(sensorWidths.viewport + 1);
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
  expect(narrowWidths.table).toBeLessThanOrEqual(narrowWidths.viewport + 1);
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
  await expect(page.locator(".selected-group-stats > span")).toHaveText(["1 / 2 configured", "1 missing"]);
  await expect(page.getByRole("button", { name: "Select Hallway", exact: true }).locator(".group-missing-icon")).toHaveAttribute("title", "1 missing in HA");
  await expect(page.locator('[data-entity="sensor.battery"] .row-action-buttons button')).toHaveCount(2);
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
  await expect(page.locator(".selected-group-stats > span")).toHaveText(["0 / 2 configured", "1 missing"]);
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
  await expect(page.locator(".selected-group-stats > span")).toHaveText(["0 / 1 configured", "1 missing"]);
  await expect(page.getByRole("button", { name: "Select mqtt", exact: true }).locator(".group-item-count")).toHaveText("0 / 1");
});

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

test("theme preference persists and the single-page mobile layout fits", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({
    json: dashboardResponse({
      status: "ok", total: 0, items: [],
      sync: { last_success: null, error: null, grouping_warning: null, interval_seconds: 300 },
    }, route.request()),
  }));
  await page.goto("/");
  await expect(page.locator(".v-application")).toHaveClass(/v-theme--sensorDark/);
  const toggle = page.getByRole("button", { name: "Switch to light theme" });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".v-application")).toHaveClass(/v-theme--sensorLight/);
  await page.reload();
  await expect(page.locator(".v-application")).toHaveClass(/v-theme--sensorLight/);
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator(".v-application")).toHaveClass(/v-theme--sensorDark/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation")).toHaveCount(0);
  const width = await page.locator("body").evaluate(element => element.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  await expect(page.getByRole("heading", { name: "Sensor monitors" })).toBeVisible();
});
