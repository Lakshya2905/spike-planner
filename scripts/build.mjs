// Writes dist/index.html: one self-contained file. Each src module is wrapped in its own function
// scope (no name collisions), imports become destructuring, the git short hash goes in the footer.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const ROOT = new URL('../', import.meta.url);
const IMPORT = /^import \{([^}]+)\} from '\.\/([\w-]+)\.js';$/gm;
const EXPORT = /^export (?=(?:async )?function |const )/gm;
const NAME = /^export (?:async )?(?:function|const) ([\w$]+)/gm;

export function bundle(entry, read) {
  const order = [];
  const visit = (name) => {
    if (order.includes(name)) return;
    const src = read(name);
    for (const [, , dep] of src.matchAll(IMPORT)) visit(dep);
    if (/^(import|export)\b(?! (?:async )?(?:function|const) )/m.test(src.replace(IMPORT, ''))) {
      throw new Error(`src/${name}.js has an import or export form the bundler does not handle`);
    }
    order.push(name);
  };
  visit(entry);
  return order.map((name) => {
    const src = read(name);
    const names = [...src.matchAll(NAME)].map((m) => m[1]);
    const body = src.replace(IMPORT, (_, list, dep) => `const {${list}} = __m_${dep};`).replace(EXPORT, '');
    return `const __m_${name} = (() => {\n${body}\nreturn { ${names.join(', ')} };\n})();`;
  }).join('\n');
}

export function build(html, js, hash) {
  const page = html
    .replace('<body>', '<body>\n<div style="background:#fff4ce;color:#5c4400;text-align:center;font-size:13px;padding:6px">Demo. Synthetic data. Resets on reload.</div>')
    .replace('<script type="module" src="./src/app.js"></script>',
      () => `<script>globalThis.BUILD_HASH = ${JSON.stringify(hash)};</script>\n<script type="module">\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`);
  if (page.includes('src="./src/')) throw new Error('index.html still loads a module from src/');
  return page;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  // Vercel's git builds have no .git folder but pass the commit in VERCEL_GIT_COMMIT_SHA.
  const hash = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim();
  const js = bundle('app', (n) => readFileSync(new URL(`src/${n}.js`, ROOT), 'utf8'));
  const page = build(readFileSync(new URL('index.html', ROOT), 'utf8'), js, hash);
  mkdirSync(new URL('dist/', ROOT), { recursive: true });
  writeFileSync(new URL('dist/index.html', ROOT), page);
  console.log(`BUILD OK dist/index.html ${page.length} bytes, build ${hash}`);
}
