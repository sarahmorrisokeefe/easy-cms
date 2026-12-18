import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // easy-cms caches public reads with "use cache" and clears them on save.
  cacheComponents: true,
  partialPrefetching: true,
  // easy-cms ships TypeScript source, so Next compiles it.
  transpilePackages: ["easy-cms"],
  experimental: {
    // Photos are shrunk in the browser before upload, so this is plenty.
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
