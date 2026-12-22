import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const iconsDir = path.join(root, 'src-tauri', 'icons');
const masterPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(iconsDir, 'icon.png');

if (!fs.existsSync(masterPath)) {
  console.error(`Master icon not found: ${masterPath}`);
  process.exit(1);
}

const isWin = process.platform === 'win32';
const cmd = isWin ? 'npx.cmd' : 'npx';
execFileSync(cmd, ['tauri', 'icon', masterPath, '--output', iconsDir], {
  stdio: 'inherit',
  shell: isWin,
});

// Varead targets desktop platforms; remove generated mobile icon folders to keep repo tidy
for (const dir of ['android', 'ios']) {
  const full = path.join(iconsDir, dir);
  if (fs.existsSync(full)) {
    fs.rmSync(full, { recursive: true, force: true });
  }
}

console.log('Regenerated desktop icons from', masterPath);
