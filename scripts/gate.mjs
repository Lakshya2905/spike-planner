// Gate: lint + test + metric floors + docs check. Exit code non-zero on any failure.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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

// D10: no numeric literals in view code except 0 and 1; layout values live in the one LAYOUT const.
export const VIEW_FILES = ['src/views.js', 'src/app.js'];
export function numberLint(path, text) {
  const body = text
    .replace(/^export const LAYOUT = Object\.freeze\(\{[\s\S]*?^\}\);/m, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  const fails = [];
  body.split('\n').forEach((line) => {
    for (const [lit] of line.matchAll(/(?<![\w$#.])\d+(?:\.\d+)?/g)) if (lit !== '0' && lit !== '1') fails.push(`${path}: numeric literal ${lit}: "${line.trim()}"`);
  });
  return fails;
}

// LIMITS.md must name each required limit, cite the CONFIG version, and carry every README metric history row.
export const LIMIT_TOPICS = [/synthetic/i, /illustrative/i, /no fitted model/i, /calendar/i, /weather/i, /no auth/i, /season/i];
export function limitsCheck(limits, readme, configVersion) {
  const fails = LIMIT_TOPICS.filter((t) => !t.test(limits)).map((t) => `docs/LIMITS.md is missing a limit matching ${t}`);
  if (!limits.includes(configVersion)) fails.push(`docs/LIMITS.md does not cite CONFIG version ${configVersion}`);
  const rows = readme.split('\n').filter((l) => /^\| \d{4}-/.test(l));
  if (rows.length === 0) fails.push('README.md has no metric history rows');
  for (const r of rows) if (!limits.includes(r)) fails.push(`docs/LIMITS.md is missing metric row: ${r}`);
  return fails;
}

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// README must state the trap count exactly once as "N traps", matching traps.json.
export function docsCheck(readme, trapCount) {
  const counts = [...readme.matchAll(/(\d+) traps\b/g)].map((m) => Number(m[1]));
  if (counts.length === 0) return ['README.md does not state a trap count ("N traps")'];
  if (counts.length > 1) return [`README.md states a trap count ${counts.length} times; state it once`];
  return counts.filter((n) => n !== trapCount).map((n) => `README.md says ${n} traps, traps.json has ${trapCount}`);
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

async function main() {
  const results = [];

  const lint = lintFiles(readFiles());
  lint.forEach((f) => console.log(`  LINT FAIL ${f}`));
  results.push(['lint', lint.length === 0]);

  const views = VIEW_FILES.flatMap((p) => numberLint(p, readFileSync(join(ROOT, p), 'utf8')));
  views.forEach((f) => console.log(`  VIEWS FAIL ${f}`));
  results.push(['views-lint', views.length === 0]);

  results.push(['test', run('npm', ['test', '--silent'])]);
  results.push(['metric', run('npm', ['run', 'metric', '--silent'])]);

  // D23: traps.json is frozen; changing it requires changing metric/FROZEN on purpose.
  const trapsText = readFileSync(join(ROOT, 'metric/traps.json'), 'utf8');
  const frozenOk = sha256(trapsText) === readFileSync(join(ROOT, 'metric/FROZEN'), 'utf8').trim();
  if (!frozenOk) console.log('  FROZEN FAIL metric/traps.json sha256 does not match metric/FROZEN');
  results.push(['frozen-traps', frozenOk]);

  // Docs check: README states the trap count; LIMITS.md names every limit and carries the metric history.
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const docsFails = docsCheck(readme, JSON.parse(trapsText).length);
  const limitsPath = join(ROOT, 'docs/LIMITS.md');
  if (!existsSync(limitsPath)) docsFails.push('docs/LIMITS.md is missing');
  else docsFails.push(...limitsCheck(readFileSync(limitsPath, 'utf8'), readme, (await import('../src/engine.js')).CONFIG.version));
  docsFails.forEach((f) => console.log(`  DOCS FAIL ${f}`));
  results.push(['docs', docsFails.length === 0]);

  console.log('\nGATE');
  for (const [name, ok] of results) console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}`);
  const ok = results.every(([, ok]) => ok);
  console.log(ok ? 'GATE GREEN' : 'GATE RED');
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
