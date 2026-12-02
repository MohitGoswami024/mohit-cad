import { defineConfig, type Plugin } from 'vitest/config';

/**
 * The site is published at https://mohitgoswami024.github.io/mohit-cad/
 * so every asset URL has to start with /mohit-cad/. Locally, open
 * http://localhost:5173/mohit-cad/ — the plugin below sends "/" there.
 */
function redirectRootToBase(): Plugin {
  return {
    name: 'redirect-root-to-base',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '';
        if (url === '/' || url === '/index.html') {
          res.statusCode = 302;
          res.setHeader('Location', '/mohit-cad/');
          res.end();
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  base: '/mohit-cad/',
  plugins: [redirectRootToBase()],
  // Three.js is one library, so the main bundle is larger than Vite's default warning.
  build: { chunkSizeWarningLimit: 800 },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
