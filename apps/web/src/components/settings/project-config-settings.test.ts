import { expect, test } from "bun:test";

import { parseList } from "./project-config-settings";

test("list rows read names, or quoted single characters", () => {
  expect(parseList(" proof , theorem,,")).toEqual(["proof", "theorem"]);
  expect(parseList('" " ","', true)).toEqual([" ", ","]);
  expect(parseList('"\\"" "a"', true)).toEqual(['"', "a"]);
  expect(parseList('" " , x', true)).toMatch(/double quotes/);
  expect(parseList('"\\q"', true)).toMatch(/double quotes/);
});
