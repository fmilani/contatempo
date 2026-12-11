import type { NextConfig } from "next";

// Which build this is: the id of the Vercel deployment that built it, else "development". The pages
// and /version both carry it, so a deploy that reuses a cached build keeps the same one.
const version = process.env.VERCEL_DEPLOYMENT_ID ?? "development";

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: version },
  // The integration tests build into a folder of their own, so they don't clash with `next dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  // Memoizes components and hooks at build time, so a change re-renders only what it touches.
  reactCompiler: true,
  partialPrefetching: true,
  // Track became Today: old links and bookmarks, and the installed app's old start page, still land.
  async redirects() {
    return [{ source: "/track", destination: "/today", permanent: true }]
  },
  experimental: {
    // How long the router keeps a prefetched page's structure. History's data is cached for an hour
    // (see lib/server/history.ts), and the page around it should last as long; the default is 5
    // minutes. Changes made in the app clear both at once.
    staleTimes: { static: 3600 },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
