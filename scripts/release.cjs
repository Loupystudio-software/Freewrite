#!/usr/bin/env node
// Works out release versions and release notes for the GitHub workflows
// (.github/workflows/nightly.yml and beta.yml). Reads the repository's git tags.
//
//   node scripts/release.cjs nightly [--date <ISO>]
//     Next nightly of this week in Paris: 0.1.49n1, 0.1.49n2, ...
//     Prints version=, semver=, tag=, previous= lines (previous = last nightly;
//     semver = the installer version, see version.cjs installerVersion).
//
//   node scripts/release.cjs beta [--date <ISO>] [--version <X>]
//     Weekly beta for the week that ends at midnight on Sunday, Paris time. The
//     date is moved back 12 hours first, so the run at Monday 00:00 names the
//     week that just ended. The first release of a week is plain (0.1.50); later
//     ones are fixes: 0.1.50f1, 0.1.50f2. (Before fixes, a second release took a
//     letter, as 0.1.49b; those still count as releases of their week.)
//     --version uses that exact version instead.
//     previous = the last release that is not a nightly.
//
//   node scripts/release.cjs changes <from> <to>
//     Markdown list of every change in <from>..<to>: merged pull requests by
//     title, then commits pushed to the branch directly.
const { execFileSync } = require("child_process");
const { isoWeek, readVersionFile, installerVersion } = require("./version.cjs");

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

/** Calendar date in Paris, as a UTC midnight Date (what isoWeek expects). */
function parisDate(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date); // YYYY-MM-DD
  return new Date(`${parts}T00:00:00Z`);
}

function base(date) {
  const { major, minor } = readVersionFile();
  return `${major}.${minor}.${isoWeek(parisDate(date))}`;
}

const escape = (s) => s.replace(/\./g, "\\.");

/** Tags, newest first. Release tags are written with or without a leading "v". */
function tags() {
  const out = git("for-each-ref", "--sort=-creatordate", "--format=%(refname:short)", "refs/tags");
  return out ? out.split("\n") : [];
}

function nightly(date) {
  const b = base(date);
  const re = new RegExp(`^v?${escape(b)}n(\\d+)$`);
  const numbers = tags().map((t) => re.exec(t)).filter(Boolean).map((m) => Number(m[1]));
  const version = `${b}n${Math.max(0, ...numbers) + 1}`;
  const previous = tags().find((t) => /^v?\d+\.\d+\.\d+n\d+$/.test(t)) || "";
  return { version, previous };
}

const isRelease = (t) => /^v?\d+\.\d+\.\d+(?:[a-z]|f\d+)?$/.test(t);

function beta(date, fixed) {
  let version = fixed;
  if (!version) {
    const b = base(new Date(date.getTime() - 12 * 3600 * 1000));
    // Any release of that week already out (0.1.49, old letters like 0.1.49b,
    // or fixes 0.1.49fN) makes this one the next fix.
    const re = new RegExp(`^v?${escape(b)}(?:[a-z]|f(\\d+))?$`);
    const found = tags().map((t) => re.exec(t)).filter(Boolean);
    if (found.length === 0) version = b;
    else version = `${b}f${Math.max(0, ...found.map((m) => Number(m[1] || 0))) + 1}`;
  }
  const taken = new Set([version, `v${version}`]);
  const previous = tags().find((t) => isRelease(t) && !taken.has(t)) || "";
  return { version, previous };
}

function changes(from, to) {
  const range = from ? `${from}..${to}` : to;
  const log = git("log", "--first-parent", "--format=%H%x1f%h%x1f%s%x1f%b%x1e", range);
  const prs = [];
  const direct = [];
  for (const record of log.split("\x1e")) {
    if (!record.trim()) continue;
    const [, short, subject, body] = record.replace(/^\n/, "").split("\x1f");
    const pr = /^Merge pull request #(\d+)/.exec(subject);
    if (pr) {
      const title = (body || "").trim().split("\n")[0] || subject;
      prs.push(`- ${title} (#${pr[1]})`);
    } else if (!/^Merge /.test(subject)) {
      direct.push(`- ${subject} (${short})`);
    }
  }
  const lines = [...prs, ...direct];
  return lines.length ? lines.join("\n") : "- No changes.";
}

function option(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

if (require.main === module) {
  const [command, ...args] = process.argv.slice(2);
  const when = option(args, "--date");
  const date = when ? new Date(when) : new Date();
  if (command === "changes") {
    process.stdout.write(changes(args[0], args[1] || "HEAD") + "\n");
  } else if (command === "nightly" || command === "beta") {
    const { version, previous } =
      command === "nightly" ? nightly(date) : beta(date, (option(args, "--version") || "").trim().replace(/^v/, ""));
    if (!/^\d+\.\d+\.\d+([a-z]|n\d+|f\d+)?$/.test(version)) throw new Error(`Not a Freewrite version: ${version}`);
    process.stdout.write(
      [`version=${version}`, `semver=${installerVersion(version)}`, `tag=v${version}`, `previous=${previous}`].join("\n") + "\n",
    );
  } else {
    console.error("Usage: release.cjs nightly|beta [--date ISO] [--version X] | changes <from> [<to>]");
    process.exit(1);
  }
}

module.exports = { nightly, beta, changes, parisDate };
