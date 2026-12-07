#!/usr/bin/env node
// Freewrite version: Major.Minor.Week, plus "nN" for the Nth nightly of that week
// or "fN" for the Nth fix of that week's beta.
//   0.1.49    a build made during ISO week 49
//   0.1.49n2  the second nightly build of week 49
//   0.1.49f2  the second fix of the week 49 beta
//   0.1.49b   older scheme: a second release of week 49 took a letter
//
// Major and minor live in /version.json. Release source archives also pin the
// exact version there ("version"), so running them from source reports the
// version they were released as. The week is the ISO 8601 week number of
// the build date. Builds read the version from here, so every part of the app
// (web client, desktop app, its built-in server, the standalone server) agrees.
//
// Environment overrides:
//   FREEWRITE_VERSION  use this exact version (the release workflows set it).
//   FREEWRITE_NIGHTLY  nightly number N: appends "nN" to the computed version.
//
// CLI:
//   node scripts/version.cjs                 print the version
//   node scripts/version.cjs --semver        print Major.Minor.Week only (for installers)
//   node scripts/version.cjs --write <file>  write {"version": "..."} to <file>
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

/** ISO 8601 week number (1-53) of a date, in UTC. */
function isoWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7; // Monday = 1 ... Sunday = 7
  d.setUTCDate(d.getUTCDate() + 4 - day); // Thursday of this week decides the year
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

function readVersionFile() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8"));
}

function baseVersion(date = new Date()) {
  const { major, minor } = readVersionFile();
  return `${major}.${minor}.${isoWeek(date)}`;
}

function getVersion(date = new Date()) {
  const fixed = (process.env.FREEWRITE_VERSION || "").trim();
  if (fixed) return fixed;
  const pinned = String(readVersionFile().version || "").trim();
  if (pinned) return pinned;
  const nightly = Number(process.env.FREEWRITE_NIGHTLY);
  const base = baseVersion(date);
  return Number.isInteger(nightly) && nightly > 0 ? `${base}n${nightly}` : base;
}

/** "0.1.49n2" -> "0.1.49": the numeric part, valid semver, for installers. */
function semverPart(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : "0.0.0";
}

module.exports = { isoWeek, baseVersion, getVersion, semverPart, readVersionFile };

if (require.main === module) {
  const args = process.argv.slice(2);
  const version = getVersion();
  if (args[0] === "--write") {
    const file = path.resolve(args[1]);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ version }, null, 2) + "\n");
  } else if (args[0] === "--semver") {
    process.stdout.write(semverPart(version) + "\n");
  } else {
    process.stdout.write(version + "\n");
  }
}
