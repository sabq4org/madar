// Registers or updates sources from a declarative JSON file.
// Usage: pnpm sources:import [path]   (default: config/sources.json)
// Each entry is validated with the same schema as POST /v1/admin/sources.
// Re-running is idempotent: a source is matched by its feed URL
// (for X: https://x.com/<handle>) and updated in place.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createPool, saveSource } from '@madar/db';
import { z } from 'zod';
import { sourceInputSchema } from '../apps/api/src/sources.js';
import { config } from './config.js';

const path = resolve(process.argv[2] ?? 'config/sources.json');
const raw = JSON.parse(await readFile(path, 'utf8')) as unknown;
const entries = z.array(z.unknown()).min(1).max(200).parse(raw);
const parsed = entries.map((entry, index) => {
  const result = sourceInputSchema.safeParse(entry);
  if (!result.success)
    throw new Error(
      `Entry ${index + 1} is invalid: ${result.error.issues.map((i) => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`,
    );
  return result.data;
});

const env = config();
const pool = createPool(env.DATABASE_URL);
try {
  for (const input of parsed) {
    const { id, created } = await saveSource(pool, input, true);
    const state = input.enabled && input.rightsStatus === 'approved' ? 'active' : 'inactive';
    console.log(
      `${created ? 'added  ' : 'updated'} ${input.kind.padEnd(3)} ${state.padEnd(8)} ${id} ${input.name}`,
    );
  }
} finally {
  await pool.end();
}
