// Gate: lint + test + metric floors + docs check. Exit code non-zero on any failure.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP_DIRS = new Set(['.git', 'node_modules']);
const TEXT_EXT = new Set(['.md', '.js', '.mjs', '.json', '.html', '.css', '.yml', '.yaml', '.txt', '.svg']);
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg']);
// Banned phrases apply to what a reader sees, not to the rule files that name them.
const SHIPPED = [/^src\//, /^docs\//, /^dist\//, /^index\.html$/, /^README\.md$/];
export const BANNED_PHRASES = [/under 2%/i];
const EM_DASH = '\u2014';

export function walk(dir, root = dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, root, out);
    else out.push(relative(root, p).split('\\').join('/'));
  }
  return out;
}

// Pure check over {path, text} records; returns a list of failure strings.
export function lintFiles(files) {
  const fails = [];
  for (const { path, text } of files) {
    const ext = extname(path).toLowerCase();
    if (IMAGE_EXT.has(ext) && /pepsi|pbv/i.test(path)) fails.push(`${path}: logo-like asset name`);
    if (text == null) continue;
    text.split('\n').forEach((line, i) => {
      if (line.includes(EM_DASH)) fails.push(`${path}:${i + 1}: em-dash`);
      if (SHIPPED.some((r) => r.test(path))) {
        for (const b of BANNED_PHRASES) if (b.test(line)) fails.push(`${path}:${i + 1}: banned phrase ${b}`);
      }
    });
  }
  return fails;
}

function readFiles() {
  return walk(ROOT).map((path) => ({
    path,
    text: TEXT_EXT.has(extname(path).toLowerCase()) ? readFileSync(join(ROOT, path), 'utf8') : null,
  }));
}

function run(cmd, args) {
  return spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' }).status === 0;
}

function main() {
  const results = [];

  const lint = lintFiles(readFiles());
  lint.forEach((f) => console.log(`  LINT FAIL ${f}`));
  results.push(['lint', lint.length === 0]);

  // shortcut: D10 numeric-literal rule needs src/views.js; implemented in slice 5. Fails closed if views.js appears first.
  const hasViews = existsSync(join(ROOT, 'src/views.js'));
  console.log(hasViews ? '  views lint: D10 check not implemented yet: FAIL' : '  views lint: skipped, src/views.js absent (slice 5)');
  results.push(['views-lint', !hasViews]);

  results.push(['test', run('npm', ['test', '--silent'])]);
  results.push(['metric', run('npm', ['run', 'metric', '--silent'])]);

  // shortcut: docs check (LIMITS.md covers CONFIG, README trap count) activates in slices 2 and 6. Fails closed if those files appear first.
  const hasDocsInputs = existsSync(join(ROOT, 'metric/traps.json')) || existsSync(join(ROOT, 'docs/LIMITS.md'));
  console.log(hasDocsInputs ? '  docs check: inputs exist but check not implemented yet: FAIL' : '  docs check: skipped, traps.json and docs/LIMITS.md absent');
  results.push(['docs', !hasDocsInputs]);

  console.log('\nGATE');
  for (const [name, ok] of results) console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}`);
  const ok = results.every(([, ok]) => ok);
  console.log(ok ? 'GATE GREEN' : 'GATE RED');
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
