import { expect, test } from "bun:test";

import { formatUsd } from "./usage-format";

test("formatUsd rounds to whole dollars and keeps small amounts", () => {
  expect(formatUsd(24, 0)).toBe("$24");
  expect(formatUsd(0.00315)).toBe("$0.0032");
  expect(formatUsd(1.5, 2)).toBe("$1.50");
});
