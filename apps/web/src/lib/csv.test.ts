import { expect, test } from "bun:test";

import { toCsv } from "./csv.ts";

test("quotes text and keeps a spreadsheet from running it", () => {
  expect(
    toCsv([
      ["Name", "Cost"],
      ['A "big", draft', 1.5],
      ["=1+1", null],
    ]),
  ).toBe('Name,Cost\r\n"A ""big"", draft",1.5\r\n\'=1+1,');
});
