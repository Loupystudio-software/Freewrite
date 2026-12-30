// Tests when a paused website's picture can stay up (#185)
// (apps/web/src/features/embeds/embedIdle.ts).
// Run: node scripts/test-embed-idle.cjs
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../apps/web/src/features/embeds/embedIdle.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const mod = { exports: {} };
new Function("module", "exports", outputText)(mod, mod.exports);
const { intersect, fractionOf, isReadable, sameSpot, pictureFits } = mod.exports;

const rect = (left, top, width, height) => ({ left, top, width, height });
const whole = rect(0, 0, 1, 1);

assert.deepStrictEqual(intersect(rect(0, 0, 100, 100), rect(50, 60, 100, 100)), rect(50, 60, 50, 40));
assert.strictEqual(intersect(rect(0, 0, 100, 100), rect(100, 0, 50, 50)), null, "touching is not overlapping");
assert.deepStrictEqual(fractionOf(rect(150, 100, 100, 50), rect(100, 100, 200, 100)), rect(0.25, 0, 0.5, 0.5));

assert.ok(isReadable(rect(0, 0, 500, 360)));
assert.ok(!isReadable(rect(0, 0, 60, 40)));

// A full picture survives panning, zooming out and small zooms in.
const box = rect(100, 100, 500, 360);
assert.ok(pictureFits(whole, 500, box, box));
assert.ok(pictureFits(whole, 500, rect(-200, 0, 500, 360), rect(0, 0, 300, 360)), "half off-screen");
assert.ok(pictureFits(whole, 500, rect(0, 0, 50, 36), rect(0, 0, 50, 36)), "zoomed out");
assert.ok(pictureFits(whole, 500, rect(0, 0, 600, 432), rect(0, 0, 600, 432)), "a little larger");
assert.ok(!pictureFits(whole, 500, rect(0, 0, 1000, 720), rect(0, 0, 1000, 720)), "blurry");
assert.ok(pictureFits(whole, 500, rect(0, 0, 1000, 720), null), "off-screen never needs a new one");

// A picture of the top half fits until more of the page scrolls into view.
const topHalf = rect(0, 0, 1, 0.5);
assert.ok(pictureFits(topHalf, 500, box, rect(100, 100, 500, 180)));
assert.ok(pictureFits(topHalf, 500, box, rect(100, 150, 500, 100)));
assert.ok(!pictureFits(topHalf, 500, box, rect(100, 100, 500, 300)));

assert.ok(sameSpot(rect(0.1, 0.1, 0.2, 0.2), rect(0.105, 0.1, 0.2, 0.2), box));
assert.ok(!sameSpot(rect(0.1, 0.1, 0.2, 0.2), rect(0.2, 0.1, 0.2, 0.2), box));

console.log("embed idle: all tests passed");
