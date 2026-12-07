import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

function resolveAppBuilderModule(subpath) {
  const builderDir = path.dirname(require.resolve('electron-builder/package.json'));
  return require(require.resolve(subpath, { paths: [builderDir] }));
}

export async function refreshSignedManifest(releaseDir = path.resolve(process.cwd(), 'release')) {
  const latestYmlPath = path.join(releaseDir, 'latest.yml');
  if (!fs.existsSync(latestYmlPath)) {
    throw new Error(`Missing manifest file: ${latestYmlPath}`);
  }

  let ymlText = fs.readFileSync(latestYmlPath, 'utf8');
  const pathMatch = ymlText.match(/^path:\s*(.+)$/m);
  const targetFileName =
    pathMatch?.[1]?.trim().replace(/^['"]|['"]$/g, '') ||
    fs.readdirSync(releaseDir).find((name) => /^Lekhyra-Setup-.*\.exe$/i.test(name));

  if (!targetFileName) {
    throw new Error(`No Setup installer matching latest.yml found inside ${releaseDir}`);
  }

  const setupExePath = path.join(releaseDir, targetFileName);
  if (!fs.existsSync(setupExePath)) {
    throw new Error(`Signed installer not found at ${setupExePath}`);
  }

  const { buildBlockMap } = resolveAppBuilderModule(
    'app-builder-lib/out/targets/blockmap/blockmap.js'
  );
  const { locateStoredMemberRegions, toBlockMapOptions } = resolveAppBuilderModule(
    'app-builder-lib/out/targets/differentialUpdateInfoBuilder.js'
  );

  const asarCandidate = path.join(releaseDir, 'win-unpacked', 'resources', 'app.asar');
  const regions = fs.existsSync(asarCandidate)
    ? await locateStoredMemberRegions(setupExePath, [asarCandidate])
    : [];
  const blockMapPath = `${setupExePath}.blockmap`;
  const blockMapInfo = await buildBlockMap(
    setupExePath,
    'gzip',
    blockMapPath,
    toBlockMapOptions(regions)
  );

  const newSha512 = blockMapInfo.sha512;
  const newSize = blockMapInfo.size;

  ymlText = ymlText
    .replace(/^(\s*sha512:\s*).*$/gm, `$1${newSha512}`)
    .replace(/^(\s*size:\s*).*$/gm, `$1${newSize}`);
  fs.writeFileSync(latestYmlPath, ymlText, 'utf8');

  const artifactFiles = fs
    .readdirSync(releaseDir, { withFileTypes: true })
    .filter((d) => d.isFile() && /\.(exe|msi|zip|blockmap)$/i.test(d.name))
    .map((d) => d.name)
    .sort();

  const checksumLines = artifactFiles.map((fileName) => {
    const fileBuf = fs.readFileSync(path.join(releaseDir, fileName));
    const digest = crypto.createHash('sha256').update(fileBuf).digest('hex');
    return `${digest}  ${fileName}`;
  });
  fs.writeFileSync(
    path.join(releaseDir, 'SHA256SUMS.txt'),
    `${checksumLines.join('\n')}\n`,
    'utf8'
  );

  return {
    setupFile: targetFileName,
    blockMapFile: path.basename(blockMapPath),
    sha512: newSha512,
    size: newSize,
  };
}

const currentFile = path.resolve(fileURLToPath(import.meta.url));
const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedFile && currentFile === invokedFile) {
  const res = await refreshSignedManifest();
  console.log(
    `Refreshed update metadata for ${res.setupFile}: size=${res.size}, sha512=${res.sha512}, blockmap=${res.blockMapFile}`
  );
}
