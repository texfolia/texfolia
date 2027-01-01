import { expect, test } from "bun:test";

import {
  annualSavingPercent,
  formatCompileDuration,
  formatPrice,
  formatStorageBytes,
  formatUsdFromNanos,
  monthlyUsd,
  plans,
} from "./pricing.ts";

test("formats storage across units", () => {
  expect(formatStorageBytes(0)).toBe("0 B");
  expect(formatStorageBytes(12_800)).toBe("13 KB");
  expect(formatStorageBytes(12.4 * 1024 * 1024)).toBe("12.4 MB");
  expect(formatStorageBytes(2.5 * 1024 * 1024 * 1024)).toBe("2.5 GB");
});

test("formats money and compile time", () => {
  expect(formatUsdFromNanos(400_000_000)).toBe("$0.40");
  expect(formatPrice(5000)).toBe("$5,000");
  expect(formatPrice(0.1)).toBe("$0.10");
  expect(formatCompileDuration(0)).toBe("0 min");
  expect(formatCompileDuration(480)).toBe("8 min");
  expect(formatCompileDuration(3600)).toBe("1 hr");
  expect(formatCompileDuration(4)).toBe("4 sec");
  expect(formatCompileDuration(7500)).toBe("2 hr 5 min");
  expect(formatUsdFromNanos(3_000_000)).toBe("<$0.01");
});

test("a year saves the same on each paid plan, and comes to whole dollars a month", () => {
  for (const id of ["pro", "team"] as const) {
    const { month, year } = plans[id].usd;
    expect(100 - (100 * year) / (12 * month)).toBe(annualSavingPercent);
    expect(Number.isInteger(monthlyUsd(id, "year"))).toBe(true);
  }
});
