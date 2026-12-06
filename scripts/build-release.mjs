import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

export function detectWindowsSigningMode(env) {
  const azureEndpoint = env.AZURE_SIGNING_ENDPOINT?.trim();
  const azureAccount = env.AZURE_SIGNING_ACCOUNT?.trim();
  const azureProfile = env.AZURE_SIGNING_PROFILE?.trim();
  const azurePublisher = env.AZURE_SIGNING_PUBLISHER?.trim();
  const hasAzureAuth = Boolean(
    env.AZURE_TENANT_ID?.trim() && env.AZURE_CLIENT_ID?.trim() && env.AZURE_CLIENT_SECRET?.trim()
  );

  if (azureEndpoint && azureAccount && azureProfile && azurePublisher) {
    if (!hasAzureAuth) {
      throw new Error(
        'Azure Trusted Signing options are set, but AZURE_TENANT_ID / AZURE_CLIENT_ID / AZURE_CLIENT_SECRET are missing.'
      );
    }
    return {
      kind: 'azure',
      extraBuilderArgs: [
        `-c.win.azureSignOptions.endpoint=${azureEndpoint}`,
        `-c.win.azureSignOptions.codeSigningAccountName=${azureAccount}`,
        `-c.win.azureSignOptions.certificateProfileName=${azureProfile}`,
        `-c.win.azureSignOptions.publisherName=${azurePublisher}`,
      ],
    };
  }

  if (env.WIN_CSC_LINK?.trim() || env.CSC_LINK?.trim()) {
    return {
      kind: 'pfx',
      extraBuilderArgs: [],
    };
  }

  return {
    kind: 'none',
    extraBuilderArgs: [],
  };
}

function runNodeScript(scriptPath, args = []) {
  execFileSync(process.execPath, [scriptPath, ...args], {
    stdio: 'inherit',
  });
}

function main() {
  const requireSigned =
    process.argv.includes('--require-signed') || process.env.REQUIRE_SIGNED_RELEASE === '1';

  const signing = detectWindowsSigningMode(process.env);
  if (signing.kind === 'none') {
    const msg =
      'No Windows code-signing credentials configured (Azure Trusted Signing or WIN_CSC_LINK/CSC_LINK).';
    if (requireSigned) {
      console.error(`ERROR: ${msg}`);
      process.exit(1);
    }
    console.warn(`WARN: ${msg} Output installers will be unsigned.`);
  } else {
    console.log(`Packaging Windows installers with signing mode: ${signing.kind}`);
  }

  const releaseDir = path.resolve(process.cwd(), 'release');
  if (fs.existsSync(releaseDir)) {
    fs.rmSync(releaseDir, { recursive: true, force: true });
  }

  const builderPkgDir = path.dirname(require.resolve('electron-builder/package.json'));
  const builderCli = path.join(builderPkgDir, 'cli.js');
  runNodeScript(builderCli, ['--win', '--publish', 'never', ...signing.extraBuilderArgs]);
  runNodeScript(path.resolve(process.cwd(), 'scripts', 'release-checksums.mjs'));
}

const currentFile = path.resolve(fileURLToPath(import.meta.url));
const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedFile && currentFile === invokedFile) {
  main();
}
