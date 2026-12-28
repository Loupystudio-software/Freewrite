// Tests the update check's version order and channels
// (apps/web/src/features/version/releases.ts) and the weekly release naming
// (scripts/release.cjs beta). No network: releases are made up here.
// Run: node scripts/test-updates.cjs
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../apps/web/src/features/version/releases.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const mod = { exports: {} };
new Function("module", "exports", outputText)(mod, mod.exports);
const { parseVersion, compareVersions, releaseChannel, findUpdate } = mod.exports;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const cmp = (a, b) => Math.sign(compareVersions(parseVersion(a), parseVersion(b)));

test("parses Freewrite versions and rejects others", () => {
  for (const v of ["0.1.49", "v0.1.49n2", "0.1.49b", "0.1.49f2", "1.0.3f10"]) assert.ok(parseVersion(v), v);
  for (const v of ["alpha", "0.1", "0.1.49n", "0.1.49f", "0.1.49-beta", ""]) assert.strictEqual(parseVersion(v), null, v);
});

test("orders nightlies, weekly beta, old letters and fixes", () => {
  const order = ["0.1.48f3", "0.1.49n1", "0.1.49n2", "0.1.49n10", "0.1.49", "0.1.49b", "0.1.49c", "0.1.49f1", "0.1.49f2", "0.1.49f10", "0.1.50n1", "0.1.50", "0.2.1", "1.0.1"];
  for (let i = 0; i + 1 < order.length; i++) assert.strictEqual(cmp(order[i], order[i + 1]), -1, `${order[i]} < ${order[i + 1]}`);
  assert.strictEqual(cmp("v0.1.49f2", "0.1.49f2"), 0);
});

const rel = (tag, extra = {}) => ({
  tag_name: tag,
  name: `Freewrite ${tag}`,
  body: "",
  html_url: `https://example.test/${tag}`,
  draft: false,
  prerelease: false,
  published_at: null,
  ...extra,
});

test("sorts releases into channels", () => {
  assert.strictEqual(releaseChannel(rel("v0.1.49n3", { prerelease: true })), "nightly");
  assert.strictEqual(releaseChannel(rel("v0.1.49n3")), "nightly");
  assert.strictEqual(releaseChannel(rel("v0.1.49b", { body: "Weekly beta **0.1.49b** of Freewrite" })), "beta");
  assert.strictEqual(releaseChannel(rel("v0.1.50", { name: "Freewrite 0.1.50 (beta)" })), "beta");
  assert.strictEqual(releaseChannel(rel("v0.1.50f1", { name: "Freewrite 0.1.50f1 (beta fix)" })), "beta");
  assert.strictEqual(releaseChannel(rel("v1.0.1")), "stable");
  assert.strictEqual(releaseChannel(rel("alpha", { prerelease: true })), null);
  assert.strictEqual(releaseChannel(rel("v0.1.51", { draft: true })), null);
});

const releases = [
  rel("v0.1.50n2", { prerelease: true }),
  rel("v0.1.50n1", { prerelease: true }),
  rel("v0.1.49f1", { name: "Freewrite 0.1.49f1 (beta fix)" }),
  rel("v0.1.49b", { body: "Weekly beta **0.1.49b** of Freewrite" }),
  rel("v0.1.48", { name: "Freewrite 0.1.48" }),
  rel("alpha", { prerelease: true }),
];

test("each channel finds its newest release", () => {
  assert.strictEqual(findUpdate(releases, "0.1.40", "nightly").version, "0.1.50n2");
  assert.strictEqual(findUpdate(releases, "0.1.40", "beta").version, "0.1.49f1");
  assert.strictEqual(findUpdate(releases, "0.1.40", "stable").version, "0.1.48");
  assert.strictEqual(findUpdate(releases, "0.1.40", "beta").url, "https://example.test/v0.1.49f1");
});

test("nothing when already up to date or newer", () => {
  assert.strictEqual(findUpdate(releases, "0.1.49f1", "beta"), null);
  assert.strictEqual(findUpdate(releases, "0.1.50n2", "nightly"), null);
  assert.strictEqual(findUpdate(releases, "0.1.50n1", "beta"), null);
  assert.strictEqual(findUpdate(releases, "0.1.49b", "beta").version, "0.1.49f1");
  assert.strictEqual(findUpdate(releases, "0.1.49f1", "nightly").version, "0.1.50n2");
});

