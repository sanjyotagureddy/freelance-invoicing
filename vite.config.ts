import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

const pkg = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')
) as {
  version: string;
};

const localPfxPath = path.resolve(import.meta.dirname, 'certs', 'lekhyra-local-https.pfx');
const localPassPath = path.resolve(import.meta.dirname, 'certs', 'lekhyra-local-https.pass');
const useLocalHttps = process.env.DISABLE_HTTPS !== '1' && fs.existsSync(localPfxPath);
const localHttpsConfig = useLocalHttps
  ? {
      pfx: fs.readFileSync(localPfxPath),
      ...(fs.existsSync(localPassPath)
        ? { passphrase: fs.readFileSync(localPassPath, 'utf8').trim() }
        : {}),
    }
  : undefined;

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      '@shared': path.resolve(import.meta.dirname, 'shared'),
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-icons',
              test: /[\\/]node_modules[\\/]@phosphor-icons[\\/]/,
              priority: 15,
            },
            {
              name: 'vendor',
              test: /[\\/]node_modules[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  server: {
    host: 'localhost',
    port: 5173,
    ...(localHttpsConfig ? { https: localHttpsConfig } : {}),
    allowedHosts: ['lekhyra.com', 'www.lekhyra.com', '.lekhyra.com', 'localhost', '127.0.0.1'],
    proxy: {
      '/api': {
        target: `${useLocalHttps ? 'https' : 'http'}://127.0.0.1:3001`,
        changeOrigin: true,
        ...(useLocalHttps ? { secure: false } : {}),
      },
    },
  },
});
