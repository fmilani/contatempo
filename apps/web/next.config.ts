import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The integration tests build into a folder of their own, so they don't clash with `next dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  // Memoizes components and hooks at build time, so a change re-renders only what it touches.
  reactCompiler: true,
  partialPrefetching: true,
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
