#!/usr/bin/env node
// Freewrite version: Major.Minor.Week, plus "nN" for the Nth nightly of that week
// or "fN" for the Nth fix of that week's beta.
//   0.1.49    a build made during ISO week 49
//   0.1.49n2  the second nightly build of week 49
//   0.1.49f2  the second fix of the week 49 beta
//   0.1.49b   older scheme: a second release of week 49 took a letter
//
// Major and minor live in /version.json. Its optional "next" entry switches them
// from the start of an ISO week ("from": "2027-W01"). Raise the minor (or major)
// for week 1 of every ISO year: weeks restart at 1 then, so without a raise the
// new builds would sort below the old ones and nobody would be offered them.
//
// Release source archives also pin the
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
//   node scripts/version.cjs --semver        print the installer version (see installerVersion)
//   node scripts/version.cjs --write <file>  write {"version": "..."} to <file>
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

/** ISO 8601 year and week number (1-53) of a date, in UTC. */
function isoYearWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7; // Monday = 1 ... Sunday = 7
  d.setUTCDate(d.getUTCDate() + 4 - day); // Thursday of this week decides the year
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return { year: d.getUTCFullYear(), week: Math.ceil(((d - yearStart) / 86400000 + 1) / 7) };
}

/** ISO 8601 week number (1-53) of a date, in UTC. */
function isoWeek(date = new Date()) {
  return isoYearWeek(date).week;
}

function readVersionFile() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8"));
}

function baseVersion(date = new Date()) {
  const file = readVersionFile();
  const { year, week } = isoYearWeek(date);
  let { major, minor } = file;
  if (file.next) {
    const from = /^(\d{4})-W(\d{2})$/.exec(file.next.from);
    if (!from) throw new Error(`version.json: "next.from" must look like 2027-W01, not ${file.next.from}`);
    if (year * 100 + week >= Number(from[1]) * 100 + Number(from[2])) ({ major, minor } = file.next);
  }
  return `${major}.${minor}.${week}`;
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

/**
 * Installer version: the Freewrite version as a plain semver that grows with
 * every release, as the one-click updater (electron-updater) compares them and
 * Windows needs numbers. Major and minor stay; the patch is week * 1000 plus
 * the place of the release in its week, in the order releases come out
 * (apps/web/src/features/version/releases.ts compareVersions):
 *   0.1.49n2  -> 0.1.49002   nightlies: + N (1-299)
 *   0.1.49    -> 0.1.49300   the weekly beta
 *   0.1.49b   -> 0.1.49302   old letter releases: + 300 + letter (a = 1)
 *   0.1.49f2  -> 0.1.49402   fixes: + 400 + N (1-599)
 * The largest patch, 53999, fits Windows' 16-bit version fields.
 */
function installerVersion(version) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:n(\d+)|f(\d+)|([a-z]))?$/.exec(String(version).trim());
  if (!m) return "0.0.0";
  const [, major, minor, week, nightly, fix, letter] = m;
  let place = 300;
  if (nightly) place = Math.min(Number(nightly), 299);
  else if (fix) place = 400 + Math.min(Number(fix), 599);
  else if (letter) place = 300 + (letter.charCodeAt(0) - 96);
  return `${Number(major)}.${Number(minor)}.${Number(week) * 1000 + place}`;
}

// Older name, kept for callers.
const semverPart = installerVersion;

module.exports = { isoWeek, baseVersion, getVersion, installerVersion, semverPart, readVersionFile };

if (require.main === module) {
  const args = process.argv.slice(2);
  const version = getVersion();
  if (args[0] === "--write") {
    const file = path.resolve(args[1]);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ version }, null, 2) + "\n");
  } else if (args[0] === "--semver") {
    process.stdout.write(installerVersion(version) + "\n");
  } else {
    process.stdout.write(version + "\n");
  }
}
