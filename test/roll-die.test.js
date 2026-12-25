import assert from "node:assert/strict";
import test from "node:test";
import { ROLL_CUISINES, buildDodecahedron } from "../lib/roll-die.js";

test("roll page lists twelve split meal types", () => {
  assert.equal(ROLL_CUISINES.length, 12);
  assert.deepEqual(ROLL_CUISINES, [
    "台式",
    "港式",
    "粵式",
    "麵店",
    "日式",
    "韓式",
    "泰式",
    "越式",
    "義式",
    "牛排",
    "餐酒館",
    "火鍋",
  ]);
});

test("metal die is a dodecahedron with one face per meal type", () => {
  const die = buildDodecahedron(100);
  assert.equal(die.vertices.length, 20);
  assert.equal(die.faces.length, ROLL_CUISINES.length);
  for (const face of die.faces) {
    assert.equal(face.vertices.length, 5);
    const radii = face.vertices.map((vertex) => Math.hypot(vertex.x, vertex.y, vertex.z));
    for (const radius of radii) assert.ok(Math.abs(radius - 100) < 1e-6);
    const edge = Math.hypot(
      face.vertices[0].x - face.vertices[1].x,
      face.vertices[0].y - face.vertices[1].y,
      face.vertices[0].z - face.vertices[1].z,
    );
    for (let index = 0; index < 5; index += 1) {
      const next = face.vertices[(index + 1) % 5];
      const current = face.vertices[index];
      const length = Math.hypot(current.x - next.x, current.y - next.y, current.z - next.z);
      assert.ok(Math.abs(length - edge) < 1e-6);
    }
  }
});
