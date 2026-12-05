import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { getDataPaths, openDatabase } from './db/database.js';
import { seedDemoDataIfEmpty } from './db/seedDemo.js';
import { createApiRouter } from './routes/api.js';
import type { DbContext } from './services/backupService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(
  dbOrCtx: DatabaseSync | DbContext,
  customDistDir?: string
): express.Express {
  const ctx: DbContext =
    'db' in dbOrCtx ? dbOrCtx : { db: dbOrCtx, paths: getDataPaths() };

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '4mb' }));

  app.use('/api', createApiRouter(ctx));

  const candidateDirs = [
    customDistDir,
    path.resolve(__dirname, '../../dist'),
    path.resolve(process.cwd(), 'dist'),
  ].filter(Boolean) as string[];

  const distDir = candidateDirs.find((d) => fs.existsSync(path.join(d, 'index.html')));
  if (distDir) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const isEntryPoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntryPoint) {
  const paths = getDataPaths();
  const db = openDatabase(paths.databasePath);
  if (process.env.SEED_DEMO === '1') {
    seedDemoDataIfEmpty(db);
  }
  const app = createApp({ db, paths });
  const port = Number(process.env.PORT || 3001);
  app.listen(port, () => {
    console.log(`Lekhyra API listening on http://localhost:${port}`);
  });
}
