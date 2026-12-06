import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const builderPkgDir = path.dirname(require.resolve('electron-builder/package.json'));
const builderRequire = createRequire(path.join(builderPkgDir, 'package.json'));
const { flipFuses, FuseVersion, FuseV1Options } = builderRequire('@electron/fuses');

function resolveElectronBinaryPath(context) {
  const { electronPlatformName, appOutDir, packager } = context;
  const executableName = packager.appInfo.productFilename;
  if (electronPlatformName === 'win32') {
    return path.join(appOutDir, `${executableName}.exe`);
  }
  if (electronPlatformName === 'darwin') {
    return path.join(appOutDir, `${executableName}.app`);
  }
  return path.join(appOutDir, executableName.toLowerCase());
}

export default async function afterPack(context) {
  const binaryPath = resolveElectronBinaryPath(context);
  await flipFuses(binaryPath, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  });
}
