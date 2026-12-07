// Tests grid snapping by node center and zoom anchoring
// (apps/web/src/features/canvas/grid.ts).
// Run: node scripts/test-grid.cjs
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../apps/web/src/features/canvas/grid.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const mod = { exports: {} };
new Function("module", "exports", outputText)(mod, mod.exports);
const { snapBoxCenter, snapBoxOffset, gridNudge, zoomAround } = mod.exports;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const center = (p, s) => ({ x: p.x + s.width / 2, y: p.y + s.height / 2 });

test("puts the center of a node on the grid", () => {
  const size = { width: 230, height: 74 };
  const p = snapBoxCenter({ x: 103, y: 41 }, size, 20);
  const c = center(p, size);
  assert.strictEqual(c.x % 20, 0);
  assert.strictEqual(c.y % 20, 0);
  assert.deepStrictEqual(p, { x: 105, y: 43 });
});

test("nodes of different sizes line up on their centers", () => {
  const a = { width: 220, height: 60 };
  const b = { width: 260, height: 96 };
  const pa = snapBoxCenter({ x: 0, y: 0 }, a, 20);
  const pb = snapBoxCenter({ x: -18, y: -14 }, b, 20);
  assert.deepStrictEqual(center(pa, a), center(pb, b));
});

test("snaps the corner when there is no size (node groups)", () => {
  assert.deepStrictEqual(snapBoxCenter({ x: 29, y: 31 }, null, 20), { x: 20, y: 40 });
  assert.deepStrictEqual(snapBoxCenter({ x: 29, y: 31 }, { width: 0, height: 0 }, 20), { x: 20, y: 40 });
});

test("offset is the move snapping makes, and is stable once snapped", () => {
  const size = { width: 230, height: 74 };
  const off = snapBoxOffset({ x: 103, y: 41 }, size, 20);
  assert.deepStrictEqual(off, { x: 2, y: 2 });
  assert.deepStrictEqual(snapBoxOffset({ x: 105, y: 43 }, size, 20), { x: 0, y: 0 });
});

test("keyboard nudges become whole grid steps", () => {
  assert.deepStrictEqual(gridNudge({ x: 105, y: 43 }, { x: 110, y: 43 }, 5, 20), { x: 125, y: 43 });
  assert.deepStrictEqual(gridNudge({ x: 105, y: 43 }, { x: 105, y: 23 }, 5, 20), { x: 105, y: -37 });
  assert.deepStrictEqual(gridNudge({ x: 0, y: 0 }, { x: -5, y: 0 }, 5, 20), { x: -20, y: 0 });
});

test("zoom keeps the anchor point still", () => {
  const pan = { x: 80, y: 60 };
  const anchor = { x: 400, y: 300 };
  const world = (p, z) => ({ x: (anchor.x - p.x) / z, y: (anchor.y - p.y) / z });
  for (const [z, nz] of [[1, 1.15], [1, 0.85], [0.25, 3], [2.4, 0.6]]) {
    const next = zoomAround(pan, z, nz, anchor);
    const a = world(pan, z);
    const b = world(next, nz);
    assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9, `${z} -> ${nz}`);
  }
});

console.log(`\n${passed} tests passed`);
