import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import jsonata from "jsonata";

const python = process.env.TEST_PYTHON ?? (process.platform === "win32"
  ? resolve("../.venv/Scripts/python.exe") : "python");
function query(kind: string, operator: string, value: string, availabilityCheck = true, valueCheck = true): string {
  return execFileSync(python, ["-c",
    "import sys; from ha_kuma_proxy.domain.conditions import Condition, expression; print(expression(Condition(kind=sys.argv[1],operator=sys.argv[2],value=sys.argv[3],availability_check=sys.argv[4]=='true',value_check=sys.argv[5]=='true')))",
    kind, operator, value, String(availabilityCheck), String(valueCheck)], { encoding: "utf8" }).trim();
}

describe("actual backend-generated Kuma JSONata", () => {
  it.each([
    [">", "19.9", false], [">", "20", false], [">", "20.1", true],
    [">=", "20", true], ["<", "19.9", true], ["<", "20", false],
    ["<=", "20", true], ["==", "20.0", true], ["!=", "20", false],
    [">=", "2e1", true], [">=", "-20", false],
  ])("numeric %s at %s is %s", async (operator, state, expected) => {
    expect(await jsonata(query("numeric", operator, "20")).evaluate({ state })).toBe(expected);
  });
  it("rejects missing, unavailable, nonnumeric and malformed states even for !=", async () => {
    const compiled = jsonata(query("numeric", "!=", "20"));
    for (const data of [{}, { state: null }, { state: 22 }, ...["unknown", "unavailable", "NaN", "Infinity", "oops", "", " 20 "].map((state) => ({ state }))]) {
      expect(await compiled.evaluate(data)).toBe(false);
    }
  });
  it("compares enums exactly, escaping expression-like values", async () => {
    const value = 'on" or true or state = "x';
    expect(await jsonata(query("enum", "==", value)).evaluate({ state: value })).toBe(true);
    expect(await jsonata(query("enum", "==", "on")).evaluate({ state: "On" })).toBe(false);
    const compiled = jsonata(query("enum", "!=", "on"));
    expect(await compiled.evaluate({ state: "off" })).toBe(true);
    expect(await compiled.evaluate({ state: "unknown" })).toBe(false);
    expect(await compiled.evaluate({ state: "unavailable" })).toBe(false);
    expect(await compiled.evaluate({})).toBe(false);
  });
  it("availability-only accepts usable states without comparing their values", async () => {
    const compiled = jsonata(query("numeric", "<", "", true, false));
    for (const state of ["on", "off", "idle", "999", "not-a-number"]) {
      expect(await compiled.evaluate({ state })).toBe(true);
    }
    for (const data of [{}, { state: null }, { state: 22 }, { state: "unknown" }, { state: "unavailable" }]) {
      expect(await compiled.evaluate(data)).toBe(false);
    }
  });
  it.each([true, false])("value checks fail unavailable states with availability check %s", async availability => {
    const numeric = jsonata(query("numeric", ">=", "20", availability));
    const state = jsonata(query("enum", "!=", "on", availability));
    expect(await numeric.evaluate({ state: "20" })).toBe(true);
    expect(await numeric.evaluate({ state: "19" })).toBe(false);
    expect(await state.evaluate({ state: "off" })).toBe(true);
    expect(await state.evaluate({ state: "on" })).toBe(false);
    for (const data of [{}, { state: null }, { state: "unknown" }, { state: "unavailable" }]) {
      expect(await numeric.evaluate(data)).toBe(false);
      expect(await state.evaluate(data)).toBe(false);
    }
  });
});
