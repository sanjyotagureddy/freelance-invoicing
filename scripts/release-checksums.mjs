import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const releaseDir = path.resolve(process.cwd(), 'release');
if (!fs.existsSync(releaseDir)) {
  console.error('No release/ directory found. Run a Windows dist build first.');
  process.exit(1);
}

const files = fs
  .readdirSync(releaseDir, { withFileTypes: true })
  .filter((d) => d.isFile() && /\.(exe|msi|zip|blockmap)$/i.test(d.name))
  .map((d) => d.name)
  .sort();

if (files.length === 0) {
  console.error('No installer/binary artifacts found in release/.');
  process.exit(1);
}

const lines = files.map((fileName) => {
  const fullPath = path.join(releaseDir, fileName);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(fullPath)).digest('hex');
  return `${hash}  ${fileName}`;
});

const outPath = path.join(releaseDir, 'SHA256SUMS.txt');
fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
console.log(`Wrote ${outPath}:\n${lines.join('\n')}`);
