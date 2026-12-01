import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadContent } from '../src/content/loader';
export function loadNodeContent(root = join(process.cwd(), 'content')) {
  const files: Record<string, unknown> = {};
  for (const pack of readdirSync(root)) {
    const dir = join(root, pack); if (!statSync(dir).isDirectory() || pack.startsWith('_')) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.json')) files[`${pack}/${f}`] = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  }
  return loadContent(files);
}
