import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const testDir = path.resolve(process.cwd(), 'dist', 'test');
const files = fs
  .readdirSync(testDir)
  .filter(f => f.endsWith('.test.js'))
  .sort()
  .map(f => path.join(testDir, f));

execFileSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
