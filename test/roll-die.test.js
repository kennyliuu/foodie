import assert from "node:assert/strict";
import test from "node:test";
import { ROLL_CUISINES, buildBipyramid } from "../lib/roll-die.js";

test("dice page lists fourteen meal types with Japanese split", () => {
  assert.equal(ROLL_CUISINES.length, 14);
  assert.deepEqual(ROLL_CUISINES, [
    "台式",
    "港式",
    "粵式",
    "麵店",
    "居酒屋",
    "定食",
    "咖哩",
    "韓式",
    "泰式",
    "越式",
    "義式",
    "牛排",
    "餐酒館",
    "火鍋",
  ]);
  assert.equal(ROLL_CUISINES.includes("日式"), false);
});

test("metal die has one congruent face per meal type", () => {
  const die = buildBipyramid(ROLL_CUISINES.length / 2, 100);
  assert.equal(die.faces.length, ROLL_CUISINES.length);
  const areas = die.faces.map((face) => {
    assert.equal(face.vertices.length, 3);
    const [a, b, c] = face.vertices;
    const ab = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const bc = Math.hypot(b.x - c.x, b.y - c.y, b.z - c.z);
    const ca = Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z);
    return { ab, bc, ca };
  });
  for (const face of areas) {
    assert.ok(Math.abs(face.ab - areas[0].ab) < 1e-6);
    assert.ok(Math.abs(face.bc - areas[0].bc) < 1e-6);
    assert.ok(Math.abs(face.ca - areas[0].ca) < 1e-6);
  }
});
