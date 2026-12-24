import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit .next/standalone: the server plus only the node_modules files it actually
  // uses. The desktop installer ships that instead of the whole dependency tree
  // (~2k files instead of ~20k), which makes installing much faster.
  output: "standalone",
  outputFileTracingRoot: __dirname,
  experimental: {
    // The auth proxy buffers request bodies; allow library imports up to the
    // 25 MB cap enforced in src/lib/data-archive.ts (MAX_ARCHIVE_BYTES).
    proxyClientMaxBodySize: "26mb",
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "cdn.myanimelist.net" },
      { protocol: "https", hostname: "is1-ssl.mzstatic.com" },
      { protocol: "https", hostname: "static.tvmaze.com" },
      { protocol: "https", hostname: "covers.openlibrary.org" },
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "image.tmdb.org" },
      { protocol: "https", hostname: "shared.akamai.steamstatic.com" },
      { protocol: "https", hostname: "cdn.akamai.steamstatic.com" },
      { protocol: "https", hostname: "**" },
    ],
  },
};

export default nextConfig;
