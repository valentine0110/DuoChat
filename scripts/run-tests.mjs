import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const runE2E = process.argv.includes('--e2e');
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'duochat-test-'));
const outFile = path.join(tmpDir, 'lib.test.mjs');

try {
  await build({
    entryPoints: ['tests/lib.test.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: outFile,
    logLevel: 'silent',
  });

  const unit = spawnSync(process.execPath, ['--test', outFile], { stdio: 'inherit' });
  if (unit.status !== 0) {
    process.exitCode = unit.status ?? 1;
  } else if (runE2E) {
    const e2e = spawnSync(process.execPath, ['tests/e2e.mjs'], { stdio: 'inherit' });
    if (e2e.status !== 0) process.exitCode = e2e.status ?? 1;
  }
} finally {
  await fs.rm(tmpDir, { recursive: true, force: true });
}
