/**
 * Next.js gateway handler for serving static pages via the API Gateway.
 * Uses the Next.js installation from the monorepo root node_modules.
 * Pages are located at the repo root (../../../.. from dist/next-handler.js).
 */

let nextHandlerReady: Promise<(req: any, res: any) => Promise<void>>;

async function ensureNextHandler(): Promise<(req: any, res: any) => Promise<void>> {
  if (nextHandlerReady) return nextHandlerReady;

  try {
    const path = await import('node:path');
    const fs = await import('node:fs');
    // eslint-disable-next-line no-underscore-dangle
    const dirname = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
    const repoRoot = path.resolve(dirname, '../../..');
    const pagesDir = process.env.TNF_PAGES_DIR ? path.resolve(process.env.TNF_PAGES_DIR) : repoRoot;
    const nextEntryCandidates = [
      path.join(pagesDir, 'node_modules/next/dist/server/next.js'),
      path.join(repoRoot, 'node_modules/next/dist/server/next.js'),
    ];
    const nextEntry = nextEntryCandidates.find((p) => fs.existsSync(p));
    if (!nextEntry) {
      throw new Error(`Next.js server entry not found in: ${nextEntryCandidates.join(', ')}`);
    }

    // Dynamic import of Next.js from resolved workspace or TNF_PAGES_DIR node_modules
    const nextModule = await import(nextEntry);
    const next = nextModule.default;

    if (process.env.NODE_ENV === 'development') {
      console.log('[TNF-next] Starting Next.js handler from', pagesDir);
    }

    const isDev = process.env.NODE_ENV !== 'production';
    const nextApp = next({
      dev: isDev,
      dir: pagesDir,
    });

    await nextApp.prepare();
    const handler = nextApp.getRequestHandler();
    nextHandlerReady = Promise.resolve(handler);
    return handler;
  } catch (err) {
    console.warn(
      '[TNF-next] Next.js handler not available:',
      err instanceof Error ? err.message : String(err)
    );

    // Safe fallback: 404 page stub
    const fallbackHandler = async (_req: any, res: any) => {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/html');
      res.end('<h1>Not Found</h1><p>Static pages handler unavailable</p>');
    };
    nextHandlerReady = Promise.resolve(fallbackHandler);
    return nextHandlerReady;
  }
}

export { ensureNextHandler };
