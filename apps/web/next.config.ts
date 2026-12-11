import { execSync } from "node:child_process";
import type { NextConfig } from "next";

// Which build this is: the id of the Vercel deployment that built it, else "development". The pages
// and /version both carry it, so a deploy that reuses a cached build keeps the same one.
const version = process.env.VERCEL_DEPLOYMENT_ID ?? "development";

// When the code being built was committed, for the footer's "Build" line: the last commit's date,
// from git, which Vercel's build has. Without git, the time of the build stands in.
function commitDate() {
  try {
    return execSync("git log -1 --format=%cI", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return new Date().toISOString();
  }
}
const builtAt = commitDate();
// The commit's short hash, for the footer's tooltip: Vercel's, or git's, or none.
function commitHash() {
  const fromVercel = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7);
  if (fromVercel) return fromVercel;
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION: version,
    NEXT_PUBLIC_BUILT_AT: builtAt,
    NEXT_PUBLIC_COMMIT: commitHash(),
  },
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
