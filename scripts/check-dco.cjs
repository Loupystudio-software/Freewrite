// Reads PR commits (one GitHub API commit object per line) and fails if a
// commit lacks a Signed-off-by line matching its author's email.
// Usage: node scripts/check-dco.cjs commits.json
const fs = require('fs');

const exempt = new Set(
  (process.env.DCO_EXEMPT || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
);
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean);
const failures = [];

for (const line of lines) {
  const c = JSON.parse(line);
  const sha = c.sha.slice(0, 7);
  const title = c.commit.message.split('\n')[0];
  const login = (c.author && c.author.login) || '';
  if (c.parents && c.parents.length > 1) continue; // merge commit
  if (login.endsWith('[bot]') || (c.author && c.author.type === 'Bot')) continue;
  if (exempt.has(login.toLowerCase())) continue;

  const email = (c.commit.author.email || '').toLowerCase();
  const signoffs = [...c.commit.message.matchAll(/^Signed-off-by:\s*(.+?)\s*<([^>]+)>\s*$/gim)];
  if (signoffs.length === 0) {
    failures.push(`${sha} "${title}": no Signed-off-by line`);
  } else if (!signoffs.some((m) => m[2].toLowerCase() === email)) {
    failures.push(`${sha} "${title}": Signed-off-by does not match author email ${c.commit.author.email}`);
  }
}

if (failures.length) {
  console.log('These commits are not signed off under the Developer Certificate of Origin:\n');
  for (const f of failures) console.log('  ' + f);
  console.log('\nSign them off with `git rebase --signoff origin/main` and `git push --force-with-lease`.');
  console.log('See CONTRIBUTING.md for details.');
  process.exit(1);
}
console.log(`All ${lines.length} commits are signed off (or exempt).`);
