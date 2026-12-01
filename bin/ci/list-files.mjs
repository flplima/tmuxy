import fs from 'node:fs';
import path from 'node:path';

/** Every file under `dir` whose extension is in `exts` (all of them without it). */
export function listFiles(dir, exts, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.git')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listFiles(full, exts, acc);
      continue;
    }
    if (!exts || exts.has(path.extname(entry.name))) acc.push(full);
  }
  return acc;
}
