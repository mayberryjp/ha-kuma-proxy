import { describe, expect, it, vi } from "vitest";
import { formatTimestamp } from "@/services/dates";

describe("timestamp formatting", () => {
  it("uses local time, zero-padded fields and seconds without milliseconds", () => {
    const value = new Date(2026, 0, 2, 3, 4, 5, 987).toISOString();
    expect(formatTimestamp(value)).toBe("2026-01-02 03:04:05");
  });

  it("warns and preserves invalid input instead of rendering Invalid Date", () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(formatTimestamp("not-a-date")).toBe("not-a-date");
      expect(warning).toHaveBeenCalledOnce();
    } finally {
      warning.mockRestore();
    }
  });
});
