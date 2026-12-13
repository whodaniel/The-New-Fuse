import react from '@vitejs/plugin-react';
import { promises as fsp } from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { visualizer } from 'rollup-plugin-visualizer';
import { defineConfig, loadEnv, Plugin } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import tsconfigPaths from 'vite-tsconfig-paths';
import { brotliCompressSync, gzipSync, constants as zlibConstants } from 'zlib';
import { excludeVisualizations } from './exclude-visualizations';
import { buildMasterGraph } from './scripts/build-master-graph.mjs';
import { handleMasterGraph } from './shared/master-graph-api';

// Create require for ESM context
const require = createRequire(import.meta.url);

// Plugin to resolve ethers Node.js-only modules to browser-safe local stubs.
function ethersBrowserResolve(): Plugin {
  return {
    name: 'ethers-browser-resolve',
    enforce: 'pre',
    resolveId(source, importer) {
      // Redirect ethers IPC socket provider to a local browser-safe shim.
      if (source === './provider-ipcsocket.js' && importer && importer.includes('ethers')) {
        return path.resolve(import.meta.dirname, 'src/stubs/ethers-provider-ipcsocket-browser.js');
      }
      // Prevent axios Node adapter from pulling server-only modules into browser bundles.
      if (
        source === 'axios/lib/adapters/http.js' ||
        source.endsWith('/axios/lib/adapters/http.js')
      ) {
        return path.resolve(import.meta.dirname, 'src/stubs/axios-http-adapter.ts');
      }
      return null;
    },
  };
}

const COMPRESSIBLE_FILE_RE = /\.(js|mjs|css|html|svg)$/i;
// Matches vite-plugin-compression's default threshold so artifacts stay comparable.
const COMPRESS_THRESHOLD_BYTES = 1025;

async function walkBuildOutput(dir: string, collected: string[] = []): Promise<string[]> {
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkBuildOutput(full, collected);
    } else {
      collected.push(full);
    }
  }
  return collected;
}

/**
 * Deterministic precompression (.gz / .br sidecars) replacing
 * vite-plugin-compression@0.5.1. The upstream plugin fires unawaited
 * concurrent fs writes for every file inside closeBundle, which intermittently
 * aborts large builds with "ENOENT ... .gz". This implementation compresses
 * strictly sequentially and produces the same sidecar artifacts (origin file
 * kept, same filter, same 1025-byte threshold, same zlib settings).
 */
