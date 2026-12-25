export const ROLL_CUISINES = [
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
];

const PHI = (1 + Math.sqrt(5)) / 2;

function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function length(a) {
  return Math.hypot(a.x, a.y, a.z);
}

function norm(a) {
  const size = length(a) || 1;
  return scale(a, 1 / size);
}

function rawVertices() {
  const vertices = [];
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) vertices.push({ x, y, z });
    }
  }
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      vertices.push({ x: 0, y: a / PHI, z: b * PHI });
      vertices.push({ x: a / PHI, y: b * PHI, z: 0 });
      vertices.push({ x: a * PHI, y: 0, z: b / PHI });
    }
  }
  return vertices;
}

function distance(a, b) {
  return length(sub(a, b));
}

function edgeLength(vertices) {
  let shortest = Infinity;
  for (let i = 0; i < vertices.length; i += 1) {
    for (let j = i + 1; j < vertices.length; j += 1) {
      shortest = Math.min(shortest, distance(vertices[i], vertices[j]));
    }
  }
  return shortest;
}

function neighbors(vertices, edge) {
  return vertices.map((vertex, index) =>
    vertices
      .map((other, otherIndex) => ({ otherIndex, gap: distance(vertex, other) }))
      .filter((item) => item.otherIndex !== index && Math.abs(item.gap - edge) < 1e-6)
      .map((item) => item.otherIndex),
  );
}

function cycleKey(cycle) {
  const rotations = [];
  for (const sequence of [cycle, [...cycle].reverse()]) {
    for (let start = 0; start < sequence.length; start += 1) {
      rotations.push([...sequence.slice(start), ...sequence.slice(0, start)].join(","));
    }
  }
  return rotations.sort()[0];
}

function findFaces(vertices) {
  const edge = edgeLength(vertices);
  const graph = neighbors(vertices, edge);
  const found = new Map();

  function walk(path) {
    if (path.length === 5) {
      if (graph[path[4]].includes(path[0]) && !path.slice(1).includes(path[0])) {
        const key = cycleKey(path);
        if (!found.has(key)) found.set(key, [...path]);
      }
      return;
    }
    for (const next of graph[path[path.length - 1]]) {
      if (path.includes(next)) continue;
      walk([...path, next]);
    }
  }

  for (let start = 0; start < vertices.length; start += 1) {
    for (const next of graph[start]) walk([start, next]);
  }

  return [...found.values()]
    .map((cycle) => {
      const faceVertices = cycle.map((index) => vertices[index]);
      const normal = norm(
        cross(sub(faceVertices[1], faceVertices[0]), sub(faceVertices[2], faceVertices[0])),
      );
      const center = scale(
        faceVertices.reduce((sum, vertex) => add(sum, vertex), { x: 0, y: 0, z: 0 }),
        1 / faceVertices.length,
      );
      const outward = dot(normal, center) >= 0 ? normal : scale(normal, -1);
      const ordered = dot(normal, center) >= 0 ? faceVertices : [...faceVertices].reverse();
      return { normal: outward, center, vertices: ordered };
    })
    .filter((face) => {
      const others = vertices.filter(
        (vertex) => !face.vertices.some((item) => distance(item, vertex) < 1e-6),
      );
      return others.every((vertex) => dot(sub(vertex, face.center), face.normal) < -1e-6);
    });
}

export function buildDodecahedron(circumradius) {
  const scaleFactor = circumradius / Math.sqrt(3);
  const vertices = rawVertices().map((vertex) => scale(vertex, scaleFactor));
  const faces = findFaces(vertices).map((face) => {
    const radius = length(sub(face.vertices[0], face.center));
    return { ...face, radius };
  });
  return { vertices, faces };
}

export function localPentagon(radius) {
  return Array.from({ length: 5 }, (_, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / 5;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, z: 0 };
  });
}

function makeFace(vertices) {
  const center = scale(
    vertices.reduce((sum, vertex) => add(sum, vertex), { x: 0, y: 0, z: 0 }),
    1 / vertices.length,
  );
  let ordered = [...vertices];
  let normal = norm(cross(sub(ordered[1], ordered[0]), sub(ordered[2], ordered[0])));
  if (dot(normal, center) < 0) {
    ordered = [...ordered].reverse();
    normal = scale(normal, -1);
  }
  const radius = Math.max(...ordered.map((vertex) => length(sub(vertex, center))));
  return { vertices: ordered, center, normal, radius };
}

export function buildBipyramid(sides, radius) {
  const vertices = [];
  for (let index = 0; index < sides; index += 1) {
    const angle = (index / sides) * Math.PI * 2 - Math.PI / 2;
    vertices.push({
      x: Math.cos(angle) * radius,
      y: 0,
      z: Math.sin(angle) * radius,
    });
  }
  const pole = radius * 1.08;
  const top = { x: 0, y: pole, z: 0 };
  const bottom = { x: 0, y: -pole, z: 0 };
  vertices.push(top, bottom);
  const faces = [];
  for (let index = 0; index < sides; index += 1) {
    const current = vertices[index];
    const next = vertices[(index + 1) % sides];
    faces.push(makeFace([top, current, next]));
    faces.push(makeFace([bottom, next, current]));
  }
  return { vertices, faces };
}