test("an unknown running version still finds the newest release", () => {
  assert.strictEqual(findUpdate(releases, "unknown", "beta").version, "0.1.49f1");
});

// Weekly naming, against a throwaway git repository with made-up tags.
const { execFileSync } = require("child_process");
const os = require("os");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fw-release-"));
const git = (...args) => execFileSync("git", args, { cwd: tmp, encoding: "utf8" });
git("init", "-q");
git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x");
const release = (date, channel = "beta") => {
  const out = execFileSync(process.execPath, [path.join(__dirname, "release.cjs"), channel, "--date", date], {
    cwd: tmp,
    encoding: "utf8",
  });
  return /^version=(.*)$/m.exec(out)[1];
};
const MONDAY_WEEK_50_ENDS = "2026-12-13T23:00:00Z"; // Monday 00:00 in Paris after week 50

test("first release of a week is plain, later ones are fixes", () => {
  assert.strictEqual(release(MONDAY_WEEK_50_ENDS), "0.1.50");
  git("tag", "v0.1.50");
  assert.strictEqual(release(MONDAY_WEEK_50_ENDS), "0.1.50f1");
  git("tag", "v0.1.50f1");
  assert.strictEqual(release(MONDAY_WEEK_50_ENDS), "0.1.50f2");
});

test("old letter releases count, fixes follow them", () => {
  git("tag", "v0.1.49b");
  assert.strictEqual(release("2026-12-06T23:00:00Z"), "0.1.49f1");
});

test("0.2 starts with week 1 of 2027, after the last 0.1 beta", () => {
  assert.strictEqual(release("2027-01-03T08:00:00Z", "nightly"), "0.1.53n1"); // Sunday, still week 53
  assert.strictEqual(release("2027-01-03T23:00:00Z"), "0.1.53"); // Monday 00:00 in Paris: names the week that ended
  assert.strictEqual(release("2027-01-04T08:00:00Z", "nightly"), "0.2.1n1");
  assert.strictEqual(release("2027-01-10T23:00:00Z"), "0.2.1");
  assert.strictEqual(cmp("0.1.53f1", "0.2.1n1"), -1);
});
fs.rmSync(tmp, { recursive: true, force: true });

// One-click update: electron-updater compares installer versions as semver.
const { installerVersion } = require("./version.cjs");
const semverCmp = (a, b) => {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return Math.sign(pa[i] - pb[i]);
  return 0;
};

test("installer versions are plain semver in the same order as releases", () => {
  const order = ["0.1.48f3", "0.1.49n1", "0.1.49n2", "0.1.49n10", "0.1.49", "0.1.49b", "0.1.49c", "0.1.49f1", "0.1.49f2", "0.1.49f10", "0.1.50n1", "0.1.50", "0.2.1", "1.0.1"];
  for (const v of order) assert.match(installerVersion(v), /^\d+\.\d+\.\d+$/, v);
  for (let i = 0; i + 1 < order.length; i++) {
    const [a, b] = [installerVersion(order[i]), installerVersion(order[i + 1])];
    assert.strictEqual(semverCmp(a, b), -1, `${order[i]} (${a}) < ${order[i + 1]} (${b})`);
    assert.strictEqual(semverCmp(a, b), cmp(order[i], order[i + 1]), `same order as the update check: ${order[i]}`);
  }
  assert.strictEqual(installerVersion("0.1.49n2"), "0.1.49002");
  assert.strictEqual(installerVersion("v0.1.49"), "0.1.49300");
  assert.strictEqual(installerVersion("0.1.49f2"), "0.1.49402");
});

test("installer versions fit Windows version fields and beat the old ones", () => {
  assert.ok(Number(installerVersion("0.1.53f599").split(".")[2]) <= 65535);
  // Builds before this scheme reported 0.1.<week>: every new release is newer.
  assert.strictEqual(semverCmp(installerVersion("0.1.49n1"), "0.1.49"), 1);
  assert.strictEqual(semverCmp(installerVersion("0.1.50n1"), "0.1.49"), 1);
});

console.log(`\n${passed} tests passed`);
