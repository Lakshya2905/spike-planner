// Writes dist/index.html (single file, inlined, footer shows git short hash). Implemented in slice 5/6.
import { existsSync } from 'node:fs';

if (!existsSync(new URL('../index.html', import.meta.url))) {
  console.log('BUILD FAIL: index.html not present yet (slice 5)');
  process.exit(1);
}
