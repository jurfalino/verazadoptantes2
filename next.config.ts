import type { NextConfig } from "next";
import path from "path";
import bundleAnalyzer from "@next/bundle-analyzer";

const withBundleAnalyzer = bundleAnalyzer({ enabled: process.env.ANALYZE === 'true' });

// Enable local Cloudflare D1 development
// Guard against repeated calls during HMR config re-evaluation
if (process.env.NODE_ENV !== 'production') {
  const g = globalThis as any;
  if (!g.__cfDevPlatformSetup) {
    g.__cfDevPlatformSetup = true;
    import('@cloudflare/next-on-pages/next-dev').then(({ setupDevPlatform }) => {
      setupDevPlatform();
    });
  }
}

// Build identity, used for deployment-skew detection.
//
// A tab whose bundle predates the running deployment does NOT fail loudly on
// this stack: an unknown server-action id is answered with 200 + text/html,
// and Next's client action reducer treats any non-RSC response under status
// 400 as a successful action carrying no result (see its fetchServerAction —
// the fall-through `return` has no `actionResult`). Every stale action
// therefore resolves `undefined`: reads hand back nothing, writes look like
// they succeeded. That is errorId 3d84fc1c.
//
// `deploymentId` makes the client send this value as `x-deployment-id` on
// every action request. Next 15.1.6 does NOT compare it server-side — that is
// left to the host, and Cloudflare Pages does not do it — so src/middleware.ts
// does the comparison and rejects a mismatch. `env` is what puts the same
// value inside the middleware bundle to compare against.
const BUILD_ID =
  process.env.APP_BUILD_ID ||
  process.env.GITHUB_SHA ||
  process.env.CF_PAGES_COMMIT_SHA ||
  '';

const nextConfig: NextConfig = {
  // v2.19.30: add `crossorigin="anonymous"` to Next-emitted <script>/<link>
  // tags so Microsoft Clarity (loaded by Zaraz — see project memory
  // `clarity-via-zaraz`) can read the stylesheet `cssRules` at snapshot
  // time and inline them. Without this, the replay iframe tries to refetch
  // the relative `/_next/static/css/*` URLs against its own origin
  // (clarity.ms), gets 404s, and shows an unstyled DOM. Same issue affects
  // any RUM / session replay tool with the same architecture. Cloudflare
  // Pages serves `/_next/static/*` with permissive CORS already, so the
  // crossorigin fetch resolves cleanly — no `_headers` file changes needed.
  crossOrigin: 'anonymous',
  // Empty in local dev, which is what keeps the middleware guard inert there.
  deploymentId: BUILD_ID || undefined,
  env: {
    APP_BUILD_ID: BUILD_ID,
    // Build id → deployment URL for recent deployments (scripts/build-deploy-map.mjs,
    // run by CI). The middleware serves an old tab's saves and searches from the
    // deployment it was loaded from, so a deploy is invisible to people mid-task.
    APP_DEPLOY_MAP: process.env.APP_DEPLOY_MAP || '',
    APP_DEPLOY_MAP_ALLOW_LOCAL: process.env.APP_DEPLOY_MAP_ALLOW_LOCAL || '',
    // 'production' | 'staging', set by CI's build step. Decides whether the public
    // API is live or test on this deployment, whatever hostname it is reached on
    // (src/lib/api/keys.ts environmentForHost). Empty locally.
    APP_ENVIRONMENT: process.env.APP_ENVIRONMENT || '',
  },
  serverExternalPackages: ["better-sqlite3"],
  // Mitigate Next.js 15.1 dev server memory leak (known regression)
  // DISABLED: causes webpack module factory eviction → TypeError during RSC hydration
  // If OOM returns, increase --max-old-space-size in package.json dev script instead
  experimental: {
    // webpackMemoryOptimizations: true,
  },
  async headers() {
    return [
      {
        // Every path except /api/v1/docs, which sends its OWN stricter CSP
        // (pinned + SRI-checked Scalar from jsDelivr, connect-src 'self'; see
        // src/lib/api/docsPage.ts). Two CSPs both apply, so this one would block
        // that script.
        source: '/((?!api/v1/docs$).*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'",  // unsafe-inline for theme script, unsafe-eval for Next.js dev
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com",
              "img-src 'self' data: blob: https://lh3.googleusercontent.com https://*.googleusercontent.com https://*.fbsbx.com https://*.fbcdn.net https://*.r2.dev",
              "media-src 'self' blob: https://*.r2.dev https://*.cdninstagram.com https://*.fbcdn.net https://*.fbsbx.com",
              "connect-src 'self' https://accounts.google.com https://api.axiom.co https://generativelanguage.googleapis.com https://*.cloudflarestorage.com https://lh3.googleusercontent.com https://*.r2.dev https://*.cdninstagram.com https://*.fbcdn.net https://*.fbsbx.com",
              "frame-src 'self' https://accounts.google.com https://www.openstreetmap.org https://enadopcion.org https://www.enadopcion.org https://staging.enadopcion.org https://adoptions.pages.dev https://*.adoptions.pages.dev https://adoptions-staging.pages.dev https://*.adoptions-staging.pages.dev http://localhost:5173",  // OSM: LocationMap, mounted only when opened; form app: the question preview in Ajustes → Formulario
              "frame-ancestors 'none'",
            ].join('; '),
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // The old process-only FAQ was consolidated into /faq (v2.31).
      { source: '/guia/faq', destination: '/faq', permanent: true },
      // The metrics dashboard was folded into the overview page (v2.44.1).
      { source: '/admin/metrics', destination: '/admin', permanent: true },
      // Duplicate detection moved into the Calidad de datos report (v2.44.2).
      { source: '/admin/duplicates', destination: '/admin/data-quality', permanent: true },
      // Flagged-content review moved into the Calidad de datos report (v2.44.3).
      { source: '/admin/flags', destination: '/admin/data-quality', permanent: true },
    ];
  },
  async rewrites() {
    return [
      { source: '/guide', destination: '/guia' },
    ];
  },
  webpack: (config, { nextRuntime }) => {
    // Prevent HMR loop: D1 queries write to .wrangler/ SQLite files,
    // which triggers webpack rebuild if not ignored
    config.watchOptions = {
      ...config.watchOptions,
      ignored: ['**/.wrangler/**', '**/node_modules/**'],
    };
    if (nextRuntime === 'edge') {
      config.resolve.alias = {
        ...config.resolve.alias,
        "async_hooks": path.join(process.cwd(), "src/polyfills/async_hooks.js"),
        "node:async_hooks": path.join(process.cwd(), "src/polyfills/async_hooks.js"),
      };
      config.externals = [...(config.externals || []), 'better-sqlite3'];
      config.resolve.fallback = {
        ...config.resolve.fallback,
        "better-sqlite3": false,
        fs: false,
        path: false,
        net: false,
        tls: false,
        child_process: false,
      };
    }
    return config;
  },
};

export default withBundleAnalyzer(nextConfig);

