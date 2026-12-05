import { spawn } from 'node:child_process';
import path from 'node:path';

function launch(name, entryRel, args) {
  const entry = path.resolve(process.cwd(), entryRel);
  const child = spawn(process.execPath, [entry, ...args], {
    stdio: 'inherit',
    env: process.env,
  });
  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[${name}] exited with code ${code}`);
    }
  });
  return child;
}

const api = launch('api', 'node_modules/tsx/dist/cli.mjs', ['watch', 'server/index.ts']);
const web = launch('web', 'node_modules/vite/bin/vite.js', []);

function shutdown() {
  api.kill();
  web.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