function deterministicCompression(algorithm: 'gzip' | 'brotliCompress'): Plugin {
  let outputDir = '';
  const ext = algorithm === 'gzip' ? '.gz' : '.br';
  let configLogger: { warn: (msg: string) => void } = console;
  return {
    name: `tnf:precompression-${algorithm}`,
    apply: 'build',
    enforce: 'post',
    configResolved(resolvedConfig) {
      outputDir = path.isAbsolute(resolvedConfig.build.outDir)
        ? resolvedConfig.build.outDir
        : path.resolve(resolvedConfig.root, resolvedConfig.build.outDir);
      configLogger = resolvedConfig.logger;
    },
    async closeBundle() {
      let files: string[];
      try {
        files = (await walkBuildOutput(outputDir)).filter((file) =>
          COMPRESSIBLE_FILE_RE.test(file)
        );
      } catch {
        return;
      }
      let written = 0;
      let savedKb = 0;
      for (const file of files) {
        // Per-file fault tolerance: in this environment other TNF jobs may
        // build into the same dist concurrently; a vanished file must log a
        // warning, never abort the build.
        try {
          const stat = await fsp.stat(file);
          if (stat.size < COMPRESS_THRESHOLD_BYTES) continue;
          const content = await fsp.readFile(file);
          const compressed =
            algorithm === 'gzip'
              ? gzipSync(content, { level: zlibConstants.Z_BEST_COMPRESSION })
              : brotliCompressSync(content, {
                  params: {
                    [zlibConstants.BROTLI_PARAM_QUALITY]: zlibConstants.BROTLI_MAX_QUALITY,
                    [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
                  },
                });
          await fsp.writeFile(`${file}${ext}`, compressed);
          written += 1;
          savedKb += (stat.size - compressed.byteLength) / 1024;
        } catch (fileError) {
          configLogger.warn(
            `[tnf:precompression-${algorithm}] skipped ${path.basename(file)}: ${String(fileError)}`
          );
        }
      }
      // eslint-disable-next-line no-console
      console.log(
        `[tnf:precompression-${algorithm}] ${written} sidecars written, saved ~${savedKb.toFixed(0)} KB`
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const isDev = mode === 'development';
  const isProduction = mode === 'production';
  const enableBuildCompression = isProduction && env.VITE_BUILD_COMPRESS !== 'false';
  const publicEnv = Object.fromEntries(
    Object.entries(env).filter(([key]) => key.startsWith('VITE_'))
  );

  // Build stamp (same pattern as the poker app's buildFreshness): the
  // commit SHA and build time are baked into the bundle via `define`
  // below and rendered in the footer (src/lib/buildInfo.ts), so any page
  // can be matched to the exact build that produced it. Sources, in
  // order: VITE_BUILD_SHA / VITE_BUILD_TIME (exported by the deploy
  // workflow's stamp step), then GITHUB_SHA — which GitHub Actions sets
  // on every run — so CI builds are stamped even without the workflow
  // step. Unstamped local builds fall back to 'dev' / build start time.
  const buildSha =
    env.VITE_BUILD_SHA || process.env.VITE_BUILD_SHA || process.env.GITHUB_SHA || 'dev';
  const buildTime =
    env.VITE_BUILD_TIME || process.env.VITE_BUILD_TIME || new Date().toISOString();

  // Smart host detection for HMR
  const getHMRConfig = () => {
    // In development, try to detect the actual host
    if (isDev) {
      const host = env.VITE_HOST || process.env.HOST || 'localhost';
      // HMR should use the same port as the dev server (3000), not a separate port
      const port = parseInt(env.VITE_PORT || process.env.PORT || '3000');

      return {
        host,
        port,
        protocol: 'ws' as const,
        // Add client configuration to prevent connection errors
        clientPort: port,
      };
    }
    return false; // Disable HMR in production
  };

  return {
    plugins: [
      {
        name: 'master-graph-api',
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            if (req.url?.split('?')[0] !== '/api/master-graph') return next();
            try {
              const headers = new Headers();
              for (const key of ['authorization', 'cookie']) {
                const value = req.headers[key];
                if (typeof value === 'string') headers.set(key, value);
              }
              const response = await handleMasterGraph({
                request: new Request(`http://localhost${req.url}`, { method: req.method, headers }),
                env: { ASSETS: { fetch: async () => Response.json(buildMasterGraph()) } },
              });
              res.statusCode = response.status;
              response.headers.forEach((value, key) => res.setHeader(key, value));
              res.end(await response.text());
            } catch {
              res.statusCode = 503;
              res.end(JSON.stringify({ error: 'Graph build unavailable' }));
            }
          });
        },
      },
      // Resolve ethers Node.js-only modules to browser versions
      ethersBrowserResolve(),
      // Custom SPA fallback and CORS plugin
      {
        name: 'spa-fallback-plugin',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
            res.setHeader(
              'Access-Control-Allow-Headers',
              'Content-Type, Authorization, X-Requested-With'
            );
            res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
            if (req.method === 'OPTIONS') {
              res.writeHead(204);
              res.end();
              return;
            }
            next();
          });

          // SPA fallback - rewrite non-API HTML requests to /app.html
          // We rewrite req.url instead of manually serving the file so that
          // Vite's built-in HTML pipeline handles the response. This ensures
          // proper HTTP lifecycle signals (DOMContentLoaded, etc.) that
          // browsers and Playwright rely on for navigation completion.
          server.middlewares.use((req, _res, next) => {
            if (!req.url) return next();

            // Only rewrite GET requests
            if (req.method !== 'GET') return next();

            // Skip static assets, API, and websocket routes
            if (
              req.url.startsWith('/api') ||
              req.url.startsWith('/ws') ||
              req.url.startsWith('/@') || // Vite internal (/@vite, /@fs, etc.)
              req.url.startsWith('/node_modules') ||
              req.url.startsWith('/src') ||
              /\.\w+$/.test(req.url.split('?')[0]) // Has file extension (.js, .css, .png, etc.)
            ) {
              return next();
            }

            // Rewrite HTML requests to app.html, unless it's explicitly the root
            // (root serves index.html by default, which SubdomainRouter handles)
            if (req.url !== '/' && req.headers.accept && req.headers.accept.includes('text/html')) {
              console.log(`[SPA Fallback] Rewriting ${req.url} → /app.html`);
              req.url = '/app.html';
            }
            next();
          });
        },
      },
      react(),
      tsconfigPaths({
        ignoreConfigErrors: true,
        projects: [path.resolve(import.meta.dirname, 'tsconfig.json')],
      }),
      // Provide Node.js polyfills for browser (required by ethers.js, @uauth, etc.)
      nodePolyfills({
        include: [
          'buffer',
          'process',
          'stream',
          'util',
          'crypto',
          'http',
          'https',
          'url',
          'path',
          'os',
          'vm',
        ],
        globals: {
          Buffer: true,
          global: true,
          process: true,
        },
        // Enable protocol imports (node:crypto, node:buffer, etc.)
        protocolImports: true,
      }),
      // Generate bundle analysis report in production
      isProduction &&
        visualizer({
          filename: 'dist/bundle-analysis.html',
          open: false,
          gzipSize: true,
          brotliSize: true,
        }),
      // Compression for better performance — deterministic replacement for
      // vite-plugin-compression (see deterministicCompression docstring).
      enableBuildCompression && deterministicCompression('gzip'),
      enableBuildCompression && deterministicCompression('brotliCompress'),
      excludeVisualizations(),
    ].filter(Boolean),
    resolve: {
      // Force all packages to use the same React instance to prevent
      // "Cannot read properties of null (reading 'useRef')" and createContext errors
      dedupe: [
        'react',
        'react-dom',
        'react-router-dom',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'scheduler',
        '@types/react',
        '@types/react-dom',
      ],
      mainFields: ['browser', 'module', 'main'],
      conditions: ['import', 'module', 'browser', 'default'],
      alias: {
        '@': path.resolve(import.meta.dirname, 'src'),
        // Note: @the-new-fuse/core is NOT aliased because it contains Node.js-only code
        // @the-new-fuse/utils is aliased to a browser-safe shim
        '@the-new-fuse/utils': path.resolve(import.meta.dirname, 'src/stubs/utils-shim.ts'),
        '@the-new-fuse/types': path.resolve(import.meta.dirname, '../../packages/types/src'),
        '@the-new-fuse/shared': path.resolve(import.meta.dirname, '../../packages/shared/src'),
        '@the-new-fuse/api-client': path.resolve(
          import.meta.dirname,
          '../../packages/api-client/src'
        ),
        '@the-new-fuse/ui-consolidated': path.resolve(
          import.meta.dirname,
          '../../packages/ui-consolidated/dist'
        ),
        '@the-new-fuse/workflow-builder': path.resolve(
          import.meta.dirname,
          '../../packages/workflow-builder/dist'
        ),
        '@the-new-fuse/config': path.resolve(import.meta.dirname, '../../config'),
        '@the-new-fuse/a2a-react': path.resolve(
          import.meta.dirname,
          '../../packages/a2a-react/src'
        ),
        '@the-new-fuse/a2a-core': path.resolve(
          import.meta.dirname,
          '../../packages/a2a-core/src/types.ts'
        ),
        // Stub Node.js-only modules for browser compatibility
        winston: path.resolve(import.meta.dirname, 'src/stubs/winston.ts'),
        'winston-daily-rotate-file': path.resolve(import.meta.dirname, 'src/stubs/winston.ts'),
        ioredis: path.resolve(import.meta.dirname, 'src/stubs/empty.ts'),
        // Additional Node.js modules that should not be in browser bundles
        'mysql2/promise': path.resolve(import.meta.dirname, 'src/stubs/empty.ts'),
        mysql2: path.resolve(import.meta.dirname, 'src/stubs/empty.ts'),
        '@nestjs/common': path.resolve(import.meta.dirname, 'src/stubs/nestjs-common.ts'),
        '@nestjs/swagger': path.resolve(import.meta.dirname, 'src/stubs/nestjs-swagger.ts'),
        'class-validator': path.resolve(import.meta.dirname, 'src/stubs/class-validator.ts'),
        // Stub zlib to fix "Cannot read properties of undefined (reading 'Z_SYNC_FLUSH')"
        zlib: path.resolve(import.meta.dirname, 'src/stubs/zlib.ts'),
        'node:zlib': path.resolve(import.meta.dirname, 'src/stubs/zlib.ts'),
        http2: path.resolve(import.meta.dirname, 'src/stubs/empty.ts'),
        'node:http2': path.resolve(import.meta.dirname, 'src/stubs/empty.ts'),
        // Force browser-safe shims for Node-only transitive deps
        'axios/lib/adapters/http.js': path.resolve(
          import.meta.dirname,
          'src/stubs/axios-http-adapter.ts'
        ),
        'xmlhttprequest-ssl': path.resolve(import.meta.dirname, 'src/stubs/xmlhttprequest-ssl.ts'),
        'form-data': path.resolve(import.meta.dirname, 'src/stubs/form-data.ts'),
      },
    },
    define: {
      // Build stamp — see the buildSha/buildTime note above.
      __APP_BUILD_SHA__: JSON.stringify(buildSha),
      __APP_BUILD_TIME__: JSON.stringify(buildTime),
      // Inject environment variables at build time
      __DEPLOYMENT_CONFIG__: JSON.stringify({
        mode,
        isDev,
        isProduction,
        apiUrl: env.VITE_API_URL || '/api',
        wsUrl: env.VITE_WS_URL || '/ws',
        cdnUrl: env.VITE_CDN_URL || '',
        basePath: env.VITE_BASE_PATH || '/',
      }),
      // Fix "process is not defined" error in browser
      'process.env': JSON.stringify({
        NODE_ENV: mode,
        ...publicEnv,
      }),
    },
    base: env.VITE_BASE_PATH || '/',
    publicDir: 'public',
    optimizeDeps: {
      include: [
        'framer-motion', // Pre-bundle framer-motion to avoid circular dependency issues
        'react',
        'react-dom',
        'react-router-dom',
        'scheduler', // React's internal scheduler - pre-bundle to ensure proper resolution
        '@emotion/is-prop-valid',
      ],
      exclude: [
        '@types/d3',
        '@types/file-saver',
        // Exclude Node.js-only modules that break browser
        'winston',
        'winston-daily-rotate-file',
        'ioredis',
        'fs',
        'path',
        'os',
        'util',
        'xmlhttprequest-ssl',
        'form-data',
        'http2',
        'node:http2',
      ],
      esbuildOptions: {
        target: 'es2020',
        // Ensure proper module resolution for framer-motion
        mainFields: ['browser', 'module', 'main'],
        conditions: ['import', 'module', 'browser', 'default'],
      },
    },
    build: {
      outDir: 'dist',
      assetsDir: 'assets',
      sourcemap: !isProduction, // Disable sourcemaps in production for smaller bundles
      minify: isProduction ? 'esbuild' : false,
      target: 'es2020',
      // Performance optimizations
      cssMinify: isProduction,
      cssCodeSplit: true, // Enable CSS code splitting
      // Reduce chunk size warning limit to catch large bundles earlier
      chunkSizeWarningLimit: 500,
      rollupOptions: {
        input: {
          index: path.resolve(import.meta.dirname, 'index.html'),
          app: path.resolve(import.meta.dirname, 'app.html'),
        },
        // Optimize bundle size by eliminating unnecessary code
        treeshake: {
          moduleSideEffects: (id) => {
            // Preserve side effects for framer-motion to prevent initialization errors
            if (id && (id.includes('framer-motion') || id.includes('@motionone'))) {
              return true;
            }
            return false;
          },
          propertyReadSideEffects: false,
          tryCatchDeoptimization: false,
        },
        output: {
          // Use hash-based filenames for better caching
          assetFileNames: (assetInfo) => {
            // Organize assets by type for better caching strategy
            const name = assetInfo.name ?? '';
            const info = name.split('.');
            const ext = info[info.length - 1];
            if (/png|jpe?g|svg|gif|tiff|bmp|ico/i.test(ext)) {
              return `assets/images/[name].[hash][extname]`;
            } else if (/woff2?|ttf|eot/i.test(ext)) {
              return `assets/fonts/[name].[hash][extname]`;
            }
            return `assets/[name].[hash][extname]`;
          },
          chunkFileNames: 'assets/js/[name].[hash].js',
          entryFileNames: 'assets/js/[name].[hash].js',
          // Advanced chunk splitting strategy
          // Implement chunk splitting to improve load performance
          manualChunks: (id) => {
            // Keep Vite's preload helper isolated so app entry doesn't
            // accidentally pull in a heavy vendor chunk just for `__vitePreload`.
            if (
              id.includes('vite/preload-helper.js') ||
              id.includes('vite/modulepreload-polyfill')
            ) {
              return 'preload-helper';
            }

            // Core React runtime and routing - loaded on every page
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/react-router-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'react-vendor';
            }

            // Monaco Editor - very large code editor, lazy loaded
            if (
              id.includes('node_modules/monaco-editor/') ||
              id.includes('node_modules/@monaco-editor/')
            ) {
              return 'monaco-editor';
            }

            // D3 - large visualization library
            if (id.includes('node_modules/d3')) {
              return 'd3-vendor';
            }

            // ReactFlow - flow diagram library
            if (id.includes('node_modules/reactflow') || id.includes('node_modules/@reactflow/')) {
              return 'reactflow';
            }

            // Charts - recharts for data visualization
            if (id.includes('node_modules/recharts')) {
              return 'recharts';
            }

            // Three.js / 3D - keep @react-three packages with three to avoid
            // circular imports between react-vendor and three-vendor.
            // @react-three/fiber accesses React internals but Vite's module graph
            // will handle the shared React dependency correctly if they're in the
            // same chunk as Three.js.
            if (
              id.includes('node_modules/three/') ||
              id.includes('node_modules/@react-three/') ||
              id.includes('node_modules/@react-three/drei') ||
              id.includes('node_modules/@react-three/fiber')
            ) {
              return 'three-vendor';
            }

            // Framer Motion - animation library (isolate completely to prevent circular deps)
            // Bundle it as a single chunk with all its dependencies
            if (id.includes('node_modules/framer-motion')) {
              return 'framer-motion';
            }
            // Keep @motionone separate to avoid mixing with framer-motion
            if (id.includes('node_modules/@motionone/')) {
              return 'framer-motion';
            }

            // UI Component libraries
            if (
              id.includes('node_modules/@radix-ui/') ||
              id.includes('node_modules/lucide-react') ||
              id.includes('node_modules/@heroicons/')
            ) {
              return 'ui-libs';
            }

            // State management - split into separate chunks to avoid conflicts
            if (id.includes('node_modules/zustand')) {
              return 'zustand-vendor';
            }
            if (id.includes('node_modules/@tanstack/react-query')) {
              return 'react-query-vendor';
            }

            // Web3 and wallet stacks are heavy and only needed on specific routes
            if (
              id.includes('node_modules/ethers') ||
              id.includes('node_modules/viem') ||
              id.includes('node_modules/@web3auth') ||
              id.includes('node_modules/@walletconnect') ||
              id.includes('node_modules/@metamask')
            ) {
              return 'web3-vendor';
            }

            // Markdown / rich-text rendering stack
            if (
              id.includes('node_modules/marked') ||
              id.includes('node_modules/react-markdown') ||
              id.includes('node_modules/remark-') ||
              id.includes('node_modules/rehype-') ||
              id.includes('node_modules/highlight.js') ||
              id.includes('node_modules/katex')
            ) {
              return 'content-vendor';
            }

            // Node polyfills bundled INTO react-vendor to prevent load-order errors.
            // The node-polyfills modules share runtime helpers (globalThis, process,
            // React, __esModule) with react-vendor. When split into a separate chunk,
            // the browser may execute node-polyfills before react-vendor finishes
            // initializing, causing "Cannot read properties of undefined
            // (reading 'ReactCurrentBatchConfig')". Merging them ensures a single
            // module scope with zero inter-chunk dependency issues.
            if (
              id.includes('node_modules/vm-browserify') ||
              id.includes('node_modules/crypto-browserify') ||
              id.includes('node_modules/stream-browserify') ||
              id.includes('node_modules/process/') ||
              id.includes('node_modules/buffer/') ||
              id.includes('node_modules/util/') ||
              id.includes('node_modules/path-browserify') ||
              id.includes('node_modules/readable-stream') ||
              id.includes('node_modules/browserify-cipher') ||
              id.includes('node_modules/browserify-sign') ||
              id.includes('node_modules/events/') ||
              id.includes('node_modules/assert/') ||
              id.includes('node_modules/inherits') ||
              id.includes('node_modules/safe-buffer') ||
              id.includes('node_modules/base64-js')
            ) {
              return 'react-vendor';
            }

            // Split large utility ecosystems instead of one oversized "utils" chunk
            if (id.includes('node_modules/lodash')) {
              return 'lodash-vendor';
            }
            if (id.includes('node_modules/date-fns')) {
              return 'date-fns-vendor';
            }
            if (id.includes('node_modules/rxjs')) {
              return 'rxjs-vendor';
            }
            if (id.includes('node_modules/zod')) {
              return 'zod-vendor';
            }

            // Note: We don't use a catch-all 'vendor' chunk here because it can become too large.
            // Vite's default splitting will handle the rest.
          },
          // Optimize chunk loading with smart imports
          inlineDynamicImports: false,
          // Better mangling for production
          compact: isProduction,
          // Add source mapping URL only in development
          sourcemapExcludeSources: isProduction,
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: parseInt(env.VITE_PORT || env.PORT || '3000'),
      strictPort: false,
      hmr: getHMRConfig(),
      // Allow production domain for CloudRuntime deployment
      allowedHosts: ['thenewfuse.com', 'www.thenewfuse.com', '.workers.dev', 'localhost'],
      proxy: isDev
        ? {
            '/api': {
              target: env.VITE_API_URL || 'http://localhost:3001',
              changeOrigin: true,
              secure: false,
            },
            '/v1': {
              target: env.VITE_API_GATEWAY_URL || 'http://localhost:8080',
              changeOrigin: true,
              secure: false,
            },
            '/ws': {
              target: env.VITE_WS_URL || 'ws://localhost:3001',
              ws: true,
              changeOrigin: true,
            },
            // Allow Electron file:// webview origins by not relying on Origin header
            // Vite will proxy requests regardless of missing/unknown Origin
          }
        : undefined,
    },
    preview: {
      host: '0.0.0.0',
      port: parseInt(env.VITE_PREVIEW_PORT || '4173'),
      strictPort: false,
    },
    ssr: {},
  };
});
