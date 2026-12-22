import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { GENERATED, generated } from "../../scripts/page-comments/build.js";

it("the script the kit exports is built from ./page/ as it is now (npm run page-comments:build)", async () => {
  expect(readFileSync(GENERATED, "utf8")).toBe(await generated());
});
