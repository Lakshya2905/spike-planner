// Red metric runner. Prints PASS/FAIL per trap with the baseline; exits non-zero if passes fall below the floor.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const floor = JSON.parse(readFileSync(dir + 'floors.json', 'utf8')).pass;
const traps = existsSync(dir + 'traps.json') ? JSON.parse(readFileSync(dir + 'traps.json', 'utf8')) : [];

// Trap evaluation arrives in slice 2 (D13: a missing module counts as FAIL, not a crash).
const passed = 0;
console.log(`METRIC ${passed}/${traps.length} traps pass (floor ${floor}; baseline frozen in slice 2)`);
if (passed < floor) {
  console.log(`METRIC FAIL: ${passed} below floor ${floor}`);
  process.exit(1);
}
