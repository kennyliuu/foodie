import assert from "node:assert/strict";
import test from "node:test";
import { CUISINES, CUISINE_NAMES } from "../lib/cuisines.js";

test("eight cuisines include Vietnamese mapped to Places type", () => {
  assert.deepEqual(CUISINE_NAMES, ["台式", "日式", "西式", "韓式", "泰式", "粵式", "火鍋", "越式"]);
  assert.deepEqual(CUISINES["越式"], ["vietnamese_restaurant"]);
});
